import { api } from "../api.js";
import { locationPicker } from "../geo.js";
import { app } from "../state.js";
import { data, refreshNow } from "../store.js";
import { act, ago, chips, field, forget, h, keep, openDialog, run, runActionButton, switchControl, toast } from "../ui.js";
import { board, handoverSummary, isOpen } from "./board.js";

export const hospitalViews = [
  { key: "incoming", title: "Incoming", render: incoming },
  { key: "capacity", title: "Capacity & Facilities", render: capacity },
];

function incoming() {
  const p = app.profile || {};
  const bedsTag = h("span", { class: "tag num" }, `Beds: ${p.beds_available ?? 0}/${p.beds_total ?? 0}`);
  const icuTag = h("span", { class: "tag num" }, `ICU: ${p.icu_available ?? 0}/${p.icu_total ?? 0}`);
  const activeTag = h("span", { class: "tag good num" }, "Active: 0");
  const statusMsg = h("span", { class: "small muted" }, p.accepting ? "ER live — receiving alerts" : "ER paused");

  const sw = switchControl({
    id: "hosp-live-accept",
    checked: Boolean(p.accepting),
    onChange: async (on) => {
      try {
        const r = await api("/hospitals/me", { method: "PATCH", body: { accepting: on, er_status: on ? "open" : "diverting" } });
        if (r?.profile) app.profile = r.profile;
        statusMsg.textContent = on ? "ER live — receiving alerts" : "ER paused (diverting)";
        b.update();
      } catch (err) {
        sw.input.checked = !on;
        statusMsg.textContent = err.message;
      }
    },
  });

  async function adjustBed(fieldKey, delta) {
    const cur = app.profile?.[fieldKey] ?? 0;
    const maxVal = fieldKey === "beds_available" ? (app.profile?.beds_total ?? 5000) : (app.profile?.icu_total ?? 1000);
    const next = Math.max(0, Math.min(maxVal, cur + delta));
    if (next === cur) {
      toast(delta > 0 ? "Increase total beds under Capacity & Facilities first." : "Already at 0.", "error");
      return;
    }
    const r = await api("/hospitals/me", { method: "PATCH", body: { [fieldKey]: next } });
    if (r?.profile) {
      app.profile = r.profile;
      bedsTag.textContent = `Beds: ${r.profile.beds_available}/${r.profile.beds_total}`;
      icuTag.textContent = `ICU: ${r.profile.icu_available}/${r.profile.icu_total}`;
    }
  }

  const liveBar = h("div", { class: "panel row", style: "justify-content:space-between" },
    h("div", { class: "row" },
      h("label", { class: "toggle", for: "hosp-live-accept" }, sw.el, h("strong", {}, "Accepting Patients")),
      activeTag,
      bedsTag,
      act("-1 Bed", "sm", () => adjustBed("beds_available", -1)),
      act("+1 Bed", "sm", () => adjustBed("beds_available", 1)),
      icuTag,
      act("-1 ICU", "sm", () => adjustBed("icu_available", -1)),
      act("+1 ICU", "sm", () => adjustBed("icu_available", 1))),
    statusMsg);

  const THREE_MIN_MS = 3 * 60 * 1000;
  const b = board({
    pick: (es) => es.filter((e) => {
      if (!isOpen(e)) return false;
      if (e.hospital_uid === app.user.uid) return true;
      if (e.hospital_uid) return false;
      if ((e.declined_hospital_uids || []).includes(app.user.uid)) return false;
      if (app.profile?.accepting === false || app.profile?.er_status === "diverting") return false;
      if (e.status === "reported") {
        const anchor = e.reopened_ms || e.created_ms || 0;
        return Boolean(anchor && (Date.now() - anchor <= THREE_MIN_MS));
      }
      return ["dispatched", "on_scene", "transporting"].includes(e.status);
    }),
    empty: "No active SOS alerts or incoming patients. Keep Accepting Patients on above to receive alerts in real time.",
    actions: (e) => {
      const prepBrief = h("section", { class: "banner" },
        h("strong", {}, "Pre-Arrival ER Preparation Brief"),
        h("p", { class: "small", style: "margin:4px 0" },
          `${app.meta.categories[e.category]?.label || e.category} · ${String(e.severity || "").toUpperCase()} · ${e.people_affected || 1} patient(s)`),
        h("p", { class: "small", style: "margin:0" },
          h("strong", {}, "Reported difficulties: "),
          e.description || e.additional_info || "No details recorded yet."),
        e.fleet_callsign ? h("div", { class: "driver-chip", style: "margin-top:6px" },
          h("span", { class: "driver-avatar sm" },
            e.fleet_driver_photo
              ? h("img", { src: e.fleet_driver_photo, alt: e.fleet_driver_name || "Driver" })
              : (e.fleet_driver_name || e.fleet_callsign || "D").slice(0, 2).toUpperCase()),
          h("span", { class: "small muted" },
            `Dispatched ambulance: ${e.fleet_driver_name ? `${e.fleet_driver_name} · ` : ""}${e.fleet_callsign}${e.eta_min ? ` (~${e.eta_min} min ETA)` : ""}`)) : null);

      if (!e.hospital_uid) {
        return [prepBrief, h("section", { class: "sub" },
          h("h3", {}, "Emergency broadcast"),
          h("p", {}, "Accept to reserve a bed and confirm ER readiness for this emergency. First hospital to accept becomes the destination."),
          h("div", { class: "row" },
            act("Accept & Reserve Bed", "primary", () => api(`/emergencies/${e.id}/hospital-respond`, { method: "POST", body: { action: "accept" } }), "Hospital confirmed for incoming patient"),
            act("Decline", "", () => api(`/emergencies/${e.id}/hospital-respond`, { method: "POST", body: { action: "reject" } }), "Declined")))];
      }
      const ho = e.handover_id ? (data.hospital_handovers[e.handover_id] || {
        id: e.handover_id,
        status: e.handover_status || "sent",
        summary: e.handover_summary || null,
        patient_status: e.patient_status || null,
        responded_ms: e.handed_over_ms || null,
      }) : null;
      if (!ho) return [prepBrief, h("p", { class: "muted" }, "You are the confirmed destination hospital. The crew's full handover summary appears here once sent.")];
      const parts = [prepBrief];
      if (ho.status === "sent") {
        parts.push(
          h("section", { class: "sub" }, h("h3", {}, "Patient handover"), ho.summary ? handoverSummary(ho) : h("p", { class: "muted small" }, "Loading handover summary...")),
          h("section", { class: "sub" }, keep("ho:" + ho.id, () => respond(ho))),
        );
      } else {
        parts.push(
          h("section", { class: "sub" },
            h("div", { class: "row", style: "justify-content:space-between;margin-bottom:8px;flex-wrap:wrap" },
              h("h3", { style: "margin:0" }, "ER patient status"),
              h("div", { class: "row" },
                h("span", { class: "tag good" }, "Accepted " + ago(ho.responded_ms)),
                ho.patient_status ? h("span", { class: "tag" }, ho.patient_status.replace("_", " ")) : null)),
            h("div", { class: "status-btn-grid" },
              [
                ["ARRIVED_AT_ER", "Arrived at ER"],
                ["ADMITTED", "Admitted"],
                ["IN_TREATMENT", "In Treatment"],
                ["STABILIZED", "Stabilized"],
              ].map(([code, label]) => act(label, ho.patient_status === code ? "primary sm" : "sm",
                () => api(`/handovers/${ho.id}/status`, { method: "POST", body: { patient_status: code } }), "Status updated to " + label))),
            h("button", {
              type: "button",
              class: "btn primary",
              style: "width:100%;margin-top:6px",
              onclick: () => openReceiptDialog(ho, e),
            }, "Discharge, Generate Receipt & Complete Order")),
          ho.summary ? h("details", { class: "sub" },
            h("summary", {}, "View patient handover details"),
            h("div", { style: "margin-top:12px" }, handoverSummary(ho))) : null,
        );
      }
      return parts;
    },
  });
  const update = () => {
    const mineCount = Object.values(data.emergencies).filter((e) => e.hospital_uid === app.user.uid && isOpen(e)).length;
    activeTag.textContent = `Active: ${mineCount}`;
    b.update();
  };
  return { el: h("div", {}, liveBar, b.el), update };
}

function openReceiptDialog(ho, e) {
  const prev = e.receipt || {};
  const valFor = (key) => {
    const it = (prev.items || []).find((x) => x.key === key);
    return it ? String(it.amount) : "";
  };
  const numIn = (val, ph = "0") => h("input", { type: "number", min: 0, max: 10000000, step: "0.01", value: val, placeholder: ph });
  const f = {
    ambulance_charge: numIn(valFor("ambulance_charge")),
    er_charge: numIn(valFor("er_charge")),
    bed_icu_charge: numIn(valFor("bed_icu_charge")),
    medicines_charge: numIn(valFor("medicines_charge")),
    diagnostics_charge: numIn(valFor("diagnostics_charge")),
    other_charge: numIn(valFor("other_charge")),
    discount: numIn(prev.discount ? String(prev.discount) : ""),
    subsidy: numIn(prev.subsidy ? String(prev.subsidy) : ""),
    subsidy_scheme: h("input", { type: "text", maxlength: 120, value: prev.subsidy_scheme || "", placeholder: "e.g. Ayushman Bharat / PM-JAY" }),
    payment_method: h("select", { value: prev.payment_method || "UPI" },
      ["UPI", "Cash", "Card", "Insurance", "Govt Scheme", "Free / Waived"].map((m) => h("option", { value: m }, m))),
    payment_status: h("select", { value: prev.payment_status || "Paid" },
      ["Paid", "Pending", "Waived"].map((s) => h("option", { value: s }, s))),
    notes: h("input", { type: "text", maxlength: 400, value: prev.notes || "", placeholder: "Billing reference or discharge note (optional)" }),
  };

  const sumBox = h("div", { class: "receipt-summary" });
  const parse = (el) => Math.max(0, Number(el.value) || 0);
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  function updateTotals() {
    const subtotal = parse(f.ambulance_charge) + parse(f.er_charge) + parse(f.bed_icu_charge)
      + parse(f.medicines_charge) + parse(f.diagnostics_charge) + parse(f.other_charge);
    const discount = parse(f.discount);
    const subsidy = parse(f.subsidy);
    const net = Math.max(0, subtotal - discount - subsidy);
    sumBox.replaceChildren(
      h("div", { class: "receipt-row" }, h("span", {}, "Total Charges"), h("strong", { class: "num" }, money(subtotal))),
      discount ? h("div", { class: "receipt-row" }, h("span", {}, "Discount"), h("span", { class: "num" }, "−" + money(discount))) : null,
      subsidy ? h("div", { class: "receipt-row" }, h("span", {}, `Subsidy${f.subsidy_scheme.value.trim() ? ` (${f.subsidy_scheme.value.trim()})` : ""}`), h("span", { class: "num" }, "−" + money(subsidy))) : null,
      h("div", { class: "receipt-row receipt-total" }, h("span", {}, "Net Payable"), h("strong", { class: "num" }, money(net))),
    );
  }
  Object.values(f).forEach((el) => el.addEventListener("input", updateTotals));
  updateTotals();

  const err = h("p", { class: "error", role: "alert" });
  let closeDlg = () => {};
  const saveBtn = runActionButton({
    label: "Save Receipt & Complete Discharge",
    type: "submit",
    cls: "primary",
    errEl: err,
    okMsg: "Patient discharged & receipt saved",
    fn: async () => {
      const receipt = {
        ambulance_charge: parse(f.ambulance_charge),
        er_charge: parse(f.er_charge),
        bed_icu_charge: parse(f.bed_icu_charge),
        medicines_charge: parse(f.medicines_charge),
        diagnostics_charge: parse(f.diagnostics_charge),
        other_charge: parse(f.other_charge),
        discount: parse(f.discount),
        subsidy: parse(f.subsidy),
        subsidy_scheme: f.subsidy_scheme.value.trim(),
        payment_method: f.payment_method.value,
        payment_status: f.payment_status.value,
        notes: f.notes.value.trim(),
      };
      const r = await api(`/handovers/${ho.id}/status`, { method: "POST", body: { patient_status: "DISCHARGED", receipt } });
      await refreshNow();
      closeDlg();
      return r;
    },
  });

  const dlg = openDialog({
    title: "Discharge & Generate Receipt",
    description: `Complete order ${e.id} and save the full billing receipt (charges, discount, subsidy) to history.`,
    maxWidth: "540px",
    content: (close) => {
      closeDlg = close;
      return h("form", { onsubmit: saveBtn.execute },
        h("div", { class: "grid2" },
          field("Ambulance / Transport (₹)", f.ambulance_charge),
          field("ER / Consultation (₹)", f.er_charge),
          field("Bed / ICU Charges (₹)", f.bed_icu_charge),
          field("Medicines & Consumables (₹)", f.medicines_charge),
          field("Lab / Diagnostics (₹)", f.diagnostics_charge),
          field("Other Charges (₹)", f.other_charge),
          field("Discount (₹)", f.discount),
          field("Subsidy (₹)", f.subsidy)),
        field("Subsidy Scheme (optional)", f.subsidy_scheme),
        h("div", { class: "grid2" },
          field("Payment Method", f.payment_method),
          field("Payment Status", f.payment_status)),
        field("Notes (optional)", f.notes),
        sumBox,
        err,
        h("div", { class: "jr-dialog-actions" },
          h("button", { type: "button", class: "btn", onclick: close }, "Cancel"),
          saveBtn.el));
    },
  });
  closeDlg = dlg.close;
}

function respond(ho) {
  const note = h("input", { type: "text", maxlength: 300, placeholder: "Reason (required when declining)" });
  const err = h("p", { class: "error", role: "alert" });
  const send = (action) => async () => {
    if (action === "decline" && !note.value.trim()) { err.textContent = "Give a reason so the crew can choose another hospital."; return; }
    const r = await api(`/handovers/${ho.id}/respond`, { method: "POST", body: { action, note: note.value } });
    forget("ho:" + ho.id);
    return r;
  };
  return h("div", {}, field("Note to the crew", note), err, h("div", { class: "row" },
    act("Accept patient", "primary", send("accept"), "Accepted. One bed was removed from your count."),
    act("Decline", "", send("decline"), "Declined")));
}

function capacity() {
  const p = app.profile;
  const loc = locationPicker(p, {});
  const total = h("input", { type: "number", min: 0, max: 5000, value: p.beds_total });
  const free = h("input", { type: "number", min: 0, max: 5000, value: p.beds_available });
  const icuTotal = h("input", { type: "number", min: 0, max: 1000, value: p.icu_total ?? 0 });
  const icuFree = h("input", { type: "number", min: 0, max: 1000, value: p.icu_available ?? 0 });
  const er = h("select", { value: p.er_status }, app.meta.erStatuses.map((s) => h("option", { value: s }, { open: "Open", busy: "Busy: expect delays", diverting: "Diverting: not taking new patients" }[s])));
  const level = h("select", { value: String(p.capability_level) }, [["1", "Level 1: clinic or basic care"], ["2", "Level 2: general hospital"], ["3", "Level 3: tertiary or trauma centre"]].map(([v, l]) => h("option", { value: v }, l)));
  const accepting = h("input", { type: "checkbox", checked: p.accepting });
  const spec = chips({ name: "spec", multi: true, value: p.specialties, options: app.meta.specialties.map((s) => [s, s]) });
  const fac = chips({ name: "fac", multi: true, value: p.facilities || [], options: Object.entries(app.meta.facilities || {}) });
  const name = h("input", { type: "text", value: p.name, maxlength: 120 });
  const address = h("input", { type: "text", value: p.address || "", maxlength: 200 });
  const err = h("p", { class: "error", role: "alert" });
  const save = h("button", { type: "submit", class: "btn primary" }, "Save capacity");
  const form = h("form", {
    class: "panel",
    onsubmit: async (ev) => {
      ev.preventDefault();
      const body = {
        name: name.value, address: address.value, beds_total: total.value, beds_available: free.value,
        icu_total: icuTotal.value, icu_available: icuFree.value,
        er_status: er.value, capability_level: level.value, accepting: accepting.checked,
        specialties: spec.get(), facilities: fac.get(),
      };
      const pos = loc.get();
      if (pos) Object.assign(body, pos);
      const r = await run(save, () => api("/hospitals/me", { method: "PATCH", body }), "Capacity saved", err);
      if (r && r.profile) app.profile = r.profile;
    },
  },
  h("h2", {}, "Emergency department capacity"),
  h("p", {}, p.verified ? h("span", { class: "tag good" }, "Verified Hospital") : h("span", { class: "tag warn" }, "Unverified — pending admin verification")),
  h("p", { class: "muted" }, `Dispatchers see this when choosing a hospital. Last saved ${ago(p.updated_ms)}. Update it whenever beds or status change.`),
  h("div", { class: "grid2" },
    field("Total beds", total), field("Beds free now", free),
    field("Total ICU beds", icuTotal), field("ICU beds free now", icuFree),
    field("Emergency department", er), field("Capability", level)),
  h("label", { class: "toggle field" }, accepting, h("span", {}, "Accepting ambulance patients")),
  h("fieldset", {}, h("legend", { class: "legend" }, "Specialties available now"), spec.el),
  h("fieldset", {}, h("legend", { class: "legend" }, "Available facilities"), fac.el),
  field("Hospital name", name), field("Address", address),
  h("div", { class: "mb-12" }, act("Fetch Location from Hospital Name & Address", "sm", () => loc.lookup(`${name.value} ${address.value}`.trim()))),
  loc.el, err, save);
  return { el: form };
}
