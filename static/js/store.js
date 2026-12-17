// Live data from Firestore listeners (read-only). Views subscribe with onChange().
import { listen } from "./firebase.js";

export const data = { emergencies: {}, hospital_handovers: {}, notifications: {} };
const sources = {};
const subs = new Set();
let stops = [];

export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };

function watch(col, name, filters) {
  stops.push(listen(col, filters, (docs) => {
    (sources[col] ||= {})[name] = docs;
    const merged = {};
    Object.values(sources[col]).forEach((list) => list.forEach((d) => (merged[d.id] = d)));
    data[col] = merged;
    subs.forEach((fn) => fn());
  }, (err) => console.error("Listener failed:", col, name, err.message)));
}

export function stopWatching() {
  stops.forEach((s) => s());
  stops = [];
  for (const k of Object.keys(sources)) delete sources[k];
  data.emergencies = {};
  data.hospital_handovers = {};
  data.notifications = {};
}

// Which documents each role may listen to (must match firestore.rules).
export function startWatching(role, uid) {
  stopWatching();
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
    watch("emergencies", "notified", [["notified_hospital_uids", "array-contains", uid]]);
    watch("emergencies", "mine", [["hospital_uid", "==", uid]]);
    watch("hospital_handovers", "mine", [["hospital_uid", "==", uid]]);
  }
  if (role === "admin") {
    watch("emergencies", "all", []);
    watch("hospital_handovers", "all", []);
  }
}
