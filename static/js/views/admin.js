import { api } from "../api.js";
import { auth } from "../firebase.js";
import { app } from "../state.js";
import { data } from "../store.js";
import { act, ago, confirmDialog, field, fluidTabs, h, run, runActionButton } from "../ui.js";
import { board, handoverSummary, isOpen } from "./board.js";
import { destinationPanel } from "./fleet.js";

export const adminViews = [
  { key: "overview", title: "Analytics & Overview", render: overview },
  { key: "emergencies", title: "Emergencies", render: emergencies },
  { key: "users", title: "Users", render: usersView },
  { key: "volunteers", title: "Volunteers", render: () => directory("/volunteers", "volunteers", volCols, "volunteer") },
  { key: "fleets", title: "Ambulances", render: () => directory("/fleets", "fleets", fleetCols, null, (f, load) => act(
    f.status === "OFFLINE" ? "Set Available" : "Set Offline",
    "sm",
    async () => {
      await api(`/admin/fleets/${f.uid}/status`, { method: "POST", body: { status: f.status === "OFFLINE" ? "AVAILABLE" : "OFFLINE" } });
      await load();
    },
    "Fleet status updated"
  )) },
  { key: "hospitals", title: "Hospitals", render: () => directory("/hospitals", "hospitals", hospCols, "hospital") },
  { key: "logs", title: "Logs & Config", render: logsAndConfigView },
];

const fmt = (v) => (v == null ? "No data yet" : v + " min");

function overview() {
  const root = h("div", {});
  const aiBox = h("div", {});
  let timer = null, loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    try {
      const s = await api("/admin/stats");
      const tile = (n, label) => h("div", { class: "stat" }, h("b", {}, n), label);
      const e = s.emergencies;
      root.replaceChildren(
        h("div", { class: "stats" }, tile(e.active, "Active emergencies"), tile(e.unassigned, "Waiting for an ambulance"), tile(e.completed, "Completed"), tile(e.cancelled, "Cancelled")),
        h("div", { class: "panel" }, h("h2", {}, "Response times (average)"),
          h("dl", { class: "facts" }, [["Report to dispatch", fmt(s.response_minutes.to_dispatch)], ["Dispatch to on scene", fmt(s.response_minutes.dispatch_to_scene)], ["On scene to hospital accepted", fmt(s.response_minutes.scene_to_handover)]].map(([k, v]) => h("div", { class: "fact-card" }, h("dt", {}, k), h("dd", { class: "num" }, v)))),
          h("p", { class: "hint" }, "Calculated from recorded timestamps of finished steps.")),
        h("div", { class: "stats" },
          tile(`${s.volunteers.available} of ${s.volunteers.total}`, `Volunteers available (${s.volunteers.verified} verified)`),
          tile(`${s.fleets.available} of ${s.fleets.total}`, "Ambulances available"),
          tile(`${s.hospitals.accepting} of ${s.hospitals.total}`, `Hospitals accepting (${s.hospitals.verified} verified)`),
          tile(`${s.hospitals.beds_available} (${s.hospitals.icu_available} ICU)`, "Free hospital beds reported")),
        h("div", { class: "panel" }, h("h2", {}, "By severity"), h("p", { class: "num" }, ["critical", "high", "moderate", "low"].map((k) => `${k}: ${e.by_severity[k] || 0}   `).join(""))),
        h("div", { class: "panel" },
          h("h2", {}, "Operations Report"),
          h("p", { class: "muted small" }, "Export all recorded emergency lifecycles and response timestamps as CSV."),
          act("Download CSV Report", "sm", async () => {
            const token = await auth.currentUser?.getIdToken();
            const res = await fetch("/api/admin/report", { headers: { Authorization: "Bearer " + token } });
            if (!res.ok) throw new Error("Failed to export report");
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "jeevanrisk-report.csv";
            a.click();
            URL.revokeObjectURL(url);
          }, "Report downloaded")),
        app.cfg.aiEnabled ? h("div", { class: "panel" },
          h("h2", {}, "AI Operational Insights"),
          h("p", { class: "muted small" }, "Generates an AI summary of current trends, response times, and bottlenecks from recorded metrics."),
          runActionButton({
            label: "Generate AI Insights",
            cls: "primary",
            steps: [
              { label: "Reading Platform Metrics" },
              { label: "Analyzing Bottlenecks" },
              { label: "Formatting Insights" },
            ],
            fn: async () => {
              const res = await api("/admin/ai-insights", { method: "POST", body: {} });
              aiBox.replaceChildren(h("div", { class: "banner", style: "margin-top:.75rem" },
                h("p", {}, h("span", { class: "tag" }, "AI-Generated Insights"), " ", h("span", { class: "small muted" }, res.model)),
                h("p", { style: "white-space:pre-line" }, res.insights),
                h("p", { class: "hint" }, res.disclaimer)));
            },
          }).el,
          aiBox) : null);
    } catch (err) {
      root.replaceChildren(h("p", { class: "error" }, err.message));
    }
    loading = false;
  }
  return { el: root, update() { clearTimeout(timer); timer = setTimeout(load, 800); }, destroy() { clearTimeout(timer); } };
}

function emergencies() {
  let filter = "active";
  const b = board({
    pick: (es) => es.filter((e) => filter === "all" || (filter === "active" && isOpen(e)) || (filter === "unassigned" && e.status === "reported") || (filter === "done" && !isOpen(e))),
    empty: "No emergencies match this filter.",
    actions: adminActions,
  });
  const f = fluidTabs({
    value: "active",
    tabs: [
      { id: "active", label: "Active", iconPath: "M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" },
      { id: "unassigned", label: "Needs Ambulance", iconPath: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8z" },
      { id: "done", label: "Closed", iconPath: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3" },
      { id: "all", label: "All", iconPath: "M4 6h16M4 12h16M4 18h16" },
    ],
    onChange: (val) => { filter = val; b.update(); },
  });
  return { el: h("div", {}, h("div", { style: "margin-bottom:1rem" }, f.el), b.el), update: b.update };
}

function adminActions(e) {
  const out = [];
  if (e.status === "reported") out.push(dispatchPanel(e));
  if (isOpen(e) && e.fleet_uid && !["sent", "accepted"].includes(e.handover_status)) out.push(destinationPanel(e));
  const ho = e.handover_id ? data.hospital_handovers[e.handover_id] : null;
  if (ho) out.push(h("section", { class: "sub" }, h("h3", {}, "Handover to " + e.hospital_name), h("p", {}, h("span", { class: "tag" }, ho.status)), handoverSummary(ho)));
  if (isOpen(e)) out.push(h("section", { class: "sub" }, act("Cancel emergency", "", async () => {
    const ok = await confirmDialog({
      title: "Cancel Emergency",
      message: "Cancel this emergency and release all assigned volunteers and vehicles?",
      confirmLabel: "Cancel Emergency",
      danger: true,
    });
    if (!ok) return;
    await api(`/emergencies/${e.id}/cancel`, { method: "POST", body: {} });
  }, "Emergency cancelled")));
  return out;
}

function dispatchPanel(e) {
  const out = h("div", {});
  const sec = h("section", { class: "sub" }, h("h3", {}, "Dispatch an ambulance"), out);
  api(`/emergencies/${e.id}/fleet-options`).then((r) => {
    out.replaceChildren(...(r.fleets.length ? r.fleets.map((x) => h("div", { class: "match" }, h("div", { class: "row" },
      h("strong", {}, `${x.callsign} (${x.plate})`),
      act("Dispatch", "primary sm", () => api(`/emergencies/${e.id}/assign`, { method: "POST", body: { fleet_uid: x.uid } }), "Dispatched")),
    h("p", { class: "small", style: "margin:0" }, `${app.meta.vehicleTypes[x.vehicle_type] || x.vehicle_type}. ` + (x.distance_km == null ? "Location unknown." : `${x.distance_km} km away, about ${x.eta_min} min (estimate).`))))
      : [h("p", { class: "empty" }, "No vehicle is available. Ask a fleet operator to go AVAILABLE.")]));
  }).catch((err) => out.replaceChildren(h("p", { class: "error" }, err.message)));
  return sec;
}

const verifyAction = (targetType, refreshFn) => (r) =>
  act(r.verified ? "Unverify" : "Verify", r.verified ? "sm" : "primary sm", async () => {
    await api(`/admin/verify/${targetType}/${r.uid}`, { method: "POST", body: { verified: !r.verified } });
    await refreshFn();
  }, r.verified ? "Verification removed" : "Verified");

const volCols = [
  ["Name", (v) => v.name],
  ["Phone", (v) => v.phone],
  ["Verified", (v) => (v.verified ? "Yes" : "No")],
  ["Available", (v) => (v.available ? "Yes" : "No")],
  ["Active Call", (v) => v.active_emergency || "No"],
  ["Skills", (v) => (v.skills || []).map((s) => app.meta.volunteerSkills[s] || s).join(", ") || "None"],
];
const fleetCols = [
  ["Callsign", (f) => f.callsign],
  ["Plate", (f) => f.plate],
  ["Type", (f) => app.meta.vehicleTypes[f.vehicle_type] || f.vehicle_type],
  ["Status", (f) => f.status],
  ["Driver / Operator", (f) => `${f.driver_name || f.operator_name}, ${f.phone}`],
  ["Location saved", (f) => (f.location_ms ? ago(f.location_ms) : "Never")],
];
const hospCols = [
  ["Hospital", (x) => x.name],
  ["Verified", (x) => (x.verified ? "Yes" : "No")],
  ["ER", (x) => (x.accepting ? x.er_status : "not accepting")],
  ["Beds free", (x) => `${x.beds_available}/${x.beds_total} (ICU ${x.icu_available ?? 0}/${x.icu_total ?? 0})`],
  ["Level", (x) => x.capability_level],
  ["Specialties", (x) => (x.specialties || []).join(", ") || "None"],
  ["Updated", (x) => ago(x.updated_ms)],
];

function usersView() {
  const body = h("div", { class: "tablewrap" });
  const search = h("input", { type: "search", placeholder: "Search name, email, phone...", style: "max-width:260px" });
  const roleFilter = h("select", { style: "max-width:160px" },
    [["", "All roles"], ["victim", "Victim"], ["fleet", "Ambulance"], ["hospital", "Hospital"], ["admin", "Admin"]].map(([v, l]) => h("option", { value: v }, l)));
  const refresh = h("button", { type: "button", class: "btn sm", onclick: () => load() }, "Refresh");
  let allRows = [];

  function draw() {
    const q = search.value.trim().toLowerCase();
    const rf = roleFilter.value;
    const rows = allRows.filter((r) => {
      if (rf && r.role !== rf) return false;
      if (!q) return true;
      return [r.name, r.email, r.phone, r.role].some((v) => String(v || "").toLowerCase().includes(q));
    });
    body.replaceChildren(rows.length ? h("table", {},
      h("thead", {}, h("tr", {}, ["Name", "Email", "Role", "Phone", "Verified", "Account", "Actions"].map((c) => h("th", {}, c)))),
      h("tbody", {}, rows.map((r) => {
        const isActive = r.active !== false;
        const isSelf = r.uid === app.user.uid;
        const roleSel = h("select", {
          disabled: isSelf,
          onchange: async () => {
            await run(roleSel, async () => {
              await api(`/admin/users/${r.uid}/role`, { method: "POST", body: { role: roleSel.value } });
              await load();
            }, "Role updated");
          },
        }, ["victim", "fleet", "hospital", "admin"].map((rl) => h("option", { value: rl, selected: r.role === rl }, rl)));
        return h("tr", {},
          h("td", {}, r.name),
          h("td", {}, r.email || "Demo"),
          h("td", {}, roleSel),
          h("td", {}, r.phone),
          h("td", {}, r.verified ? "Yes" : "No"),
          h("td", {}, isActive ? "Active" : "Disabled"),
          h("td", { class: "row" },
            act(r.verified ? "Unverify" : "Verify", r.verified ? "sm" : "primary sm", async () => {
              await api(`/admin/verify/user/${r.uid}`, { method: "POST", body: { verified: !r.verified } });
              await load();
            }, "Updated"),
            !isSelf ? act(isActive ? "Disable" : "Enable", "sm", async () => {
              await api(`/admin/users/${r.uid}/active`, { method: "POST", body: { active: !isActive } });
              await load();
            }, "Account updated") : null,
            !isSelf ? act("Delete", "danger sm", async () => {
              const ok = await confirmDialog({
                title: "Delete User",
                message: `Permanently delete ${r.name || r.email || "this user"}?`,
                confirmLabel: "Delete User",
                danger: true,
              });
              if (!ok) return;
              await api(`/admin/users/${r.uid}`, { method: "DELETE" });
              await load();
            }, "User deleted") : null));
      })))
      : h("p", { class: "empty" }, "No matching users."));
  }

  search.addEventListener("input", draw);
  roleFilter.addEventListener("change", draw);

  async function load() {
    await run(refresh, async () => {
      allRows = (await api("/admin/users")).users;
      draw();
    });
  }
  load();
  return { el: h("div", { class: "panel" }, h("div", { class: "row", style: "margin-bottom:.75rem;flex-wrap:wrap" }, refresh, search, roleFilter), body) };
}

function directory(path, key, cols, verifyType = null, customAction = null) {
  const body = h("div", { class: "tablewrap" });
  const refresh = h("button", { type: "button", class: "btn sm", onclick: () => load() }, "Refresh");
  async function load() {
    await run(refresh, async () => {
      const rows = (await api(path))[key];
      const makeAction = verifyType ? verifyAction(verifyType, load) : (customAction ? (r) => customAction(r, load) : null);
      body.replaceChildren(rows.length ? h("table", {},
        h("thead", {}, h("tr", {}, [...cols.map(([c]) => h("th", {}, c)), makeAction ? h("th", {}, "Action") : null])),
        h("tbody", {}, rows.map((r) => h("tr", {}, [...cols.map(([, fn]) => h("td", {}, String(fn(r) ?? ""))), makeAction ? h("td", {}, makeAction(r)) : null]))))
        : h("p", { class: "empty" }, "Nobody has registered yet."));
    });
  }
  load();
  return { el: h("div", { class: "panel" }, h("div", { class: "row", style: "margin-bottom:.75rem" }, refresh), body) };
}

function logsAndConfigView() {
  const radius = h("input", { type: "number", min: 1, max: 100, value: app.cfg.volunteerRadiusKm || 5 });
  const autoDisp = h("input", { type: "checkbox", checked: app.cfg.autoDispatch ?? true });
  const logsBox = h("div", { class: "tablewrap" });
  const err = h("p", { class: "error", role: "alert" });
  const saveBtn = h("button", { type: "submit", class: "btn primary" }, "Save configuration");

  async function loadLogs() {
    const [cfgRes, logsRes] = await Promise.all([api("/admin/config"), api("/admin/logs")]);
    radius.value = cfgRes.volunteer_radius_km;
    autoDisp.checked = cfgRes.auto_dispatch;
    const rows = logsRes.logs || [];
    logsBox.replaceChildren(rows.length ? h("table", {},
      h("thead", {}, h("tr", {}, ["Time", "Action", "Actor", "Target"].map((t) => h("th", {}, t)))),
      h("tbody", {}, rows.map((l) => h("tr", {},
        h("td", { class: "small" }, ago(l.created_ms)),
        h("td", {}, l.action),
        h("td", { class: "small" }, `${l.actor_role || ""} (${l.actor_uid || ""})`),
        h("td", { class: "small num" }, l.target_id || "-")))))
      : h("p", { class: "empty" }, "No audit logs yet."));
  }
  loadLogs();

  return {
    el: h("div", {},
      h("form", {
        class: "panel",
        onsubmit: async (ev) => {
          ev.preventDefault();
          const r = await run(saveBtn, () => api("/admin/config", { method: "PATCH", body: { volunteer_radius_km: radius.value, auto_dispatch: autoDisp.checked } }), "Platform configuration saved", err);
          if (r) {
            app.cfg.volunteerRadiusKm = r.volunteer_radius_km;
            app.cfg.autoDispatch = r.auto_dispatch;
          }
        },
      },
      h("h2", {}, "Platform Configuration"),
      h("label", { class: "toggle field" }, autoDisp, h("span", {}, "Enable 112 Automated Ambulance Dispatch on SOS")),
      field("Volunteer discovery radius (km)", radius),
      err, saveBtn),
      h("div", { class: "panel" }, h("h2", {}, "System Audit Logs"), logsBox)),
  };
}
