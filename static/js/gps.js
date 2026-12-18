// Role-wide real-time GPS tracking (fleet when On Duty, volunteer when Available, patient when SOS open).
import { api } from "./api.js";
import { app } from "./state.js";
import { data } from "./store.js";

let watchId = null;
let watchMode = null;
let lastSentMs = 0;

export const gpsState = { active: false, lat: null, lng: null, updatedMs: 0, listeners: new Set() };

function emit() {
  gpsState.listeners.forEach((fn) => fn(gpsState));
}

export function onGpsUpdate(fn) {
  gpsState.listeners.add(fn);
  fn(gpsState);
  return () => gpsState.listeners.delete(fn);
}

export function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS not supported on this device"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(p.coords),
      () => reject(new Error("Allow GPS permission or enter coordinates manually")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  });
}

export function stopAllGps() {
  if (watchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(watchId);
  }
  watchId = null;
  watchMode = null;
  gpsState.active = false;
  emit();
}

function desiredMode() {
  const role = app.user?.role;
  const p = app.profile;
  if (role === "fleet" && p && p.status !== "OFFLINE") return "fleet";
  if (role === "volunteer" && p && p.available) return "volunteer";
  if (role === "victim") {
    const open = Object.values(data.emergencies || {}).find(
      (e) => e.reporter_uid === app.user.uid && ["reported", "dispatched", "on_scene"].includes(e.status),
    );
    if (open) return "victim:" + open.id;
  }
  return null;
}

export function syncRoleGps() {
  const mode = desiredMode();
  if (!mode) {
    if (watchId != null) stopAllGps();
    return;
  }
  if (watchMode === mode && watchId != null) return;
  stopAllGps();
  if (!navigator.geolocation) return;

  watchMode = mode;
  gpsState.active = true;
  emit();

  watchId = navigator.geolocation.watchPosition((pos) => {
    const now = Date.now();
    const minGap = mode === "volunteer" ? 10000 : 5000;
    if (now - lastSentMs < minGap) return;
    lastSentMs = now;

    const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    gpsState.lat = coords.lat;
    gpsState.lng = coords.lng;
    gpsState.updatedMs = now;
    emit();

    if (mode === "fleet") {
      api("/fleets/me/location", { method: "POST", body: coords }).then((r) => {
        if (app.profile) Object.assign(app.profile, { lat: r.lat, lng: r.lng, location_ms: r.location_ms });
      }).catch(() => {});
    } else if (mode === "volunteer") {
      api("/volunteers/me", { method: "PATCH", body: coords }).then((r) => {
        if (r?.profile) app.profile = r.profile;
      }).catch(() => {});
    } else if (mode.startsWith("victim:")) {
      const eid = mode.slice(7);
      api(`/emergencies/${eid}/patient-location`, { method: "POST", body: coords }).catch(() => {});
    }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
}
