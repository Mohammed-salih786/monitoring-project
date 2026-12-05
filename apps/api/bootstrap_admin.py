from __future__ import annotations

import os
import re
import sys
import uuid
from pathlib import Path

from dotenv import load_dotenv
from pymongo.errors import DuplicateKeyError

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / '.env')
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.db import init_db, mongo  # noqa: E402
from app.security import password_hash  # noqa: E402
from app.security import now_utc  # noqa: E402


def main() -> int:
    name = os.getenv('ADMIN_NAME', '').strip()
    email = os.getenv('ADMIN_EMAIL', '').strip().lower()
    password = os.getenv('ADMIN_PASSWORD', '')
    if not name or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or len(password) < 12:
        print('Set ADMIN_NAME, a valid ADMIN_EMAIL, and ADMIN_PASSWORD (at least 12 characters) in .env.', file=sys.stderr)
        return 2
    if not os.getenv('MONGODB_URI'):
        print('MONGODB_URI is required to bootstrap the first Admin.', file=sys.stderr)
        return 2
    init_db()
    users = mongo()['users']
    if users.count_documents({'role': 'ADMIN'}) > 0:
        print('An Admin already exists; bootstrap is one-time only.', file=sys.stderr)
        return 1
    document = {'_id': str(uuid.uuid4()), 'name': name, 'email': email,
        'passwordHash': password_hash(password), 'role': 'ADMIN', 'active': True,
        'timezone': os.getenv('DEFAULT_TIMEZONE', 'Asia/Kolkata'),
        'currencyCode': os.getenv('DEFAULT_CURRENCY', 'INR'), 'workValueEnabled': True,
        'teamIds': [], 'managesTeamIds': [], 'createdAt': now_utc()}
    try:
        users.insert_one(document)
    except DuplicateKeyError:
        print('An Admin already exists; bootstrap is one-time only.', file=sys.stderr)
        return 1
    print(f'Created the initial Admin account for {email}. Remove ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD from .env now.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
