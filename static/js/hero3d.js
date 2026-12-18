// Interactive 3D perspective dispatch scene rendered on HTML5 Canvas (zero external deps, 60fps, Retina-sharp).
export function createHero3D() {
  const wrap = document.createElement("div");
  wrap.className = "hero-3d-box";

  const canvas = document.createElement("canvas");
  canvas.className = "hero-3d-canvas";
  canvas.setAttribute("aria-label", "Interactive 3D emergency dispatch route visualization");

  const hudTop = document.createElement("div");
  hudTop.className = "hero-3d-hud top num";
  hudTop.innerHTML = `<span>JR-112 DISPATCH</span><span>26.8467 N · 80.9462 E</span>`;

  const hudBot = document.createElement("div");
  hudBot.className = "hero-3d-hud bot num";
  hudBot.innerHTML = `<span>Drag to orbit 3D</span><span class="hero-3d-eta">ETA 05:40 · 2.4 km</span>`;

  wrap.append(canvas, hudTop, hudBot);

  const ctx = canvas.getContext("2d");
  let yaw = -0.58;
  let pitch = 0.56;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let rafId = 0;
  let t = 0;

  // City blocks in 3D space (x, z, w, d, h)
  const blocks = [
    [-2.4, -2.1, 0.9, 0.9, 0.75],
    [-1.1, -2.2, 1.0, 0.8, 1.15],
    [0.4, -2.0, 0.85, 0.95, 0.65],
    [-2.3, -0.5, 0.8, 1.1, 0.95],
    [-0.9, -0.4, 0.7, 0.7, 0.5],
    [0.6, -0.3, 0.9, 0.8, 1.35],
    [2.0, -1.6, 0.9, 1.0, 0.85],
    [-2.1, 1.4, 1.0, 0.85, 0.6],
    [-0.4, 1.6, 0.9, 0.9, 1.05],
    [1.1, 1.5, 0.85, 0.85, 0.7],
    [2.2, 0.4, 0.85, 0.9, 1.2],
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
    const scaled = ((u % 1) + 1) % 1 * segs;
    const idx = Math.min(segs - 1, Math.floor(scaled));
    const f = scaled - idx;
    const a = routePts[idx];
    const b = routePts[idx + 1];
    return {
      x: a[0] + (b[0] - a[0]) * f,
      z: a[1] + (b[1] - a[1]) * f,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
    };
  }

  function project(x, y, z, w, h) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    // Rotate around Y (yaw)
    const x1 = x * cy - z * sy;
    const z1 = x * sy + z * cy;
    // Rotate around X (pitch)
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;

    const dist = 7.4;
    const fov = Math.min(w, h) * 1.15;
    const scale = fov / (dist + z2);
    return {
      sx: w * 0.5 + x1 * scale,
      sy: h * 0.54 - y2 * scale,
      depth: z2,
      scale,
    };
  }

  function drawPoly(pts, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  function drawBox(cx, cz, bw, bd, bh, colors, w, h) {
    const hw = bw / 2, hd = bd / 2;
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

  function render() {
    if (!wrap.isConnected) { cancelAnimationFrame(rafId); return; }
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
    const gridCol = dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.08)";
    const blockColors = {
      top: dark ? "#1F2637" : "#273248",
      sideA: dark ? "#151A26" : "#1B2333",
      sideB: dark ? "#10141F" : "#151C29",
      stroke: "rgba(255,255,255,0.07)",
    };

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (!dragging) targetYaw += 0.0022;
    yaw += (targetYaw - yaw) * 0.1;
    pitch += (targetPitch - pitch) * 0.1;
    t += 0.0025;

    // Ground grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      const a = project(i, 0, -3, w, h), b = project(i, 0, 3, w, h);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      const c = project(-3, 0, i, w, h), d = project(3, 0, i, w, h);
      ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke();
    }

    // Route polyline on ground
    ctx.beginPath();
    routePts.forEach(([rx, rz], i) => {
      const p = project(rx, 0.02, rz, w, h);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Sort 3D objects back-to-front
    const amb = sampleRoute(t);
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
        drawBox(1.7, 0.85, 0.9, 0.9, 1.3, {
          top: "#16A34A",
          sideA: "#15803D",
          sideB: "#166534",
          stroke: "rgba(255,255,255,0.18)",
        }, w, h);
        const top = project(1.7, 1.48, 0.85, w, h);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "600 11px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillText("ER", top.sx, top.sy);
      } else if (it.kind === "sos") {
        const ring = (t * 4) % 1;
        const r = 0.2 + ring * 0.55;
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.35) {
          const p = project(-2.2 + Math.cos(a) * r, 0.02, 0.75 + Math.sin(a) * r, w, h);
          if (a === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = `rgba(220, 38, 38, ${(1 - ring).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        drawBox(-2.2, 0.75, 0.22, 0.22, 0.55, {
          top: "#EF4444",
          sideA: "#DC2626",
          sideB: "#B91C1C",
          stroke: "rgba(255,255,255,0.25)",
        }, w, h);
      } else if (it.kind === "amb") {
        drawBox(amb.x, amb.z, 0.36, 0.24, 0.22, {
          top: "#F8FAFC",
          sideA: "#CBD5E1",
          sideB: "#94A3B8",
          stroke: "rgba(15,23,42,0.35)",
        }, w, h);
        const beacon = project(amb.x, 0.26, amb.z, w, h);
        ctx.beginPath();
        ctx.arc(beacon.sx, beacon.sy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = "#38BDF8";
        ctx.fill();
      }
    });

    rafId = requestAnimationFrame(render);
  }

  canvas.addEventListener("pointerdown", (ev) => {
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    targetYaw += (ev.clientX - lastX) * 0.008;
    targetPitch = Math.max(0.25, Math.min(1.15, targetPitch + (ev.clientY - lastY) * 0.006));
    lastX = ev.clientX;
    lastY = ev.clientY;
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);

  rafId = requestAnimationFrame(render);
  return wrap;
}
