import { api } from "../api.js";
import { locationPicker } from "../geo.js";
import { app } from "../state.js";
import { act, ago, chips, field, forget, h, keep, run, switchControl } from "../ui.js";
import { board, isOpen } from "./board.js";

export const volunteerViews = [
  { key: "requests", title: "Requests", render: requests },
  { key: "status", title: "My status", render: status },
];

const VOL_STATUS_LABELS = {
  ACCEPTED: "Accepted",
  EN_ROUTE: "En Route",
  ON_SCENE: "On Scene",
  ASSISTING: "Assisting",
  COMPLETED: "Handed Over",
};

let volWatchId = null;

function startVolunteerGps(statusEl) {
  if (!navigator.geolocation || volWatchId != null) return;
  let lastSent = 0;
  volWatchId = navigator.geolocation.watchPosition((pos) => {
    const now = Date.now();
    if (now - lastSent < 10000) return;
    lastSent = now;
    api("/volunteers/me", { method: "PATCH", body: { lat: pos.coords.latitude, lng: pos.coords.longitude } })
      .then((r) => {
        if (r?.profile) app.profile = r.profile;
        if (statusEl) statusEl.textContent = `Live GPS synced (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
      })
      .catch(() => {});
  }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}

function stopVolunteerGps() {
  if (volWatchId != null) {
    navigator.geolocation.clearWatch(volWatchId);
    volWatchId = null;
  }
}

function getCurrentPos() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS not supported on this device"));
    navigator.geolocation.getCurrentPosition((p) => resolve(p.coords),
      () => reject(new Error("Allow GPS permission or save coordinates under My status")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  });
}

function requests() {
  const p = app.profile || {};
  const gpsInfo = h("span", { class: "small muted" }, p.available
    ? (p.lat != null ? `Live location active (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})` : "Acquiring GPS")
    : "Turn On Duty to receive nearby SOS alerts and sync live GPS");

  if (p.available) startVolunteerGps(gpsInfo);

  const sw = switchControl({
    id: "vol-live-duty",
    checked: Boolean(p.available),
    onChange: async (on) => {
      try {
        const body = { available: on };
        if (on) {
          if (app.profile?.lat == null) {
            gpsInfo.textContent = "Fetching GPS location";
            const coords = await getCurrentPos();
            body.lat = coords.latitude;
            body.lng = coords.longitude;
          }
        }
        const r = await api("/volunteers/me", { method: "PATCH", body });
        if (r?.profile) app.profile = r.profile;
        if (on) {
          startVolunteerGps(gpsInfo);
          gpsInfo.textContent = `On Duty — live GPS active (${app.profile.lat.toFixed(4)}, ${app.profile.lng.toFixed(4)})`;
        } else {
          stopVolunteerGps();
          gpsInfo.textContent = "Offline — alerts paused";
        }
      } catch (err) {
        sw.input.checked = !on;
        gpsInfo.textContent = err.message;
      }
    },
  });

  const dutyBar = h("div", { class: "panel row", style: "justify-content:space-between" },
    h("div", { class: "row" },
      h("label", { class: "toggle", for: "vol-live-duty" }, sw.el, h("strong", {}, "On Duty (Available)")),
      p.verified ? h("span", { class: "tag good" }, "Verified") : h("span", { class: "tag warn" }, "Unverified")),
    gpsInfo);

  const b = board({
    pick: (es) => es.filter((e) => e.notified_uids?.includes(app.user.uid) && isOpen(e)),
    empty: "No active requests. Turn On Duty above to sync your live location and receive nearby SOS alerts.",
    actions: (e) => {
      if (!isOpen(e)) return [];
      const uid = app.user.uid;
      if (e.declined_uids?.includes(uid)) return [h("p", { class: "muted" }, "You declined this request.")];
      if (!e.volunteer_uids?.includes(uid)) {
        if ((e.volunteer_uids || []).length >= 1) return [h("p", { class: "muted" }, "Another volunteer already accepted this request.")];
        return [h("section", { class: "sub" }, h("div", { class: "row" },
          act("Accept and respond", "primary", () => api(`/emergencies/${e.id}/respond`, { method: "POST", body: { action: "accept" } }), "Accepted. Head to the location."),
          act("Decline", "", () => api(`/emergencies/${e.id}/respond`, { method: "POST", body: { action: "reject" } }), "Declined")))];
      }
      const mine = (e.volunteers || []).find((v) => v.uid === uid) || {};
      return [
        keep("vprog:" + e.id, () => progressForm(e, mine)),
        h("section", { class: "sub" }, h("h3", {}, "Scene assessment"), keep("scene:" + e.id, () => sceneForm(e))),
      ];
    },
  });
  return { el: h("div", {}, dutyBar, b.el), update: b.update };
}

function progressForm(e, mine) {
  const cur = mine.status || "ACCEPTED";
  const note = h("input", { type: "text", maxlength: 250, value: mine.rescue_progress || "", placeholder: "e.g. First aid started, bleeding controlled, waiting for ambulance" });
  const err = h("p", { class: "error", role: "alert" });
  const saveNote = h("button", { type: "submit", class: "btn sm" }, "Save progress");
  return h("section", { class: "sub" },
    h("h3", {}, "Arrival & rescue progress"),
    h("div", { class: "row", style: "margin-bottom:8px" },
      Object.entries(VOL_STATUS_LABELS).map(([k, l]) => h("span", { class: "tag " + (k === cur ? "good" : "") }, l))),
    h("div", { class: "row", style: "margin-bottom:10px" },
      cur === "ACCEPTED" ? act("Start En Route", "primary sm", () => api(`/emergencies/${e.id}/volunteer-progress`, { method: "POST", body: { status: "EN_ROUTE" } }), "Marked En Route") : null,
      ["ACCEPTED", "EN_ROUTE"].includes(cur) ? act("Arrived On Scene", "primary sm", () => api(`/emergencies/${e.id}/volunteer-progress`, { method: "POST", body: { status: "ON_SCENE" } }), "Marked On Scene") : null,
      cur === "ON_SCENE" ? act("Assisting Patient", "sm", () => api(`/emergencies/${e.id}/volunteer-progress`, { method: "POST", body: { status: "ASSISTING" } }), "Updated") : null,
      ["ON_SCENE", "ASSISTING"].includes(cur) ? act("Handed to Crew", "sm", () => api(`/emergencies/${e.id}/volunteer-progress`, { method: "POST", body: { status: "COMPLETED" } }), "Marked Handed Over") : null),
    h("form", {
      class: "row",
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (!note.value.trim()) return;
        const r = await run(saveNote, () => api(`/emergencies/${e.id}/volunteer-progress`, { method: "POST", body: { rescue_progress: note.value.trim() } }), "Rescue progress saved", err);
        if (r) forget("vprog:" + e.id);
      },
    }, h("div", { style: "flex:1;min-width:200px" }, note), saveNote),
    err);
}

function sceneForm(e) {
  const ynu = () => h("select", {}, [["unknown", "Unknown"], ["yes", "Yes"], ["no", "No"]].map(([v, l]) => h("option", { value: v }, l)));
  const conscious = ynu(), breathing = ynu(), bleeding = ynu();
  const patients = h("input", { type: "number", min: 0, max: 100, value: e.people_affected || 1 });
  const sev = h("select", {}, [["", "Keep as reported"], ["low", "Low"], ["moderate", "Moderate"], ["high", "High"], ["critical", "Critical"]].map(([v, l]) => h("option", { value: v }, l)));
  const hazards = h("input", { type: "text", maxlength: 300, placeholder: "Traffic, fire, crowd, live wires" });
  const notes = h("textarea", { maxlength: 500 });
  const err = h("p", { class: "error", role: "alert" });
  const send = h("button", { type: "submit", class: "btn primary" }, "Send scene report");
  return h("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      const r = await run(send, () => api(`/emergencies/${e.id}/scene-assessment`, {
        method: "POST",
        body: {
          patients: patients.value, conscious: conscious.value, breathing: breathing.value,
          severe_bleeding: bleeding.value, severity: sev.value || undefined, hazards: hazards.value, notes: notes.value,
        },
      }), "Scene report sent", err);
      if (r) forget("scene:" + e.id);
    },
  },
  h("div", { class: "grid2" }, field("Patients", patients), field("Is the patient conscious?", conscious),
    field("Breathing normally?", breathing), field("Severe bleeding?", bleeding), field("Update severity", sev)),
  field("Hazards", hazards), field("Notes", notes), err, send);
}

function status() {
  const p = app.profile;
  const root = h("div", {});
  const loc = locationPicker(p, {});
  const avail = h("input", { type: "checkbox", checked: p.available, id: "avail" });
  const qual = h("input", { type: "text", value: p.qualifications || "", maxlength: 200, placeholder: "Certifications or medical credentials" });
  const skills = chips({ name: "vskills", multi: true, value: p.skills || [], options: Object.entries(app.meta.volunteerSkills) });
  const err = h("p", { class: "error", role: "alert" });
  const save = h("button", { type: "submit", class: "btn primary" }, "Save");
  root.append(h("form", {
    class: "panel",
    onsubmit: async (ev) => {
      ev.preventDefault();
      const pos = loc.get();
      const body = { available: avail.checked, qualifications: qual.value, skills: skills.get() };
      if (pos) Object.assign(body, pos);
      const r = await run(save, () => api("/volunteers/me", { method: "PATCH", body }), "Saved", err);
      if (r && r.profile) app.profile = r.profile;
    },
  },
  h("h2", {}, "Availability & Qualifications"),
  h("p", {}, p.verified ? h("span", { class: "tag good" }, "Verified Responder") : h("span", { class: "tag warn" }, "Unverified — pending admin verification")),
  h("p", { class: "muted" }, `You are alerted about emergencies within ${app.cfg.volunteerRadiusKm} km of your last shared location. Positions older than an hour are ignored, so update it when you move.`),
  h("label", { class: "toggle field" }, avail, h("span", {}, "I am available to respond")),
  field("Qualifications / Certifications", qual),
  h("fieldset", {}, h("legend", { class: "legend" }, "Skills"), skills.el),
  loc.el,
  h("p", { class: "hint" }, p.location_ms ? `Location last saved ${ago(p.location_ms)}.` : "No location saved yet."),
  err,
  save));
  return { el: root };
}
