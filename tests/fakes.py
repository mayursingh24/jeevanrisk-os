"""In-memory stand-in for Firestore + Firebase Auth so the API can be tested without credentials."""
import copy
from types import SimpleNamespace


def _merge(dst, src):
    for k, v in src.items():
        if isinstance(v, dict) and isinstance(dst.get(k), dict):
            _merge(dst[k], v)
        else:
            dst[k] = copy.deepcopy(v)


class Snap:
    def __init__(self, id, data):
        self.id, self._d, self.exists = id, data, data is not None

    def to_dict(self):
        return copy.deepcopy(self._d)


class Query:
    def __init__(self, store, filters=()):
        self.store, self.filters = store, tuple(filters)

    def where(self, field, op, value):
        return Query(self.store, self.filters + ((field, op, value),))

    def stream(self):
        def match(d):
            for f, op, v in self.filters:
                if op == "==" and d.get(f) != v:
                    return False
                if op == "array_contains" and v not in (d.get(f) or []):
                    return False
            return True
        return [Snap(i, d) for i, d in list(self.store.items()) if match(d)]


class Doc:
    def __init__(self, store, id):
        self.store, self.id = store, id

    def get(self):
        return Snap(self.id, self.store.get(self.id))

    def set(self, data, merge=False):
        if merge and self.id in self.store:
            _merge(self.store[self.id], data)
        else:
            self.store[self.id] = copy.deepcopy(data)

    def delete(self):
        self.store.pop(self.id, None)


class Col(Query):
    def document(self, id):
        return Doc(self.store, id)


class FakeDB:
    def __init__(self):
        self.data = {}

    def collection(self, name):
        return Col(self.data.setdefault(name, {}))


def fake_backend():
    """Token format used in tests:  uid|email|verified(0/1)"""
    claims = {}

    def verify(token):
        uid, email, verified = token.split("|")
        return {"uid": uid, "email": email, "email_verified": verified == "1"}

    return SimpleNamespace(
        db=FakeDB(),
        verify=verify,
        set_claims=lambda uid, c: claims.__setitem__(uid, c),
        delete_user=lambda uid: claims.pop(uid, None),
    ), claims
