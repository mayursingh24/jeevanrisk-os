import { api } from "./api.js";
import { h } from "./ui.js";

function position() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This device cannot share its location"));
    navigator.geolocation.getCurrentPosition((p) => resolve(p.coords),
      (err) => reject(new Error(err.code === 1 ? "Location permission was denied" : "Could not get your location")),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}

function parseGoogleMapsCoords(raw) {
  for (const pat of [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&](?:q|ll|query|destination)=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
  ]) {
    const m = raw.match(pat);
    if (m) {
      const a = parseFloat(m[1]), b = parseFloat(m[2]);
      if (a >= -90 && a <= 90 && b >= -180 && b <= 180) return { lat: a, lng: b };
    }
  }
  return null;
}

// GPS button, Google Maps link / address lookup, map picker, and manual lat/lng inputs.
export function locationPicker(init = {}, { auto = false, allowSearch = true } = {}) {
  const num = (label, v) => h("input", { type: "number", step: "any", inputmode: "decimal", "aria-label": label, value: v ?? "" });
  const lat = num("Latitude", init.lat);
  const lng = num("Longitude", init.lng);
  const status = h("p", { class: "hint", role: "status" }, init.lat != null ? "Using the saved location." : "Location not set yet.");
  const searchInput = h("input", { type: "text", placeholder: "Paste Google Maps link or hospital/street address" });
  const mapHost = h("div", { class: "map", hidden: true });
  let mapInst = null, markerInst = null;

  function setCoords(a, b, msg) {
    lat.value = Number(a).toFixed(6);
    lng.value = Number(b).toFixed(6);
    if (msg) status.textContent = msg;
    if (markerInst && mapInst) {
      markerInst.setLatLng([a, b]);
      mapInst.setView([a, b], Math.max(mapInst.getZoom(), 14));
    }
  }

  async function locate() {
    status.textContent = "Finding location";
    try {
      const c = await position();
      setCoords(c.latitude, c.longitude, `Location locked, accurate to about ${Math.round(c.accuracy)} m.`);
    } catch (e) {
      status.textContent = e.message + ". Paste a Google Maps link, enter an address, or pick on the map.";
    }
  }

  async function lookup(customQuery) {
    const q = (customQuery ?? searchInput.value).trim();
    if (!q) { status.textContent = "Enter a Google Maps link or address first."; return; }
    const direct = parseGoogleMapsCoords(q);
    if (direct) {
      setCoords(direct.lat, direct.lng, "Coordinates extracted from Google Maps link.");
      return;
    }
    status.textContent = "Fetching coordinates";
    try {
      const r = await api(`/geocode?q=${encodeURIComponent(q)}`);
      setCoords(r.lat, r.lng, `Location fetched (${r.formatted_address || r.source}).`);
    } catch (e) {
      status.textContent = e.message;
    }
  }

  function toggleMap() {
    mapHost.hidden = !mapHost.hidden;
    if (!mapHost.hidden && typeof window.L !== "undefined") {
      if (!mapInst) {
        const startLat = parseFloat(lat.value) || 26.8467;
        const startLng = parseFloat(lng.value) || 80.9462;
        mapInst = window.L.map(mapHost).setView([startLat, startLng], 13);
        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap contributors",
        }).addTo(mapInst);
        markerInst = window.L.marker([startLat, startLng]).addTo(mapInst);
        mapInst.on("click", (ev) => {
          setCoords(ev.latlng.lat, ev.latlng.lng, "Location selected from map.");
        });
      }
      setTimeout(() => mapInst.invalidateSize(), 150);
    }
  }

  const el = h("div", { class: "field" },
    h("span", { class: "legend" }, "Location"),
    h("div", { class: "row" },
      h("button", { type: "button", class: "btn sm", onclick: locate }, "Use my GPS location"),
      typeof window.L !== "undefined" ? h("button", { type: "button", class: "btn sm", onclick: toggleMap }, "Pick on map") : null),
    allowSearch ? h("div", { class: "row mt-8" },
      h("div", { style: "flex:1;min-width:200px" }, searchInput),
      h("button", { type: "button", class: "btn sm", onclick: () => lookup() }, "Fetch from Maps")) : null,
    status,
    mapHost,
    h("div", { class: "grid2" }, h("label", {}, "Latitude", lat), h("label", {}, "Longitude", lng)));

  if (auto) locate();
  return {
    el,
    lookup,
    set: setCoords,
    get() {
      const a = parseFloat(lat.value), b = parseFloat(lng.value);
      return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : null;
    },
  };
}
