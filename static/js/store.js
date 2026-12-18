// Live data from Firestore listeners (read-only) with automatic API sync fallback.
import { api } from "./api.js";
import { listen } from "./firebase.js";

export const data = { emergencies: {}, hospital_handovers: {}, notifications: {} };
const sources = {};
const subs = new Set();
let stops = [];
let pollTimer = null;
let syncDebounce = null;
let curRole = null;
let curUid = null;

export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };

function sanitizeEmergencyDocs(docs) {
  if (!curRole || !curUid || curRole === "admin" || curRole === "victim" || curRole === "volunteer") return docs;
  if (curRole === "hospital") {
    return docs.filter((e) => {
      if (e.hospital_uid) return e.hospital_uid === curUid;
      if ((e.declined_hospital_uids || []).includes(curUid)) return false;
      return ["reported", "dispatched", "on_scene", "transporting"].includes(e.status);
    });
  }
    if (curRole === "fleet") {
    return docs.filter((e) => {
      if (e.fleet_uid) return e.fleet_uid === curUid || (e.history_fleet_uids || []).includes(curUid);
      if ((e.history_fleet_uids || []).includes(curUid)) return true;
      if ((e.declined_fleet_uids || []).includes(curUid)) return false;
      return e.status === "reported";
    });
  }
  return docs;
}

function applySource(col, name, docs, replaceAll = false) {
  const cleanDocs = col === "emergencies" && name !== "api" ? sanitizeEmergencyDocs(docs) : docs;
  if (replaceAll) {
    sources[col] = { [name]: cleanDocs };
  } else {
    (sources[col] ||= {})[name] = cleanDocs;
    if (name !== "api" && !pollTimer) delete sources[col].api;
  }
  const merged = {};
  Object.values(sources[col]).forEach((list) => list.forEach((d) => (merged[d.id] = d)));
  data[col] = merged;
  subs.forEach((fn) => fn());
}

function scheduleApiSync() {
  if (syncDebounce) return;
  syncDebounce = setTimeout(() => {
    syncDebounce = null;
    syncFromApi();
  }, 250);
}

async function syncFromApi() {
  if (!curUid) return;
  try {
    const [er, nr] = await Promise.all([
      api("/emergencies").catch(() => null),
      api("/notifications").catch(() => null),
    ]);
    if (er?.emergencies) applySource("emergencies", "api", er.emergencies, true);
    if (nr?.notifications) applySource("notifications", "api", nr.notifications, true);
  } catch { /* ignore transient offline errors */ }
}

export async function refreshNow() {
  await syncFromApi();
}

function ensureApiFallback() {
  if (pollTimer) return;
  syncFromApi();
  pollTimer = setInterval(() => {
    if (!document.hidden) syncFromApi();
  }, 2000);
}

window.addEventListener("jr:sync", () => refreshNow());
window.addEventListener("focus", () => { if (curUid) refreshNow(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && curUid) refreshNow(); });

function watch(col, name, filters) {
  stops.push(listen(col, filters, (docs) => {
    applySource(col, name, docs);
    if (col === "emergencies" || col === "notifications") scheduleApiSync();
  }, (err) => {
    console.error("Listener failed:", col, name, err.message);
    ensureApiFallback();
  }));
}

export function stopWatching() {
  stops.forEach((s) => s());
  stops = [];
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (syncDebounce) { clearTimeout(syncDebounce); syncDebounce = null; }
  curRole = null;
  curUid = null;
  for (const k of Object.keys(sources)) delete sources[k];
  data.emergencies = {};
  data.hospital_handovers = {};
  data.notifications = {};
}

// Which documents each role may listen to (must match firestore.rules).
export function startWatching(role, uid) {
  stopWatching();
  curRole = role;
  curUid = uid;
  ensureApiFallback();
  watch("notifications", "mine", [["user_uid", "==", uid]]);
  if (role === "victim") watch("emergencies", "mine", [["reporter_uid", "==", uid]]);
  if (role === "volunteer") watch("emergencies", "notified", [["notified_uids", "array-contains", uid]]);
  if (role === "fleet") {
    watch("emergencies", "open", [["status", "==", "reported"]]);
    watch("emergencies", "notified", [["notified_fleet_uids", "array-contains", uid]]);
    watch("emergencies", "mine", [["fleet_uid", "==", uid]]);
    watch("hospital_handovers", "mine", [["fleet_uid", "==", uid]]);
  }
  if (role === "hospital") {
    watch("emergencies", "open_hosp", [["status", "in", ["reported", "dispatched", "on_scene", "transporting"]]]);
    watch("emergencies", "notified", [["notified_hospital_uids", "array-contains", uid]]);
    watch("emergencies", "mine", [["hospital_uid", "==", uid]]);
    watch("hospital_handovers", "mine", [["hospital_uid", "==", uid]]);
  }
  if (role === "admin") {
    watch("emergencies", "all", []);
    watch("hospital_handovers", "all", []);
  }
  syncFromApi();
}
