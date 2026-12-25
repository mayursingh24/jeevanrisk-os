import { api } from "../api.js";
import { createHero3D } from "../hero3d.js";
import { app } from "../state.js";
import { h, run, svgIcon } from "../ui.js";

function animatedBeamNetwork() {
  const mkNode = (iconPath, label, cls = "") => h("div", { class: "jr-beam-col" },
    h("div", { class: "jr-beam-node " + cls, title: label }, svgIcon(iconPath, cls.includes("hub") ? 26 : 20)),
    h("span", { class: "jr-beam-label" }, label));

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 640 240");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "jr-beam-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <linearGradient id="jrBeamGradL" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0F4C81" stop-opacity="0"/>
        <stop offset="50%" stop-color="#0F4C81" stop-opacity="1"/>
        <stop offset="100%" stop-color="#DC2626" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="jrBeamGradR" x1="100%" y1="0%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#16A34A" stop-opacity="0"/>
        <stop offset="50%" stop-color="#0F4C81" stop-opacity="1"/>
        <stop offset="100%" stop-color="#16A34A" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <path class="jr-beam-base" d="M 88 42 Q 204 42 320 120"/>
    <path class="jr-beam-base" d="M 88 120 L 320 120"/>
    <path class="jr-beam-base" d="M 88 198 Q 204 198 320 120"/>
    <path class="jr-beam-base" d="M 552 42 Q 436 42 320 120"/>
    <path class="jr-beam-base" d="M 552 120 L 320 120"/>
    <path class="jr-beam-base" d="M 552 198 Q 436 198 320 120"/>
    <path class="jr-beam-pulse" stroke="url(#jrBeamGradL)" style="animation-delay:0s" d="M 88 42 Q 204 42 320 120"/>
    <path class="jr-beam-pulse" stroke="url(#jrBeamGradL)" style="animation-delay:-0.9s" d="M 88 120 L 320 120"/>
    <path class="jr-beam-pulse" stroke="url(#jrBeamGradL)" style="animation-delay:-1.7s" d="M 88 198 Q 204 198 320 120"/>
    <path class="jr-beam-pulse rev" stroke="url(#jrBeamGradR)" style="animation-delay:-0.4s" d="M 552 42 Q 436 42 320 120"/>
    <path class="jr-beam-pulse rev" stroke="url(#jrBeamGradR)" style="animation-delay:-1.2s" d="M 552 120 L 320 120"/>
    <path class="jr-beam-pulse rev" stroke="url(#jrBeamGradR)" style="animation-delay:-2.1s" d="M 552 198 Q 436 198 320 120"/>
  `;

  return h("section", { class: "landing-section" },
    h("div", { class: "panel jr-beam-wrap" },
      h("div", { style: "text-align:center;margin-bottom:14px" },
        h("h2", { style: "margin:0;font-size:20px" }, "One Real-Time Dispatch Hub"),
        h("p", { class: "muted small", style: "margin:4px 0 0" }, "SOS, live GPS, ambulance dispatch, OSRM routing, ER handover, and discharge receipts synced live.")),
      h("div", { class: "jr-beam-stage" },
        svg,
        h("div", { class: "jr-beam-grid" },
          h("div", { class: "jr-beam-edge" },
            mkNode("M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72", "Patient SOS", "sos"),
            mkNode("M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "Live GPS"),
            mkNode("M1 3h15v13H1z M16 8h4l3 3v5h-7V8z M5.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M18.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "Ambulance")),
          h("div", { class: "jr-beam-center" },
            mkNode("M22 12h-4l-3 9L9 3l-3 9H2", "JeevanRisk OS", "hub")),
          h("div", { class: "jr-beam-edge" },
            mkNode("M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-4h6v4 M12 7v4 M10 9h4", "Hospital ER", "hosp"),
            mkNode("M12 2L2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5", "OSRM Route"),
            mkNode("M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5", "Receipt"))))));
}

export function renderLanding(onAuthOpen) {
  const q = h("input", {
    type: "text",
    maxlength: 500,
    placeholder: "e.g., How to stop heavy bleeding while waiting for 112?",
    "aria-label": "Emergency guidance question",
  });
  const out = h("div", {});
  const err = h("p", { class: "error", role: "alert", style: "margin:0" });
  const askBtn = h("button", { type: "submit", class: "btn primary" }, "Ask guidance");

  const themeIcon = h("span", { style: "display:inline-flex" });
  const syncThemeIcon = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    themeIcon.replaceChildren(svgIcon(
      isDark
        ? "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"
        : "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
      16,
    ));
    themeBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  };
  const themeBtn = h("button", {
    type: "button",
    class: "btn ghost sm",
    onclick: () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("jr_theme", next);
      syncThemeIcon();
    },
  }, themeIcon);
  syncThemeIcon();

  async function ask(ev) {
    ev?.preventDefault?.();
    if (!q.value.trim()) {
      err.textContent = "Enter a first-aid or 112 process question first.";
      q.focus();
      return;
    }
    const prevLabel = askBtn.textContent;
    askBtn.textContent = "Checking...";
    const r = await run(askBtn, () => api("/ai/assistant", { method: "POST", body: { question: q.value.trim() } }), null, err);
    askBtn.textContent = prevLabel;
    if (r) {
      out.replaceChildren(h("div", { class: "guidance-answer" },
        h("p", {}, r.answer),
        h("p", { class: "hint" }, r.notice)));
    }
  }

  const quickPrompts = [
    "Heavy bleeding steps",
    "Adult CPR basics",
    "Choking first aid",
    "How 112 dispatch works",
  ];

  return h("div", { class: "landing" },
    h("div", { class: "landing-frame" },
      h("header", { class: "landing-head" },
        h("div", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
        h("div", { class: "row" },
          themeBtn,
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
    animatedBeamNetwork(),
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
    app.cfg?.aiEnabled ? h("section", { class: "panel guidance-card" },
      h("div", { class: "guidance-head" },
        h("div", {},
          h("h2", {}, "Emergency Guidance"),
          h("p", { class: "muted small" }, "General first-aid and 112 process guidance only. Always call 112 in immediate danger.")),
        h("span", { class: "tag" }, "AI Assistant")),
      h("div", { class: "guidance-chips", "aria-label": "Quick questions" },
        quickPrompts.map((prompt) => h("button", {
          type: "button",
          class: "guidance-chip",
          onclick: () => {
            q.value = prompt;
            err.textContent = "";
            ask();
          },
        }, prompt))),
      h("form", { class: "guidance-form", onsubmit: ask }, q, askBtn),
      err,
      out) : null,
    h("footer", { class: "landing-footer" },
      h("span", {}, "JeevanRisk OS — Emergency response & hospital coordination."),
      h("span", {}, "For immediate life-threatening emergencies, dial 112 first.")));
}
