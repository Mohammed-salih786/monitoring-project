from __future__ import annotations

import os
from pymongo import MongoClient, ASCENDING, DESCENDING
from pymongo.collection import Collection
from pymongo.database import Database


_client: MongoClient | None = None


def mongo() -> Database:
    global _client
    if _client is None:
        uri = os.environ['MONGODB_URI']
        _client = MongoClient(uri, serverSelectionTimeoutMS=8000, appname='workplace-flask-api')
    return _client[os.getenv('MONGODB_DB', 'workplace')]


def collection(name: str) -> Collection:
    return mongo()[name]


def init_db() -> None:
    db = mongo()
    db.users.create_index([('email', ASCENDING)], unique=True)
    db.users.create_index([('active', ASCENDING), ('role', ASCENDING)])
    db.users.create_index([('role', ASCENDING)], unique=True, partialFilterExpression={'role': 'ADMIN'})
    db.invitations.create_index([('tokenHash', ASCENDING)], unique=True)
    db.invitations.create_index([('email', ASCENDING), ('acceptedAt', ASCENDING)])
    db.password_reset_tokens.create_index([('tokenHash', ASCENDING)], unique=True)
    db.refresh_sessions.create_index([('tokenHash', ASCENDING)], unique=True)
    db.refresh_sessions.create_index([('userId', ASCENDING), ('expiresAt', DESCENDING)])
    db.refresh_sessions.create_index([('expiresAt', ASCENDING)], expireAfterSeconds=0)
    db.password_reset_tokens.create_index([('expiresAt', ASCENDING)], expireAfterSeconds=0)
    db.tasks.create_index([('assigneeId', ASCENDING), ('executionDate', ASCENDING), ('archivedAt', ASCENDING)])
    db.tasks.create_index([('carriedFromId', ASCENDING), ('executionDate', ASCENDING)], unique=True,
                          partialFilterExpression={'carriedFromId': {'$type': 'string'}})
    db.work_logs.create_index([('userId', ASCENDING), ('loggedAt', DESCENDING)])
    db.timers.create_index([('userId', ASCENDING)], unique=True)
    db.attendance_events.create_index([('userId', ASCENDING), ('occurredAt', DESCENDING)])
    db.leave_requests.create_index([('userId', ASCENDING), ('startDate', ASCENDING), ('endDate', ASCENDING)])
    db.audit_logs.create_index([('entityType', ASCENDING), ('entityId', ASCENDING), ('occurredAt', DESCENDING)])


def close_db(_error=None) -> None:
    # MongoClient is process-wide and thread-safe; Flask requests share the pool.
    return None
