import { api } from "../api.js";
import { app } from "../state.js";
import { field, h, run, splitAccordion } from "../ui.js";

function rescue3dSvg() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 460 320");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "3D emergency ambulance dispatch and hospital route illustration");
  svg.innerHTML = `
    <defs>
      <radialGradient id="jrFloorShadow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#171717" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="#171717" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <ellipse cx="235" cy="248" rx="172" ry="38" fill="url(#jrFloorShadow)"/>
    <path d="M90,214 Q165,260 250,224 T365,160" fill="none" stroke="#171717" stroke-width="2" stroke-dasharray="5 5" stroke-opacity="0.35"/>

    <!-- Minimalist 3D Hospital Block -->
    <g transform="translate(310,74)">
      <polygon points="0,28 48,6 96,28 48,50" fill="#FFFFFF" stroke="#D7DAD3" stroke-width="1.2"/>
      <polygon points="0,28 48,50 48,104 0,82" fill="#F4F5F1" stroke="#D7DAD3" stroke-width="1.2"/>
      <polygon points="48,50 96,28 96,82 48,104" fill="#E4E7E0" stroke="#D7DAD3" stroke-width="1.2"/>
      <polygon points="42,24 54,19 60,22 48,27" fill="#E0DC26"/>
      <polygon points="42,21 54,26 48,29 36,24" fill="#E0DC26"/>
    </g>

    <!-- Sculptural 3D Incident Pin -->
    <g transform="translate(74,156)">
      <ellipse cx="24" cy="60" rx="14" ry="5" fill="#171717" fill-opacity="0.14"/>
      <path d="M24,6 C13,6 5,14 5,25 C5,39 24,56 24,56 C24,56 43,39 43,25 C43,14 35,6 24,6 Z" fill="#171717"/>
      <circle cx="24" cy="24" r="8" fill="#E0DC26"/>
    </g>

    <!-- 3D Isometric Emergency Ambulance -->
    <g transform="translate(115,104)">
      <polygon points="32,124 148,70 218,102 102,156" fill="#171717" fill-opacity="0.10"/>
      <polygon points="20,56 122,10 122,82 20,128" fill="#F5F6F2" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="20,56 122,10 178,36 76,82" fill="#FFFFFF" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="122,28 178,54 178,104 122,78" fill="#E6E8E2" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="76,82 122,60 178,86 132,108" fill="#FFFFFF" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="132,108 178,86 178,116 132,138" fill="#ECEEE8" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="76,82 132,108 132,138 76,112" fill="#F5F6F2" stroke="#D5D8D0" stroke-width="1.3"/>
      <polygon points="126,66 170,86 164,98 120,78" fill="#171717"/>
      <polygon points="20,104 122,58 122,65 20,111" fill="#C8231E"/>
      <polygon points="58,64 74,57 74,64 58,71" fill="#171717"/>
      <polygon points="64,54 68,52 68,74 64,76" fill="#171717"/>
      <polygon points="84,42 108,31 118,36 94,47" fill="#E0DC26"/>
      <polygon points="84,42 94,47 94,52 84,47" fill="#C9C51A"/>
      <polygon points="94,47 118,36 118,41 94,52" fill="#D8D41E"/>
      <g transform="translate(42,114)">
        <ellipse cx="12" cy="14" rx="11" ry="15" transform="skewY(-24)" fill="#171717"/>
        <ellipse cx="12" cy="14" rx="5" ry="7" transform="skewY(-24)" fill="#D3D6CE"/>
      </g>
      <g transform="translate(106,120)">
        <ellipse cx="12" cy="14" rx="11" ry="15" transform="skewY(-24)" fill="#171717"/>
        <ellipse cx="12" cy="14" rx="5" ry="7" transform="skewY(-24)" fill="#D3D6CE"/>
      </g>
    </g>
  `;
  return svg;
}

export function renderLanding(onAuthOpen) {
  const q = h("input", { type: "text", maxlength: 500, placeholder: "Ask about emergency response steps" });
  const out = h("div", {});
  const err = h("p", { class: "error", role: "alert" });
  const askBtn = h("button", { type: "submit", class: "btn primary" }, "Ask");

  async function ask(ev) {
    ev.preventDefault();
    if (!q.value.trim()) return;
    const r = await run(askBtn, () => api("/ai/assistant", { method: "POST", body: { question: q.value.trim() } }), null, err);
    if (r) {
      out.replaceChildren(h("div", { class: "panel", style: "margin-top:12px" },
        h("p", { class: "small muted" }, `Emergency Information Assistant · ${r.model || ""}`),
        h("p", {}, r.answer),
        h("p", { class: "hint" }, r.notice)));
    }
  }

  const visual = h("div", { class: "hero-visual" },
    h("div", { class: "hero-3d-stage" }, rescue3dSvg()),
    h("div", { class: "hero-preview" },
      h("div", { class: "hero-preview-left" },
        h("span", { class: "live-dot" }),
        h("div", {},
          h("div", { class: "small", style: "font-weight:500" }, "112 Dispatch Lifecycle"),
          h("div", { class: "small muted num" }, "SOS → Volunteer → Ambulance → ER Handover"))),
      h("span", { class: "tag" }, "5 coordinated roles")));

  return h("div", { class: "landing" },
    h("div", { class: "landing-frame" },
      h("header", { class: "landing-head" },
        h("div", { class: "brand" }, "Jeevan", h("b", {}, "Risk")),
        h("div", { class: "row" },
          h("button", { type: "button", class: "btn ghost sm", onclick: () => onAuthOpen("in") }, "Sign in"),
          h("button", { type: "button", class: "btn primary sm", onclick: () => onAuthOpen("up") }, "Register"))),
      h("div", { class: "hero-grid" },
        h("div", { class: "hero-copy" },
          h("h1", { class: "hero-title" }, "112 ambulance dispatch and hospital handover in one system"),
          h("p", { class: "hero-sub" }, "Reporters send GPS SOS alerts, nearby volunteers stabilize the scene, available ambulances auto-dispatch, and hospitals confirm beds before arrival."),
          h("div", { class: "row" },
            h("button", { type: "button", class: "btn primary", onclick: () => onAuthOpen("in") }, "Open SOS & Dispatch"),
            h("button", { type: "button", class: "btn", onclick: () => onAuthOpen("up") }, "Create Account")),
          h("div", { class: "hero-meta" },
            h("span", {}, "In immediate danger, call 112"),
            h("span", {}, "Real hospital bed counts only"),
            h("span", {}, "OpenStreetMap GPS routing"))),
        visual)),
    h("section", { class: "landing-section" },
      h("div", { class: "landing-section-head" },
        h("h2", {}, "How an emergency moves from SOS to hospital handover"),
        h("p", {}, "Every step is recorded with timestamps and role permissions")),
      splitAccordion([
        { id: 1, title: "1. SOS activation and triage", iconPath: "M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4", content: "Reporters capture GPS coordinates or enter a manual address, select category and severity, confirm activation, and receive a live tracking ID." },
        { id: 2, title: "2. Nearby volunteer notification", iconPath: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8", content: "Available volunteers within the configured radius are notified by proximity and verification status, and submit structured scene assessments." },
        { id: 3, title: "3. Automated 112 ambulance dispatch", iconPath: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8z", content: "The nearest available vehicle matching severity and category is assigned immediately, with automatic re-routing if a crew declines." },
        { id: 4, title: "4. Transparent hospital matching", iconPath: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6", content: "Hospitals are ranked out of 100 using distance, specialty match, reported beds, ICU capacity, ER status, and data freshness." },
        { id: 5, title: "5. Paramedic assessment and ER handover", iconPath: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11", content: "Crews record vitals, checklist items, and injuries, then send a handover summary to the receiving hospital before arrival." },
      ], 1)),
    h("section", { class: "landing-section" },
      h("div", { class: "landing-section-head" },
        h("h2", {}, "Five operational roles on one coordination record"),
        h("p", {}, "Each participant sees and acts only on what their role permits")),
      h("div", { class: "role-grid" },
        [
          ["Emergency reporter", "Victim / caller", "Send 112 rapid SOS or detailed triage, share GPS or manual address, track ambulance ETA, and cancel when safe."],
          ["Volunteer responder", "First aid & medical", "Receive nearby requests within the configured radius, accept exclusively, and submit scene assessments."],
          ["Ambulance fleet", "BLS / ALS / Rescue", "Receive auto-dispatched calls, share live device GPS, record vitals and checklist, and send ER handovers."],
          ["Hospital ER", "Triage & capacity", "Publish verified bed and ICU counts, manage ER diversion status, and accept or decline patient handovers."],
          ["Administrator", "Dispatch & audit", "Verify volunteers and hospitals, monitor live emergencies, override dispatch, and inspect system audit logs."],
        ].map(([title, meta, desc]) => h("div", { class: "role-tile" },
          h("div", { class: "role-tile-head" }, h("h3", {}, title), h("span", { class: "tag" }, meta)),
          h("p", {}, desc))))),
    h("section", { class: "landing-section spec-split" },
      h("div", { class: "panel", style: "margin:0" },
        h("h2", {}, "Hospital matching score (100 points)"),
        h("p", { class: "muted small" }, "Hospitals with no location, diverting ER, or zero free beds are excluded with a reason"),
        h("div", { class: "weight-list" },
          [
            ["Distance to incident", 30, true],
            ["Required medical specialty", 25, false],
            ["Available beds and ICU capacity", 15, false],
            ["Capability level and facilities", 15, false],
            ["ER status (open vs busy)", 10, false],
            ["Capacity confirmed within 60 min", 5, false],
          ].map(([label, pts, lead]) => h("div", { class: "weight-row" },
            h("div", { class: "weight-meta" }, h("span", {}, label), h("span", { class: "num muted" }, `${pts} pts`)),
            h("div", { class: "weight-track" }, h("div", { class: "weight-fill" + (lead ? " lead" : ""), style: `width:${pts}%` })))))),
      h("div", { class: "panel", style: "margin:0" },
        h("h2", {}, "Ambulance state transitions"),
        h("p", { class: "muted small" }, "Enforced on the server before advancing to the next step"),
        h("div", { class: "state-chain" },
          [
            ["ASSIGNED", "Auto-dispatched or manually assigned"],
            ["EN_ROUTE", "Crew heading to incident coordinates"],
            ["ON_SCENE", "Arrival confirmed; scene & vitals recorded"],
            ["PATIENT_PICKED_UP", "Requires destination hospital selected"],
            ["EN_ROUTE_TO_HOSPITAL", "Requires hospital handover acceptance"],
            ["COMPLETED", "Releases ambulance & volunteer records"],
          ].map(([code, note]) => h("div", { class: "state-row" }, h("code", {}, code), h("span", {}, note)))))),
    h("section", { class: "trust-strip" },
      h("div", {}, h("h3", {}, "Official 112 fallback"), h("p", {}, "JeevanRisk OS coordinates local responders and does not replace official emergency services.")),
      h("div", {}, h("h3", {}, "Verified capacity and GPS"), h("p", {}, "Hospital beds and ambulance map pins reflect only real submitted values, never simulated estimates.")),
      h("div", {}, h("h3", {}, "Server-enforced permissions"), h("p", {}, "All writes pass through Flask token verification and Firestore rules deny direct client writes."))),
    app.cfg?.aiEnabled ? h("section", { class: "panel" },
      h("h2", {}, "Emergency Information Assistant"),
      h("p", { class: "muted small" }, "General emergency-process guidance only. Does not replace 112 or medical professionals."),
      h("form", { onsubmit: ask }, field("Question", q), err, askBtn),
      out) : null);
}
