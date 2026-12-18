"""Small helpers: errors, ids, rate limiting, and input validation. Every user input goes through these."""
from collections import defaultdict
from functools import wraps
import html
import re
import secrets
import time

from flask import current_app, g, jsonify, request


class ApiError(Exception):
    def __init__(self, message, status=400, code=None):
        super().__init__(message)
        self.message, self.status, self.code = message, status, code


def ok(payload=None, status=200):
    return jsonify(payload or {}), status


def now_ms():
    return int(time.time() * 1000)


_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I: easier to read over a phone call


def new_id(prefix):
    code = "".join(secrets.choice(_ALPHABET) for _ in range(5))
    return f"{prefix}-{time.strftime('%y%m%d', time.gmtime())}-{code}"


_RATE_BUCKETS = defaultdict(list)


def rate_limit(limit=None, window_sec=60):
    """Simple sliding-window rate limiter for sensitive endpoints."""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            if current_app.config.get("TESTING"):
                return fn(*args, **kwargs)
            max_req = limit or current_app.config.get("RATE_LIMIT_PER_MIN", 60)
            actor = getattr(g, "uid", None) or request.remote_addr or "anon"
            key = f"{request.endpoint}:{actor}"
            now = time.time()
            bucket = [t for t in _RATE_BUCKETS[key] if now - t < window_sec]
            if len(bucket) >= max_req:
                raise ApiError("Too many requests. Please wait a moment and try again.", 429, "rate_limited")
            bucket.append(now)
            _RATE_BUCKETS[key] = bucket
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def sanitize_text(v):
    """Strip control characters and escape unsafe angle brackets."""
    v = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", v)
    return html.escape(v, quote=False)


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Send a JSON body")
    return data


def _label(key):
    return key.replace("_", " ")


def text(b, key, max_len=500, required=False):
    v = b.get(key)
    if v is None or (isinstance(v, str) and not v.strip()):
        if required:
            raise ApiError(f"{_label(key).capitalize()} is required")
        return ""
    if not isinstance(v, str):
        raise ApiError(f"{_label(key).capitalize()} must be text")
    v = sanitize_text(v.strip())
    if len(v) > max_len:
        raise ApiError(f"{_label(key).capitalize()} is too long (max {max_len} characters)")
    return v


def number(b, key, lo, hi, required=False, integer=False):
    v = b.get(key)
    if v is None or v == "":
        if required:
            raise ApiError(f"{_label(key).capitalize()} is required")
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        raise ApiError(f"{_label(key).capitalize()} must be a number")
    if isinstance(v, bool) or n != n or not lo <= n <= hi:
        raise ApiError(f"{_label(key).capitalize()} must be between {lo} and {hi}")
    if integer and not float(n).is_integer():
        raise ApiError(f"{_label(key).capitalize()} must be a whole number")
    return int(n) if integer else n


def choice(b, key, options, required=True, default=None):
    v = b.get(key)
    if v is None or v == "":
        if required and default is None:  # giving a default makes the field optional
            raise ApiError(f"Choose a value for {_label(key)}")
        return default
    if v not in list(options):
        raise ApiError(f"Choose a valid value for {_label(key)}")
    return v


def phone(b, key, required=True):
    v = text(b, key, max_len=20, required=required)
    if v and not re.fullmatch(r"\+?[0-9][0-9 \-]{6,17}", v):
        raise ApiError("Enter a valid phone number, digits only (e.g. +91 98765 43210)")
    return v


def string_list(b, key, allowed):
    v = b.get(key, [])
    if not isinstance(v, list) or any(x not in list(allowed) for x in v):
        raise ApiError(f"Invalid selection for {_label(key)}")
    return sorted(set(v))


def boolean(b, key, default=False):
    v = b.get(key, default)
    if not isinstance(v, bool):
        raise ApiError(f"{_label(key).capitalize()} must be true or false")
    return v


def photo_data_url(b, key="photo_url"):
    v = b.get(key)
    if v is None or v == "":
        return ""
    if not isinstance(v, str):
        raise ApiError(f"{_label(key).capitalize()} must be a valid image")
    v = v.strip()
    if v.startswith("data:image/"):
        if not re.match(r"^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$", v):
            raise ApiError("Unsupported image format. Use PNG, JPEG, or WebP.")
        if len(v) > 200_000:
            raise ApiError("Profile photo is too large (max ~150 KB)")
        return v
    if v.startswith("https://") and len(v) <= 500:
        return v
    raise ApiError("Profile photo must be an uploaded image or https:// URL")
