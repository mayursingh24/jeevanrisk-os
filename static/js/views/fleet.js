import { api } from "../api.js";
import { locationPicker } from "../geo.js";
import { viewOnMapCard } from "../map.js";
import { app } from "../state.js";
import { data } from "../store.js";
import { act, ago, ASSIGN, field, forget, h, keep, run, runActionButton, switchControl } from "../ui.js";
import { board, handoverSummary, isOpen } from "./board.js";

export const fleetViews = [
  { key: "dispatch", title: "Dispatch", render: dispatch },
  { key: "vehicle", title: "Vehicle & Fleet", render: vehicle },
];

let gpsWatchId = null;

function startFleetGps(statusEl) {
  if (!navigator.geolocation || gpsWatchId != null) return;
  let lastSent = 0;
  gpsWatchId = navigator.geolocation.watchPosition((pos) => {
    const now = Date.now();
    if (now - lastSent < 5000) return;
    lastSent = now;
    api("/fleets/me/location", { method: "POST", body: { lat: pos.coords.latitude, lng: pos.coords.longitude } })
      .then((r) => {
        if (app.profile) {
          app.profile.lat = r.lat;
          app.profile.lng = r.lng;
          app.profile.location_ms = r.location_ms;
        }
        if (statusEl) statusEl.textContent = `Live GPS active (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
      })
      .catch(() => {});
  }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
}

function stopFleetGps() {
  if (gpsWatchId != null) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }
}

function getCurrentPos() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS not supported on this device"));
    navigator.geolocation.getCurrentPosition((p) => resolve(p.coords),
      () => reject(new Error("Allow GPS permission or save vehicle location under Vehicle & Fleet")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  });
}

function dispatch() {
  const p = app.profile || {};
  const isBusy = Boolean(p.active_assignment);
  const dutyText = h("span", { class: "small muted" }, isBusy
    ? `Active call (${p.status})`
    : (p.status === "AVAILABLE" ? "On Duty — receiving SOS calls" : "Off Duty — switch On Duty to receive SOS calls"));

  if (p.status === "AVAILABLE" || isBusy) startFleetGps(dutyText);

  const sw = switchControl({
    id: "fleet-duty-toggle",
    checked: p.status !== "OFFLINE",
    onChange: async (on) => {
      if (app.profile?.active_assignment) {
        sw.input.checked = true;
        dutyText.textContent = "Complete your active trip before going Off Duty";
        return;
      }
      try {
        const body = { status: on ? "AVAILABLE" : "OFFLINE" };
        if (on && app.profile?.lat == null) {
          dutyText.textContent = "Fetching vehicle GPS";
          const c = await getCurrentPos();
          body.lat = c.latitude;
          body.lng = c.longitude;
        }
        const r = await api("/fleets/me", { method: "PATCH", body });
        if (r?.profile) app.profile = r.profile;
        if (on) {
          startFleetGps(dutyText);
          dutyText.textContent = "On Duty — ready for SOS calls";
        } else {
          stopFleetGps();
          dutyText.textContent = "Off Duty — no new SOS calls";
        }
      } catch (err) {
        sw.input.checked = !on;
        dutyText.textContent = err.message;
      }
    },
  });
  if (isBusy) sw.input.disabled = true;

  const dutyBar = h("div", { class: "panel row", style: "justify-content:space-between" },
    h("div", { class: "row" },
      h("label", { class: "toggle", for: "fleet-duty-toggle" }, sw.el, h("strong", {}, `${p.callsign || "Vehicle"} On Duty`)),
      h("span", { class: "tag" }, p.plate || "")),
    dutyText);

  const b = board({
    pick: (es) => es.filter((e) => ((e.status === "reported" && !(e.declined_fleet_uids || []).includes(app.user.uid)) || e.fleet_uid === app.user.uid) && isOpen(e)),
    empty: "No open calls. Switch On Duty above to receive nearby SOS alerts.",
    actions: (e) => {
      if (e.status === "reported") {
        return [h("section", { class: "sub" },
          h("p", {}, "Incoming SOS broadcast. First available ambulance to accept claims this dispatch."),
          h("div", { class: "row" },
            act("Accept Call", "primary", () => api(`/emergencies/${e.id}/fleet-respond`, { method: "POST", body: { action: "accept" } }), "Call assigned to you"),
            act("Reject", "", () => api(`/emergencies/${e.id}/fleet-respond`, { method: "POST", body: { action: "reject" } }), "Call rejected")))];
      }
      if (e.fleet_uid !== app.user.uid || !isOpen(e)) return [];
      return [lifecycle(e), destinationPanel(e), keepPanel("assess:" + e.id, () => assessmentPanel(e)), handoverPanel(e)];
    },
  });
  return { el: h("div", {}, dutyBar, b.el), update: b.update };
}
const keepPanel = (key, build) => keep(key, build);

const NEXT_LABEL = {
  ASSIGNED: "Start En Route",
  EN_ROUTE: "Arrived On Scene",
  ON_SCENE: "Patient Picked Up",
  PATIENT_PICKED_UP: "En Route to Hospital",
  EN_ROUTE_TO_HOSPITAL: "Complete Trip",
};

export function lifecycle(e) {
  const cur = e.assignment_status;
  const url = `/emergencies/${e.id}/advance`;
  const sec = h("section", { class: "sub" }, h("h3", {}, "Ambulance status"),
    h("div", { class: "row" }, Object.entries(ASSIGN).map(([k, l]) => h("span", { class: "tag " + (k === cur ? "good" : "") }, l))));
  if (NEXT_LABEL[cur]) sec.append(h("div", { class: "row", style: "margin-top:.75rem" },
    act(NEXT_LABEL[cur], "primary", () => api(url, { method: "POST", body: {} }))));
  if (["ASSIGNED", "EN_ROUTE"].includes(cur)) {
    const declineReason = h("input", { type: "text", maxlength: 300, placeholder: "Reason (e.g. vehicle breakdown, road blocked)" });
    sec.append(h("details", { class: "sub" }, h("summary", {}, "Decline & auto-reroute to next ambulance"),
      field("Reason (required)", declineReason),
      act("Decline & Re-route", "", () => api(`/emergencies/${e.id}/fleet-decline`, { method: "POST", body: { reason: declineReason.value } }), "Call re-routed to next available ambulance")));
  }
  if (["ON_SCENE", "PATIENT_PICKED_UP"].includes(cur)) {
    const reason = h("input", { type: "text", maxlength: 300, placeholder: "For example: patient refused transport" });
    sec.append(h("details", { class: "sub" }, h("summary", {}, "No patient transported"), field("Reason", reason),
      act("Record and start return", "", () => api(url, { method: "POST", body: { no_transport: true, reason: reason.value } }))));
  }
  return sec;
}

export function destinationPanel(e) {
  if (["sent", "accepted"].includes(e.handover_status) || !e.fleet_uid) return null;
  const out = h("div", {});
  const aiOut = h("div", {});

  async function load() {
    const r = await api(`/emergencies/${e.id}/hospital-matches`);
    out.replaceChildren(
      ...(r.matches.length ? [
        app.cfg.aiEnabled ? h("div", { style: "margin:.5rem 0" },
          act("Explain recommendations with AI", "sm", async () => {
            const ex = await api(`/emergencies/${e.id}/ai-hospital-explain`, { method: "POST", body: {} });
            aiOut.replaceChildren(h("div", { class: "banner", style: "margin-top:.5rem" },
              h("strong", {}, "AI Hospital Assistant (for dispatcher review): "), h("span", {}, ex.explanation)));
          }), aiOut) : null,
        ...r.matches.map(matchRow),
      ] : [h("p", { class: "empty" }, "No hospital can take this patient right now.")]),
      r.excluded.length ? h("details", {}, h("summary", {}, `${r.excluded.length} hospital(s) not available`), r.excluded.map((x) => h("p", { class: "small" }, `${x.name}: ${x.reason}`))) : null);
  }

  function matchRow(m) {
    return h("div", { class: "match" },
      h("div", { class: "row" },
        h("strong", {}, m.name, m.verified ? h("span", { class: "tag good", style: "margin-left:.4rem" }, "Verified") : h("span", { class: "tag warn", style: "margin-left:.4rem" }, "Unverified")),
        act("Choose", "primary sm", () => api(`/emergencies/${e.id}/destination`, { method: "POST", body: { hospital_uid: m.uid } }), "Destination set to " + m.name)),
      h("p", { class: "small", style: "margin:.25rem 0" }, `${m.distance_km} km away, ~${m.eta_min} min (estimate). Score ${m.score}/100.`),
      h("div", { class: "row small" },
        h("span", { class: "tag" }, `${m.beds_available} beds free`),
        m.icu_total ? h("span", { class: "tag" }, `${m.icu_available} ICU free`) : null,
        h("span", { class: "tag" }, "ER " + m.er_status),
        h("span", { class: "tag " + (m.specialty_match ? "good" : "warn") }, (m.specialty_match ? "Has " : "No ") + m.needed_specialty),
        h("span", { class: "tag" }, "Level " + m.capability_level),
        m.data_fresh ? null : h("span", { class: "tag warn" }, "Capacity >1h old")),
      h("details", { class: "small" }, h("summary", {}, "How the score was built"),
        h("span", {}, Object.entries(m.breakdown).map(([k, v]) => `${k.replace("_", " ")}: ${v}`).join(", "))),
      m.lat != null && m.lng != null ? viewOnMapCard({
        locationName: m.name,
        address: m.address || `${m.distance_km} km away (~${m.eta_min} min)`,
        points: [{ lat: m.lat, lng: m.lng, label: m.name }],
        defaultOpen: false,
      }) : null);
  }

  return h("section", { class: "sub" }, h("h3", {}, "Destination hospital"),
    h("p", {}, e.hospital_name ? "Current choice: " + e.hospital_name : "Not chosen yet."),
    act("Find best hospitals", "", load), out);
}

function assessmentPanel(e) {
  const checks = app.meta.checklist.map((c) => ({ key: c.key, box: h("input", { type: "checkbox" }), label: c.label }));
  const vit = {};
  const vitalInput = (k, label, max, step = 1) => { vit[k] = h("input", { type: "number", min: 0, max, step }); return h("label", { class: "small" }, label, vit[k]); };
  const sel = (opts) => h("select", {}, opts.map(([v, l]) => h("option", { value: v }, l)));
  const avpu = sel([["", "Not recorded"], ["A", "Alert"], ["V", "Responds to voice"], ["P", "Responds to pain"], ["U", "Unresponsive"]]);
  const cond = sel([["", "Choose"], ["stable", "Stable"], ["serious", "Serious"], ["critical", "Critical"]]);
  const sex = sel([["unknown", "Unknown"], ["female", "Female"], ["male", "Male"], ["other", "Other"]]);
  const txt = (max, ph = "") => h("input", { type: "text", maxlength: max, placeholder: ph });
  const f = {
    name: txt(80), age: h("input", { type: "number", min: 0, max: 120 }), complaint: txt(300),
    breathing_status: txt(120, "e.g. Normal, Labored, Shallow"),
    visible_injuries: txt(300, "e.g. Laceration on left arm"),
    reported_symptoms: txt(300, "e.g. Chest tightness, dizziness"),
    basic_observations: txt(300, "e.g. Pale, diaphoretic"),
    interventions: txt(500), allergies: txt(200), medications: txt(300), notes: txt(500),
  };
  const err = h("p", { class: "error", role: "alert" });
  const send = h("button", { type: "submit", class: "btn primary" }, "Save assessment");
  const form = h("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      const vitals = {};
      for (const [k, i] of Object.entries(vit)) if (i.value !== "") vitals[k] = i.value;
      const body = {
        checklist: Object.fromEntries(checks.map((c) => [c.key, c.box.checked])),
        vitals,
        avpu: avpu.value || null,
        condition: cond.value,
        complaint: f.complaint.value,
        patient_name: f.name.value,
        age: f.age.value,
        sex: sex.value,
        breathing_status: f.breathing_status.value,
        visible_injuries: f.visible_injuries.value,
        reported_symptoms: f.reported_symptoms.value,
        basic_observations: f.basic_observations.value,
        interventions: f.interventions.value,
        allergies: f.allergies.value,
        medications: f.medications.value,
        notes: f.notes.value,
      };
      const r = await run(send, () => api(`/emergencies/${e.id}/assessment`, { method: "POST", body }), "Assessment saved. You can now send the handover.", err);
      if (r) forget("assess:" + e.id);
    },
  },
  h("fieldset", { class: "checks" }, h("legend", { class: "legend" }, "Paramedic checklist"), checks.map((c) => h("label", {}, c.box, c.label))),
  h("div", { class: "vitals" }, vitalInput("hr", "Heart rate", 300), vitalInput("bp_sys", "BP systolic", 320), vitalInput("bp_dia", "BP diastolic", 220),
    vitalInput("spo2", "SpO2 %", 100), vitalInput("rr", "Resp. rate", 80), vitalInput("temp_c", "Temp °C", 45, 0.1), vitalInput("gcs", "GCS (3 to 15)", 15)),
  h("div", { class: "grid2", style: "margin-top:1rem" }, field("Consciousness (AVPU)", avpu), field("Condition", cond), field("Patient name", f.name), field("Age", f.age), field("Sex", sex), field("Breathing status", f.breathing_status)),
  field("Main complaint", f.complaint),
  h("div", { class: "grid2" }, field("Visible injuries", f.visible_injuries), field("Reported symptoms", f.reported_symptoms)),
  field("Basic observations", f.basic_observations),
  field("Interventions given", f.interventions),
  h("div", { class: "grid2" }, field("Allergies", f.allergies), field("Current medications", f.medications)),
  field("Notes", f.notes), err, send);
  return h("details", { class: "sub" }, h("summary", {}, "Paramedic checklist and patient assessment"), form);
}

export function handoverPanel(e) {
  const ho = e.handover_id ? data.hospital_handovers[e.handover_id] : null;
  const sec = h("section", { class: "sub" }, h("h3", {}, "Hospital handover"));
  if (e.handover_status === "declined") sec.append(h("p", { class: "error" }, `Declined: ${e.handover_note || "no reason given"}. Choose another hospital.`));
  if (!e.hospital_uid) { sec.append(h("p", { class: "muted" }, "Choose a destination hospital first.")); return sec; }
  if (!ho) {
    sec.append(h("p", {}, `Ready to send to ${e.hospital_name}. The latest patient assessment is included.`),
      runActionButton({
        label: "Send handover",
        cls: "primary",
        okMsg: "Handover sent",
        steps: [
          { label: "Compiling Assessment" },
          { label: "Sending to Hospital" },
        ],
        fn: () => api(`/emergencies/${e.id}/handover`, { method: "POST", body: {} }),
      }).el);
    return sec;
  }
  sec.append(h("p", {}, h("span", { class: "tag " + (ho.status === "accepted" ? "good" : "warn") }, ho.status === "accepted" ? "Accepted by hospital" : "Waiting for hospital")),
    h("details", {}, h("summary", {}, "What the hospital sees"), handoverSummary(ho)));
  if (app.cfg.aiEnabled && ho.status === "sent") sec.append(keep("ai:" + ho.id, () => aiSection(ho)));
  return sec;
}

function aiSection(ho) {
  const box = h("div", { class: "sub" });
  const review = (body) => api(`/handovers/${ho.id}/ai-review`, { method: "POST", body });
  function draw(ai) {
    if (!ai) {
      box.replaceChildren(act("Draft summary with AI", "", async () => { draw((await api(`/handovers/${ho.id}/ai-draft`, { method: "POST", body: {} })).ai_summary); }),
        h("p", { class: "hint" }, "Optional. The hospital sees an AI draft only after you review and approve it. Patient name is never sent to the AI service."));
    } else if (ai.reviewed) {
      box.replaceChildren(h("p", {}, h("span", { class: "tag good" }, "AI draft approved"), " by " + ai.reviewed_by), h("p", { class: "small" }, ai.text));
    } else {
      const ta = h("textarea", { maxlength: 1500, value: ai.text });
      box.replaceChildren(h("p", { class: "hint" }, "AI-generated draft. Check every line against your assessment, edit it, then approve."), ta,
        h("div", { class: "row" }, act("Approve for hospital", "primary", async () => { await review({ approve: true, text: ta.value }); draw({ ...ai, text: ta.value, reviewed: true, reviewed_by: app.user.name }); }),
          act("Discard draft", "", async () => { await review({ approve: false }); draw(null); })));
    }
  }
  draw(ho.ai_summary?.reviewed ? ho.ai_summary : null);
  return box;
}

function vehicle() {
  const p = app.profile;
  const loc = locationPicker(p, {});
  const callsign = h("input", { type: "text", value: p.callsign, maxlength: 30 });
  const plate = h("input", { type: "text", value: p.plate, maxlength: 20 });
  const driver = h("input", { type: "text", value: p.driver_name || p.operator_name || "", maxlength: 80 });
  const type = h("select", { value: p.vehicle_type }, Object.entries(app.meta.vehicleTypes).map(([k, v]) => h("option", { value: k }, v)));
  const isBusy = Boolean(p.active_assignment);
  const avail = h("input", { type: "checkbox", checked: p.status === "AVAILABLE", disabled: isBusy });
  const gpsStatus = h("p", { class: "hint" }, gpsWatchId != null ? "Live device GPS broadcast is ON" : "Live device GPS broadcast is off");
  const gpsBtn = h("button", {
    type: "button",
    class: "btn sm",
    onclick: () => {
      if (gpsWatchId != null) {
        stopFleetGps();
        gpsBtn.textContent = "Start Live GPS Broadcast";
        gpsStatus.textContent = "Live device GPS broadcast stopped";
        return;
      }
      if (!navigator.geolocation) { gpsStatus.textContent = "Geolocation not supported on this device"; return; }
      startFleetGps(gpsStatus);
      gpsBtn.textContent = "Stop Live GPS Broadcast";
      gpsStatus.textContent = "Acquiring live GPS signal";
    },
  }, gpsWatchId != null ? "Stop Live GPS Broadcast" : "Start Live GPS Broadcast");

  const err = h("p", { class: "error", role: "alert" });
  const save = h("button", { type: "submit", class: "btn primary" }, "Save");
  return {
    el: h("form", {
      class: "panel",
      onsubmit: async (ev) => {
        ev.preventDefault();
        const body = { callsign: callsign.value, plate: plate.value, driver_name: driver.value, vehicle_type: type.value };
        if (!avail.disabled) body.status = avail.checked ? "AVAILABLE" : "OFFLINE";
        const pos = loc.get();
        if (pos) Object.assign(body, pos);
        const r = await run(save, () => api("/fleets/me", { method: "PATCH", body }), "Saved", err);
        if (r && r.profile) app.profile = r.profile;
      },
    },
    h("h2", {}, "Vehicle & Fleet Management"),
    isBusy ? h("p", {}, h("span", { class: "tag warn" }, "On a call (" + p.status + ")"), " Finish the assignment to change availability.") : null,
    h("label", { class: "toggle field" }, avail, h("span", {}, "Available for 112 auto-dispatch")),
    h("div", { class: "grid2" }, field("Callsign", callsign), field("Number plate", plate), field("Driver name", driver), field("Vehicle type", type)),
    loc.el,
    h("div", { class: "row", style: "margin-bottom:.5rem" }, gpsBtn),
    gpsStatus,
    h("p", { class: "hint" }, p.location_ms ? `Location last saved ${ago(p.location_ms)}. Update it so dispatchers see a correct estimate.` : "No location saved yet."),
    err, save),
  };
}
