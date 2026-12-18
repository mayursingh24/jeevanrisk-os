import { api } from "../api.js";
import { app } from "../state.js";
import { field, h, infiniteSlider, run } from "../ui.js";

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

  const flipCard = h("div", {
    class: "flip-card",
    role: "button",
    tabindex: "0",
    "aria-label": "Sample 112 dispatch card, click to flip",
  });
  const toggleFlip = () => flipCard.classList.toggle("flipped");
  flipCard.addEventListener("click", toggleFlip);
  flipCard.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleFlip(); }
  });

  flipCard.append(
    h("div", { class: "flip-inner" },
      h("div", { class: "dispatch-preview flip-face flip-front" },
        h("div", { class: "dp-media-full" },
          h("img", {
            src: "/static/img/hero-dispatch-3d.jpg?v=2",
            alt: "3D emergency beacon and GPS route diorama",
            loading: "eager",
          })),
        h("div", { class: "dp-foot small" },
          h("span", { class: "num dp-id" }, "SOS #JR-112"),
          h("span", { class: "muted" }, "Tap to flip"))),
      h("div", { class: "dispatch-preview flip-face flip-back" },
        h("div", { class: "dp-head" },
          h("span", { class: "num dp-id" }, "SOS #JR-112"),
          h("span", { class: "sev sev-critical" }, "Critical")),
        h("div", { class: "dp-route" },
          h("div", { class: "dp-node" },
            h("span", { class: "dp-dot inc" }),
            h("div", {},
              h("div", { class: "dp-label" }, "Patient location"),
              h("div", { class: "small muted num" }, "26.8467, 80.9462 · GPS locked"))),
          h("div", { class: "dp-line" }),
          h("div", { class: "dp-node" },
            h("span", { class: "dp-dot amb" }),
            h("div", {},
              h("div", { class: "dp-label" }, "Ambulance Alpha-1"),
              h("div", { class: "small muted num" }, "2.4 km away · ~6 min road route"))),
          h("div", { class: "dp-line" }),
          h("div", { class: "dp-node" },
            h("span", { class: "dp-dot hosp" }),
            h("div", {},
              h("div", { class: "dp-label" }, "Receiving ER"),
              h("div", { class: "small muted num" }, "14 beds free · 3 ICU available")))),
        h("div", { class: "dp-foot small muted" },
          h("span", {}, "Live tracking & ER handover"),
          h("span", {}, "Tap to flip back")))));

  const productPreview = h("div", { class: "glow-wrap" },
    h("div", { class: "glow-bg", "aria-hidden": "true" }),
    flipCard);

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
        productPreview)),
    h("section", { class: "landing-section" },
      infiniteSlider({
        gap: 24,
        reverse: true,
        items: [
          { label: "112 Rapid SOS", iconPath: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" },
          { label: "Live Dual GPS", iconPath: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" },
          { label: "Shortest Road Route", iconPath: "M3 17l6-6 4 4 8-8 M17 7h4v4" },
          { label: "Hospital Bed Sync", iconPath: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" },
          { label: "Paramedic Vitals", iconPath: "M22 12h-4l-3 9L9 3l-3 9H2" },
          { label: "ER Handover", iconPath: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
          { label: "Volunteer Radius", iconPath: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
        ],
      })),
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
