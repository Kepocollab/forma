() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const view = { left: 0, top: 0, right: vw, bottom: vh };

  const cls = (el) => (typeof el.className === "string" ? el.className : el.getAttribute("class") || "");
  const labelOf = (el) => (el.getAttribute("aria-label") || el.getAttribute("data-testid") || el.getAttribute("name") || (el.textContent || "").replace(/\s+/g, " ").trim() || el.tagName).slice(0, 48);

  function rectOf(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  function clip(a, b) {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.right, b.right);
    const bottom = Math.min(a.bottom, b.bottom);
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  function visibleBox(el) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return null;
    if (el.closest("[inert]")) return null;
    let box = clip(rectOf(el), view);
    if (box.width < 1 || box.height < 1) return null;
    let node = el.parentElement;
    while (node && node !== document.documentElement) {
      const s = getComputedStyle(node);
      if (/(auto|scroll|hidden|clip)/.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) {
        box = clip(box, rectOf(node));
        if (box.width < 1 || box.height < 1) return null;
      }
      node = node.parentElement;
    }
    return box;
  }
  function paints(el) {
    const s = getComputedStyle(el);
    if (s.backgroundImage && s.backgroundImage !== "none") return true;
    const bg = s.backgroundColor || "";
    if (bg && bg !== "transparent" && !/^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(bg)) return true;
    if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none") return true;
    return Boolean(s.boxShadow && s.boxShadow !== "none");
  }
  function atmosphere(el, box) {
    const name = cls(el);
    if (el.tagName === "CANVAS") return true;
    if (/aurora|forma-theme-veil|send-fx|\bphx\b|fm-bg|pixel-backdrop|lattice/.test(name)) return true;
    return box.width * box.height > vw * vh * 0.72;
  }
  function inOverlay(el) {
    return Boolean(el.closest(".fs-popup, [role='dialog'], [role='menu'], [aria-modal='true']"));
  }

  const named = ".forma-arrive-dock, .forma-dock-shell, .forma-toast, .forma-toast-anchor, .forma-lq, [data-testid='forma-toast'], [data-testid*='banner' i], [class*='banner' i]";
  const chrome = [];
  const seen = new Set();
  const add = (el) => {
    if (!el || seen.has(el) || inOverlay(el)) return;
    const box = visibleBox(el);
    if (!box || atmosphere(el, box)) return;
    const style = getComputedStyle(el);
    const floating = style.position === "fixed" || style.position === "sticky";
    const namedChrome = el.matches(named);
    if (!floating && !namedChrome) return;
    if (style.pointerEvents === "none" && !paints(el)) return;
    seen.add(el);
    chrome.push(el);
  };
  document.querySelectorAll(named).forEach(add);
  document.body.querySelectorAll("*").forEach((el) => {
    const style = getComputedStyle(el);
    if (style.position === "fixed" || style.position === "sticky") add(el);
  });

  const controls = [...document.querySelectorAll("input, textarea, select, button, [role='slider'], [role='checkbox'], [role='radio'], [role='switch'], [role='button']")]
    .filter((el) => {
      if (el.matches("input[type='hidden']")) return false;
      return visibleBox(el) !== null;
    });

  const occlusions = [];
  const recorded = new Set();
  for (const layer of chrome) {
    const layerBox = visibleBox(layer);
    if (!layerBox) continue;
    const passThrough = getComputedStyle(layer).pointerEvents === "none";
    for (const control of controls) {
      if (layer === control || layer.contains(control) || control.contains(layer)) continue;
      const controlBox = visibleBox(control);
      if (!controlBox) continue;
      const left = Math.max(layerBox.left, controlBox.left);
      const top = Math.max(layerBox.top, controlBox.top);
      const right = Math.min(layerBox.right, controlBox.right);
      const bottom = Math.min(layerBox.bottom, controlBox.bottom);
      const width = right - left;
      const height = bottom - top;
      if (width <= 0.5 || height <= 0.5) continue;
      let covered = passThrough;
      if (!covered) {
        const points = [[(left + right) / 2, (top + bottom) / 2], [left + 0.5, top + 0.5], [right - 0.5, bottom - 0.5]];
        covered = points.some(([x, y]) => {
          const stack = document.elementsFromPoint(x, y);
          const layerAt = stack.findIndex((el) => el === layer || layer.contains(el));
          const controlAt = stack.findIndex((el) => el === control || control.contains(el));
          return layerAt >= 0 && controlAt >= 0 && layerAt < controlAt;
        });
      }
      if (!covered) continue;
      const detail = `${labelOf(layer)} overlaps ${labelOf(control)} by ${width.toFixed(1)}×${height.toFixed(1)}px`;
      if (recorded.has(detail)) continue;
      recorded.add(detail);
      occlusions.push(detail);
      if (occlusions.length >= 8) break;
    }
    if (occlusions.length >= 8) break;
  }

  const excess = (el) => (el ? Math.round((el.scrollWidth - el.clientWidth) * 10) / 10 : 0);
  const logo = document.querySelector(".fs-logo");
  return {
    overflow: {
      document: excess(document.documentElement),
      body: excess(document.body),
      stage: excess(document.querySelector(".forma-arrive-stage")),
    },
    selects: document.querySelectorAll("select").length,
    occlusions,
    reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    logoTransition: logo ? getComputedStyle(logo).transitionDuration : "",
    theme: document.documentElement.dataset.theme || "",
  };
}
