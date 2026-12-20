import { api } from "../api.js";
import { locationPicker } from "../geo.js";
import { getCurrentPosition, gpsState, onGpsUpdate, syncRoleGps } from "../gps.js";
import { viewOnMapCard } from "../map.js";
import { app } from "../state.js";
import { data, refreshNow } from "../store.js";
import { act, ago, ASSIGN, compressImageFile, field, forget, h, keep, openDialog, run, runActionButton, switchControl } from "../ui.js";
import { board, handoverSummary, isOpen } from "./board.js";

export const fleetViews = [
  { key: "dispatch", title: "Dispatch", render: dispatch },
  { key: "vehicle", title: "Vehicle & Fleet", render: vehicle },
];

function dispatch() {
  const p = app.profile || {};
  const isBusy = Boolean(p.active_assignment);
  const dutyText = h("span", { class: "small muted" }, "");
  const offGps = onGpsUpdate((g) => {
    const cur = app.profile || {};
    if (cur.status === "OFFLINE") dutyText.textContent = "Off Duty — switch On Duty to stream GPS and receive SOS calls";
    else if (g.lat != null) dutyText.textContent = `Live GPS active (${g.lat.toFixed(4)}, ${g.lng.toFixed(4)})`;
    else if (cur.lat != null) dutyText.textContent = `On Duty — GPS active (${cur.lat.toFixed(4)}, ${cur.lng.toFixed(4)})`;
    else dutyText.textContent = "On Duty — acquiring live GPS";
  });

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
        if (on) {
          dutyText.textContent = "Locking vehicle GPS";
          try {
            const c = await getCurrentPosition();
            body.lat = c.latitude;
            body.lng = c.longitude;
          } catch (geoErr) {
            if (app.profile?.lat == null) throw geoErr;
          }
        }
        const r = await api("/fleets/me", { method: "PATCH", body });
        if (r?.profile) app.profile = r.profile;
        syncRoleGps();
      } catch (err) {
        sw.input.checked = !on;
        dutyText.textContent = err.message;
      }
    },
  });
  if (isBusy) sw.input.disabled = true;

  const ambTypeLabel = p.ambulance_type === "tie_up"
    ? `Tie-Up${p.partner_hospital_name ? " · " + p.partner_hospital_name : ""}`
    : (p.ambulance_type === "govt" ? "Govt 108/112" : "Private");
  const dutyBar = h("div", { class: "panel row", style: "justify-content:space-between;flex-wrap:wrap;gap:8px" },
    h("div", { class: "row", style: "flex-wrap:wrap;gap:6px" },
      h("label", { class: "toggle", for: "fleet-duty-toggle" }, sw.el, h("strong", {}, `${p.callsign || "Vehicle"} On Duty`)),
      h("span", { class: "tag" }, p.plate || ""),
      h("span", { class: "tag " + (p.ambulance_type === "tie_up" ? "good" : "") }, ambTypeLabel)),
    dutyText);

  const THREE_MIN_MS = 3 * 60 * 1000;
  const TWO_HR_MS = 2 * 60 * 60 * 1000;
  const b = board({
    pick: (es) => {
      const mine = es.filter((e) => e.fleet_uid === app.user.uid && isOpen(e)
        && !e.fleet_dropped
        && e.assignment_status !== "COMPLETED"
        && e.assignment_status !== "TIMED_OUT"
        && !(e.dispatched_ms && (Date.now() - e.dispatched_ms >= TWO_HR_MS)));
      if (mine.length) return mine;
      if (app.profile?.status === "OFFLINE") return [];
      return es.filter((e) => {
        if (e.status !== "reported" || e.fleet_uid || !isOpen(e)) return false;
        if ((e.declined_fleet_uids || []).includes(app.user.uid)) return false;
        if ((e.timed_out_fleet_uids || []).includes(app.user.uid)) return false;
        const anchor = e.reopened_ms || e.created_ms || 0;
        return Boolean(anchor && (Date.now() - anchor <= THREE_MIN_MS));
      });
    },
    empty: "No open calls. Switch On Duty above to receive nearby SOS alerts.",
    actions: (e) => {
      if (e.status === "reported") {
        return [h("section", { class: "sub" },
          h("p", {}, "Incoming SOS broadcast. First available ambulance to accept claims this dispatch."),
          h("div", { class: "row" },
            act("Accept Call", "primary", async () => {
              const r = await api(`/emergencies/${e.id}/fleet-respond`, { method: "POST", body: { action: "accept" } });
              if (r?.emergency && app.profile) {
                app.profile.status = "ASSIGNED";
                app.profile.active_assignment = r.emergency.assignment_id || "active";
              }
              return r;
            }, "Call assigned to you"),
            act("Reject", "", () => api(`/emergencies/${e.id}/fleet-respond`, { method: "POST", body: { action: "reject" } }), "Call rejected")))];
      }
      if (e.fleet_uid !== app.user.uid || !isOpen(e)) return [];
      const showAssessHandover = ["EN_ROUTE_TO_HOSPITAL", "COMPLETED"].includes(e.assignment_status)
        || e.handover_status === "sent"
        || e.handover_status === "accepted"
        || e.status === "handed_over";
      return [
        lifecycle(e),
        showAssessHandover ? keepPanel("assess:" + e.id, () => assessmentPanel(e)) : null,
        showAssessHandover ? handoverPanel(e) : null,
        destinationPanel(e),
      ];
    },
  });
  return { el: h("div", {}, dutyBar, b.el), update: b.update, destroy: offGps };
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
  const timeoutMs = 2 * 60 * 60 * 1000;
  const leftMs = e.dispatched_ms ? Math.max(0, timeoutMs - (Date.now() - e.dispatched_ms)) : null;
  const leftMin = leftMs !== null ? Math.ceil(leftMs / 60000) : null;
  const timeoutText = leftMin === null ? "" : (leftMin <= 0
    ? "Order timed out (2h) — refreshing"
    : `Auto-timeout in ${Math.floor(leftMin / 60)}h ${leftMin % 60}m`);
  const sec = h("section", { class: "sub" },
    h("div", { class: "row", style: "justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px" },
      h("h3", { style: "margin:0" }, "Ambulance status"),
      timeoutText ? h("span", { class: "tag " + (leftMin <= 15 ? "warn" : "") }, timeoutText) : null),
    h("div", { class: "row", style: "flex-wrap:wrap;gap:6px" }, Object.entries(ASSIGN).map(([k, l]) => h("span", { class: "tag " + (k === cur ? "good" : "") }, l))));
  const btns = [];
  if (e.handover_status === "accepted" && !e.fleet_dropped) {
    sec.append(
      h("p", { class: "small", style: "margin:10px 0 8px" }, h("span", { class: "tag good" }, "Heading to Hospital"), ` ${e.hospital_name || "Hospital"} accepted handover. Follow the route above and tap below when you drop the patient.`),
      h("button", {
        type: "button",
        class: "btn primary",
        onclick: () => {
          const defPayer = app.profile?.ambulance_type === "tie_up"
            ? "Hospital (On Bill)"
            : (app.profile?.ambulance_type === "govt" ? "Free / Govt Scheme" : "Patient (Direct)");
          const fare = h("input", {
            type: "number",
            min: 0,
            max: 10000000,
            step: "0.01",
            value: app.profile?.ambulance_type === "govt" ? "0" : "",
            placeholder: "e.g. 1200 (0 if free)",
          });
          const payer = h("select", { value: defPayer },
            ["Patient (Direct)", "Hospital (On Bill)", "Free / Govt Scheme"].map((v) => h("option", { value: v }, v)));
          const note = h("input", { type: "text", maxlength: 200, placeholder: "Optional note (e.g. UPI paid / toll included)" });
          const err = h("p", { class: "error", role: "alert" });
          let closeDlg = () => {};
          const submitBtn = runActionButton({
            label: "Confirm Drop & Complete Trip",
            type: "submit",
            cls: "primary",
            errEl: err,
            okMsg: "Drop completed! You are now free and trip moved to History.",
            fn: async () => {
              const r = await api(`/emergencies/${e.id}/drop-patient`, {
                method: "POST",
                body: {
                  ambulance_charge: Math.max(0, Number(fare.value) || 0),
                  ambulance_payer: payer.value,
                  ambulance_payment_note: note.value.trim(),
                },
              });
              if (app.profile) {
                app.profile.status = "AVAILABLE";
                app.profile.active_assignment = null;
              }
              await refreshNow();
              closeDlg();
              return r;
            },
          });
          const dlg = openDialog({
            title: "Drop Patient & Submit Ambulance Fare",
            description: `Confirm arrival at ${e.hospital_name || "hospital"}. Your fare is sent privately to the hospital for billing.`,
            content: (close) => {
              closeDlg = close;
              return h("form", { onsubmit: submitBtn.execute },
                field("Ambulance Charge (₹)", fare),
                field("Paid By / Settlement", payer),
                field("Payment Note (optional)", note),
                err,
                h("div", { class: "jr-dialog-actions" },
                  h("button", { type: "button", class: "btn", onclick: close }, "Cancel"),
                  submitBtn.el));
            },
          });
          closeDlg = dlg.close;
        },
      }, "Complete Patient Drop-Off"));
    return sec;
  }
  if (cur === "EN_ROUTE_TO_HOSPITAL" && e.handover_status !== "accepted") {
    const nextHint = !e.last_assessment_id
      ? "Next: Save Quick Assessment below, then send handover to the hospital."
      : (!e.handover_id ? `Next: Send Handover to ${e.hospital_name || "hospital"} below.` : `Waiting for ${e.hospital_name || "hospital"} to accept handover.`);
    sec.append(h("p", { class: "small muted", style: "margin:10px 0 0" }, nextHint));
  } else if (NEXT_LABEL[cur]) {
    btns.push(act(NEXT_LABEL[cur], "primary", () => api(url, { method: "POST", body: {} })));
  }
  if (["ASSIGNED", "EN_ROUTE", "ON_SCENE", "PATIENT_PICKED_UP", "EN_ROUTE_TO_HOSPITAL"].includes(cur)) {
    btns.push(h("button", {
      type: "button",
      class: "btn danger sm",
      onclick: () => {
        const reasonInput = h("input", {
          type: "text",
          maxlength: 300,
          required: true,
          placeholder: "Enter exact reason (required)...",
        });
        const err = h("p", { class: "error", role: "alert" });
        const presets = ["Vehicle breakdown", "Traffic / road blocked", "Medical equipment issue", "Too far / better unit needed"];
        let closeDlg = () => {};
        const confirmBtn = runActionButton({
          label: "Confirm Cancel Order",
          type: "submit",
          cls: "danger",
          errEl: err,
          okMsg: "Order cancelled and saved to history",
          fn: async () => {
            const val = reasonInput.value.trim();
            if (!val) throw new Error("Please give a cancellation reason.");
            const r = await api(`/emergencies/${e.id}/fleet-decline`, { method: "POST", body: { reason: val } });
            if (app.profile) {
              app.profile.status = "AVAILABLE";
              app.profile.active_assignment = null;
            }
            closeDlg();
            return r;
          },
        });
        const dlg = openDialog({
          title: "Cancel Assigned Order",
          description: "Explain why you must cancel this order. Your reason will be saved to incident history and the patient will be notified immediately.",
          content: (close) => {
            closeDlg = close;
            return h("form", { onsubmit: confirmBtn.execute },
              h("div", { class: "row mb-12" }, presets.map((p) => h("button", {
                type: "button",
                class: "btn ghost sm",
                onclick: () => { reasonInput.value = p; reasonInput.focus(); },
              }, p))),
              field("Cancellation reason (required)", reasonInput),
              err,
              h("div", { class: "jr-dialog-actions" },
                h("button", { type: "button", class: "btn", onclick: close }, "Keep Order"),
                confirmBtn.el));
          },
        });
        closeDlg = dlg.close;
      },
    }, "Cancel Order"));
  }
  if (btns.length) sec.append(h("div", { class: "row", style: "margin-top:.75rem;flex-wrap:wrap" }, ...btns));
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
  const vitalInput = (k, label, max, step = 1) => { vit[k] = h("input", { type: "number", min: 0, max, step, placeholder: "Optional" }); return h("label", { class: "small" }, label, vit[k]); };
  const sel = (opts, def = "") => h("select", { value: def }, opts.map(([v, l]) => h("option", { value: v }, l)));
  const avpu = sel([["", "Not recorded"], ["A", "Alert"], ["V", "Responds to voice"], ["P", "Responds to pain"], ["U", "Unresponsive"]]);
  const cond = sel([["stable", "Stable"], ["serious", "Serious"], ["critical", "Critical"]], e.last_assessment_condition || "serious");
  const sex = sel([["unknown", "Unknown"], ["female", "Female"], ["male", "Male"], ["other", "Other"]], "unknown");
  const txt = (max, ph = "", val = "") => h("input", { type: "text", maxlength: max, placeholder: ph, value: val });
  const f = {
    name: txt(80), age: h("input", { type: "number", min: 0, max: 120 }),
    complaint: txt(300, "e.g. Chest pain, road accident injury", e.last_assessment_complaint || e.description || ""),
    breathing_status: txt(120, "e.g. Normal, Labored"),
    visible_injuries: txt(300, "Optional"),
    reported_symptoms: txt(300, "Optional"),
    basic_observations: txt(300, "Optional"),
    interventions: txt(500, "Optional"), allergies: txt(200, "Optional"), medications: txt(300, "Optional"), notes: txt(500, "Optional"),
  };
  const err = h("p", { class: "error", role: "alert" });
  const send = h("button", { type: "submit", class: "btn primary", style: "width:100%;margin-top:8px" }, e.last_assessment_id ? "Update Assessment" : "Save Quick Assessment");
  const hasSaved = Boolean(e.last_assessment_id);
  const form = h("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      if (!f.complaint.value.trim()) { err.textContent = "Enter a short main complaint."; f.complaint.focus(); return; }
      const vitals = {};
      for (const [k, i] of Object.entries(vit)) if (i.value !== "") vitals[k] = i.value;
      const body = {
        checklist: Object.fromEntries(checks.map((c) => [c.key, c.box.checked])),
        vitals,
        avpu: avpu.value || null,
        condition: cond.value,
        complaint: f.complaint.value.trim(),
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
      const r = await run(send, () => api(`/emergencies/${e.id}/assessment`, { method: "POST", body }), "Assessment saved! Now tap Send handover.", err);
      if (r) forget("assess:" + e.id);
    },
  },
  h("div", { class: "grid2" }, field("Condition", cond), field("Main complaint *", f.complaint)),
  h("div", { class: "vitals", style: "margin-bottom:8px" }, vitalInput("spo2", "SpO2 %", 100), vitalInput("hr", "Heart rate", 300), vitalInput("bp_sys", "BP systolic", 320)),
  h("details", { class: "small", style: "margin-bottom:8px" },
    h("summary", {}, "More clinical details (optional)"),
    h("div", { style: "margin-top:8px" },
      h("fieldset", { class: "checks" }, h("legend", { class: "legend" }, "Paramedic checklist"), checks.map((c) => h("label", {}, c.box, c.label))),
      h("div", { class: "vitals" }, vitalInput("bp_dia", "BP diastolic", 220), vitalInput("rr", "Resp. rate", 80), vitalInput("temp_c", "Temp °C", 45, 0.1), vitalInput("gcs", "GCS (3 to 15)", 15)),
      h("div", { class: "grid2", style: "margin-top:8px" }, field("Consciousness (AVPU)", avpu), field("Patient name", f.name), field("Age", f.age), field("Sex", sex), field("Breathing status", f.breathing_status)),
      h("div", { class: "grid2" }, field("Visible injuries", f.visible_injuries), field("Reported symptoms", f.reported_symptoms)),
      field("Basic observations", f.basic_observations),
      field("Interventions given", f.interventions),
      h("div", { class: "grid2" }, field("Allergies", f.allergies), field("Current medications", f.medications)),
      field("Notes", f.notes))),
  err, send);
  return h("section", { class: "sub" },
    h("div", { class: "row", style: "justify-content:space-between;margin-bottom:8px" },
      h("h3", {}, "Quick patient assessment"),
      hasSaved ? h("span", { class: "tag good" }, "Saved") : h("span", { class: "tag warn" }, "Required for handover")),
    form);
}

export function handoverPanel(e) {
  const ho = e.handover_id ? (data.hospital_handovers[e.handover_id] || {
    id: e.handover_id,
    status: e.handover_status || "sent",
    summary: e.handover_summary || null,
  }) : null;
  const sec = h("section", { class: "sub" }, h("h3", {}, "Hospital handover"));
  if (e.handover_status === "declined") sec.append(h("p", { class: "error" }, `Declined: ${e.handover_note || "no reason given"}. Choose another hospital.`));
  if (!e.hospital_uid) { sec.append(h("p", { class: "muted" }, "Choose a destination hospital first.")); return sec; }
  if (!ho) {
    if (!e.last_assessment_id) {
      sec.append(h("p", { class: "small muted" }, "Save the quick patient assessment above first to enable handover."),
        h("button", { type: "button", class: "btn", disabled: true, style: "width:100%" }, "Save assessment first"));
      return sec;
    }
    sec.append(h("p", {}, `Ready to send to ${e.hospital_name}. Quick assessment attached.`),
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
    ho.summary ? h("details", {}, h("summary", {}, "What the hospital sees"), handoverSummary(ho)) : null);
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
  let driverPhoto = p.driver_photo || app.user?.photo_url || "";
  const photoPreview = h("div", { class: "driver-avatar" },
    driverPhoto ? h("img", { src: driverPhoto, alt: p.driver_name || "Driver" }) : (p.driver_name || p.callsign || "D").slice(0, 2).toUpperCase());
  const photoInput = h("input", {
    type: "file",
    accept: "image/*",
    style: "display:none",
    onchange: async () => {
      const f = photoInput.files?.[0];
      if (!f) return;
      try {
        driverPhoto = await compressImageFile(f, 200);
        photoPreview.replaceChildren(h("img", { src: driverPhoto, alt: driver.value || "Driver" }));
      } catch (ex) { err.textContent = ex.message; }
    },
  });
  const type = h("select", { value: p.vehicle_type }, Object.entries(app.meta.vehicleTypes).map(([k, v]) => h("option", { value: k }, v)));
  const ambType = h("select", { value: p.ambulance_type || "private" }, [
    ["private", "Private / Independent"],
    ["tie_up", "Hospital Tie-Up"],
    ["govt", "Govt 108 / 112 (Free)"],
  ].map(([k, v]) => h("option", { value: k }, v)));
  const partnerHosp = h("select", { value: p.partner_hospital_uid || "" },
    h("option", { value: "" }, "Select partner hospital..."));
  const partnerWrap = h("div", { style: (p.ambulance_type === "tie_up" ? "" : "display:none") },
    field("Partner Hospital (Tie-Up)", partnerHosp));
  ambType.addEventListener("change", () => {
    partnerWrap.style.display = ambType.value === "tie_up" ? "" : "none";
  });
  api("/hospitals").then((res) => {
    const hs = (res?.hospitals || []).filter((x) => x.uid && x.name);
    partnerHosp.replaceChildren(
      h("option", { value: "" }, "Select partner hospital..."),
      ...hs.map((x) => h("option", { value: x.uid, selected: x.uid === (p.partner_hospital_uid || "") }, x.name)),
    );
  }).catch(() => {});
  const isBusy = Boolean(p.active_assignment);
  const avail = h("input", { type: "checkbox", checked: p.status === "AVAILABLE", disabled: isBusy });
  const gpsStatus = h("p", { class: "hint" }, gpsState.active
    ? "Live GPS streaming is active across all views while On Duty"
    : "Switch On Duty under Dispatch to stream live device GPS continuously");
  const err = h("p", { class: "error", role: "alert" });
  const save = h("button", { type: "submit", class: "btn primary" }, "Save");
  return {
    el: h("form", {
      class: "panel",
      onsubmit: async (ev) => {
        ev.preventDefault();
        const body = {
          callsign: callsign.value,
          plate: plate.value,
          driver_name: driver.value,
          driver_photo: driverPhoto,
          vehicle_type: type.value,
          ambulance_type: ambType.value,
          partner_hospital_uid: ambType.value === "tie_up" ? partnerHosp.value : "",
        };
        if (!avail.disabled) body.status = avail.checked ? "AVAILABLE" : "OFFLINE";
        const pos = loc.get();
        if (pos) Object.assign(body, pos);
        const r = await run(save, () => api("/fleets/me", { method: "PATCH", body }), "Saved", err);
        if (r && r.profile) {
          app.profile = r.profile;
          if (app.user) app.user.photo_url = driverPhoto;
          syncRoleGps();
        }
      },
    },
    h("h2", {}, "Vehicle & Fleet Management"),
    isBusy ? h("p", {}, h("span", { class: "tag warn" }, "On a call (" + p.status + ")"), " Finish the assignment to change availability.") : null,
    h("label", { class: "toggle field" }, avail, h("span", {}, "Available for dispatch")),
    h("div", { class: "field" },
      h("label", {}, "Driver profile photo (visible to patient & hospital)"),
      h("div", { class: "row" },
        photoPreview,
        photoInput,
        h("button", { type: "button", class: "btn sm", onclick: () => photoInput.click() }, "Upload Driver Photo"),
        h("button", {
          type: "button",
          class: "btn ghost sm",
          onclick: () => {
            driverPhoto = "";
            photoPreview.replaceChildren((driver.value || p.callsign || "D").slice(0, 2).toUpperCase());
          },
        }, "Remove"))),
    h("div", { class: "grid2" }, field("Callsign", callsign), field("Number plate", plate), field("Driver name", driver), field("Vehicle type", type), field("Ambulance model", ambType)),
    partnerWrap,
    loc.el,
    gpsStatus,
    h("p", { class: "hint" }, p.location_ms ? `Location last saved ${ago(p.location_ms)}. Update it so dispatchers see a correct estimate.` : "No location saved yet."),
    err, save),
  };
}
