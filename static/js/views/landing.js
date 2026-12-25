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
  sun: "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  arrowRight: "M5 12h14 M13 5l7 7-7 7",
  play: "M5 3l14 9-14 9V3z",
  pause: "M6 4h4v16H6z M14 4h4v16h-4z",
  bolt: "M13 2L3 14h9l-1 8 10-12h-9l1-8z",
};

const HUB_NODES = [
  { id: "sos", side: "left", icon: ICONS.sos, label: "Patient SOS", cls: "pin-sos", detail: "Reporter sends category, severity, and verified GPS coordinates in one tap." },
  { id: "gps", side: "left", icon: ICONS.pin, label: "Live GPS", cls: "", detail: "Continuous coordinate sync updates the shared incident map for active responders." },
  { id: "amb", side: "left", icon: ICONS.truck, label: "Ambulance", cls: "", detail: "First eligible unit to accept locks the case atomically — zero double dispatch." },
  { id: "er", side: "right", icon: ICONS.hosp, label: "Hospital ER", cls: "hosp", detail: "Accepting hospitals publish live bed & ICU status and confirm patient handover." },
  { id: "osrm", side: "right", icon: ICONS.route, label: "OSRM Route", cls: "", detail: "Shortest road path guides the ambulance from scene pickup to the ER entrance." },
  { id: "rcpt", side: "right", icon: ICONS.receipt, label: "Receipt", cls: "", detail: "Completed cases close with an itemized, printable discharge & ambulance receipt." },
];

const DISPATCH_STAGES = [
  {
    key: "reported",
    code: "01",
    label: "Reported",
    actor: "Reporter & Server",
    statusText: "SOS broadcast live",
    progress: 0.08,
    summary: "Reporter sends category, severity, and GPS coordinates. Nearby volunteers and eligible ambulances are alerted immediately.",
    eventLog: "POST /api/emergencies → broadcast queued to eligible units",
    guarantee: "Stale unassigned broadcasts auto-expire cleanly after timeout.",
  },
  {
    key: "dispatched",
    code: "02",
    label: "Ambulance Assigned",
    actor: "Fleet Operator",
    statusText: "Unit locked · En route",
    progress: 0.28,
    summary: "The nearest available ambulance accepts atomically and starts streaming live GPS toward the incident marker.",
    eventLog: "ASSIGNED → EN_ROUTE · live GPS telemetry connected",
    guarantee: "Server-side race lock prevents double-assignment.",
  },
  {
    key: "on_scene",
    code: "03",
    label: "On Scene",
    actor: "Paramedic / Volunteer",
    statusText: "Vitals being recorded",
    progress: 0.5,
    summary: "Crew reaches the scene, records patient assessment vitals, and prepares safe transport with the paramedic checklist.",
    eventLog: "ON_SCENE → vitals saved · preparing handover packet",
    guarantee: "Structured vitals remain attached to the case record.",
  },
  {
    key: "transporting",
    code: "04",
    label: "Transporting",
    actor: "Ambulance & Hospital",
    statusText: "Heading to ER",
    progress: 0.72,
    summary: "Hospital destination pin unlocks once pickup is confirmed. OSRM road route guides the ambulance straight to the ER.",
    eventLog: "PATIENT_PICKED_UP → destination ER pin unlocked on map",
    guarantee: "Diverting or full hospitals are excluded before routing.",
  },
  {
    key: "handed_over",
    code: "05",
    label: "Handed Over",
    actor: "Hospital ER",
    statusText: "ER handover accepted",
    progress: 0.88,
    summary: "ER staff review incoming vitals, confirm bed readiness, and accept handover before releasing the ambulance unit.",
    eventLog: "HANDOVER_ACCEPTED → ER bed assigned · unit clearing",
    guarantee: "Live bed & ICU counts reflect verified hospital status only.",
  },
  {
    key: "completed",
    code: "06",
    label: "Completed",
    actor: "All Roles",
    statusText: "Case closed & receipted",
    progress: 1.0,
    summary: "Case closes across all role histories with a complete event timeline and an itemized printable discharge receipt.",
    eventLog: "COMPLETED → timeline archived · receipt generated",
    guarantee: "Read-only client Firestore rules protect every record.",
  },
];

function interactiveDispatchHub() {
  let activeId = "sos";
  const nodeEls = new Map();
  const pathEls = new Map();
  const infoTitle = h("strong", {}, "Patient SOS");
  const infoBody = h("span", {}, HUB_NODES[0].detail);
  const infoBar = h("div", { class: "hub-info-bar" },
    h("span", { class: "live-dot", "aria-hidden": "true" }),
    infoTitle,
    h("span", { class: "hub-info-sep", "aria-hidden": "true" }),
    infoBody);

  function activate(id) {
    activeId = id;
    const node = HUB_NODES.find((n) => n.id === id) || HUB_NODES[0];
    nodeEls.forEach((el, k) => el.setAttribute("aria-pressed", String(k === id)));
    pathEls.forEach((el, k) => el.classList.toggle("active", k === id));
    infoTitle.textContent = node.label;
    infoBody.textContent = node.detail;
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 680 250");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "jr-beam-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <linearGradient id="jrBeamGradSky" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0"/>
        <stop offset="50%" stop-color="#38BDF8" stop-opacity="1"/>
        <stop offset="100%" stop-color="#EF4444" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="jrBeamGradEr" x1="100%" y1="0%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#10B981" stop-opacity="0"/>
        <stop offset="50%" stop-color="#38BDF8" stop-opacity="1"/>
        <stop offset="100%" stop-color="#10B981" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <path data-node="sos" class="jr-beam-base" d="M 92 42 Q 214 42 340 125"/>
    <path data-node="gps" class="jr-beam-base" d="M 92 125 L 340 125"/>
    <path data-node="amb" class="jr-beam-base" d="M 92 208 Q 214 208 340 125"/>
    <path data-node="er" class="jr-beam-base" d="M 588 42 Q 466 42 340 125"/>
    <path data-node="osrm" class="jr-beam-base" d="M 588 125 L 340 125"/>
    <path data-node="rcpt" class="jr-beam-base" d="M 588 208 Q 466 208 340 125"/>
    <path data-pulse="sos" class="jr-beam-pulse" stroke="url(#jrBeamGradSky)" style="animation-delay:0s" d="M 92 42 Q 214 42 340 125"/>
    <path data-pulse="gps" class="jr-beam-pulse" stroke="url(#jrBeamGradSky)" style="animation-delay:-0.9s" d="M 92 125 L 340 125"/>
    <path data-pulse="amb" class="jr-beam-pulse" stroke="url(#jrBeamGradSky)" style="animation-delay:-1.7s" d="M 92 208 Q 214 208 340 125"/>
    <path data-pulse="er" class="jr-beam-pulse rev" stroke="url(#jrBeamGradEr)" style="animation-delay:-0.4s" d="M 588 42 Q 466 42 340 125"/>
    <path data-pulse="osrm" class="jr-beam-pulse rev" stroke="url(#jrBeamGradEr)" style="animation-delay:-1.2s" d="M 588 125 L 340 125"/>
    <path data-pulse="rcpt" class="jr-beam-pulse rev" stroke="url(#jrBeamGradEr)" style="animation-delay:-2.1s" d="M 588 208 Q 466 208 340 125"/>
  `;
  svg.querySelectorAll("[data-node]").forEach((p) => pathEls.set(p.getAttribute("data-node"), p));

  const mkInteractiveNode = (n) => {
    const btn = h("button", {
      type: "button",
      class: "jr-beam-node interactive " + n.cls,
      "aria-pressed": String(n.id === activeId),
      title: n.label,
      onmouseenter: () => activate(n.id),
      onclick: () => activate(n.id),
      onfocus: () => activate(n.id),
    }, svgIcon(n.icon, 19));
    nodeEls.set(n.id, btn);
    return h("div", { class: "jr-beam-col" }, btn, h("span", { class: "jr-beam-label" }, n.label));
  };

  const card = h("div", { class: "panel hub-panel" },
    h("div", { class: "section-head-center" },
      h("h2", {}, "One real-time dispatch spine"),
      h("p", { class: "muted" }, "Hover or tap any node to inspect what syncs across the JeevanRisk OS core.")),
    h("div", { class: "jr-beam-stage" },
      svg,
      h("div", { class: "jr-beam-grid" },
        h("div", { class: "jr-beam-edge" }, HUB_NODES.filter((n) => n.side === "left").map(mkInteractiveNode)),
        h("div", { class: "jr-beam-center" },
          h("div", { class: "jr-beam-col" },
            h("div", { class: "jr-beam-node hub" }, svgIcon(ICONS.pulse, 26)),
            h("span", { class: "jr-beam-label hub-lbl" }, "JeevanRisk OS"))),
        h("div", { class: "jr-beam-edge" }, HUB_NODES.filter((n) => n.side === "right").map(mkInteractiveNode)))),
    infoBar);
  initSpotlight(card);
  activate("sos");

  return h("section", { class: "landing-section", id: "hub", "data-mp-inview": "", "data-gsap": "reveal" }, card);
}

function dispatchTimelineSection() {
  let activeIdx = 0;
  let playing = false;
  let playTimer = null;
  const stageBtns = [];
  const railFill = h("div", { class: "tl-rail-fill" });
  const playBtnIcon = h("span", { style: "display:inline-flex" }, svgIcon(ICONS.play, 13));
  const playBtnText = h("span", {}, "Play demo");
  const playBtn = h("button", {
    type: "button",
    class: "btn sm tl-play-btn",
    "aria-pressed": "false",
    onclick: () => togglePlay(),
  }, playBtnIcon, playBtnText);

  const consoleEl = h("div", { class: "tl-console", role: "tabpanel" });
  initSpotlight(consoleEl);

  function stopPlay() {
    playing = false;
    if (playTimer) clearInterval(playTimer);
    playTimer = null;
    playBtn.setAttribute("aria-pressed", "false");
    playBtnIcon.replaceChildren(svgIcon(ICONS.play, 13));
    playBtnText.textContent = "Play demo";
  }

  function togglePlay() {
    if (playing) { stopPlay(); return; }
    playing = true;
    playBtn.setAttribute("aria-pressed", "true");
    playBtnIcon.replaceChildren(svgIcon(ICONS.pause, 13));
    playBtnText.textContent = "Pause demo";
    playTimer = setInterval(() => {
      if (!consoleEl.isConnected) { stopPlay(); return; }
      selectStage((activeIdx + 1) % DISPATCH_STAGES.length);
    }, 2200);
  }

  function renderConsole(s, idx) {
    const ambPct = Math.round(s.progress * 100);
    return [
      h("div", { class: "tl-console-bar" },
        h("div", { class: "tl-console-id num" },
          h("span", { class: "live-dot", "aria-hidden": "true" }),
          `CASE JR-112 · STAGE ${s.code}/06`),
        h("span", { class: "tl-status-pill" }, s.statusText)),
      h("div", { class: "tl-console-main" },
        h("div", { class: "tl-console-head" },
          h("h3", {}, s.label),
          h("span", { class: "tag" }, s.actor)),
        h("p", { class: "tl-console-summary" }, s.summary),
        h("div", { class: "tl-route-sim", "aria-label": `Dispatch progress ${ambPct}%` },
          h("div", { class: "tl-route-labels num" },
            h("span", { class: "tl-lbl-sos" }, "SOS 112"),
            h("span", { class: "tl-lbl-amb" }, "AMBULANCE"),
            h("span", { class: "tl-lbl-er" }, "ER BED")),
          h("div", { class: "tl-route-track" },
            h("div", { class: "tl-route-fill", style: `transform:scaleX(${s.progress.toFixed(2)})` }),
            h("span", { class: "tl-route-pin pin-sos" }),
            h("span", { class: "tl-route-pin amb", style: `left:${ambPct}%` }),
            h("span", { class: "tl-route-pin er" })))),
      h("div", { class: "tl-console-log num" },
        h("span", { class: "tl-log-dot", "aria-hidden": "true" }),
        s.eventLog),
      h("div", { class: "tl-console-foot" },
        svgIcon(ICONS.shield, 15),
        h("span", {}, s.guarantee)),
    ];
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
    const frac = activeIdx / (DISPATCH_STAGES.length - 1);
    railFill.style.transform = `scaleY(${frac.toFixed(3)})`;
    transitionPanelSwap(consoleEl, () => renderConsole(s, activeIdx));
  }

  DISPATCH_STAGES.forEach((s, i) => {
    const btn = h("button", {
      type: "button",
      role: "tab",
      class: "tl-step-btn",
      "aria-selected": String(i === activeIdx),
      tabindex: i === activeIdx ? "0" : "-1",
      onclick: () => { stopPlay(); selectStage(i); },
      onkeydown: (ev) => {
        if (ev.key === "ArrowDown" || ev.key === "ArrowRight") { ev.preventDefault(); stopPlay(); selectStage(i + 1, true); }
        else if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") { ev.preventDefault(); stopPlay(); selectStage(i - 1, true); }
        else if (ev.key === "Home") { ev.preventDefault(); stopPlay(); selectStage(0, true); }
        else if (ev.key === "End") { ev.preventDefault(); stopPlay(); selectStage(DISPATCH_STAGES.length - 1, true); }
      },
    },
    h("span", { class: "tl-step-num num" }, s.code),
    h("span", { class: "tl-step-copy" },
      h("strong", {}, s.label),
      h("small", {}, s.actor)));
    stageBtns.push(btn);
  });

  selectStage(0);

  return h("section", { class: "landing-section", id: "workflow", "data-mp-inview": "", "data-gsap": "reveal" },
    h("div", { class: "tl-head-row" },
      h("div", { class: "section-head", style: "margin-bottom:0" },
        h("h2", {}, "Six stages from SOS to receipt"),
        h("p", { class: "muted" }, "Step through an emergency live — or press Play to watch the entire dispatch sequence unfold.")),
      playBtn),
    h("div", { class: "tl-grid" },
      h("div", { class: "tl-list", role: "tablist", "aria-label": "Dispatch stages" },
        h("div", { class: "tl-rail", "aria-hidden": "true" }, railFill),
        stageBtns),
      consoleEl));
}

function initGsapScroll(root) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const gsap = window.gsap;
  const ST = window.ScrollTrigger;
  if (!gsap || !ST) return;
  try {
    gsap.registerPlugin(ST);
    root.querySelectorAll('[data-gsap="reveal"]').forEach((el) => {
      gsap.fromTo(el,
        { y: 26, opacity: 0.25 },
        {
          y: 0,
          opacity: 1,
          duration: 0.72,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 86%", once: true },
        });
    });
  } catch {
    // Graceful fallback: CSS InView handles visibility
  }
}

export function renderLanding(onAuthOpen) {
  // Live telemetry DOM nodes updated directly from the 3D canvas
  const tCase = h("strong", { class: "num" }, "JR-112-A");
  const tSector = h("span", { class: "tel-sector" }, "Hazratganj Corridor");
  const tStage = h("span", { class: "tel-stage" }, "SOS locked");
  const tDist = h("strong", { class: "num" }, "3.8 km");
  const tEta = h("strong", { class: "num tel-eta" }, "07:17");

  const hero3d = createHero3D({
    onTelemetry: (d) => {
      tCase.textContent = d.caseId;
      tSector.textContent = d.sector;
      tStage.textContent = d.stage;
      tDist.textContent = `${d.distKm} km`;
      tEta.textContent = d.eta;
    },
  });

  const camBtns = ["3d", "top", "follow"].map((mode) => {
    const label = mode === "3d" ? "3D" : mode === "top" ? "Top" : "Follow";
    const btn = h("button", {
      type: "button",
      "aria-pressed": String(mode === "3d"),
      onclick: () => {
        camBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        hero3d.setMode(mode);
      },
    }, label);
    return btn;
  });

  const simSosBtn = h("button", {
    type: "button",
    class: "tel-sim-btn",
    onclick: () => hero3d.simulateSos(),
  }, svgIcon(ICONS.bolt, 13), "Simulate SOS");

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

  const scrollBar = h("span", { class: "mp-scroll-bar", "aria-hidden": "true" });
  const heroTitle = textEffectWords(h("h1", { class: "cmd-title" }), "Every second routed. Every bed confirmed.", 46);
  const heroPrimaryBtn = h("button", { type: "button", class: "btn cmd-btn-primary btn-lg btn-sheen", onclick: () => onAuthOpen("in") },
    h("span", { class: "cmd-sos-dot", "aria-hidden": "true" }),
    "Open SOS & Dispatch",
    svgIcon(ICONS.arrowRight, 16));
  attachMagnetic(heroPrimaryBtn, 5);

  const guidanceSection = app.cfg?.aiEnabled ? h("section", { class: "panel guidance-card landing-section", id: "guidance", "data-mp-inview": "", "data-gsap": "reveal" },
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

  const ctaBtn = h("button", { type: "button", class: "btn cmd-btn-primary btn-lg btn-sheen", onclick: () => onAuthOpen("in") },
    "Open live board", svgIcon(ICONS.arrowRight, 16));
  attachMagnetic(ctaBtn, 4);

  const ctaSection = h("section", { class: "cmd-cta-band landing-section", "data-mp-inview": "", "data-gsap": "reveal" },
    h("div", { class: "cmd-cta-copy" },
      h("h2", {}, "Ready when 112 is called"),
      h("p", {}, "Sign in to send a GPS SOS, dispatch an ambulance unit, or confirm live hospital ER capacity.")),
    h("div", { class: "row cmd-cta-actions" },
      ctaBtn,
      h("button", { type: "button", class: "btn cmd-btn-ghost btn-lg", onclick: () => onAuthOpen("up") }, "Create Account")));

  const shell = h("div", { class: "landing-shell cmd-landing" },
    h("header", { class: "landing-nav-wrap cmd-nav-wrap" },
      h("div", { class: "landing-nav" },
        h("a", {
          href: "#top",
          class: "brand landing-brand-link",
          onclick: (ev) => { ev.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); },
        }, "Jeevan", h("b", {}, "Risk")),
        h("nav", { class: "landing-links", "aria-label": "Page sections" },
          h("a", { href: "#hub", onclick: jump("hub") }, "Dispatch Hub"),
          h("a", { href: "#workflow", onclick: jump("workflow") }, "Workflow"),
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

    // FULL-BLEED CINEMATIC 3D HERO
    h("section", { class: "cmd-hero", id: "top" },
      hero3d.el,
      h("div", { class: "cmd-hero-inner" },
        h("div", { class: "cmd-hero-copy" },
          heroTitle,
          h("p", { class: "cmd-sub hero-anim hero-anim-2" },
            "Send a GPS SOS alert, dispatch the nearest available ambulance, track live road routes, and confirm hospital ER beds before arrival."),
          h("div", { class: "row cmd-actions hero-anim hero-anim-3" },
            heroPrimaryBtn,
            h("button", { type: "button", class: "btn cmd-btn-ghost btn-lg", onclick: () => onAuthOpen("up") }, "Create Account")),
          h("p", { class: "cmd-safety hero-anim hero-anim-4" },
            h("span", { class: "live-dot", "aria-hidden": "true" }),
            "Interactive dispatch simulation · Drag the city or click Simulate SOS · Dial 112 in immediate danger"))),
      // FLOATING LIVE TELEMETRY DOCK
      h("div", { class: "cmd-telemetry-wrap" },
        h("div", { class: "cmd-telemetry" },
          h("div", { class: "tel-group" },
            h("div", { class: "tel-item" }, h("span", { class: "tel-lbl" }, "CASE"), tCase),
            h("div", { class: "tel-item hide-sm" }, h("span", { class: "tel-lbl" }, "SECTOR"), tSector),
            h("div", { class: "tel-item" }, h("span", { class: "tel-lbl" }, "STATUS"), tStage),
            h("div", { class: "tel-item hide-xs" }, h("span", { class: "tel-lbl" }, "DIST"), tDist),
            h("div", { class: "tel-item" }, h("span", { class: "tel-lbl" }, "ETA"), tEta)),
          h("div", { class: "tel-controls" },
            h("div", { class: "tel-cam-group", role: "group", "aria-label": "Map camera mode" }, camBtns),
            simSosBtn)))),

    // EDITORIAL HYBRID CONTENT (adapts to Light & Dark theme cleanly)
    h("div", { class: "landing cmd-body" },
      interactiveDispatchHub(),
      dispatchTimelineSection(),
      guidanceSection,
      ctaSection,

      h("footer", { class: "landing-footer" },
        h("div", { class: "footer-brand" },
          h("span", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
          h("span", { class: "muted" }, "Emergency response & hospital coordination.")),
        h("div", { class: "footer-meta" },
          h("a", { href: "#hub", onclick: jump("hub") }, "Dispatch Hub"),
          h("a", { href: "#workflow", onclick: jump("workflow") }, "Workflow"),
          app.cfg?.aiEnabled ? h("a", { href: "#guidance", onclick: jump("guidance") }, "Guidance") : null,
          h("span", { class: "footer-112" }, "Dial 112 in immediate danger")))));

  requestAnimationFrame(() => {
    attachScrollProgress(scrollBar);
    observeInView(shell);
    initGsapScroll(shell);
  });
  return shell;
}
