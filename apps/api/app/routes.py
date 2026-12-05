from __future__ import annotations

import html
import os
import re
import secrets
import smtplib
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from email.message import EmailMessage
from functools import wraps
from urllib.parse import quote
from urllib.parse import urlsplit

import bleach
from bson.decimal128 import Decimal128
from flask import Blueprint, g, jsonify, request
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .db import collection, mongo
from .security import issue_tokens, now_utc, password_hash, public_user, redis_client, require_auth, roles, token_hash, verify_password

api = Blueprint('api', __name__)
ROLES = {'ADMIN', 'MANAGER', 'EMPLOYEE'}
ATTENDANCE_MODES = {'OFFICE', 'WFH', 'CLIENT_VISIT', 'HALF_DAY', 'LEAVE', 'ABSENT'}
LEAVE_TYPES = {'SICK', 'CASUAL', 'PAID', 'UNPAID'}
STATUSES = {'TODO', 'IN_PROGRESS', 'UNDER_REVIEW', 'COMPLETED', 'BLOCKED'}
PRIORITIES = {'LOW', 'MEDIUM', 'HIGH', 'URGENT'}


def limit(rule: str):
    def decorate(handler):
        maximum, _, period = rule.split(' ', 2)
        maximum = int(maximum)
        seconds = {'second': 1, 'minute': 60, 'hour': 3600, 'day': 86400}[period.rstrip('s')]
        @wraps(handler)
        def wrapped(*args, **kwargs):
            key = f"rate:{request.endpoint}:{request.remote_addr}:{int(now_utc().timestamp()) // seconds}"
            cache = redis_client()
            count = cache.incr(key)
            if count == 1:
                cache.expire(key, seconds)
            if count > maximum:
                return error('Too many attempts. Please try again later.', 429)
            return handler(*args, **kwargs)
        return wrapped
    return decorate


def respond(value, status=200):
    return jsonify(safe(value)), status


def safe(value):
    if isinstance(value, dict):
        return {('id' if key == '_id' else key): safe(item) for key, item in value.items() if key != 'passwordHash'}
    if isinstance(value, list):
        return [safe(item) for item in value]
    if isinstance(value, Decimal128):
        return str(value.to_decimal())
    if isinstance(value, Decimal):
        return format(value, 'f')
    if isinstance(value, (datetime, date)):
        if isinstance(value, datetime) and value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return value


def body_json():
    value = request.get_json(silent=True)
    if not isinstance(value, dict):
        return None
    return value


def error(message, status=400):
    return jsonify(message=message), status


def audit(entity_type: str, entity_id: str, action: str, old=None, new=None):
    collection('audit_logs').insert_one({'_id': str(uuid.uuid4()), 'actorId': str(g.user['_id']) if getattr(g, 'user', None) else None,
        'entityType': entity_type, 'entityId': str(entity_id), 'action': action, 'oldValue': old,
        'newValue': new, 'occurredAt': now_utc()})


def get_user(user_id: str):
    return collection('users').find_one({'_id': user_id, 'active': True})


def in_manager_scope(employee_id: str, manager: dict) -> bool:
    employee = collection('users').find_one({'_id': employee_id, 'active': True}, {'managerId': 1, 'teamIds': 1})
    if not employee or employee_id == str(manager['_id']):
        return False
    if employee.get('managerId') == str(manager['_id']):
        return True
    return bool(set(employee.get('teamIds', [])) & set(manager.get('managesTeamIds', [])))


def visible_user_ids(actor: dict):
    role = actor.get('role')
    if role == 'ADMIN':
        return None
    if role == 'EMPLOYEE':
        return [str(actor['_id'])]
    ids = [str(actor['_id'])]
    ids.extend(str(row['_id']) for row in collection('users').find({'active': True, '$or': [
        {'managerId': str(actor['_id'])}, {'teamIds': {'$in': actor.get('managesTeamIds', [])}}]}, {'_id': 1}))
    return list(set(ids))


def date_value(value: str):
    try:
        parsed = date.fromisoformat(value)
        return datetime.combine(parsed, time.min, tzinfo=timezone.utc)
    except (TypeError, ValueError):
        raise ValueError('Dates must use YYYY-MM-DD')


def decimal_value(value, label, minimum=Decimal('0.0001'), maximum=Decimal('1000000000000')):
    try:
        result = Decimal(str(value))
        if not result.is_finite() or result < minimum or result > maximum:
            raise InvalidOperation
        return result
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError(f'{label} must be a valid positive decimal')


def milliseconds_between(end: datetime, start: datetime) -> int:
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    delta = end - start
    return max(0, ((delta.days * 86_400 + delta.seconds) * 1_000_000 + delta.microseconds) // 1_000)


def send_email(to: str, subject: str, text: str):
    host = os.getenv('SMTP_HOST')
    sender = os.getenv('SMTP_FROM')
    if not host or not sender:
        raise RuntimeError('Email delivery is not configured. Set SMTP_HOST and SMTP_FROM.')
    message = EmailMessage()
    message['Subject'], message['From'], message['To'] = subject, sender, to
    message.set_content(text)
    port = int(os.getenv('SMTP_PORT', '587'))
    if os.getenv('SMTP_SECURE', 'false').lower() == 'true':
        with smtplib.SMTP_SSL(host, port, timeout=10) as smtp:
            if os.getenv('SMTP_USER'):
                smtp.login(os.getenv('SMTP_USER'), os.getenv('SMTP_PASSWORD', ''))
            smtp.send_message(message)
    else:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            smtp.starttls()
            if os.getenv('SMTP_USER'):
                smtp.login(os.getenv('SMTP_USER'), os.getenv('SMTP_PASSWORD', ''))
            smtp.send_message(message)


@api.post('/auth/login')
@limit('5 per minute')
def login():
    payload = body_json() or {}
    email = str(payload.get('email', '')).strip().lower()
    password = str(payload.get('password', ''))
    user = collection('users').find_one({'email': email, 'active': True})
    if not user or not verify_password(user.get('passwordHash'), password):
        return error('Email or password is incorrect', 401)
    return respond(issue_tokens(user))


@api.post('/auth/register')
@limit('5 per minute')
def register_employee():
    payload = body_json() or {}
    name = str(payload.get('name', '')).strip()
    email = str(payload.get('email', '')).strip().lower()
    password = str(payload.get('password', ''))
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or len(email) > 254:
        return error('Enter a valid email address')
    if not name or len(name) > 120:
        return error('Name is required and must be at most 120 characters')
    if len(password) < 12 or len(password) > 200:
        return error('Password must contain at least 12 characters')
    user = {'_id': str(uuid.uuid4()), 'email': email, 'name': name, 'role': 'EMPLOYEE',
        'active': True, 'passwordHash': password_hash(password), 'timezone': os.getenv('DEFAULT_TIMEZONE', 'Asia/Kolkata'),
        'currencyCode': os.getenv('DEFAULT_CURRENCY', 'INR'), 'workValueEnabled': False, 'teamIds': [],
        'createdAt': now_utc()}
    try:
        collection('users').insert_one(user)
    except DuplicateKeyError:
        return error('An account already exists for this email address', 409)
    return respond(issue_tokens(user), 201)


@api.post('/auth/google')
@limit('5 per minute')
def google_login():
    payload = body_json() or {}
    try:
        client_id = os.environ['GOOGLE_CLIENT_ID']
        token_info = id_token.verify_oauth2_token(payload.get('credential', ''), google_requests.Request(), client_id)
        email = token_info['email'].strip().lower()
        if not token_info.get('email_verified'):
            return error('Google email is not verified', 401)
    except Exception:
        return error('Google sign-in could not be verified', 401)
    user = collection('users').find_one({'email': email, 'active': True})
    if not user:
        return error('This email has not been invited to the workspace', 403)
    subject = token_info.get('sub')
    if user.get('googleSubject') not in (None, subject):
        return error('This Google account is not linked to this user', 401)
    collection('users').update_one({'_id': user['_id'], 'googleSubject': {'$in': [None, subject]}}, {'$set': {'googleSubject': subject}})
    user['googleSubject'] = subject
    return respond(issue_tokens(user))


@api.post('/auth/invitations/accept')
def accept_invitation():
    payload = body_json() or {}
    token = str(payload.get('token', ''))
    name, email, password = str(payload.get('name', '')).strip(), str(payload.get('email', '')).strip().lower(), str(payload.get('password', ''))
    invitation = collection('invitations').find_one({'tokenHash': token_hash(token), 'acceptedAt': None, 'expiresAt': {'$gt': now_utc()}})
    if not invitation:
        return error('Invitation is invalid or expired', 401)
    if email != invitation['email']:
        return error('Email address does not match this invitation', 400)
    if len(name) < 1 or len(name) > 120 or len(password) < 12:
        return error('Name is required and password must contain at least 12 characters')
    user = {'_id': str(uuid.uuid4()), 'email': invitation['email'], 'name': name, 'role': invitation['role'],
        'active': True, 'passwordHash': password_hash(password), 'timezone': os.getenv('DEFAULT_TIMEZONE', 'Asia/Kolkata'),
        'currencyCode': os.getenv('DEFAULT_CURRENCY', 'INR'), 'workValueEnabled': False, 'teamIds': [],
        'createdAt': now_utc()}
    try:
        collection('users').insert_one(user)
    except Exception:
        return error('An account already exists for this invitation', 409)
    collection('invitations').update_one({'_id': invitation['_id'], 'acceptedAt': None}, {'$set': {'acceptedAt': now_utc()}})
    return respond(issue_tokens(user))


@api.post('/auth/password/forgot')
@limit('3 per minute')
def forgot_password():
    payload = body_json() or {}
    email = str(payload.get('email', '')).strip().lower()
    user = collection('users').find_one({'email': email, 'active': True}) if email else None
    if user:
        raw = secrets.token_urlsafe(32)
        collection('password_reset_tokens').insert_one({'_id': str(uuid.uuid4()), 'userId': user['_id'],
            'tokenHash': token_hash(raw), 'createdAt': now_utc(), 'expiresAt': now_utc() + timedelta(minutes=30), 'usedAt': None})
        try:
            url = f"{os.getenv('WEB_ORIGIN', 'http://localhost:3000').split(',')[0]}/reset-password?token={quote(raw)}"
            send_email(email, 'Reset your Workplace password', f'Use this single-use link within 30 minutes: {url}')
        except Exception:
            # Preserve a neutral response; operational failures are not an account-existence signal.
            pass
    return respond({'success': True, 'message': 'If an account can be recovered with that email, instructions will be sent.'})


@api.post('/auth/password/reset')
def reset_password():
    payload = body_json() or {}
    raw, password = str(payload.get('token', '')), str(payload.get('password', ''))
    if len(password) < 12:
        return error('Password must contain at least 12 characters')
    entry = collection('password_reset_tokens').find_one_and_update(
        {'tokenHash': token_hash(raw), 'usedAt': None, 'expiresAt': {'$gt': now_utc()}},
        {'$set': {'usedAt': now_utc()}}, return_document=ReturnDocument.BEFORE)
    if not entry:
        return error('Reset token is invalid or expired', 401)
    collection('users').update_one({'_id': entry['userId']}, {'$set': {'passwordHash': password_hash(password)}})
    collection('refresh_sessions').update_many({'userId': entry['userId'], 'revokedAt': None}, {'$set': {'revokedAt': now_utc()}})
    return respond({'success': True})


@api.post('/auth/refresh')
def refresh():
    payload = body_json() or {}
    raw = str(payload.get('refreshToken', ''))
    previous = collection('refresh_sessions').find_one_and_update(
        {'tokenHash': token_hash(raw), 'revokedAt': None, 'expiresAt': {'$gt': now_utc()}},
        {'$set': {'revokedAt': now_utc()}}, return_document=ReturnDocument.BEFORE)
    if not previous:
        return error('Refresh token is invalid or expired', 401)
    cache = redis_client()
    if not cache.exists(f"idle:{previous['_id']}"):
        return error('Session has expired due to inactivity', 401)
    cache.delete(f"idle:{previous['_id']}")
    user = get_user(previous['userId'])
    if not user:
        return error('Account is unavailable', 401)
    return respond(issue_tokens(user))


@api.post('/auth/logout')
@require_auth
def logout():
    claims = g.claims
    redis_client().setex(f"revoked:{claims['jti']}", 900, '1')
    redis_client().delete(f"idle:{claims['sid']}")
    collection('refresh_sessions').update_one({'_id': claims['sid'], 'revokedAt': None}, {'$set': {'revokedAt': now_utc()}})
    return respond({'success': True})


@api.get('/auth/me')
@require_auth
def me():
    return respond({'user': public_user(g.user)})


@api.get('/employees/me')
@require_auth
def employee_me():
    return respond(public_user(g.user))


@api.get('/employees')
@require_auth
def employees():
    ids = visible_user_ids(g.user)
    query = {'active': True} if ids is None else {'active': True, '_id': {'$in': ids}}
    people = list(collection('users').find(query, {'passwordHash': 0}).sort('name', 1).limit(500))
    for person in people:
        person.setdefault('department', None)
        person.setdefault('memberships', [])
    return respond(people)


@api.post('/employees/<employee_id>/archive')
@roles('ADMIN')
def archive_employee(employee_id):
    result = collection('users').update_one({'_id': employee_id, 'active': True}, {'$set': {'active': False, 'archivedAt': now_utc()}})
    if not result.modified_count:
        return error('Employee not found', 404)
    audit('User', employee_id, 'ARCHIVE', new={'active': False})
    return respond({'id': employee_id, 'active': False})


@api.get('/invitations')
@roles('ADMIN')
def list_invitations():
    rows = collection('invitations').find({'acceptedAt': None, 'expiresAt': {'$gt': now_utc()}}, {'tokenHash': 0}).sort('createdAt', -1).limit(500)
    return respond(list(rows))


@api.post('/invitations')
@roles('ADMIN')
def invite():
    payload = body_json() or {}
    email, role = str(payload.get('email', '')).strip().lower(), str(payload.get('role', 'EMPLOYEE'))
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or role not in {'MANAGER', 'EMPLOYEE'}:
        return error('Provide a valid email and employee or manager role')
    if collection('users').find_one({'email': email}) or collection('invitations').find_one({'email': email, 'acceptedAt': None, 'expiresAt': {'$gt': now_utc()}}):
        return error('An active account or invitation already uses this email', 409)
    raw = secrets.token_urlsafe(32)
    invitation = {'_id': str(uuid.uuid4()), 'email': email, 'role': role, 'tokenHash': token_hash(raw),
        'invitedById': str(g.user['_id']), 'expiresAt': now_utc() + timedelta(days=7), 'acceptedAt': None, 'createdAt': now_utc()}
    collection('invitations').insert_one(invitation)
    try:
        url = f"{os.getenv('WEB_ORIGIN', 'http://localhost:3000').split(',')[0]}/accept-invitation?token={quote(raw)}"
        send_email(email, 'You are invited to Workplace', f'Accept your invitation within seven days: {url}')
    except Exception as exc:
        collection('invitations').delete_one({'_id': invitation['_id']})
        return error(str(exc) if 'not configured' in str(exc) else 'Invitation email could not be sent', 503)
    invitation.pop('tokenHash', None)
    return respond(invitation, 201)


@api.post('/invitations/<invitation_id>/revoke')
@roles('ADMIN')
def revoke_invitation(invitation_id):
    result = collection('invitations').update_one({'_id': invitation_id, 'acceptedAt': None}, {'$set': {'expiresAt': now_utc()}})
    if not result.matched_count:
        return error('Invitation not found', 404)
    return respond({'success': True})


@api.get('/tasks')
@require_auth
def list_tasks():
    query = {'archivedAt': None}
    if g.user.get('role') == 'EMPLOYEE':
        query['assigneeId'] = str(g.user['_id'])
    elif g.user.get('role') == 'MANAGER':
        query['assigneeId'] = {'$in': visible_user_ids(g.user)}
    if request.args.get('from'):
        query['executionDate'] = {'$gte': request.args['from']}
    if request.args.get('to'):
        query.setdefault('executionDate', {})['$lte'] = request.args['to']
    rows = list(collection('tasks').find(query).sort([('executionDate', 1), ('createdAt', -1)]).limit(500))
    user_ids = {row['assigneeId'] for row in rows}
    names = {u['_id']: u.get('name', '') for u in collection('users').find({'_id': {'$in': list(user_ids)}}, {'name': 1})}
    for row in rows:
        row['assignee'] = {'id': row['assigneeId'], 'name': names.get(row['assigneeId'], '')}
        row['logs'] = list(collection('work_logs').find({'taskId': row['_id']}).sort('loggedAt', -1).limit(10))
    return respond(rows)


@api.post('/tasks')
@require_auth
def create_task():
    payload = body_json() or {}
    title = str(payload.get('title', '')).strip()
    priority, execution = str(payload.get('priority', 'MEDIUM')), str(payload.get('executionDate', ''))
    assignee = str(payload.get('assigneeId') or g.user['_id'])
    if not title or len(title) > 180 or priority not in PRIORITIES:
        return error('Title or priority is invalid')
    if g.user.get('role') == 'EMPLOYEE' and assignee != str(g.user['_id']):
        return error('Employees may create tasks only for themselves', 403)
    if g.user.get('role') == 'MANAGER' and assignee != str(g.user['_id']) and not in_manager_scope(assignee, g.user):
        return error('Employee is outside your assigned team', 403)
    if not get_user(assignee):
        return error('Assignee not found', 404)
    try:
        date.fromisoformat(execution)
    except ValueError:
        return error('Execution date must use YYYY-MM-DD')
    description = bleach.clean(str(payload.get('descriptionHtml', '')), tags={'p', 'br', 'strong', 'em', 'u', 'ul', 'ol', 'li', 'a', 'blockquote', 'code'},
        attributes={'a': ['href', 'title', 'rel']}, protocols={'https'}, strip=True) or None
    proofs = payload.get('proofs', [])
    if not isinstance(proofs, list) or len(proofs) > 20 or any(
        not isinstance(item, str) or len(item) > 2048 or urlsplit(item).scheme != 'https' or not urlsplit(item).hostname
        for item in proofs
    ):
        return error('Proof links must be HTTPS URLs')
    task = {'_id': str(uuid.uuid4()), 'title': title, 'descriptionHtml': description, 'status': 'TODO', 'priority': priority,
        'executionDate': execution, 'assigneeId': assignee, 'creatorId': str(g.user['_id']), 'projectTag': None,
        'proofs': [{'id': str(uuid.uuid4()), 'url': item} for item in proofs], 'archivedAt': None, 'createdAt': now_utc(), 'updatedAt': now_utc()}
    collection('tasks').insert_one(task)
    audit('Task', task['_id'], 'CREATE', new=task)
    return respond(task, 201)


@api.patch('/tasks/<task_id>/status')
@require_auth
def update_task_status(task_id):
    payload = body_json() or {}
    status = str(payload.get('status', ''))
    if status not in STATUSES:
        return error('Task status is invalid')
    task = collection('tasks').find_one({'_id': task_id, 'archivedAt': None})
    if not task:
        return error('Task not found', 404)
    if g.user.get('role') == 'EMPLOYEE' and task['assigneeId'] != str(g.user['_id']):
        return error('Access denied', 403)
    if g.user.get('role') == 'MANAGER' and task['assigneeId'] != str(g.user['_id']) and not in_manager_scope(task['assigneeId'], g.user):
        return error('Task is outside your assigned team', 403)
    old_status = task.get('status')
    collection('tasks').update_one({'_id': task_id}, {'$set': {'status': status, 'updatedAt': now_utc()}})
    task['status'] = status
    audit('Task', task_id, 'UPDATE_STATUS', old={'status': old_status}, new={'status': status})
    return respond(task)


@api.post('/tasks/<task_id>/logs')
@require_auth
def create_work_log(task_id):
    task = collection('tasks').find_one({'_id': task_id, 'archivedAt': None})
    if not task:
        return error('Task not found', 404)
    if task['assigneeId'] != str(g.user['_id']) and g.user.get('role') != 'ADMIN' and not in_manager_scope(task['assigneeId'], g.user):
        return error('Task is outside your authorized scope', 403)
    payload = body_json() or {}
    try:
        hours = decimal_value(payload.get('hours'), 'Hours', maximum=Decimal('24'))
        work_value = decimal_value(payload['workValue'], 'Work value', minimum=Decimal('0')) if payload.get('workValue') not in (None, '') else None
    except ValueError as exc:
        return error(str(exc))
    currency = str(payload.get('currencyCode', g.user.get('currencyCode', 'INR'))).upper()
    if work_value is not None and (not g.user.get('workValueEnabled') and g.user.get('role') == 'EMPLOYEE'):
        return error('Work value entry is not enabled for this account', 403)
    if work_value is not None and not re.fullmatch(r'[A-Z]{3}', currency):
        return error('Currency must be a 3-letter ISO code')
    log = {'_id': str(uuid.uuid4()), 'taskId': task_id, 'userId': str(g.user['_id']), 'hours': Decimal128(hours),
        'workValue': Decimal128(work_value) if work_value is not None else None, 'currencyCode': currency if work_value is not None else None,
        'approvalStatus': 'PENDING', 'note': str(payload.get('note', ''))[:2000] or None, 'loggedAt': now_utc()}
    collection('work_logs').insert_one(log)
    audit('WorkLog', log['_id'], 'CREATE', new=log)
    return respond(log, 201)


@api.post('/work-logs/<log_id>/review')
@roles('ADMIN', 'MANAGER')
def review_work_log(log_id):
    payload = body_json() or {}
    status = str(payload.get('status', ''))
    if status not in {'APPROVED', 'REJECTED'}:
        return error('Review status must be APPROVED or REJECTED')
    log = collection('work_logs').find_one({'_id': log_id})
    if not log:
        return error('Work log not found', 404)
    task = collection('tasks').find_one({'_id': log['taskId']})
    if not task:
        return error('Task not found', 404)
    if g.user['role'] == 'MANAGER' and not in_manager_scope(task['assigneeId'], g.user):
        return error('Task is outside your assigned team', 403)
    if log.get('approvalStatus') != 'PENDING':
        return error('This work log has already been reviewed', 409)
    updated = collection('work_logs').find_one_and_update({'_id': log_id, 'approvalStatus': 'PENDING'}, {'$set': {
        'approvalStatus': status, 'reviewerId': str(g.user['_id']), 'reviewedAt': now_utc(),
        'reviewFeedback': str(payload.get('feedback', ''))[:1000] or None}}, return_document=ReturnDocument.AFTER)
    if not updated:
        return error('This work log has already been reviewed', 409)
    audit('WorkLog', log_id, 'REVIEW', old={'approvalStatus': 'PENDING'}, new={'approvalStatus': status})
    return respond(updated)


@api.post('/tasks/carry-forward')
@require_auth
def carry_forward_tasks():
    payload = body_json() or {}
    try:
        from_date = date.fromisoformat(str(payload.get('fromDate', ''))).isoformat()
        to_date = date.fromisoformat(str(payload.get('toDate', ''))).isoformat()
    except ValueError:
        return error('fromDate and toDate must use YYYY-MM-DD')
    ids = visible_user_ids(g.user)
    query = {'status': {'$nin': ['COMPLETED']}, 'executionDate': from_date, 'archivedAt': None}
    if ids is not None:
        query['assigneeId'] = {'$in': ids}
    pending = list(collection('tasks').find(query).limit(500))
    created = []
    for source in pending:
        if collection('tasks').find_one({'carriedFromId': source['_id'], 'executionDate': to_date, 'archivedAt': None}):
            continue
        clone = {**source, '_id': str(uuid.uuid4()), 'executionDate': to_date, 'carriedFromId': source['_id'],
            'createdAt': now_utc(), 'updatedAt': now_utc()}
        collection('tasks').insert_one(clone)
        audit('Task', clone['_id'], 'CARRY_FORWARD', new={'carriedFromId': source['_id'], 'executionDate': to_date})
        created.append(clone)
    return respond({'created': created}, 201)


@api.get('/timer')
@require_auth
def get_timer():
    timer = collection('timers').find_one({'userId': str(g.user['_id'])})
    if not timer or timer.get('status') == 'STOPPED':
        return jsonify(None)
    task = collection('tasks').find_one({'_id': timer.get('taskId')}) if timer.get('taskId') else None
    timer['task'] = {'title': task['title']} if task else None
    return respond(timer)


@api.post('/timer/start')
@require_auth
def start_timer():
    payload = body_json() or {}
    user_id, task_id = str(g.user['_id']), payload.get('taskId')
    if task_id:
        task = collection('tasks').find_one({'_id': str(task_id), 'assigneeId': user_id, 'archivedAt': None})
        if not task:
            return error('Task not found in your work list', 404)
    existing = collection('timers').find_one({'userId': user_id})
    if existing and existing.get('status') == 'RUNNING':
        return error('A timer is already running', 409)
    now = now_utc()
    if existing and existing.get('status') == 'PAUSED':
        if task_id and existing.get('taskId') not in (None, str(task_id)):
            return error('Resume or stop the paused timer before changing its task', 409)
        updated = collection('timers').find_one_and_update({'_id': existing['_id'], 'status': 'PAUSED'},
            {'$set': {'status': 'RUNNING', 'startedAt': now, 'pausedAt': None}}, return_document=ReturnDocument.AFTER)
        return respond(updated)
    timer = {'_id': str(uuid.uuid4()), 'userId': user_id, 'taskId': str(task_id) if task_id else None,
        'status': 'RUNNING', 'startedAt': now, 'pausedAt': None, 'accumulatedMs': 0, 'createdAt': now}
    try:
        collection('timers').replace_one({'userId': user_id}, timer, upsert=True)
    except Exception:
        return error('A timer is already active', 409)
    return respond(timer, 201)


@api.post('/timer/pause')
@require_auth
def pause_timer():
    user_id, now = str(g.user['_id']), now_utc()
    timer = collection('timers').find_one({'userId': user_id, 'status': 'RUNNING'})
    if not timer:
        return error('No running timer was found', 409)
    elapsed = milliseconds_between(now, timer['startedAt'])
    updated = collection('timers').find_one_and_update({'_id': timer['_id'], 'status': 'RUNNING'}, {'$set': {
        'status': 'PAUSED', 'pausedAt': now, 'accumulatedMs': int(timer.get('accumulatedMs', 0)) + elapsed}}, return_document=ReturnDocument.AFTER)
    return respond(updated)


@api.post('/timer/stop')
@require_auth
def stop_timer():
    user_id, now = str(g.user['_id']), now_utc()
    timer = collection('timers').find_one({'userId': user_id, 'status': {'$in': ['RUNNING', 'PAUSED']}})
    if not timer:
        return error('No active timer was found', 409)
    elapsed = int(timer.get('accumulatedMs', 0))
    if timer['status'] == 'RUNNING':
        elapsed += milliseconds_between(now, timer['startedAt'])
    hours = (Decimal(elapsed) / Decimal(3_600_000)).quantize(Decimal('0.0001'), rounding=ROUND_HALF_UP)
    collection('timers').update_one({'_id': timer['_id']}, {'$set': {'status': 'STOPPED', 'stoppedAt': now, 'accumulatedMs': elapsed}})
    if timer.get('taskId') and hours > 0:
        log = {'_id': str(uuid.uuid4()), 'taskId': timer['taskId'], 'userId': user_id, 'hours': Decimal128(hours),
            'workValue': None, 'currencyCode': None, 'approvalStatus': 'PENDING', 'note': 'Timer entry', 'loggedAt': now}
        collection('work_logs').insert_one(log)
        audit('WorkLog', log['_id'], 'CREATE', new=log)
    audit('Timer', timer['_id'], 'STOP', old=timer, new={'status': 'STOPPED', 'elapsedMs': elapsed})
    return jsonify(success=True, hours=format(hours, 'f'), timerId=timer['_id'])


@api.get('/attendance')
@require_auth
def list_attendance():
    query = {}
    ids = visible_user_ids(g.user)
    if ids is not None:
        query['userId'] = {'$in': ids}
    try:
        if request.args.get('from'):
            query.setdefault('occurredAt', {})['$gte'] = date_value(request.args['from'])
        if request.args.get('to'):
            query.setdefault('occurredAt', {})['$lt'] = date_value(request.args['to']) + timedelta(days=1)
    except ValueError as exc:
        return error(str(exc))
    rows = list(collection('attendance_events').find(query).sort('occurredAt', -1).limit(500))
    names = {row['_id']: row.get('name', '') for row in collection('users').find({'_id': {'$in': list({r['userId'] for r in rows})}}, {'name': 1})}
    for row in rows:
        row['user'] = {'id': row['userId'], 'name': names.get(row['userId'], '')}
    return respond(rows)


def shift_flags(user_id: str, at: datetime, zone_name: str):
    try:
        from zoneinfo import ZoneInfo
        zone = ZoneInfo(zone_name)
        local = at.astimezone(zone)
        date_key = local.date().isoformat()
    except Exception:
        return {'late': False, 'earlyDeparture': False}
    assignment = collection('user_shifts').find_one({'userId': user_id, 'effectiveFrom': {'$lte': date_key},
        '$or': [{'effectiveTo': None}, {'effectiveTo': {'$gte': date_key}}]}, sort=[('effectiveFrom', -1)])
    if not assignment:
        return {'late': False, 'earlyDeparture': False}
    shift = collection('shifts').find_one({'_id': assignment['shiftId'], 'archivedAt': None})
    if not shift:
        return {'late': False, 'earlyDeparture': False}
    try:
        from zoneinfo import ZoneInfo
        shift_zone = ZoneInfo(shift.get('timezone') or zone_name)
        start = datetime.combine(local.date(), time.fromisoformat(shift['startLocalTime']), tzinfo=shift_zone)
        end = datetime.combine(local.date(), time.fromisoformat(shift['endLocalTime']), tzinfo=shift_zone)
        if end <= start:
            end += timedelta(days=1)
        instant = at.astimezone(shift_zone)
        return {'late': instant > start + timedelta(minutes=int(shift.get('lateGraceMinutes', 0))),
                'earlyDeparture': instant < end - timedelta(minutes=int(shift.get('earlyGraceMinutes', 0)))}
    except Exception:
        return {'late': False, 'earlyDeparture': False}


def record_attendance(user_id: str, actor_id: str, event_type: str, mode: str | None, occurred_at: datetime,
                      source: str, note: str | None = None, verified_event_id: str | None = None):
    user = get_user(user_id)
    flags = shift_flags(user_id, occurred_at, user.get('timezone', 'Asia/Kolkata')) if user else {'late': False, 'earlyDeparture': False}
    event = {'_id': str(uuid.uuid4()), 'userId': user_id, 'createdById': actor_id, 'eventType': event_type,
        'mode': mode, 'occurredAt': occurred_at, 'source': source, 'note': note,
        'late': flags['late'] if event_type == 'CHECK_IN' else False,
        'earlyDeparture': flags['earlyDeparture'] if event_type == 'CHECK_OUT' else False,
        'verifiedEventId': verified_event_id}
    collection('attendance_events').insert_one(event)
    audit('AttendanceEvent', event['_id'], event_type, new=event)
    return event


@api.post('/attendance/check-in')
@require_auth
def attendance_check_in():
    payload = body_json() or {}
    mode = str(payload.get('mode', 'OFFICE'))
    if mode not in ATTENDANCE_MODES - {'LEAVE', 'ABSENT'}:
        return error('Choose a valid attendance mode')
    user_id, now = str(g.user['_id']), now_utc()
    latest = collection('attendance_events').find_one({'userId': user_id, 'eventType': {'$in': ['CHECK_IN', 'CHECK_OUT', 'MODE_CHANGE']},
        'occurredAt': {'$gte': now - timedelta(hours=36)}}, sort=[('occurredAt', -1)])
    if latest and latest['eventType'] in {'CHECK_IN', 'MODE_CHANGE'}:
        return error('You are already checked in', 409)
    if latest and latest['eventType'] == 'CHECK_OUT':
        try:
            from zoneinfo import ZoneInfo
            if latest['occurredAt'].replace(tzinfo=timezone.utc).astimezone(ZoneInfo(g.user.get('timezone', 'Asia/Kolkata'))).date() == now.astimezone(ZoneInfo(g.user.get('timezone', 'Asia/Kolkata'))).date():
                return error('A check-in is already recorded for today', 409)
        except Exception:
            pass
    return respond(record_attendance(user_id, user_id, 'CHECK_IN', mode, now, 'SELF', str(payload.get('note', ''))[:500] or None), 201)


@api.post('/attendance/check-out')
@require_auth
def attendance_check_out():
    user_id, now = str(g.user['_id']), now_utc()
    latest = collection('attendance_events').find_one({'userId': user_id, 'eventType': {'$in': ['CHECK_IN', 'CHECK_OUT', 'MODE_CHANGE']},
        'occurredAt': {'$gte': now - timedelta(hours=36)}}, sort=[('occurredAt', -1)])
    if not latest or latest['eventType'] not in {'CHECK_IN', 'MODE_CHANGE'}:
        return error('Check in before checking out', 409)
    return respond(record_attendance(user_id, user_id, 'CHECK_OUT', latest.get('mode'), now, 'SELF'), 201)


@api.post('/attendance/mode')
@require_auth
def attendance_mode():
    payload = body_json() or {}
    mode = str(payload.get('mode', ''))
    if mode not in ATTENDANCE_MODES - {'LEAVE', 'ABSENT'}:
        return error('Choose a valid attendance mode')
    user_id, now = str(g.user['_id']), now_utc()
    latest = collection('attendance_events').find_one({'userId': user_id, 'eventType': {'$in': ['CHECK_IN', 'CHECK_OUT', 'MODE_CHANGE']},
        'occurredAt': {'$gte': now - timedelta(hours=36)}}, sort=[('occurredAt', -1)])
    if not latest or latest['eventType'] not in {'CHECK_IN', 'MODE_CHANGE'}:
        return error('Check in before changing attendance mode', 409)
    return respond(record_attendance(user_id, user_id, 'MODE_CHANGE', mode, now, 'SELF', str(payload.get('note', ''))[:500] or None), 201)


@api.post('/attendance/override')
@roles('ADMIN')
def attendance_override():
    payload = body_json() or {}
    user_id, mode, raw_at = str(payload.get('userId', '')), str(payload.get('mode', '')), str(payload.get('occurredAt', ''))
    if mode not in ATTENDANCE_MODES:
        return error('Attendance mode is invalid')
    user = get_user(user_id)
    if not user:
        return error('Employee not found', 404)
    try:
        at = datetime.fromisoformat(raw_at.replace('Z', '+00:00'))
        if at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
    except ValueError:
        return error('Attendance timestamp is invalid')
    return respond(record_attendance(user_id, str(g.user['_id']), 'OVERRIDE', mode, at.astimezone(timezone.utc), 'ADMIN', str(payload.get('reason', ''))[:1000]), 201)


@api.post('/attendance/<event_id>/verify')
@roles('ADMIN', 'MANAGER')
def verify_attendance(event_id):
    event = collection('attendance_events').find_one({'_id': event_id})
    if not event:
        return error('Attendance event not found', 404)
    if g.user['role'] == 'MANAGER' and not in_manager_scope(event['userId'], g.user):
        return error('Employee is outside your assigned team', 403)
    if collection('attendance_events').find_one({'verifiedEventId': event_id}):
        return error('This event has already been verified', 409)
    payload = body_json() or {}
    return respond(record_attendance(event['userId'], str(g.user['_id']), 'VERIFY', event.get('mode'), now_utc(), g.user['role'],
        str(payload.get('note', ''))[:1000] or None, event_id), 201)


@api.get('/leave')
@require_auth
def list_leave():
    query = {}
    ids = visible_user_ids(g.user)
    if ids is not None:
        query['userId'] = {'$in': ids}
    if request.args.get('status') in {'PENDING', 'APPROVED', 'REJECTED'}:
        query['status'] = request.args['status']
    rows = list(collection('leave_requests').find(query).sort([('status', 1), ('startDate', 1)]).limit(500))
    users = {u['_id']: u.get('name', '') for u in collection('users').find({'_id': {'$in': list({r['userId'] for r in rows})}}, {'name': 1})}
    for row in rows:
        row['user'] = {'id': row['userId'], 'name': users.get(row['userId'], '')}
    return respond(rows)


@api.post('/leave')
@require_auth
def create_leave():
    payload = body_json() or {}
    leave_type, reason = str(payload.get('type', '')), str(payload.get('reason', '')).strip()
    if leave_type not in LEAVE_TYPES or not reason or len(reason) > 2000:
        return error('Leave type and a reason are required')
    try:
        start, end = date_value(payload.get('startDate', '')), date_value(payload.get('endDate', ''))
    except ValueError as exc:
        return error(str(exc))
    if end < start:
        return error('End date must not precede start date')
    user_id = str(g.user['_id'])
    overlap = collection('leave_requests').find_one({'userId': user_id, 'status': 'PENDING', 'startDate': {'$lte': end}, 'endDate': {'$gte': start}})
    if overlap:
        return error('A pending leave request overlaps these dates', 409)
    record = {'_id': str(uuid.uuid4()), 'userId': user_id, 'type': leave_type, 'startDate': start, 'endDate': end,
        'reason': reason, 'status': 'PENDING', 'reviewerId': None, 'reviewedAt': None, 'reviewFeedback': None, 'createdAt': now_utc()}
    collection('leave_requests').insert_one(record)
    audit('LeaveRequest', record['_id'], 'CREATE', new=record)
    return respond(record, 201)


@api.post('/leave/<request_id>/review')
@roles('ADMIN', 'MANAGER')
def review_leave(request_id):
    payload = body_json() or {}
    status = str(payload.get('status', ''))
    if status not in {'APPROVED', 'REJECTED'}:
        return error('Review status must be APPROVED or REJECTED')
    leave = collection('leave_requests').find_one({'_id': request_id})
    if not leave:
        return error('Leave request not found', 404)
    if g.user['role'] == 'MANAGER' and not in_manager_scope(leave['userId'], g.user):
        return error('Employee is outside your assigned team', 403)
    updated = collection('leave_requests').find_one_and_update({'_id': request_id, 'status': 'PENDING'}, {'$set': {
        'status': status, 'reviewerId': str(g.user['_id']), 'reviewedAt': now_utc(), 'reviewFeedback': str(payload.get('feedback', ''))[:1000] or None}}, return_document=ReturnDocument.AFTER)
    if not updated:
        return error('This request has already been reviewed', 409)
    audit('LeaveRequest', request_id, 'REVIEW', old={'status': 'PENDING'}, new={'status': status, 'reviewFeedback': updated.get('reviewFeedback')})
    return respond(updated)


@api.get('/shifts')
@require_auth
def list_shifts():
    if g.user['role'] == 'ADMIN':
        return respond(list(collection('shifts').find({'archivedAt': None}).sort('name', 1)))
    query = {'userId': str(g.user['_id'])} if g.user['role'] == 'EMPLOYEE' else {'userId': {'$in': visible_user_ids(g.user)}}
    rows = list(collection('user_shifts').find(query).sort('effectiveFrom', -1).limit(500))
    for row in rows:
        row['shift'] = collection('shifts').find_one({'_id': row['shiftId']})
        person = get_user(row['userId'])
        if person:
            row['user'] = {'id': person['_id'], 'name': person['name']}
    return respond(rows)


@api.post('/shifts')
@roles('ADMIN')
def create_shift():
    payload = body_json() or {}
    name = str(payload.get('name', '')).strip()
    start, end = str(payload.get('startLocalTime', '')), str(payload.get('endLocalTime', ''))
    if not name or len(name) > 100 or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', start) or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', end):
        return error('Shift name and local start/end times are required')
    try:
        late_grace, early_grace = int(payload.get('lateGraceMinutes', 0)), int(payload.get('earlyGraceMinutes', 0))
    except (TypeError, ValueError):
        return error('Grace periods must be whole minutes from 0 to 240')
    if not 0 <= late_grace <= 240 or not 0 <= early_grace <= 240:
        return error('Grace periods must be whole minutes from 0 to 240')
    shift = {'_id': str(uuid.uuid4()), 'name': name, 'timezone': str(payload.get('timezone', 'Asia/Kolkata')),
        'startLocalTime': start, 'endLocalTime': end, 'lateGraceMinutes': late_grace,
        'earlyGraceMinutes': early_grace, 'archivedAt': None}
    collection('shifts').insert_one(shift)
    return respond(shift, 201)


@api.post('/shifts/assign')
@roles('ADMIN')
def assign_shift():
    payload = body_json() or {}
    user_id, shift_id = str(payload.get('userId', '')), str(payload.get('shiftId', ''))
    if not get_user(user_id) or not collection('shifts').find_one({'_id': shift_id, 'archivedAt': None}):
        return error('Employee or shift not found', 404)
    try:
        start = date.fromisoformat(str(payload.get('effectiveFrom', ''))).isoformat()
        end = date.fromisoformat(str(payload['effectiveTo'])).isoformat() if payload.get('effectiveTo') else None
    except ValueError:
        return error('Effective dates must use YYYY-MM-DD')
    if end and end < start:
        return error('Effective end date must not precede start date')
    assignment = {'_id': str(uuid.uuid4()), 'userId': user_id, 'shiftId': shift_id, 'effectiveFrom': start, 'effectiveTo': end}
    collection('user_shifts').insert_one(assignment)
    return respond(assignment, 201)
