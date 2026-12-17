// Shared emergency list + detail panel, used by every role. Each role passes its own action buttons.
import { app } from "../state.js";
import { data } from "../store.js";
import { mapBlock } from "../map.js";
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
      h("span", { class: "muted" }, ago(e.created_ms))));
  }

  function update() {
    const items = pick(Object.values(data.emergencies)).sort((a, b) => b.created_ms - a.created_ms);
    list.replaceChildren(...(items.length ? items.map(row) : [h("p", { class: "empty" }, empty)]));
    let cur = items.find((e) => e.id === selected);
    if (!cur && items.length) { cur = items[0]; selected = cur.id; list.replaceChildren(...items.map(row)); }
    if (!cur) { selected = null; shown = {}; panel.replaceChildren(h("p", { class: "empty" }, "Nothing selected.")); return; }
    if (shown.id === cur.id && shown.ms === cur.updated_ms) return;
    if (typing()) return;
    shown = { id: cur.id, ms: cur.updated_ms };
    panel.replaceChildren(detail(cur, actions(cur)));
  }
  return { el: h("div", { class: "board" }, list, panel), update };
}

function detail(e, actions) {
  const points = [{ lat: e.lat, lng: e.lng, label: `Incident ${e.id}` }];
  if (e.fleet_lat != null && e.fleet_lng != null) {
    points.push({
      lat: e.fleet_lat,
      lng: e.fleet_lng,
      label: `Ambulance ${e.fleet_callsign || ""} (updated ${ago(e.fleet_location_ms)})`,
    });
  }
  if (e.hospital_lat != null && e.hospital_lng != null) {
    points.push({
      lat: e.hospital_lat,
      lng: e.hospital_lng,
      label: `Hospital: ${e.hospital_name || "Destination"}`,
    });
  }
  return h("article", {},
    h("header", {}, h("h2", {}, catLabel(e)), sevBadge(e.severity)),
    h("p", { class: "muted small num" }, `${e.id}, reported ${ago(e.created_ms)}`),
    tracker(e),
    facts(e),
    mapBlock(app.cfg, points, {
      locationName: e.hospital_name
        ? `${catLabel(e)} to ${e.hospital_name}`
        : (e.fleet_lat != null ? `Incident and ${e.fleet_callsign || "Ambulance"}` : `${catLabel(e)} Location`),
      address: e.address || `${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}`,
    }),
    ...actions,
    h("section", { class: "sub" },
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
      })));
}

function facts(e) {
  const rows = [
    ["Status", STATUS[e.status] || e.status],
    ["What happened", e.description || "No description given"],
    ["People affected", String(e.people_affected || 1)],
  ];
  if (e.address) rows.push(["Address", e.address]);
  if (e.additional_info) rows.push(["Additional info", e.additional_info]);
  rows.push(["Reporter", e.reporter_name], ["Contact", telLink(e.contact_phone)]);
  const vols = e.volunteers || [];
  rows.push(["Volunteers", vols.length ? vols.map((v) => `${v.name}${v.verified ? " (Verified)" : ""}${v.status ? " · " + v.status.replace("_", " ") : ""}`).join(", ") : "None accepted yet"]);
  if (e.fleet_callsign) {
    const locNote = e.fleet_location_ms ? `, GPS ${ago(e.fleet_location_ms)}` : "";
    rows.push(["Ambulance", `${e.fleet_callsign} (${e.fleet_plate}), ${ASSIGN[e.assignment_status] || e.assignment_status || ""}` + (e.eta_min && ["ASSIGNED", "EN_ROUTE"].includes(e.assignment_status) ? `, estimated ${e.eta_min} min` : "") + locNote]);
  }
  if (!e.hospital_name && e.recommended_hospital) {
    rows.push(["Suggested hospital", `${e.recommended_hospital.name} (~${e.recommended_hospital.distance_km} km, score ${e.recommended_hospital.score}/100)`]);
  }
  if (e.hospital_name) {
    const hParts = [e.hospital_name, e.hospital_address].filter(Boolean).join(" · ");
    rows.push(["Hospital", e.hospital_lat != null ? h("span", {}, hParts + " ", h("a", { href: `https://www.openstreetmap.org/directions?to=${e.hospital_lat},${e.hospital_lng}`, target: "_blank", rel: "noopener" }, "Directions")) : hParts]);
  }
  if (e.patient_status) rows.push(["ER admission", e.patient_status.replace("_", " ")]);
  if (e.handover_status) rows.push(["Handover", { sent: "Waiting for hospital", accepted: "Accepted", declined: "Declined: " + (e.handover_note || "no reason given") }[e.handover_status]]);
  if (e.no_transport_reason) rows.push(["No transport", e.no_transport_reason]);
  return h("dl", { class: "facts" }, rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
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
    ].flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    vit.length ? h("div", { class: "vitals" }, vit.map(([k, v]) => h("div", { class: "stat" }, h("b", {}, v), VITAL_LABELS[k] || k))) : h("p", { class: "muted small" }, "No vitals recorded."),
    s.scene ? h("p", { class: "small" }, h("strong", {}, "Scene report: "), `${s.scene.patients} patient(s), conscious: ${s.scene.conscious}, breathing: ${s.scene.breathing}, severe bleeding: ${s.scene.severe_bleeding}`, s.scene.hazards ? `, hazards: ${s.scene.hazards}` : "") : null,
    list("Checklist not completed", s.checklist_missing),
    ho.ai_summary?.reviewed ? h("div", { class: "banner" }, h("strong", {}, "AI-drafted summary, reviewed by " + ho.ai_summary.reviewed_by + ". "), h("span", {}, ho.ai_summary.text)) : null);
}
