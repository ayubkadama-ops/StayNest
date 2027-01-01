import json
import hashlib
import ipaddress
import logging
import os
import re
import secrets
from functools import wraps
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

import bcrypt
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.contrib import messages
from django.db import DatabaseError, IntegrityError, connection, transaction
from django.http import Http404, HttpResponse, HttpResponseForbidden
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.cache import never_cache
from urllib.parse import urlencode, unquote, urlparse
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen
from django.views.decorators.http import require_http_methods

SECTIONS = {'overview', 'users', 'access', 'agents', 'businesses', 'listings', 'posts', 'badges', 'bookings', 'verifications', 'reviews', 'reports', 'audit', 'settings', 'analytics', 'monetization'}
SETTING_KEYS = {'site_name', 'site_logo_url', 'contact_email', 'contact_phone', 'social_facebook_url', 'social_instagram_url', 'social_linkedin_url', 'social_tiktok_url', 'social_whatsapp_url', 'social_youtube_url', 'timezone', 'maintenance_mode', 'maintenance_message'}
ROLES = {'tenant', 'property_owner', 'agent', 'agency', 'developer', 'verification_officer', 'administrator'}
ROLE_LABELS = (
    ('tenant', 'Tenant'),
    ('property_owner', 'Property owner'),
    ('agent', 'Agent'),
    ('agency', 'Agency'),
    ('developer', 'Developer'),
    ('verification_officer', 'Verification officer'),
    ('administrator', 'Administrator'),
)
FOUNDER_ASSIGNED_ROLES = {'agency', 'developer', 'verification_officer', 'administrator'}
ADMIN_FEATURES = [
    ('overview', 'Overview', 'View marketplace summary metrics.'),
    ('users', 'People and accounts', 'View and manage non-administrator accounts.'),
    ('access', 'Roles and access', 'Assign non-administrator roles to accounts.'),
    ('agents', 'Agent approvals', 'Review agent and sub-agent applications.'),
    ('businesses', 'Organizations', 'Review agency and developer verification applications.'),
    ('listings', 'Listings', 'Review and moderate property listings.'),
    ('posts', 'Posts', 'Review and moderate marketplace posts.'),
    ('badges', 'Agent badges', 'Assign or remove agent badges.'),
    ('bookings', 'Bookings', 'View and update reservation status.'),
    ('verifications', 'Identity checks', 'Review identity and agent verification requests.'),
    ('reviews', 'Reviews', 'Moderate verified property and agent reviews.'),
    ('reports', 'Safety reports', 'Review and resolve safety reports.'),
    ('audit', 'Audit logs and technical alerts', 'View administrative activity logs and grouped security alerts.'),
    ('settings', 'Settings and controls', 'Manage marketplace settings and announcements.'),
    ('analytics', 'Analytics', 'View marketplace analytics and insights.'),
    ('monetization', 'Monetization plans', 'Configure future subscriptions and featured-placement offers; payments remain disabled.'),
]
ADMIN_FEATURE_GROUPS = [
    ('Dashboard', ('overview',)),
    ('People and access', ('users', 'access')),
    ('Marketplace operations', ('agents', 'businesses', 'listings', 'posts', 'badges', 'bookings', 'verifications', 'reviews')),
    ('Safety and platform', ('reports', 'audit', 'settings', 'analytics')),
    ('Business model', ('monetization',)),
]
CONSOLE_SECTIONS = [
    ('overview', 'Founder dashboard'),
    ('users', 'People and access'),
    ('access', 'Roles and security'),
    ('agents', 'Agent approvals'),
    ('businesses', 'Organizations'),
    ('listings', 'Listings moderation'),
    ('posts', 'Posts moderation'),
    ('badges', 'Agent badges'),
    ('bookings', 'Reservations'),
    ('verifications', 'Identity checks'),
    ('reviews', 'Reviews moderation'),
    ('reports', 'Safety reports'),
    ('recovery', 'Password recovery'),
    ('audit', 'Audit and security'),
    ('settings', 'Settings and controls'),
    ('analytics', 'Analytics'),
    ('monetization', 'Monetization plans'),
]
ADMIN_SECTION_KEYS = {key for key, _ in CONSOLE_SECTIONS}
ADMIN_ACTION_FEATURES = {
    'user-status': 'users',
    'user-hard-delete': 'users',
    'mfa-reset': 'users',
    'account-unlock': 'users',
    'recovery-request': 'users',
    'user-role': 'access',
    'agent-status': 'agents',
    'business-status': 'businesses',
    'business-publishing': 'businesses',
    'business-document': 'businesses',
    'badge': 'badges',
    'report-status': 'reports',
    'review-status': 'reviews',
    'security-alert-status': 'audit',
    'listing-duplicate-decision': 'listings',
    'listing-status': 'listings',
    'listing-verification': 'listings',
    'listing-details-save': 'listings',
    'listing-document': 'listings',
    'user-profile-save': 'users',
    'post-status': 'posts',
    'booking-status': 'bookings',
    'verification-status': 'verifications',
    'verification-document': 'verifications',
    'feature': 'settings',
    'email-template': 'settings',
    'ip-rule': 'settings',
    'ip-rule-delete': 'settings',
    'setting': 'settings',
    'monetization-plan': 'monetization',
    'subscription-status': 'monetization',
    'manual-subscription': 'monetization',
}
FOUNDER_ONLY_ACTIONS = {'admin-create', 'admin-access-save', 'admin-delete'}
logger = logging.getLogger(__name__)

def rows(sql, params=()):
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        columns = [column[0] for column in cursor.description or []]
        return [dict(zip(columns, row)) for row in cursor.fetchall()]

def scalar(sql, params=()):
    result = rows(sql, params)
    return next(iter(result[0].values()), 0) if result else 0

def load_founder_profile():
    result = rows(
        'SELECT username,password_hash,display_name,email,phone,avatar_url FROM admin_founder_profile WHERE id=%s',
        [1],
    )
    return result[0] if result else None

def environment_founder_profile():
    return {
        'username': os.getenv('ADMIN_GATE_USERNAME', ''),
        'password_hash': os.getenv('ADMIN_GATE_PASSWORD_HASH', ''),
        'display_name': os.getenv('ADMIN_GATE_USERNAME', '') or 'Founder administrator',
        'email': '',
        'phone': '',
        'avatar_url': '',
    }

def founder_credentials():
    return load_founder_profile() or environment_founder_profile()

def is_founder_session(request):
    return request.session.get('admin_is_founder') is True or not request.session.get('admin_user_id')

def admin_feature_permissions(request):
    if is_founder_session(request):
        return ADMIN_SECTION_KEYS
    user_id = request.session.get('admin_user_id')
    if not user_id:
        return set()
    if not rows('SELECT user_id FROM admin_access_profiles WHERE user_id=%s', [user_id]):
        return ADMIN_SECTION_KEYS
    return {
        row['permission_key']
        for row in rows(
            'SELECT permission_key FROM admin_access_permissions WHERE user_id=%s',
            [user_id],
        )
    }

def admin_has_feature_access(request, feature):
    return is_founder_session(request) or feature in admin_feature_permissions(request)

def founder_required(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if not is_founder_session(request):
            return HttpResponseForbidden('Founder administrator access required.')
        return view(request, *args, **kwargs)
    return wrapped

def feature_required(feature):
    def decorate(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            if not admin_has_feature_access(request, feature):
                return HttpResponseForbidden('You do not have access to this administrator feature.')
            return view(request, *args, **kwargs)
        return wrapped
    return decorate

def execute(sql, params=()):
    with connection.cursor() as cursor:
        cursor.execute(sql, params)

def ensure_role_id(role):
    if role not in ROLES:
        raise ValueError('Invalid role')
    execute(
        'INSERT INTO roles (name) VALUES (%s) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
        [role],
    )
    role_rows = rows('SELECT id FROM roles WHERE name=%s', [role])
    if not role_rows:
        raise ValueError(f'The {role} role could not be created or loaded')
    return role_rows[0]['id']

def strong_password(value):
    return (
        isinstance(value, str)
        and 12 <= len(value) <= 200
        and sum(bool(pattern.search(value)) for pattern in (
            re.compile(r'[a-z]'),
            re.compile(r'[A-Z]'),
            re.compile(r'\d'),
            re.compile(r'[^A-Za-z0-9]'),
        )) >= 3
    )

def audit(action_name, entity_type, entity_id=None, metadata=None, actor_user_id=None):
    execute(
        'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, ip_address, user_agent, metadata) VALUES (%s, %s, %s, %s, NULL, %s, %s)',
        [actor_user_id, action_name, entity_type, entity_id, 'django-admin', json.dumps(metadata or {})],
    )

def manual_subscription_change(user_id, audience, action_name, plan_key, duration_months, ends_on):
    user_rows = rows('SELECT id FROM users WHERE id=%s FOR UPDATE', [user_id])
    if not user_rows:
        raise ValueError('The selected user no longer exists')
    current_rows = rows(
        """SELECT id,plan_key,plan_name,status,subscription_status,expires_at
           FROM professional_subscriptions
           WHERE user_id=%s AND audience=%s
             AND (status='active' OR subscription_status IN ('active','grace'))
           ORDER BY starts_at DESC,id DESC LIMIT 1 FOR UPDATE""",
        [user_id, audience],
    )
    current = current_rows[0] if current_rows else None
    before = None
    if current:
        before = {
            'id': int(current['id']),
            'planKey': current['plan_key'],
            'planName': current['plan_name'],
            'status': current.get('subscription_status') or current['status'],
            'expiresAt': str(current['expires_at']) if current.get('expires_at') else None,
        }

    if action_name == 'cancel':
        if not current:
            raise ValueError('There is no active subscription to cancel')
        execute(
            """UPDATE professional_subscriptions
               SET status='cancelled',subscription_status='cancelled',source='admin',
                   grace_ends_at=NULL WHERE id=%s""",
            [current['id']],
        )
        return int(current['id']), before, {**before, 'status': 'cancelled'}

    months = None
    if duration_months:
        try:
            months = int(duration_months)
        except (TypeError, ValueError) as error:
            raise ValueError('Subscription duration must be between 1 and 120 months') from error
        if months < 1 or months > 120 or str(months) != str(duration_months).strip():
            raise ValueError('Subscription duration must be between 1 and 120 whole months')
    custom_end = None
    if ends_on:
        try:
            parsed_end = datetime.strptime(ends_on, '%Y-%m-%d').date()
        except (TypeError, ValueError) as error:
            raise ValueError('Enter a valid custom end date') from error
        if parsed_end <= date.today():
            raise ValueError('The custom end date must be in the future')
        custom_end = f'{parsed_end.isoformat()} 23:59:59'
    if action_name == 'extend':
        if not current:
            raise ValueError('There is no active subscription to extend')
        if months is None and not custom_end:
            raise ValueError('Enter a duration or custom end date')
        if custom_end and current.get('expires_at') and str(current['expires_at']) >= custom_end:
            raise ValueError('The new end date must be later than the current end date')
        if custom_end:
            execute(
                """UPDATE professional_subscriptions SET expires_at=%s,
                   status='active',subscription_status='active',source='admin',
                   grace_ends_at=NULL WHERE id=%s""",
                [custom_end, current['id']],
            )
        else:
            execute(
                """UPDATE professional_subscriptions SET
                   expires_at=DATE_ADD(COALESCE(expires_at,UTC_TIMESTAMP()),INTERVAL %s MONTH),
                   status='active',subscription_status='active',source='admin',
                   grace_ends_at=NULL WHERE id=%s""",
                [months, current['id']],
            )
        after_rows = rows('SELECT expires_at FROM professional_subscriptions WHERE id=%s', [current['id']])
        after = {**before, 'status': 'active', 'expiresAt': str(after_rows[0]['expires_at'])}
        return int(current['id']), before, after

    if action_name not in {'activate', 'change_plan'}:
        raise ValueError('Choose a valid subscription action')
    if months is None and not custom_end:
        raise ValueError('Enter a duration or custom end date')
    plan_rows = rows(
        """SELECT plan_key, name, price_amount, currency, billing_interval, features_json
           FROM monetization_plans WHERE plan_key=%s AND audience=%s AND is_enabled=TRUE""",
        [plan_key, audience],
    )
    if not plan_rows:
        raise ValueError('The selected plan is unavailable for this user')
    plan = plan_rows[0]
    features = plan['features_json']
    if not isinstance(features, str):
        features = json.dumps(features or {}, ensure_ascii=False)
    if current:
        execute(
            """UPDATE professional_subscriptions
               SET status='expired',subscription_status='expired',grace_ends_at=NULL
               WHERE user_id=%s AND audience=%s AND status='active'""",
            [user_id, audience],
        )
    if custom_end:
        execute(
            """INSERT INTO professional_subscriptions
               (user_id,audience,plan_key,plan_name,amount,currency,billing_interval,
                features_snapshot_json,status,subscription_status,source,starts_at,expires_at,grace_ends_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'active','active','admin',UTC_TIMESTAMP(),%s,NULL)""",
            [user_id, audience, plan['plan_key'], plan['name'], plan['price_amount'],
             plan['currency'], plan['billing_interval'], features, custom_end],
        )
    else:
        execute(
            """INSERT INTO professional_subscriptions
               (user_id,audience,plan_key,plan_name,amount,currency,billing_interval,
                features_snapshot_json,status,subscription_status,source,starts_at,expires_at,grace_ends_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'active','active','admin',UTC_TIMESTAMP(),
                       DATE_ADD(UTC_TIMESTAMP(),INTERVAL %s MONTH),NULL)""",
            [user_id, audience, plan['plan_key'], plan['name'], plan['price_amount'],
             plan['currency'], plan['billing_interval'], features, months],
        )
    created_rows = rows('SELECT LAST_INSERT_ID() id')
    subscription_id = int(created_rows[0]['id'])
    after_rows = rows(
        'SELECT expires_at FROM professional_subscriptions WHERE id=%s',
        [subscription_id],
    )
    after = {
        'id': subscription_id,
        'planKey': plan['plan_key'],
        'planName': plan['name'],
        'status': 'active',
        'expiresAt': str(after_rows[0]['expires_at']) if after_rows[0]['expires_at'] else None,
    }
    return subscription_id, before, after

def invalidate_api_sessions(user_id):
    for row in rows('SELECT sid,data FROM web_sessions'):
        try:
            session_user_id = int(json.loads(row['data']).get('user', {}).get('id') or 0)
        except (TypeError, ValueError, json.JSONDecodeError):
            continue
        if session_user_id == int(user_id):
            execute('DELETE FROM web_sessions WHERE sid=%s', [row['sid']])

def invalidate_founder_api_sessions():
    for row in rows('SELECT sid,data FROM web_sessions'):
        try:
            session_data = json.loads(row['data'])
        except (TypeError, ValueError, json.JSONDecodeError):
            continue
        if session_data.get('adminGate') is True:
            execute('DELETE FROM web_sessions WHERE sid=%s', [row['sid']])

def purge_user_account(user_id):
    relations = rows(
        """SELECT kcu.TABLE_NAME child_table,kcu.COLUMN_NAME child_column,
                  kcu.REFERENCED_TABLE_NAME parent_table,kcu.REFERENCED_COLUMN_NAME parent_column,
                  column_info.IS_NULLABLE child_nullable,referential.DELETE_RULE delete_rule
           FROM information_schema.KEY_COLUMN_USAGE kcu
           JOIN information_schema.COLUMNS column_info
             ON column_info.TABLE_SCHEMA=kcu.TABLE_SCHEMA
            AND column_info.TABLE_NAME=kcu.TABLE_NAME
            AND column_info.COLUMN_NAME=kcu.COLUMN_NAME
           JOIN information_schema.REFERENTIAL_CONSTRAINTS referential
             ON referential.CONSTRAINT_SCHEMA=kcu.CONSTRAINT_SCHEMA
            AND referential.CONSTRAINT_NAME=kcu.CONSTRAINT_NAME
           WHERE kcu.CONSTRAINT_SCHEMA=DATABASE() AND kcu.REFERENCED_TABLE_NAME IS NOT NULL"""
    )
    primary_key_cache = {}
    visited = set()

    def identifier(value):
        if not re.fullmatch(r'[A-Za-z0-9_]+', value or ''):
            raise ValueError('Unsafe database identifier in account cleanup')
        return f'`{value}`'

    def primary_key_columns(table_name):
        if table_name not in primary_key_cache:
            primary_key_cache[table_name] = [column['column_name'] for column in rows(
                "SELECT COLUMN_NAME column_name FROM information_schema.COLUMNS "
                "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=%s AND COLUMN_KEY='PRI' "
                'ORDER BY ORDINAL_POSITION',
                [table_name],
            )]
        if not primary_key_cache[table_name]:
            raise ValueError(f'Cannot permanently delete rows without a primary key: {table_name}')
        return primary_key_cache[table_name]

    def purge_row(table_name, key_values):
        marker = (table_name, tuple(sorted(key_values.items())))
        if marker in visited:
            return
        visited.add(marker)
        for relation in relations:
            if relation['parent_table'] != table_name or relation['parent_column'] not in key_values:
                continue
            child_table = relation['child_table']
            child_column = relation['child_column']
            parent_value = key_values[relation['parent_column']]
            delete_rule = str(relation['delete_rule']).upper()
            if delete_rule == 'SET NULL' or (relation['child_nullable'] == 'YES' and delete_rule != 'CASCADE'):
                execute(
                    f'UPDATE {identifier(child_table)} SET {identifier(child_column)}=NULL WHERE {identifier(child_column)}=%s',
                    [parent_value],
                )
                continue

            key_columns = primary_key_columns(child_table)
            selected_keys = ','.join(f'{identifier(column)} AS {identifier(f"pk_{index}")}' for index, column in enumerate(key_columns))
            child_rows = rows(
                f'SELECT {selected_keys} FROM {identifier(child_table)} WHERE {identifier(child_column)}=%s',
                [parent_value],
            )
            for child_row in child_rows:
                child_values = {column: child_row[f'pk_{index}'] for index, column in enumerate(key_columns)}
                purge_row(child_table, child_values)
                predicates = [f'{identifier(child_column)}=%s']
                parameters = [parent_value]
                for index, column in enumerate(key_columns):
                    predicates.append(f'{identifier(column)}=%s')
                    parameters.append(child_values[column])
                execute(f'DELETE FROM {identifier(child_table)} WHERE {" AND ".join(predicates)}', parameters)

    purge_row('users', {'id': int(user_id)})
    execute('DELETE FROM users WHERE id=%s', [int(user_id)])

def admin_required(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if not request.session.get('admin_authenticated'):
            return redirect(f'/admin/login/?next={request.path}')
        user_id = request.session.get('admin_user_id')
        if user_id and not scalar(
            """SELECT COUNT(*) FROM users u
               JOIN user_roles ur ON ur.user_id=u.id
               JOIN roles r ON r.id=ur.role_id
               WHERE u.id=%s AND u.status='active' AND r.name='administrator'""",
            [user_id],
        ):
            request.session.flush()
            return redirect(f'/admin/login/?next={request.path}')
        return view(request, *args, **kwargs)
    return wrapped

def login_view(request):
    if request.session.get('admin_authenticated'):
        return redirect('/admin/')
    username = ''
    if request.method == 'POST':
        username = request.POST.get('username', '').strip()
        password_text = request.POST.get('password', '')
        password = password_text.encode()
        profile = founder_credentials()
        expected_username = str(profile.get('username') or '')
        expected_email = str(profile.get('email') or '')
        password_hash = str(profile.get('password_hash') or '').encode()
        founder_identifier = username.casefold() in {
            expected_username.casefold(),
            expected_email.casefold(),
        } - {''}
        founder_valid = False
        if founder_identifier and password_hash and len(password_text) <= 200:
            try:
                founder_valid = bcrypt.checkpw(password, password_hash)
            except (TypeError, ValueError):
                founder_valid = False
        if founder_valid:
            request.session.cycle_key()
            request.session['admin_authenticated'] = True
            request.session['admin_is_founder'] = True
            request.session.pop('admin_user_id', None)
            request.session['admin_label'] = username
            request.session['admin_username'] = expected_username
            request.session['admin_name'] = profile.get('display_name') or expected_username
            request.session['admin_avatar_url'] = profile.get('avatar_url') or ''
            next_url = request.GET.get('next', '')
            if not url_has_allowed_host_and_scheme(next_url, allowed_hosts={request.get_host()}, require_https=request.is_secure()):
                next_url = '/admin/'
            return redirect(next_url)

        if not founder_identifier:
            account_rows = rows(
                """SELECT u.id,u.username,u.email,u.password_hash,u.email_verified_at,u.mfa_enabled,
                          COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) display_name
                   FROM users u
                   JOIN user_roles ur ON ur.user_id=u.id
                   JOIN roles r ON r.id=ur.role_id
                   LEFT JOIN user_profiles p ON p.user_id=u.id
                   WHERE (LOWER(u.username)=LOWER(%s) OR LOWER(u.email)=LOWER(%s))
                     AND u.status='active' AND r.name='administrator'
                   ORDER BY CASE WHEN LOWER(u.username)=LOWER(%s) THEN 0 ELSE 1 END
                   LIMIT 1""",
                [username, username, username],
            )
            account = account_rows[0] if account_rows else None
            try:
                account_valid = bool(account and account.get('password_hash') and len(password_text) <= 200) and bcrypt.checkpw(
                    password,
                    str(account['password_hash']).encode(),
                )
            except (TypeError, ValueError):
                account_valid = False
            if account_valid and account.get('mfa_enabled'):
                messages.error(request, 'This administrator account requires multi-factor authentication. Contact the Founder Console for assistance.')
            elif account_valid:
                request.session.cycle_key()
                request.session['admin_authenticated'] = True
                request.session['admin_is_founder'] = False
                request.session['admin_user_id'] = account['id']
                request.session.pop('admin_label', None)
                request.session.pop('admin_avatar_url', None)
                request.session['admin_username'] = account.get('username') or username
                request.session['admin_name'] = account.get('display_name') or account.get('username') or username
                execute('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=%s', [account['id']])
                next_url = request.GET.get('next', '')
                if not url_has_allowed_host_and_scheme(next_url, allowed_hosts={request.get_host()}, require_https=request.is_secure()):
                    next_url = '/admin/'
                return redirect(next_url)
            else:
                messages.error(request, 'Invalid administrator credentials.')
        else:
            messages.error(request, 'Invalid administrator credentials.')
    return render(request, 'login.html', {'username': username})

@require_http_methods(['POST'])
def logout_view(request):
    request.session.flush()
    return redirect('/admin/login/')

@admin_required
@never_cache
@require_http_methods(['GET'])
def document_preview(request, verification_id):
    if not (
        admin_has_feature_access(request, 'verifications')
        or admin_has_feature_access(request, 'listings')
    ):
        return HttpResponseForbidden('You do not have access to review identity documents.')

    token = request.GET.get('token', '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        return HttpResponse('The secure document link is invalid or expired. Reopen it from the admin queue.', status=404)
    document_kind = request.GET.get('kind', 'front')
    if document_kind not in {'front', 'back', 'selfie'}:
        return HttpResponse('The requested identity document is unavailable. Reopen it from the admin queue.', status=404)

    marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
    origin = urlparse(marketplace_url)
    if (
        not origin.netloc
        or origin.scheme not in {'http', 'https'}
        or origin.username
        or origin.password
        or (os.getenv('NODE_ENV') == 'production' and origin.scheme != 'https')
    ):
        logger.error('Identity document preview is unavailable because MARKETPLACE_URL is invalid.')
        return HttpResponse('Document preview is unavailable. Contact the system administrator.', status=502)

    document_query = {'token': token}
    if document_kind != 'front':
        document_query['kind'] = document_kind
    document_url = (
        f'{marketplace_url}/api/admin/verifications/{verification_id}/document'
        f'?{urlencode(document_query)}'
    )
    upstream_request = URLRequest(
        document_url,
        headers={'Accept': 'application/pdf,image/jpeg,image/png'},
    )
    try:
        with urlopen(upstream_request, timeout=20) as upstream:
            content_type = upstream.headers.get_content_type()
            if content_type not in {'application/pdf', 'image/jpeg', 'image/png'}:
                logger.error('Identity document endpoint returned unsupported content type for verification %s.', verification_id)
                return HttpResponse('The stored document format cannot be previewed.', status=502)
            content = upstream.read(8 * 1024 * 1024 + 1)
            if len(content) > 8 * 1024 * 1024:
                logger.error('Identity document exceeds the preview size limit for verification %s.', verification_id)
                return HttpResponse('The stored document exceeds the preview size limit.', status=413)
    except HTTPError as error:
        logger.warning('Identity document preview request failed for verification %s with HTTP %s.', verification_id, error.code)
        if error.code == 404:
            return HttpResponse('The secure document link expired or the document is unavailable. Reopen it from the admin queue.', status=410)
        return HttpResponse('Document preview is temporarily unavailable. Reopen it from the admin queue.', status=502)
    except (URLError, TimeoutError, OSError) as error:
        logger.warning('Identity document preview request failed for verification %s: %s', verification_id, error)
        return HttpResponse('Document preview is temporarily unavailable. Reopen it from the admin queue.', status=502)

    extension = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png'}[content_type]
    response = HttpResponse(content, content_type=content_type)
    response['Cache-Control'] = 'private, no-store, max-age=0'
    suffix = '' if document_kind == 'front' else f'-{document_kind}'
    response['Content-Disposition'] = f'inline; filename="verification-{verification_id}{suffix}.{extension}"'
    response['Referrer-Policy'] = 'no-referrer'
    response['X-Content-Type-Options'] = 'nosniff'
    return response

@admin_required
@never_cache
def dashboard(request):
    is_founder = is_founder_session(request)
    permissions = admin_feature_permissions(request)
    available_sections = [item for item in CONSOLE_SECTIONS if item[0] in permissions]
    if not available_sections:
        return render(request, 'admin_no_access.html', {
            'admin_name': request.session.get('admin_name') or request.session.get('admin_username') or 'Administrator',
        })
    section = request.GET.get('section', 'overview')
    if section not in SECTIONS:
        section = 'overview'
    if section not in permissions:
        return redirect(f'/admin/?section={available_sections[0][0]}')
    data = {'section': section, 'sections': available_sections, 'is_founder': is_founder, 'can_manage_users': is_founder or 'users' in permissions, 'agent_decisions': [('approved', 'Approve'), ('rejected', 'Reject')], 'subscription_audiences': ['owners', 'agents'], 'stats': {}, 'rows': [], 'duplicate_candidates': [], 'duplicate_error': '', 'duplicate_decisions_available': True, 'access_rows': [], 'admin_rows': [], 'agents': [], 'businesses': [], 'badges': [], 'reports': [], 'reviews': [], 'security_alerts': [], 'settings': [], 'footer_settings': [], 'features': [], 'templates': [], 'rules': [], 'error': '', 'marketplace_url': os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')}
    business_status = request.GET.get('business_status', 'pending')
    if business_status not in {'pending', 'verified', 'rejected', 'all'}:
        business_status = 'pending'
    data['business_status'] = business_status
    data['founder_name'] = request.session.get('admin_name') or request.session.get('admin_label') or 'Founder administrator'
    data['founder_username'] = request.session.get('admin_username') or request.session.get('admin_label') or ''
    try:
        if section == 'overview':
            data['stats'] = {
                'Total people': scalar("SELECT COUNT(*) FROM users WHERE status!='deleted'"),
                'Pending accounts': scalar("SELECT COUNT(*) FROM users WHERE status='pending'"),
                'Agent approvals': scalar("SELECT COUNT(DISTINCT u.id) FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.name='agent' AND u.status='pending'"),
                'Active agents': scalar("SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE r.name='agent' AND u.status='active'"),
                'Published homes': scalar("SELECT COUNT(*) FROM listings WHERE status='published'"),
                'Pending bookings': scalar("SELECT COUNT(*) FROM bookings WHERE status='pending'"),
                'Audit events today': scalar('SELECT COUNT(*) FROM audit_logs WHERE created_at>=UTC_DATE()'),
            }
            account_filter = '' if is_founder else "AND NOT EXISTS (SELECT 1 FROM user_roles admin_ur JOIN roles admin_r ON admin_r.id=admin_ur.role_id WHERE admin_ur.user_id=u.id AND admin_r.name='administrator')"
            data['rows'] = rows(f"SELECT u.id,u.email,u.status,u.created_at,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.status IN ('pending','suspended') {account_filter} ORDER BY u.created_at DESC LIMIT 20")
        elif section == 'users':
            data['user_status_options'] = [
                ('pending', 'Pending'),
                ('active', 'Active'),
                ('suspended', 'Suspended'),
                ('deleted', 'Deleted'),
            ]
            user_filters = []
            user_params = []
            if not is_founder:
                user_filters.append(
                    "NOT EXISTS (SELECT 1 FROM user_roles admin_ur "
                    "JOIN roles admin_r ON admin_r.id=admin_ur.role_id "
                    "WHERE admin_ur.user_id=u.id AND admin_r.name='administrator')"
                )
            users_query = request.GET.get('q', '').strip()[:100]
            users_status = request.GET.get('status', '').strip()
            if users_query:
                user_filters.append(
                    "(u.email LIKE %s OR u.phone LIKE %s OR p.first_name LIKE %s OR p.last_name LIKE %s)"
                )
                search_term = f'%{users_query}%'
                user_params.extend([search_term] * 4)
            if users_status in {'pending', 'active', 'suspended', 'deleted'}:
                user_filters.append('u.status=%s')
                user_params.append(users_status)

            users_where = f"WHERE {' AND '.join(user_filters)}" if user_filters else ''
            user_count_query = (
                'SELECT COUNT(*) FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id '
                f'{users_where}'
            )
            users_total = int(scalar(user_count_query, user_params) or 0)
            users_per_page = 100
            users_total_pages = max(1, (users_total + users_per_page - 1) // users_per_page)
            try:
                users_page = max(1, int(request.GET.get('users_page', '1')))
            except (TypeError, ValueError):
                users_page = 1
            users_page = min(users_page, users_total_pages)
            data.update({
                'users_query': users_query,
                'users_status': users_status if users_status in {'pending', 'active', 'suspended', 'deleted'} else '',
                'users_total': users_total,
                'users_page': users_page,
                'users_total_pages': users_total_pages,
            })
            data['rows'] = rows(
                f"""SELECT u.id,u.email,u.phone,u.status,u.last_login_at,u.created_at,
                           COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,
                           COALESCE((SELECT GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ', ')
                                     FROM user_roles ur JOIN roles r ON r.id=ur.role_id
                                     WHERE ur.user_id=u.id), '') roles
                    FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
                    {users_where}
                    ORDER BY u.created_at DESC,u.id DESC
                    LIMIT %s OFFSET %s""",
                [*user_params, users_per_page, (users_page - 1) * users_per_page],
            )
        elif section == 'access':
            data['assignable_roles'] = [
                (role, label) for role, label in ROLE_LABELS
                if is_founder or role not in FOUNDER_ASSIGNED_ROLES
            ]
            account_filter = '' if is_founder else "WHERE NOT EXISTS (SELECT 1 FROM user_roles admin_ur JOIN roles admin_r ON admin_r.id=admin_ur.role_id WHERE admin_ur.user_id=u.id AND admin_r.name='administrator')"
            data['access_rows'] = rows(f"SELECT u.id,u.email,u.status,u.mfa_enabled,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id {account_filter} ORDER BY u.created_at DESC LIMIT 200")
            roles_by_user = {}
            for assigned_role in rows('SELECT ur.user_id,r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id'):
                roles_by_user.setdefault(assigned_role['user_id'], []).append(assigned_role['name'])
            for user in data['access_rows']:
                user['assigned_roles'] = roles_by_user.get(user['id'], [])
            if is_founder:
                data['admin_rows'] = rows(
                    """SELECT u.id,u.username,u.email,u.status,u.mfa_enabled,
                              COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,
                              ap.user_id IS NOT NULL has_access_profile,COUNT(aap.permission_key) permission_count
                       FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
                       LEFT JOIN user_profiles p ON p.user_id=u.id
                       LEFT JOIN admin_access_profiles ap ON ap.user_id=u.id
                       LEFT JOIN admin_access_permissions aap ON aap.user_id=u.id
                       WHERE r.name='administrator'
                       GROUP BY u.id,u.username,u.email,u.status,u.mfa_enabled,p.display_name,p.first_name,p.last_name,ap.user_id
                       ORDER BY u.created_at DESC"""
                )
        elif section == 'agents':
            data['agents'] = rows("SELECT u.id,u.email,u.status user_status,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,sa.id subaccount_id,sa.label,sa.status subaccount_status,main.id main_agent_user_id,COALESCE(mp.display_name,CONCAT(mp.first_name,' ',mp.last_name),main.email) main_agent FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id LEFT JOIN users main ON main.id=sa.main_agent_user_id LEFT JOIN user_profiles mp ON mp.user_id=main.id WHERE r.name='agent' AND (u.status='pending' OR sa.status IN ('pending','active','suspended','revoked')) ORDER BY u.created_at DESC LIMIT 200")
        elif section == 'businesses':
            data['businesses'] = rows(
                """SELECT b.id,b.business_type,b.legal_name,b.registration_number,b.status,b.created_at,
                          u.id owner_user_id,u.email,
                          COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name
                   FROM businesses b JOIN users u ON u.id=b.owner_user_id
                   LEFT JOIN user_profiles p ON p.user_id=u.id
                   WHERE b.business_type IN ('owner','agency','developer')
                     AND (%s='all' OR b.status=%s)
                   ORDER BY b.status='pending' DESC,b.created_at DESC LIMIT 200""",
                [business_status, business_status],
            )
        elif section == 'listings':
            try:
                data['duplicate_candidates'] = rows(
                    """SELECT a.id low_id,b.id high_id,a.title low_title,b.title high_title,
                              a.city low_city,b.city high_city,a.status low_status,b.status high_status,
                              CASE
                                WHEN LOWER(TRIM(a.address_line1))=LOWER(TRIM(b.address_line1))
                                  THEN 'Same normalized street address and city'
                                ELSE 'Same title, property category, description, and city'
                              END match_reason
                       FROM (
                         SELECT id,title,description,address_line1,city,property_type_id,status,deleted_at,updated_at
                         FROM listings
                         WHERE status IN ('pending_review','published','unpublished','rejected')
                           AND deleted_at IS NULL
                         ORDER BY updated_at DESC,id DESC LIMIT 500
                       ) a
                       JOIN (
                         SELECT id,title,description,address_line1,city,property_type_id,status,deleted_at,updated_at
                         FROM listings
                         WHERE status IN ('pending_review','published','unpublished','rejected')
                           AND deleted_at IS NULL
                         ORDER BY updated_at DESC,id DESC LIMIT 500
                       ) b ON a.id<b.id
                       WHERE
                         LOWER(TRIM(a.city))=LOWER(TRIM(b.city))
                         AND (
                           (TRIM(a.address_line1)<>'' AND LOWER(TRIM(a.address_line1))=LOWER(TRIM(b.address_line1)))
                           OR (a.property_type_id=b.property_type_id
                             AND LOWER(TRIM(a.title))=LOWER(TRIM(b.title))
                             AND LOWER(TRIM(a.description))=LOWER(TRIM(b.description)))
                         )
                       ORDER BY a.updated_at DESC,b.updated_at DESC LIMIT 100"""
                )
                if data['duplicate_candidates']:
                    reviewed_conditions = ' OR '.join(
                        '(listing_low_id=%s AND listing_high_id=%s)'
                        for _ in data['duplicate_candidates']
                    )
                    reviewed_params = [
                        value
                        for candidate in data['duplicate_candidates']
                        for value in (candidate['low_id'], candidate['high_id'])
                    ]
                    try:
                        reviewed_pairs = rows(
                            'SELECT listing_low_id,listing_high_id FROM listing_duplicate_reviews WHERE '
                            + reviewed_conditions,
                            reviewed_params,
                        )
                    except DatabaseError:
                        logger.exception('Duplicate listing review history query failed.')
                        data['duplicate_decisions_available'] = False
                        data['duplicate_error'] = (
                            'Duplicate review history is unavailable. Candidate pairs are shown read-only; '
                            'you can still open and review each listing.'
                        )
                    else:
                        reviewed = {
                            (int(item['listing_low_id']), int(item['listing_high_id']))
                            for item in reviewed_pairs
                        }
                        data['duplicate_candidates'] = [
                            candidate for candidate in data['duplicate_candidates']
                            if (int(candidate['low_id']), int(candidate['high_id'])) not in reviewed
                        ]
            except DatabaseError:
                logger.exception('Possible duplicate listing comparison query failed.')
                data['duplicate_error'] = (
                    'Possible duplicate comparisons are temporarily unavailable. '
                    'You can still open and review listings below.'
                )
            listing_tab = request.GET.get('listing_tab', 'review')
            if listing_tab not in {'review', 'available'}:
                listing_tab = 'review'
            listing_status = request.GET.get('listing_status', 'all')
            if listing_tab == 'review' and listing_status not in {'all', 'pending_review', 'draft'}:
                listing_status = 'all'
            if listing_tab == 'available':
                listing_status = 'published'
            listing_query = request.GET.get('listing_q', '').strip()[:100]
            listing_sort = request.GET.get('listing_sort', 'updated')
            listing_sorts = {
                'updated': 'l.updated_at DESC, l.id DESC',
                'oldest': 'l.created_at ASC, l.id ASC',
                'title': 'l.title ASC, l.id ASC',
                'city': 'l.city ASC, l.title ASC, l.id DESC',
                'price_low': 'COALESCE(l.nightly_price,l.monthly_price,l.yearly_price,0) ASC, l.id DESC',
                'price_high': 'COALESCE(l.nightly_price,l.monthly_price,l.yearly_price,0) DESC, l.id DESC',
            }
            if listing_sort not in listing_sorts:
                listing_sort = 'updated'
            listing_where = ['l.deleted_at IS NULL']
            listing_params = []
            if listing_tab == 'available':
                listing_where.append('l.status=%s')
                listing_params.append('published')
            elif listing_status == 'all':
                listing_where.append("l.status IN ('pending_review','draft')")
            else:
                listing_where.append('l.status=%s')
                listing_params.append(listing_status)
            if listing_query:
                listing_where.append('(l.title LIKE %s OR l.city LIKE %s OR COALESCE(p.display_name,CONCAT(p.first_name,\' \',p.last_name),u.email) LIKE %s OR u.email LIKE %s)')
                search_pattern = f'%{listing_query}%'
                listing_params.extend([search_pattern] * 4)
            data['rows'] = rows(
                f"""SELECT l.id,l.title,l.city,l.status,l.currency,l.nightly_price,l.monthly_price,l.yearly_price,
                          l.updated_at,l.created_at,u.id owner_user_id,
                          l.advertising_authorization,l.authorization_notes,l.authorization_attested_at,
                          CASE WHEN v.verification_status='verified' AND v.expires_at<UTC_DATE() THEN 'expired'
                               ELSE COALESCE(v.verification_status,'unverified') END verification_status,
                          COALESCE(v.identity_status,'not_reviewed') identity_status,
                          COALESCE(v.location_status,'not_reviewed') location_status,
                          COALESCE(v.authority_status,'not_reviewed') authority_status,
                          COALESCE(v.documents_status,'not_reviewed') documents_status,
                          v.verified_at,v.expires_at,
                          COALESCE(agent_doc.id,owner_doc.id) owner_document_id,
                          COALESCE(agent_doc.user_id,owner_doc.user_id) owner_document_user_id,
                          COALESCE(agent_doc.document_type,owner_doc.document_type) owner_document_type,
                          COALESCE(agent_doc.status,owner_doc.status) owner_document_status,
                          COALESCE(agent_doc.created_at,owner_doc.created_at) owner_document_created_at,
                          COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name
                   FROM listings l JOIN users u ON u.id=l.owner_user_id
                   LEFT JOIN user_profiles p ON p.user_id=u.id
                   LEFT JOIN listing_verifications v ON v.listing_id=l.id
                   LEFT JOIN (
                     SELECT user_id,MAX(id) latest_id FROM identity_verifications
                     WHERE document_file_key IS NOT NULL GROUP BY user_id
                   ) agent_latest ON agent_latest.user_id=l.agent_user_id
                   LEFT JOIN identity_verifications agent_doc ON agent_doc.id=agent_latest.latest_id
                   LEFT JOIN (
                     SELECT user_id,MAX(id) latest_id FROM identity_verifications
                     WHERE document_file_key IS NOT NULL GROUP BY user_id
                   ) owner_latest ON owner_latest.user_id=l.owner_user_id
                   LEFT JOIN identity_verifications owner_doc ON owner_doc.id=owner_latest.latest_id
                   WHERE {' AND '.join(listing_where)}
                   ORDER BY {listing_sorts[listing_sort]} LIMIT 200""",
                listing_params,
            )
            data['listing_tab'] = listing_tab
            data['listing_status'] = listing_status
            data['listing_query'] = listing_query
            data['listing_sort'] = listing_sort
        elif section == 'posts':
            data['rows'] = rows("SELECT po.id,po.listing_id,po.post_type,po.caption,po.status,po.created_at,l.title listing_title,u.id owner_user_id,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name FROM posts po JOIN listings l ON l.id=po.listing_id JOIN users u ON u.id=l.owner_user_id LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY po.created_at DESC LIMIT 200")
        elif section == 'badges':
            data['badges'] = rows("SELECT u.id,u.email,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,ab.badge_label,ab.expires_at FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP()) WHERE r.name='agent' AND u.status='active' ORDER BY name LIMIT 200")
        elif section == 'bookings':
            data['rows'] = rows("SELECT b.id,b.guest_user_id,b.host_user_id,b.booking_code,b.status,b.check_in,b.check_out,b.total_amount,b.currency,l.title,COALESCE(gp.display_name,guest.email) guest_name,COALESCE(hp.display_name,host.email) host_name FROM bookings b JOIN listings l ON l.id=b.listing_id JOIN users guest ON guest.id=b.guest_user_id LEFT JOIN user_profiles gp ON gp.user_id=guest.id JOIN users host ON host.id=b.host_user_id LEFT JOIN user_profiles hp ON hp.user_id=host.id ORDER BY b.created_at DESC LIMIT 200")
        elif section == 'verifications':
            data['rows'] = rows(
                """SELECT v.id,v.user_id,v.status,v.document_type,v.document_last4,v.created_at,
                          (v.document_file_key IS NOT NULL) has_document,
                          (v.back_document_file_key IS NOT NULL) has_back_document,
                          (v.selfie_file_key IS NOT NULL) has_selfie,
                          COALESCE((SELECT GROUP_CONCAT(CASE r.name WHEN 'property_owner' THEN 'Property owner' ELSE 'Agent' END ORDER BY r.name SEPARATOR ', ')
                            FROM user_roles ur JOIN roles r ON r.id=ur.role_id
                            WHERE ur.user_id=v.user_id AND r.name IN ('agent','property_owner')),'tenant') applicant_role,
                          u.email,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) applicant_name
                   FROM identity_verifications v JOIN users u ON u.id=v.user_id
                   LEFT JOIN user_profiles p ON p.user_id=u.id
                   ORDER BY v.created_at DESC LIMIT 200"""
            )
        elif section == 'reviews':
            data['reviews'] = rows(
                """SELECT review_id,review_type,status,rating,comment,created_at,reviewer_name,target_name,target_detail
                   FROM (
                     SELECT r.id review_id,'property' review_type,r.status,r.rating,r.comment,r.created_at,
                       COALESCE(rp.display_name,CONCAT(rp.first_name,' ',rp.last_name),ru.email) reviewer_name,
                       COALESCE(l.title,CONCAT('Listing ',l.id)) target_name,
                       CONCAT(COALESCE(l.city,'Location not provided'),' · ',COALESCE(NULLIF(TRIM(CONCAT(hp.first_name,' ',hp.last_name)),''),hu.email)) target_detail
                     FROM reviews r
                     JOIN listings l ON l.id=r.listing_id
                     JOIN users ru ON ru.id=r.author_user_id
                     LEFT JOIN user_profiles rp ON rp.user_id=ru.id
                     JOIN users hu ON hu.id=COALESCE(l.agent_user_id,l.owner_user_id)
                     LEFT JOIN user_profiles hp ON hp.user_id=hu.id
                     UNION ALL
                     SELECT ar.id review_id,'agent' review_type,ar.status,ar.rating,ar.comment,ar.created_at,
                       COALESCE(rp.display_name,CONCAT(rp.first_name,' ',rp.last_name),ru.email) reviewer_name,
                       COALESCE(NULLIF(TRIM(CONCAT(ap.first_name,' ',ap.last_name)),''),au.email) target_name,
                       CONCAT(COALESCE(l.title,'Completed stay'),' · ',COALESCE(l.city,'Location not provided')) target_detail
                     FROM agent_reviews ar
                     JOIN bookings b ON b.id=ar.booking_id
                     JOIN listings l ON l.id=b.listing_id
                     JOIN users ru ON ru.id=ar.author_user_id
                     LEFT JOIN user_profiles rp ON rp.user_id=ru.id
                     JOIN users au ON au.id=ar.agent_user_id
                     LEFT JOIN user_profiles ap ON ap.user_id=au.id
                   ) queue
                   ORDER BY CASE status WHEN 'pending_review' THEN 0 WHEN 'reported' THEN 1 ELSE 2 END,
                     created_at DESC LIMIT 300"""
            )
        elif section == 'reports':
            data['reports'] = rows("SELECT r.id,r.reporter_user_id,r.reported_user_id,r.entity_type,r.entity_id,r.reason,r.details,r.status,r.created_at,reporter.email reporter_email,reported.email reported_email FROM user_reports r JOIN users reporter ON reporter.id=r.reporter_user_id LEFT JOIN users reported ON reported.id=r.reported_user_id ORDER BY r.created_at DESC LIMIT 300")
        elif section == 'recovery':
            data['recovery_requests'] = rows(
                """SELECT pr.id,pr.user_id,pr.status,pr.requested_at,pr.handled_at,pr.note,
                          u.email,u.phone,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name
                   FROM password_reset_requests pr LEFT JOIN users u ON u.id=pr.user_id
                   LEFT JOIN user_profiles p ON p.user_id=pr.user_id
                   ORDER BY pr.requested_at DESC LIMIT 300"""
            )
            data['locked_accounts'] = rows(
                """SELECT u.id,u.email,u.phone,u.failed_login_count,u.failed_login_round,u.login_locked_until,
                          COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name
                   FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
                   WHERE u.login_locked_until>UTC_TIMESTAMP() OR u.failed_login_count>0
                   ORDER BY u.login_locked_until DESC,u.last_failed_login_at DESC LIMIT 300"""
            )
        elif section == 'audit':
            data['rows'] = rows("SELECT id,action,entity_type,entity_id,created_at,metadata FROM audit_logs ORDER BY created_at DESC LIMIT 300")
            alert_status = request.GET.get('alert_status', 'new')
            alert_severity = request.GET.get('alert_severity', '')
            alert_source = request.GET.get('alert_source', '')
            if alert_status not in {'new', 'acknowledged', 'resolved', 'all'}:
                alert_status = 'new'
            if alert_severity not in {'low', 'medium', 'high', 'critical'}:
                alert_severity = ''
            if alert_source not in {'api', 'auth', 'client_web', 'client_mobile', 'monitor', 'test'}:
                alert_source = ''
            alert_conditions = []
            alert_params = []
            if alert_status != 'all':
                alert_conditions.append('status=%s')
                alert_params.append(alert_status)
            if alert_severity:
                alert_conditions.append('severity=%s')
                alert_params.append(alert_severity)
            if alert_source:
                alert_conditions.append('source=%s')
                alert_params.append(alert_source)
            alert_where = f"WHERE {' AND '.join(alert_conditions)}" if alert_conditions else ''
            alert_total = int(scalar(f'SELECT COUNT(*) FROM security_alerts {alert_where}', alert_params) or 0)
            alert_page_size = 100
            alert_total_pages = max(1, (alert_total + alert_page_size - 1) // alert_page_size)
            try:
                alert_page = max(1, int(request.GET.get('alert_page', '1')))
            except (TypeError, ValueError):
                alert_page = 1
            alert_page = min(alert_page, alert_total_pages)
            data.update({
                'alert_status': alert_status,
                'alert_severity': alert_severity,
                'alert_source': alert_source,
                'alert_total': alert_total,
                'alert_page': alert_page,
                'alert_total_pages': alert_total_pages,
                'security_alerts': rows(
                    f"""SELECT id,alert_type,severity,source,route_template,request_id,summary,status,
                               occurrence_count,incident_count,first_seen_at,last_seen_at,acknowledged_at,resolved_at
                        FROM security_alerts {alert_where}
                        ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
                                 last_seen_at DESC,id DESC LIMIT %s OFFSET %s""",
                    [*alert_params, alert_page_size, (alert_page - 1) * alert_page_size],
                ),
            })
        elif section == 'settings':
            all_settings = rows('SELECT setting_key,setting_value,updated_at FROM app_settings ORDER BY setting_key')
            footer_labels = {
                'contact_email': 'Public contact email',
                'contact_phone': 'Public contact phone',
                'social_facebook_url': 'Facebook page URL',
                'social_instagram_url': 'Instagram profile URL',
                'social_linkedin_url': 'LinkedIn page URL',
                'social_tiktok_url': 'TikTok profile URL',
                'social_whatsapp_url': 'WhatsApp link',
                'social_youtube_url': 'YouTube channel URL',
            }
            data['footer_settings'] = []
            data['settings'] = []
            for setting in all_settings:
                key = setting['setting_key']
                if key == 'require_email_verification':
                    continue
                if key in footer_labels:
                    setting['setting_label'] = footer_labels[key]
                    data['footer_settings'].append(setting)
                else:
                    data['settings'].append(setting)
            data['features'] = rows('SELECT feature_key,enabled,description FROM feature_flags ORDER BY feature_key')
            data['templates'] = rows('SELECT template_key,subject,body FROM email_templates ORDER BY template_key')
            data['rules'] = rows('SELECT id,rule_type,cidr,label,enabled FROM admin_ip_rules ORDER BY created_at DESC')
        elif section == 'analytics':
            data['stats'] = {
                'Accounts created, last 30 days': scalar('SELECT COUNT(*) FROM users WHERE created_at>=UTC_DATE()-INTERVAL 30 DAY'),
                'Listings submitted, last 30 days': scalar('SELECT COUNT(*) FROM listings WHERE created_at>=UTC_DATE()-INTERVAL 30 DAY'),
                'Bookings created, last 30 days': scalar('SELECT COUNT(*) FROM bookings WHERE created_at>=UTC_DATE()-INTERVAL 30 DAY'),
                'Messages sent, last 30 days': scalar('SELECT COUNT(*) FROM messages WHERE created_at>=UTC_DATE()-INTERVAL 30 DAY'),
            }
        elif section == 'monetization':
            data['monetization_plans'] = rows(
                """SELECT id,plan_key,name,audience,description,price_amount,currency,billing_interval,
                          features_json,is_enabled,updated_at
                   FROM monetization_plans ORDER BY audience,price_amount,id LIMIT 200"""
            )
            for plan in data['monetization_plans']:
                if not isinstance(plan.get('features_json'), str):
                    plan['features_json'] = json.dumps(plan.get('features_json') or {}, ensure_ascii=False)
            subscription_query = request.GET.get('subscription_q', '').strip()[:100]
            selected_user_id = request.GET.get('subscription_user_id', '').strip()
            data['subscription_query'] = subscription_query
            data['subscription_users'] = []
            data['subscription_user'] = None
            data['subscription_usage'] = {}
            if len(subscription_query) >= 2:
                term = f'%{subscription_query}%'
                data['subscription_users'] = rows(
                    """SELECT u.id,u.email,u.phone,u.status,
                              COALESCE(p.first_name,'') first_name,
                              COALESCE(p.last_name,'') last_name
                       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
                       WHERE CAST(u.id AS CHAR)=%s OR u.email LIKE %s OR u.phone LIKE %s
                          OR p.first_name LIKE %s OR p.last_name LIKE %s
                       ORDER BY u.id DESC LIMIT 25""",
                    [subscription_query, term, term, term, term],
                )
            selected_id = int(selected_user_id) if selected_user_id.isdigit() else 0
            if selected_id:
                selected_rows = rows(
                    """SELECT u.id,u.email,u.phone,u.status,
                              COALESCE(p.first_name,'') first_name,
                              COALESCE(p.last_name,'') last_name
                       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
                       WHERE u.id=%s""",
                    [selected_id],
                )
                if selected_rows:
                    data['subscription_user'] = selected_rows[0]
                    data['subscription_usage'] = {
                        'listings': scalar(
                            """SELECT COUNT(*) FROM listings WHERE deleted_at IS NULL
                               AND (owner_user_id=%s OR agent_user_id=%s)""",
                            [selected_id, selected_id],
                        ),
                        'organizations': scalar(
                            "SELECT COUNT(*) FROM businesses WHERE owner_user_id=%s AND business_type='owner'",
                            [selected_id],
                        ),
                        'agents': scalar(
                            """SELECT COUNT(DISTINCT invitation.agent_user_id)
                               FROM business_agent_invitations invitation
                               JOIN businesses business ON business.id=invitation.business_id
                               WHERE business.owner_user_id=%s AND invitation.status IN ('pending','accepted')""",
                            [selected_id],
                        ),
                        'requests_this_month': scalar(
                            """SELECT COUNT(*) FROM bookings b JOIN listings l ON l.id=b.listing_id
                               WHERE (l.owner_user_id=%s OR l.agent_user_id=%s)
                                 AND b.created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%%Y-%%m-01')""",
                            [selected_id, selected_id],
                        ),
                        'max_photos_per_listing': scalar(
                            """SELECT COALESCE(MAX(photo_count),0) FROM (
                                 SELECT lm.listing_id,COUNT(*) photo_count
                                 FROM listing_media lm JOIN listings l ON l.id=lm.listing_id
                                 WHERE l.owner_user_id=%s OR l.agent_user_id=%s
                                 GROUP BY lm.listing_id
                               ) photo_usage""",
                            [selected_id, selected_id],
                        ),
                    }
            data['subscription_records'] = rows(
                """SELECT ps.id,ps.user_id,ps.audience,ps.plan_key,ps.plan_name,ps.amount,ps.currency,
                          ps.billing_interval,ps.features_snapshot_json,ps.status,ps.starts_at,ps.expires_at,
                          ps.created_at,u.email,p.first_name,p.last_name
                   FROM professional_subscriptions ps
                   JOIN users u ON u.id=ps.user_id
                   LEFT JOIN user_profiles p ON p.user_id=ps.user_id
                   WHERE (%s=0 OR ps.user_id=%s)
                   ORDER BY ps.created_at DESC,ps.id DESC LIMIT 100""",
                [selected_id, selected_id],
            )
            subscription_ids = [int(item['id']) for item in data['subscription_records']]
            if subscription_ids:
                placeholders = ','.join(['%s'] * len(subscription_ids))
                payment_history = rows(
                    f"""SELECT id,subscription_id,provider,payment_method,provider_payment_id,
                               provider_reference,amount,currency,status,created_at,paid_at
                        FROM payments WHERE subscription_id IN ({placeholders})
                        ORDER BY created_at DESC,id DESC""",
                    subscription_ids,
                )
                payments_by_subscription = {}
                for payment in payment_history:
                    payments_by_subscription.setdefault(int(payment['subscription_id']), []).append(payment)
                for item in data['subscription_records']:
                    item['payments'] = payments_by_subscription.get(int(item['id']), [])
                data['subscription_audit_history'] = rows(
                    f"""SELECT id,actor_user_id,action,entity_id,metadata,created_at
                        FROM audit_logs WHERE entity_type='professional_subscription'
                          AND entity_id IN ({placeholders})
                        ORDER BY created_at DESC,id DESC LIMIT 100""",
                    subscription_ids,
                )
            else:
                data['subscription_audit_history'] = []
    except Exception as error:
        data['error'] = f'Admin data unavailable: {error}'
    user_links = []
    listing_links = []

    def add_user_link(user_id, row_index, cell_index, *labels, append=False):
        if not user_id:
            return
        clean_labels = [str(label).strip() for label in labels if label]
        if clean_labels:
            user_links.append({
                'id': str(user_id), 'row': row_index, 'cell': cell_index,
                'labels': clean_labels, 'append': append,
            })

    if section in {'overview', 'users'}:
        for row_index, row in enumerate(data['rows']):
            add_user_link(row.get('id'), row_index, 0, row.get('name'), row.get('email'))
    elif section == 'access':
        for row_index, row in enumerate(data['access_rows']):
            add_user_link(row.get('id'), row_index, 0, row.get('name'), row.get('email'))
    elif section == 'agents':
        for row_index, row in enumerate(data['agents']):
            add_user_link(row.get('id'), row_index, 0, row.get('name'), row.get('email'))
            add_user_link(row.get('main_agent_user_id'), row_index, 2, row.get('main_agent'))
    elif section == 'businesses':
        for row_index, row in enumerate(data['businesses']):
            add_user_link(row.get('owner_user_id'), row_index, 1, row.get('owner_name'), row.get('email'))
    elif section == 'listings':
        for row_index, row in enumerate(data['rows']):
            add_user_link(row.get('owner_user_id'), row_index, 1, row.get('owner_name'))
            listing_links.append({'id': str(row['id']), 'row': row_index, 'cell': 0})
    elif section == 'posts':
        for row_index, row in enumerate(data['rows']):
            add_user_link(row.get('owner_user_id'), row_index, 2, row.get('owner_name'), append=True)
            listing_links.append({'id': str(row['listing_id']), 'row': row_index, 'cell': 3})
    elif section == 'badges':
        for row_index, row in enumerate(data['badges']):
            add_user_link(row.get('id'), row_index, 0, row.get('name'), row.get('email'))
    elif section == 'bookings':
        for row_index, row in enumerate(data['rows']):
            add_user_link(row.get('guest_user_id'), row_index, 1, row.get('guest_name'))
            add_user_link(row.get('host_user_id'), row_index, 2, row.get('host_name'))
    elif section == 'verifications':
        for row_index, row in enumerate(data['rows']):
            add_user_link(row.get('user_id'), row_index, 0, row.get('applicant_name'), row.get('email'))
    elif section == 'reports':
        for row_index, row in enumerate(data['reports']):
            add_user_link(row.get('reporter_user_id'), row_index, 1, row.get('reporter_email'))
            add_user_link(row.get('reported_user_id'), row_index, 1, row.get('reported_email'))
    elif section == 'audit':
        for row_index, row in enumerate(data['rows']):
            if row.get('entity_type') == 'user':
                add_user_link(row.get('entity_id'), row_index, 2, f"user #{row.get('entity_id')}")
    data['user_link_records'] = user_links
    data['listing_link_records'] = listing_links
    return render(request, 'dashboard.html', data)

@admin_required
@founder_required
@never_cache
def admin_create(request):
    return render(request, 'admin_wizard.html', admin_create_context())

def admin_create_context(form_values=None, form_step=0, form_error=''):
    return {
        'sections': [('overview', 'Founder dashboard'), ('users', 'People and access'), ('access', 'Roles and security'), ('agents', 'Agent approvals'), ('listings', 'Listings moderation'), ('posts', 'Posts moderation'), ('badges', 'Agent badges'), ('bookings', 'Reservations'), ('verifications', 'Identity checks'), ('reviews', 'Reviews moderation'), ('reports', 'Safety reports'), ('audit', 'Audit and security'), ('settings', 'Settings and controls'), ('analytics', 'Analytics')],
        'marketplace_url': os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/'),
        'form_values': form_values or {},
        'form_step': form_step,
        'form_error': form_error,
    }

@admin_required
@founder_required
@never_cache
def admin_detail(request, user_id):
    user_rows = rows(
        """SELECT u.id,u.username,u.email,u.phone,u.status,u.mfa_enabled,u.email_verified_at,u.last_login_at,u.created_at,
                  COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name
           FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=%s""",
        [user_id],
    )
    if not user_rows:
        raise Http404('Administrator not found')
    user = user_rows[0]
    assigned_roles = [item['name'] for item in rows(
        'SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s ORDER BY r.name',
        [user_id],
    )]
    if 'administrator' not in assigned_roles:
        raise Http404('Administrator not found')
    access_profiles = rows('SELECT user_id FROM admin_access_profiles WHERE user_id=%s', [user_id])
    assigned_permissions = {
        item['permission_key']
        for item in rows('SELECT permission_key FROM admin_access_permissions WHERE user_id=%s', [user_id])
    }
    is_legacy_full_access = not access_profiles
    features = [
        {'key': key, 'label': label, 'description': description,
         'checked': is_legacy_full_access or key in assigned_permissions}
        for key, label, description in ADMIN_FEATURES
    ]
    features_by_key = {feature['key']: feature for feature in features}
    feature_groups = []
    for label, keys in ADMIN_FEATURE_GROUPS:
        grouped_features = [features_by_key[key] for key in keys]
        feature_groups.append({
            'label': label,
            'features': grouped_features,
            'selected_count': sum(feature['checked'] for feature in grouped_features),
        })
    return render(request, 'admin_detail.html', {
        'sections': [('overview', 'Founder dashboard'), ('users', 'People and access'), ('access', 'Roles and security'), ('agents', 'Agent approvals'), ('listings', 'Listings moderation'), ('posts', 'Posts moderation'), ('badges', 'Agent badges'), ('bookings', 'Reservations'), ('verifications', 'Identity checks'), ('reviews', 'Reviews moderation'), ('reports', 'Safety reports'), ('audit', 'Audit and security'), ('settings', 'Settings and controls'), ('analytics', 'Analytics')],
        'user': user,
        'feature_groups': feature_groups,
        'is_legacy_full_access': is_legacy_full_access,
        'marketplace_url': os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/'),
    })

@admin_required
@founder_required
@never_cache
@require_http_methods(['GET', 'POST'])
def founder_profile_view(request):
    stored_profile = load_founder_profile()
    profile = stored_profile or environment_founder_profile()

    if request.method == 'POST':
        form_values = {
            'display_name': request.POST.get('display_name', '').strip(),
            'username': request.POST.get('username', '').strip(),
            'email': request.POST.get('email', '').strip(),
            'phone': request.POST.get('phone', '').strip(),
            'avatar_url': request.POST.get('avatar_url', '').strip(),
        }

        def invalid_profile(message):
            messages.error(request, message)
            request.session['founder_profile_form'] = form_values
            return redirect('/admin/profile/')

        current_password = request.POST.get('current_password', '').encode()
        password_hash = str(profile.get('password_hash') or '').encode()
        try:
            password_confirmed = bool(password_hash) and bcrypt.checkpw(current_password, password_hash)
        except (TypeError, ValueError):
            password_confirmed = False
        if not password_confirmed:
            return invalid_profile('Enter your current founder password to update this profile.')

        display_name = form_values['display_name']
        username = form_values['username']
        email = form_values['email']
        phone = form_values['phone']
        avatar_url = form_values['avatar_url']
        new_password = request.POST.get('new_password', '')
        confirm_password = request.POST.get('confirm_password', '')

        if not display_name or len(display_name) > 120:
            return invalid_profile('Enter a display name of 1 to 120 characters.')
        if not re.fullmatch(r'[A-Za-z0-9._@+-]{3,120}', username):
            return invalid_profile('Use a username of 3 to 120 letters, numbers, or . _ @ + - characters.')
        if email:
            try:
                validate_email(email)
            except ValidationError:
                return invalid_profile('Enter a valid email address.')
        if len(email) > 254:
            return invalid_profile('Email addresses must be 254 characters or fewer.')
        if phone and (len(phone) > 32 or not re.fullmatch(r'\+?[0-9][0-9\s().-]{5,30}', phone)):
            return invalid_profile('Enter a valid phone number of 32 characters or fewer.')
        parsed_avatar = urlparse(avatar_url)
        local_avatar = avatar_url.startswith('/assets/') and '..' not in avatar_url.split('/')
        secure_avatar = parsed_avatar.scheme == 'https' and bool(parsed_avatar.netloc)
        if len(avatar_url) > 2048 or (avatar_url and not (local_avatar or secure_avatar)):
            return invalid_profile('Use a secure HTTPS profile image URL or a local /assets/ path.')
        if new_password or confirm_password:
            if new_password != confirm_password:
                return invalid_profile('The new passwords do not match.')
            if not strong_password(new_password):
                return invalid_profile('Use a password of at least 12 characters with at least three character types.')
            password_hash = bcrypt.hashpw(new_password.encode(), bcrypt.gensalt(rounds=12)).decode()
        else:
            password_hash = str(profile.get('password_hash') or '')
            if not password_hash:
                return invalid_profile('Set a new password before saving this founder profile.')
        credentials_changed = username != str(profile.get('username') or '') or bool(new_password)

        request.session.pop('founder_profile_form', None)
        with transaction.atomic():
            execute(
                """INSERT INTO admin_founder_profile
                   (id,username,password_hash,display_name,email,phone,avatar_url)
                   VALUES (1,%s,%s,%s,%s,%s,%s)
                   ON DUPLICATE KEY UPDATE username=VALUES(username),password_hash=VALUES(password_hash),
                     display_name=VALUES(display_name),email=VALUES(email),phone=VALUES(phone),avatar_url=VALUES(avatar_url)""",
                [username, password_hash, display_name, email or None, phone or None, avatar_url or None],
            )
            audit('founder_profile_updated', 'founder_profile', 1, {
                'username': username,
                'profile_fields': ['display_name', 'email', 'phone', 'avatar_url'],
                'password_changed': bool(new_password),
            })
            if credentials_changed:
                invalidate_founder_api_sessions()
        request.session.cycle_key()
        request.session['admin_label'] = username
        request.session['admin_username'] = username
        request.session['admin_name'] = display_name
        request.session['admin_avatar_url'] = avatar_url
        messages.success(request, 'Founder profile updated. The new credentials apply to both admin sign-in screens.')
        return redirect('/admin/profile/')

    form_values = request.session.pop('founder_profile_form', None)
    if form_values:
        profile = {**profile, **form_values}
    return render(request, 'founder_profile.html', {
        'profile': profile,
        'is_bootstrap_profile': stored_profile is None,
        'marketplace_url': os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/'),
    })

@admin_required
@feature_required('users')
@never_cache
def user_detail(request, user_id):
    marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
    user_rows = rows(
        """SELECT u.id,u.email,u.phone,u.status,u.email_verified_at,u.phone_verified_at,
              u.mfa_enabled,u.last_login_at,u.created_at,u.updated_at,u.deleted_at,
              (SELECT created_at FROM account_deletion_requests WHERE user_id=u.id LIMIT 1) deletion_requested_at,
              (SELECT reason FROM account_deletion_requests WHERE user_id=u.id LIMIT 1) deletion_reason,
                  p.first_name,p.last_name,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,
                  p.city,p.country_code,p.bio,
                  COALESCE(NULLIF(p.avatar_url,''),NULLIF(ap.profile_image_url,'')) avatar_url,
                  ap.agency_name
           FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
           LEFT JOIN agent_profiles ap ON ap.user_id=u.id WHERE u.id=%s""",
        [user_id],
    )
    if not user_rows:
        raise Http404('User not found')

    user = user_rows[0]
    user['avatar_url'] = _admin_profile_image_url(user.get('avatar_url'), marketplace_url)
    roles = [item['name'] for item in rows(
        'SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s ORDER BY r.name',
        [user_id],
    )]
    if 'administrator' in roles and not is_founder_session(request):
        return HttpResponseForbidden('Founder administrator access required.')
    is_agent = 'agent' in roles
    is_tenant = 'tenant' in roles
    context = {
        'section': 'user-detail',
        'sections': [(key, label) for key, label in CONSOLE_SECTIONS if key in admin_feature_permissions(request)],
        'is_founder': is_founder_session(request),
        'can_manage_listings': admin_has_feature_access(request, 'listings'),
        'agent_decisions': [('approved', 'Approve'), ('rejected', 'Reject')],
        'user': user,
        'user_roles': roles,
        'assignable_roles': [
            (role, label) for role, label in ROLE_LABELS
            if is_founder_session(request) or role not in FOUNDER_ASSIGNED_ROLES
        ],
        'is_agent': is_agent,
        'is_tenant': is_tenant,
        'is_administrator': 'administrator' in roles,
        'agent_profile': None,
        'agent_subaccounts': [],
        'user_badges': [],
        'user_listings': [],
        'user_bookings': [],
        'owner_organizations': [],
        'user_verifications': [],
        'user_audit': [],
        'saved_homes': 0,
        'marketplace_url': marketplace_url,
        'avatar_fallback_url': f'{marketplace_url}/assets/default-avatar.svg',
    }
    if is_agent:
        profile_rows = rows(
            'SELECT phone,bio,agency_name,followers_count,following_count,created_at,updated_at FROM agent_profiles WHERE user_id=%s',
            [user_id],
        )
        context['agent_profile'] = profile_rows[0] if profile_rows else None
        context['user_listings'] = rows(
            'SELECT id,title,city,status,updated_at FROM listings WHERE owner_user_id=%s OR agent_user_id=%s ORDER BY updated_at DESC LIMIT 30',
            [user_id, user_id],
        )
        context['user_badges'] = rows(
            'SELECT badge_label,starts_at,expires_at FROM agent_badges WHERE agent_user_id=%s AND starts_at<=UTC_TIMESTAMP() AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP()) ORDER BY starts_at DESC',
            [user_id],
        )
        context['agent_subaccounts'] = rows(
            """SELECT sa.id,sa.label,sa.status,sa.created_at,child.id user_id,
                      COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),child.email) name,
                      child.email,CASE WHEN sa.main_agent_user_id=%s THEN 'Sub-agent' ELSE 'Managed by' END relation
               FROM agent_subaccounts sa JOIN users main ON main.id=sa.main_agent_user_id
               JOIN users child ON child.id=sa.subagent_user_id
               LEFT JOIN user_profiles p ON p.user_id=child.id
               WHERE sa.main_agent_user_id=%s OR sa.subagent_user_id=%s ORDER BY sa.created_at DESC""",
            [user_id, user_id, user_id],
        )
    if is_tenant or is_agent:
        context['user_bookings'] = rows(
            """SELECT b.id,b.booking_code,b.status,b.check_in,b.check_out,b.total_amount,b.currency,
                      l.title,CASE WHEN b.guest_user_id=%s THEN 'Tenant' ELSE 'Agent' END relation
               FROM bookings b JOIN listings l ON l.id=b.listing_id
               WHERE b.guest_user_id=%s OR b.host_user_id=%s ORDER BY b.created_at DESC LIMIT 30""",
            [user_id, user_id, user_id],
        )
    if is_tenant:
        context['saved_homes'] = scalar('SELECT COUNT(*) FROM saved_listings WHERE user_id=%s', [user_id])
    if 'property_owner' in roles:
        context['owner_organizations'] = rows(
            """SELECT b.id,b.legal_name,b.business_type,b.status,b.direct_publish_enabled,
                      b.public_profile_enabled,b.created_at,
                      (SELECT COUNT(*) FROM business_documents d
                       WHERE d.business_id=b.id AND d.is_current=TRUE) document_count,
                      (SELECT COUNT(*) FROM business_agent_invitations bai
                       WHERE bai.business_id=b.id AND bai.status='accepted') agent_count,
                      (SELECT COUNT(*) FROM listings l WHERE l.business_id=b.id
                       AND l.deleted_at IS NULL) listing_count
               FROM businesses b WHERE b.owner_user_id=%s AND b.business_type='owner'
               ORDER BY b.created_at DESC,b.id DESC""",
            [user_id],
        )
    context['user_verifications'] = rows(
        'SELECT id,document_type,status,created_at,reviewed_at,expires_at,rejection_reason FROM identity_verifications WHERE user_id=%s ORDER BY created_at DESC LIMIT 20',
        [user_id],
    )
    context['user_audit'] = rows(
        "SELECT action,entity_type,entity_id,created_at,metadata FROM audit_logs WHERE entity_type='user' AND entity_id=%s ORDER BY created_at DESC LIMIT 20",
        [user_id],
    )
    return render(request, 'user_detail.html', context)


@admin_required
@feature_required('businesses')
@never_cache
def business_detail(request, business_id):
    marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
    business_rows = rows(
        """SELECT b.id,b.business_type,b.legal_name,b.registration_number,b.license_number,
                  b.tax_identifier,b.country_code,b.status,b.direct_publish_enabled,
                  b.public_profile_enabled,b.public_description,b.profile_image_url,
                  b.created_at,b.updated_at,u.id owner_user_id,u.email owner_email,
                  u.status owner_status,
                  COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name,
                  p.city owner_city,p.country_code owner_country,
                  (SELECT CASE WHEN iv.status='approved' AND iv.expires_at IS NOT NULL
                                      AND iv.expires_at<UTC_DATE()
                               THEN 'expired' ELSE iv.status END
                   FROM identity_verifications iv WHERE iv.user_id=u.id
                   ORDER BY iv.created_at DESC,iv.id DESC LIMIT 1) identity_status,
                  (SELECT iv.expires_at FROM identity_verifications iv WHERE iv.user_id=u.id
                   ORDER BY iv.created_at DESC,iv.id DESC LIMIT 1) identity_expires_at
           FROM businesses b JOIN users u ON u.id=b.owner_user_id
           LEFT JOIN user_profiles p ON p.user_id=u.id WHERE b.id=%s""",
        [business_id],
    )
    if not business_rows:
        raise Http404('Organization not found')
    business = business_rows[0]
    business['profile_image_url'] = _admin_profile_image_url(business.get('profile_image_url'), marketplace_url)
    business_documents = rows(
        """SELECT id,document_type,original_filename,created_at FROM business_documents
           WHERE business_id=%s AND is_current=TRUE ORDER BY document_type,created_at DESC""",
        [business_id],
    )
    document_types = {document['document_type'] for document in business_documents}
    business_agents = rows(
        """SELECT bai.agent_user_id,bai.status,bai.organization_role,
                  bai.can_manage_organization,bai.can_manage_properties,
                  COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,
                  u.email,ap.profile_image_url,p.avatar_url,p.city,p.country_code
           FROM business_agent_invitations bai
           JOIN users u ON u.id=bai.agent_user_id
           LEFT JOIN user_profiles p ON p.user_id=u.id
           LEFT JOIN agent_profiles ap ON ap.user_id=u.id
           WHERE bai.business_id=%s ORDER BY bai.status,bai.invited_at DESC""",
        [business_id],
    )
    for agent in business_agents:
        agent['avatar_url'] = _admin_profile_image_url(
            agent.get('avatar_url') or agent.get('profile_image_url'),
            marketplace_url,
        )
    context = {
        'section': 'businesses',
        'sections': [(key, label) for key, label in CONSOLE_SECTIONS if key in admin_feature_permissions(request)],
        'is_founder': is_founder_session(request),
        'can_manage_listings': admin_has_feature_access(request, 'listings'),
        'business': business,
        'business_documents': business_documents,
        'business_agents': business_agents,
        'business_listings': rows(
            """SELECT id,title,city,status,transaction_type,updated_at FROM listings
               WHERE business_id=%s AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 50""",
            [business_id],
        ),
        'required_documents': [
            {'type': 'registration_certificate', 'label': 'Registration certificate', 'submitted': 'registration_certificate' in document_types},
            {'type': 'tax_certificate', 'label': 'Tax certificate', 'submitted': 'tax_certificate' in document_types},
            {'type': 'business_license', 'label': 'Business license', 'submitted': 'business_license' in document_types},
        ],
        'marketplace_url': marketplace_url,
    }
    return render(request, 'business_detail.html', context)


def _admin_profile_image_url(value, marketplace_url):
    image_url = str(value or '').strip()
    if not image_url:
        return ''
    parsed = urlparse(image_url)
    if parsed.scheme == 'https' and parsed.netloc:
        return image_url
    decoded_path = parsed.path
    if parsed.scheme or parsed.netloc or not decoded_path.startswith(('/media/', '/assets/')):
        return ''
    if any(segment in {'.', '..'} for segment in unquote(decoded_path).split('/')):
        return ''
    return f'{marketplace_url}{decoded_path}'


def _owner_identity_is_current(user_id):
    return bool(scalar(
        """SELECT (status='approved' AND (expires_at IS NULL OR expires_at>=UTC_DATE()))
           FROM identity_verifications WHERE user_id=%s
           ORDER BY created_at DESC,id DESC LIMIT 1""",
        [user_id],
    ))


@admin_required
@feature_required('listings')
@never_cache
def listing_detail(request, listing_id):
    listing_rows = rows(
        """SELECT l.id,l.title,l.description,l.status,l.currency,l.transaction_type,l.rental_mode,
                  l.sale_price,l.nightly_price,l.monthly_price,l.yearly_price,
                  l.address_line1,l.neighborhood,l.district,l.ward,l.city,l.region,l.country_code,
                  l.property_size,l.furnished,l.plot_size,l.plot_size_unit,l.land_use,l.title_status,
                  l.floor_area,l.commercial_use,l.category_details,l.advertising_authorization,
                  l.authorization_notes,l.authorization_attested_at,l.structure_type,l.privacy_type,
                  l.bedrooms,l.beds,l.bathrooms,l.max_guests,l.created_at,l.updated_at,
                  pt.name property_type,amenities.amenities,
                  u.id owner_user_id,l.agent_user_id listing_agent_user_id,
                  CASE WHEN v.verification_status='verified' AND v.expires_at<UTC_DATE() THEN 'expired'
                       ELSE COALESCE(v.verification_status,'unverified') END verification_status,
                  COALESCE(v.identity_status,'not_reviewed') identity_status,
                  COALESCE(v.location_status,'not_reviewed') location_status,
                  COALESCE(v.authority_status,'not_reviewed') authority_status,
                  COALESCE(v.documents_status,'not_reviewed') documents_status,
                  v.verified_at,v.expires_at,
                  COALESCE(agent_doc.id,owner_doc.id) owner_document_id,
                  COALESCE(agent_doc.user_id,owner_doc.user_id) owner_document_user_id,
                  COALESCE(agent_doc.document_type,owner_doc.document_type) owner_document_type,
                  COALESCE(agent_doc.status,owner_doc.status) owner_document_status,
                  COALESCE(agent_doc.document_last4,owner_doc.document_last4) owner_document_last4,
                  COALESCE(agent_doc.created_at,owner_doc.created_at) owner_document_created_at,
                  COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name,
                  u.email owner_email
           FROM listings l JOIN users u ON u.id=l.owner_user_id
           JOIN property_types pt ON pt.id=l.property_type_id
           LEFT JOIN user_profiles p ON p.user_id=u.id
           LEFT JOIN listing_verifications v ON v.listing_id=l.id
           LEFT JOIN (
             SELECT am.listing_id,GROUP_CONCAT(DISTINCT a.name ORDER BY a.name SEPARATOR ', ') amenities
             FROM listing_amenity_map am JOIN listing_amenities a ON a.id=am.amenity_id
             GROUP BY am.listing_id
           ) amenities ON amenities.listing_id=l.id
           LEFT JOIN (
             SELECT user_id,MAX(id) latest_id FROM identity_verifications
             WHERE document_file_key IS NOT NULL GROUP BY user_id
           ) agent_latest ON agent_latest.user_id=l.agent_user_id
           LEFT JOIN identity_verifications agent_doc ON agent_doc.id=agent_latest.latest_id
           LEFT JOIN (
             SELECT user_id,MAX(id) latest_id FROM identity_verifications
             WHERE document_file_key IS NOT NULL GROUP BY user_id
           ) owner_latest ON owner_latest.user_id=l.owner_user_id
           LEFT JOIN identity_verifications owner_doc ON owner_doc.id=owner_latest.latest_id
           WHERE l.id=%s""",
        [listing_id],
    )
    if not listing_rows:
        raise Http404('Listing not found')
    listing = listing_rows[0]
    category_details = listing.get('category_details')
    if isinstance(category_details, str):
        try:
            category_details = json.loads(category_details)
        except (TypeError, ValueError):
            category_details = {}
    if not isinstance(category_details, dict):
        category_details = {}
    category_detail_rows = [
        {
            'label': str(key).replace('_', ' ').strip().title(),
            'value': value if isinstance(value, (str, int, float, bool)) else json.dumps(value, ensure_ascii=False),
        }
        for key, value in category_details.items()
        if value is not None and value != ''
    ]
    verification_steps = [
        {'column': 'identity_status', 'label': 'Identity', 'status': listing.get('identity_status') or 'not_reviewed', 'number': 1},
        {'column': 'location_status', 'label': 'Approximate location', 'status': listing.get('location_status') or 'not_reviewed', 'number': 2},
        {'column': 'authority_status', 'label': 'Owner/agent authorization', 'status': listing.get('authority_status') or 'not_reviewed', 'number': 3},
        {'column': 'documents_status', 'label': 'Property documents', 'status': listing.get('documents_status') or 'not_reviewed', 'number': 4},
    ]
    next_verification_step = next(
        (step for step in verification_steps if step['status'] != 'checked'),
        None,
    )
    marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
    media = rows(
        'SELECT media_type,public_url,caption,is_cover FROM listing_media WHERE listing_id=%s ORDER BY is_cover DESC,sort_order,id',
        [listing_id],
    )
    for item in media:
        item['admin_url'] = _admin_profile_image_url(item.get('public_url'), marketplace_url)
    return render(request, 'content_detail.html', {
        'sections': [(key, label) for key, label in CONSOLE_SECTIONS if key in admin_feature_permissions(request)],
        'is_founder': is_founder_session(request),
        'content_type': 'Listing',
        'page_title': listing['title'],
        'content': listing,
        'marketplace_url': marketplace_url,
        'category_detail_rows': category_detail_rows,
        'verification_steps': verification_steps,
        'next_verification_step': next_verification_step,
        'all_verification_checks_complete': next_verification_step is None,
        'media': media,
        'verification_events': rows(
            """SELECT check_name,previous_status,new_status,reason,created_at,actor_user_id,actor_label
               FROM listing_verification_events WHERE listing_id=%s
               ORDER BY created_at DESC,id DESC LIMIT 100""",
            [listing_id],
        ),
    })

@admin_required
@feature_required('posts')
@never_cache
def post_detail(request, post_id):
    post_rows = rows(
        """SELECT po.id,po.listing_id,po.post_type,po.caption,po.amenity_tags,po.status,
                  po.created_at,l.title listing_title,u.id owner_user_id,
                  COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) owner_name,
                  u.email owner_email
           FROM posts po JOIN listings l ON l.id=po.listing_id
           JOIN users u ON u.id=l.owner_user_id LEFT JOIN user_profiles p ON p.user_id=u.id
           WHERE po.id=%s""",
        [post_id],
    )
    if not post_rows:
        raise Http404('Post not found')
    return render(request, 'content_detail.html', {
        'sections': [(key, label) for key, label in CONSOLE_SECTIONS if key in admin_feature_permissions(request)],
        'is_founder': is_founder_session(request),
        'content_type': 'Post',
        'page_title': post_rows[0]['listing_title'],
        'content': post_rows[0],
        'media': [],
    })

@admin_required
@require_http_methods(['POST'])
def action(request, action):
    if action in FOUNDER_ONLY_ACTIONS:
        if not is_founder_session(request):
            return HttpResponseForbidden('Founder administrator access required.')
    else:
        required_feature = ADMIN_ACTION_FEATURES.get(action)
        if required_feature is None:
            return HttpResponseForbidden('This administrator action is not available.')
        if not admin_has_feature_access(request, required_feature):
            return HttpResponseForbidden('You do not have access to this administrator feature.')
    if not is_founder_session(request):
        if action == 'user-role' and request.POST.get('role') in {
            'administrator', 'agency', 'developer', 'verification_officer',
        }:
            return HttpResponseForbidden('Only the Founder Console can assign elevated roles.')
        if action in {'user-status', 'user-hard-delete', 'mfa-reset', 'user-role'}:
            target_id = request.POST.get('id', '')
            if target_id.isdigit() and rows(
                """SELECT ur.user_id FROM user_roles ur
                   JOIN roles r ON r.id=ur.role_id
                   WHERE ur.user_id=%s AND r.name='administrator' LIMIT 1""",
                [int(target_id)],
            ):
                return HttpResponseForbidden('Founder administrator access required.')
    created_admin_id = None
    issued_temporary_password = None
    action_error = ''
    try:
        with transaction.atomic():
            if action == 'admin-create':
                email = request.POST.get('email', '').strip().lower()
                username = request.POST.get('username', '').strip().lower()
                phone = request.POST.get('phone', '').strip()
                city = request.POST.get('city', '').strip()
                first_name = request.POST.get('firstName', '').strip()
                last_name = request.POST.get('lastName', '').strip()
                password = request.POST.get('password', '')
                confirmation_password = request.POST.get('confirmPassword', '')
                gate_password = request.POST.get('confirmationPassword', '').encode()
                gate_hash = str(founder_credentials().get('password_hash') or '').encode()
                try:
                    gate_confirmed = bool(gate_hash) and bcrypt.checkpw(gate_password, gate_hash)
                except ValueError:
                    gate_confirmed = False
                if not gate_confirmed:
                    raise ValueError('Enter your administrator password to confirm this change')
                if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or len(email) > 254:
                    raise ValueError('Enter a valid email address')
                if not re.fullmatch(r'[a-z0-9._-]{3,120}', username):
                    raise ValueError('Use a username of 3 to 120 letters, numbers, periods, underscores, or hyphens')
                if not first_name or len(first_name) > 80 or not last_name or len(last_name) > 80:
                    raise ValueError('Enter a first and last name within 80 characters')
                if not re.fullmatch(r'\+?[0-9][0-9\s().-]{6,24}', phone):
                    raise ValueError('Enter a valid phone number')
                if not city or len(city) > 100:
                    raise ValueError('Enter a city or region within 100 characters')
                if not strong_password(password):
                    raise ValueError('Use a password of at least 12 characters with at least three character types')
                if password != confirmation_password:
                    raise ValueError('Passwords do not match')
                if rows('SELECT id FROM users WHERE email=%s OR phone=%s OR username=%s FOR UPDATE', [email, phone, username]):
                    raise ValueError('An account with that username, email, or phone already exists')
                role_rows = rows('SELECT id FROM roles WHERE name=%s', ['administrator'])
                if not role_rows:
                    raise ValueError('Administrator role not found')
                password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12))
                execute(
                    'INSERT INTO users (username,email,phone,password_hash,status,email_verified_at) VALUES (%s,%s,%s,%s,\'active\',UTC_TIMESTAMP())',
                    [username, email, phone, password_hash.decode()],
                )
                created_admin_id = scalar('SELECT LAST_INSERT_ID()')
                if not created_admin_id:
                    raise ValueError('The administrator account could not be created')
                execute(
                    'INSERT INTO user_profiles (user_id,first_name,last_name,avatar_url,city) VALUES (%s,%s,%s,%s,%s)',
                    [created_admin_id, first_name, last_name, '/assets/default-avatar.svg', city],
                )
                execute(
                    'INSERT INTO user_roles (user_id,role_id,assigned_by) VALUES (%s,%s,NULL)',
                    [created_admin_id, role_rows[0]['id']],
                )
                execute(
                    'INSERT INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL)',
                    [created_admin_id],
                )
                audit('administrator_created', 'user', created_admin_id, {'email': email, 'username': username})
            elif action == 'user-profile-save':
                user_id = int(request.POST.get('id', '0'))
                if user_id < 1 or not rows('SELECT id FROM users WHERE id=%s FOR UPDATE', [user_id]):
                    raise ValueError('User account no longer exists')
                first_name = request.POST.get('first_name', '').strip()
                last_name = request.POST.get('last_name', '').strip()
                phone = request.POST.get('phone', '').strip()
                city = request.POST.get('city', '').strip()
                country_code = request.POST.get('country_code', '').strip().upper()
                bio = request.POST.get('bio', '').strip()
                agency_name = request.POST.get('agency_name', '').strip()
                if not first_name or len(first_name) > 80 or not last_name or len(last_name) > 80:
                    raise ValueError('Enter a first and last name within 80 characters')
                if phone and not re.fullmatch(r'\+?[0-9][0-9\s().-]{6,24}', phone):
                    raise ValueError('Enter a valid phone number')
                if len(city) > 100 or (country_code and not re.fullmatch(r'[A-Z]{2}', country_code)):
                    raise ValueError('Enter a valid city and two-letter country code')
                if len(bio) > 2000 or len(agency_name) > 160:
                    raise ValueError('Profile description or agency name is too long')
                execute(
                    """INSERT INTO user_profiles (user_id,first_name,last_name,city,country_code,bio)
                       VALUES (%s,%s,%s,%s,%s,%s)
                       ON DUPLICATE KEY UPDATE first_name=VALUES(first_name),last_name=VALUES(last_name),
                         city=VALUES(city),country_code=VALUES(country_code),bio=VALUES(bio)""",
                    [user_id, first_name, last_name, city or None, country_code or None, bio or None],
                )
                execute('UPDATE users SET phone=%s WHERE id=%s', [phone or None, user_id])
                user_is_agent = bool(rows(
                    "SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s AND r.name IN ('agent','property_owner','agency','developer') LIMIT 1",
                    [user_id],
                ))
                if user_is_agent:
                    execute(
                        """INSERT INTO agent_profiles (user_id,phone,bio,agency_name) VALUES (%s,%s,%s,%s)
                           ON DUPLICATE KEY UPDATE phone=VALUES(phone),bio=VALUES(bio),agency_name=VALUES(agency_name)""",
                        [user_id, phone or None, bio or None, agency_name or None],
                    )
                audit('user_profile_updated', 'user', user_id, {
                    'fields': ['name', 'phone', 'city', 'country_code', 'bio'],
                    'agentProfileUpdated': user_is_agent,
                })
            elif action == 'admin-access-save':
                user_id = int(request.POST.get('id', '0'))
                if user_id < 1:
                    raise ValueError('Choose a valid administrator')
                if not rows(
                    "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s AND r.name='administrator'",
                    [user_id],
                ):
                    raise ValueError('Administrator account no longer exists')
                selected_permissions = set(request.POST.getlist('permissions'))
                allowed_permissions = {key for key, _, _ in ADMIN_FEATURES}
                if not selected_permissions.issubset(allowed_permissions):
                    raise ValueError('Choose only listed administrator features')
                execute(
                    'INSERT INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)',
                    [user_id],
                )
                execute('DELETE FROM admin_access_permissions WHERE user_id=%s', [user_id])
                for permission in sorted(selected_permissions):
                    execute(
                        'INSERT INTO admin_access_permissions (user_id,permission_key,assigned_by) VALUES (%s,%s,NULL)',
                        [user_id, permission],
                    )
                audit('administrator_access_updated', 'user', user_id, {'permissions': sorted(selected_permissions)})
            elif action == 'admin-delete':
                user_id = int(request.POST.get('id', '0'))
                if user_id < 1:
                    raise ValueError('Choose a valid administrator')
                admin_rows = rows(
                    "SELECT u.status FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=%s AND r.name='administrator' FOR UPDATE",
                    [user_id],
                )
                if not admin_rows:
                    raise ValueError('Administrator account no longer exists')
                invalidate_api_sessions(user_id)
                purge_user_account(user_id)
                audit('administrator_permanently_deleted', 'user', user_id)
            elif action == 'user-status':
                user_id = int(request.POST['id']); status = request.POST['status']
                if status not in {'active', 'suspended', 'deleted'}: raise ValueError('Invalid user status')
                admin_rows = rows("SELECT 1 administrator FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s AND r.name='administrator'", [user_id])
                if status != 'active' and admin_rows and scalar("SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE r.name='administrator' AND u.status='active'") <= 1:
                    raise ValueError('The last active administrator cannot be deactivated')
                execute('UPDATE users SET status=%s,deleted_at=IF(%s=\'deleted\',UTC_TIMESTAMP(),NULL) WHERE id=%s', [status, status, user_id]); audit(f'user_{status}', 'user', user_id)
                execute('UPDATE agent_subaccounts SET status=%s WHERE subagent_user_id=%s', [{'active': 'active', 'suspended': 'suspended', 'deleted': 'revoked'}[status], user_id])
                if status != 'active':
                    invalidate_api_sessions(user_id)
            elif action == 'user-hard-delete':
                user_id = int(request.POST.get('id', '0'))
                if user_id < 1: raise ValueError('Choose a valid user')
                if not rows('SELECT id FROM users WHERE id=%s FOR UPDATE', [user_id]): raise ValueError('User account no longer exists')
                invalidate_api_sessions(user_id)
                purge_user_account(user_id)
                audit('user_permanently_deleted', 'user', user_id)
            elif action == 'user-role':
                user_id = int(request.POST['id']); role = request.POST.get('role', ''); operation = request.POST.get('operation', 'assign')
                if user_id < 1 or role not in ROLES or operation not in {'assign', 'remove'}: raise ValueError('Invalid role action')
                assigned_role_names = ('tenant', 'property_owner') if role == 'property_owner' else (role,)
                role_ids = {role_name: ensure_role_id(role_name) for role_name in assigned_role_names}
                role_id = role_ids[role]
                was_administrator = role == 'administrator' and bool(rows(
                    'SELECT user_id FROM user_roles WHERE user_id=%s AND role_id=%s',
                    [user_id, role_id],
                ))
                if operation == 'remove':
                    if role == 'administrator' and scalar("SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE r.name='administrator' AND u.status='active'") <= 1:
                        raise ValueError('The last active administrator cannot be removed')
                    execute('DELETE ur FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s AND r.name=%s', [user_id, role])
                else:
                    if role in {'tenant', 'property_owner', 'agent'}:
                        execute('DELETE ur FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=%s AND r.name IN (\'tenant\',\'agent\',\'property_owner\')', [user_id])
                    if role == 'property_owner':
                        for owner_role_name in assigned_role_names:
                            execute(
                                'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
                                [user_id, owner_role_name],
                            )
                    else:
                        execute(
                            'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
                            [user_id, role],
                        )
                    if role == 'administrator' and not was_administrator:
                        execute('INSERT IGNORE INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL)', [user_id])
                    if role in {'agent', 'property_owner', 'agency', 'developer'}:
                        execute('INSERT IGNORE INTO agent_profiles (user_id) VALUES (%s)', [user_id])
                invalidate_api_sessions(user_id)
                audit(f'user_role_{operation}', 'user', user_id, {'role': role})
            elif action == 'mfa-reset':
                user_id = int(request.POST['id'])
                if user_id < 1: raise ValueError('Invalid user ID')
                execute('UPDATE users SET mfa_enabled=FALSE,mfa_secret_encrypted=NULL WHERE id=%s', [user_id])
                invalidate_api_sessions(user_id)
                audit('user_mfa_reset', 'user', user_id)
            elif action == 'account-unlock':
                user_id = int(request.POST.get('id', '0'))
                if user_id < 1: raise ValueError('Choose a valid account')
                execute(
                    'UPDATE users SET failed_login_count=0,failed_login_round=0,login_locked_until=NULL,last_failed_login_at=NULL WHERE id=%s',
                    [user_id],
                )
                audit('account_lockout_unlocked', 'user', user_id)
            elif action == 'recovery-request':
                request_id = int(request.POST.get('id', '0'))
                decision = request.POST.get('status', '')
                if request_id < 1: raise ValueError('Choose a valid recovery request')
                recovery = rows(
                    'SELECT id,user_id,status FROM password_reset_requests WHERE id=%s FOR UPDATE',
                    [request_id],
                )
                if not recovery or recovery[0]['status'] not in {'pending', 'approved'}:
                    raise ValueError('Recovery request is unavailable or already handled')
                if decision in {'rejected', 'expired'}:
                    execute(
                        'UPDATE password_reset_requests SET status=%s,handled_by=NULL,handled_at=UTC_TIMESTAMP() WHERE id=%s',
                        [decision, request_id],
                    )
                    audit(f'password_recovery_request_{decision}', 'password_reset_request', request_id)
                elif decision == 'issue':
                    user_id = int(recovery[0]['user_id'] or 0)
                    if user_id < 1: raise ValueError('The request has no matching account')
                    issued_temporary_password = secrets.token_urlsafe(18) + '!A7'
                    password_hash = bcrypt.hashpw(
                        issued_temporary_password.encode('utf-8'),
                        bcrypt.gensalt(rounds=12),
                    ).decode('utf-8')
                    execute(
                        'UPDATE temporary_passwords SET expires_at=UTC_TIMESTAMP() WHERE user_id=%s AND used_at IS NULL',
                        [user_id],
                    )
                    execute(
                        'INSERT INTO temporary_passwords (request_id,user_id,password_hash,expires_at,issued_by) VALUES (%s,%s,%s,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 24 HOUR),NULL)',
                        [request_id, user_id, password_hash],
                    )
                    execute(
                        'UPDATE password_reset_requests SET status=\'approved\',handled_by=NULL,handled_at=UTC_TIMESTAMP() WHERE id=%s',
                        [request_id],
                    )
                    execute(
                        'UPDATE users SET require_password_change=TRUE,failed_login_count=0,failed_login_round=0,login_locked_until=NULL WHERE id=%s',
                        [user_id],
                    )
                    invalidate_api_sessions(user_id)
                    audit('password_recovery_temporary_password_issued', 'password_reset_request', request_id, {'userId': user_id})
                else:
                    raise ValueError('Choose rejected, expired, or issue')
            elif action == 'agent-status':
                user_id = int(request.POST['id']); status = request.POST.get('status', '')
                if user_id < 1 or status not in {'approved', 'rejected'}: raise ValueError('Invalid agent decision')
                agent_rows = rows("SELECT u.id,sa.id subaccount_id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id WHERE u.id=%s AND r.name='agent' AND u.status='pending'", [user_id])
                if not agent_rows: raise ValueError('Pending agent or sub-agent not found')
                next_user_status = 'active' if status == 'approved' else 'suspended'
                execute('UPDATE users SET status=%s WHERE id=%s', [next_user_status, user_id])
                if agent_rows[0]['subaccount_id']:
                    execute('UPDATE agent_subaccounts SET status=%s WHERE id=%s', ['active' if status == 'approved' else 'revoked', agent_rows[0]['subaccount_id']])
                audit(f'agent_{status}', 'user', user_id)
            elif action == 'business-status':
                business_id = int(request.POST.get('id', '0'))
                status = request.POST.get('status', '')
                reason = request.POST.get('reason', '').strip()[:500]
                if business_id < 1 or status not in {'verified', 'rejected'}:
                    raise ValueError('Choose a valid organization review decision')
                if status == 'rejected' and not reason:
                    raise ValueError('Enter a reason when rejecting an organization')
                business_rows = rows(
                    """SELECT id,business_type,owner_user_id FROM businesses
                       WHERE id=%s AND business_type IN ('owner','agency','developer') FOR UPDATE""",
                    [business_id],
                )
                if not business_rows:
                    raise ValueError('Organization application not found')
                business = business_rows[0]
                if business['business_type'] == 'owner' and status == 'verified':
                    required_docs = {'registration_certificate', 'tax_certificate', 'business_license'}
                    submitted_docs = {
                        row['document_type'] for row in rows(
                            """SELECT DISTINCT document_type FROM business_documents
                               WHERE business_id=%s AND is_current=TRUE""",
                            [business_id],
                        )
                    }
                    if not required_docs.issubset(submitted_docs) or not _owner_identity_is_current(business['owner_user_id']):
                        raise ValueError('Approve the owner identity and review all required organization documents before verifying this organization')
                execute(
                    """UPDATE businesses SET status=%s,
                         direct_publish_enabled=IF(%s='rejected' AND business_type='owner',FALSE,direct_publish_enabled),
                         public_profile_enabled=IF(%s='rejected' AND business_type='owner',FALSE,public_profile_enabled)
                       WHERE id=%s AND business_type IN ('owner','agency','developer')""",
                    [status, status, status, business_id],
                )
                audit(f'business_verification_{status}', 'business', business_id, {
                    'reason': reason or None,
                    'ownerId': int(business['owner_user_id']),
                    'businessType': business['business_type'],
                })
                if business['business_type'] == 'owner':
                    notice_type = f'owner_business_{status}'
                    notice_title = 'Organization verified' if status == 'verified' else 'Organization review update'
                    notice_body = (
                        'Your organization documents are verified. An administrator can now enable direct publishing after confirming your identity.'
                        if status == 'verified'
                        else f'Your organization was not approved. {reason}'
                    )
                    execute(
                        """INSERT INTO notifications (user_id,type,title,body,data)
                           VALUES (%s,%s,%s,%s,%s)""",
                        [business['owner_user_id'], notice_type, notice_title, notice_body,
                         json.dumps({'businessId': business_id, 'status': status})],
                    )
                    execute(
                        """INSERT INTO notification_deliveries (user_id,type,status,delivered_at)
                           VALUES (%s,%s,'in_app',UTC_TIMESTAMP())""",
                        [business['owner_user_id'], notice_type],
                    )
            elif action == 'business-publishing':
                business_id = int(request.POST.get('id', '0'))
                enabled = request.POST.get('enabled') == '1'
                business_rows = rows(
                    """SELECT id,owner_user_id,status FROM businesses
                       WHERE id=%s AND business_type='owner' FOR UPDATE""",
                    [business_id],
                ) if business_id > 0 else []
                if not business_rows:
                    raise ValueError('Owner organization not found')
                business = business_rows[0]
                if enabled:
                    required_docs = {'registration_certificate', 'tax_certificate', 'business_license'}
                    submitted_docs = {
                        row['document_type'] for row in rows(
                            """SELECT DISTINCT document_type FROM business_documents
                               WHERE business_id=%s AND is_current=TRUE""",
                            [business_id],
                        )
                    }
                    if (
                        business['status'] != 'verified'
                        or not required_docs.issubset(submitted_docs)
                        or not _owner_identity_is_current(business['owner_user_id'])
                    ):
                        raise ValueError('Direct publishing requires a verified organization, all current organization documents, and a current approved owner identity')
                execute('UPDATE businesses SET direct_publish_enabled=%s WHERE id=%s', [enabled, business_id])
                audit(
                    'owner_direct_publishing_enabled' if enabled else 'owner_direct_publishing_disabled',
                    'business',
                    business_id,
                    {'ownerId': int(business['owner_user_id'])},
                )
                notice_type = 'owner_direct_publishing_enabled' if enabled else 'owner_direct_publishing_disabled'
                execute(
                    """INSERT INTO notifications (user_id,type,title,body,data)
                       VALUES (%s,%s,%s,%s,%s)""",
                    [
                        business['owner_user_id'],
                        notice_type,
                        'Direct publishing enabled' if enabled else 'Direct publishing disabled',
                        'Your verified owner account can now publish eligible property listings without per-listing admin review.'
                        if enabled else 'An administrator disabled direct publishing for your organization.',
                        json.dumps({'businessId': business_id, 'enabled': enabled}),
                    ],
                )
                execute(
                    """INSERT INTO notification_deliveries (user_id,type,status,delivered_at)
                       VALUES (%s,%s,'in_app',UTC_TIMESTAMP())""",
                    [business['owner_user_id'], notice_type],
                )
            elif action == 'business-document':
                document_id = int(request.POST.get('id', '0'))
                document_rows = rows(
                    """SELECT id,business_id FROM business_documents
                       WHERE id=%s AND is_current=TRUE""",
                    [document_id],
                ) if document_id > 0 else []
                if not document_rows:
                    raise ValueError('Current organization document not found')
                marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
                marketplace_origin = urlparse(marketplace_url)
                if (
                    not marketplace_origin.netloc
                    or marketplace_origin.scheme not in {'http', 'https'}
                    or (os.getenv('NODE_ENV') == 'production' and marketplace_origin.scheme != 'https')
                ):
                    raise ValueError('A secure marketplace URL is required to review organization documents')
                token = secrets.token_urlsafe(32)
                execute(
                    """INSERT INTO business_document_download_tokens
                       (token_hash,document_id,expires_at) VALUES (%s,%s,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE))""",
                    [hashlib.sha256(token.encode('ascii')).digest(), document_id],
                )
                audit('business_document_access_granted', 'business_document', document_id, {
                    'businessId': int(document_rows[0]['business_id']),
                })
                return redirect(
                    f'{marketplace_url}/api/admin/business-documents/{document_id}/document?{urlencode({"token": token})}'
                )
            elif action == 'badge':
                user_id = int(request.POST['id']); duration = request.POST.get('duration', '30'); label = request.POST.get('label', 'Featured agent').strip()[:80] or 'Featured agent'
                if user_id < 1 or duration not in {'7', '30', '90', '365', 'forever', 'remove'}: raise ValueError('Choose a valid badge duration')
                agents = rows("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=%s AND r.name='agent' AND u.status='active'", [user_id])
                if not agents: raise ValueError('Active agent not found')
                execute('UPDATE agent_badges SET expires_at=UTC_TIMESTAMP() WHERE agent_user_id=%s AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())', [user_id])
                if duration != 'remove':
                    expires_at = None if duration == 'forever' else timezone.now() + timedelta(days=int(duration))
                    execute('INSERT INTO agent_badges (agent_user_id,badge_label,starts_at,expires_at,assigned_by) VALUES (%s,%s,UTC_TIMESTAMP(),%s,NULL)', [user_id, label, expires_at])
                audit('agent_badge_updated', 'user', user_id, {'label': label, 'duration': duration})
            elif action == 'report-status':
                report_id = int(request.POST['id']); status = request.POST.get('status', '')
                resolution_note = request.POST.get('resolution_note', '').strip()[:1000]
                if report_id < 1 or status not in {'open', 'reviewing', 'resolved', 'dismissed'}: raise ValueError('Invalid report status or ID')
                if status in {'resolved', 'dismissed'} and not resolution_note:
                    raise ValueError('Add a short resolution note before closing a report')
                execute('UPDATE user_reports SET status=%s WHERE id=%s', [status, report_id])
                audit(f'report_{status}', 'user_report', report_id, {'resolutionNote': resolution_note or None})
            elif action == 'security-alert-status':
                alert_id = int(request.POST.get('id', '0'))
                status = request.POST.get('status', '')
                if alert_id < 1 or status not in {'acknowledged', 'resolved'}:
                    raise ValueError('Choose a valid technical alert action.')
                alert_rows = rows(
                    'SELECT id,status FROM security_alerts WHERE id=%s FOR UPDATE',
                    [alert_id],
                )
                if not alert_rows:
                    raise ValueError('The technical alert no longer exists.')
                current_status = alert_rows[0]['status']
                if current_status == 'resolved' and status != 'resolved':
                    raise ValueError('A resolved alert cannot be reopened here.')
                if current_status != status and current_status != 'resolved':
                    if status == 'acknowledged':
                        execute(
                            """UPDATE security_alerts
                               SET status='acknowledged',acknowledged_by=%s,acknowledged_at=UTC_TIMESTAMP()
                               WHERE id=%s AND status<>'resolved'""",
                            [request.session.get('admin_user_id') or None, alert_id],
                        )
                    else:
                        execute(
                            """UPDATE security_alerts
                               SET status='resolved',resolved_by=%s,resolved_at=UTC_TIMESTAMP()
                               WHERE id=%s AND status<>'resolved'""",
                            [request.session.get('admin_user_id') or None, alert_id],
                        )
                    audit(
                        f'security_alert_{status}',
                        'security_alert',
                        alert_id,
                        actor_user_id=request.session.get('admin_user_id') or None,
                    )
            elif action == 'review-status':
                review_id = int(request.POST.get('id', '0'))
                review_type = request.POST.get('review_type', '')
                status = request.POST.get('status', '')
                reason = request.POST.get('reason', '').strip()[:1000]
                review_table = {'property': 'reviews', 'agent': 'agent_reviews'}.get(review_type)
                if review_id < 1 or review_table is None or status not in {'published', 'hidden'}:
                    raise ValueError('Choose a valid review moderation action')
                if status == 'hidden' and not reason:
                    raise ValueError('Add a reason before hiding a review')
                review_reference = 'listing_id' if review_type == 'property' else 'booking_id'
                review_rows = rows(
                    f'SELECT id,{review_reference} FROM {review_table} WHERE id=%s FOR UPDATE',
                    [review_id],
                )
                if not review_rows:
                    raise ValueError('Review no longer exists')
                execute(f'UPDATE {review_table} SET status=%s WHERE id=%s', [status, review_id])
                if review_type == 'property':
                    listing_id = review_rows[0]['listing_id']
                    execute(
                        """UPDATE listings SET
                             average_rating=COALESCE((SELECT AVG(rating) FROM reviews WHERE listing_id=%s AND status='published'),0),
                             review_count=(SELECT COUNT(*) FROM reviews WHERE listing_id=%s AND status='published')
                           WHERE id=%s""",
                        [listing_id, listing_id, listing_id],
                    )
                    entity_type = 'review'
                else:
                    entity_type = 'agent_review'
                audit(f'{entity_type}_{status}', entity_type, review_id, {'reason': reason or None})
            elif action == 'listing-duplicate-decision':
                low_id = int(request.POST.get('low_id', '0'))
                high_id = int(request.POST.get('high_id', '0'))
                decision = request.POST.get('decision', '')
                resolution_note = request.POST.get('resolution_note', '').strip()
                if low_id < 1 or high_id <= low_id or decision not in {'confirmed_duplicate', 'not_duplicate'}:
                    raise ValueError('Choose a valid duplicate candidate and decision')
                if not resolution_note or len(resolution_note) > 1000:
                    raise ValueError('Enter a review note of up to 1000 characters')
                matching_pair = rows(
                    """SELECT a.id FROM listings a JOIN listings b ON b.id=%s
                       WHERE a.id=%s AND a.id<b.id
                         AND a.status IN ('pending_review','published','unpublished','rejected')
                         AND b.status IN ('pending_review','published','unpublished','rejected')
                         AND a.deleted_at IS NULL AND b.deleted_at IS NULL
                         AND LOWER(TRIM(a.city))=LOWER(TRIM(b.city))
                         AND (
                           (TRIM(a.address_line1)<>'' AND LOWER(TRIM(a.address_line1))=LOWER(TRIM(b.address_line1)))
                           OR (a.property_type_id=b.property_type_id
                             AND LOWER(TRIM(a.title))=LOWER(TRIM(b.title))
                             AND LOWER(TRIM(a.description))=LOWER(TRIM(b.description)))
                         )
                       FOR UPDATE""",
                    [high_id, low_id],
                )
                if not matching_pair:
                    raise ValueError('This duplicate candidate changed or is no longer available for review')
                execute(
                    """INSERT INTO listing_duplicate_reviews
                       (listing_low_id,listing_high_id,decision,resolution_note,reviewed_by,reviewed_at)
                       VALUES (%s,%s,%s,%s,NULL,UTC_TIMESTAMP())
                       ON DUPLICATE KEY UPDATE decision=VALUES(decision),
                         resolution_note=VALUES(resolution_note),reviewed_by=NULL,reviewed_at=UTC_TIMESTAMP()""",
                    [low_id, high_id, decision, resolution_note],
                )
                audit('listing_duplicate_reviewed', 'listing_pair', low_id, {
                    'otherListingId': high_id,
                    'decision': decision,
                    'resolutionNote': resolution_note,
                })
            elif action == 'listing-details-save':
                listing_id = int(request.POST.get('id', '0'))
                current_listing = rows(
                    """SELECT id,status,address_line1,neighborhood,district,ward,city,region,country_code
                       FROM listings WHERE id=%s FOR UPDATE""",
                    [listing_id],
                ) if listing_id > 0 else []
                if not current_listing:
                    raise ValueError('Listing no longer exists')
                title = request.POST.get('title', '').strip()
                description = request.POST.get('description', '').strip()
                address_line1 = request.POST.get('address_line1', '').strip()
                neighborhood = request.POST.get('neighborhood', '').strip()
                district = request.POST.get('district', '').strip()
                ward = request.POST.get('ward', '').strip()
                city = request.POST.get('city', '').strip()
                region = request.POST.get('region', '').strip()
                country_code = request.POST.get('country_code', '').strip().upper()
                if not title or len(title) > 180:
                    raise ValueError('Enter a listing title within 180 characters')
                if not description or len(description) > 5000:
                    raise ValueError('Enter a listing description within 5,000 characters')
                if not address_line1 or len(address_line1) > 190 or not city or len(city) > 100:
                    raise ValueError('Enter the listing street address and city')
                if any(len(value) > limit for value, limit in (
                    (neighborhood, 120), (district, 100), (ward, 100), (region, 100),
                )):
                    raise ValueError('A location field exceeds its allowed length')
                if country_code and not re.fullmatch(r'[A-Z]{2}', country_code):
                    raise ValueError('Country code must be a two-letter code')
                execute(
                    """UPDATE listings SET title=%s,description=%s,address_line1=%s,neighborhood=%s,
                       district=%s,ward=%s,city=%s,region=%s,country_code=%s WHERE id=%s""",
                    [title, description, address_line1, neighborhood or None, district or None,
                     ward or None, city, region or None, country_code or None, listing_id],
                )
                location_fields = {
                    'address_line1': address_line1,
                    'neighborhood': neighborhood,
                    'district': district,
                    'ward': ward,
                    'city': city,
                    'region': region,
                    'country_code': country_code,
                }
                location_review_reset = False
                location_changed = any(
                    str(current_listing[0].get(field) or '').strip().casefold()
                    != value.strip().casefold()
                    for field, value in location_fields.items()
                )
                if location_changed:
                    prior_verification = rows(
                        """SELECT identity_status,location_status,authority_status,documents_status
                           FROM listing_verifications WHERE listing_id=%s FOR UPDATE""",
                        [listing_id],
                    )
                    if prior_verification:
                        verification = prior_verification[0]
                        reset_checks = ('location_status', 'authority_status', 'documents_status')
                        changed_checks = [
                            check for check in reset_checks
                            if verification.get(check) != 'not_reviewed'
                        ]
                        if changed_checks:
                            execute(
                                """UPDATE listing_verifications SET
                                   location_status='not_reviewed',authority_status='not_reviewed',
                                   documents_status='not_reviewed',
                                   verification_status=CASE
                                     WHEN identity_status='rejected' THEN 'rejected'
                                     WHEN identity_status='checked' THEN 'under_review'
                                     ELSE 'submitted' END,
                                   submitted_at=UTC_TIMESTAMP(),verified_at=NULL,reviewed_by=NULL,
                                   rejection_reason=NULL WHERE listing_id=%s""",
                                [listing_id],
                            )
                            actor_label = (
                                request.session.get('admin_name')
                                or request.session.get('admin_username')
                                or request.session.get('admin_label')
                                or 'Founder Console'
                            )[:120]
                            for check in changed_checks:
                                execute(
                                    """INSERT INTO listing_verification_events
                                       (listing_id,actor_user_id,actor_label,check_name,previous_status,new_status,reason)
                                       VALUES (%s,NULL,%s,%s,%s,'not_reviewed',
                                               'Listing location changed by an administrator; check reopened')""",
                                    [listing_id, actor_label, check, verification.get(check)],
                                )
                            location_review_reset = True
                    if current_listing[0]['status'] == 'published':
                        execute(
                            """UPDATE listings SET status='pending_review' WHERE id=%s""",
                            [listing_id],
                        )
                        location_review_reset = True
                audit('listing_details_updated', 'listing', listing_id, {
                    'fields': ['title', 'description', 'address_line1', 'neighborhood', 'district',
                               'ward', 'city', 'region', 'country_code'],
                    'locationReviewReset': location_review_reset,
                })
            elif action == 'listing-status':
                listing_id = int(request.POST['id']); status = request.POST['status']
                if status not in {'published', 'rejected', 'unpublished'}: raise ValueError('Invalid listing status')
                reason = request.POST.get('reason', '').strip()
                if status == 'rejected' and not reason:
                    raise ValueError('Enter a reason when rejecting a listing')
                if len(reason) > 500:
                    raise ValueError('Listing decision reason must be 500 characters or fewer')
                if status == 'published':
                    verification = rows(
                        """SELECT verification_status,
                                  (expires_at IS NULL OR expires_at>=UTC_DATE()) is_current
                           FROM listing_verifications WHERE listing_id=%s FOR UPDATE""",
                        [listing_id],
                    )
                    if not verification or verification[0]['verification_status'] != 'verified' or not verification[0]['is_current']:
                        raise ValueError('Complete identity, location, authorization, and document checks before publishing this property')
                execute('UPDATE listings SET status=%s,published_at=IF(%s=\'published\',COALESCE(published_at,UTC_TIMESTAMP()),published_at) WHERE id=%s', [status, status, listing_id])
                if status == 'rejected':
                    audit(f'listing_{status}', 'listing', listing_id, {'reason': reason})
                else:
                    audit(f'listing_{status}', 'listing', listing_id)
            elif action == 'listing-verification':
                listing_id = int(request.POST.get('id', '0'))
                check = request.POST.get('check', '')
                status = request.POST.get('status', '')
                reason = request.POST.get('reason', '').strip()
                check_columns = {'identity_status', 'location_status', 'authority_status', 'documents_status'}
                if listing_id < 1 or check not in check_columns or status not in {'checked', 'rejected'}:
                    raise ValueError('Choose a valid property verification check and decision')
                if status == 'rejected' and not reason:
                    raise ValueError('Enter a reason when rejecting a verification check')
                if len(reason) > 500:
                    raise ValueError('Verification reason must be 500 characters or fewer')
                verification = rows(
                    'SELECT * FROM listing_verifications WHERE listing_id=%s FOR UPDATE',
                    [listing_id],
                )
                if not verification:
                    execute(
                        'INSERT INTO listing_verifications (listing_id,verification_status,submitted_at) VALUES (%s,\'submitted\',UTC_TIMESTAMP())',
                        [listing_id],
                    )
                    previous_checks = {
                        'identity_status': 'not_reviewed',
                        'location_status': 'not_reviewed',
                        'authority_status': 'not_reviewed',
                        'documents_status': 'not_reviewed',
                    }
                    previous_overall = 'submitted'
                else:
                    previous_checks = {key: verification[0][key] for key in check_columns}
                    previous_overall = verification[0]['verification_status']
                check_order = ('identity_status', 'location_status', 'authority_status', 'documents_status')
                if any(previous_checks[prior] != 'checked' for prior in check_order[:check_order.index(check)]):
                    raise ValueError('Complete the earlier property checks in order before recording this step')
                if check in {'identity_status', 'documents_status'} and status == 'checked' and not rows(
                    """SELECT iv.id FROM identity_verifications iv
                       JOIN listings l ON iv.user_id IN (l.owner_user_id,l.agent_user_id)
                       WHERE l.id=%s AND iv.document_file_key IS NOT NULL
                       ORDER BY CASE WHEN iv.user_id=l.agent_user_id THEN 0 ELSE 1 END,
                         iv.created_at DESC,iv.id DESC LIMIT 1""",
                    [listing_id],
                ):
                    raise ValueError('Review the submitted property document before completing this check')
                previous_status = previous_checks[check]
                previous_checks[check] = status
                if 'rejected' in previous_checks.values():
                    overall_status = 'rejected'
                elif all(value == 'checked' for value in previous_checks.values()):
                    overall_status = 'verified'
                elif 'checked' in previous_checks.values():
                    overall_status = 'under_review'
                else:
                    overall_status = 'submitted'
                execute(
                    f"""UPDATE listing_verifications SET {check}=%s,verification_status=%s,
                        verified_at=IF(%s='verified',UTC_TIMESTAMP(),NULL),
                        rejection_reason=%s WHERE listing_id=%s""",
                    [status, overall_status, overall_status, reason if status == 'rejected' else None, listing_id],
                )
                actor_label = (
                    request.session.get('admin_name')
                    or request.session.get('admin_username')
                    or request.session.get('admin_label')
                    or 'Founder Console'
                )[:120]
                execute(
                    """INSERT INTO listing_verification_events
                       (listing_id,actor_user_id,actor_label,check_name,previous_status,new_status,reason)
                       VALUES (%s,NULL,%s,%s,%s,%s,%s)""",
                    [listing_id, actor_label, check, previous_status, status, reason or None],
                )
                audit(
                    f'property_{check.removesuffix("_status")}_{status}',
                    'listing',
                    listing_id,
                    {
                        'verification_status': overall_status,
                        'previous_status': previous_overall,
                        'actor_label': actor_label,
                    },
                )
            elif action == 'post-status':
                post_id = int(request.POST['id']); status = request.POST['status']
                if status not in {'draft', 'pending_review', 'published'}: raise ValueError('Invalid post status')
                execute('UPDATE posts SET status=%s WHERE id=%s', [status, post_id]); audit(f'post_{status}', 'post', post_id)
            elif action == 'booking-status':
                booking_id = int(request.POST['id']); status = request.POST['status']
                if status not in {'confirmed', 'declined', 'cancelled', 'completed'}: raise ValueError('Invalid booking status')
                execute('UPDATE bookings SET status=%s WHERE id=%s AND status NOT IN (\'completed\',\'cancelled\')', [status, booking_id]); audit(f'booking_{status}', 'booking', booking_id)
            elif action == 'verification-status':
                verification_id = int(request.POST['id']); status = request.POST['status']
                if status not in {'approved', 'rejected', 'needs_resubmission'}: raise ValueError('Invalid verification status')
                reason = request.POST.get('reason', '').strip()[:500]
                if status in {'rejected', 'needs_resubmission'} and not reason: raise ValueError('A reason is required')
                execute(
                    'UPDATE identity_verifications SET status=%s,reviewed_by=%s,reviewed_at=UTC_TIMESTAMP(),rejection_reason=%s,resubmission_reason=%s WHERE id=%s',
                    [status, request.session.get('admin_user_id') or None, reason if status == 'rejected' else None, reason if status == 'needs_resubmission' else None, verification_id],
                )
                audit(f'verification_{status}', 'identity_verification', verification_id, {'reason': reason or None})
            elif action in {'verification-document', 'listing-document'}:
                record_id = int(request.POST.get('id', '0'))
                if record_id < 1:
                    raise ValueError('Choose a valid document record')
                document_kind = request.POST.get('kind', 'front') if action == 'verification-document' else 'front'
                document_columns = {
                    'front': 'document_file_key',
                    'back': 'back_document_file_key',
                    'selfie': 'selfie_file_key',
                }
                document_column = document_columns.get(document_kind)
                if not document_column:
                    raise ValueError('Choose a valid identity document')
                document_rows = rows(
                    f'SELECT iv.id FROM identity_verifications iv WHERE iv.{document_column} IS NOT NULL AND iv.id=%s'
                    if action == 'verification-document'
                    else """SELECT COALESCE(agent_doc.id,owner_doc.id) id
                            FROM listings l
                            LEFT JOIN (
                              SELECT user_id,MAX(id) latest_id FROM identity_verifications
                              WHERE document_file_key IS NOT NULL GROUP BY user_id
                            ) agent_latest ON agent_latest.user_id=l.agent_user_id
                            LEFT JOIN identity_verifications agent_doc ON agent_doc.id=agent_latest.latest_id
                            LEFT JOIN (
                              SELECT user_id,MAX(id) latest_id FROM identity_verifications
                              WHERE document_file_key IS NOT NULL GROUP BY user_id
                            ) owner_latest ON owner_latest.user_id=l.owner_user_id
                            LEFT JOIN identity_verifications owner_doc ON owner_doc.id=owner_latest.latest_id
                            WHERE l.id=%s AND COALESCE(agent_doc.id,owner_doc.id) IS NOT NULL""",
                    [record_id],
                )
                if not document_rows:
                    raise ValueError('Verification document not found')
                verification_id = document_rows[0]['id']
                marketplace_url = os.getenv('MARKETPLACE_URL', 'http://127.0.0.1:8000').rstrip('/')
                marketplace_origin = urlparse(marketplace_url)
                if (
                    not marketplace_origin.netloc
                    or marketplace_origin.scheme not in {'http', 'https'}
                    or (os.getenv('NODE_ENV') == 'production' and marketplace_origin.scheme != 'https')
                ):
                    raise ValueError('A secure marketplace URL is required to review identity documents')
                token = secrets.token_urlsafe(32)
                with transaction.atomic():
                    execute(
                        'INSERT INTO identity_document_download_tokens (token_hash,verification_id,expires_at) VALUES (%s,%s,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 MINUTE))',
                        [hashlib.sha256(token.encode('ascii')).digest(), verification_id],
                    )
                    audit('identity_document_access_granted', 'identity_verification', verification_id, {
                        'source': 'listing_review' if action == 'listing-document' else 'identity_queue',
                        'kind': document_kind,
                    })
                return redirect(
                    f'/admin/identity-documents/{verification_id}/?{urlencode({"token": token, "kind": document_kind})}'
                )
            elif action == 'feature':
                execute('UPDATE feature_flags SET enabled=%s WHERE feature_key=%s', [1 if request.POST.get('enabled') == '1' else 0, request.POST['key']]); audit('feature_updated', 'feature', None, {'key': request.POST['key']})
            elif action == 'email-template':
                template_key = request.POST.get('key', '').strip()
                subject = request.POST.get('subject', '').strip()
                body = request.POST.get('body', '').strip()
                if not re.fullmatch(r'[a-z0-9_.-]{1,80}', template_key): raise ValueError('Invalid email template key')
                if not subject or len(subject) > 255 or not body or len(body) > 20000: raise ValueError('Enter a subject and body within the allowed lengths')
                execute('INSERT INTO email_templates (template_key,subject,body,updated_by) VALUES (%s,%s,%s,NULL) ON DUPLICATE KEY UPDATE subject=VALUES(subject),body=VALUES(body),updated_by=NULL', [template_key, subject, body])
                audit('email_template_updated', 'email_template', None, {'templateKey': template_key})
            elif action == 'ip-rule':
                rule_type = request.POST.get('rule_type', '')
                cidr = request.POST.get('cidr', '').strip()
                label = request.POST.get('label', '').strip()[:120] or None
                if rule_type not in {'allow', 'deny'}: raise ValueError('Choose allow or deny for the IP rule')
                try:
                    network = ipaddress.ip_network(cidr, strict=False)
                except ValueError as error:
                    raise ValueError('Enter a valid IP address or CIDR range') from error
                normalized_cidr = str(network)
                execute('INSERT INTO admin_ip_rules (rule_type,cidr,label,enabled,created_by) VALUES (%s,%s,%s,TRUE,NULL)', [rule_type, normalized_cidr, label])
                audit('admin_ip_rule_created', 'admin_ip_rule', None, {'ruleType': rule_type, 'cidr': normalized_cidr})
            elif action == 'ip-rule-delete':
                rule_id = int(request.POST.get('id', '0'))
                if rule_id < 1: raise ValueError('Choose a valid IP rule')
                execute('DELETE FROM admin_ip_rules WHERE id=%s', [rule_id])
                audit('admin_ip_rule_deleted', 'admin_ip_rule', rule_id)
            elif action == 'setting':
                key = request.POST.get('key', '').strip()
                value = request.POST.get('value', '').strip()
                if key not in SETTING_KEYS: raise ValueError('Unknown marketplace setting')
                if key == 'maintenance_mode' and value not in {'0', '1'}: raise ValueError('Invalid maintenance mode value')
                if len(value) > 5000: raise ValueError('Setting value is too long')
                if key.startswith('social_') and value and (urlparse(value).scheme != 'https' or not urlparse(value).netloc): raise ValueError('Social links must use a secure https URL')
                execute('INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)', [key, value]); audit('admin_setting_updated', 'app_setting', None, {'key': key})
            elif action == 'monetization-plan':
                plan_id_text = request.POST.get('id', '').strip()
                plan_id = int(plan_id_text) if plan_id_text else 0
                plan_key = request.POST.get('plan_key', '').strip().lower()
                name = request.POST.get('name', '').strip()
                audience = request.POST.get('audience', '').strip()
                description = request.POST.get('description', '').strip()
                price_text = request.POST.get('price_amount', '').strip()
                currency = request.POST.get('currency', 'TZS').strip().upper()
                billing_interval = request.POST.get('billing_interval', '').strip()
                features_text = request.POST.get('features_json', '').strip()
                if plan_id_text and plan_id < 1:
                    raise ValueError('Choose a valid monetization plan')
                if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,59}', plan_key):
                    raise ValueError('Plan key must use 1–60 lowercase letters, numbers, hyphens, or underscores')
                if not name or len(name) > 100:
                    raise ValueError('Enter a plan name up to 100 characters')
                if audience not in {'tenants', 'agents', 'agencies', 'developers', 'owners'}:
                    raise ValueError('Choose a supported plan audience')
                if not description or len(description) > 1000:
                    raise ValueError('Enter a plan description up to 1,000 characters')
                if not re.fullmatch(r'[A-Z]{3}', currency):
                    raise ValueError('Currency must be a three-letter code such as TZS')
                if billing_interval not in {'monthly', 'yearly', 'one_time'}:
                    raise ValueError('Choose a supported billing interval')
                if not re.fullmatch(r'(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?', price_text):
                    raise ValueError('Enter a valid non-negative plan price')
                try:
                    price_amount = Decimal(price_text)
                except (InvalidOperation, ValueError):
                    raise ValueError('Enter a valid non-negative plan price')
                if audience in {'tenants', 'owners'} and (
                    currency != 'TZS' or price_amount != price_amount.to_integral_value()
                ):
                    raise ValueError('Tenant and owner subscription prices must be whole-number TZS amounts')
                if not features_text or len(features_text) > 5000:
                    raise ValueError('Plan features must be a JSON object up to 5,000 characters')
                try:
                    features = json.loads(features_text)
                except (TypeError, ValueError) as error:
                    raise ValueError('Plan features must be valid JSON') from error
                if not isinstance(features, dict):
                    raise ValueError('Plan features must be a JSON object')
                limit_keys = {
                    'tenants': ('saved_properties_limit', 'search_alerts_limit'),
                    'owners': ('max_active_listings', 'max_organizations'),
                }.get(audience, ())
                for limit_key in limit_keys:
                    limit_value = features.get(limit_key)
                    if limit_value is not None and (
                        type(limit_value) is not int or limit_value < 0 or limit_value > 10000
                    ):
                        raise ValueError('Tenant and owner feature limits must be whole numbers from 0 to 10,000')
                features_json = json.dumps(features, ensure_ascii=False, separators=(',', ':'))
                is_enabled = request.POST.get('is_enabled') == '1'
                if audience in {'tenants', 'owners'} and price_amount == 0 and not is_enabled:
                    free_plan_query = (
                        """SELECT id FROM monetization_plans
                           WHERE audience=%s AND is_enabled=TRUE AND price_amount=0 AND id<>%s LIMIT 1"""
                        if plan_id else
                        """SELECT id FROM monetization_plans
                           WHERE audience=%s AND is_enabled=TRUE AND price_amount=0 LIMIT 1"""
                    )
                    free_plan_params = [audience, plan_id] if plan_id else [audience]
                    if not rows(free_plan_query, free_plan_params):
                        raise ValueError('Keep at least one enabled Freemium plan for each tenant or owner audience')
                updated_by = request.session.get('admin_user_id')
                if plan_id:
                    if not rows('SELECT id FROM monetization_plans WHERE id=%s', [plan_id]):
                        raise ValueError('This monetization plan no longer exists')
                    execute(
                        """UPDATE monetization_plans SET plan_key=%s,name=%s,audience=%s,description=%s,
                                  price_amount=%s,currency=%s,billing_interval=%s,features_json=%s,
                                  is_enabled=%s,updated_by=%s WHERE id=%s""",
                        [plan_key, name, audience, description, price_amount, currency, billing_interval,
                         features_json, is_enabled, updated_by, plan_id],
                    )
                else:
                    execute(
                        """INSERT INTO monetization_plans
                           (plan_key,name,audience,description,price_amount,currency,billing_interval,
                            features_json,is_enabled,updated_by)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        [plan_key, name, audience, description, price_amount, currency, billing_interval,
                         features_json, is_enabled, updated_by],
                    )
                audit('monetization_plan_saved', 'monetization_plan', plan_id or None, {
                    'planKey': plan_key, 'audience': audience, 'currency': currency,
                    'billingInterval': billing_interval, 'enabled': is_enabled,
                })
            elif action == 'manual-subscription':
                user_id = int(request.POST.get('user_id', '0'))
                audience = request.POST.get('audience', '').strip()
                operation = request.POST.get('operation', '').strip()
                plan_key = request.POST.get('plan_key', '').strip()
                duration_months = request.POST.get('duration_months', '').strip()
                ends_on = request.POST.get('ends_on', '').strip()
                reason = request.POST.get('reason', '').strip()
                if user_id < 1 or audience not in {'owners', 'agents'}:
                    raise ValueError('Choose a valid user and subscription audience')
                if operation not in {'activate', 'extend', 'change_plan', 'cancel'}:
                    raise ValueError('Choose a valid subscription action')
                if not reason or len(reason) > 500:
                    raise ValueError('A reason of 1 to 500 characters is required')
                if request.POST.get('confirmed') != '1':
                    raise ValueError('Confirm the subscription change before applying it')
                subscription_id, before, after = manual_subscription_change(
                    user_id, audience, operation, plan_key, duration_months, ends_on,
                )
                actor_user_id = request.session.get('admin_user_id') or None
                actor_label = request.session.get('admin_name') or request.session.get('admin_username') or 'Founder administrator'
                metadata = {
                    'userId': user_id,
                    'audience': audience,
                    'reason': reason,
                    'before': before,
                    'after': after,
                    'adminLabel': actor_label,
                    'adminFounder': actor_user_id is None,
                }
                audit(
                    f'subscription_admin_{operation}',
                    'professional_subscription',
                    subscription_id,
                    metadata,
                    actor_user_id=actor_user_id,
                )
            elif action == 'subscription-status':
                subscription_id = int(request.POST.get('id', '0'))
                status = request.POST.get('status', '').strip()
                reason = request.POST.get('reason', '').strip()
                if subscription_id < 1 or status not in {'active', 'cancelled', 'expired'}:
                    raise ValueError('Choose a valid subscription status')
                if not reason or len(reason) > 500:
                    raise ValueError('A reason of 1 to 500 characters is required')
                subscription_rows = rows(
                    """SELECT id,user_id,audience,plan_key,plan_name,billing_interval,amount,status,
                              subscription_status,expires_at
                       FROM professional_subscriptions WHERE id=%s FOR UPDATE""",
                    [subscription_id],
                )
                if not subscription_rows:
                    raise ValueError('Subscription no longer exists')
                subscription = subscription_rows[0]
                if status == 'active':
                    if subscription['status'] == 'pending_payment':
                        if Decimal(str(subscription['amount'])) != 0 and not rows(
                            "SELECT id FROM payments WHERE subscription_id=%s AND status='succeeded' LIMIT 1",
                            [subscription_id],
                        ):
                            raise ValueError('A paid subscription can only be activated after verified payment')
                    elif subscription['status'] not in {'active', 'expired'}:
                        raise ValueError('Only Freemium, expired, or payment-verified subscriptions can be activated')
                    execute(
                        """UPDATE professional_subscriptions SET status='expired'
                           WHERE user_id=%s AND audience=%s AND status='active' AND id<>%s""",
                        [subscription['user_id'], subscription['audience'], subscription_id],
                    )
                    execute(
                        """UPDATE professional_subscriptions
                           SET status='active',starts_at=UTC_TIMESTAMP(),
                               expires_at=CASE billing_interval
                                 WHEN 'monthly' THEN DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 MONTH)
                                 WHEN 'yearly' THEN DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 YEAR)
                                 ELSE NULL END
                           WHERE id=%s""",
                        [subscription_id],
                    )
                else:
                    if subscription['status'] == 'pending_payment':
                        raise ValueError('Resolve or verify the payment before changing a pending subscription')
                    execute('UPDATE professional_subscriptions SET status=%s WHERE id=%s', [status, subscription_id])
                audit(f'subscription_{status}', 'professional_subscription', subscription_id, {
                    'userId': int(subscription['user_id']),
                    'audience': subscription['audience'],
                    'previousStatus': subscription['status'],
                    'before': {
                        'planKey': subscription['plan_key'],
                        'planName': subscription['plan_name'],
                        'status': subscription.get('subscription_status') or subscription['status'],
                        'expiresAt': str(subscription['expires_at']) if subscription.get('expires_at') else None,
                    },
                    'after': {'status': status},
                    'reason': reason,
                }, actor_user_id=request.session.get('admin_user_id') or None)
            else:
                raise ValueError('Unknown admin action')
        action_id = request.POST.get('id', '').strip()
        action_status = request.POST.get('status', '').strip()
        success_messages = {
            'admin-create': 'Administrator account created',
            'user-status': {
                'active': 'User account restored',
                'suspended': 'User account suspended',
                'deleted': 'User account deactivated',
            },
            'user-hard-delete': 'User account permanently deleted',
            'user-role': f"Role {'assigned to' if request.POST.get('operation', 'assign') == 'assign' else 'removed from'} user",
            'mfa-reset': 'Multi-factor authentication reset for user',
            'account-unlock': 'Account lockout cleared',
            'recovery-request': 'Password recovery request updated',
            'agent-status': f"Agent application {action_status}",
            'business-status': f"Organization {action_status}",
            'business-publishing': 'Owner direct publishing enabled' if request.POST.get('enabled') == '1' else 'Owner direct publishing disabled',
            'badge': 'Agent badge removed' if request.POST.get('duration') == 'remove' else 'Agent badge updated',
            'report-status': f"Safety report marked {action_status}",
            'review-status': f"Review marked {action_status}",
            'listing-duplicate-decision': f"Duplicate candidate marked {request.POST.get('decision', '')}",
            'listing-status': f"Listing {action_status}",
            'listing-verification': 'Property verification step recorded',
            'listing-details-save': 'Listing details updated',
            'listing-document': 'Secure property document opened',
            'user-profile-save': 'Account profile details updated',
            'post-status': f"Post marked {action_status}",
            'booking-status': f"Booking marked {action_status}",
            'verification-status': f"Identity verification {action_status}",
            'feature': 'Marketplace feature setting updated',
            'email-template': 'Email template saved',
            'ip-rule': 'Administrator IP rule added',
            'ip-rule-delete': 'Administrator IP rule deleted',
            'setting': f"Marketplace setting '{request.POST.get('key', '').replace('_', ' ')}' saved",
            'monetization-plan': 'Monetization plan saved (checkout remains disabled)',
            'subscription-status': f"Subscription marked {action_status}",
            'manual-subscription': f"Subscription {request.POST.get('operation', 'change').replace('_', ' ')} applied",
        }
        success_message = success_messages.get(action, 'Administrative action completed successfully.')
        if action == 'user-status':
            success_message = success_message.get(action_status, 'User account status updated')
        elif action == 'admin-create':
            if created_admin_id is not None:
                action_id = str(created_admin_id)
        elif action == 'user-role':
            role = request.POST.get('role', 'account')
            operation = 'assigned to' if request.POST.get('operation', 'assign') == 'assign' else 'removed from'
            success_message = f"Role '{role}' {operation} user"
        elif action == 'recovery-request' and issued_temporary_password:
            success_message = f"Temporary password issued once: {issued_temporary_password}. Deliver it out of band; it expires in 24 hours."
        messages.success(request, f'{success_message}.')
    except IntegrityError as error:
        if action == 'admin-create':
            created_admin_id = None
            action_error = 'An account with that username, email, or phone already exists'
        else:
            messages.error(request, str(error))
    except Exception as error:
        if action == 'admin-create':
            created_admin_id = None
            action_error = str(error)
        else:
            messages.error(request, str(error))
    if action == 'admin-create' and created_admin_id is None:
        form_values = {
            key: request.POST.get(key, '').strip()
            for key in ('firstName', 'lastName', 'username', 'email', 'phone', 'city')
        }
        try:
            form_step = max(0, min(int(request.POST.get('formStep', '0')), 2))
        except ValueError:
            form_step = 0
        error_text = action_error.lower()
        if 'administrator password to confirm' in error_text:
            form_step = 2
        elif 'password' in error_text:
            form_step = 1
        elif action_error:
            form_step = 0
        return render(request, 'admin_wizard.html', admin_create_context(form_values, form_step, action_error))
    return_to = request.POST.get('return_to', '')
    if action in {'user-hard-delete', 'admin-delete'}:
        if action == 'admin-delete':
            return redirect('/admin/?section=access')
        return redirect('/admin/?section=users')
    if action == 'admin-create' and created_admin_id is not None:
        return redirect(f'/admin/admins/{created_admin_id}/')
    if action in {'listing-status', 'listing-verification', 'listing-duplicate-decision'} and request.POST.get('listing_tab') in {'review', 'available'}:
        listing_tab = request.POST['listing_tab']
        listing_sort = request.POST.get('listing_sort', 'updated')
        if listing_sort not in {'updated', 'oldest', 'title', 'city', 'price_low', 'price_high'}:
            listing_sort = 'updated'
        params = {
            'section': 'listings',
            'listing_tab': listing_tab,
            'listing_sort': listing_sort,
            'listing_q': request.POST.get('listing_query', '').strip()[:100],
        }
        if listing_tab == 'review':
            listing_status = request.POST.get('listing_status', 'all')
            params['listing_status'] = listing_status if listing_status in {'all', 'pending_review', 'draft'} else 'all'
        return redirect(f'/admin/?{urlencode(params)}')
    if (
        action in {'listing-details-save', 'listing-verification', 'listing-status'}
        and re.fullmatch(r'/admin/listings/\d+/', return_to)
        and url_has_allowed_host_and_scheme(return_to, allowed_hosts={request.get_host()}, require_https=request.is_secure())
    ):
        return redirect(return_to)
    if (
        (return_to.startswith('/admin/users/') or return_to.startswith('/admin/organizations/'))
        and return_to.endswith('/')
        and url_has_allowed_host_and_scheme(return_to, allowed_hosts={request.get_host()}, require_https=request.is_secure())
    ):
        return redirect(return_to)
    if re.fullmatch(r'/admin/admins/\d+/', return_to) and url_has_allowed_host_and_scheme(return_to, allowed_hosts={request.get_host()}, require_https=request.is_secure()):
        return redirect(return_to)
    return redirect(f'/admin/?section={request.POST.get("section", "overview")}')
