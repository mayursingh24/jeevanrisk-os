import { api } from "../api.js";
import { authMessage, logout, refreshToken, resetPassword, signInEmail, signInGoogle, signUpEmail } from "../firebase.js";
import { locationPicker } from "../geo.js";
import { initSpotlight, transitionPanelSwap } from "../motion.js";
import { chips, field, fluidTabs, h, run, svgIcon } from "../ui.js";

const AUTH_ICONS = {
  back: "M19 12H5 M12 19l-7-7 7-7",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeOff: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94 M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19 M1 1l22 22",
  sos: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  route: "M12 2L2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5",
  hosp: "M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-4h6v4 M12 7v4 M10 9h4",
  truck: "M1 3h15v13H1z M16 8h4l3 3v5h-7V8z M5.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M18.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  sun: "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  alert: "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01",
  check: "M20 6L9 17l-5-5",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
};

function googleLogo() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const paths = [
    ["#4285F4", "M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"],
    ["#34A853", "M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"],
    ["#FBBC05", "M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"],
    ["#EA4335", "M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"],
  ];
  paths.forEach(([fill, d]) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("fill", fill);
    p.setAttribute("d", d);
    svg.append(p);
  });
  return svg;
}

function makeThemeToggle() {
  const icon = h("span", { style: "display:inline-flex" });
  const btn = h("button", {
    type: "button",
    class: "btn ghost sm icon-btn",
    onclick: () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("jr_theme", next);
      sync();
    },
  }, icon);
  const sync = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    icon.replaceChildren(svgIcon(isDark ? AUTH_ICONS.sun : AUTH_ICONS.moon, 16));
    btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  };
  sync();
  return btn;
}

function asideRouteDiagram() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 360 88");
  svg.setAttribute("class", "auth-route-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <path d="M 38 46 Q 112 14 180 46 T 322 46" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2" stroke-linecap="round"/>
    <path class="auth-route-flow" d="M 38 46 Q 112 14 180 46 T 322 46" fill="none" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="18 28"/>
    <circle cx="38" cy="46" r="14" fill="rgba(220,38,38,0.18)" stroke="rgba(239,68,68,0.55)" stroke-width="1.5"/>
    <circle cx="38" cy="46" r="5" fill="#EF4444"/>
    <circle cx="180" cy="46" r="14" fill="rgba(56,189,248,0.16)" stroke="rgba(56,189,248,0.55)" stroke-width="1.5"/>
    <circle cx="180" cy="46" r="4.5" fill="#38BDF8"/>
    <circle cx="322" cy="46" r="14" fill="rgba(22,163,74,0.18)" stroke="rgba(34,197,94,0.55)" stroke-width="1.5"/>
    <path d="M 322 40 v 12 M 316 46 h 12" stroke="#4ADE80" stroke-width="2" stroke-linecap="round"/>
    <text x="38" y="76" text-anchor="middle" fill="rgba(238,240,245,0.72)" font-size="11" font-family="ui-monospace,monospace">SOS</text>
    <text x="180" y="76" text-anchor="middle" fill="rgba(238,240,245,0.72)" font-size="11" font-family="ui-monospace,monospace">UNIT</text>
    <text x="322" y="76" text-anchor="middle" fill="rgba(238,240,245,0.72)" font-size="11" font-family="ui-monospace,monospace">ER BED</text>
  `;
  return h("div", { class: "auth-route-box" }, svg);
}

function authAside() {
  const points = [
    [AUTH_ICONS.sos, "GPS-verified 112 SOS alerts", "Share coordinates, severity, and contact info in one step."],
    [AUTH_ICONS.route, "Live ambulance routing", "Follow the assigned ambulance along the road route to pickup and ER."],
    [AUTH_ICONS.hosp, "Confirmed hospital beds", "Hand over patients only to ERs with live accepting capacity."],
  ];
  return h("aside", { class: "auth-aside" },
    h("div", { class: "auth-aside-top" },
      h("div", { class: "brand auth-aside-brand" }, "Jeevan", h("b", {}, "Risk"), " OS"),
      h("h2", { class: "auth-aside-title" }, "Emergency dispatch and ER handover on one shared board"),
      h("p", { class: "auth-aside-sub" }, "Built for reporters, volunteers, ambulance operators, and hospital teams coordinating time-critical care."),
      asideRouteDiagram()),
    h("ul", { class: "auth-aside-list" },
      points.map(([iconPath, title, desc]) => h("li", {},
        h("span", { class: "auth-aside-ico" }, svgIcon(iconPath, 18)),
        h("div", {},
          h("strong", {}, title),
          h("p", {}, desc))))),
    h("div", { class: "auth-aside-foot" },
      h("span", { class: "live-dot", "aria-hidden": "true" }),
      h("span", {}, "In immediate life-threatening danger, dial 112 first.")));
}

export function renderLogin(initialMode = "in", onBack = null) {
  let mode = initialMode;
  let showPass = false;

  const heading = h("h1", { class: "auth-heading" });
  const subtitle = h("p", { class: "auth-sub muted" });
  const err = h("p", { class: "auth-error", role: "alert", "aria-live": "polite" });
  const email = h("input", {
    type: "email",
    autocomplete: "email",
    required: true,
    placeholder: "you@example.com",
    enterkeyhint: "next",
  });
  const pass = h("input", {
    type: "password",
    autocomplete: "current-password",
    required: true,
    minlength: 6,
    placeholder: "Minimum 6 characters",
    enterkeyhint: "go",
  });

  const eyeBtn = h("button", {
    type: "button",
    class: "pw-toggle",
    "aria-label": "Show password",
    "aria-pressed": "false",
    onclick: () => {
      showPass = !showPass;
      pass.type = showPass ? "text" : "password";
      eyeBtn.setAttribute("aria-label", showPass ? "Hide password" : "Show password");
      eyeBtn.setAttribute("aria-pressed", String(showPass));
      eyeBtn.replaceChildren(svgIcon(showPass ? AUTH_ICONS.eyeOff : AUTH_ICONS.eye, 16));
    },
  }, svgIcon(AUTH_ICONS.eye, 16));

  const authHead = h("div", { class: "auth-head" }, heading, subtitle);
  const emailCheck = h("span", { class: "email-valid-ico", "aria-hidden": "true", hidden: true }, svgIcon(AUTH_ICONS.check, 15));
  const emailId = "auth-em-" + Math.random().toString(36).slice(2, 7);
  email.id = emailId;
  email.addEventListener("input", () => {
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim());
    emailCheck.hidden = !valid;
  });
  const emailField = h("div", { class: "field" },
    h("label", { for: emailId }, "Email address"),
    h("div", { class: "pw-wrap" }, email, emailCheck));

  const pwSegs = [0, 1, 2, 3].map(() => h("span", { class: "pw-seg" }));
  const pwStrengthLabel = h("span", { class: "pw-strength-label" }, "Use 6+ characters");
  const pwMeter = h("div", { class: "pw-meter", hidden: true },
    h("div", { class: "pw-segs", "aria-hidden": "true" }, pwSegs),
    pwStrengthLabel);

  function updateStrength() {
    const v = pass.value;
    let score = 0;
    if (v.length >= 6) score += 1;
    if (v.length >= 10) score += 1;
    if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score += 1;
    if (/\d/.test(v) || /[^A-Za-z0-9]/.test(v)) score += 1;
    const labels = ["Use 6+ characters", "Weak password", "Fair password", "Good password", "Strong password"];
    const tone = ["", "weak", "fair", "good", "strong"][score];
    pwMeter.dataset.tone = tone;
    pwSegs.forEach((s, idx) => s.classList.toggle("on", idx < score));
    pwStrengthLabel.textContent = v ? labels[score] : labels[0];
  }
  pass.addEventListener("input", updateStrength);

  const passId = "auth-pw-" + Math.random().toString(36).slice(2, 7);
  pass.id = passId;
  const passField = h("div", { class: "field" },
    h("div", { class: "auth-label-row" },
      h("label", { for: passId }, "Password"),
      h("button", {
        type: "button",
        class: "auth-forgot-link",
        onclick: () => {
          if (!email.value.trim()) {
            err.textContent = "Enter your email address first to send a reset link.";
            email.focus();
            return;
          }
          run(null, () => resetPassword(email.value.trim()).catch((e) => { throw new Error(authMessage(e)); }), "Password reset email sent.", err);
        },
      }, "Forgot password?")),
    h("div", { class: "pw-wrap" }, pass, eyeBtn),
    pwMeter);

  const forgotLink = passField.querySelector(".auth-forgot-link");
  const submit = h("button", { type: "submit", class: "btn primary auth-submit btn-sheen" });

  function syncModeCopy(animate = false) {
    const isIn = mode === "in";
    const apply = () => {
      heading.textContent = isIn ? "Sign in to JeevanRisk" : "Create your account";
      subtitle.textContent = isIn
        ? "Access SOS tracking, dispatch controls, or hospital handover tools."
        : "Get started in under a minute. You will choose your role next.";
      return [heading, subtitle];
    };
    if (animate) transitionPanelSwap(authHead, apply);
    else apply();
    submit.textContent = isIn ? "Sign in" : "Create account";
    pass.autocomplete = isIn ? "current-password" : "new-password";
    forgotLink.style.display = isIn ? "inline" : "none";
    pwMeter.hidden = isIn;
    if (!isIn) updateStrength();
    err.textContent = "";
  }

  const tabs = fluidTabs({
    fullWidth: true,
    value: mode,
    tabs: [
      { id: "in", label: "Sign in", iconPath: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" },
      { id: "up", label: "Create account", iconPath: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6" },
    ],
    onChange: (m) => {
      mode = m;
      syncModeCopy(true);
    },
  });

  async function go(ev) {
    ev.preventDefault();
    const fn = mode === "in" ? signInEmail : signUpEmail;
    await run(submit, () => fn(email.value.trim(), pass.value).catch((e) => { throw new Error(authMessage(e)); }), null, err);
  }

  const google = h("button", {
    type: "button",
    class: "btn auth-google-btn",
    onclick: () => run(google, () => signInGoogle().catch((e) => { throw new Error(authMessage(e)); }), null, err),
  }, googleLogo(), h("span", {}, "Continue with Google"));

  syncModeCopy();

  const topbar = h("div", { class: "auth-topbar" },
    onBack
      ? h("button", { type: "button", class: "btn ghost sm", onclick: onBack }, svgIcon(AUTH_ICONS.back, 16), "Back to home")
      : h("span", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
    makeThemeToggle());

  const card = h("div", { class: "authcard hero-anim hero-anim-1" },
    authHead,
    h("div", { class: "auth-tabs-wrap" }, tabs.el),
    google,
    h("div", { class: "auth-divider" }, "or continue with email"),
    h("form", { class: "auth-form", onsubmit: go },
      emailField,
      passField,
      err,
      submit),
    h("p", { class: "auth-foot-note" }, "Protected by Firebase Authentication. Dial 112 in immediate danger."));
  initSpotlight(card);

  return h("div", { class: "auth-split" },
    authAside(),
    h("main", { class: "auth-main" },
      topbar,
      h("div", { class: "auth-stage" }, card)));
}

const ROLE_INFO = {
  victim: [AUTH_ICONS.sos, "Emergency Reporter / Victim", "Send a GPS SOS alert and track live ambulance arrival."],
  fleet: [AUTH_ICONS.truck, "Ambulance / Fleet Operator", "Accept dispatch calls, stream GPS, and hand over patients."],
  hospital: [AUTH_ICONS.hosp, "Hospital Staff", "Publish live bed & ICU capacity and accept incoming handovers."],
};

export function renderSetup(app, done) {
  const meta = app.meta;
  const err = h("p", { class: "auth-error", role: "alert", "aria-live": "polite" });
  const name = h("input", { type: "text", autocomplete: "name", required: true, maxlength: 80, placeholder: "Full name" });
  const phone = h("input", { type: "tel", autocomplete: "tel", required: true, placeholder: "+91 98765 43210" });
  let role = "victim";
  const extra = h("div", { class: "setup-extra" });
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
        h("div", { class: "grid2" },
          field("Vehicle callsign", tx("callsign", { maxlength: 30, placeholder: "e.g. Alpha-1", required: true })),
          field("Number plate", tx("plate", { maxlength: 20, placeholder: "e.g. UP32 AB 1234", required: true }))),
        h("div", { class: "grid2" },
          field("Driver / Operator name", tx("driver_name", { maxlength: 80, placeholder: "Operator full name" })),
          field("Vehicle type", inputs.vehicle_type)));
    } else if (role === "hospital") {
      inputs.beds_total = h("input", { type: "number", min: 0, max: 5000, value: 20 });
      inputs.icu_total = h("input", { type: "number", min: 0, max: 1000, value: 4 });
      inputs.capability_level = h("select", {}, [["1", "Level 1: clinic or basic care"], ["2", "Level 2: general hospital"], ["3", "Level 3: tertiary or trauma centre"]].map(([v, l]) => h("option", { value: v }, l)));
      inputs.capability_level.value = "2";
      inputs.specialties = chips({ name: "specialties", multi: true, options: meta.specialties.map((s) => [s, s]) });
      inputs.facilities = chips({ name: "facilities", multi: true, options: Object.entries(meta.facilities || {}) });
      inputs._loc = locationPicker({}, { auto: true });
      extra.replaceChildren(
        field("Hospital name", tx("hospital_name", { maxlength: 120, required: true, placeholder: "Official hospital name" })),
        field("Address", tx("address", { maxlength: 200, placeholder: "Street, landmark, city" })),
        inputs._loc.el,
        h("div", { class: "grid2" }, field("Total beds", inputs.beds_total), field("Total ICU beds", inputs.icu_total)),
        field("Capability level", inputs.capability_level),
        h("fieldset", {}, h("legend", { class: "legend" }, "Specialties"), inputs.specialties.el),
        h("fieldset", {}, h("legend", { class: "legend" }, "Facilities"), inputs.facilities.el));
    } else extra.replaceChildren();
  }

  const roles = h("div", { class: "rolecards", role: "radiogroup", "aria-label": "Your role" },
    Object.entries(ROLE_INFO).map(([k, [iconPath, t, d]]) =>
      h("label", { class: "setup-role-card" },
        h("input", { type: "radio", name: "role", value: k, checked: k === role, onchange: () => { role = k; drawExtra(); } }),
        h("span", { class: "setup-role-ico" }, svgIcon(iconPath, 18)),
        h("span", { class: "setup-role-text" },
          h("strong", {}, t),
          h("span", { class: "hint" }, d)))));

  const submit = h("button", { type: "submit", class: "btn primary auth-submit" }, "Finish setup");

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

  return h("div", { class: "setup-wrap" },
    h("div", { class: "auth-topbar setup-topbar" },
      h("span", { class: "brand" }, "Jeevan", h("b", {}, "Risk"), " OS"),
      h("div", { class: "row", style: "gap:8px" },
        makeThemeToggle(),
        h("button", { type: "button", class: "btn ghost sm", onclick: logout }, "Sign out"))),
    h("div", { class: "panel setup-card hero-anim hero-anim-1" },
      h("div", { class: "auth-head" },
        h("h1", { class: "auth-heading" }, "Set up your account"),
        h("p", { class: "auth-sub muted" }, "Choose how you will use JeevanRisk OS. Your role cannot be changed later without an administrator.")),
      h("form", { class: "auth-form", onsubmit: send },
        h("fieldset", { class: "setup-role-fieldset" },
          h("legend", { class: "legend", style: "margin-bottom:8px" }, "Choose your role"),
          roles),
        h("div", { class: "grid2" },
          field("Your name", name),
          field("Phone number", phone, "Used only during an active emergency.")),
        extra,
        err,
        submit)));
}
