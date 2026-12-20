// Shared emergency list + detail panel, used by every role. Each role passes its own action buttons.
import { app } from "../state.js";
import { data } from "../store.js";
import { mapBlock } from "../map.js";
import { openReceiptDialog } from "../receipt.js";
import { h, STATUS, ASSIGN, sevBadge, tracker, ago, clock, telLink, activitiesCard } from "../ui.js";

export const isOpen = (e) => !["completed", "cancelled"].includes(e.status);
export const catLabel = (e) => app.meta.categories[e.category]?.label || e.category;

export function board({ pick, empty, actions }) {
  let selected = null, shown = {};
  const list = h("div", { class: "list" });
  const panel = h("div", { class: "detail panel" });
  const typing = () => panel.contains(document.activeElement) &&
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);

  function row(e) {
    return h("button", {
      type: "button",
      class: `item sev-${e.severity}${isOpen(e) ? "" : " closed"}`,
      "aria-pressed": String(e.id === selected),
      onclick: () => { selected = e.id; update(); },
    },
    h("span", { class: "t" }, h("span", {}, catLabel(e)), sevBadge(e.severity)),
    h("div", { class: "row small", style: "margin-top:.25rem" },
      h("span", { class: "tag" }, STATUS[e.status] || e.status),
      app.user?.role === "hospital" && e.hospital_uid === app.user.uid ? h("span", { class: "tag good" }, "Accepted") : null,
      app.user?.role === "fleet" && (e.fleet_dropped || e.assignment_status === "COMPLETED") && e.fleet_uid === app.user.uid ? h("span", { class: "tag good" }, "Completed") : null,
      app.user?.role === "fleet" && (e.fleet_cancellations || []).some((c) => c.uid === app.user.uid) && e.fleet_uid !== app.user.uid ? h("span", { class: "tag warn" }, "Cancelled by you") : null,
      h("span", { class: "muted" }, ago(e.created_ms))));
  }

  function isTransportingToHospital(e) {
    return (
      e.hospital_lat != null &&
      e.hospital_lng != null &&
      !e.fleet_dropped &&
      (["PATIENT_PICKED_UP", "EN_ROUTE_TO_HOSPITAL"].includes(e.assignment_status) || e.status === "transporting" || e.status === "handed_over")
    );
  }

  function buildPoints(e) {
    const toHospital = isTransportingToHospital(e);
    const points = [];
    if (!toHospital) {
      const pNote = e.patient_location_ms ? ` (GPS ${ago(e.patient_location_ms)})` : "";
      points.push({ role: "incident", lat: e.lat, lng: e.lng, label: `Patient / Incident ${e.id}${pNote}` });
    }
    if (e.fleet_lat != null && e.fleet_lng != null) {
      points.push({
        role: "ambulance",
        lat: e.fleet_lat,
        lng: e.fleet_lng,
        label: `Ambulance ${e.fleet_callsign || ""} (GPS ${ago(e.fleet_location_ms)})`,
      });
    }
    if (e.hospital_lat != null && e.hospital_lng != null) {
      const hideHospBeforePickup = app.user?.role === "fleet"
        && !["PATIENT_PICKED_UP", "EN_ROUTE_TO_HOSPITAL", "COMPLETED"].includes(e.assignment_status)
        && !["transporting", "handed_over", "completed"].includes(e.status);
      if (!hideHospBeforePickup) {
        points.push({
          role: "hospital",
          lat: e.hospital_lat,
          lng: e.hospital_lng,
          label: `Hospital: ${e.hospital_name || "Destination"}`,
        });
      }
    }
    return points;
  }

  function mapMeta(e) {
    const toHospital = isTransportingToHospital(e);
    const ambLive = e.fleet_lat != null;
    const patLive = Boolean(e.patient_location_ms);
    const live = Boolean(isOpen(e) && (ambLive || patLive || toHospital));
    if (toHospital) {
      return {
        locationName: `Route to ${e.hospital_name || "Destination Hospital"}`,
        address: e.hospital_address || `${e.hospital_lat.toFixed(5)}, ${e.hospital_lng.toFixed(5)}`,
        live,
        liveText: "LIVE · Heading to Hospital",
      };
    }
    const who = ambLive && patLive ? "LIVE · Both" : (ambLive ? "LIVE · Ambulance" : "LIVE · Patient");
    const eta = e.eta_min && ["ASSIGNED", "EN_ROUTE"].includes(e.assignment_status) ? `${who} · ${e.eta_min} min` : who;
    return {
      locationName: e.hospital_name
        ? `${catLabel(e)} to ${e.hospital_name}`
        : (e.fleet_lat != null ? `Incident and ${e.fleet_callsign || "Ambulance"}` : `${catLabel(e)} Location`),
      address: e.address || `${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}`,
      live,
      liveText: eta,
    };
  }

  function update() {
    const items = pick(Object.values(data.emergencies)).sort((a, b) => b.created_ms - a.created_ms);
    list.replaceChildren(...(items.length ? items.map(row) : [h("p", { class: "empty" }, empty)]));
    let cur = items.find((e) => e.id === selected);
    if (!cur && items.length) { cur = items[0]; selected = cur.id; list.replaceChildren(...items.map(row)); }
    if (!cur) { selected = null; shown = {}; panel.replaceChildren(h("p", { class: "empty" }, "Nothing selected.")); return; }
    if (shown.id === cur.id && shown.ms === cur.updated_ms) {
      if (cur.status === "reported" && shown.factsSlot) {
        shown.factsSlot.replaceWith(shown.factsSlot = facts(cur));
      }
      return;
    }
    if (typing()) return;

    const sameStructure = shown.id === cur.id &&
      shown.status === cur.status &&
      shown.assign === cur.assignment_status &&
      shown.fleet === cur.fleet_uid &&
      shown.hosp === cur.hospital_uid &&
      shown.handover === cur.handover_status &&
      shown.ho === cur.handover_id &&
      shown.assess === cur.last_assessment_id &&
      shown.pstat === cur.patient_status &&
      shown.receipt === cur.receipt?.issued_ms &&
      shown.dropped === Boolean(cur.fleet_dropped) &&
      shown.cancels === (cur.fleet_cancellations?.length || 0) &&
      shown.mapCard;

    if (sameStructure) {
      shown.ms = cur.updated_ms;
      shown.trackerSlot.replaceWith(shown.trackerSlot = tracker(cur));
      shown.factsSlot.replaceWith(shown.factsSlot = facts(cur));
      shown.mapCard._mapCtrl?.update(buildPoints(cur), mapMeta(cur));
      shown.timelineSlot.replaceWith(shown.timelineSlot = timelineSection(cur));
      return;
    }

    const mapCard = mapBlock(app.cfg, buildPoints(cur), mapMeta(cur));
    const trackerSlot = tracker(cur);
    const factsSlot = facts(cur);
    const timelineSlot = timelineSection(cur);
    shown = {
      id: cur.id,
      ms: cur.updated_ms,
      status: cur.status,
      assign: cur.assignment_status,
      fleet: cur.fleet_uid,
      hosp: cur.hospital_uid,
      handover: cur.handover_status,
      ho: cur.handover_id,
      assess: cur.last_assessment_id,
      pstat: cur.patient_status,
      receipt: cur.receipt?.issued_ms,
      dropped: Boolean(cur.fleet_dropped),
      cancels: cur.fleet_cancellations?.length || 0,
      mapCard,
      trackerSlot,
      factsSlot,
      timelineSlot,
    };
    panel.replaceChildren(detail(cur, actions(cur), { mapCard, trackerSlot, factsSlot, timelineSlot }));
  }
  return { el: h("div", { class: "board" }, list, panel), update };
}

function timelineSection(e) {
  return h("section", { class: "sub" },
    activitiesCard({
      headerIconPath: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 5v5l3 3",
      title: `${(e.timeline || []).length} Timeline Events`,
      subtitle: "Live incident activity log",
      fullWidth: true,
      activities: [...(e.timeline || [])].reverse().map((t) => ({
        iconPath: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3",
        title: t.text,
        desc: t.by ? `Recorded by ${t.by}` : "System event",
        time: clock(t.ms),
      })),
    }));
}

function receiptCard(e) {
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  // Privacy: Ambulance ONLY sees its own fare, never the hospital's full medical discharge bill
  if (app.user?.role === "fleet") {
    const ab = e.ambulance_billing;
    if (!ab) return null;
    return h("section", { class: "sub receipt-card" },
      h("div", { class: "receipt-head" },
        h("div", {},
          h("h3", { style: "margin:0" }, "Ambulance Trip Fare"),
          h("span", { class: "small muted num" }, `Ref: ${e.id} · ${clock(ab.submitted_ms)}`)),
        h("span", { class: "tag good" }, ab.payer || "Submitted")),
      h("div", { class: "receipt-summary" },
        h("div", { class: "receipt-row receipt-total", style: "border-top:0;padding-top:0;margin-top:0" },
          h("span", {}, "Your Ambulance Charge"),
          h("strong", { class: "num" }, money(ab.amount)))),
      ab.note ? h("p", { class: "small muted", style: "margin:8px 0 0" }, ab.note) : null);
  }
  const r = e.receipt;
  if (!r) return null;
  return h("section", { class: "sub receipt-card" },
    h("div", { class: "receipt-head" },
      h("div", {},
        h("h3", { style: "margin:0" }, "Discharge Receipt"),
        h("span", { class: "small muted num" }, `${r.receipt_no} · ${clock(r.issued_ms)}`)),
      h("div", { class: "row" },
        h("span", { class: "tag " + (r.payment_status === "Paid" || r.payment_status === "Waived" ? "good" : "warn") }, r.payment_status || "Paid"),
        app.user?.role === "hospital" && e.hospital_uid === app.user.uid && e.handover_id
          ? h("button", {
            type: "button",
            class: "btn sm no-print",
            onclick: () => openReceiptDialog({ id: e.handover_id }, e, { completeDischarge: false }),
          }, "Edit Receipt") : null,
        h("button", { type: "button", class: "btn sm no-print", onclick: () => window.print() }, "Print / PDF"))),
    h("p", { class: "small muted", style: "margin:6px 0 10px" },
      [r.hospital_name || e.hospital_name, r.patient_name ? `Patient: ${r.patient_name}` : null, `Ref: ${e.id}`].filter(Boolean).join(" · ")),
    h("div", { class: "receipt-summary" },
      ...(r.items || []).map((it) => h("div", { class: "receipt-row" }, h("span", {}, it.label), h("span", { class: "num" }, money(it.amount)))),
      h("div", { class: "receipt-row receipt-sub" }, h("span", {}, "Subtotal"), h("strong", { class: "num" }, money(r.subtotal))),
      r.discount > 0 ? h("div", { class: "receipt-row" }, h("span", {}, "Discount"), h("span", { class: "num" }, "−" + money(r.discount))) : null,
      r.subsidy > 0 ? h("div", { class: "receipt-row" }, h("span", {}, `Subsidy${r.subsidy_scheme ? ` (${r.subsidy_scheme})` : ""}`), h("span", { class: "num" }, "−" + money(r.subsidy))) : null,
      h("div", { class: "receipt-row receipt-total" }, h("span", {}, "Net Payable"), h("strong", { class: "num" }, money(r.net_payable)))),
    h("p", { class: "small muted", style: "margin:8px 0 0" },
      `Payment method: ${r.payment_method || "UPI"}` + (r.notes ? ` · ${r.notes}` : "")));
}

function detail(e, actions, slots) {
  return h("article", {},
    h("header", {}, h("h2", {}, catLabel(e)), sevBadge(e.severity)),
    h("p", { class: "muted small num" }, `${e.id}, reported ${ago(e.created_ms)}`),
    slots.trackerSlot,
    slots.factsSlot,
    receiptCard(e),
    slots.mapCard,
    ...actions,
    slots.timelineSlot);
}

function facts(e) {
  const rows = [
    ["Status", STATUS[e.status] || e.status],
    ["What happened", e.description || "No description given"],
    ["People affected", String(e.people_affected || 1)],
  ];
  if (e.status === "reported") {
    const anchor = e.reopened_ms || e.created_ms || 0;
    const remSec = anchor ? Math.max(0, Math.ceil((3 * 60 * 1000 - (Date.now() - anchor)) / 1000)) : 0;
    rows.push(["SOS wait limit", remSec > 0
      ? `Auto-cancels in ${Math.floor(remSec / 60)}m ${remSec % 60}s if no ambulance accepts`
      : "Expired (3 min limit reached — send a new SOS)"]);
  }
  if (e.address) rows.push(["Address", e.address]);
  if (e.additional_info) rows.push(["Additional info", e.additional_info]);
  rows.push(["Reporter", e.reporter_name], ["Contact", telLink(e.contact_phone)]);
  const vols = e.volunteers || [];
  rows.push(["Volunteers", vols.length ? vols.map((v) => `${v.name}${v.verified ? " (Verified)" : ""}${v.status ? " · " + v.status.replace("_", " ") : ""}`).join(", ") : "None accepted yet"]);
  if (e.fleet_callsign) {
    const locNote = e.fleet_location_ms ? `, GPS ${ago(e.fleet_location_ms)}` : "";
    const driverInitial = (e.fleet_driver_name || e.fleet_callsign || "D").slice(0, 2).toUpperCase();
    const ambText = `${e.fleet_callsign} (${e.fleet_plate}), ${ASSIGN[e.assignment_status] || e.assignment_status || ""}` + (e.eta_min && ["ASSIGNED", "EN_ROUTE"].includes(e.assignment_status) ? `, estimated ${e.eta_min} min` : "") + locNote;
    rows.push(["Ambulance", h("div", { class: "driver-chip" },
      h("span", { class: "driver-avatar sm" },
        e.fleet_driver_photo ? h("img", { src: e.fleet_driver_photo, alt: e.fleet_driver_name || "Driver" }) : driverInitial),
      h("div", {},
        e.fleet_driver_name ? h("div", { style: "font-weight:600" }, e.fleet_driver_name) : null,
        h("div", { class: "small" }, ambText)))]);
  }
  if (!e.hospital_name && e.recommended_hospital) {
    rows.push(["Suggested hospital", `${e.recommended_hospital.name} (~${e.recommended_hospital.distance_km} km, score ${e.recommended_hospital.score}/100)`]);
  }
  if (e.hospital_name) {
    const gpsNote = e.hospital_lat != null ? `GPS ${e.hospital_lat.toFixed(5)}, ${e.hospital_lng.toFixed(5)}` : "";
    const hParts = [e.hospital_name, e.hospital_address, gpsNote].filter(Boolean).join(" · ");
    rows.push(["Hospital", e.hospital_lat != null ? h("span", {}, hParts + " ", h("a", { href: `https://www.google.com/maps/dir/?api=1&destination=${e.hospital_lat},${e.hospital_lng}`, target: "_blank", rel: "noopener noreferrer" }, "Directions")) : hParts]);
  }
  if (e.patient_status) rows.push(["ER admission", e.patient_status.replace("_", " ")]);
  if (e.handover_status) rows.push(["Handover", { sent: "Waiting for hospital", accepted: "Accepted", declined: "Declined: " + (e.handover_note || "no reason given") }[e.handover_status]]);
  if (e.no_transport_reason) rows.push(["No transport", e.no_transport_reason]);
  if (e.fleet_cancellations?.length) {
    rows.push(["Ambulance cancellations", e.fleet_cancellations.map((c) => `${c.callsign}${c.driver_name ? ` (${c.driver_name})` : ""}: ${c.reason} · ${ago(c.ms)}`).join(" | ")]);
  }
  return h("dl", { class: "facts" }, rows.map(([k, v]) => h("div", { class: "fact-card" }, h("dt", {}, k), h("dd", {}, v))));
}

const VITAL_LABELS = { hr: "Heart rate", bp_sys: "BP systolic", bp_dia: "BP diastolic", spo2: "SpO2 %", rr: "Resp. rate", temp_c: "Temp °C", gcs: "GCS" };

export function handoverSummary(ho) {
  const s = ho.summary, p = s.patient || {};
  const vit = Object.entries(s.vitals || {});
  const list = (label, arr) => arr?.length ? h("p", { class: "small" }, h("strong", {}, label + ": "), arr.join(", ")) : null;
  return h("div", {},
    h("dl", { class: "facts" }, [
      ["Patient", [p.name, p.age != null ? p.age + " y" : null, p.sex !== "unknown" ? p.sex : null].filter(Boolean).join(", ") || "Not recorded"],
      ["Condition", s.condition],
      ["Complaint", s.complaint],
      ["AVPU", s.avpu || "Not recorded"],
      ["Breathing", s.breathing_status || "Not recorded"],
      ["Visible injuries", s.visible_injuries || "None recorded"],
      ["Reported symptoms", s.reported_symptoms || "None recorded"],
      ["Observations", s.basic_observations || "None recorded"],
      ["Interventions", s.interventions || "None recorded"],
      ["Allergies", s.allergies || "Not recorded"],
      ["Medications", s.medications || "Not recorded"],
      ["Notes", s.notes || "None"],
      ["Crew", `${s.crew.callsign} (${s.crew.plate}), assessed by ${s.crew.author}`],
    ].map(([k, v]) => h("div", { class: "fact-card" }, h("dt", {}, k), h("dd", {}, v)))),
    vit.length ? h("div", { class: "vitals" }, vit.map(([k, v]) => h("div", { class: "stat" }, h("b", {}, v), VITAL_LABELS[k] || k))) : h("p", { class: "muted small" }, "No vitals recorded."),
    s.scene ? h("p", { class: "small" }, h("strong", {}, "Scene report: "), `${s.scene.patients} patient(s), conscious: ${s.scene.conscious}, breathing: ${s.scene.breathing}, severe bleeding: ${s.scene.severe_bleeding}`, s.scene.hazards ? `, hazards: ${s.scene.hazards}` : "") : null,
    list("Checklist not completed", s.checklist_missing),
    ho.ai_summary?.reviewed ? h("div", { class: "banner" }, h("strong", {}, "AI-drafted summary, reviewed by " + ho.ai_summary.reviewed_by + ". "), h("span", {}, ho.ai_summary.text)) : null);
}
