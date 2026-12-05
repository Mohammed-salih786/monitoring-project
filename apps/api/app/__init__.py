from __future__ import annotations

import os
import re
from datetime import datetime, timezone
from pathlib import Path
from flask import Flask, current_app, jsonify, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from dotenv import load_dotenv
from pymongo.errors import PyMongoError
from werkzeug.middleware.proxy_fix import ProxyFix

from .db import close_db, init_db, mongo
from .routes import api
from .security import redis_client, using_development_memory

load_dotenv(Path(__file__).resolve().parents[3] / '.env', override=False)


def create_app() -> Flask:
    app = Flask(__name__)
    app.config.update(JSON_SORT_KEYS=False, MAX_CONTENT_LENGTH=1_048_576)
    try:
        proxy_hops = max(0, int(os.getenv('TRUST_PROXY_HOPS', '0')))
    except ValueError:
        proxy_hops = 0
    if proxy_hops:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=proxy_hops, x_proto=proxy_hops, x_host=proxy_hops)
    origins = [origin.strip() for origin in os.getenv('WEB_ORIGIN', 'http://localhost:3000').split(',') if origin.strip()]
    CORS(app, origins=origins, supports_credentials=True)
    cache = redis_client()
    memory_mode = using_development_memory(cache)
    storage = 'memory://' if memory_mode else os.getenv('REDIS_URL', 'redis://localhost:6379/0')
    app.extensions['redis_mode'] = 'development-memory' if memory_mode else 'redis'
    limiter = Limiter(get_remote_address, app=app, storage_uri=storage, default_limits=['300 per hour'])
    app.extensions['limiter'] = limiter
    app.teardown_appcontext(close_db)

    @app.before_request
    def ensure_runtime_configuration():
        if request.path == '/api/docs':
            return None
        required = ('MONGODB_URI', 'JWT_SECRET', 'REDIS_URL')
        missing = [name for name in required if not os.getenv(name)]
        if missing:
            return jsonify(message=f'Missing required configuration: {", ".join(missing)}'), 503
        secret = os.getenv('JWT_SECRET', '')
        if len(secret) < 32 or secret.startswith('replace-with-'):
            return jsonify(message='JWT_SECRET must be a unique secret of at least 32 characters'), 503
        if not app.extensions.get('mongo_indexes_ready'):
            try:
                init_db()
                app.extensions['mongo_indexes_ready'] = True
            except PyMongoError:
                return jsonify(message='MongoDB Atlas is not available or index permissions are missing'), 503
        return None

    @app.get('/api/v1/health')
    def health():
        try:
            mongo().command('ping')
            return jsonify(status='ok', database='connected', timestamp=datetime.now(timezone.utc).isoformat())
        except PyMongoError:
            return jsonify(status='unavailable', database='unavailable'), 503

    @app.get('/api/docs')
    def openapi_docs():
        paths = {}
        for rule in current_app.url_map.iter_rules():
            if not rule.rule.startswith('/api/v1/'):
                continue
            path = re.sub(r'<(?:[^:<>]+:)?([^<>]+)>', r'{\1}', rule.rule.removeprefix('/api/v1')) or '/'
            operations = paths.setdefault(path, {})
            for method in sorted(rule.methods - {'HEAD', 'OPTIONS'}):
                operations[method.lower()] = {'summary': rule.endpoint.replace('_', ' ').title(), 'responses': {'200': {'description': 'Success'}}}
        return jsonify({
            'openapi': '3.1.0',
            'info': {'title': 'Workplace API', 'version': '1.0.0'},
            'servers': [{'url': '/api/v1'}],
            'paths': {'/health': {'get': {'summary': 'Health check'}}} | paths,
            'components': {'securitySchemes': {'bearerAuth': {'type': 'http', 'scheme': 'bearer', 'bearerFormat': 'JWT'}}},
        })

    app.register_blueprint(api, url_prefix='/api/v1')

    @app.errorhandler(404)
    def not_found(_error):
        return jsonify(message='Not found'), 404

    @app.errorhandler(413)
    def request_too_large(_error):
        return jsonify(message='Request body is too large'), 413

    @app.errorhandler(429)
    def rate_limited(_error):
        return jsonify(message='Too many requests. Please retry later.'), 429

    @app.errorhandler(Exception)
    def unhandled(error):
        from werkzeug.exceptions import HTTPException
        if isinstance(error, HTTPException):
            return jsonify(message=error.description), error.code
        app.logger.exception('Unhandled API error', exc_info=error)
        return jsonify(message='Internal server error'), 500

    return app
