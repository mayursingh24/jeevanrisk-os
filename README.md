<div align="center">

# 🚑 JeevanRisk OS — The Complete Technical Handbook

**Emergency Response & Life-Saving Coordination Operating System**

*Connecting Emergency Reporters, Community Volunteers, Ambulance Fleets, Hospitals, and Dispatch Administrators in Real Time.*

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](#chapter-5-technology-stack--project-structure)
[![Flask](https://img.shields.io/badge/Backend-Flask%203.0%2B-000000?logo=flask&logoColor=white)](#chapter-5-technology-stack--project-structure)
[![Firebase](https://img.shields.io/badge/Database%20%26%20Auth-Firebase%20%2F%20Firestore-FFCA28?logo=firebase&logoColor=black)](#chapter-7-data-architecture--firestore-schema)
[![Gemini AI](https://img.shields.io/badge/AI-Google%20Gemini-4285F4?logo=google&logoColor=white)](#chapter-12-artificial-intelligence-subsystem-gemini)
[![Maps](https://img.shields.io/badge/Maps-Leaflet%20%2B%20OpenStreetMap-199900?logo=leaflet&logoColor=white)](#chapter-5-technology-stack--project-structure)
[![Tests](https://img.shields.io/badge/pytest-9%20passed-2ea44f)](#chapter-17-testing--quality-assurance)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel%20%7C%20Railway-000000?logo=vercel&logoColor=white)](#part-v--deployment-testing--operations)

> **⚠️ Safety Notice:** JeevanRisk OS is a coordination platform and does **not** replace official emergency services. In any life-threatening emergency, call **112** (or your local emergency number) immediately.

</div>

---

## Preface

**JeevanRisk OS** is a full-stack emergency response and hospital coordination platform modeled after **112-grade dispatch systems**. It unifies five distinct operational roles—**Emergency Reporters**, **Volunteers**, **Ambulance Fleets**, **Hospitals**, and **Administrators**—on a single real-time platform backed by Flask, Cloud Firestore, Firebase Authentication, Leaflet/OpenStreetMap, and optional server-side Google Gemini AI.

This README is structured as a **reference handbook** so any developer, operator, evaluator, or contributor can read it from cover to cover or jump directly to the chapter they need.

---

## Table of Contents

- **Part I — Foundations & Vision**
  - [Chapter 1: System Overview & Mission](#chapter-1-system-overview--mission)
  - [Chapter 2: Core Capabilities at a Glance](#chapter-2-core-capabilities-at-a-glance)
  - [Chapter 3: The Five Operational Roles](#chapter-3-the-five-operational-roles)
- **Part II — Architecture & Data Model**
  - [Chapter 4: High-Level Architecture](#chapter-4-high-level-architecture)
  - [Chapter 5: Technology Stack & Project Structure](#chapter-5-technology-stack--project-structure)
  - [Chapter 6: Domain Taxonomy & Constants](#chapter-6-domain-taxonomy--constants)
  - [Chapter 7: Data Architecture & Firestore Schema](#chapter-7-data-architecture--firestore-schema)
- **Part III — Core Engines & Workflows**
  - [Chapter 8: Broadcast Dispatch & First-Accept-Wins Engine](#chapter-8-broadcast-dispatch--first-accept-wins-engine)
  - [Chapter 9: The 6-Step Ambulance Lifecycle & Auto-Safety Timeouts](#chapter-9-the-6-step-ambulance-lifecycle--auto-safety-timeouts)
  - [Chapter 10: Transparent 100-Point Hospital Matching Algorithm](#chapter-10-transparent-100-point-hospital-matching-algorithm)
  - [Chapter 11: Clinical Assessments, Handovers & Discharge Billing Receipts](#chapter-11-clinical-assessments-handovers--discharge-billing-receipts)
  - [Chapter 12: Artificial Intelligence Subsystem (Gemini)](#chapter-12-artificial-intelligence-subsystem-gemini)
- **Part IV — Security & API Reference**
  - [Chapter 13: Authentication, Authorization & Firestore Security Rules](#chapter-13-authentication-authorization--firestore-security-rules)
  - [Chapter 14: Complete REST API Reference](#chapter-14-complete-rest-api-reference)
- **Part V — Deployment, Testing & Operations**
  - [Chapter 15: Environment Variables & Configuration Matrix](#chapter-15-environment-variables--configuration-matrix)
  - [Chapter 16: Local Development & Demo Mode Guide](#chapter-16-local-development--demo-mode-guide)
  - [Chapter 17: Testing & Quality Assurance](#chapter-17-testing--quality-assurance)
  - [Chapter 18: Production Deployment (Vercel & Railway)](#chapter-18-production-deployment-vercel--railway)
  - [Chapter 19: Operations, Troubleshooting & FAQ](#chapter-19-operations-troubleshooting--faq)
- **Appendix**
  - [Appendix A: Safety, Ethics & Human-in-the-Loop Principles](#appendix-a-safety-ethics--human-in-the-loop-principles)
  - [Appendix B: Glossary](#appendix-b-glossary)

---

# Part I — Foundations & Vision

## Chapter 1: System Overview & Mission

Every minute counts during a medical, cardiac, trauma, fire, or rescue emergency. Fragmented communication between callers, ambulances, bystanders, and hospital emergency rooms causes fatal delays. **JeevanRisk OS** addresses this gap by orchestrating the entire emergency lifecycle through a single, auditable, server-authoritative system:

1. **Rapid SOS Capture** — A reporter triggers a 112-style SOS with GPS coordinates, map pin, or manual address, plus severity and category.
2. **Simultaneous Broadcast** — Eligible nearby volunteers, available ambulances, and open hospitals are alerted in parallel.
3. **Exclusive Claim & Auto-Dispatch** — First responder/fleet/hospital to accept claims the assignment exclusively (or `AUTO_DISPATCH=1` assigns the highest-priority vehicle immediately).
4. **Live Tracking & Clinical Triage** — Real-time GPS coordinates, scene assessments, paramedic vitals, and a 10-point paramedic checklist keep downstream teams informed.
5. **Intelligent Hospital Matching** — A deterministic, explainable 100-point scoring engine ranks hospitals by distance, specialty, beds/ICU, ER status, capability, and data freshness.
6. **Structured Handover & Billing Receipt** — Hospitals accept/decline handovers, track ER admission through discharge, and produce itemized billing receipts with discounts and government subsidies (e.g., Ayushman Bharat / PM-JAY).
7. **Full Auditability** — Every state change is recorded in `incident_history` and `system_logs`, exportable as CSV for administrative review.

---

## Chapter 2: Core Capabilities at a Glance

| Capability | Description |
| :--- | :--- |
| **112-Style Broadcast Dispatch** | Alerts nearby volunteers, available ambulance fleets, and eligible hospitals simultaneously with exclusive **First-Accept-Wins** semantics. |
| **Optional Auto-Dispatch** | When `AUTO_DISPATCH=1`, selects the best `AVAILABLE` vehicle using distance + vehicle-type capability penalty and pre-computes the top hospital match. |
| **5 Role-Based Dashboards** | Tailored single-page views for Reporter (`victim`), Volunteer (`volunteer`), Ambulance Fleet (`fleet`), Hospital (`hospital`), and Administrator (`admin`). |
| **6-Step Fleet Lifecycle** | Deterministic progression: `ASSIGNED → EN_ROUTE → ON_SCENE → PATIENT_PICKED_UP → EN_ROUTE_TO_HOSPITAL → COMPLETED`. |
| **Auto-Safety Timeouts** | Automatically cancels unanswered SOS calls after **3 minutes**, idle assignments after **2 hours**, and un-admitted active emergencies after **3 hours**. |
| **100-Point Hospital Matcher** | Transparent weighted scoring with explicit exclusion reasons for hospitals that cannot accept patients. |
| **Paramedic Triage & Checklist** | Records vitals, scene assessments, and a 10-item paramedic safety/clinical checklist. |
| **Discharge & Billing Receipts** | Itemized charges (ambulance, ER, bed/ICU, medicines, diagnostics, other), discounts, government subsidies, smart double-charge prevention, and payment tracking. |
| **Server-Side Gemini AI** | Optional incident summarizer, hospital ranking explainer, emergency info assistant, SBAR handover drafter, and admin operational insights — all strictly human-reviewed. |
| **Zero-Key Interactive Maps** | Built on **Leaflet.js + OpenStreetMap** (optional `GOOGLE_MAPS_API_KEY` supported in config, but not required). |
| **Zero-Config Local Demo Mode** | Automatically falls back to an in-memory backend when Firebase credentials are unavailable, allowing instant local testing and development. |
| **Security-First Firestore** | Zero client-side writes (`allow write: if false` on every collection). All mutations go through authenticated Flask endpoints using the Firebase Admin SDK. |

---

## Chapter 3: The Five Operational Roles

Self-registration supports `victim`, `volunteer`, `fleet`, and `hospital`. The `admin` role **can never be self-selected**; it is granted exclusively to verified email addresses listed in `ADMIN_EMAILS` (or promoted by an existing administrator).

### 3.1 Emergency Reporter (`victim`)
- Trigger 112 Rapid SOS or submit detailed triage (category, severity, notes).
- Share location via device GPS, interactive Leaflet map pin, or manual geocoded address.
- Track assigned responder, ambulance driver details/photo, live ETA, and route on the map.
- Cancel active emergencies, inspect timeline history, and view discharge billing receipts.

### 3.2 Community Volunteer (`volunteer`)
- Toggle **On Duty / Off Duty** with live GPS location updates.
- Register verified skills (`first_aid`, `cpr`, `medical_professional`, `emt`, `driver`, `rescue`).
- Receive nearby broadcast alerts within `VOLUNTEER_RADIUS_KM` (default `5` km).
- Accept/reject calls, report rescue progress, and submit scene assessments.

### 3.3 Ambulance / Fleet Operator (`fleet`)
- Toggle **On Duty** and manage vehicle metadata (`bls`, `als`, `icu_mobile`, `rescue`), callsign, plate, driver name, and driver photo.
- Accept or decline broadcast SOS requests (recording decline reasons in all histories).
- Broadcast live GPS coordinates via `/api/fleets/me/location`.
- Advance missions step-by-step through the 6-step lifecycle.
- Submit paramedic vitals, 10-item checklist, ambulance billing payer mode, and ER handover packets.
- Reroute or drop patients at hospitals with multi-order support.

### 3.4 Hospital (`hospital`)
- Toggle **Accepting Patients** and set ER status (`open`, `busy`, `diverting`).
- Update bed & ICU counts with quick `-1 / +1` controls and maintain specialties/facilities.
- Review ranked incoming emergencies, accept or decline handovers, and manage multiple active incoming orders.
- Track patient status through ER admission to discharge.
- Generate and edit itemized **Discharge Billing Receipts** (with subsidy schemes and smart ambulance-charge handling).

### 3.5 Administrator (`admin`)
- Monitor real-time operational statistics, emergencies, fleets, hospitals, and volunteers.
- Verify/unverify hospitals, volunteers, and fleets.
- Activate/deactivate user accounts, change roles, delete accounts, or override fleet statuses.
- Export CSV operations reports and inspect `system_logs`.
- Configure platform settings dynamically via `/api/admin/config`.
- Generate AI-powered operational insight summaries (when Gemini is enabled).

---

# Part II — Architecture & Data Model

## Chapter 4: High-Level Architecture

JeevanRisk OS uses a **server-authoritative, read-through client architecture**. Clients read real-time state from Firestore (enforced by `firestore.rules`) or the local demo listener, while **every write mutation** travels over HTTPS to Flask blueprints authenticated with Firebase ID tokens.

```mermaid
flowchart LR
    subgraph Clients["Frontend SPA (Vanilla ES Modules + Leaflet)"]
        V["Reporter (victim)"]
        VOL["Volunteer"]
        F["Ambulance Fleet"]
        H["Hospital ER"]
        A["Administrator"]
    end

    subgraph Backend["Flask Application (app.py)"]
        AUTH["auth.py<br/>Firebase ID Token + Role Guard"]
        BP["7 API Blueprints<br/>(/api/*)"]
        DISP["services/dispatch.py<br/>Auto-Dispatch & Timeouts"]
        MATCH["services/matching.py<br/>100-Point Hospital Scorer"]
        AI["services/ai.py<br/>Gemini AI (Optional)"]
    end

    subgraph External["Cloud & External Services"]
        FAUTH["Firebase Authentication"]
        FS["Cloud Firestore<br/>(12 Collections, Read-Only Client Rules)"]
        GEM["Google Gemini API<br/>(v1beta generateContent)"]
        OSM["OpenStreetMap / Nominatim<br/>(Maps & Geocoding)"]
    end

    Clients -->|"Bearer ID Token + JSON"| AUTH
    AUTH --> BP
    BP --> DISP
    BP --> MATCH
    BP --> AI
    AUTH -->|"Verify Token"| FAUTH
    BP -->|"Admin SDK Writes/Reads"| FS
    Clients -.->|"Authorized Live Reads"| FS
    AI -->|"x-goog-api-key"| GEM
    Clients -.->|"Tiles"| OSM
    BP -.->|"Geocode"| OSM
```

### Design Principles
- **Single Source of Truth for Roles**: `auth.py` always reads the user document from Firestore (`doc("users", g.uid)`) rather than trusting client-supplied roles or stale token claims.
- **Zero Client Writes**: Firestore rules explicitly deny all writes (`allow write: if false`). Every validation, state transition, race check, and audit log executes on the Flask backend.
- **Graceful Degradation**: Missing Firebase credentials trigger `init_demo_backend()` (in-memory store with `/api/demo/listen/<collection_name>`). Missing `GEMINI_API_KEY` disables AI cleanly (`503`) without breaking any core emergency workflow.

---

## Chapter 5: Technology Stack & Project Structure

### 5.1 Technology Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Frontend** | HTML5, CSS3, Vanilla JS (ES Modules) | Zero bundler overhead; modular views under `static/js/views/` |
| **Maps & Geo** | Leaflet.js + OpenStreetMap | No Google Maps API key required; backend `/api/geocode` helper |
| **Backend** | Python 3.11+, Flask `>=3.0`, Gunicorn `>=22.0` | Application factory `create_app()` in `app.py` |
| **HTTP Client** | `requests >=2.31` | Used for Gemini REST calls & geocoding |
| **Config** | `python-dotenv >=1.0` | Loads `.env` automatically via `config.py` |
| **Database & Auth** | Firebase Admin SDK `>=6.5` + Cloud Firestore | 12 collections, composite indexes in `firestore.indexes.json` |
| **AI (Optional)** | Google Gemini API | Default model: `gemini-3.5-flash-lite` (configurable via `GEMINI_MODEL`) |
| **Testing** | `pytest >=8.0` | 9 end-to-end & edge-case tests using an in-memory fake backend |
| **Hosting** | Vercel (`vercel.json`, Fluid Compute) or Railway (`Procfile`) | Both serve `app:create_app()` |

### 5.2 Repository Layout

```text
jeevanrisk-os/
├── app.py                     # Flask app factory, core routes (/, /api/health, /api/config, /api/meta)
├── auth.py                    # @require_auth(*roles) decorator verifying Firebase ID tokens
├── config.py                  # Environment-driven Config class
├── constants.py               # Shared roles, categories, specialties, lifecycle & checklist enums
├── data.py                    # Firestore data-access helpers, notifications, system logs
├── firebase_setup.py          # Firebase Admin initialization + in-memory demo backend fallback
├── util.py                    # ApiError, timestamp (now_ms), ID generator (new_id)
├── firestore.rules            # Read-only client security rules (all writes blocked)
├── firestore.indexes.json     # Composite indexes for emergencies, notifications, incident_history
├── requirements.txt           # Python dependencies
├── Procfile                   # Railway Gunicorn launch command
├── vercel.json                # Vercel Fluid Compute configuration
├── .env.example               # Template for environment variables
├── routes/
│   ├── auth_routes.py         # Registration, profile CRUD (/api/auth/register, /api/me)
│   ├── emergencies.py         # SOS creation, listing, broadcast accept/decline, GPS updates
│   ├── responders.py          # Volunteer/fleet/hospital profiles, live GPS, assign/advance/drop
│   ├── medical.py             # Scene & patient assessments, handovers, receipts, AI draft/review
│   ├── admin.py               # Stats, verification, user lifecycle, CSV report, logs, config
│   ├── ai_routes.py           # Incident summary, hospital explanation, assistant, admin insights
│   └── notifications.py       # Notification inbox (list, mark read, read-all, clear)
├── services/
│   ├── dispatch.py            # 112 auto-dispatch, vehicle penalty scoring, 3m/2h/3h auto-cancel
│   ├── matching.py            # 100-point hospital matching engine + Haversine ETA estimator
│   └── ai.py                  # Server-side Gemini REST integration & safety prompts
├── templates/
│   └── index.html             # Single-page application host template
├── static/
│   ├── css/app.css            # Application stylesheet
│   └── js/
│       ├── main.js, api.js, firebase.js, state.js, store.js, shell.js, ui.js
│       ├── geo.js, gps.js, map.js, hero3d.js, receipt.js
│       └── views/
│           ├── landing.js, auth.js, profile.js, board.js
│           └── victim.js, volunteer.js, fleet.js, hospital.js, admin.js
└── tests/
    ├── conftest.py            # Pytest fixtures
    ├── fakes.py               # In-memory Firestore & Auth fakes
    └── test_workflow.py       # 9 comprehensive workflow & safeguard tests
```

---

## Chapter 6: Domain Taxonomy & Constants

All shared vocabularies live in `constants.py` and are exposed to the frontend via `GET /api/meta`.

### 6.1 Emergency Categories → Hospital Specialties

| Category Key | Display Label | Required Specialty |
| :--- | :--- | :--- |
| `road_accident` | Road Accident | `trauma` |
| `cardiac` | Cardiac Emergency | `cardiology` |
| `breathing` | Breathing Difficulty | `pulmonology` |
| `fire` | Fire Emergency | `burns` |
| `medical` | Medical Emergency | `general` |
| `trauma` | Injury / Trauma | `trauma` |
| `disaster` | Natural Disaster | `trauma` |
| `rescue` | Rescue Request | `trauma` |
| `other` | Other | `general` |

### 6.2 Severities, ER Statuses & Vehicle Types
- **Severities**: `low`, `moderate`, `high`, `critical`
- **ER Statuses**: `open`, `busy`, `diverting`
- **Vehicle Types**: `bls` (Basic Life Support), `als` (Advanced Life Support), `icu_mobile` (Mobile ICU), `rescue` (Rescue / Extrication)
- **Hospital Specialties (9)**: `cardiology`, `trauma`, `neurology`, `pulmonology`, `burns`, `obstetrics`, `toxicology`, `orthopedics`, `general`
- **Hospital Facilities (8)**: `icu`, `trauma_bay`, `ventilator`, `blood_bank`, `burn_unit`, `cath_lab`, `ct_scan`, `ot`
- **Volunteer Skills (6)**: `first_aid`, `cpr`, `medical_professional`, `emt`, `driver`, `rescue`

### 6.3 Paramedic 10-Point Checklist
1. `scene_safe` — Scene is safe
2. `airway` — Airway is clear
3. `breathing` — Breathing assessed
4. `circulation` — Pulse and circulation checked
5. `bleeding` — Major bleeding controlled
6. `consciousness` — Consciousness level recorded
7. `spine` — Spinal precautions considered
8. `allergies` — Allergies asked
9. `medications` — Current medications asked
10. `history` — Relevant medical history asked

---

## Chapter 7: Data Architecture & Firestore Schema

JeevanRisk OS stores state across **12 Cloud Firestore collections**:

| Collection | Document ID | Primary Purpose | Client Read Access (`firestore.rules`) |
| :--- | :--- | :--- | :--- |
| `users` | `uid` | Account profile, role, `active` flag, verification metadata | Owner or `admin` |
| `emergencies` | `EM...` | Core SOS record, status, coordinates, assigned fleet/hospital, receipt | `admin`, reporter, notified users/fleets/hospitals, assigned fleet/hospital, open-pool fleet/hospital |
| `volunteers` | `uid` | Duty toggle, GPS location, skills, availability | Owner or `admin` |
| `hospitals` | `uid` | ER status, bed/ICU counts, specialties, facilities, `accepting` flag | Owner, `admin`, `fleet`, `volunteer` |
| `ambulances` | `uid` | Vehicle type, callsign, plate, driver info/photo, live GPS, status | Owner or `admin` |
| `fleet_assignments` | `AS...` | Individual ambulance mission records, step history, ETA, timeout state | Assigned `fleet_uid` or `admin` |
| `emergency_assignments` | ID | Volunteer dispatch assignment records | Assigned `volunteer_uid` or `admin` |
| `patient_assessments` | ID | Scene assessments, paramedic vitals, and checklist submissions | `admin` only |
| `hospital_handovers` | ID | Handover packet, AI draft, review status, patient ER status, receipt | Assigned `hospital_uid`, `fleet_uid`, or `admin` |
| `notifications` | ID | Per-user alert feed (`read` boolean, type, message, emergency link) | Recipient `user_uid` only |
| `incident_history` | ID | Chronological audit events tied to an `emergency_id` | `admin` only |
| `system_logs` | ID | Platform-wide security and operational audit trail | `admin` only |

### Composite Indexes (`firestore.indexes.json`)
Four composite indexes support fast ordered queries in production:
1. `emergencies`: `reporter_uid` (ASC) + `created_ms` (DESC)
2. `emergencies`: `notified_uids` (`ARRAY_CONTAINS`) + `created_ms` (DESC)
3. `notifications`: `user_uid` (ASC) + `read` (ASC)
4. `incident_history`: `emergency_id` (ASC) + `created_ms` (ASC)

---

# Part III — Core Engines & Workflows

## Chapter 8: Broadcast Dispatch & First-Accept-Wins Engine

When an emergency is created via `POST /api/emergencies`:

1. **Broadcast Mode (Default, `AUTO_DISPATCH=0`)**
   - Nearby available volunteers (within `VOLUNTEER_RADIUS_KM`), available ambulance fleets, and eligible hospitals are notified simultaneously.
   - Their UIDs are stored in `notified_uids`, `notified_fleet_uids`, and `notified_hospital_uids`.
   - When multiple responders race to accept, the **first responder/fleet/hospital to commit wins exclusively**; subsequent accept attempts receive a `409` conflict.
2. **112 Auto-Dispatch Mode (`AUTO_DISPATCH=1`)**
   - `services/dispatch.py::auto_dispatch_emergency()` pre-computes the top hospital match via `rank_hospitals()`.
   - `pick_best_ambulance()` evaluates every `AVAILABLE` ambulance with no `active_assignment`, ranking by:
     `sort_key = (distance_km + vehicle_penalty, distance_km)`
   - **Vehicle Capability Penalties** (lower is better):
     - `rescue`, `fire`, or `disaster` incidents: `rescue` vehicle gets `-2.0` km bonus.
     - `high` or `critical` severity: `icu_mobile` gets `-2.0` km, `als` gets `-1.5` km, `bls` gets `+1.0` km, `rescue` gets `+1.5` km.
   - If no ambulance is available, the SOS is escalated to all administrators with an `escalation` notification.

```mermaid
sequenceDiagram
    actor Reporter
    participant API as Flask API
    participant Dispatch as Dispatch Engine
    participant Fleet as Ambulance Fleets
    participant Hosp as Hospitals
    actor Admin

    Reporter->>API: POST /api/emergencies (SOS + GPS + Category + Severity)
    API->>Dispatch: Rank Hospitals & Notify Eligible Responders
    alt AUTO_DISPATCH=1
        Dispatch->>Dispatch: pick_best_ambulance() (distance + vehicle penalty)
        alt Ambulance Found
            Dispatch-->>Fleet: Assign Exclusive Mission (ASSIGNED)
            Dispatch-->>Reporter: Dispatched + Callsign + ETA
        else No Ambulance Available
            Dispatch-->>Admin: Unassigned SOS Escalation
        end
    else Broadcast Mode (Default)
        Dispatch-->>Fleet: Simultaneous Broadcast Alert
        Dispatch-->>Hosp: Simultaneous Incoming Alert
        Fleet->>API: POST /api/emergencies/:id/fleet-respond (accept)
        API-->>Fleet: First-Accept-Wins Assignment (ASSIGNED)
    end
```

---

## Chapter 9: The 6-Step Ambulance Lifecycle & Auto-Safety Timeouts

Every assigned ambulance progresses linearly through the immutable flow defined in `constants.py::ASSIGNMENT_FLOW`:

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE
    AVAILABLE --> ASSIGNED: Accepted / Auto-Dispatched
    ASSIGNED --> EN_ROUTE: Departing Base
    EN_ROUTE --> ON_SCENE: Arrived at Patient
    ON_SCENE --> PATIENT_PICKED_UP: Patient Loaded
    PATIENT_PICKED_UP --> EN_ROUTE_TO_HOSPITAL: Heading to ER
    EN_ROUTE_TO_HOSPITAL --> COMPLETED: Handover / Drop-off
    COMPLETED --> AVAILABLE: Vehicle Released

    ASSIGNED --> TIMED_OUT: 2h Idle / 3h Hard Limit
    EN_ROUTE --> TIMED_OUT: 2h Idle / 3h Hard Limit
    ON_SCENE --> TIMED_OUT: 2h Idle / 3h Hard Limit
    PATIENT_PICKED_UP --> TIMED_OUT: 2h Idle / 3h Hard Limit
    EN_ROUTE_TO_HOSPITAL --> TIMED_OUT: 2h Idle / 3h Hard Limit
    TIMED_OUT --> AVAILABLE: Auto-Released
```

| Fleet Assignment Step | Mapped Emergency Status | Recorded Timestamp Field |
| :--- | :--- | :--- |
| `ASSIGNED` | `dispatched` | `dispatched_ms` |
| `EN_ROUTE` | `dispatched` | `en_route_ms` |
| `ON_SCENE` | `on_scene` | `on_scene_ms` |
| `PATIENT_PICKED_UP` | `transporting` | `picked_up_ms` |
| `EN_ROUTE_TO_HOSPITAL` | `transporting` | `returning_ms` |
| `COMPLETED` | `completed` | `completed_ms` |

### Automated Safety Timeouts (`services/dispatch.py`)
To prevent orphaned SOS requests or permanently locked vehicles:
- **3-Minute Unanswered SOS Timeout** (`SOS_WAIT_TIMEOUT_MS = 180,000 ms`): Automatically cancels any `reported` emergency with no assigned ambulance after 3 minutes and notifies the reporter to retry or call 112.
- **2-Hour Idle Assignment Timeout** (`ASSIGNMENT_TIMEOUT_MS = 7,200,000 ms`): Auto-cancels active trips (`dispatched`, `on_scene`, `transporting`) that have not reached a hospital and show no progress for 2 hours, setting assignment status to `TIMED_OUT` and releasing the ambulance back to `AVAILABLE`.
- **3-Hour Hard Active Limit** (`EMERGENCY_MAX_ACTIVE_MS = 10,800,000 ms`): Force-closes any un-admitted open emergency older than 3 hours and alerts reporter, fleet, and hospital.

*(Trips that have already reached `handed_over`, `completed`, `cancelled`, `patient_status == "ADMITTED"`, or `handover_status == "accepted"` are never expired by these timeouts.)*

---

## Chapter 10: Transparent 100-Point Hospital Matching Algorithm

Implemented in `services/matching.py`, the matcher never acts as a black box. Every eligible hospital receives a full score breakdown, and every excluded hospital is returned with an explicit reason so human dispatchers understand *why* a nearby hospital was skipped.

### 10.1 Exclusion Criteria (Hard Filters)
A hospital is placed in `excluded[]` if any of the following holds:
- Missing coordinates (`lat` or `lng` is `None`) → *"No location on file"*
- `accepting` is `false` → *"Not accepting patients"*
- `er_status == "diverting"` → *"Emergency department is diverting patients"*
- `beds_available <= 0` → *"No beds available"*

### 10.2 Scoring Formula (Max = 100 Points)

| Factor | Max Weight | Exact Computation |
| :--- | :---: | :--- |
| **Distance** | `30` | `30 × max(0, 1 − km / 30)` — Haversine distance; reaches `0` at `30 km` (`FAR_KM`). |
| **Specialty** | `25` | `25` if hospital matches category's required specialty (or category needs `general`); else `0`. |
| **Beds & ICU** | `15` | `15 × min(1, beds_available / 5)`. Halved if utilization exceeds 90% (`free/total < 0.1`). `+3` bonus (capped at `15`) if `high`/`critical` and `icu_available > 0`. |
| **ER Status** | `10` | `10` for `open`; `4` (`0.4 × 10`) for `busy`. |
| **Capability** | `15` | For `high`/`critical`: `15 × (capability_level / 3)` (+`2` bonus if `icu` or `trauma_bay` facility present, capped at `15`). For `low`/`moderate`: `15 × 0.6 = 9.0`. |
| **Freshness** | `5` | `5` if `updated_ms` is within the last `60` minutes (`STALE_MIN = 60`); else `0`. |

### 10.3 Road-Distance ETA Heuristic
$$\text{ETA}_{\text{min}} = \max\!\left(1,\ \text{round}\!\left(\frac{\text{km} \times 1.3}{40} \times 60\right)\right)$$
Using `ROAD_FACTOR = 1.3` and `AVG_SPEED_KMH = 40`. *(Estimates are clearly documented as straight-line approximations, not live traffic.)*

---

## Chapter 11: Clinical Assessments, Handovers & Discharge Billing Receipts

### 11.1 Scene & Patient Assessments (`routes/medical.py`)
- **Scene Assessment** (`POST /api/emergencies/<eid>/scene-assessment`): Logged by volunteers/responders arriving on scene.
- **Paramedic Assessment** (`POST /api/emergencies/<eid>/assessment`): Records patient vitals and completion of the 10-point paramedic checklist.
- **Full History** (`GET /api/emergencies/<eid>/assessments`): Retrieves all recorded assessments for downstream hospital ER preparation.

### 11.2 Structured Hospital Handover
1. Ambulance sends handover packet via `POST /api/emergencies/<eid>/handover` (`build_summary` aggregates latest scene assessment, vitals, and checklist).
2. Hospital accepts or declines via `POST /api/handovers/<hid>/respond`.
3. Hospital updates ER patient progression (`ADMITTED`, `DISCHARGED`, etc.) via `POST /api/handovers/<hid>/status`.

### 11.3 Discharge Billing Receipt Engine (`static/js/receipt.js` + `routes/medical.py`)
When discharging a patient (or editing an existing receipt via `POST /api/handovers/<hid>/receipt`), the system records an itemized Indian-Rupee (`₹`) billing receipt:
- **Charge Items**: `ambulance_charge`, `er_charge`, `bed_icu_charge`, `medicines_charge`, `diagnostics_charge`, `other_charge`.
- **Adjustments**: `discount` and `subsidy` (with `subsidy_scheme`, e.g. *Ayushman Bharat / PM-JAY*).
- **Net Payable**: $\max(0,\ \text{subtotal} - \text{discount} - \text{subsidy})$.
- **Payment Metadata**: Method (`UPI`, `Cash`, `Card`, `Insurance`, `Govt Scheme`, `Free / Waived`), status (`Paid`, `Pending`, `Waived`), and optional notes.
- **Smart Double-Charge Prevention**:
  - If `ambulance_billing.payer == "Patient (Direct)"`, the fare is **not** auto-added to the hospital bill.
  - If `ambulance_billing.payer == "Free / Govt Scheme"`, the ambulance line stays `₹0`.
  - If `ambulance_billing.payer == "Hospital (On Bill)"`, the tie-up ambulance fare is automatically pre-filled on the discharge receipt.

---

## Chapter 12: Artificial Intelligence Subsystem (Gemini)

All Gemini calls execute **server-side only** in `services/ai.py` via `generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent` using header `x-goog-api-key`. The API key is **never** sent to the browser.

| Feature | Endpoint | Purpose | Safety Guardrail |
| :--- | :--- | :--- | :--- |
| **Incident Summarizer** | `POST /api/ai/summarize-incident` | Returns strict JSON: `incident_category`, `reported_affected_people`, `key_information`, `missing_information`, `suggested_priority_for_human_review`. | Operational review only; no medical diagnosis. |
| **Hospital Explainer** | `POST /api/emergencies/<eid>/ai-hospital-explain` | Explains the top 5 deterministic matches in 2–4 concise sentences, flagging unverified/stale records. | Strictly grounded in verified DB records; never invents beds or ETAs. |
| **Emergency Info Assistant** | `POST /api/ai/assistant` | Provides calm, practical emergency guidance under 150 words. | Always instructs calling `112 / 911` for life-threatening situations. |
| **SBAR Handover Draft** | `POST /api/handovers/<hid>/ai-draft` | Drafts a verbal ER handover (`Situation`, `Background`, `Assessment`, `Recommendation`, <120 words). | Strips patient `name` before calling Gemini; requires human review via `/ai-review`. |
| **Admin Operational Insights** | `POST /api/admin/ai-insights` | Summarizes volume, response times, capacity, and bottlenecks in 4 bullets. | Uses only recorded platform metrics; no fabricated figures. |

---

# Part IV — Security & API Reference

## Chapter 13: Authentication, Authorization & Firestore Security Rules

### 13.1 Backend Token Verification (`auth.py`)
Every protected route uses `@require_auth(*roles, allow_new=False)`:
1. Extracts the `Authorization: Bearer <ID_TOKEN>` header (`401` if missing or invalid).
2. Verifies the token via Firebase Admin SDK (`jr().verify(...)`).
3. Fetches `users/<uid>` from Firestore as the authoritative source of `role` and `active` status.
4. Blocks unregistered users (`403 not_registered`, unless `allow_new=True`) and deactivated accounts (`403 account_disabled`).
5. Enforces strict role membership (`403`).

### 13.2 Firestore Security Model (`firestore.rules`)
- **Zero Client Writes**: Every single collection enforces `allow write: if false;`.
- **Least-Privilege Reads**:
  - `users`: self or `admin`.
  - `emergencies`: reporter, notified responders/fleets/hospitals, assigned fleet/hospital, open-pool fleet/hospital, or `admin`.
  - `patient_assessments`, `incident_history`, `system_logs`: `admin` only.
  - `notifications`: owner (`user_uid == request.auth.uid`) only.
  - `hospitals`: owner, `admin`, `fleet`, or `volunteer`.

### 13.3 Secret Hygiene
- **Never commit** `.env` or `serviceAccountKey.json` to Git.
- On Vercel/Railway, pass the service account JSON via `FIREBASE_CREDENTIALS_JSON`.
- `GEMINI_API_KEY` stays strictly on the server.
- Only `FIREBASE_WEB_*` values (public by Firebase design) are served by `GET /api/config`.

---

## Chapter 14: Complete REST API Reference

All blueprint routes are mounted under `/api`.

### 14.1 System & Metadata (`app.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Serves `templates/index.html` SPA |
| `GET` | `/api/health` | Health check (`{"ok": true}`) |
| `GET` | `/api/config` | Public Firebase web config, `aiEnabled`, `autoDispatch`, `demoMode`, `volunteerRadiusKm` |
| `GET` | `/api/meta` | Shared enums: categories, severities, specialties, facilities, vehicles, skills, checklist |
| `GET` | `/api/demo/listen/<collection_name>` | Local demo-mode polling endpoint (returns `404` when not in demo mode) |

### 14.2 Authentication & Profile (`routes/auth_routes.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Register new account (`victim`, `volunteer`, `fleet`, `hospital`, or allow-listed `admin`) |
| `GET` | `/api/me` | Fetch current authenticated user profile |
| `PATCH` | `/api/me` | Update profile fields |
| `DELETE` | `/api/me` | Delete current user account |

### 14.3 Emergencies & Dispatch (`routes/emergencies.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/emergencies` | Create SOS request (triggers broadcast or auto-dispatch) |
| `GET` | `/api/emergencies` | List emergencies scoped to the authenticated role |
| `GET` | `/api/emergencies/<eid>` | Fetch single emergency record |
| `GET` | `/api/emergencies/<eid>/history` | Fetch chronological incident timeline |
| `POST` | `/api/emergencies/<eid>/cancel` | Cancel an open emergency with reason |
| `POST` | `/api/emergencies/<eid>/respond` | Volunteer accept/reject emergency |
| `POST` | `/api/emergencies/<eid>/volunteer-progress` | Update volunteer rescue progress |
| `GET` | `/api/emergencies/<eid>/hospital-matches` | Run 100-point hospital matching engine |
| `GET` | `/api/emergencies/<eid>/fleet-options` | List available ambulance options for emergency |
| `POST` | `/api/emergencies/<eid>/fleet-decline` | Fleet declines request (records reason in histories) |
| `POST` | `/api/emergencies/<eid>/fleet-respond` | Fleet accepts broadcast request (first-accept-wins) |
| `POST` | `/api/emergencies/<eid>/hospital-respond` | Hospital accepts/declines incoming request |
| `POST` | `/api/emergencies/<eid>/patient-location` | Update patient GPS coordinates |

### 14.4 Responders & Fleet Operations (`routes/responders.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/geocode` | Server-side address geocoding helper |
| `PATCH` | `/api/volunteers/me` | Update volunteer duty status, GPS, skills |
| `PATCH` | `/api/fleets/me` | Update fleet duty status, vehicle type, driver info/photo |
| `POST` | `/api/fleets/me/location` | Push live ambulance GPS coordinates |
| `PATCH` | `/api/hospitals/me` | Update hospital ER status, beds/ICU, accepting toggle, facilities |
| `GET` | `/api/hospitals` | List hospitals |
| `GET` | `/api/fleets` | List ambulance fleets |
| `GET` | `/api/volunteers` | List volunteers |
| `POST` | `/api/emergencies/<eid>/assign` | Manually assign an ambulance |
| `POST` | `/api/emergencies/<eid>/destination` | Set or reroute destination hospital |
| `POST` | `/api/emergencies/<eid>/drop-patient` | Complete patient drop-off at hospital |
| `POST` | `/api/emergencies/<eid>/advance` | Advance ambulance to next step in the 6-step lifecycle |

### 14.5 Medical, Handovers & Receipts (`routes/medical.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/emergencies/<eid>/scene-assessment` | Save volunteer/responder scene assessment |
| `POST` | `/api/emergencies/<eid>/assessment` | Save paramedic vitals & 10-point checklist |
| `GET` | `/api/emergencies/<eid>/assessments` | Retrieve assessments for an emergency |
| `POST` | `/api/emergencies/<eid>/handover` | Submit structured ER handover packet |
| `POST` | `/api/handovers/<hid>/respond` | Hospital accepts/declines handover |
| `POST` | `/api/handovers/<hid>/status` | Update patient ER status (`ADMITTED`, `DISCHARGED` + optional receipt) |
| `POST` | `/api/handovers/<hid>/receipt` | Save or update itemized discharge billing receipt |
| `POST` | `/api/handovers/<hid>/ai-draft` | Generate AI SBAR handover draft (patient name stripped) |
| `POST` | `/api/handovers/<hid>/ai-review` | Record human approval/edit of AI handover draft |

### 14.6 Administration (`routes/admin.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/admin/stats` | Real-time platform operational metrics |
| `GET` | `/api/admin/users` | List all registered users |
| `POST` | `/api/admin/verify/<target_type>/<uid>` | Verify/unverify hospital, volunteer, or fleet |
| `POST` | `/api/admin/users/<uid>/active` | Enable or disable user account |
| `POST` | `/api/admin/users/<uid>/role` | Change user role |
| `DELETE` | `/api/admin/users/<uid>` | Delete user account |
| `POST` | `/api/admin/fleets/<uid>/status` | Override fleet availability status |
| `GET` | `/api/admin/report` | Export operations report as CSV |
| `GET` | `/api/admin/logs` | View `system_logs` audit trail |
| `GET` | `/api/admin/config` | Read runtime configuration |
| `PATCH` | `/api/admin/config` | Update runtime configuration |

### 14.7 Artificial Intelligence (`routes/ai_routes.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/ai/summarize-incident` | Structured JSON incident triage summary |
| `POST` | `/api/emergencies/<eid>/ai-hospital-explain` | Natural-language explanation of top hospital matches |
| `POST` | `/api/ai/assistant` | General emergency guidance assistant |
| `POST` | `/api/admin/ai-insights` | 4-bullet operational metrics summary |

### 14.8 Notifications (`routes/notifications.py`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/notifications` | Fetch user's notifications |
| `POST` | `/api/notifications/<nid>/read` | Mark single notification read |
| `POST` | `/api/notifications/read-all` | Mark all notifications read |
| `POST` | `/api/notifications/clear` | Clear user notifications |

---

# Part V — Deployment, Testing & Operations

## Chapter 15: Environment Variables & Configuration Matrix

All variables are defined in `.env.example` and loaded by `config.py`:

| Variable | Required | Default | Purpose |
| :--- | :---: | :--- | :--- |
| `FLASK_SECRET_KEY` | Prod | `dev-only-change-me` | Random production session/signing secret |
| `FLASK_DEBUG` | No | `0` | Set to `0` in production |
| `FIREBASE_PROJECT_ID` | Firebase | `""` | Firebase project ID |
| `FIREBASE_CREDENTIALS` | Local | `serviceAccountKey.json` | Path to service account JSON (also supports `FIREBASE_CREDENTIALS_PATH`) |
| `FIREBASE_CREDENTIALS_JSON` | Hosting | `""` | Single-line service account JSON (recommended on Vercel/Railway) |
| `FIREBASE_WEB_API_KEY` | Firebase | `""` | Public Firebase Web API key |
| `FIREBASE_WEB_AUTH_DOMAIN` | Firebase | `""` | Public Firebase Auth domain |
| `FIREBASE_WEB_PROJECT_ID` | Firebase | `FIREBASE_PROJECT_ID` | Public Firebase project ID |
| `FIREBASE_WEB_APP_ID` | Firebase | `""` | Public Firebase Web App ID |
| `ADMIN_EMAILS` | Recommended | `""` | Comma-separated verified emails allowed to become `admin` |
| `GEMINI_API_KEY` | Optional | `""` | Server-side Google Gemini API key |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Gemini model ID |
| `GOOGLE_MAPS_API_KEY` | Optional | `""` | Optional; Leaflet + OpenStreetMap is primary |
| `VOLUNTEER_RADIUS_KM` | No | `5` | Broadcast radius for nearby volunteers |
| `AUTO_DISPATCH` | No | `0` | `1` enables immediate 112 auto-dispatch; `0` uses broadcast first-accept-wins |
| `RATE_LIMIT_PER_MIN` | No | `60` | Configured per-minute request limit |

---

## Chapter 16: Local Development & Demo Mode Guide

### Step 1 — Clone & Create Virtual Environment
```bash
git clone https://github.com/mayursingh24/jeevanrisk-os.git
cd jeevanrisk-os

python -m venv .venv
# Windows (PowerShell / CMD):
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate
```

### Step 2 — Install Dependencies
```bash
pip install -r requirements.txt
```

### Step 3 — Configure Environment
```bash
cp .env.example .env
```
- Populate Firebase credentials for real Cloud Firestore & Auth.
- **No Firebase yet?** Leave credentials blank—the server logs a warning and starts cleanly in **Local Demo Mode** using an in-memory backend (`firebase_setup.py::init_demo_backend()`).

### Step 4 — Run the Server
```bash
python app.py
```
Open **`http://localhost:5000`**.

---

## Chapter 17: Testing & Quality Assurance

The repository includes a pytest suite (`tests/test_workflow.py`) using isolated in-memory fakes (`tests/fakes.py`) so tests run offline in seconds with zero Firebase or Gemini quota usage.

```bash
pytest -v
```

### Verified Test Suite (`9 passed in 4.09s`)
| Test Case | What It Verifies |
| :--- | :--- |
| `test_full_workflow` | Complete end-to-end SOS → dispatch → assessment → handover → completion lifecycle |
| `test_auth_profile_and_config` | Registration, role enforcement, profile updates, and public config |
| `test_ai_endpoints_missing_and_mocked` | Graceful `503` without key + mocked Gemini JSON/text responses |
| `test_112_auto_dispatch_reroute_and_gps` | Auto-dispatch vehicle scoring, rerouting, and live GPS updates |
| `test_broadcast_first_accept_wins_race` | Concurrent broadcast acceptance guarantees exclusive single winner |
| `test_hospital_multi_order_driver_photo_timeout_and_delete` | Multi-order hospital queue, driver photo persistence, timeout recovery, deletion |
| `test_ambulance_cancel_reason_saved_in_all_histories` | Decline/cancel reasons propagated across all participant histories |
| `test_discharge_receipt_charges_discount_and_subsidy` | Itemized receipt totals, discounts, government subsidies, and payer rules |
| `test_isolation_and_three_min_sos_auto_cancel` | Cross-user isolation and 3-minute unanswered SOS auto-cancellation |

---

## Chapter 18: Production Deployment (Vercel & Railway)

### Option A: Deploy to Vercel (Recommended)
The repo includes `vercel.json` (`{ "fluid": true }`) configured for Python Fluid Compute.
1. Push your repository to GitHub (`mayursingh24/jeevanrisk-os`).
2. Import the repository in **Vercel**.
3. Configure **Project Settings → Environment Variables**:
   - `FLASK_DEBUG=0`
   - `FLASK_SECRET_KEY` (strong random string)
   - `FIREBASE_CREDENTIALS_JSON` (paste single-line `serviceAccountKey.json` — never commit the file)
   - `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID`
   - `ADMIN_EMAILS`, and optionally `GEMINI_API_KEY` / `GEMINI_MODEL` / `AUTO_DISPATCH`
4. Deploy Firestore rules and composite indexes:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
5. Add your production domain (`your-app.vercel.app`) to **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works in production.

### Option B: Deploy to Railway
The repo includes `Procfile`:
```text
web: gunicorn "app:create_app()" --bind 0.0.0.0:$PORT
```
1. Connect the GitHub repository to **Railway**.
2. Add the same environment variables in **Railway → Variables**.
3. Add your Railway domain to **Firebase Authorized Domains**.

---

## Chapter 19: Operations, Troubleshooting & FAQ

| Symptom | Likely Cause | Resolution |
| :--- | :--- | :--- |
| Server starts in *local demo mode* | Missing or unreadable `FIREBASE_CREDENTIALS` / `FIREBASE_CREDENTIALS_JSON` | Verify env var or file path in `.env`; ensure JSON is single-line on hosting platforms. |
| Google Sign-In fails in production | Production domain not whitelisted | Add your Vercel/Railway domain in **Firebase Console → Auth → Settings → Authorized domains**. |
| AI endpoints return `503` | `GEMINI_API_KEY` not set | Optional feature; set `GEMINI_API_KEY` on the server to enable AI assistance. |
| AI endpoints return `502` | Invalid key, quota limit, or upstream timeout | Verify key validity and `GEMINI_MODEL`; manual dispatch remains unaffected. |
| User gets `403 not_registered` | Signed into Firebase Auth without calling `/api/auth/register` | Complete onboarding/role selection in the UI. |
| User gets `403 account_disabled` | Account deactivated by administrator | Reactivate the user via Admin dashboard or `/api/admin/users/<uid>/active`. |
| Nearby hospital missing from recommendations | Excluded by hard filter (`accepting=false`, `diverting`, `0` beds, or missing lat/lng) | Check the `excluded[]` list returned by `/api/emergencies/<eid>/hospital-matches` for the exact reason. |

---

# Appendix

## Appendix A: Safety, Ethics & Human-in-the-Loop Principles

- **Not a Replacement for 112 / 911**: Official emergency numbers must always be called in life-threatening emergencies.
- **No Unsupervised AI Decisions**: Every AI response is explicitly flagged (`ai_generated: true`) with a disclaimer. AI never assigns ambulances, updates bed counts, or diagnoses patients.
- **Privacy by Default**: SBAR handover drafting strips patient names before sending payloads to Gemini.
- **Explainable Scoring**: Hospital recommendations include complete numerical breakdowns and exclusion reasons rather than opaque black-box rankings.

## Appendix B: Glossary

| Term | Meaning |
| :--- | :--- |
| **ALS / BLS** | Advanced / Basic Life Support ambulance capability tiers. |
| **Broadcast Dispatch** | Sending an SOS alert simultaneously to multiple eligible responders; the first to accept claims it exclusively. |
| **Fluid Compute** | Vercel's Python serverless execution model enabled via `vercel.json`. |
| **Haversine Distance** | Great-circle distance computed between two GPS `(lat, lng)` coordinates. |
| **PM-JAY / Ayushman Bharat** | Example government health subsidy scheme supported in discharge billing receipts. |
| **SBAR** | *Situation, Background, Assessment, Recommendation* — standard clinical handover format. |
| **SOS** | Urgent emergency dispatch request submitted by a reporter. |

---

<div align="center">

**Built with care for faster, smarter, more transparent emergency coordination.**

*JeevanRisk OS — [github.com/mayursingh24/jeevanrisk-os](https://github.com/mayursingh24/jeevanrisk-os)*

</div>
