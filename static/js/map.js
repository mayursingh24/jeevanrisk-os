// ViewOnMap card + live-tracking Leaflet.js / OpenStreetMap rendering.
import { h, svgIcon } from "./ui.js";

export function addBaseTiles(map) {
  let switched = false;
  const osm = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  });
  osm.on("tileerror", () => {
    if (switched) return;
    switched = true;
    map.removeLayer(osm);
    window.L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      maxZoom: 19,
      subdomains: "abcd",
      attribution: "&copy; OpenStreetMap &copy; CARTO",
    }).addTo(map);
  });
  osm.addTo(map);
}

function makeMarkerIcon(role = "incident") {
  if (role === "hospital") {
    return window.L.divIcon({
      className: "jr-pin-wrap",
      html: `<span class="jr-pin jr-pin-hospital">H</span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }
  if (role === "ambulance") {
    return window.L.divIcon({
      className: "jr-pin-wrap",
      html: `<span class="jr-pin jr-pin-amb"><span class="jr-pulse"></span></span>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }
  return window.L.divIcon({
    className: "jr-pin-wrap",
    html: `<span class="jr-pin jr-pin-inc"><span class="jr-pulse"></span></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

function formatStep(step) {
  const m = step.maneuver || {};
  const type = m.type || "continue";
  const mod = m.modifier ? m.modifier.replace(/_/g, " ") : "";
  const road = step.name ? ` onto ${step.name}` : "";
  const dist = step.distance >= 1000
    ? `${(step.distance / 1000).toFixed(1)} km`
    : `${Math.max(10, Math.round(step.distance || 0))} m`;

  if (type === "depart") return { text: `Start${step.name ? " on " + step.name : ""}`, dist };
  if (type === "arrive") return { text: "Arrive at destination", dist: "" };
  if (type === "roundabout" || type === "rotary") return { text: `Take roundabout${road}`, dist };
  const verb = type === "turn" || type === "end of road" || type === "fork"
    ? `Turn ${mod || "ahead"}`
    : (mod ? `Keep ${mod}` : "Continue");
  return { text: `${verb}${road}`, dist };
}

function createLiveMap(box, initialPoints, fallback, onRouteInfo) {
  if (typeof window.L === "undefined") {
    box.replaceWith(fallback());
    return null;
  }
  let map = null;
  let routeLine = null;
  const markers = new Map();
  const markerAnim = new Map();
  const lastMotion = new Map();
  let lastSpeedKmh = null;
  let currentPoints = initialPoints;
  let lastRouteKey = "";
  let routeAbort = null;
  let autoFollow = true;
  let lastCount = initialPoints.length;

  function haversineKm(a, b) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function animateMarkerTo(key, marker, target, durationMs = 1200) {
    const prevRaf = markerAnim.get(key);
    if (prevRaf) cancelAnimationFrame(prevRaf);
    const start = marker.getLatLng();
    const dLat = target[0] - start.lat;
    const dLng = target[1] - start.lng;
    if (Math.abs(dLat) < 1e-6 && Math.abs(dLng) < 1e-6) {
      marker.setLatLng(target);
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - (1 - t) ** 3;
      marker.setLatLng([start.lat + dLat * ease, start.lng + dLng * ease]);
      if (t < 1) markerAnim.set(key, requestAnimationFrame(step));
      else markerAnim.delete(key);
    };
    markerAnim.set(key, requestAnimationFrame(step));
  }

  async function fetchShortestRoute(waypoints) {
    const key = waypoints.map((c) => `${c[0].toFixed(4)},${c[1].toFixed(4)}`).join(";");
    if (key === lastRouteKey) return;
    lastRouteKey = key;
    routeAbort?.abort();
    routeAbort = new AbortController();
    const coordStr = waypoints.map((c) => `${c[1]},${c[0]}`).join(";");
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true`,
        { signal: routeAbort.signal },
      );
      if (!res.ok) throw new Error("osrm");
      const data = await res.json();
      const route = data?.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (!coords?.length || !map) return;
      const latlngs = coords.map(([lng, lat]) => [lat, lng]);
      if (routeLine) {
        routeLine.setLatLngs(latlngs);
        routeLine.setStyle({ dashArray: null, weight: 4, opacity: 0.88 });
      } else {
        routeLine = window.L.polyline(latlngs, {
          color: "#0F4C81",
          weight: 4,
          opacity: 0.88,
        }).addTo(map);
      }
      const kmNum = route.distance / 1000;
      const km = kmNum.toFixed(1);
      const osrmMins = Math.max(1, Math.round(route.duration / 60));
      const useLiveSpeed = lastSpeedKmh != null && lastSpeedKmh >= 5 && lastSpeedKmh <= 120;
      const mins = useLiveSpeed ? Math.max(1, Math.round((kmNum / lastSpeedKmh) * 60)) : osrmMins;
      const speedNote = useLiveSpeed ? ` (${Math.round(lastSpeedKmh)} km/h live)` : " shortest road route";
      const steps = (route.legs || []).flatMap((leg) => (leg.steps || []).map(formatStep));
      onRouteInfo?.({ summary: `${km} km · ~${mins} min${speedNote}`, steps });
    } catch {
      // Keep straight-line fallback if OSRM is unreachable
    }
  }

  function syncLayers(pts, fit = false) {
    currentPoints = pts;
    if (!map || !pts.length) return;
    const seen = new Set();
    const bounds = [];
    const nowMs = Date.now();

    pts.forEach((pt, idx) => {
      const key = pt.role || `pt-${idx}`;
      seen.add(key);
      const latlng = [pt.lat, pt.lng];
      bounds.push(latlng);

      if (key === "ambulance") {
        const prev = lastMotion.get(key);
        if (prev && nowMs > prev.ms) {
          const dtHours = (nowMs - prev.ms) / 3600000;
          const distKm = haversineKm(prev.pos, latlng);
          if (distKm >= 0.01 && dtHours > 0) {
            const rawSpeed = distKm / dtHours;
            if (rawSpeed >= 3 && rawSpeed <= 120) {
              lastSpeedKmh = lastSpeedKmh == null ? rawSpeed : (lastSpeedKmh * 0.6 + rawSpeed * 0.4);
            }
          }
        }
        lastMotion.set(key, { pos: latlng, ms: nowMs });
      }

      let marker = markers.get(key);
      if (marker) {
        animateMarkerTo(key, marker, latlng);
        if (pt.label) marker.setPopupContent(pt.label);
      } else {
        marker = window.L.marker(latlng, { icon: makeMarkerIcon(pt.role || "incident") }).addTo(map);
        if (pt.label) marker.bindPopup(pt.label, { autoPanPadding: [24, 24] });
        markers.set(key, marker);
      }
    });

    for (const [key, marker] of markers.entries()) {
      if (!seen.has(key)) {
        const prevRaf = markerAnim.get(key);
        if (prevRaf) cancelAnimationFrame(prevRaf);
        markerAnim.delete(key);
        map.removeLayer(marker);
        markers.delete(key);
      }
    }

    // Order route: ambulance -> incident -> hospital
    const order = { ambulance: 0, incident: 1, hospital: 2 };
    const routeCoords = [...pts]
      .sort((a, b) => (order[a.role] ?? 1) - (order[b.role] ?? 1))
      .map((pt) => [pt.lat, pt.lng]);

    if (routeCoords.length > 1) {
      if (!routeLine) {
        routeLine = window.L.polyline(routeCoords, {
          color: "#0F4C81",
          weight: 3,
          opacity: 0.72,
          dashArray: "7 6",
        }).addTo(map);
      }
      fetchShortestRoute(routeCoords);
    } else if (routeLine) {
      map.removeLayer(routeLine);
      routeLine = null;
      lastRouteKey = "";
      onRouteInfo?.("");
    }

    const countChanged = pts.length !== lastCount;
    lastCount = pts.length;
    const outOfView = map && bounds.length && !bounds.every((b) => map.getBounds().contains(b));

    if (fit || countChanged || (autoFollow && outOfView)) {
      if (bounds.length > 1) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16, animate: true });
      else map.setView(bounds[0], 14, { animate: true });
    }
  }

  requestAnimationFrame(() => {
    try {
      const p = currentPoints[0];
      map = window.L.map(box).setView([p.lat, p.lng], 14);
      addBaseTiles(map);
      map.on("dragstart", () => { autoFollow = false; });
      syncLayers(currentPoints, true);
      setTimeout(() => map?.invalidateSize(), 160);
    } catch {
      box.replaceWith(fallback());
    }
  });

  return {
    update: (pts) => syncLayers(pts, false),
    recenter: () => { autoFollow = true; syncLayers(currentPoints, true); },
    invalidate: () => map?.invalidateSize(),
  };
}

export function viewOnMapCard({ locationName, address, points = [], defaultOpen = true, live = false, liveText = "" }) {
  const p = points[0];
  let open = defaultOpen;
  let initialized = false;
  let ctrl = null;

  const fallback = () => h("div", { class: "mapfallback" },
    h("span", { class: "num" }, `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · `),
    h("a", {
      href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`,
      target: "_blank",
      rel: "noopener noreferrer",
    }, "Open in Google Maps"),
    " · ",
    h("a", {
      href: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=15/${p.lat}/${p.lng}`,
      target: "_blank",
      rel: "noopener noreferrer",
    }, "OpenStreetMap"));

  const titleEl = h("div", { class: "vom-title" }, locationName);
  const addrEl = h("div", { class: "vom-addr num" }, address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`);
  const routeMetaEl = h("div", { class: "route-meta", hidden: true }, "");
  const stepsBox = h("div", { class: "vom-steps", hidden: true });
  const stepsList = h("ol", { class: "vom-steps-list" },
    h("li", { class: "muted" }, "Live road steps appear when both locations are active."));
  const extLink = h("a", {
    class: "small muted",
    href: directionsUrl(points),
    target: "_blank",
    rel: "noopener noreferrer",
  }, "Open in external Maps");
  stepsBox.append(stepsList, h("div", { class: "vom-steps-foot" }, extLink));

  let stepsOpen = false;
  const setRouteInfo = (info) => {
    const txt = typeof info === "string" ? info : info?.summary || "";
    routeMetaEl.textContent = txt;
    routeMetaEl.hidden = !txt;
    const steps = typeof info === "object" ? (info?.steps || []) : [];
    if (steps.length) {
      stepsList.replaceChildren(...steps.map((s) => h("li", {},
        h("span", {}, s.text),
        s.dist ? h("span", { class: "num muted" }, s.dist) : null)));
    } else {
      stepsList.replaceChildren(h("li", { class: "muted" }, "Live road steps appear when both locations are active."));
    }
  };
  const liveBadge = h("span", { class: "live-pill", hidden: !live }, h("span", { class: "live-dot" }), h("span", {}, liveText || "LIVE"));
  const mapBox = h("div", { class: "map", role: "img", "aria-label": `Map of ${locationName}` });
  const card = h("div", { class: "vom-card" + (open ? " open" : "") });

  const centerBtn = h("button", {
    type: "button",
    class: "btn sm ghost",
    onclick: () => ctrl?.recenter(),
  }, "Center");

  const toggleBtn = h("button", {
    type: "button",
    class: "btn primary sm",
    onclick: () => {
      open = !open;
      card.classList.toggle("open", open);
      toggleBtn.textContent = open ? "Hide Map" : "View on Map";
      if (open) {
        if (!initialized) { initialized = true; ctrl = createLiveMap(mapBox, points, fallback, setRouteInfo); }
        else setTimeout(() => ctrl?.invalidate(), 200);
      }
    },
  }, open ? "Hide Map" : "View on Map");

  function directionsUrl(pts) {
    const amb = pts.find((x) => x.role === "ambulance");
    const inc = pts.find((x) => x.role === "incident") || pts[0];
    const hosp = pts.find((x) => x.role === "hospital");
    if (amb && hosp) {
      return `https://www.google.com/maps/dir/?api=1&origin=${amb.lat},${amb.lng}&waypoints=${inc.lat},${inc.lng}&destination=${hosp.lat},${hosp.lng}&travelmode=driving`;
    }
    if (amb && inc) {
      return `https://www.google.com/maps/dir/?api=1&origin=${amb.lat},${amb.lng}&destination=${inc.lat},${inc.lng}&travelmode=driving`;
    }
    return `https://www.google.com/maps/dir/?api=1&destination=${inc.lat},${inc.lng}&travelmode=driving`;
  }

  const stepsBtn = h("button", {
    type: "button",
    class: "btn sm",
    onclick: () => {
      stepsOpen = !stepsOpen;
      stepsBox.hidden = !stepsOpen;
      stepsBtn.textContent = stepsOpen ? "Hide Route" : "Directions";
    },
  }, "Directions");

  card.append(
    h("div", { class: "vom-head" },
      h("div", { class: "vom-info" },
        h("span", { class: "vom-pin" }, svgIcon("M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", 18)),
        h("div", { style: "min-width:0" },
          h("div", { class: "row", style: "gap:6px" }, titleEl, liveBadge),
          addrEl,
          routeMetaEl)),
      h("div", { class: "row" }, centerBtn, toggleBtn, stepsBtn)),
    h("div", { class: "vom-map-wrap" },
      h("div", { class: "vom-map-inner" }, mapBox, stepsBox)));

  if (open) {
    initialized = true;
    ctrl = createLiveMap(mapBox, points, fallback, setRouteInfo);
  }

  card._mapCtrl = {
    update(newPoints, newMeta = {}) {
      if (newMeta.locationName) titleEl.textContent = newMeta.locationName;
      if (newMeta.address) addrEl.textContent = newMeta.address;
      liveBadge.hidden = !newMeta.live;
      if (newMeta.liveText) liveBadge.lastChild.textContent = newMeta.liveText;
      if (newPoints?.length) {
        extLink.href = directionsUrl(newPoints);
        ctrl?.update(newPoints);
      }
    },
  };
  return card;
}

export function mapBlock(cfg, points, meta = {}) {
  const p = points[0];
  return viewOnMapCard({
    locationName: meta.locationName || p.label || "Incident Location",
    address: meta.address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`,
    points,
    defaultOpen: meta.defaultOpen !== false,
    live: Boolean(meta.live),
    liveText: meta.liveText || "",
  });
}
