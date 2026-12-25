"""JeevanRisk OS: Flask entry point.  Run:  python app.py   or   gunicorn "app:create_app()" """
import logging
import os

from flask import Flask, jsonify, render_template, request, send_from_directory

import constants as C
from config import Config
from util import ApiError

log = logging.getLogger("jeevanrisk")


def create_app(overrides=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    app.config.update(overrides or {})

    # Tests pass in a fake backend; normally we connect to real Firebase.
    if "JR_BACKEND" in app.config:
        app.extensions["jr"] = app.config["JR_BACKEND"]
        app.config["DEMO_MODE"] = False
    else:
        from firebase_setup import init_demo_backend, init_firebase
        try:
            app.extensions["jr"] = init_firebase(app.config)
            app.config["DEMO_MODE"] = False
        except (RuntimeError, FileNotFoundError, ValueError) as exc:
            log.warning("Firebase credentials unavailable; starting in local demo mode: %s", exc)
            app.extensions["jr"] = init_demo_backend()
            app.config["DEMO_MODE"] = True

    from routes import admin, ai_routes, auth_routes, emergencies, medical, notifications, responders
    for module in (auth_routes, emergencies, responders, medical, admin, ai_routes, notifications):
        app.register_blueprint(module.bp)

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/robots.txt")
    def robots_txt():
        return send_from_directory(app.static_folder, "robots.txt", mimetype="text/plain; charset=utf-8")

    @app.get("/sitemap.xml")
    def sitemap_xml():
        return send_from_directory(app.static_folder, "sitemap.xml", mimetype="application/xml; charset=utf-8")

    @app.get("/llms.txt")
    def llms_txt():
        return send_from_directory(app.static_folder, "llms.txt", mimetype="text/plain; charset=utf-8")

    @app.get("/llms-full.txt")
    def llms_full_txt():
        return send_from_directory(app.static_folder, "llms-full.txt", mimetype="text/plain; charset=utf-8")

    @app.get("/.well-known/security.txt")
    def security_txt():
        return send_from_directory(os.path.join(app.static_folder, ".well-known"), "security.txt", mimetype="text/plain; charset=utf-8")

    @app.get("/site.webmanifest")
    def webmanifest():
        return send_from_directory(app.static_folder, "site.webmanifest", mimetype="application/manifest+json")

    @app.get("/favicon.ico")
    @app.get("/favicon.svg")
    def favicon():
        return send_from_directory(app.static_folder, "icon.svg", mimetype="image/svg+xml")

    @app.get("/api/health")
    def health():
        return jsonify({"ok": True})

    @app.get("/api/config")
    def public_config():
        from services.ai import ai_enabled
        return jsonify({"firebase": app.config["FIREBASE_WEB"], "mapsKey": app.config["GOOGLE_MAPS_API_KEY"],
                        "aiEnabled": ai_enabled(), "volunteerRadiusKm": app.config["VOLUNTEER_RADIUS_KM"],
                        "autoDispatch": app.config.get("AUTO_DISPATCH", True),
                        "demoMode": app.config["DEMO_MODE"]})

    @app.get("/api/meta")
    def meta():
        return jsonify({
            "categories": C.CATEGORIES,
            "severities": C.SEVERITIES,
            "specialties": C.SPECIALTIES,
            "facilities": C.HOSPITAL_FACILITIES,
            "vehicleTypes": C.VEHICLE_TYPES,
            "volunteerSkills": C.VOLUNTEER_SKILLS,
            "erStatuses": C.ER_STATUSES,
            "assignmentFlow": C.ASSIGNMENT_FLOW,
            "checklist": [{"key": k, "label": l} for k, l in C.PARAMEDIC_CHECKLIST],
        })

    @app.get("/api/demo/listen/<collection_name>")
    def demo_listen(collection_name):
        if not app.config["DEMO_MODE"]:
            return jsonify({"error": "Demo listener is unavailable"}), 404
        from auth import require_auth

        @require_auth()
        def listen_docs():
            from data import query
            filters = []
            for raw in request.args.getlist("where"):
                parts = raw.split("|", 2)
                if len(parts) == 3:
                    filters.append((parts[0], parts[1], parts[2]))
            docs = query(collection_name, *filters)
            return jsonify({"docs": docs})

        return listen_docs()

    @app.errorhandler(ApiError)
    def api_error(err):
        return jsonify({"error": err.message, "code": err.code}), err.status

    @app.errorhandler(404)
    def not_found(_):
        return jsonify({"error": "Not found"}), 404

    @app.errorhandler(Exception)
    def unexpected(err):
        log.exception("Unhandled error")
        return jsonify({"error": "Something went wrong on the server"}), 500

    @app.after_request
    def headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if resp.mimetype == "application/json":
            resp.headers["Cache-Control"] = "no-store"
        elif request.path in ("/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt", "/.well-known/security.txt", "/site.webmanifest", "/favicon.ico", "/favicon.svg"):
            resp.headers["Cache-Control"] = "public, max-age=3600"
        elif resp.mimetype in ("text/css", "application/javascript", "text/javascript"):
            resp.headers["Cache-Control"] = "no-cache"
        return resp

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=os.getenv("FLASK_DEBUG") == "1")
