"""Connects Flask to Firebase. Returns the three things the rest of the app needs."""
import json
from types import SimpleNamespace


def init_demo_backend():
    """Create a safe in-memory backend for local development without Firebase credentials."""
    claims = {}
    data = {}

    class Snap:
        def __init__(self, doc_id, value):
            self.id = doc_id
            self._value = value
            self.exists = value is not None

        def to_dict(self):
            import copy
            return copy.deepcopy(self._value)

    class Doc:
        def __init__(self, store, doc_id):
            self.store = store
            self.id = doc_id

        def get(self):
            return Snap(self.id, self.store.get(self.id))

        def set(self, value, merge=False):
            import copy
            if merge and self.id in self.store:
                for key, item in value.items():
                    self.store[self.id][key] = copy.deepcopy(item)
            else:
                self.store[self.id] = copy.deepcopy(value)

        def delete(self):
            self.store.pop(self.id, None)

    class Query:
        def __init__(self, store, filters=()):
            self.store = store
            self.filters = filters

        def where(self, field, op, value):
            return Query(self.store, self.filters + ((field, op, value),))

        def document(self, doc_id):
            return Doc(self.store, doc_id)

        def stream(self):
            result = []
            for doc_id, value in list(self.store.items()):
                matches = True
                for field, op, expected in self.filters:
                    actual = value.get(field)
                    if op == "==" and actual != expected:
                        matches = False
                    elif op == "array_contains" and expected not in (actual or []):
                        matches = False
                if matches:
                    result.append(Snap(doc_id, value))
            return result

    class DB:
        def collection(self, name):
            return Query(data.setdefault(name, {}))

    def verify(token):
        parts = token.split("|")
        if len(parts) != 3:
            raise ValueError("Invalid local demo token")
        uid, email, verified = parts
        if not uid:
            raise ValueError("Invalid local demo uid")
        return {"uid": uid, "email": email, "email_verified": verified == "1"}

    return SimpleNamespace(
        db=DB(),
        verify=verify,
        set_claims=lambda uid, value: claims.__setitem__(uid, value),
        delete_user=lambda uid: claims.pop(uid, None),
    )


def init_firebase(config):
    import firebase_admin
    from firebase_admin import auth, credentials, firestore

    if not firebase_admin._apps:
        if config.get("FIREBASE_CREDENTIALS_JSON"):
            info = json.loads(config["FIREBASE_CREDENTIALS_JSON"])
            if isinstance(info.get("private_key"), str):
                info["private_key"] = info["private_key"].replace("\\n", "\n")
            cred = credentials.Certificate(info)
        elif config.get("FIREBASE_CREDENTIALS_PATH"):
            cred = credentials.Certificate(config["FIREBASE_CREDENTIALS_PATH"])
        else:
            raise RuntimeError(
                "Firebase Admin credentials missing. Set FIREBASE_CREDENTIALS_PATH or "
                "FIREBASE_CREDENTIALS_JSON in .env (see README)."
            )
        firebase_admin.initialize_app(cred)
    return SimpleNamespace(
        db=firestore.client(),
        verify=auth.verify_id_token,
        set_claims=auth.set_custom_user_claims,
        delete_user=auth.delete_user,
    )
