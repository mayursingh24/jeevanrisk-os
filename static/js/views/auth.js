import { api } from "../api.js";
import { authMessage, logout, refreshToken, resetPassword, signInEmail, signInGoogle, signUpEmail } from "../firebase.js";
import { locationPicker } from "../geo.js";
import { chips, field, fluidTabs, h, run, svgIcon } from "../ui.js";

export function renderLogin(initialMode = "in", onBack = null) {
  let mode = initialMode;
  const box = h("div", { class: "panel authcard" });
  const err = h("p", { class: "error", role: "alert" });
  const email = h("input", { type: "email", autocomplete: "email", required: true });
  const pass = h("input", { type: "password", autocomplete: "current-password", required: true, minlength: 6 });
  const submit = h("button", { type: "submit", class: "btn primary", style: "width:100%" }, "Sign in");

  const tabs = fluidTabs({
    fullWidth: true,
    value: mode,
    tabs: [
      { id: "in", label: "Sign in", iconPath: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" },
      { id: "up", label: "Create account", iconPath: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6" },
    ],
    onChange: (m) => {
      mode = m;
      submit.textContent = mode === "in" ? "Sign in" : "Create account";
      pass.autocomplete = mode === "in" ? "current-password" : "new-password";
      forgotWrap.style.display = mode === "in" ? "flex" : "none";
    },
  });
  async function go(ev) {
    ev.preventDefault();
    const fn = mode === "in" ? signInEmail : signUpEmail;
    await run(submit, () => fn(email.value.trim(), pass.value).catch((e) => { throw new Error(authMessage(e)); }), null, err);
  }
  const google = h("button", {
    type: "button", class: "btn", style: "width:100%",
    onclick: () => run(google, () => signInGoogle().catch((e) => { throw new Error(authMessage(e)); }), null, err),
  }, "Continue with Google");
  const forgot = h("button", {
    type: "button", class: "btn ghost sm",
    onclick: () => {
      if (!email.value) { err.textContent = "Enter your email first."; return; }
      run(forgot, () => resetPassword(email.value.trim()).catch((e) => { throw new Error(authMessage(e)); }), "Password reset email sent.", err);
    },
  }, "Forgot password");
  const forgotWrap = h("div", { class: "row", style: `margin:.75rem 0;display:${mode === "in" ? "flex" : "none"}` }, forgot);

  submit.textContent = mode === "in" ? "Sign in" : "Create account";
  pass.autocomplete = mode === "in" ? "current-password" : "new-password";
  box.replaceChildren(
    onBack ? h("button", { type: "button", class: "btn ghost sm mb-8", onclick: onBack }, svgIcon("M19 12H5M12 19l-7-7 7-7", 16), "Back to home") : null,
    h("h1", {}, "JeevanRisk OS"),
    h("p", { class: "muted" }, "Emergency response coordination for people, volunteers, ambulances and hospitals."),
    h("div", { style: "margin-bottom:1.1rem" }, tabs.el),
    h("form", { onsubmit: go }, field("Email", email), field("Password", pass), err, submit),
    forgotWrap,
    google,
    h("p", { class: "hint", style: "margin-top:1rem" }, "In immediate danger, call 112 first."));
  return h("div", { class: "authwrap" }, box);
}

const ROLE_INFO = {
  victim: ["Emergency Reporter / Victim", "Send an SOS and track emergency response."],
  volunteer: ["Volunteer Responder", "Receive nearby alerts and submit scene assessments."],
  fleet: ["Ambulance / Fleet Operator", "Accept dispatch calls, update status, and hand over patients."],
  hospital: ["Hospital Staff", "Publish bed & ICU capacity and accept incoming handovers."],
};

export function renderSetup(app, done) {
  const meta = app.meta;
  const err = h("p", { class: "error", role: "alert" });
  const name = h("input", { type: "text", autocomplete: "name", required: true, maxlength: 80 });
  const phone = h("input", { type: "tel", autocomplete: "tel", required: true, placeholder: "+91 98765 43210" });
  let role = "victim";
  const extra = h("div", {});
  const inputs = {};
  const tx = (k, attrs = {}) => (inputs[k] = h("input", { type: "text", ...attrs }));

  function drawExtra() {
    for (const k of Object.keys(inputs)) delete inputs[k];
    if (role === "volunteer") {
      inputs.skills = chips({ name: "skills", multi: true, options: Object.entries(meta.volunteerSkills) });
      extra.replaceChildren(
        field("Qualifications / Certifications (optional)", tx("qualifications", { maxlength: 200, placeholder: "e.g. Certified EMT, Red Cross First Aid" })),
        h("fieldset", {}, h("legend", { class: "legend" }, "Your skills"), inputs.skills.el));
    } else if (role === "fleet") {
      inputs.vehicle_type = h("select", {}, Object.entries(meta.vehicleTypes).map(([k, v]) => h("option", { value: k }, v)));
      extra.replaceChildren(
        field("Vehicle callsign", tx("callsign", { maxlength: 30, placeholder: "e.g. Alpha-1", required: true })),
        field("Driver / Operator name", tx("driver_name", { maxlength: 80 })),
        field("Vehicle type", inputs.vehicle_type),
        field("Number plate", tx("plate", { maxlength: 20, required: true })));
    } else if (role === "hospital") {
      inputs.beds_total = h("input", { type: "number", min: 0, max: 5000, value: 20 });
      inputs.icu_total = h("input", { type: "number", min: 0, max: 1000, value: 4 });
      inputs.capability_level = h("select", {}, [["1", "Level 1: clinic or basic care"], ["2", "Level 2: general hospital"], ["3", "Level 3: tertiary or trauma centre"]].map(([v, l]) => h("option", { value: v }, l)));
      inputs.capability_level.value = "2";
      inputs.specialties = chips({ name: "specialties", multi: true, options: meta.specialties.map((s) => [s, s]) });
      inputs.facilities = chips({ name: "facilities", multi: true, options: Object.entries(meta.facilities || {}) });
      inputs._loc = locationPicker({}, { auto: true });
      extra.replaceChildren(
        field("Hospital name", tx("hospital_name", { maxlength: 120, required: true })),
        field("Address", tx("address", { maxlength: 200 })),
        inputs._loc.el,
        h("div", { class: "grid2" }, field("Total beds", inputs.beds_total), field("Total ICU beds", inputs.icu_total)),
        field("Capability", inputs.capability_level),
        h("fieldset", {}, h("legend", { class: "legend" }, "Specialties"), inputs.specialties.el),
        h("fieldset", {}, h("legend", { class: "legend" }, "Facilities"), inputs.facilities.el));
    } else extra.replaceChildren();
  }

  const roles = h("div", { class: "rolecards", role: "radiogroup", "aria-label": "Your role" }, Object.entries(ROLE_INFO).map(([k, [t, d]]) =>
    h("label", {}, h("input", { type: "radio", name: "role", value: k, checked: k === role, onchange: () => { role = k; drawExtra(); } }), h("strong", {}, t), h("div", { class: "hint" }, d))));
  const submit = h("button", { type: "submit", class: "btn primary", style: "width:100%" }, "Finish setup");

  async function send(ev) {
    ev.preventDefault();
    const body = { role, name: name.value, phone: phone.value };
    for (const [k, c] of Object.entries(inputs)) {
      if (k === "_loc") {
        const pos = c.get();
        if (pos) Object.assign(body, pos);
      } else {
        body[k] = c.get ? c.get() : c.value;
      }
    }
    const r = await run(submit, () => api("/auth/register", { method: "POST", body }), null, err);
    if (r) { await refreshToken(); done(); }
  }
  drawExtra();
  return h("div", { class: "authwrap" }, h("div", { class: "panel authcard" },
    h("h1", {}, "Set up your account"),
    h("p", { class: "muted" }, "Choose how you will use JeevanRisk OS. You cannot change this later without an administrator."),
    h("form", { onsubmit: send }, roles, field("Your name", name), field("Phone number", phone, "Used only to contact you during an emergency."), extra, err, submit),
    h("button", { type: "button", class: "btn ghost sm", onclick: logout }, "Sign out")));
}
