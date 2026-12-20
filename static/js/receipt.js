import { api } from "./api.js";
import { refreshNow } from "./store.js";
import { field, h, openDialog, runActionButton } from "./ui.js";

export function openReceiptDialog(ho, e, { completeDischarge = true } = {}) {
  const prev = e.receipt || {};
  const ambBill = e.ambulance_billing || null;
  const valFor = (key) => {
    const it = (prev.items || []).find((x) => x.key === key);
    if (it) return String(it.amount);
    if (key === "ambulance_charge" && ambBill && ambBill.amount > 0 && ambBill.payer === "Hospital (On Bill)") {
      return String(ambBill.amount);
    }
    return "";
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
    label: completeDischarge ? "Save Receipt & Complete Discharge" : "Update Receipt",
    type: "submit",
    cls: "primary",
    errEl: err,
    okMsg: completeDischarge ? "Patient discharged & receipt saved" : "Receipt updated",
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
      const r = completeDischarge
        ? await api(`/handovers/${ho.id}/status`, { method: "POST", body: { patient_status: "DISCHARGED", receipt } })
        : await api(`/handovers/${ho.id}/receipt`, { method: "POST", body: receipt });
      await refreshNow();
      closeDlg();
      return r;
    },
  });

  const dlg = openDialog({
    title: completeDischarge ? "Discharge & Generate Receipt" : "Edit Discharge Receipt",
    description: completeDischarge
      ? `Complete order ${e.id} and save the full billing receipt (charges, discount, subsidy) to history.`
      : `Update billing details for receipt ${prev.receipt_no || e.id}.`,
    maxWidth: "540px",
    content: (close) => {
      closeDlg = close;
      return h("form", { onsubmit: saveBtn.execute },
        ambBill ? h("div", { class: "banner", style: "margin-bottom:12px" },
          ambBill.payer === "Patient (Direct)"
            ? [h("strong", {}, "Private ambulance (already paid directly): "), `₹${Number(ambBill.amount || 0).toLocaleString("en-IN")} paid directly to driver — not auto-added to avoid double charge.`]
            : ambBill.payer === "Free / Govt Scheme"
              ? [h("strong", {}, "Govt / Free ambulance: "), "₹0 — subsidized service, not billed."]
              : [h("strong", {}, "Tie-up / On-Bill ambulance fare: "), `₹${Number(ambBill.amount || 0).toLocaleString("en-IN")} auto-added to hospital bill.`],
          ambBill.note ? ` (${ambBill.note})` : "") : null,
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
