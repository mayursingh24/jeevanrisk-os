"""All settings come from environment variables (see .env.example)."""
import os
from dotenv import load_dotenv

load_dotenv()


def _csv(name):
    return {x.strip().lower() for x in os.getenv(name, "").split(",") if x.strip()}


class Config:
    SECRET_KEY = os.getenv("FLASK_SECRET_KEY", "dev-only-change-me")
    FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "")
    FIREBASE_CREDENTIALS_PATH = os.getenv("FIREBASE_CREDENTIALS_PATH") or os.getenv("FIREBASE_CREDENTIALS", "")
    FIREBASE_CREDENTIALS_JSON = os.getenv("FIREBASE_CREDENTIALS_JSON", "")
    ADMIN_EMAILS = _csv("ADMIN_EMAILS")
    # Public web config: safe to send to the browser.
    FIREBASE_WEB = {
        "apiKey": os.getenv("FIREBASE_WEB_API_KEY", ""),
        "authDomain": os.getenv("FIREBASE_WEB_AUTH_DOMAIN", ""),
        "projectId": os.getenv("FIREBASE_WEB_PROJECT_ID", "") or os.getenv("FIREBASE_PROJECT_ID", ""),
        "appId": os.getenv("FIREBASE_WEB_APP_ID", ""),
    }
    GOOGLE_MAPS_API_KEY = os.getenv("GOOGLE_MAPS_API_KEY", "")  # optional; Leaflet + OpenStreetMap is primary
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")  # server-side only
    GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    VOLUNTEER_RADIUS_KM = float(os.getenv("VOLUNTEER_RADIUS_KM", "5"))
    AUTO_DISPATCH = os.getenv("AUTO_DISPATCH", "0") == "1"
    RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "60"))
