import { api } from "../api.js";
import { locationPicker } from "../geo.js";
import { app } from "../state.js";
import { act, chips, confirmDialog, field, h, run, runActionButton } from "../ui.js";
import { board, isOpen } from "./board.js";

export const victimViews = [
  { key: "sos", title: "Send SOS", render: sosView },
  { key: "reports", title: "Active & Tracking", render: reportsView },
];

function sosView() {
  const root = h("div", {});
  function form() {
    const loc = locationPicker({}, { auto: true });
    const cat = chips({ name: "category", options: Object.entries(app.meta.categories).map(([k, v]) => [k, v.label]) });
    const sev = chips({
      name: "severity",
      value: "high",
      cls: (v) => "sev-" + v,
      options: [["low", "Low"], ["moderate", "Moderate"], ["high", "High"], ["critical", "Critical: life at risk"]],
    });
    const phone = h("input", { type: "tel", value: app.user.phone, autocomplete: "tel", required: true });
    const address = h("input", { type: "text", maxlength: 250, placeholder: "Street, landmark, floor (useful if GPS is approximate)" });
    const people = h("input", { type: "number", min: 1, max: 500, value: 1 });
    const desc = h("textarea", { maxlength: 1000, placeholder: "What happened, who is hurt, and what you can see" });
    const additional = h("input", { type: "text", maxlength: 500, placeholder: "Gate code, access notes, hazards (optional)" });
    const aiPreview = h("div", {});
    const err = h("p", { class: "error", role: "alert" });
    const sendAction = runActionButton({
      label: "Send SOS",
      type: "submit",
      cls: "danger sos",
      errEl: err,
      steps: [
        { label: "Validating Location" },
        { label: "Registering Emergency" },
        { label: "Alerting Nearby Volunteers" },
      ],
      fn: async () => {
        const p = loc.get(), c = cat.get();
        if (!c) throw new Error("Choose an emergency category.");
        if (!p) throw new Error("Location is needed so help can find you. Allow GPS or enter coordinates.");
        const ok = await confirmDialog({
          title: "Confirm Emergency SOS",
          message: `Send a ${sev.get().toUpperCase()} ${app.meta.categories[c].label} SOS at (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})? Nearby volunteers and dispatchers will be alerted immediately.`,
          confirmLabel: "Yes, Send SOS",
          danger: true,
        });
        if (!ok) return false;
        const r = await api("/emergencies", {
          method: "POST",
          body: {
            category: c,
            severity: sev.get(),
            lat: p.lat,
            lng: p.lng,
            address: address.value,
            people_affected: people.value,
            additional_info: additional.value,
            contact_phone: phone.value,
            description: desc.value,
          },
        });
        if (r) done(r);
        return r;
      },
    });
    const send = sendAction.el;

    const summarizeBtn = app.cfg.aiEnabled ? h("button", {
      type: "button",
      class: "btn sm",
      onclick: async () => {
        if (!desc.value.trim()) { err.textContent = "Enter an incident description first to summarize."; return; }
        const r = await run(summarizeBtn, () => api("/ai/summarize-incident", {
          method: "POST",
          body: { description: desc.value, category: cat.get() || "", severity: sev.get() || "" },
        }), null, err);
        if (r) {
          aiPreview.replaceChildren(h("div", { class: "panel", style: "margin-top:.5rem" },
            h("p", {}, h("span", { class: "tag" }, "AI Incident Summary"), " ", h("span", { class: "small muted" }, r.disclaimer)),
            h("p", { class: "small" }, h("strong", {}, "Category: "), r.incident_category, " | ", h("strong", {}, "People: "), r.reported_affected_people),
            h("p", { class: "small" }, h("strong", {}, "Key facts: "), (r.key_information || []).join("; ") || "None"),
            h("p", { class: "small" }, h("strong", {}, "Missing info: "), (r.missing_information || []).join("; ") || "None"),
            h("p", { class: "small" }, h("strong", {}, "Suggested priority (human review): "), r.suggested_priority_for_human_review)));
        }
      },
    }, "Preview AI Incident Summary") : null;

    const rapidBtn = runActionButton({
      label: "112 Instant Rapid SOS (Medical / Critical)",
      cls: "danger sos",
      errEl: err,
      steps: [
        { label: "Locking GPS Coordinates" },
        { label: "Auto-Dispatching Nearest Ambulance" },
        { label: "Alerting Nearby Volunteers" },
      ],
      fn: async () => {
        const p = loc.get();
        if (!p) throw new Error("Allow GPS or enter coordinates below before triggering Rapid SOS.");
        const ok = await confirmDialog({
          title: "Trigger 112 Rapid SOS?",
          message: `Immediately dispatch the nearest available ambulance to (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})?`,
          confirmLabel: "Dispatch Ambulance Now",
          danger: true,
        });
        if (!ok) return false;
        const r = await api("/emergencies", {
          method: "POST",
          body: {
            category: cat.get() || "medical",
            severity: "critical",
            lat: p.lat,
            lng: p.lng,
            address: address.value,
            people_affected: people.value || 1,
            contact_phone: phone.value,
            description: desc.value || "Rapid 112 SOS triggered — immediate medical assistance requested.",
          },
        });
        if (r) done(r);
        return r;
      },
    });

    return h("form", { onsubmit: sendAction.execute },
      h("div", { class: "banner" }, h("strong", {}, "112 Automated Dispatch: "),
        "Sending an SOS automatically dispatches the nearest available ambulance and alerts nearby volunteers. If no unit is available locally, dial official 112."),
      h("div", { class: "panel" },
        h("h2", {}, "Rapid 112 Dispatch"),
        h("p", { class: "muted small" }, "Use this for immediate life-threatening emergencies once your location is detected."),
        rapidBtn.el),
      h("div", { class: "panel" },
        h("fieldset", {}, h("legend", { class: "legend" }, "Emergency Category"), cat.el),
        h("fieldset", {}, h("legend", { class: "legend" }, "Severity Level"), sev.el),
        loc.el,
        field("Manual Address / Landmark (optional)", address),
        h("div", { class: "grid2" },
          field("Contact phone", phone),
          field("People affected", people)),
        field("Incident description", desc),
        summarizeBtn ? h("div", { style: "margin-bottom:1rem" }, summarizeBtn, aiPreview) : null,
        field("Additional information (optional)", additional),
        err,
        send));
  }

  function done(r) {
    const e = r.emergency;
    const ambText = e.fleet_callsign
      ? `Ambulance assigned: ${e.fleet_callsign} (${e.fleet_plate})${e.eta_min ? `, estimated ${e.eta_min} min` : ""}`
      : `Broadcast sent to ${r.ambulances_notified || 0} available ambulance(s) and ${r.hospitals_notified || 0} eligible hospital(s). First nearby unit to accept is assigned immediately`;
    root.replaceChildren(h("div", { class: "panel" },
      h("h2", {}, "112 SOS Registered"),
      h("p", { class: "id-display" }, e.id),
      h("p", {}, h("strong", {}, ambText)),
      h("p", {}, r.volunteers_notified ? `${r.volunteers_notified} nearby volunteer(s) have also been alerted.` : "No volunteers were available nearby."),
      h("p", { class: "muted" }, "Keep your phone reachable. Live tracking appears under Active & Tracking."),
      h("div", { class: "row" },
        h("button", { class: "btn primary", onclick: () => app.go("reports") }, "Track live response"),
        h("button", { class: "btn", onclick: () => root.replaceChildren(form()) }, "Report another"))));
  }
  root.append(form());
  return { el: root };
}

function reportsView() {
  return board({
    pick: (es) => es.filter((e) => e.reporter_uid === app.user.uid && isOpen(e)),
    empty: "You have no active emergencies. Closed emergencies appear under History.",
    actions: (e) => (["reported", "dispatched"].includes(e.status) ? [h("section", { class: "sub" },
      act("Cancel this emergency", "", async () => {
        const ok = await confirmDialog({
          title: "Cancel Emergency",
          message: "Cancel this emergency? Notified volunteers and dispatchers will be informed.",
          confirmLabel: "Cancel Emergency",
          danger: true,
        });
        if (!ok) return;
        await api(`/emergencies/${e.id}/cancel`, { method: "POST", body: {} });
      }, "Emergency cancelled"))] : []),
  });
}
