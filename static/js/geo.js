import { h } from "./ui.js";

function position() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This device cannot share its location."));
    navigator.geolocation.getCurrentPosition((p) => resolve(p.coords),
      (err) => reject(new Error(err.code === 1 ? "Location permission was denied." : "Could not get your location.")),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}

// GPS button, manual latitude/longitude fields, and interactive OpenStreetMap picker.
export function locationPicker(init = {}, { auto = false } = {}) {
  const num = (label, v) => h("input", { type: "number", step: "any", inputmode: "decimal", "aria-label": label, value: v ?? "" });
  const lat = num("Latitude", init.lat);
  const lng = num("Longitude", init.lng);
  const status = h("p", { class: "hint", role: "status" }, init.lat != null ? "Using the saved location." : "Location not set yet.");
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
      setCoords(c.latitude, c.longitude, `Location found, accurate to about ${Math.round(c.accuracy)} m.`);
    } catch (e) {
      status.textContent = e.message + " Enter coordinates manually or pick on the map.";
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
    status,
    mapHost,
    h("div", { class: "grid2" }, h("label", {}, "Latitude", lat), h("label", {}, "Longitude", lng)));

  if (auto) locate();
  return {
    el,
    get() {
      const a = parseFloat(lat.value), b = parseFloat(lng.value);
      return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : null;
    },
  };
}
