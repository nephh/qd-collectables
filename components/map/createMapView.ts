/**
 * Pan/zoom map: a rendered top-down image with markers in world coordinates.
 * Images come from tools/render_maps.py; world X points up, world Y to the right.
 */

const SVG = "http://www.w3.org/2000/svg";

export interface MapImage {
  file: string;
  /** [xmin, xmax, ymin, ymax] in world units */
  bounds: [number, number, number, number];
  res: number;
  size: [number, number];
}

export interface Marker {
  x: number;
  y: number;
  /** Height (world units); only the 3D map uses it. */
  z?: number;
  kind: "missing" | "got" | "unknown" | "save" | "teleporter";
  /** Always-visible label next to the marker. */
  label?: string;
  /** Hover tooltip; the first line is shown in bold. */
  title: string;
  /** Icon shown in the tooltip. */
  icon?: string | null;
  selected?: boolean;
  /** Draw larger and on top (e.g. the selected item's nearest save point). */
  emphasis?: boolean;
  onClick?: () => void;
}

/** A dashed line between two world positions, e.g. item → nearest save point. */
export interface Link {
  from: { x: number; y: number; z?: number };
  to: { x: number; y: number; z?: number };
}

export interface MapView {
  el: HTMLElement;
  /** Centre on a world position at a zoom factor (1 = whole image fits). */
  focus(x: number, y: number, zoom?: number): void;
  /** Frame a set of world positions, with a margin, never zooming in closer than `minWidthPx` image pixels. */
  fitTo(points: { x: number; y: number; z?: number }[], minWidthPx?: number): void;
  highlight(m: Marker | null): void;
  /** Stop watching the element's size (when it's removed). */
  destroy(): void;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function createMapView(img: MapImage, markers: Marker[], opts: { height?: number; links?: Link[] } = {}): MapView {
  const [W, H] = img.size;
  const [, xmax, ymin] = img.bounds;
  const toPx = (x: number, y: number) => ({ c: (y - ymin) / img.res, r: (xmax - x) / img.res });

  const wrap = document.createElement("div");
  wrap.className = "mapview";
  wrap.style.height = `${opts.height ?? 420}px`;
  const root = svg("svg", { preserveAspectRatio: "xMidYMid meet" });
  root.append(svg("image", { href: `/maps/${img.file}`, x: 0, y: 0, width: W, height: H }));
  const linkLayer = svg("g", { class: "links" });
  const layer = svg("g");
  root.append(linkLayer, layer);

  const tip = document.createElement("div");
  tip.className = "map-tip";
  tip.hidden = true;

  // View box state (in image pixels). Its aspect follows the container.
  let vx = 0, vy = 0, vw = W, vh = H;
  const aspect = () => {
    const rect = wrap.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect.height / rect.width : H / W;
  };
  /** Fit the whole image in view. */
  const fit = () => {
    const a = aspect();
    if (W * a >= H) { vw = W; vh = W * a; vx = 0; vy = (H - vh) / 2; }
    else { vh = H; vw = H / a; vy = 0; vx = (W - vw) / 2; }
  };
  const scaleNow = () => {
    const rect = root.getBoundingClientRect();
    return rect.width > 0 ? Math.max(vw / rect.width, vh / rect.height) : vw / 600;
  };

  // ---- links
  const lines = (opts.links ?? []).map((l) => {
    const a = toPx(l.from.x, l.from.y), b = toPx(l.to.x, l.to.y);
    const line = svg("line", { x1: a.c, y1: a.r, x2: b.c, y2: b.r });
    linkLayer.append(line);
    return line;
  });

  // ---- markers
  const items: { m: Marker; g: SVGGElement; dot: SVGElement; hit: SVGCircleElement; text?: SVGTextElement }[] = [];
  const order = [...markers].sort((a, b) => rank(a) - rank(b));
  for (const m of order) {
    const { c, r } = toPx(m.x, m.y);
    const g = svg("g", { class: `mk ${m.kind}${m.selected ? " sel" : ""}${m.emphasis ? " em" : ""}` });
    // Invisible, larger hover/click target so small markers are easy to hit.
    const hit = svg("circle", { class: "hit" });
    const dot = m.kind === "save" || m.kind === "teleporter" ? svg("rect") : svg("circle");
    g.append(hit, dot);
    let text: SVGTextElement | undefined;
    if (m.label) {
      text = svg("text");
      text.textContent = m.label;
      g.append(text);
    }
    g.addEventListener("pointerenter", (ev) => showTip(m, ev));
    g.addEventListener("pointermove", (ev) => moveTip(ev));
    g.addEventListener("pointerleave", () => { tip.hidden = true; });
    if (m.onClick) {
      g.style.cursor = "pointer";
      g.addEventListener("click", (e) => { e.stopPropagation(); m.onClick!(); });
    }
    g.dataset.name = m.title.split("\n")[0];
    g.dataset.c = String(c);
    g.dataset.r = String(r);
    layer.append(g);
    items.push({ m, g, dot, hit, text });
  }

  function showTip(m: Marker, ev: PointerEvent) {
    const [head, ...rest] = m.title.split("\n");
    tip.replaceChildren();
    if (m.icon) {
      const i = document.createElement("img");
      i.src = m.icon; i.alt = ""; i.className = "map-tip-icon";
      tip.append(i);
    }
    const b = document.createElement("strong");
    b.textContent = head;
    tip.append(b);
    for (const line of rest) {
      const d = document.createElement("div");
      d.textContent = line;
      tip.append(d);
    }
    tip.hidden = false;
    moveTip(ev);
  }
  function moveTip(ev: PointerEvent) {
    const rect = wrap.getBoundingClientRect();
    let x = ev.clientX - rect.left + 14, y = ev.clientY - rect.top + 14;
    // Keep inside the map box.
    x = Math.min(x, rect.width - tip.offsetWidth - 6);
    if (y + tip.offsetHeight > rect.height - 6) y = ev.clientY - rect.top - tip.offsetHeight - 10;
    tip.style.left = `${Math.max(6, x)}px`;
    tip.style.top = `${Math.max(6, y)}px`;
  }

  /** Markers keep a constant on-screen size regardless of zoom. */
  const layout = () => {
    const s = scaleNow();
    for (const { m, g, dot, hit, text } of items) {
      const c = Number(g.dataset.c), r = Number(g.dataset.r);
      const big = m.selected || g.classList.contains("hl");
      hit.setAttribute("cx", String(c)); hit.setAttribute("cy", String(r));
      hit.setAttribute("r", String(12 * s));
      if (dot instanceof SVGRectElement) {
        const h = (m.emphasis || big ? 8 : 6) * s;
        dot.setAttribute("x", String(c - h)); dot.setAttribute("y", String(r - h));
        dot.setAttribute("width", String(2 * h)); dot.setAttribute("height", String(2 * h));
        dot.setAttribute("transform", `rotate(45 ${c} ${r})`);
      } else {
        dot.setAttribute("cx", String(c)); dot.setAttribute("cy", String(r));
        dot.setAttribute("r", String((big ? 9 : m.kind === "got" ? 4 : 6) * s));
      }
      dot.setAttribute("stroke-width", String((big || m.emphasis ? 3 : 1.5) * s));
      if (text) {
        text.setAttribute("x", String(c + 12 * s)); text.setAttribute("y", String(r + 4 * s));
        text.setAttribute("font-size", String((m.emphasis ? 13 : 12) * s));
        text.setAttribute("stroke-width", String(3 * s));
      }
    }
    for (const line of lines) {
      line.setAttribute("stroke-width", String(2 * s));
      line.setAttribute("stroke-dasharray", `${6 * s} ${5 * s}`);
    }
  };

  const apply = () => {
    root.setAttribute("viewBox", `${vx} ${vy} ${vw} ${vh}`);
    layout();
  };

  const maxWidth = () => Math.max(W, H / aspect()) * 3;
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const nw = Math.min(Math.max(vw * factor, 60), maxWidth());
    const k = nw / vw;
    vx = cx - (cx - vx) * k; vy = cy - (cy - vy) * k;
    vw = nw; vh = vw * aspect();
    apply();
  };

  const toImage = (ev: { clientX: number; clientY: number }) => {
    const pt = root.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const ctm = root.getScreenCTM();
    return ctm ? pt.matrixTransform(ctm.inverse()) : { x: vx + vw / 2, y: vy + vh / 2 };
  };

  root.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const p = toImage(ev);
    zoomAt(ev.deltaY > 0 ? 1.25 : 0.8, p.x, p.y);
  }, { passive: false });

  let drag: { x: number; y: number; vx: number; vy: number } | null = null;
  root.addEventListener("pointerdown", (ev) => {
    if ((ev.target as Element).closest(".mk")) return;
    drag = { x: ev.clientX, y: ev.clientY, vx, vy };
    root.setPointerCapture(ev.pointerId);
    wrap.classList.add("dragging");
    tip.hidden = true;
  });
  root.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const s = scaleNow();
    vx = drag.vx - (ev.clientX - drag.x) * s;
    vy = drag.vy - (ev.clientY - drag.y) * s;
    apply();
  });
  const end = () => { drag = null; wrap.classList.remove("dragging"); };
  root.addEventListener("pointerup", end);
  root.addEventListener("pointercancel", end);

  // Zoom buttons for people without a wheel.
  const ctrls = document.createElement("div");
  ctrls.className = "map-ctrls";
  const btn = (label: string, title: string, fn: () => void) => {
    const b = document.createElement("button");
    b.textContent = label; b.title = title; b.type = "button";
    b.addEventListener("click", fn);
    ctrls.append(b);
  };
  btn("+", "Zoom in", () => zoomAt(0.7, vx + vw / 2, vy + vh / 2));
  btn("−", "Zoom out", () => zoomAt(1.4, vx + vw / 2, vy + vh / 2));
  btn("⤢", "Show everything", () => { fit(); apply(); });

  wrap.append(root, ctrls, tip);
  // Until the element has a size we can't know its aspect; remember any requested view
  // and apply it (or a fit) once it does.
  let pending: (() => void) | null = () => fit();
  const whenSized = (go: () => void) => {
    if (wrap.clientWidth > 0) { pending = null; go(); } else pending = go;
  };
  const observer = new ResizeObserver(() => {
    if (pending && wrap.clientWidth > 0) { const p = pending; pending = null; p(); }
    else vh = vw * aspect();
    apply();
  });
  observer.observe(wrap);
  fit();
  apply();

  let hl: SVGGElement | null = null;
  return {
    el: wrap,
    focus(x, y, zoom = 4) {
      whenSized(() => {
        const { c, r } = toPx(x, y);
        vw = Math.min(W, Math.max(60, W / zoom)); vh = vw * aspect();
        vx = c - vw / 2; vy = r - vh / 2;
        apply();
      });
    },
    fitTo(points, minWidthPx = 300) {
      whenSized(() => {
        const px = points.map((p) => toPx(p.x, p.y));
        const c0 = Math.min(...px.map((p) => p.c)), c1 = Math.max(...px.map((p) => p.c));
        const r0 = Math.min(...px.map((p) => p.r)), r1 = Math.max(...px.map((p) => p.r));
        const a = aspect();
        // 25% margin on each side so labels next to the markers stay visible.
        let w = Math.max((c1 - c0) * 1.5, ((r1 - r0) * 1.5) / a, minWidthPx);
        w = Math.min(w, maxWidth());
        vw = w; vh = w * a;
        vx = (c0 + c1) / 2 - vw / 2; vy = (r0 + r1) / 2 - vh / 2;
        apply();
      });
    },
    destroy() { observer.disconnect(); },
    highlight(m) {
      hl?.classList.remove("hl");
      hl = m ? items.find((i) => i.m === m)?.g ?? null : null;
      if (hl) { hl.classList.add("hl"); layer.append(hl); }
      layout();
    },
  };
}

function rank(m: Marker): number {
  // Draw order: landmarks, collected, missing, emphasised landmark, selected on top.
  if (m.selected) return 5;
  if (m.emphasis) return 4;
  return { save: 0, teleporter: 0, got: 1, unknown: 2, missing: 2 }[m.kind];
}
