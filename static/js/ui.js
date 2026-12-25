// Tiny DOM helpers. No framework: h("div", {class: "x"}, child, child) builds an element.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false || k === "value") continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = (k) => {
    if (k == null || k === false) return;
    if (Array.isArray(k)) k.forEach(add);
    else el.append(k.nodeType ? k : document.createTextNode(String(k)));
  };
  kids.forEach(add);
  if (attrs && attrs.value != null) el.value = attrs.value;
  return el;
}

export function toast(msg, kind = "") {
  const t = h("div", {
    class: "toast " + kind,
    role: kind === "error" ? "alert" : "status",
    title: "Click to dismiss",
  }, msg);
  let removed = false;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    t.classList.add("leaving");
    setTimeout(() => t.remove(), 200);
  };
  t.addEventListener("click", dismiss);
  document.getElementById("toasts").append(t);
  setTimeout(dismiss, kind === "error" ? 7000 : 3500);
}

export async function run(btn, fn, okMsg, errEl) {
  if (btn) btn.disabled = true;
  if (errEl) errEl.textContent = "";
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    window.dispatchEvent(new CustomEvent("jr:sync"));
    return r === undefined ? true : r;
  } catch (e) {
    if (errEl) errEl.textContent = e.message;
    else toast(e.message || "Something went wrong", "error");
    return null;
  } finally {
    if (btn) btn.disabled = false;
  }
}

export const btn = (label, onclick, cls = "") => h("button", { type: "button", class: "btn " + cls, onclick }, label);

export function field(label, control, hint) {
  const id = "f" + Math.random().toString(36).slice(2, 8);
  if (control.tagName) control.id = control.id || id;
  const wrapped = control.tagName === "TEXTAREA" ? h("div", { class: "jr-trail-wrap" }, control) : control;
  return h("div", { class: "field" }, h("label", { for: control.id }, label), wrapped, hint && h("span", { class: "hint" }, hint));
}

export function chips({ name, options, value, multi = false, cls = () => "" }) {
  const type = multi ? "checkbox" : "radio";
  const sel = new Set([].concat(value ?? []));
  const el = h("div", { class: "chips", role: multi ? "group" : "radiogroup" },
    options.map(([v, label]) => h("label", { class: "chip " + cls(v) },
      h("input", { type, name, value: v, checked: sel.has(v) }), h("span", {}, label))));
  return {
    el,
    get() {
      const on = [...el.querySelectorAll("input:checked")].map((i) => i.value);
      return multi ? on : on[0] || null;
    },
  };
}

let dialogSeq = 0;

export function openDialog({ title, description = "", content, maxWidth, onClose } = {}) {
  dialogSeq += 1;
  const titleId = `jr-dialog-title-${dialogSeq}`;
  const descId = description ? `jr-dialog-desc-${dialogSeq}` : null;
  const prevFocus = document.activeElement;

  const overlay = h("div", {
    class: "jr-dialog-backdrop",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": titleId,
    "aria-describedby": descId,
  });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    overlay.classList.remove("open");
    overlay.classList.add("closing");
    setTimeout(() => {
      overlay.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
    }, 200);
    if (onClose) onClose();
  };

  const onKey = (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
    }
  };
  document.addEventListener("keydown", onKey);
  overlay.addEventListener("click", (ev) => { if (ev.target === overlay) close(); });

  const closeBtn = h("button", {
    type: "button",
    class: "jr-dialog-close",
    "aria-label": "Close dialog",
    onclick: close,
  }, svgIcon("M18 6L6 18M6 6l12 12", 16));

  const header = h("div", { class: "jr-dialog-header" },
    h("h2", { id: titleId, class: "jr-dialog-title" }, title),
    description ? h("p", { id: descId, class: "jr-dialog-desc" }, description) : null);

  const card = h("div", {
    class: "jr-dialog-content",
    style: maxWidth ? `width:min(${maxWidth}, 100%)` : null,
  }, closeBtn, header, typeof content === "function" ? content(close) : content);

  overlay.append(card);
  document.body.append(overlay);
  requestAnimationFrame(() => {
    overlay.classList.add("open");
    const firstAction = card.querySelector(".jr-dialog-actions button:last-child, .jr-dialog-close");
    firstAction?.focus?.();
  });
  return { overlay, card, close };
}

export function confirmDialog({ title, message, confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ans, closeFn) => {
      if (settled) return;
      settled = true;
      if (closeFn) closeFn();
      resolve(ans);
    };
    openDialog({
      title,
      description: message,
      onClose: () => {
        if (!settled) { settled = true; resolve(false); }
      },
      content: (close) => h("div", { class: "jr-dialog-actions" },
        h("button", { type: "button", class: "btn", onclick: () => finish(false, close) }, "Cancel"),
        h("button", { type: "button", class: "btn " + (danger ? "danger" : "primary"), onclick: () => finish(true, close) }, confirmLabel)),
    });
  });
}

export const STATUS = {
  reported: "Reported",
  dispatched: "Ambulance Assigned",
  on_scene: "On Scene",
  transporting: "Transporting",
  handed_over: "Handed Over",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const FLOW = ["reported", "dispatched", "on_scene", "transporting", "handed_over", "completed"];
export const ASSIGN = {
  ASSIGNED: "Assigned",
  EN_ROUTE: "En Route",
  ON_SCENE: "On Scene",
  PATIENT_PICKED_UP: "Patient Picked Up",
  EN_ROUTE_TO_HOSPITAL: "En Route to Hospital",
  COMPLETED: "Completed",
};
export const SEV = { low: "Low", moderate: "Moderate", high: "High", critical: "Critical" };

export const sevBadge = (s) => h("span", { class: "sev sev-" + s }, SEV[s] || s);

export function tracker(e) {
  if (e.status === "cancelled") return h("p", {}, h("span", { class: "tag bad" }, "Cancelled"));
  const now = FLOW.indexOf(e.status);
  return h("ol", { class: "tracker", "aria-label": "Progress" }, FLOW.map((s, i) =>
    h("li", { class: i < now ? "done" : i === now ? "now" : "", "aria-current": i === now ? "step" : null },
      h("span", { class: "dot" }), STATUS[s])));
}

export function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return new Date(ms).toLocaleDateString();
}
export const clock = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
export const telLink = (p) => h("a", { href: "tel:" + String(p).replace(/[^+\d]/g, "") }, p);

export function act(label, cls, fn, okMsg) {
  const b = h("button", { type: "button", class: "btn " + cls, onclick: () => run(b, fn, okMsg) }, label);
  return b;
}

const kept = new Map();
export const keep = (key, build) => { if (!kept.has(key)) kept.set(key, build()); return kept.get(key); };
export const forget = (key) => kept.delete(key);

export function svgIcon(d, size = 16) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", d);
  svg.append(p);
  return svg;
}

// Card-splitting accordion (Vanilla JS + CSS grid-template-rows spring transition)
export function splitAccordion(items, defaultOpenId = null) {
  let openId = defaultOpenId;
  const wrap = h("div", { class: "split-acc" });

  function render() {
    wrap.replaceChildren(...items.map((item) => {
      const isOpen = item.id === openId;
      const trigger = h("button", {
        type: "button",
        class: "split-trigger",
        "aria-expanded": String(isOpen),
        onclick: () => { openId = isOpen ? null : item.id; render(); },
      },
      h("span", { class: "lead" },
        h("span", { class: "ico" }, svgIcon(item.iconPath)),
        h("span", {}, item.title)),
      h("span", { class: "chev" }, svgIcon("M6 9l6 6 6-6", 16)));

      return h("div", { class: "split-item" + (isOpen ? " open" : "") },
        trigger,
        h("div", { class: "split-body-wrap" },
          h("div", { class: "split-body" },
            h("div", { class: "split-body-inner" }, item.content))));
    }));
  }
  render();
  return wrap;
}

// Action button with clean loading & optional stepped progress state
export function runActionButton({ label, type = "button", cls = "primary", fn, okMsg, errEl, steps = null }) {
  const b = h("button", { type, class: "btn run-btn " + cls }, label);

  async function execute(ev) {
    if (type === "submit") ev.preventDefault();
    if (b.disabled) return;
    b.disabled = true;
    b.classList.add("running");
    if (errEl) errEl.textContent = "";

    let stepTimer = null;
    if (Array.isArray(steps) && steps.length) {
      let i = 0;
      const showStep = () => {
        b.replaceChildren(h("span", { class: "step-pill" },
          h("span", { class: "step-dot", "aria-hidden": "true" }),
          steps[i].label + "..."));
      };
      showStep();
      stepTimer = setInterval(() => {
        if (i < steps.length - 1) {
          i += 1;
          showStep();
        }
      }, 950);
    } else {
      b.textContent = "Working...";
    }

    try {
      const r = await fn(ev);
      if (okMsg) toast(okMsg, "ok");
      if (r !== false) window.dispatchEvent(new CustomEvent("jr:sync"));
      return r === undefined ? true : r;
    } catch (e) {
      if (errEl) errEl.textContent = e.message;
      else toast(e.message || "Something went wrong", "error");
      return null;
    } finally {
      if (stepTimer) clearInterval(stepTimer);
      b.classList.remove("running");
      b.disabled = false;
      b.textContent = label;
    }
  }

  if (type === "button") b.addEventListener("click", execute);
  return { el: b, execute };
}

// Collapsible ActivitiesCard (Vanilla JS + CSS grid-template-rows spring transition)
export function activitiesCard({ headerIconPath, title, subtitle, activities = [], emptyText = "No activities yet.", defaultOpen = true, fullWidth = false, headerRight = null }) {
  let open = defaultOpen;
  const bellPath = headerIconPath || "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0";
  const card = h("div", { class: "act-card" + (open ? " open" : "") + (fullWidth ? " full" : "") });

  const toggleBtn = h("button", {
    type: "button",
    class: "act-head",
    "aria-expanded": String(open),
    onclick: () => {
      open = !open;
      card.classList.toggle("open", open);
      toggleBtn.setAttribute("aria-expanded", String(open));
    },
  },
  h("span", { class: "act-head-left" },
    h("span", { class: "act-bell-badge" }, svgIcon(bellPath, 22)),
    h("span", {},
      h("h2", { style: "font-size:1.1rem" }, title),
      h("span", { class: "muted small" }, subtitle))),
  h("span", { class: "act-chev" }, svgIcon("M6 9l6 6 6-6", 16)));

  const list = activities.length
    ? h("ul", { class: "act-list" }, activities.map((a) =>
      h("li", {
        class: "act-row" + (a.unread ? " unread" : ""),
        onclick: a.onClick || null,
      },
      h("div", { class: "act-row-left" },
        h("span", { class: "act-ico" }, svgIcon(a.iconPath || "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", 18)),
        h("div", {},
          h("strong", {}, a.title),
          a.desc ? h("div", { class: "small muted" }, a.desc) : null)),
      h("span", { class: "act-time" }, a.time || ""))))
    : h("p", { class: "empty", style: "margin:0" }, emptyText);

  card.append(
    h("div", { class: "act-head-wrap" }, toggleBtn, headerRight),
    h("div", { class: "act-body-wrap" },
      h("div", { class: "act-body" }, list)));

  return card;
}

// FluidTabs: pill-shaped tab bar with smooth gliding active pill indicator
export function fluidTabs({ tabs, value, onChange, fullWidth = false }) {
  let activeId = value ?? tabs[0]?.id;
  const pill = h("span", { class: "fluid-pill", "aria-hidden": "true" });
  const wrap = h("div", { class: "fluid-tabs" + (fullWidth ? " full" : ""), role: "tablist" }, pill);
  const btns = new Map();

  function positionPill() {
    const btnEl = btns.get(activeId);
    if (!btnEl) return;
    pill.style.width = btnEl.offsetWidth + "px";
    pill.style.transform = `translateX(${btnEl.offsetLeft}px)`;
  }

  tabs.forEach((t) => {
    const b = h("button", {
      type: "button",
      role: "tab",
      class: "fluid-tab",
      "aria-selected": String(t.id === activeId),
      onclick: () => {
        if (activeId === t.id) return;
        activeId = t.id;
        btns.forEach((el, id) => el.setAttribute("aria-selected", String(id === activeId)));
        positionPill();
        onChange?.(activeId);
      },
    }, t.iconPath ? svgIcon(t.iconPath, 17) : null, h("span", {}, t.label));
    btns.set(t.id, b);
    wrap.append(b);
  });

  requestAnimationFrame(positionPill);
  window.addEventListener("resize", positionPill, { passive: true });
  return {
    el: wrap,
    get: () => activeId,
    set(id) {
      activeId = id;
      btns.forEach((el, k) => el.setAttribute("aria-selected", String(k === activeId)));
      positionPill();
    },
  };
}

// Pill Switch + Switch12 Preference List
export function switchControl({ id, checked = false, onChange }) {
  const input = h("input", { type: "checkbox", id, checked });
  if (onChange) input.addEventListener("change", () => onChange(input.checked));
  return {
    el: h("span", { class: "jr-switch" }, input, h("span", { class: "jr-switch-track" })),
    input,
  };
}

export function switchList(legendText, items) {
  return h("fieldset", { class: "pref-fieldset" },
    h("legend", {}, legendText),
    h("ul", { class: "pref-list" }, items.map((item) => {
      const sw = switchControl({ id: item.id, checked: item.checked, onChange: item.onChange });
      return h("li", {},
        h("label", { class: "pref-row", for: item.id },
          h("span", { class: "pref-label" },
            item.iconPath ? svgIcon(item.iconPath, 16) : null,
            h("span", {}, item.label)),
          sw.el));
    })));
}

// InfiniteSlider: seamless horizontal marquee with pause-on-hover and reverse option
export function infiniteSlider({ items, gap = 24, reverse = false }) {
  const makeItem = (it) => h("div", { class: "inf-slide" },
    it.iconPath ? svgIcon(it.iconPath, 18) : null,
    h("span", {}, it.label));
  const track = h("div", {
    class: "inf-track" + (reverse ? " reverse" : ""),
    style: `--inf-gap:${gap}px`,
  },
  ...items.map(makeItem),
  ...items.map((it) => {
    const clone = makeItem(it);
    clone.setAttribute("aria-hidden", "true");
    return clone;
  }));
  return h("div", { class: "inf-slider" }, track);
}

export function compressImageFile(file, maxSize = 200) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Select an image file (PNG, JPEG, or WebP)."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const hPx = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = hPx;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, hPx);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
