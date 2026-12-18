import { api } from "../api.js";
import { logout } from "../firebase.js";
import { app } from "../state.js";
import { data } from "../store.js";
import { ago, activitiesCard, compressImageFile, confirmDialog, field, h, runActionButton, svgIcon, switchList, toast } from "../ui.js";

const ROLE_TITLES = {
  victim: "Emergency Reporter",
  volunteer: "Volunteer Responder",
  fleet: "Ambulance / Fleet Operator",
  hospital: "Hospital Staff",
  admin: "Platform Administrator",
};

function initials(name) {
  return (name || "JR").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "JR";
}

function openEditModal(u, onSaved) {
  const name = h("input", { type: "text", value: u.name, maxlength: 80, required: true });
  const phone = h("input", { type: "tel", value: u.phone, maxlength: 20, required: true });
  let photoUrl = u.photo_url || app.profile?.driver_photo || "";
  const photoPreview = h("div", { class: "driver-avatar" },
    photoUrl ? h("img", { src: photoUrl, alt: u.name }) : initials(u.name));
  const photoInput = h("input", {
    type: "file",
    accept: "image/*",
    style: "display:none",
    onchange: async () => {
      const f = photoInput.files?.[0];
      if (!f) return;
      try {
        photoUrl = await compressImageFile(f, 200);
        photoPreview.replaceChildren(h("img", { src: photoUrl, alt: u.name }));
      } catch (ex) { err.textContent = ex.message; }
    },
  });
  const err = h("p", { class: "error", role: "alert" });
  const overlay = h("div", { class: "modal-backdrop", role: "dialog", "aria-modal": "true" });
  const close = () => overlay.remove();

  const saveAction = runActionButton({
    label: "Save Changes",
    type: "submit",
    cls: "primary",
    errEl: err,
    okMsg: "Profile updated",
    steps: [
      { label: "Validating" },
      { label: "Saving Profile" },
    ],
    fn: async () => {
      const r = await api("/me", { method: "PATCH", body: { name: name.value, phone: phone.value, photo_url: photoUrl } });
      app.user = r.user;
      if (r.profile) app.profile = r.profile;
      close();
      onSaved();
      return r;
    },
  });

  overlay.append(h("div", { class: "panel modal-card" },
    h("div", { class: "row mb-16", style: "justify-content:space-between" },
      h("h2", {}, "Edit Profile"),
      h("button", { type: "button", class: "btn ghost sm", onclick: close, "aria-label": "Close" }, svgIcon("M18 6L6 18M6 6l12 12", 16))),
    h("form", { onsubmit: saveAction.execute },
      h("div", { class: "field" },
        h("label", {}, "Profile photo"),
        h("div", { class: "row" },
          photoPreview,
          photoInput,
          h("button", { type: "button", class: "btn sm", onclick: () => photoInput.click() }, "Upload Photo"),
          h("button", {
            type: "button",
            class: "btn ghost sm",
            onclick: () => { photoUrl = ""; photoPreview.replaceChildren(initials(u.name)); },
          }, "Remove"))),
      field("Full name", name),
      field("Contact phone", phone),
      err,
      h("div", { class: "row", style: "justify-content:flex-end;margin-top:1rem" },
        h("button", { type: "button", class: "btn", onclick: close }, "Cancel"),
        saveAction.el))));

  overlay.addEventListener("click", (ev) => { if (ev.target === overlay) close(); });
  document.body.append(overlay);
}

export function profileView() {
  const stage = h("div", { class: "profile-stage" });

  function renderCard() {
    const u = app.user;
    const p = app.profile;
    const verified = p?.verified ?? u.verified;
    const privacy = localStorage.getItem("jr_privacy") === "1";
    const mask = (v) => (!v ? "Not set" : privacy ? v.slice(0, 2) + "••••" + v.slice(-2) : v);

    const editBtn = h("button", {
      type: "button",
      class: "btn primary",
      style: "width:100%",
      onclick: () => openEditModal(u, renderCard),
    }, svgIcon("M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z", 17), "Edit Profile");

    const prefs = switchList("Manage your preferences:", [
      {
        id: "pref-privacy",
        label: "Privacy Mode",
        iconPath: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
        checked: privacy,
        onChange: (on) => { localStorage.setItem("jr_privacy", on ? "1" : "0"); renderCard(); },
      },
      {
        id: "pref-notifs",
        label: "Notifications",
        iconPath: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0",
        checked: localStorage.getItem("jr_notifications") !== "0",
        onChange: (on) => { localStorage.setItem("jr_notifications", on ? "1" : "0"); },
      },
      {
        id: "pref-dark",
        label: "Dark Theme",
        iconPath: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
        checked: document.documentElement.getAttribute("data-theme") === "dark",
        onChange: (on) => {
          localStorage.setItem("jr_dark_theme", on ? "1" : "0");
          if (on) document.documentElement.setAttribute("data-theme", "dark");
          else document.documentElement.removeAttribute("data-theme");
        },
      },
    ]);

    const avatarSrc = u.photo_url || p?.driver_photo || "";
    const accountActions = h("div", { class: "profile-card account-actions" },
      h("h3", { style: "margin-bottom:10px;text-align:left" }, "Account"),
      h("div", { class: "row", style: "justify-content:space-between;width:100%" },
        h("button", {
          type: "button",
          class: "btn",
          style: "flex:1",
          onclick: () => logout(),
        }, svgIcon("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9", 16), "Sign out"),
        h("button", {
          type: "button",
          class: "btn danger",
          style: "flex:1",
          onclick: async () => {
            const ok = await confirmDialog({
              title: "Delete Account",
              message: "Permanently delete your JeevanRisk OS account and profile? This action cannot be undone.",
              confirmLabel: "Delete Account",
              danger: true,
            });
            if (!ok) return;
            try {
              await api("/me", { method: "DELETE" });
              toast("Account deleted");
              await logout();
            } catch (ex) {
              toast(ex.message || "Could not delete account", "error");
            }
          },
        }, svgIcon("M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", 16), "Delete account")));

    stage.replaceChildren(
      h("div", { class: "profile-card" },
        h("div", { class: "profile-avatar" }, avatarSrc ? h("img", { src: avatarSrc, alt: u.name }) : initials(u.name)),
        h("h2", { class: "profile-name" }, u.name),
        h("p", { class: "profile-role" }, ROLE_TITLES[u.role] || u.role),
        h("div", { class: "profile-meta" },
          h("div", {}, h("span", {}, "Email"), h("span", {}, mask(u.email || "Demo account"))),
          h("div", {}, h("span", {}, "Phone"), h("span", {}, mask(u.phone))),
          h("div", {}, h("span", {}, "Status"), h("span", {}, verified ? h("span", { class: "tag good" }, "Verified") : h("span", { class: "tag warn" }, "Pending"))),
          u.updated_ms ? h("div", {}, h("span", {}, "Updated"), h("span", {}, ago(u.updated_ms))) : null),
        editBtn),
      prefs,
      accountActions);
  }

  renderCard();
  return { el: stage };
}

const NOTIF_ICONS = {
  volunteer_request: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0",
  volunteer_accepted: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3",
  dispatched: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8z",
  dispatch: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8z",
  handover: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  handover_accepted: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3",
  completed: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3",
  verification: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
};
const DEFAULT_NOTIF_ICON = "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z";

export function notificationsView() {
  const stage = h("div", { class: "act-stage" });

  function update() {
    const all = Object.values(data.notifications).sort((a, b) => b.created_ms - a.created_ms);
    const unreadCount = all.filter((n) => !n.read).length;
    const titleText = unreadCount
      ? `${unreadCount} New ${unreadCount === 1 ? "Activity" : "Activities"}`
      : `${all.length} ${all.length === 1 ? "Activity" : "Activities"}`;

    const markAllBtn = unreadCount ? h("button", {
      type: "button",
      class: "btn sm",
      onclick: (ev) => { ev.stopPropagation(); api("/notifications/read-all", { method: "POST" }).catch(() => {}); },
    }, "Mark all read") : null;

    stage.replaceChildren(activitiesCard({
      title: titleText,
      subtitle: "What's happening around your dispatches",
      emptyText: "No notifications yet.",
      headerRight: markAllBtn,
      activities: all.map((n) => ({
        iconPath: NOTIF_ICONS[n.type] || DEFAULT_NOTIF_ICON,
        title: n.title,
        desc: n.body,
        time: ago(n.created_ms),
        unread: !n.read,
        onClick: () => !n.read && api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {}),
      })),
    }));
  }
  return { el: stage, update };
}
