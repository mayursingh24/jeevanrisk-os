import { api } from "./api.js";
import { logout } from "./firebase.js";
import { stopAllGps, syncRoleGps } from "./gps.js";
import { app } from "./state.js";
import { data, onChange, startWatching } from "./store.js";
import { activitiesCard, ago, h, toast } from "./ui.js";
import { adminViews } from "./views/admin.js";
import { board, isOpen } from "./views/board.js";
import { fleetViews } from "./views/fleet.js";
import { hospitalViews } from "./views/hospital.js";
import { notificationsView, profileView } from "./views/profile.js";
import { victimViews } from "./views/victim.js";
import { volunteerViews } from "./views/volunteer.js";

const VIEWS = {
  victim: victimViews,
  volunteer: volunteerViews,
  fleet: fleetViews,
  hospital: hospitalViews,
  admin: adminViews,
};
const ROLE_NAME = {
  victim: "Reporter",
  volunteer: "Volunteer",
  fleet: "Fleet operator",
  hospital: "Hospital staff",
  admin: "Administrator",
};

function historyView() {
  const uid = app.user.uid;
  const role = app.user.role;
  return board({
    pick: (es) => es.filter((e) => {
      if (isOpen(e)) return false;
      if (role === "victim") return e.reporter_uid === uid;
      if (role === "volunteer") return e.notified_uids?.includes(uid);
      if (role === "fleet") return e.fleet_uid === uid;
      if (role === "hospital") return e.hospital_uid === uid;
      return true;
    }),
    empty: "No completed or cancelled emergencies in your history yet.",
    actions: () => [],
  });
}

export function renderShell() {
  const roleViews = VIEWS[app.user.role] || [];
  const views = [
    ...roleViews,
    { key: "history", title: "History", render: historyView },
    { key: "notifications", title: "Notifications", render: notificationsView },
    { key: "profile", title: "Profile", render: profileView },
  ];

  const main = h("main", { class: "content" });
  const nav = h("nav", { class: "nav", "aria-label": "Main" });
  const title = h("h1", {});
  const bellBtn = h("button", { class: "bell", type: "button", "aria-haspopup": "true", onclick: toggleBell });
  const panel = h("div", { class: "bellpanel", hidden: true });
  const body = h("div", {});
  let active = null, offChange = null, seeded = false;
  const seen = new Set();

  function go(key) {
    active?.destroy?.();
    const v = views.find((x) => x.key === key) || views[0];
    active = v.render();
    title.textContent = v.title;
    body.replaceChildren(active.el);
    nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.key === v.key ? "page" : "false"));
    active.update?.();
  }
  app.go = go;
  views.forEach((v) => nav.append(h("button", { type: "button", "data-key": v.key, onclick: () => go(v.key) }, v.title)));

  const unread = () => Object.values(data.notifications).filter((n) => !n.read).sort((a, b) => b.created_ms - a.created_ms);
  function drawBell() {
    const u = unread();
    bellBtn.replaceChildren("Alerts", u.length ? h("span", { class: "count" }, String(u.length)) : null);
    for (const n of u) {
      const toastsOn = localStorage.getItem("jr_notifications") !== "0";
      if (!seen.has(n.id) && seeded && toastsOn) toast(`${n.title}: ${n.body}`);
      seen.add(n.id);
    }
    if (!panel.hidden) drawPanel();
  }
  function drawPanel() {
    const all = Object.values(data.notifications).sort((a, b) => b.created_ms - a.created_ms).slice(0, 15);
    const uCount = unread().length;
    panel.replaceChildren(activitiesCard({
      title: uCount ? `${uCount} New ${uCount === 1 ? "Activity" : "Activities"}` : "Recent Alerts",
      subtitle: "Click an alert to mark read",
      emptyText: "No alerts yet.",
      fullWidth: true,
      headerRight: uCount ? h("button", {
        type: "button",
        class: "btn sm ghost",
        onclick: (ev) => { ev.stopPropagation(); api("/notifications/read-all", { method: "POST" }).catch(() => {}); },
      }, "Mark all read") : null,
      activities: all.map((n) => ({
        title: n.title,
        desc: n.body,
        time: ago(n.created_ms),
        unread: !n.read,
        onClick: () => !n.read && api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {}),
      })),
    }));
  }
  function toggleBell() { panel.hidden = !panel.hidden; if (!panel.hidden) drawPanel(); }

  startWatching(app.user.role, app.user.uid);
  syncRoleGps();
  offChange = onChange(() => { drawBell(); syncRoleGps(); active?.update?.(); });
  setTimeout(() => { seeded = true; }, 2000);
  const tick = setInterval(() => active?.update?.(), 60000);
  app.teardown = () => { offChange?.(); clearInterval(tick); stopAllGps(); active?.destroy?.(); };

  const side = h("aside", { class: "side" },
    h("div", { class: "brand" }, "Jeevan", h("b", {}, "Risk"), " OS"),
    nav,
    h("div", { class: "who" },
      h("div", {}, app.user.name),
      h("div", {}, ROLE_NAME[app.user.role]),
      h("button", { type: "button", class: "btn sm", onclick: () => { offChange?.(); logout(); } }, "Sign out")));

  const shell = h("div", { class: "shell" }, side, h("div", {}, main));
  main.append(h("div", { class: "topbar" }, title, h("div", { class: "bellwrap" }, bellBtn, panel)), body);
  go(views[0].key);
  drawBell();
  return shell;
}
