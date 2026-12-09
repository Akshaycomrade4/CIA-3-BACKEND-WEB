"""
Firebase Admin SDK integration for CodeScribe AI Flask Backend.

Note on module naming:
This module sits at `backend/firebase_admin.py`. When `backend/` is on `sys.path[0]`,
Python would otherwise resolve `import firebase_admin` to this file instead of the
installed `firebase-admin` package. `_load_installed_sdk()` loads the installed
package's `__init__` and wires `__path__` to its package directory so submodules
(`firebase_admin.auth`, `firebase_admin.credentials`, `firebase_admin.firestore`,
`firebase_admin.db`, `firebase_admin.storage`) resolve cleanly without circular imports.
"""

from __future__ import annotations

import functools
import importlib.machinery
import json
import os
import sys
import threading
from typing import Any, Callable, Iterable

from flask import g, jsonify, request


def _load_installed_sdk() -> None:
    """Load the installed `firebase_admin` package from site-packages into this module."""
    backend_dir = os.path.abspath(os.path.dirname(__file__))
    search_paths = [p for p in sys.path if os.path.abspath(p or '.') != backend_dir]
    spec = importlib.machinery.PathFinder.find_spec('firebase_admin', search_paths)
    if spec is None or spec.origin is None:
        raise ImportError('The `firebase-admin` package is not installed in this Python environment.')

    pkg_paths = list(spec.submodule_search_locations or [])
    globals()['__path__'] = pkg_paths

    sdk_namespace: dict[str, Any] = {
        '__name__': 'firebase_admin',
        '__package__': 'firebase_admin',
        '__path__': pkg_paths,
        '__file__': spec.origin,
    }
    with open(spec.origin, 'r', encoding='utf-8') as sdk_init_file:
        exec(compile(sdk_init_file.read(), spec.origin, 'exec'), sdk_namespace)

    for key, value in sdk_namespace.items():
        if key not in ('__name__', '__package__', '__path__', '__file__', '__builtins__'):
            globals().setdefault(key, value)


_load_installed_sdk()

from firebase_admin import auth as fb_auth  # noqa: E402
from firebase_admin import credentials as fb_credentials  # noqa: E402
from firebase_admin import db as fb_db  # noqa: E402
from firebase_admin import firestore as fb_firestore  # noqa: E402
from firebase_admin import storage as fb_storage  # noqa: E402


_init_lock = threading.Lock()
_init_error: str | None = None


class FirebaseAuthError(Exception):
    """Raised when an Authorization header or Firebase ID token is missing or invalid."""

    def __init__(self, message: str, status_code: int = 401) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class FirebaseNotConfiguredError(Exception):
    """Raised when Firebase Admin SDK credentials are missing or invalid."""

    def __init__(self, message: str = 'Firebase Admin SDK is not configured on the server.') -> None:
        super().__init__(message)
        self.message = message


def _resolve_credentials_path() -> str | None:
    """Resolve GOOGLE_APPLICATION_CREDENTIALS relative to `backend/` when needed."""
    raw_path = os.environ.get('GOOGLE_APPLICATION_CREDENTIALS', '').strip()
    if not raw_path:
        return None
    if os.path.isabs(raw_path):
        return raw_path
    backend_dir = os.path.abspath(os.path.dirname(__file__))
    return os.path.abspath(os.path.join(backend_dir, raw_path))


def _validate_service_account_file(path: str) -> str | None:
    """Return an error string if `path` is not a readable service-account JSON file."""
    if not os.path.isfile(path):
        return f'Service account file not found at {os.path.basename(path)}.'
    try:
        with open(path, 'r', encoding='utf-8') as f:
            payload = json.load(f)
    except (OSError, json.JSONDecodeError) as exc:
        return f'Invalid service account JSON: {exc}'
    if not isinstance(payload, dict) or payload.get('type') != 'service_account':
        return 'Credential file is not a valid Firebase service_account JSON.'
    return None


def init_firebase_admin() -> Any:
    """Initialize the default Firebase Admin app at most once.

    Returns the initialized Firebase App, or `None` if service-account
    credentials are not yet configured locally.
    """
    global _init_error
    apps_dict = globals().get('_apps', {})
    if apps_dict:
        return globals()['get_app']()

    with _init_lock:
        apps_dict = globals().get('_apps', {})
        if apps_dict:
            return globals()['get_app']()

        project_id = os.environ.get('FIREBASE_PROJECT_ID', '').strip() or None
        database_url = os.environ.get('FIREBASE_DATABASE_URL', '').strip() or None
        storage_bucket = os.environ.get('FIREBASE_STORAGE_BUCKET', '').strip() or None

        options: dict[str, Any] = {}
        if project_id:
            options['projectId'] = project_id
        if database_url:
            options['databaseURL'] = database_url
        if storage_bucket:
            options['storageBucket'] = storage_bucket

        cred_path = _resolve_credentials_path()
        if cred_path:
            validation_err = _validate_service_account_file(cred_path)
            if validation_err:
                _init_error = validation_err
                return None
            try:
                cred = fb_credentials.Certificate(cred_path)
                app_instance = globals()['initialize_app'](cred, options or None)
                _init_error = None
                return app_instance
            except Exception as exc:  # pragma: no cover - defensive guard
                _init_error = f'Failed to initialize Firebase Admin SDK: {exc}'
                return None

        # Optional fallback for managed Google Cloud / Cloud Run environments
        if os.environ.get('FIREBASE_USE_ADC', '').lower() == 'true':
            try:
                cred = fb_credentials.ApplicationDefault()
                app_instance = globals()['initialize_app'](cred, options or None)
                _init_error = None
                return app_instance
            except Exception as exc:
                _init_error = f'Failed to initialize with Application Default Credentials: {exc}'
                return None

        _init_error = 'GOOGLE_APPLICATION_CREDENTIALS file is not present.'
        return None


def get_firebase_status() -> dict[str, Any]:
    """Return non-sensitive Firebase Admin configuration and initialization status."""
    app_instance = init_firebase_admin()
    cred_path = _resolve_credentials_path()
    return {
        'initialized': app_instance is not None,
        'project_id': os.environ.get('FIREBASE_PROJECT_ID', '').strip() or None,
        'credentials_configured': bool(cred_path),
        'credentials_file_present': bool(cred_path and os.path.isfile(cred_path)),
        'database_url_configured': bool(os.environ.get('FIREBASE_DATABASE_URL', '').strip()),
        'storage_bucket_configured': bool(os.environ.get('FIREBASE_STORAGE_BUCKET', '').strip()),
        'error': None if app_instance is not None else _init_error,
    }


def extract_bearer_token() -> str | None:
    """Extract a Bearer token from the HTTP Authorization header.

    Returns `None` when no Authorization header is supplied.
    Raises `FirebaseAuthError` when the header is present but malformed.
    """
    auth_header = request.headers.get('Authorization')
    if auth_header is None:
        return None

    parts = auth_header.strip().split(' ', 1)
    if len(parts) != 2 or parts[0].lower() != 'bearer' or not parts[1].strip():
        raise FirebaseAuthError('Authorization header must use Bearer <token> format.', 401)
    return parts[1].strip()


def verify_id_token(token: str, check_revoked: bool = False) -> dict[str, Any]:
    """Verify a Firebase ID token using Firebase Admin SDK and normalize user info."""
    app_instance = init_firebase_admin()
    if app_instance is None:
        raise FirebaseNotConfiguredError(_init_error or 'Firebase Admin SDK is not configured.')

    try:
        decoded = fb_auth.verify_id_token(token, app=app_instance, check_revoked=check_revoked)
    except fb_auth.ExpiredIdTokenError as exc:
        raise FirebaseAuthError('Firebase ID token has expired.', 401) from exc
    except fb_auth.RevokedIdTokenError as exc:
        raise FirebaseAuthError('Firebase ID token has been revoked.', 401) from exc
    except fb_auth.InvalidIdTokenError as exc:
        raise FirebaseAuthError('Invalid Firebase ID token.', 401) from exc
    except Exception as exc:
        raise FirebaseAuthError(f'Token verification failed: {exc}', 401) from exc

    role = decoded.get('role') or 'patient'
    if not isinstance(role, str):
        role = 'patient'

    return {
        'uid': decoded.get('uid') or decoded.get('sub'),
        'email': decoded.get('email'),
        'email_verified': bool(decoded.get('email_verified', False)),
        'name': decoded.get('name') or decoded.get('email') or 'Authenticated User',
        'picture': decoded.get('picture'),
        'role': role.lower(),
        'sign_in_provider': (decoded.get('firebase') or {}).get('sign_in_provider'),
        'claims': decoded,
    }


def _enrich_role_from_firestore(user_info: dict[str, Any]) -> dict[str, Any]:
    """Optionally enrich a verified user's role from `users/{uid}` in Firestore if not in claims."""
    if user_info.get('role') != 'patient':
        return user_info
    try:
        client = get_firestore_client()
        snap = client.collection('users').document(user_info['uid']).get()
        if snap.exists:
            data = snap.to_dict() or {}
            stored_role = data.get('role')
            if isinstance(stored_role, str) and stored_role.strip():
                user_info['role'] = stored_role.strip().lower()
    except Exception:
        # Never block authentication if Firestore is unreachable or not enabled yet
        pass
    return user_info


def require_auth(roles: Iterable[str] | None = None) -> Callable[..., Any]:
    """Decorator enforcing a valid Firebase ID token and optional role membership."""
    allowed_roles = {r.lower() for r in roles} if roles else None

    def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                token = extract_bearer_token()
                if not token:
                    return jsonify({'error': 'Authentication required. Missing Bearer token.'}), 401
                user_info = verify_id_token(token)
                if allowed_roles is not None:
                    user_info = _enrich_role_from_firestore(user_info)
                g.firebase_user = user_info
                if allowed_roles is not None and user_info['role'] not in allowed_roles:
                    return jsonify({'error': 'Forbidden. Insufficient permissions.'}), 403
            except FirebaseNotConfiguredError as exc:
                return jsonify({'error': exc.message}), 503
            except FirebaseAuthError as exc:
                return jsonify({'error': exc.message}), exc.status_code

            return fn(*args, **kwargs)

        return wrapper

    return decorator


def optional_auth() -> Callable[..., Any]:
    """Decorator that verifies an Authorization Bearer token if supplied, allowing anonymous requests."""
    def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            g.firebase_user = None
            try:
                token = extract_bearer_token()
                if token:
                    g.firebase_user = verify_id_token(token)
            except FirebaseNotConfiguredError as exc:
                return jsonify({'error': exc.message}), 503
            except FirebaseAuthError as exc:
                return jsonify({'error': exc.message}), exc.status_code
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def get_firestore_client() -> Any:
    """Return an initialized Firestore client."""
    app_instance = init_firebase_admin()
    if app_instance is None:
        raise FirebaseNotConfiguredError(_init_error or 'Firebase Admin SDK is not configured.')
    return fb_firestore.client(app=app_instance)


def get_realtime_db_ref(path: str = '/') -> Any:
    """Return a Firebase Realtime Database reference at `path`."""
    app_instance = init_firebase_admin()
    if app_instance is None:
        raise FirebaseNotConfiguredError(_init_error or 'Firebase Admin SDK is not configured.')
    if not os.environ.get('FIREBASE_DATABASE_URL', '').strip():
        raise FirebaseNotConfiguredError('FIREBASE_DATABASE_URL is not configured.')
    return fb_db.reference(path, app=app_instance)


def get_storage_bucket() -> Any:
    """Return the default Firebase Storage bucket."""
    app_instance = init_firebase_admin()
    if app_instance is None:
        raise FirebaseNotConfiguredError(_init_error or 'Firebase Admin SDK is not configured.')
    if not os.environ.get('FIREBASE_STORAGE_BUCKET', '').strip():
        raise FirebaseNotConfiguredError('FIREBASE_STORAGE_BUCKET is not configured.')
    return fb_storage.bucket(app=app_instance)
