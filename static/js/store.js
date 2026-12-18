// Live data from Firestore listeners (read-only) with automatic API sync fallback.
import { api } from "./api.js";
import { listen } from "./firebase.js";

export const data = { emergencies: {}, hospital_handovers: {}, notifications: {} };
const sources = {};
const subs = new Set();
let stops = [];
let pollTimer = null;

export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };

function applySource(col, name, docs) {
  (sources[col] ||= {})[name] = docs;
  if (name !== "api" && !pollTimer) delete sources[col].api;
  const merged = {};
  Object.values(sources[col]).forEach((list) => list.forEach((d) => (merged[d.id] = d)));
  data[col] = merged;
  subs.forEach((fn) => fn());
}

async function syncFromApi() {
  try {
    const [er, nr] = await Promise.all([
      api("/emergencies").catch(() => null),
      api("/notifications").catch(() => null),
    ]);
    if (er?.emergencies) applySource("emergencies", "api", er.emergencies);
    if (nr?.notifications) applySource("notifications", "api", nr.notifications);
  } catch { /* ignore transient offline errors */ }
}

export async function refreshNow() {
  await syncFromApi();
}

function ensureApiFallback() {
  if (pollTimer) return;
  syncFromApi();
  pollTimer = setInterval(syncFromApi, 3000);
}

function watch(col, name, filters) {
  stops.push(listen(col, filters, (docs) => applySource(col, name, docs), (err) => {
    console.error("Listener failed:", col, name, err.message);
    ensureApiFallback();
  }));
}

export function stopWatching() {
  stops.forEach((s) => s());
  stops = [];
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  for (const k of Object.keys(sources)) delete sources[k];
  data.emergencies = {};
  data.hospital_handovers = {};
  data.notifications = {};
}

// Which documents each role may listen to (must match firestore.rules).
export function startWatching(role, uid) {
  stopWatching();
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
