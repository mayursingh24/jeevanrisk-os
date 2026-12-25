// Full-stage interactive 3D City Dispatch Command Canvas (Light & Dark theme-reactive).
import { onThemeChange } from "./theme.js";
// Supports 3 camera modes (3D / Top / Follow), live "Simulate SOS" route spawning,
// dynamic radar sweeps, glowing route trails, and real-time telemetry callbacks.

const SCENARIOS = [
  {
    id: "JR-112-A",
    label: "Hazratganj Corridor",
    coords: "26.8467 N, 80.9462 E",
    totalKm: 3.8,
    sos: [-2.6, 1.35],
    er: [2.35, -1.25],
    route: [
      [-2.6, 1.35],
      [-1.55, 1.35],
      [-1.4, 0.05],
      [0.15, -0.05],
      [0.35, -1.25],
      [2.35, -1.25],
    ],
  },
  {
    id: "JR-112-B",
    label: "Ring Road Trauma",
    coords: "26.8612 N, 80.9924 E",
    totalKm: 4.6,
    sos: [-2.45, -1.55],
    er: [2.25, 1.35],
    route: [
      [-2.45, -1.55],
      [-0.85, -1.55],
      [-0.65, -0.2],
      [0.95, 0.05],
      [1.15, 1.35],
      [2.25, 1.35],
    ],
  },
  {
    id: "JR-112-C",
    label: "Metro Station Cardiac",
    coords: "26.8388 N, 80.9195 E",
    totalKm: 3.2,
    sos: [2.15, 1.65],
    er: [-2.2, -1.2],
    route: [
      [2.15, 1.65],
      [0.95, 1.5],
      [0.75, 0.2],
      [-0.75, 0.1],
      [-0.95, -1.2],
      [-2.2, -1.2],
    ],
  },
  {
    id: "JR-112-D",
    label: "Riverfront Bridge",
    coords: "26.8549 N, 80.9311 E",
    totalKm: 5.1,
    sos: [-0.25, 2.05],
    er: [2.05, -1.65],
    route: [
      [-0.25, 2.05],
      [-0.25, 0.9],
      [1.05, 0.75],
      [1.15, -0.55],
      [2.05, -0.65],
      [2.05, -1.65],
    ],
  },
];

// Richer city block geometry (cx, cz, w, d, height, accent?)
const CITY_BLOCKS = [
  [-2.8, -2.55, 0.85, 0.75, 0.85, false],
  [-1.65, -2.55, 0.9, 0.75, 1.35, false],
  [-0.35, -2.45, 0.95, 0.8, 0.72, false],
  [0.95, -2.45, 0.85, 0.85, 1.15, false],
  [2.5, -2.4, 0.75, 0.65, 0.65, false],

  [-2.95, -0.5, 0.72, 1.15, 0.92, false],
  [-1.95, -0.75, 0.72, 0.85, 1.55, true],
  [-0.1, -0.7, 0.68, 0.78, 0.58, false],
  [1.4, -0.6, 0.68, 0.75, 1.42, true],
  [2.8, -0.35, 0.78, 0.95, 0.88, false],

  [-2.9, 2.25, 0.88, 0.72, 0.66, false],
  [-1.65, 2.15, 0.82, 0.72, 1.1, false],
  [0.65, 2.15, 0.78, 0.7, 0.78, false],
  [2.85, 0.95, 0.75, 0.85, 1.28, false],
  [-0.95, 0.75, 0.65, 0.62, 0.48, false],
  [0.45, 0.82, 0.66, 0.62, 1.02, false],
  [1.7, 0.55, 0.64, 0.62, 0.62, false],
];

export function createHero3D({ onTelemetry } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "hero-3d-stage";

  const canvas = document.createElement("canvas");
  canvas.className = "hero-3d-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Interactive 3D city emergency dispatch command map. Drag to orbit, double-click to reset.");
  wrap.append(canvas);

  const ctx = canvas.getContext("2d");
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  const DEFAULT_YAW = -0.62;
  const DEFAULT_PITCH = 0.52;
  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let panX = 0;
  let panZ = 0;
  let targetPanX = 0;
  let targetPanZ = 0;
  let camMode = "3d"; // "3d" | "top" | "follow"
  let dragging = false;
  let inView = true;
  let tabVisible = !document.hidden;
  let lastX = 0;
  let lastY = 0;
  let rafId = 0;

  let scenarioIdx = 0;
  let t = reducedMotion ? 0.45 : 0.08;
  let routeReveal = reducedMotion ? 1 : 0.15;
  let radarAngle = 0;
  let pingFlash = 1;
  let lastEmit = "";

  const currentScenario = () => SCENARIOS[scenarioIdx];

  function sampleRoute(u, pts) {
    const segs = pts.length - 1;
    const clamped = Math.max(0, Math.min(0.9999, u));
    const scaled = clamped * segs;
    const idx = Math.min(segs - 1, Math.floor(scaled));
    const f = scaled - idx;
    const a = pts[idx];
    const b = pts[idx + 1];
    return {
      x: a[0] + (b[0] - a[0]) * f,
      z: a[1] + (b[1] - a[1]) * f,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
      u: clamped,
    };
  }

  function project(x, y, z, w, h) {
    const rx = x - panX;
    const rz = z - panZ;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    const x1 = rx * cy - rz * sy;
    const z1 = rx * sy + rz * cy;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;

    const dist = camMode === "follow" ? 5.6 : camMode === "top" ? 8.2 : 7.6;
    const isDesktopOverlay = window.innerWidth > 980;
    const fov = Math.min(w, h) * (isDesktopOverlay ? 1.24 : 1.18);
    const scale = fov / Math.max(1.2, dist + z2);
    return {
      sx: w * (isDesktopOverlay ? 0.62 : 0.5) + x1 * scale,
      sy: h * (isDesktopOverlay ? 0.54 : 0.52) - y2 * scale,
      depth: z2,
      scale,
    };
  }

  function drawPoly(pts, fill, stroke, lineWidth = 1) {
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  }

  function drawBox(cx, cz, bw, bd, bh, colors, w, h) {
    const hw = bw / 2;
    const hd = bd / 2;
    const v = [
      project(cx - hw, 0, cz - hd, w, h),
      project(cx + hw, 0, cz - hd, w, h),
      project(cx + hw, 0, cz + hd, w, h),
      project(cx - hw, 0, cz + hd, w, h),
      project(cx - hw, bh, cz - hd, w, h),
      project(cx + hw, bh, cz - hd, w, h),
      project(cx + hw, bh, cz + hd, w, h),
      project(cx - hw, bh, cz + hd, w, h),
    ];
    const faces = [
      { pts: [v[4], v[5], v[6], v[7]], fill: colors.top, d: (v[4].depth + v[6].depth) / 2, isTop: true },
      { pts: [v[0], v[1], v[5], v[4]], fill: colors.sideA, d: (v[0].depth + v[5].depth) / 2 },
      { pts: [v[1], v[2], v[6], v[5]], fill: colors.sideB, d: (v[1].depth + v[6].depth) / 2 },
      { pts: [v[2], v[3], v[7], v[6]], fill: colors.sideA, d: (v[2].depth + v[7].depth) / 2 },
      { pts: [v[3], v[0], v[4], v[7]], fill: colors.sideB, d: (v[3].depth + v[4].depth) / 2 },
    ];
    faces.sort((a, b) => b.d - a.d);
    faces.forEach((f) => drawPoly(f.pts, f.fill, f.isTop ? colors.topStroke || colors.stroke : colors.stroke, f.isTop ? 1.15 : 1));
  }

  function emitTelemetry(sc, u) {
    if (!onTelemetry) return;
    const pct = Math.round(u * 100);
    const remKm = Math.max(0.1, (1 - u) * sc.totalKm);
    const remSec = Math.max(12, Math.round(remKm * 115));
    const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
    const ss = String(remSec % 60).padStart(2, "0");
    const stage = pct < 12 ? "SOS locked" : pct < 26 ? "Unit dispatched" : pct < 80 ? "En route to ER" : "Handover ready";
    const key = `${sc.id}|${stage}|${mm}:${ss}|${camMode}`;
    if (key !== lastEmit) {
      lastEmit = key;
      onTelemetry({
        caseId: sc.id,
        sector: sc.label,
        coords: sc.coords,
        stage,
        pct,
        eta: `${mm}:${ss}`,
        distKm: remKm.toFixed(1),
        mode: camMode,
      });
    }
  }

  function drawFrame() {
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, rect.width);
    const h = Math.max(320, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sc = currentScenario();
    const amb = sampleRoute(t, sc.route);

    if (camMode === "follow") {
      targetPanX = amb.x * 0.65;
      targetPanZ = amb.z * 0.65;
    } else {
      targetPanX = 0;
      targetPanZ = 0;
    }

    const isDark = document.documentElement.dataset.theme === "dark";

    // Theme-reactive architectural city palette (Light daylight vs Dark night-shift)
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    if (isDark) {
      bgGrad.addColorStop(0, "#070A12");
      bgGrad.addColorStop(1, "#0B101D");
    } else {
      bgGrad.addColorStop(0, "#F3F6FA");
      bgGrad.addColorStop(1, "#E8EEF5");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ground coordinate grid
    ctx.lineWidth = 1;
    for (let i = -4; i <= 4; i++) {
      const fade = 1 - Math.abs(i) / 5;
      ctx.strokeStyle = isDark
        ? `rgba(148, 163, 184, ${(0.12 * fade).toFixed(3)})`
        : `rgba(15, 23, 42, ${(0.09 * fade).toFixed(3)})`;
      const a = project(i, 0, -4, w, h);
      const b = project(i, 0, 4, w, h);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      const c = project(-4, 0, i, w, h);
      const d = project(4, 0, i, w, h);
      ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke();
    }

    // Quiet single-color radar sweep
    ctx.save();
    const centerP = project(0, 0.01, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(centerP.sx, centerP.sy);
    const sweepR = Math.min(w, h) * 0.4;
    ctx.arc(centerP.sx, centerP.sy, sweepR, radarAngle, radarAngle + 0.5);
    ctx.closePath();
    const sweepGrad = ctx.createRadialGradient(centerP.sx, centerP.sy, 10, centerP.sx, centerP.sy, sweepR);
    sweepGrad.addColorStop(0, isDark ? "rgba(56, 189, 248, 0.08)" : "rgba(2, 132, 199, 0.07)");
    sweepGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = sweepGrad;
    ctx.fill();
    ctx.restore();

    // Planned route corridor
    const routeAccent = isDark ? "#38BDF8" : "#0284C7";
    ctx.save();
    ctx.beginPath();
    const segCount = 48;
    for (let i = 0; i <= segCount; i++) {
      const pt = sampleRoute((i / segCount) * routeReveal, sc.route);
      const p = project(pt.x, 0.02, pt.z, w, h);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.22)" : "rgba(2, 132, 199, 0.16)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = isDark ? "rgba(186, 230, 253, 0.58)" : "rgba(2, 132, 199, 0.48)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Traveled route trail behind ambulance
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const pt = sampleRoute((i / 32) * Math.min(amb.u, routeReveal), sc.route);
      const p = project(pt.x, 0.03, pt.z, w, h);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = routeAccent;
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.stroke();

    // Subtle telemetry arc linking SOS to ER
    ctx.save();
    ctx.beginPath();
    const midX = (sc.sos[0] + sc.er[0]) / 2;
    const midZ = (sc.sos[1] + sc.er[1]) / 2;
    const arcMid = project(midX, 2.2, midZ, w, h);
    const arcStart = project(sc.sos[0], 0.65, sc.sos[1], w, h);
    const arcEnd = project(sc.er[0], 1.45, sc.er[1], w, h);
    ctx.moveTo(arcStart.sx, arcStart.sy);
    ctx.quadraticCurveTo(arcMid.sx, arcMid.sy, arcEnd.sx, arcEnd.sy);
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.28)" : "rgba(2, 132, 199, 0.26)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();

    // Sort 3D city objects back-to-front
    const items = CITY_BLOCKS.map((b) => ({
      kind: "block",
      b,
      d: project(b[0], b[4] * 0.5, b[1], w, h).depth,
    }));
    items.push({ kind: "hospital", d: project(sc.er[0], 0.8, sc.er[1], w, h).depth });
    items.push({ kind: "sos", d: project(sc.sos[0], 0.3, sc.sos[1], w, h).depth });
    items.push({ kind: "amb", d: project(amb.x, 0.16, amb.z, w, h).depth });
    items.sort((a, b) => b.d - a.d);

    items.forEach((it) => {
      if (it.kind === "block") {
        const [bx, bz, bw, bd, bh, accent] = it.b;
        drawBox(bx, bz, bw, bd, bh, isDark ? {
          top: accent ? "#1F2B42" : "#151D2E",
          sideA: "#0E1422",
          sideB: "#0A0F1A",
          stroke: "rgba(148, 163, 184, 0.10)",
          topStroke: accent ? "rgba(56, 189, 248, 0.28)" : "rgba(148, 163, 184, 0.15)",
        } : {
          top: accent ? "#E0EBF5" : "#FFFFFF",
          sideA: "#E2E8F0",
          sideB: "#CBD5E1",
          stroke: "rgba(15, 23, 42, 0.10)",
          topStroke: accent ? "rgba(2, 132, 199, 0.35)" : "rgba(15, 23, 42, 0.14)",
        }, w, h);
      } else if (it.kind === "hospital") {
        const erRing = (t * 2.6) % 1;
        const r = 0.45 + erRing * 0.65;
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.32) {
          const p = project(sc.er[0] + Math.cos(a) * r, 0.025, sc.er[1] + Math.sin(a) * r, w, h);
          if (a === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = `rgba(22, 163, 74, ${(0.55 * (1 - erRing)).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        drawBox(sc.er[0], sc.er[1], 0.9, 0.9, 1.45, {
          top: isDark ? "#10B981" : "#16A34A",
          sideA: isDark ? "#059669" : "#15803D",
          sideB: isDark ? "#047857" : "#166534",
          stroke: isDark ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.45)",
          topStroke: isDark ? "rgba(209,250,229,0.7)" : "rgba(255,255,255,0.8)",
        }, w, h);
        const top = project(sc.er[0], 1.72, sc.er[1], w, h);
        ctx.fillStyle = isDark ? "#ECFDF5" : "#14532D";
        ctx.font = "500 11px 'JetBrains Mono', ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("ER bed", top.sx, top.sy);
      } else if (it.kind === "sos") {
        const ringA = (t * 3.4) % 1;
        const r = 0.22 + ringA * 0.8;
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.32) {
          const p = project(sc.sos[0] + Math.cos(a) * r, 0.025, sc.sos[1] + Math.sin(a) * r, w, h);
          if (a === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = `rgba(220, 38, 38, ${(0.8 * (1 - ringA)).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        drawBox(sc.sos[0], sc.sos[1], 0.26, 0.26, 0.62, {
          top: isDark ? "#F87171" : "#EF4444",
          sideA: "#DC2626",
          sideB: "#B91C1C",
          stroke: "rgba(255,255,255,0.35)",
          topStroke: "#FECACA",
        }, w, h);
        const label = project(sc.sos[0], 0.96, sc.sos[1], w, h);
        ctx.fillStyle = isDark ? "#FEE2E2" : "#991B1B";
        ctx.font = "500 11px 'JetBrains Mono', ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("SOS 112", label.sx, label.sy);
      } else if (it.kind === "amb") {
        const shadow = project(amb.x, 0.01, amb.z, w, h);
        ctx.beginPath();
        ctx.ellipse(shadow.sx, shadow.sy + 2, 13, 6.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? "rgba(0, 0, 0, 0.45)" : "rgba(15, 23, 42, 0.18)";
        ctx.fill();

        drawBox(amb.x, amb.z, 0.4, 0.26, 0.25, isDark ? {
          top: "#F8FAFC",
          sideA: "#CBD5E1",
          sideB: "#94A3B8",
          stroke: "rgba(15,23,42,0.5)",
          topStroke: "#FFFFFF",
        } : {
          top: "#111827",
          sideA: "#334155",
          sideB: "#0F172A",
          stroke: "rgba(255,255,255,0.35)",
          topStroke: "#475569",
        }, w, h);

        const beacon = project(amb.x, 0.3, amb.z, w, h);
        const flash = Math.sin(t * 105) > 0;
        ctx.beginPath();
        ctx.arc(beacon.sx, beacon.sy, 4, 0, Math.PI * 2);
        ctx.fillStyle = flash ? routeAccent : "#EF4444";
        ctx.fill();

        const unitLbl = project(amb.x, 0.62, amb.z, w, h);
        ctx.fillStyle = isDark ? "#E0F2FE" : "#0F172A";
        ctx.font = "500 10px 'JetBrains Mono', ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("AMB-01", unitLbl.sx, unitLbl.sy);
      }
    });

    // Soft left fade only on desktop where hero copy overlays the left edge
    if (window.innerWidth > 980) {
      const vig = ctx.createLinearGradient(0, 0, w * 0.56, 0);
      if (isDark) {
        vig.addColorStop(0, "rgba(7, 10, 18, 0.92)");
        vig.addColorStop(0.62, "rgba(7, 10, 18, 0.50)");
        vig.addColorStop(1, "rgba(7, 10, 18, 0)");
      } else {
        vig.addColorStop(0, "rgba(243, 246, 250, 0.94)");
        vig.addColorStop(0.62, "rgba(243, 246, 250, 0.54)");
        vig.addColorStop(1, "rgba(243, 246, 250, 0)");
      }
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    emitTelemetry(sc, amb.u);
  }

  function tick() {
    if (!wrap.isConnected) {
      cleanup();
      return;
    }
    if (!inView || !tabVisible) {
      rafId = 0;
      return;
    }
    if (!dragging && !reducedMotion && camMode === "3d") {
      targetYaw += 0.0014;
    }
    yaw += (targetYaw - yaw) * 0.09;
    pitch += (targetPitch - pitch) * 0.09;
    panX += (targetPanX - panX) * 0.08;
    panZ += (targetPanZ - panZ) * 0.08;
    if (!reducedMotion) {
      radarAngle = (radarAngle + 0.012) % (Math.PI * 2);
      routeReveal = Math.min(1, routeReveal + 0.018);
      pingFlash = Math.max(0, pingFlash - 0.015);
      t += 0.0017;
      if (t >= 1) {
        t = 0;
        routeReveal = 0.2;
        pingFlash = 1;
        scenarioIdx = (scenarioIdx + 1) % SCENARIOS.length;
      }
    }

    drawFrame();

    const settled = Math.abs(targetYaw - yaw) < 0.0005 && Math.abs(targetPitch - pitch) < 0.0005;
    if (!reducedMotion || dragging || !settled) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  }

  function ensureLoop() {
    if (!rafId && inView && tabVisible && wrap.isConnected) {
      rafId = requestAnimationFrame(tick);
    }
  }

  const onVis = () => {
    tabVisible = !document.hidden;
    if (tabVisible) ensureLoop();
  };
  document.addEventListener("visibilitychange", onVis);

  const observer = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
      inView = entries.some((e) => e.isIntersecting);
      if (inView) ensureLoop();
    }, { threshold: 0.04 })
    : null;
  observer?.observe(wrap);

  const offTheme = onThemeChange(() => drawFrame());

  function cleanup() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    observer?.disconnect();
    offTheme?.();
    document.removeEventListener("visibilitychange", onVis);
  }

  canvas.addEventListener("pointerdown", (ev) => {
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    canvas.setPointerCapture(ev.pointerId);
    ensureLoop();
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    targetYaw += (ev.clientX - lastX) * 0.0075;
    targetPitch = Math.max(0.24, Math.min(1.5, targetPitch + (ev.clientY - lastY) * 0.0055));
    lastX = ev.clientX;
    lastY = ev.clientY;
    ensureLoop();
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);
  canvas.addEventListener("dblclick", () => setMode("3d"));

  function setMode(mode) {
    camMode = mode;
    if (mode === "3d") {
      targetYaw = DEFAULT_YAW;
      targetPitch = DEFAULT_PITCH;
    } else if (mode === "top") {
      targetYaw = 0;
      targetPitch = 1.48;
    } else if (mode === "follow") {
      targetYaw = -0.32;
      targetPitch = 0.42;
    }
    ensureLoop();
  }

  function simulateSos() {
    scenarioIdx = (scenarioIdx + 1) % SCENARIOS.length;
    t = 0.01;
    routeReveal = 0.08;
    pingFlash = 1;
    ensureLoop();
    drawFrame();
  }

  drawFrame();
  if (!reducedMotion) rafId = requestAnimationFrame(tick);

  return { el: wrap, setMode, simulateSos };
}
