import { api } from "./api.js";
import { logout } from "./firebase.js";
import { stopAllGps, syncRoleGps } from "./gps.js";
import { app } from "./state.js";
import { data, onChange, refreshNow, startWatching } from "./store.js";
import { activitiesCard, ago, h, svgIcon, toast } from "./ui.js";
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
      if (role === "victim") return !isOpen(e) && e.reporter_uid === uid;
      if (role === "volunteer") return !isOpen(e) && e.notified_uids?.includes(uid);
      if (role === "fleet") {
        const wasCancelledByMe = (e.fleet_cancellations || []).some((c) => c.uid === uid)
          || (e.timed_out_fleet_uids || []).includes(uid);
        if (wasCancelledByMe && e.fleet_uid !== uid) return true;
        if (e.fleet_uid === uid && (e.fleet_dropped || e.assignment_status === "COMPLETED")) return true;
        return !isOpen(e) && (e.fleet_uid === uid || (e.history_fleet_uids || []).includes(uid));
      }
      if (role === "hospital") {
        return !isOpen(e) && (e.hospital_uid === uid || (e.declined_hospital_uids || []).includes(uid));
      }
      return !isOpen(e) || Boolean(e.fleet_cancellations?.length);
    }),
    empty: "No completed or cancelled emergencies in your history yet.",
    actions: () => [],
  });
}

const NAV_ICONS = {
  sos: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  reports: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  dispatch: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  vehicle: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  incoming: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  capacity: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  alerts: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  skills: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  overview: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10",
  emergencies: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  history: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2z M12 6v6l4 2",
  notifications: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9 M13.73 21a2 2 0 0 1-3.46 0",
  profile: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  theme: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  sun: "M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
};

export function renderShell() {
  const roleViews = VIEWS[app.user.role] || [];
  const views = [
    ...roleViews,
    { key: "history", title: "History", render: historyView },
    { key: "notifications", title: "Notifications", render: notificationsView },
    { key: "profile", title: "Profile", render: profileView },
  ];

  const main = h("main", { class: "content" });
  const navPill = h("span", { class: "nav-pill", "aria-hidden": "true" });
  const nav = h("nav", { class: "nav", "aria-label": "Main" }, navPill);
  const title = h("h1", {});
  const bellBtn = h("button", { class: "bell", type: "button", "aria-haspopup": "true", onclick: toggleBell });
  const panel = h("div", { class: "bellpanel", hidden: true });
  const body = h("div", {});
  let active = null, offChange = null, seeded = false, currentKey = views[0]?.key;
  const seen = new Set();

  function syncNavPill() {
    const activeBtn = nav.querySelector(`button[data-key="${currentKey}"]`);
    if (!activeBtn) return;
    if (window.innerWidth <= 820) {
      navPill.style.width = `${activeBtn.offsetWidth}px`;
      navPill.style.height = `${activeBtn.offsetHeight}px`;
      navPill.style.transform = `translate(${activeBtn.offsetLeft}px, ${activeBtn.offsetTop}px)`;
    } else {
      navPill.style.width = `${activeBtn.offsetWidth}px`;
      navPill.style.height = `${activeBtn.offsetHeight}px`;
      navPill.style.transform = `translate(0px, ${activeBtn.offsetTop}px)`;
    }
  }

  function go(key) {
    active?.destroy?.();
    const v = views.find((x) => x.key === key) || views[0];
    currentKey = v.key;
    active = v.render();
    title.textContent = v.title;
    body.replaceChildren(active.el);
    nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.key === v.key ? "page" : "false"));
    requestAnimationFrame(syncNavPill);
    active.update?.();
  }
  app.go = go;
  views.forEach((v) => nav.append(h("button", {
    type: "button",
    "data-key": v.key,
    "aria-label": v.title,
    onclick: () => go(v.key),
  },
  h("span", { class: "dock-label" }, v.title),
  h("span", { class: "dock-icon" }, svgIcon(NAV_ICONS[v.key] || NAV_ICONS.overview, 20)),
  h("span", { class: "nav-label" }, v.title))));

  const themeIcon = h("span", { class: "dock-icon" });
  const themeLabel = h("span", { class: "nav-label" });
  const themeDockLabel = h("span", { class: "dock-label" });
  const syncThemeBtn = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    const text = isDark ? "Light mode" : "Dark mode";
    themeIcon.replaceChildren(svgIcon(isDark ? NAV_ICONS.sun : NAV_ICONS.theme, 20));
    themeLabel.textContent = text;
    themeDockLabel.textContent = isDark ? "Light" : "Dark";
    themeBtn.setAttribute("aria-label", text);
  };
  const themeBtn = h("button", {
    type: "button",
    class: "dock-theme-btn",
    onclick: () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("jr_theme", next);
      syncThemeBtn();
    },
  }, themeDockLabel, themeIcon, themeLabel);
  syncThemeBtn();
  nav.append(themeBtn);

  // Subtle Apple-style proximity magnification on mobile dock
  nav.addEventListener("pointermove", (ev) => {
    if (window.innerWidth > 820 || ev.pointerType === "touch") return;
    nav.querySelectorAll("button").forEach((btn) => {
      const rect = btn.getBoundingClientRect();
      const dist = Math.abs(ev.clientX - (rect.left + rect.width / 2));
      const scale = Math.max(1, 1.32 - (dist / 90) * 0.32);
      btn.style.setProperty("--dock-scale", scale.toFixed(3));
    });
  });
  nav.addEventListener("pointerleave", () => {
    nav.querySelectorAll("button").forEach((btn) => btn.style.removeProperty("--dock-scale"));
  });
  window.addEventListener("resize", syncNavPill, { passive: true });

  function playAlertTone() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } catch {
      // Ignore autoplay restrictions before user interaction
    }
  }

  function shouldPopup(n) {
    const role = app.user?.role;
    if (role === "fleet" && ["dispatch_request", "sos_broadcast"].includes(n.type)) {
      const busy = Boolean(app.profile?.active_assignment)
        || Object.values(data.emergencies).some(
          (e) => e.fleet_uid === app.user.uid && isOpen(e) && e.status !== "handed_over" && e.handover_status !== "accepted",
        );
      if (busy) return false;
    }
    if (role === "hospital" && n.type === "hospital_alert") {
      const p = app.profile || {};
      const canTakeMore = p.accepting !== false && p.er_status !== "diverting" && (p.beds_available ?? 1) > 0;
      if (!canTakeMore) return false;
    }
    return true;
  }

  const unread = () => Object.values(data.notifications).filter((n) => !n.read).sort((a, b) => b.created_ms - a.created_ms);
  function drawBell() {
    const u = unread();
    if (u.length) bellBtn.replaceChildren("Alerts", h("span", { class: "count" }, String(u.length)));
    else bellBtn.textContent = "Alerts";
    let played = false;
    for (const n of u) {
      const toastsOn = localStorage.getItem("jr_notifications") !== "0";
      if (!seen.has(n.id) && seeded && toastsOn && shouldPopup(n)) {
        toast(`${n.title}: ${n.body}`);
        if (!played) { played = true; playAlertTone(); }
      }
      seen.add(n.id);
    }
    if (!panel.hidden) drawPanel();
  }
  drawBell();
  function drawPanel() {
    const all = Object.values(data.notifications).sort((a, b) => b.created_ms - a.created_ms).slice(0, 15);
    const uCount = unread().length;
    const actions = h("div", { class: "row" },
      uCount ? h("button", {
        type: "button",
        class: "btn sm ghost",
        onclick: async (ev) => {
          ev.stopPropagation();
          await api("/notifications/read-all", { method: "POST" }).catch(() => {});
          await refreshNow();
        },
      }, "Mark all read") : null,
      all.length ? h("button", {
        type: "button",
        class: "btn sm ghost",
        onclick: async (ev) => {
          ev.stopPropagation();
          await api("/notifications/clear", { method: "POST" }).catch(() => {});
          data.notifications = {};
          drawBell();
          await refreshNow();
        },
      }, "Clear all") : null);
    panel.replaceChildren(activitiesCard({
      title: uCount ? `${uCount} New ${uCount === 1 ? "Activity" : "Activities"}` : "Recent Alerts",
      subtitle: "Click an alert to mark read",
      emptyText: "No alerts yet.",
      fullWidth: true,
      headerRight: (uCount || all.length) ? actions : null,
      activities: all.map((n) => ({
        title: n.title,
        desc: n.body,
        time: ago(n.created_ms),
        unread: !n.read,
        onClick: () => !n.read && api(`/notifications/${n.id}/read`, { method: "POST" }).then(() => refreshNow()).catch(() => {}),
      })),
    }));
  }
  function toggleBell() {
    panel.hidden = !panel.hidden;
    bellBtn.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) drawPanel();
  }
  const onDocClick = (ev) => {
    if (!panel.hidden && !bellwrap.contains(ev.target)) {
      panel.hidden = true;
      bellBtn.setAttribute("aria-expanded", "false");
    }
  };
  const onDocKey = (ev) => {
    if (ev.key === "Escape" && !panel.hidden) {
      panel.hidden = true;
      bellBtn.setAttribute("aria-expanded", "false");
      bellBtn.focus();
    }
  };
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onDocKey);

  startWatching(app.user.role, app.user.uid);
  syncRoleGps();
  offChange = onChange(() => { drawBell(); syncRoleGps(); active?.update?.(); });
  setTimeout(() => { seeded = true; }, 2000);
  const tick = setInterval(() => active?.update?.(), 5000);
  app.teardown = () => {
    offChange?.();
    clearInterval(tick);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onDocKey);
    window.removeEventListener("resize", syncNavPill);
    stopAllGps();
    active?.destroy?.();
  };

  const side = h("aside", { class: "side" },
    h("div", { class: "brand" }, "Jeevan", h("b", {}, "Risk"), " OS"),
    nav,
    h("div", { class: "who" },
      h("div", {}, app.user.name),
      h("div", {}, ROLE_NAME[app.user.role]),
      h("button", { type: "button", class: "btn sm", onclick: () => { offChange?.(); logout(); } }, "Sign out")));

  const bellwrap = h("div", { class: "bellwrap" }, bellBtn, panel);
  const shell = h("div", { class: "shell" }, side, h("div", {}, main));
  main.append(h("div", { class: "topbar" }, title, bellwrap), body);
  go(views[0].key);
  drawBell();
  return shell;
}
