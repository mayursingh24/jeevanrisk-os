// Zero-dependency Motion Primitives & 21st.dev-inspired interaction helpers.
// GPU-composited (transform, opacity, filter) and strictly honors prefers-reduced-motion.

const prefersReduced = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

const canHoverFine = () =>
  window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches ?? false;

// ScrollProgress: 2px hairline bar scaled with transform: scaleX() along the sticky header.
export function attachScrollProgress(barEl) {
  if (!barEl) return () => {};
  let ticking = false;
  const cleanup = () => {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
  };
  const update = () => {
    ticking = false;
    if (!barEl.isConnected) { cleanup(); return; }
    const doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - doc.clientHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / max));
    barEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  requestAnimationFrame(update);
  return cleanup;
}

// Spotlight: subtle cursor-tracking radial tint inside marked cards (.mp-spotlight).
export function initSpotlight(el) {
  if (!el || prefersReduced() || !canHoverFine()) return;
  el.classList.add("mp-spotlight");
  el.addEventListener("pointermove", (ev) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mp-x", `${(ev.clientX - r.left).toFixed(1)}px`);
    el.style.setProperty("--mp-y", `${(ev.clientY - r.top).toFixed(1)}px`);
    el.style.setProperty("--mp-o", "1");
  });
  el.addEventListener("pointerleave", () => {
    el.style.setProperty("--mp-o", "0");
  });
}

// Magnetic: ultra-subtle cursor attraction (max ±maxPx) for a hero primary action.
export function attachMagnetic(el, maxPx = 4) {
  if (!el || prefersReduced() || !canHoverFine()) return;
  el.classList.add("mp-magnetic");
  el.addEventListener("pointermove", (ev) => {
    const r = el.getBoundingClientRect();
    const dx = (ev.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const dy = (ev.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const tx = Math.max(-maxPx, Math.min(maxPx, dx * maxPx));
    const ty = Math.max(-maxPx, Math.min(maxPx, dy * maxPx));
    el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
  });
  el.addEventListener("pointerleave", () => {
    el.style.transform = "";
  });
}

// InView: one-shot IntersectionObserver blur-rise reveal (.mp-inview).
export function observeInView(root = document) {
  const nodes = [...root.querySelectorAll("[data-mp-inview]")];
  if (!nodes.length) return;
  if (prefersReduced() || !("IntersectionObserver" in window)) {
    nodes.forEach((n) => n.classList.add("is-visible"));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: "0px 0px -24px 0px" });
  nodes.forEach((n) => io.observe(n));
}

// TextEffect: splits a heading into word spans for a crisp blur-and-rise hero entrance.
export function textEffectWords(el, text, stepMs = 42) {
  el.textContent = "";
  if (prefersReduced()) {
    el.textContent = text;
    return el;
  }
  const words = text.split(/\s+/);
  words.forEach((word, i) => {
    const span = document.createElement("span");
    span.className = "mp-word";
    span.style.animationDelay = `${i * stepMs}ms`;
    span.textContent = word;
    el.append(span);
    if (i < words.length - 1) el.append(document.createTextNode(" "));
  });
  return el;
}

// TransitionPanel: smooth blur + fade-rise swap when tab content changes.
export function transitionPanelSwap(panelEl, buildContent) {
  if (!panelEl) return;
  if (prefersReduced()) {
    panelEl.replaceChildren(...buildContent());
    return;
  }
  panelEl.classList.add("mp-panel-swapping");
  requestAnimationFrame(() => {
    panelEl.replaceChildren(...buildContent());
    panelEl.classList.remove("mp-panel-swapping");
    panelEl.classList.add("mp-panel-enter");
    setTimeout(() => panelEl.classList.remove("mp-panel-enter"), 260);
  });
}
