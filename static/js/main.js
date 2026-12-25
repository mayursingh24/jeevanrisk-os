import { api } from "./api.js";
import { auth, initDemoFirebase, initFirebase, logout, watchAuth } from "./firebase.js";
import { renderShell } from "./shell.js";
import { app } from "./state.js";
import { stopWatching } from "./store.js";
import { h } from "./ui.js";
import { renderLogin, renderSetup } from "./views/auth.js";
import { renderLanding } from "./views/landing.js";

const root = document.getElementById("app");
const show = (...nodes) => root.replaceChildren(...nodes);

const savedTheme = localStorage.getItem("jr_theme");
if (savedTheme === "dark" || (!savedTheme && localStorage.getItem("jr_dark_theme") === "1")) {
  document.documentElement.setAttribute("data-theme", "dark");
}

function problem(title, detail, retry) {
  return h("div", { class: "authwrap" }, h("div", { class: "panel authcard" }, h("h1", {}, title), h("p", {}, detail),
    h("div", { class: "row" }, retry ? h("button", { class: "btn primary", onclick: retry }, "Try again") : null,
      auth?.currentUser ? h("button", { class: "btn", onclick: logout }, "Sign out") : null)));
}

function showAuth(mode = "in") {
  show(renderLogin(mode, () => show(renderLanding(showAuth))));
}

async function onAuth(fbUser) {
  if (!fbUser) {
    app.teardown?.();
    app.teardown = null;
    stopWatching();
    show(renderLanding(showAuth));
    return;
  }
  try {
    const me = await api("/me");
    Object.assign(app, { user: me.user, profile: me.profile });
    show(renderShell());
  } catch (err) {
    if (err.code === "not_registered") show(renderSetup(app, () => onAuth(auth.currentUser)));
    else if (err.status === 403) show(problem("Access Denied", err.message, () => onAuth(auth.currentUser)));
    else show(problem("Could not load your account", err.message, () => onAuth(auth.currentUser)));
  }
}

async function boot() {
  show(h("p", { class: "boot" }, "Loading JeevanRisk OS"));
  try {
    [app.cfg, app.meta] = await Promise.all([fetch("/api/config").then((r) => r.json()), fetch("/api/meta").then((r) => r.json())]);
  } catch {
    show(problem("Cannot reach the server", "Check that the Flask app is running.", boot));
    return;
  }
  if (!app.cfg.demoMode && !app.cfg.firebase?.apiKey) {
    show(problem("Firebase is not configured", "Set the FIREBASE_WEB_* values in .env and restart the server. See the README."));
    return;
  }
  if (app.cfg.demoMode) initDemoFirebase();
  else initFirebase(app.cfg.firebase);
  watchAuth(onAuth);
}
boot();
