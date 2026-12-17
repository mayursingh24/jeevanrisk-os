// ViewOnMap card + interactive Leaflet.js / OpenStreetMap rendering.
import { h, svgIcon } from "./ui.js";

function renderLeaflet(box, points, fallback) {
  if (typeof window.L === "undefined") {
    box.replaceWith(fallback());
    return null;
  }
  let map = null;
  requestAnimationFrame(() => {
    try {
      const p = points[0];
      map = window.L.map(box).setView([p.lat, p.lng], 14);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);
      const bounds = [];
      points.forEach((pt) => {
        const marker = window.L.marker([pt.lat, pt.lng]).addTo(map);
        if (pt.label) marker.bindPopup(pt.label);
        bounds.push([pt.lat, pt.lng]);
      });
      if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30] });
      setTimeout(() => map.invalidateSize(), 160);
    } catch {
      box.replaceWith(fallback());
    }
  });
  return () => map?.invalidateSize();
}

export function viewOnMapCard({ locationName, address, points = [], defaultOpen = true }) {
  const p = points[0];
  let open = defaultOpen;
  let initialized = false;
  let invalidate = null;

  const fallback = () => h("div", { class: "mapfallback" },
    h("span", { class: "num" }, `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} `),
    h("a", {
      href: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=15/${p.lat}/${p.lng}`,
      target: "_blank",
      rel: "noopener",
    }, "Open in OpenStreetMap"));

  const mapBox = h("div", { class: "map", role: "img", "aria-label": `Map of ${locationName}` });
  const card = h("div", { class: "vom-card" + (open ? " open" : "") });
  const toggleBtn = h("button", {
    type: "button",
    class: "btn primary sm",
    onclick: () => {
      open = !open;
      card.classList.toggle("open", open);
      toggleBtn.textContent = open ? "Hide Map" : "View on Map";
      if (open) {
        if (!initialized) { initialized = true; invalidate = renderLeaflet(mapBox, points, fallback); }
        else setTimeout(() => invalidate?.(), 200);
      }
    },
  }, open ? "Hide Map" : "View on Map");

  const directionsLink = h("a", {
    class: "btn sm",
    href: `https://www.openstreetmap.org/directions?to=${p.lat},${p.lng}`,
    target: "_blank",
    rel: "noopener",
  }, "Directions");

  card.append(
    h("div", { class: "vom-head" },
      h("div", { class: "vom-info" },
        h("span", { class: "vom-pin" }, svgIcon("M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", 18)),
        h("div", {},
          h("div", { class: "vom-title" }, locationName),
          h("div", { class: "vom-addr num" }, address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`))),
      h("div", { class: "row" }, toggleBtn, directionsLink)),
    h("div", { class: "vom-map-wrap" },
      h("div", { class: "vom-map-inner" }, mapBox)));

  if (open) {
    initialized = true;
    invalidate = renderLeaflet(mapBox, points, fallback);
  }
  return card;
}

export function mapBlock(cfg, points, meta = {}) {
  const p = points[0];
  return viewOnMapCard({
    locationName: meta.locationName || p.label || "Incident Location",
    address: meta.address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`,
    points,
    defaultOpen: meta.defaultOpen !== false,
  });
}
