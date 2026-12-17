"""Verifies the Firebase ID token on every protected request and enforces roles."""
from functools import wraps

from flask import g, request

from data import doc, jr
from util import ApiError


def require_auth(*roles, allow_new=False):
    """@require_auth('admin','fleet') -> only those roles. No args -> any registered user."""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            if not header.startswith("Bearer "):
                raise ApiError("Sign in to continue", 401)
            try:
                token = jr().verify(header[7:])
            except Exception:
                raise ApiError("Your session has expired. Sign in again.", 401)
            g.token, g.uid = token, token["uid"]
            g.user = doc("users", g.uid)  # Firestore is the source of truth for role
            if g.user is None and not allow_new:
                raise ApiError("Finish setting up your account", 403, "not_registered")
            if g.user is not None and g.user.get("active") is False:
                raise ApiError("This account has been deactivated by an administrator", 403, "account_disabled")
            if roles and (g.user is None or g.user["role"] not in roles):
                raise ApiError("Your role cannot do this", 403)
            return fn(*args, **kwargs)
        return wrapper
    return decorator
