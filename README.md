# JeevanRisk OS

Emergency Response & Life-Saving Coordination Operating System connecting emergency reporters, volunteers, ambulance fleets, hospitals, and dispatch administrators.

## Key Capabilities
- **112-Style Broadcast & First-Accept-Wins Dispatch**: SOS requests alert nearby available volunteers, available ambulances, and eligible hospitals simultaneously; the first responder/ambulance/hospital to accept claims the assignment exclusively (with optional `AUTO_DISPATCH=1` mode and automatic re-routing).
- **5 Role-Based Dashboards**:
  - **Emergency Reporter**: 112 Rapid SOS + detailed triage, GPS/map/manual location, live responder tracking, cancel & history.
  - **Volunteer**: One-tap On Duty toggle with real-time GPS updates, request accept/reject, arrival & rescue progress, scene assessment.
  - **Ambulance / Fleet**: One-tap On Duty toggle, Accept/Reject SOS calls, live device GPS broadcast, 6-step lifecycle (`ASSIGNED -> EN_ROUTE -> ON_SCENE -> PATIENT_PICKED_UP -> EN_ROUTE_TO_HOSPITAL -> COMPLETED`), paramedic vitals & checklist, ER handover.
  - **Hospital**: Real-time ER accepting toggle, quick `-1 / +1` bed & ICU counters, transparent 100-point hospital matching, handover accept/decline, patient ER admission status updates.
  - **Administrator**: Real-time analytics, emergency override/monitoring, user/volunteer/hospital verification, account enable/disable, CSV operations report, audit logs, and platform config.
- **Google Gemini AI (Optional, Server-Side)**: Incident summarizer, hospital recommendation explanation, emergency information assistant, handover draft (human-reviewed), and admin operational insights.
- **Interactive Maps**: Leaflet.js + OpenStreetMap (no Maps API key required).

## Technology Stack
- **Frontend**: HTML5, CSS3, Vanilla JavaScript (ES Modules), Leaflet.js + OpenStreetMap
- **Backend**: Python 3.11+, Flask Blueprints, Gunicorn
- **Database & Auth**: Firebase Authentication + Cloud Firestore (12 collections)
- **AI**: Google Gemini API (`GEMINI_API_KEY`)
- **Deployment**: Vercel (Python Fluid Compute via `app.py` + `vercel.json`) or Railway (`Procfile`)

## Local Setup

1. Create and activate a virtual environment:
   ```bash
   python -m venv .venv
   # Windows:
   .venv\Scripts\activate
   # macOS/Linux:
   source .venv/bin/activate
   ```
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Configure `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   - `FLASK_SECRET_KEY`: Random production secret.
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CREDENTIALS` (path to `serviceAccountKey.json`, or `FIREBASE_CREDENTIALS_JSON` on hosting platforms), and `FIREBASE_WEB_*` keys.
   - `ADMIN_EMAILS`: Comma-separated verified emails for admin login.
   - `GEMINI_API_KEY`: Optional Gemini API key for AI features.
   - Without Firebase credentials, the server runs in **local demo mode** using an in-memory store for development.
4. Run locally:
   ```bash
   python app.py
   ```
   Open `http://localhost:5000`.

## Running Tests
```bash
pytest -v
```

## Deploying to Vercel
1. Push this repository to GitHub (`MAYURSINGH24/jeevanrisk-os`).
2. Import the GitHub repository in **Vercel** (Vercel detects Flask in `app.py` and `vercel.json`).
3. Add all environment variables from `.env.example` in **Vercel Project Settings -> Environment Variables**:
   - Set `FLASK_DEBUG=0`
   - Paste your single-line `serviceAccountKey.json` into `FIREBASE_CREDENTIALS_JSON` (do **not** commit `serviceAccountKey.json` to Git).
   - Set `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID`, `ADMIN_EMAILS`, and `GEMINI_API_KEY`.
4. Deploy `firestore.rules` and `firestore.indexes.json` in Firebase Console (or `firebase deploy --only firestore:rules,firestore:indexes`).
5. Add your Vercel domain (`your-app.vercel.app`) to **Firebase Console -> Authentication -> Settings -> Authorized domains** so Google Sign-In works in production.

## Deploying to Railway (Alternative)
1. Connect the GitHub repo to Railway (`Procfile`: `web: gunicorn "app:create_app()" --bind 0.0.0.0:$PORT`).
2. Set the same environment variables in Railway Variables and add the Railway domain to Firebase Authorized Domains.

> **Safety Notice**: JeevanRisk OS is a coordination platform and does not replace official emergency services. In any life-threatening emergency, call 112 (or your local emergency number) immediately.
