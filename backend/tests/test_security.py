import io

import pymongo
import pytest
from starlette import status

from app.core import config
from app.core.config import COLLECTION_EXPENSES, COLLECTION_USERS, DATABASE_NAME
from app.core.db import _redact_mongo_url
from tests.conftest import create_car, create_cpo, make_password, register_and_login


def test_cors_disabled_by_default(test_app):
    response = test_app.options(
        '/users/token',
        headers={'Origin': 'https://evil.example', 'Access-Control-Request-Method': 'POST'},
    )
    assert 'access-control-allow-origin' not in response.headers


@pytest.mark.parametrize('bad_password', ['', 'short', '1234567', 'a' * 73, '€' * 25])
def test_password_policy_rejects_invalid_passwords(test_app, bad_password):
    response = test_app.post(
        '/users/register',
        json={'username': f'pwuser-{len(bad_password)}', 'password': bad_password},
    )
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


def test_login_returns_uniform_401_for_missing_user_and_wrong_password(test_app):
    register_and_login(test_app, 'sec_admin')

    missing = test_app.post('/users/token', data={'username': 'does_not_exist', 'password': 'wrong-password'})
    wrong_pw = test_app.post('/users/token', data={'username': 'sec_admin', 'password': 'wrong-password'})

    assert missing.status_code == status.HTTP_401_UNAUTHORIZED
    assert wrong_pw.status_code == status.HTTP_401_UNAUTHORIZED
    assert missing.json() == wrong_pw.json()


def test_api_token_cannot_access_admin_or_token_management(test_app):
    admin_jwt = register_and_login(test_app, 'sec_tok_admin')
    jwt_headers = {'Authorization': f'Bearer {admin_jwt}'}

    created = test_app.post('/users/api-tokens', headers=jwt_headers, json={'name': 'HA'})
    assert created.status_code == status.HTTP_200_OK, created.content
    token_id = created.json()['id']
    api_headers = {'Authorization': f'Bearer {created.json()["token"]}'}

    # API token still works for regular endpoints
    assert test_app.get('/users/me', headers=api_headers).status_code == status.HTTP_200_OK
    assert test_app.get('/car/', headers=api_headers).status_code == status.HTTP_200_OK

    # API token is rejected on admin and token management endpoints
    assert test_app.get('/admin/users', headers=api_headers).status_code == status.HTTP_403_FORBIDDEN
    assert test_app.get('/admin/settings', headers=api_headers).status_code == status.HTTP_403_FORBIDDEN
    assert test_app.get('/users/api-tokens', headers=api_headers).status_code == status.HTTP_403_FORBIDDEN
    assert (
        test_app.post('/users/api-tokens', headers=api_headers, json={'name': 'nested'}).status_code
        == status.HTTP_403_FORBIDDEN
    )
    assert (
        test_app.delete(f'/users/api-tokens/{token_id}', headers=api_headers).status_code == status.HTTP_403_FORBIDDEN
    )


def test_disabled_user_blocked_everywhere(test_app):
    jwt_token = register_and_login(test_app, 'sec_disabled')
    jwt_headers = {'Authorization': f'Bearer {jwt_token}'}
    api_token = test_app.post('/users/api-tokens', headers=jwt_headers, json={'name': 'bot'}).json()['token']
    api_headers = {'Authorization': f'Bearer {api_token}'}

    with pymongo.MongoClient(config.MONGODB_URL) as sync_client:
        sync_client[DATABASE_NAME][COLLECTION_USERS].update_one(
            {'username': 'sec_disabled'}, {'$set': {'disabled': True}}
        )

    assert (
        test_app.post(
            '/users/token', data={'username': 'sec_disabled', 'password': make_password('sec_disabled')}
        ).status_code
        == status.HTTP_403_FORBIDDEN
    )
    assert test_app.get('/users/me', headers=jwt_headers).status_code == status.HTTP_403_FORBIDDEN
    assert test_app.get('/users/me', headers=api_headers).status_code == status.HTTP_403_FORBIDDEN
    assert test_app.get('/users/api-tokens', headers=jwt_headers).status_code == status.HTTP_403_FORBIDDEN
    assert test_app.get('/car/', headers=jwt_headers).status_code == status.HTTP_403_FORBIDDEN


def test_deleted_user_jwt_cannot_hijack_reregistered_username_and_deletes_expenses(test_app):
    # Ensure we have an admin token (sec_admin from earlier test is the first user in this module)
    admin_resp = test_app.post('/users/token', data={'username': 'sec_admin', 'password': make_password('sec_admin')})
    admin_headers = {'Authorization': f'Bearer {admin_resp.json()["access_token"]}'}

    victim_jwt = register_and_login(test_app, 'reused_name')
    victim_headers = {'Authorization': f'Bearer {victim_jwt}'}
    car = create_car(test_app, victim_headers)
    exp = test_app.post(
        '/expense/',
        headers=victim_headers,
        json={'date': '2025-01-01T10:00:00Z', 'car_id': car['id'], 'category': 'tires', 'amount': 5000},
    )
    assert exp.status_code == status.HTTP_201_CREATED

    users = test_app.get('/admin/users', headers=admin_headers).json()
    victim_id = next(u['id'] for u in users if u['username'] == 'reused_name')

    del_resp = test_app.delete(f'/admin/users/{victim_id}', headers=admin_headers)
    assert del_resp.status_code == status.HTTP_200_OK

    # Expenses must be cleaned up on user deletion
    with pymongo.MongoClient(config.MONGODB_URL) as sync_client:
        remaining = sync_client[DATABASE_NAME][COLLECTION_EXPENSES].count_documents({'owner_id': victim_id})
    assert remaining == 0

    # Re-register the same username — the old JWT must remain invalid
    register_and_login(test_app, 'reused_name')
    assert test_app.get('/users/me', headers=victim_headers).status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.parametrize(
    ('method', 'path'),
    [
        ('get', '/car/not-an-object-id'),
        ('delete', '/car/not-an-object-id'),
        ('put', '/cpo/not-an-object-id'),
        ('get', '/cpo/not-an-object-id'),
        ('delete', '/cpo/not-an-object-id'),
        ('get', '/charge/not-an-object-id'),
        ('delete', '/charge/not-an-object-id'),
        ('get', '/expense/not-an-object-id'),
        ('delete', '/expense/not-an-object-id'),
        ('delete', '/users/api-tokens/not-an-object-id'),
        ('get', '/admin/users/not-an-object-id'),
        ('delete', '/admin/users/not-an-object-id'),
    ],
)
def test_invalid_object_id_returns_404_not_500(test_app, method, path):
    admin_resp = test_app.post('/users/token', data={'username': 'sec_admin', 'password': make_password('sec_admin')})
    headers = {'Authorization': f'Bearer {admin_resp.json()["access_token"]}'}
    kwargs = {'json': {'name': 'X', 'default_price': 10}} if method == 'put' else {}
    response = getattr(test_app, method)(path, headers=headers, **kwargs)
    assert response.status_code == status.HTTP_404_NOT_FOUND


def test_input_validation_bounds_and_dos_guards(test_app):
    jwt_token = register_and_login(test_app, 'sec_bounds')
    headers = {'Authorization': f'Bearer {jwt_token}'}
    car = create_car(test_app, headers)
    cpo = create_cpo(test_app, headers)

    # Pagination bounds
    for endpoint in ('/car/', '/cpo/', '/charge/', '/expense/'):
        assert test_app.get(f'{endpoint}?limit=0', headers=headers).status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        assert (
            test_app.get(f'{endpoint}?limit=9999', headers=headers).status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        assert (
            test_app.get(f'{endpoint}?offset=-1', headers=headers).status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        )

    # Zero kWh rejected (no ZeroDivisionError)
    resp = test_app.post(
        '/charge/',
        headers=headers,
        json={
            'date': '2025-02-01T10:00:00Z',
            'car_id': car['id'],
            'cpo_id': cpo['id'],
            'car_odometer': 100,
            'kwh_charged': 0,
            'price_total': 100,
            'charge_type': 'AC',
        },
    )
    assert resp.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    # Invalid cpo_id returns 422, not 500
    resp = test_app.post(
        '/charge/',
        headers=headers,
        json={
            'date': '2025-02-01T10:00:00Z',
            'car_id': car['id'],
            'cpo_id': 'not-an-object-id',
            'car_odometer': 100,
            'kwh_charged': 1000,
            'charge_type': 'AC',
        },
    )
    assert resp.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    # Huge timespan returns 406, not 500
    assert (
        test_app.get('/charge/?timespan=999999999999y', headers=headers).status_code
        == status.HTTP_422_UNPROCESSABLE_CONTENT
    )

    # CSV import rejects multi-char delimiter and >5 MiB files
    bad_delim = test_app.post(
        '/charge/csv_import',
        headers=headers,
        params={'car_id': car['id'], 'delimiter': ',,'},
        files={'csv_file': ('a.csv', io.BytesIO(b'date,kwh_charged,charge_type,cpo_name\n'), 'text/csv')},
    )
    assert bad_delim.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    oversized = test_app.post(
        '/charge/csv_import',
        headers=headers,
        params={'car_id': car['id']},
        files={'csv_file': ('big.csv', io.BytesIO(b'a' * (5 * 1024 * 1024 + 10)), 'text/csv')},
    )
    assert oversized.status_code == status.HTTP_200_OK
    assert oversized.json()['result'] == 'format-error'


def test_redact_mongo_url():
    assert _redact_mongo_url('mongodb://mongo:27017/chargelogger') == 'mongodb://mongo:27017/chargelogger'
    assert (
        _redact_mongo_url('mongodb://user:s3cr3t@mongo:27017/chargelogger') == 'mongodb://***@mongo:27017/chargelogger'
    )


def test_legacy_user_can_still_log_in_after_upgrade(test_app):
    """Existing accounts created before hardening (short password, disabled=None, empty email) must still log in."""
    from app.util.auth import create_access_token, get_password_hash

    with pymongo.MongoClient(config.MONGODB_URL) as sync_client:
        users_col = sync_client[DATABASE_NAME][COLLECTION_USERS]
        # Simulate two pre-existing users with empty email and a pre-policy short password
        users_col.insert_one(
            {
                'username': 'legacy_owner',
                'email': '',
                'full_name': None,
                'disabled': None,
                'is_admin': True,
                'password_hash': get_password_hash('short'),
            }
        )
        users_col.insert_one(
            {
                'username': 'legacy_second',
                'email': '',
                'full_name': None,
                'disabled': None,
                'is_admin': False,
                'password_hash': get_password_hash('tiny'),
            }
        )

    # Pre-upgrade JWT (sub=username) cleanly returns 401 so the SPA redirects to login
    old_jwt = create_access_token(data={'sub': 'legacy_owner'})
    assert (
        test_app.get('/users/me', headers={'Authorization': f'Bearer {old_jwt}'}).status_code
        == status.HTTP_401_UNAUTHORIZED
    )

    # Logging in with the existing short password succeeds and issues a working JWT
    login_resp = test_app.post('/users/token', data={'username': 'legacy_owner', 'password': 'short'})
    assert login_resp.status_code == status.HTTP_200_OK, login_resp.content
    new_token = login_resp.json()['access_token']
    headers = {'Authorization': f'Bearer {new_token}'}

    me = test_app.get('/users/me', headers=headers)
    assert me.status_code == status.HTTP_200_OK
    assert me.json()['username'] == 'legacy_owner'
    assert me.json()['is_admin'] is True
    assert test_app.get('/admin/users', headers=headers).status_code == status.HTTP_200_OK
    assert test_app.get('/car/', headers=headers).status_code == status.HTTP_200_OK
