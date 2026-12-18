import { api } from "../api.js";
import { createHero3D } from "../hero3d.js";
import { app } from "../state.js";
import { field, h, run } from "../ui.js";

export function renderLanding(onAuthOpen) {
  const q = h("input", { type: "text", maxlength: 500, placeholder: "Ask about 112 or first-aid steps" });
  const out = h("div", {});
  const err = h("p", { class: "error", role: "alert" });
  const askBtn = h("button", { type: "submit", class: "btn primary" }, "Ask");

  async function ask(ev) {
    ev.preventDefault();
    if (!q.value.trim()) return;
    const r = await run(askBtn, () => api("/ai/assistant", { method: "POST", body: { question: q.value.trim() } }), null, err);
    if (r) {
      out.replaceChildren(h("div", { class: "panel mt-12" },
        h("p", {}, r.answer),
        h("p", { class: "hint" }, r.notice)));
    }
  }

  return h("div", { class: "landing" },
    h("div", { class: "landing-frame" },
      h("header", { class: "landing-head" },
        h("div", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
        h("div", { class: "row" },
          h("a", {
            href: "#signin",
            class: "btn ghost sm",
            onclick: (ev) => { ev.preventDefault(); onAuthOpen("in"); },
          }, "Sign in"),
          h("button", { type: "button", class: "btn primary sm", onclick: () => onAuthOpen("up") }, "Register"))),
      h("div", { class: "hero-grid" },
        h("div", { class: "hero-copy" },
          h("h1", { class: "hero-title" }, "112 ambulance dispatch and hospital handover"),
          h("p", { class: "hero-sub" }, "Send a GPS SOS alert, dispatch the nearest available ambulance, track both live on the road, and confirm hospital beds before arrival."),
          h("div", { class: "row" },
            h("button", { type: "button", class: "btn primary", onclick: () => onAuthOpen("in") }, "Open SOS & Dispatch"),
            h("button", { type: "button", class: "btn", onclick: () => onAuthOpen("up") }, "Create Account")),
          h("div", { class: "hero-meta" },
            h("span", {}, "Call 112 in immediate danger"),
            h("span", {}, "Shortest road route in-app"),
            h("span", {}, "Verified bed counts only"))),
        createHero3D())),
    h("section", { class: "landing-section" },
      h("div", { class: "role-strip" },
        [
          ["Reporter", "Send 112 SOS with GPS, follow live arrival, or cancel if safe."],
          ["Volunteer", "Receive nearby alerts and log scene condition updates."],
          ["Ambulance", "Accept calls, stream live GPS, record vitals, and send ER handovers."],
          ["Hospital", "Publish live bed & ICU counts and accept incoming patients."],
        ].map(([title, desc]) => h("div", { class: "role-item" },
          h("h3", {}, title),
          h("p", {}, desc))))),
    app.cfg?.aiEnabled ? h("section", { class: "panel" },
      h("h2", {}, "Emergency Guidance"),
      h("p", { class: "muted small" }, "General first-aid and 112 process guidance only."),
      h("form", { onsubmit: ask }, field("Question", q), err, askBtn),
      out) : null);
}
