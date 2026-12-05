from __future__ import annotations

import hashlib
import os
import secrets
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
import redis
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from flask import g, jsonify, request
from pymongo import ReturnDocument

from .db import collection

hasher = PasswordHasher()
_redis = None


class _DevelopmentMemoryRedis:
    """Process-local fallback for local development only; never used in production."""
    def __init__(self):
        self._values = {}
        self._lock = threading.RLock()

    def _read(self, key):
        item = self._values.get(key)
        if item and item[1] is not None and item[1] <= time.monotonic():
            self._values.pop(key, None)
            return None
        return item

    def setex(self, key, seconds, value):
        with self._lock:
            self._values[key] = (str(value), time.monotonic() + int(seconds))
            return True

    def exists(self, key):
        with self._lock:
            return int(self._read(key) is not None)

    def expire(self, key, seconds):
        with self._lock:
            item = self._read(key)
            if item is None:
                return False
            self._values[key] = (item[0], time.monotonic() + int(seconds))
            return True

    def delete(self, *keys):
        with self._lock:
            return sum(self._values.pop(key, None) is not None for key in keys)

    def incr(self, key):
        with self._lock:
            item = self._read(key)
            expiry = item[1] if item else None
            value = int(item[0]) + 1 if item else 1
            self._values[key] = (str(value), expiry)
            return value


def using_development_memory(redis_instance=None) -> bool:
    candidate = redis_instance if redis_instance is not None else _redis
    return isinstance(candidate, _DevelopmentMemoryRedis)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def token_hash(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def password_hash(value: str) -> str:
    return hasher.hash(value)


def verify_password(encoded: str | None, candidate: str) -> bool:
    if not encoded:
        return False
    try:
        return hasher.verify(encoded, candidate)
    except (VerifyMismatchError, InvalidHashError):
        return False


def redis_client():
    global _redis
    if _redis is None:
        candidate = redis.Redis.from_url(os.environ['REDIS_URL'], decode_responses=True, socket_connect_timeout=2)
        try:
            candidate.ping()
            _redis = candidate
        except (redis.RedisError, OSError, TimeoutError):
            if os.getenv('APP_ENV', 'production').lower() != 'development':
                raise
            _redis = _DevelopmentMemoryRedis()
    return _redis


def issue_tokens(user: dict) -> dict:
    sid, jti, refresh_token = str(uuid.uuid4()), str(uuid.uuid4()), secrets.token_urlsafe(48)
    idle_minutes = min(480, max(5, int(os.getenv('IDLE_TIMEOUT_MINUTES', '30'))))
    issued = now_utc()
    collection('refresh_sessions').insert_one({
        '_id': sid, 'userId': str(user['_id']), 'tokenHash': token_hash(refresh_token),
        'createdAt': issued, 'expiresAt': issued + timedelta(days=30), 'revokedAt': None,
    })
    redis_client().setex(f'idle:{sid}', idle_minutes * 60, '1')
    access = jwt.encode({'sub': str(user['_id']), 'sid': sid, 'jti': jti,
                         'iat': issued, 'exp': issued + timedelta(minutes=15)},
                        os.environ['JWT_SECRET'], algorithm='HS256')
    return {'accessToken': access, 'refreshToken': refresh_token, 'tokenType': 'Bearer',
            'expiresIn': 900, 'user': public_user(user)}


def public_user(user: dict) -> dict:
    return {'id': str(user['_id']), 'name': user.get('name', ''), 'email': user.get('email', ''),
            'role': user.get('role', 'EMPLOYEE'), 'timezone': user.get('timezone', 'Asia/Kolkata'),
            'workValueEnabled': bool(user.get('workValueEnabled', False)),
            'currencyCode': user.get('currencyCode', 'INR')}


def require_auth(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        authorization = request.headers.get('Authorization', '')
        if not authorization.lower().startswith('bearer '):
            return jsonify(message='Authentication required'), 401
        try:
            claims = jwt.decode(authorization[7:], os.environ['JWT_SECRET'], algorithms=['HS256'])
            cache = redis_client()
            if cache.exists(f"revoked:{claims['jti']}") or not cache.exists(f"idle:{claims['sid']}"):
                return jsonify(message='Session has expired'), 401
            session = collection('refresh_sessions').find_one({'_id': claims['sid'], 'userId': claims['sub'], 'revokedAt': None, 'expiresAt': {'$gt': now_utc()}})
            user = collection('users').find_one({'_id': claims['sub'], 'active': True})
            if not session or not user:
                return jsonify(message='Session is invalid'), 401
            minutes = min(480, max(5, int(os.getenv('IDLE_TIMEOUT_MINUTES', '30'))))
            cache.expire(f"idle:{claims['sid']}", minutes * 60)
            g.user, g.claims = user, claims
        except (jwt.PyJWTError, KeyError, ValueError):
            return jsonify(message='Invalid or expired access token'), 401
        return handler(*args, **kwargs)
    return wrapped


def roles(*allowed: str):
    def decorator(handler):
        @wraps(handler)
        @require_auth
        def wrapped(*args, **kwargs):
            if g.user.get('role') not in allowed:
                return jsonify(message='You do not have permission to perform this action'), 403
            return handler(*args, **kwargs)
        return wrapped
    return decorator
