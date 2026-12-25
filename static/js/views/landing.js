import { api } from "../api.js";
import { createHero3D } from "../hero3d.js";
import {
  attachMagnetic,
  attachScrollProgress,
  initSpotlight,
  observeInView,
  textEffectWords,
  transitionPanelSwap,
} from "../motion.js";
import { app } from "../state.js";
import { h, run, svgIcon } from "../ui.js";

const ICONS = {
  sos: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  pin: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  truck: "M1 3h15v13H1z M16 8h4l3 3v5h-7V8z M5.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M18.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  pulse: "M22 12h-4l-3 9L9 3l-3 9H2",
  hosp: "M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-4h6v4 M12 7v4 M10 9h4",
  route: "M12 2L2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5",
  receipt: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5",
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  sun: "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  arrowRight: "M5 12h14 M13 5l7 7-7 7",
};

const DISPATCH_STAGES = [
  {
    key: "reported",
    label: "Reported",
    summary: "Reporter sends category, severity, and GPS coordinates. Nearby volunteers and eligible ambulances are alerted immediately.",
    actor: "Reporter & Server",
    guarantee: "Auto-expires stale unassigned broadcasts cleanly after timeout.",
  },
  {
    key: "dispatched",
    label: "Ambulance Assigned",
    summary: "The nearest available ambulance accepts the broadcast (first accept wins atomically) and begins streaming live GPS to the board.",
    actor: "Fleet Operator",
    guarantee: "Prevents double-assignment with server-side race protection.",
  },
  {
    key: "on_scene",
    label: "On Scene",
    summary: "Crew arrives at the incident pin, logs patient assessment vitals, and prepares for safe transport with paramedic checklist support.",
    actor: "Paramedic / Volunteer",
    guarantee: "Structured vitals stay attached to the emergency record.",
  },
  {
    key: "transporting",
    label: "Transporting",
    summary: "Hospital destination pin unlocks on the shared map once pickup is confirmed. Shortest road route guides the ambulance to the ER.",
    actor: "Ambulance & Hospital",
    guarantee: "Diverting or full hospitals are excluded before routing.",
  },
  {
    key: "handed_over",
    label: "Handed Over",
    summary: "ER staff review incoming patient vitals, confirm bed readiness, and formally accept handover before the unit returns to service.",
    actor: "Hospital ER",
    guarantee: "Live bed & ICU counts reflect verified hospital status only.",
  },
  {
    key: "completed",
    label: "Completed",
    summary: "Case closes across all role histories with a full event timeline and an itemized printable discharge receipt.",
    actor: "All Roles",
    guarantee: "Immutable audit trail stored in server-controlled Firestore.",
  },
];

function animatedBeamNetwork() {
  const mkNode = (iconPath, label, cls = "") => h("div", { class: "jr-beam-col" },
    h("div", { class: "jr-beam-node " + cls, title: label }, svgIcon(iconPath, cls.includes("hub") ? 24 : 18)),
    h("span", { class: "jr-beam-label" }, label));

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 640 240");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "jr-beam-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <linearGradient id="jrBeamGradL" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0"/>
        <stop offset="50%" stop-color="#0EA5E9" stop-opacity="1"/>
        <stop offset="100%" stop-color="#DC2626" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="jrBeamGradR" x1="100%" y1="0%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#16A34A" stop-opacity="0"/>
        <stop offset="50%" stop-color="#0EA5E9" stop-opacity="1"/>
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

  return h("section", { class: "landing-section", "data-mp-inview": "" },
    h("div", { class: "panel jr-beam-wrap" },
      h("div", { class: "section-head-center" },
        h("h2", {}, "One real-time dispatch hub"),
        h("p", { class: "muted" }, "SOS alerts, live GPS, ambulance dispatch, road routing, ER handover, and discharge receipts synced onto one board.")),
      h("div", { class: "jr-beam-stage" },
        svg,
        h("div", { class: "jr-beam-grid" },
          h("div", { class: "jr-beam-edge" },
            mkNode(ICONS.sos, "Patient SOS", "sos"),
            mkNode(ICONS.pin, "Live GPS"),
            mkNode(ICONS.truck, "Ambulance")),
          h("div", { class: "jr-beam-center" },
            mkNode(ICONS.pulse, "JeevanRisk OS", "hub")),
          h("div", { class: "jr-beam-edge" },
            mkNode(ICONS.hosp, "Hospital ER", "hosp"),
            mkNode(ICONS.route, "OSRM Route"),
            mkNode(ICONS.receipt, "Receipt"))))));
}

function dispatchWorkflowSection() {
  let activeIdx = 0;
  const stageBtns = [];
  const slidingPill = h("span", { class: "flow-sliding-pill", "aria-hidden": "true" });
  const progressFill = h("div", { class: "flow-progress-fill" });
  const stageDetail = h("div", { class: "flow-detail", role: "tabpanel" });

  function syncSlidingPill() {
    const activeBtn = stageBtns[activeIdx];
    if (!activeBtn) return;
    slidingPill.style.width = `${activeBtn.offsetWidth}px`;
    slidingPill.style.height = `${activeBtn.offsetHeight}px`;
    slidingPill.style.transform = `translate3d(${activeBtn.offsetLeft}px, ${activeBtn.offsetTop}px, 0)`;
  }

  function selectStage(idx, focusTab = false) {
    activeIdx = (idx + DISPATCH_STAGES.length) % DISPATCH_STAGES.length;
    const s = DISPATCH_STAGES[activeIdx];
    stageBtns.forEach((b, i) => {
      const active = i === activeIdx;
      b.setAttribute("aria-selected", String(active));
      b.setAttribute("tabindex", active ? "0" : "-1");
      b.classList.toggle("is-past", i < activeIdx);
    });
    if (focusTab) stageBtns[activeIdx].focus();
    const pct = (activeIdx / (DISPATCH_STAGES.length - 1)) * 100;
    progressFill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
    requestAnimationFrame(syncSlidingPill);
    const buildContent = () => [
      h("div", { class: "flow-detail-top" },
        h("h3", {}, `${activeIdx + 1}. ${s.label}`),
        h("span", { class: "tag" }, s.actor)),
      h("p", { class: "flow-detail-summary" }, s.summary),
      h("p", { class: "flow-detail-note" },
        svgIcon(ICONS.shield, 15),
        h("span", {}, s.guarantee)),
    ];
    transitionPanelSwap(stageDetail, buildContent);
  }

  DISPATCH_STAGES.forEach((s, i) => {
    const btn = h("button", {
      type: "button",
      role: "tab",
      class: "flow-step-btn",
      "aria-selected": String(i === activeIdx),
      tabindex: i === activeIdx ? "0" : "-1",
      onclick: () => selectStage(i),
      onkeydown: (ev) => {
        if (ev.key === "ArrowRight") { ev.preventDefault(); selectStage(i + 1, true); }
        else if (ev.key === "ArrowLeft") { ev.preventDefault(); selectStage(i - 1, true); }
        else if (ev.key === "Home") { ev.preventDefault(); selectStage(0, true); }
        else if (ev.key === "End") { ev.preventDefault(); selectStage(DISPATCH_STAGES.length - 1, true); }
      },
    },
    h("span", { class: "flow-step-num num" }, String(i + 1)),
    h("span", { class: "flow-step-label" }, s.label));
    stageBtns.push(btn);
  });

  selectStage(0);
  const flowStepsWrap = h("div", { class: "flow-steps", role: "tablist", "aria-label": "Dispatch stages" }, slidingPill, stageBtns);
  const flowCard = h("div", { class: "panel flow-card" },
    h("div", { class: "flow-progress-track", "aria-hidden": "true" }, progressFill),
    flowStepsWrap,
    stageDetail);
  initSpotlight(flowCard);
  const onResize = () => {
    if (!flowStepsWrap.isConnected) { window.removeEventListener("resize", onResize); return; }
    syncSlidingPill();
  };
  window.addEventListener("resize", onResize, { passive: true });
  requestAnimationFrame(syncSlidingPill);

  return h("section", { class: "landing-section", id: "workflow", "data-mp-inview": "" },
    h("div", { class: "section-head" },
      h("h2", {}, "How a 112 dispatch unfolds"),
      h("p", { class: "muted" }, "Every emergency follows six tracked stages visible in real time to the roles involved.")),
    flowCard);
}

export function renderLanding(onAuthOpen) {
  const q = h("input", {
    type: "text",
    maxlength: 500,
    placeholder: "Ask a first-aid or 112 question",
    "aria-label": "Emergency guidance question",
  });
  const out = h("div", {});
  const err = h("p", { class: "error", role: "alert", style: "margin:0" });
  const askBtn = h("button", { type: "submit", class: "btn primary" }, "Ask guidance");
  const promptBtns = [];

  const themeIcon = h("span", { style: "display:inline-flex" });
  const syncThemeIcon = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    themeIcon.replaceChildren(svgIcon(isDark ? ICONS.sun : ICONS.moon, 16));
    themeBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  };
  const themeBtn = h("button", {
    type: "button",
    class: "btn ghost sm icon-btn",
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

  const jump = (id) => (ev) => {
    ev.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const quickPrompts = [
    "Heavy bleeding steps",
    "Adult CPR basics",
    "Choking first aid",
    "How 112 dispatch works",
  ];

  const roles = [
    [ICONS.sos, "Reporter", "Send 112 SOS with GPS, follow live arrival, or cancel if safe."],
    [ICONS.users, "Volunteer", "Receive nearby alerts and log scene condition updates."],
    [ICONS.truck, "Ambulance", "Accept calls, stream live GPS, record vitals, and send ER handovers."],
    [ICONS.hosp, "Hospital", "Publish live bed & ICU counts and accept incoming patients."],
  ];

  const scrollBar = h("span", { class: "mp-scroll-bar", "aria-hidden": "true" });
  const heroTitle = textEffectWords(h("h1", { class: "hero-title" }), "112 ambulance dispatch and hospital handover", 40);
  const heroPrimaryBtn = h("button", { type: "button", class: "btn primary btn-lg btn-sheen", onclick: () => onAuthOpen("in") }, "Open SOS & Dispatch", svgIcon(ICONS.arrowRight, 16));
  attachMagnetic(heroPrimaryBtn, 4);

  const bentoRoles = [
    {
      cls: "bento-wide",
      icon: ICONS.sos,
      title: "Reporter",
      desc: "Send 112 SOS with GPS, follow live arrival, or cancel if safe.",
      preview: h("div", { class: "bento-preview" },
        h("span", { class: "bento-chip live" }, h("span", { class: "live-dot", "aria-hidden": "true" }), "GPS locked"),
        h("span", { class: "bento-sep", "aria-hidden": "true" }),
        h("span", { class: "bento-chip num" }, "ETA 4 min"),
        h("span", { class: "bento-sep", "aria-hidden": "true" }),
        h("span", { class: "bento-chip ok" }, "ER notified")),
    },
    {
      cls: "bento-narrow",
      icon: ICONS.users,
      title: "Volunteer",
      desc: "Receive nearby alerts and log scene condition updates.",
      preview: h("div", { class: "bento-preview" },
        h("span", { class: "bento-chip" }, "Nearby scene alert")),
    },
    {
      cls: "bento-narrow",
      icon: ICONS.truck,
      title: "Ambulance",
      desc: "Accept calls, stream live GPS, record vitals, and send ER handovers.",
      preview: h("div", { class: "bento-preview" },
        h("span", { class: "bento-chip vital num" }, "Unit Alpha-1 · En route")),
    },
    {
      cls: "bento-wide",
      icon: ICONS.hosp,
      title: "Hospital",
      desc: "Publish live bed & ICU counts and accept incoming patients.",
      preview: h("div", { class: "bento-preview" },
        h("span", { class: "bento-chip ok" }, "ER Open"),
        h("span", { class: "bento-chip num" }, "Sample: 6 Beds"),
        h("span", { class: "bento-chip num" }, "2 ICU ready")),
    },
  ];

  const roleCards = bentoRoles.map((r) => {
    const card = h("div", { class: "bento-card " + r.cls },
      h("div", { class: "bento-card-head" },
        h("div", { class: "role-icon" }, svgIcon(r.icon, 18)),
        h("h3", {}, r.title)),
      h("p", {}, r.desc),
      r.preview);
    initSpotlight(card);
    return card;
  });

  const guidanceSection = app.cfg?.aiEnabled ? h("section", { class: "panel guidance-card landing-section", id: "guidance", "data-mp-inview": "" },
    h("div", { class: "guidance-head" },
      h("div", {},
        h("h2", {}, "Emergency Guidance"),
        h("p", { class: "muted small" }, "General first-aid and 112 process guidance only. Always call 112 in immediate danger.")),
      h("span", { class: "tag" }, "AI Assistant")),
    h("div", { class: "guidance-chips", "aria-label": "Quick questions" },
      quickPrompts.map((prompt) => {
        const chip = h("button", {
          type: "button",
          class: "guidance-chip",
          "aria-pressed": "false",
          onclick: () => {
            q.value = prompt;
            err.textContent = "";
            promptBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === chip)));
            ask();
          },
        }, prompt);
        promptBtns.push(chip);
        return chip;
      })),
    h("form", { class: "guidance-form", onsubmit: ask },
      h("div", { class: "mp-border-trail" }, q),
      askBtn),
    err,
    out) : null;
  if (guidanceSection) initSpotlight(guidanceSection);

  const ctaSection = h("section", { class: "panel landing-cta", "data-mp-inview": "" },
    h("div", { class: "landing-cta-copy" },
      h("h2", {}, "Open the live dispatch board"),
      h("p", { class: "muted" }, "Sign in to send an SOS, respond as an ambulance crew, or publish live hospital bed availability.")),
    h("div", { class: "row landing-cta-actions" },
      h("button", { type: "button", class: "btn primary btn-lg btn-sheen", onclick: () => onAuthOpen("in") }, "Sign in", svgIcon(ICONS.arrowRight, 16)),
      h("button", { type: "button", class: "btn btn-lg", onclick: () => onAuthOpen("up") }, "Create Account")));
  initSpotlight(ctaSection);

  const shell = h("div", { class: "landing-shell" },
    h("header", { class: "landing-nav-wrap" },
      h("div", { class: "landing-nav" },
        h("a", {
          href: "#top",
          class: "brand landing-brand-link",
          onclick: (ev) => { ev.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); },
        }, "Jeevan", h("b", {}, "Risk")),
        h("nav", { class: "landing-links", "aria-label": "Page sections" },
          h("a", { href: "#workflow", onclick: jump("workflow") }, "Workflow"),
          h("a", { href: "#roles", onclick: jump("roles") }, "Roles"),
          app.cfg?.aiEnabled ? h("a", { href: "#guidance", onclick: jump("guidance") }, "Guidance") : null),
        h("div", { class: "row landing-nav-actions" },
          themeBtn,
          h("a", {
            href: "#signin",
            class: "btn ghost sm",
            onclick: (ev) => { ev.preventDefault(); onAuthOpen("in"); },
          }, "Sign in"),
          h("button", { type: "button", class: "btn primary sm", onclick: () => onAuthOpen("up") }, "Register"))),
      scrollBar),

    h("div", { class: "landing", id: "top" },
      h("section", { class: "hero-section" },
        h("div", { class: "hero-dot-bg", "aria-hidden": "true" }),
        h("div", { class: "hero-grid" },
          h("div", { class: "hero-copy" },
            heroTitle,
            h("p", { class: "hero-sub hero-anim hero-anim-2" }, "Send a GPS SOS alert, dispatch the nearest available ambulance, track both live on the road, and confirm hospital beds before arrival."),
            h("div", { class: "row hero-actions hero-anim hero-anim-3" },
              heroPrimaryBtn,
              h("button", { type: "button", class: "btn btn-lg", onclick: () => onAuthOpen("up") }, "Create Account")),
            h("div", { class: "hero-meta hero-anim hero-anim-4" },
              h("span", { class: "hero-live-item" }, h("span", { class: "live-dot", "aria-hidden": "true" }), "Live coordination workflow"),
              h("span", {}, "Shortest road route in-app"),
              h("span", {}, "Verified bed counts only"))),
          h("div", { class: "hero-visual hero-anim hero-anim-3" }, createHero3D()))),

      animatedBeamNetwork(),
      dispatchWorkflowSection(),

      h("section", { class: "landing-section", id: "roles", "data-mp-inview": "" },
        h("div", { class: "section-head" },
          h("h2", {}, "Four roles, one shared board"),
          h("p", { class: "muted" }, "Each responder gets a focused workspace synced to the exact same emergency state.")),
        h("div", { class: "bento-grid" }, roleCards)),

      guidanceSection,
      ctaSection,

      h("footer", { class: "landing-footer" },
        h("div", { class: "footer-brand" },
          h("span", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
          h("span", { class: "muted" }, "Emergency response & hospital coordination.")),
        h("div", { class: "footer-meta" },
          h("a", { href: "#workflow", onclick: jump("workflow") }, "Workflow"),
          h("a", { href: "#roles", onclick: jump("roles") }, "Roles"),
          app.cfg?.aiEnabled ? h("a", { href: "#guidance", onclick: jump("guidance") }, "Guidance") : null,
          h("span", { class: "footer-112" }, "Dial 112 in immediate danger")))));

  requestAnimationFrame(() => {
    attachScrollProgress(scrollBar);
    observeInView(shell);
  });
  return shell;
}
