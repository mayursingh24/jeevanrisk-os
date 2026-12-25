// Interactive 3D perspective dispatch scene rendered on HTML5 Canvas (zero external deps, 60fps, Retina-sharp).
export function createHero3D() {
  const wrap = document.createElement("div");
  wrap.className = "hero-3d-box";

  const canvas = document.createElement("canvas");
  canvas.className = "hero-3d-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Interactive 3D emergency dispatch route visualization. Drag to orbit, double-click to reset view.");

  const hudTop = document.createElement("div");
  hudTop.className = "hero-3d-hud top num";
  const stageBadge = document.createElement("span");
  stageBadge.className = "hero-3d-stage";
  const stageDot = document.createElement("span");
  stageDot.className = "hero-3d-dot";
  const stageLabel = document.createElement("span");
  stageLabel.textContent = "JR-112 · Live route";
  stageBadge.append(stageDot, stageLabel);
  const coordLabel = document.createElement("span");
  coordLabel.className = "hero-3d-coord";
  coordLabel.textContent = "26.8467 N, 80.9462 E";
  hudTop.append(stageBadge, coordLabel);

  const hudBot = document.createElement("div");
  hudBot.className = "hero-3d-hud bot num";
  const viewToggle = document.createElement("div");
  viewToggle.className = "hero-3d-toggle";
  viewToggle.setAttribute("role", "group");
  viewToggle.setAttribute("aria-label", "Map camera angle");
  const btn3d = document.createElement("button");
  btn3d.type = "button";
  btn3d.textContent = "3D";
  btn3d.setAttribute("aria-pressed", "true");
  const btnTop = document.createElement("button");
  btnTop.type = "button";
  btnTop.textContent = "Top";
  btnTop.setAttribute("aria-pressed", "false");
  viewToggle.append(btn3d, btnTop);

  const etaLabel = document.createElement("span");
  etaLabel.className = "hero-3d-eta";
  etaLabel.textContent = "ETA 05:40 · 2.4 km";
  hudBot.append(viewToggle, etaLabel);

  wrap.append(canvas, hudTop, hudBot);

  const ctx = canvas.getContext("2d");
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  const DEFAULT_YAW = -0.58;
  const DEFAULT_PITCH = 0.54;
  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let dragging = false;
  let topMode = false;
  let inView = true;
  let tabVisible = !document.hidden;
  let lastX = 0;
  let lastY = 0;
  let rafId = 0;
  let t = reducedMotion ? 0.42 : 0.18;
  let lastHudPhase = "";

  // City blocks in 3D space (x, z, w, d, h)
  const blocks = [
    [-2.4, -2.1, 0.9, 0.9, 0.72],
    [-1.1, -2.2, 1.0, 0.8, 1.18],
    [0.4, -2.0, 0.85, 0.95, 0.62],
    [-2.3, -0.5, 0.8, 1.1, 0.95],
    [-0.9, -0.4, 0.7, 0.7, 0.48],
    [0.6, -0.3, 0.9, 0.8, 1.32],
    [2.0, -1.6, 0.9, 1.0, 0.86],
    [-2.1, 1.4, 1.0, 0.85, 0.58],
    [-0.4, 1.6, 0.9, 0.9, 1.04],
    [1.1, 1.5, 0.85, 0.85, 0.68],
    [2.2, 0.4, 0.85, 0.9, 1.18],
  ];

  // Route waypoints in 3D ground plane (y = 0)
  const routePts = [
    [-2.2, 0.75],
    [-1.4, 0.75],
    [-0.2, 0.65],
    [0.15, -0.9],
    [1.45, -1.0],
    [1.7, 0.85],
  ];

  function sampleRoute(u) {
    const segs = routePts.length - 1;
    const clamped = Math.max(0, Math.min(0.9999, ((u % 1) + 1) % 1));
    const scaled = clamped * segs;
    const idx = Math.min(segs - 1, Math.floor(scaled));
    const f = scaled - idx;
    const a = routePts[idx];
    const b = routePts[idx + 1];
    return {
      x: a[0] + (b[0] - a[0]) * f,
      z: a[1] + (b[1] - a[1]) * f,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
      u: clamped,
    };
  }

  function project(x, y, z, w, h) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    const x1 = x * cy - z * sy;
    const z1 = x * sy + z * cy;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;

    const dist = 7.3;
    const fov = Math.min(w, h) * 1.18;
    const scale = fov / (dist + z2);
    return {
      sx: w * 0.5 + x1 * scale,
      sy: h * 0.54 - y2 * scale,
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
      { pts: [v[4], v[5], v[6], v[7]], fill: colors.top, d: (v[4].depth + v[6].depth) / 2 },
      { pts: [v[0], v[1], v[5], v[4]], fill: colors.sideA, d: (v[0].depth + v[5].depth) / 2 },
      { pts: [v[1], v[2], v[6], v[5]], fill: colors.sideB, d: (v[1].depth + v[6].depth) / 2 },
      { pts: [v[2], v[3], v[7], v[6]], fill: colors.sideA, d: (v[2].depth + v[7].depth) / 2 },
      { pts: [v[3], v[0], v[4], v[7]], fill: colors.sideB, d: (v[3].depth + v[4].depth) / 2 },
    ];
    faces.sort((a, b) => b.d - a.d);
    faces.forEach((f) => drawPoly(f.pts, f.fill, colors.stroke));
  }

  function updateHud(u) {
    const pct = Math.round(u * 100);
    const remKm = Math.max(0.1, (1 - u) * 3.8);
    const remSec = Math.max(15, Math.round(remKm * 125));
    const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
    const ss = String(remSec % 60).padStart(2, "0");
    const phase = pct < 20 ? "SOS registered" : pct < 75 ? "Ambulance en route" : "Approaching ER";
    const key = `${phase}|${mm}:${ss}`;
    if (key !== lastHudPhase) {
      lastHudPhase = key;
      stageLabel.textContent = `JR-112 · ${phase}`;
      etaLabel.textContent = `ETA ${mm}:${ss} · ${remKm.toFixed(1)} km`;
    }
  }

  function drawFrame() {
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, rect.width);
    const h = Math.max(260, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dark = document.documentElement.dataset.theme === "dark";
    const bg = dark ? "#0B0D14" : "#111827";
    const gridCol = dark ? "rgba(255,255,255,0.055)" : "rgba(255,255,255,0.075)";
    const blockColors = {
      top: dark ? "#222A3D" : "#29354D",
      sideA: dark ? "#161C29" : "#1C2536",
      sideB: dark ? "#10151F" : "#141B29",
      stroke: "rgba(255,255,255,0.07)",
    };

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle atmospheric vignette from the ER/route center
    const glow = ctx.createRadialGradient(w * 0.56, h * 0.5, 10, w * 0.52, h * 0.52, Math.max(w, h) * 0.62);
    glow.addColorStop(0, "rgba(14, 165, 233, 0.14)");
    glow.addColorStop(0.55, "rgba(14, 165, 233, 0.03)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Ground plane grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      const a = project(i, 0, -3, w, h);
      const b = project(i, 0, 3, w, h);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      const c = project(-3, 0, i, w, h);
      const d = project(3, 0, i, w, h);
      ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke();
    }

    // Subtle base route corridor
    ctx.save();
    ctx.beginPath();
    routePts.forEach(([rx, rz], i) => {
      const p = project(rx, 0.015, rz, w, h);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // Dashed active route line
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    const amb = sampleRoute(t);
    updateHud(amb.u);

    // Completed trail behind ambulance
    ctx.beginPath();
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const pt = sampleRoute((i / steps) * amb.u);
      const p = project(pt.x, 0.025, pt.z, w, h);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.stroke();

    // Sort 3D objects back-to-front
    const items = blocks.map((b) => ({
      kind: "block",
      b,
      d: project(b[0], b[4] * 0.5, b[1], w, h).depth,
    }));
    items.push({ kind: "hospital", d: project(1.7, 0.7, 0.85, w, h).depth });
    items.push({ kind: "sos", d: project(-2.2, 0.2, 0.75, w, h).depth });
    items.push({ kind: "amb", d: project(amb.x, 0.15, amb.z, w, h).depth });
    items.sort((a, b) => b.d - a.d);

    items.forEach((it) => {
      if (it.kind === "block") {
        const [bx, bz, bw, bd, bh] = it.b;
        drawBox(bx, bz, bw, bd, bh, blockColors, w, h);
      } else if (it.kind === "hospital") {
        // Subtle green pulse ring on ER ground pad
        const erRing = (t * 2.5) % 1;
        const r = 0.45 + erRing * 0.48;
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.35) {
          const p = project(1.7 + Math.cos(a) * r, 0.02, 0.85 + Math.sin(a) * r, w, h);
          if (a === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = `rgba(22, 163, 74, ${(0.55 * (1 - erRing)).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        drawBox(1.7, 0.85, 0.92, 0.92, 1.32, {
          top: "#16A34A",
          sideA: "#15803D",
          sideB: "#166534",
          stroke: "rgba(255,255,255,0.22)",
        }, w, h);
        const top = project(1.7, 1.5, 0.85, w, h);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("+ ER", top.sx, top.sy);
      } else if (it.kind === "sos") {
        const ring = (t * 3.8) % 1;
        const r = 0.2 + ring * 0.62;
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.35) {
          const p = project(-2.2 + Math.cos(a) * r, 0.02, 0.75 + Math.sin(a) * r, w, h);
          if (a === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = `rgba(239, 68, 68, ${(0.95 * (1 - ring)).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        drawBox(-2.2, 0.75, 0.24, 0.24, 0.56, {
          top: "#EF4444",
          sideA: "#DC2626",
          sideB: "#B91C1C",
          stroke: "rgba(255,255,255,0.28)",
        }, w, h);
        const label = project(-2.2, 0.88, 0.75, w, h);
        ctx.fillStyle = "#FEE2E2";
        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("SOS", label.sx, label.sy);
      } else if (it.kind === "amb") {
        // Soft ground shadow under ambulance
        const shadow = project(amb.x, 0.01, amb.z, w, h);
        ctx.beginPath();
        ctx.ellipse(shadow.sx, shadow.sy + 2, 12, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
        ctx.fill();

        drawBox(amb.x, amb.z, 0.38, 0.25, 0.24, {
          top: "#F8FAFC",
          sideA: "#CBD5E1",
          sideB: "#94A3B8",
          stroke: "rgba(15,23,42,0.4)",
        }, w, h);
        const beacon = project(amb.x, 0.28, amb.z, w, h);
        const flash = Math.sin(t * 95) > 0;
        ctx.beginPath();
        ctx.arc(beacon.sx, beacon.sy, 4, 0, Math.PI * 2);
        ctx.fillStyle = flash ? "#38BDF8" : "#F87171";
        ctx.fill();
      }
    });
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
    if (!dragging && !reducedMotion && !topMode) targetYaw += 0.0018;
    yaw += (targetYaw - yaw) * 0.1;
    pitch += (targetPitch - pitch) * 0.1;
    if (!reducedMotion) t = (t + 0.002) % 1;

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
    }, { threshold: 0.05 })
    : null;
  observer?.observe(wrap);

  function cleanup() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    observer?.disconnect();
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
    targetYaw += (ev.clientX - lastX) * 0.008;
    targetPitch = Math.max(0.24, Math.min(1.5, targetPitch + (ev.clientY - lastY) * 0.006));
    lastX = ev.clientX;
    lastY = ev.clientY;
    ensureLoop();
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);
  canvas.addEventListener("dblclick", () => {
    topMode = false;
    targetYaw = DEFAULT_YAW;
    targetPitch = DEFAULT_PITCH;
    btn3d.setAttribute("aria-pressed", "true");
    btnTop.setAttribute("aria-pressed", "false");
    ensureLoop();
  });

  btn3d.addEventListener("click", () => {
    topMode = false;
    targetYaw = DEFAULT_YAW;
    targetPitch = DEFAULT_PITCH;
    btn3d.setAttribute("aria-pressed", "true");
    btnTop.setAttribute("aria-pressed", "false");
    ensureLoop();
  });
  btnTop.addEventListener("click", () => {
    topMode = true;
    targetYaw = 0;
    targetPitch = 1.48;
    btn3d.setAttribute("aria-pressed", "false");
    btnTop.setAttribute("aria-pressed", "true");
    ensureLoop();
  });

  drawFrame();
  if (!reducedMotion) rafId = requestAnimationFrame(tick);
  return wrap;
}
