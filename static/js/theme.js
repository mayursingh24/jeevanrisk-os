// Shared multi-theme manager: "light" | "dark" | "auto" (tracks OS preference live).
const STORAGE_KEY = "jr_theme";
const LEGACY_KEY = "jr_dark_theme";

const media = window.matchMedia?.("(prefers-color-scheme: dark)");
const listeners = new Set();

export function getThemePref() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === "light" || raw === "dark" || raw === "auto") return raw;
  if (localStorage.getItem(LEGACY_KEY) === "1") return "dark";
  return "light";
}

export function resolveTheme(pref = getThemePref()) {
  if (pref === "auto") return media?.matches ? "dark" : "light";
  return pref;
}

export function applyTheme(pref = getThemePref()) {
  const resolved = resolveTheme(pref);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themePref = pref;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#070A12" : "#F5F7FA");
  listeners.forEach((fn) => {
    try { fn(pref, resolved); } catch { /* ignore */ }
  });
  return resolved;
}

export function setThemePref(pref) {
  const next = pref === "dark" || pref === "auto" ? pref : "light";
  localStorage.setItem(STORAGE_KEY, next);
  return applyTheme(next);
}

export function onThemeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function initTheme() {
  applyTheme(getThemePref());
  media?.addEventListener?.("change", () => {
    if (getThemePref() === "auto") applyTheme("auto");
  });
}

// Compact accessible segmented control: Light | Dark | Auto (or cycles cleanly on narrow mobile)
export function themeSwitcher(compact = false) {
  const wrap = document.createElement("div");
  wrap.className = "theme-seg" + (compact ? " compact" : "");
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Color theme");

  const opts = [
    ["light", "Light"],
    ["dark", "Dark"],
    ["auto", "Auto"],
  ];

  const btns = opts.map(([value, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.themeOpt = value;
    b.setAttribute("aria-pressed", String(getThemePref() === value));
    b.addEventListener("click", () => setThemePref(value));
    wrap.append(b);
    return b;
  });

  const sync = (pref) => {
    btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeOpt === pref)));
  };
  onThemeChange((pref) => sync(pref));
  return wrap;
}
