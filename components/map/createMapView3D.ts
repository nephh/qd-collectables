/**
 * The 3D version of createMapView: the same map image laid over a relief built from the map's
 * height image (tools/render_maps.py), which you can tilt and turn. It takes the same markers
 * and links and returns the same MapView, so MapPair treats both alike. Markers are an SVG layer
 * on top, re-projected whenever the camera moves, so they keep their look, size, tooltips and
 * clicks; like the 2D map they are never hidden behind hills.
 *
 * Scene units are map-image pixels: x = image column, z = image row, y = height (cm / res).
 */
import {
  AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, Mesh, MeshLambertMaterial, PerspectiveCamera, Scene,
  SRGBColorSpace, Texture, TextureLoader, Vector3, WebGLRenderer,
} from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import type { Link, MapImage, MapView, Marker } from "./createMapView.ts";

const SVG = "http://www.w3.org/2000/svg";

/** A map's height image (see save_height in tools/render_maps.py). */
export interface HeightImage {
  file: string;
  /** Pixels across and down; each covers step x step map-image pixels. */
  size: [number, number];
  step: number;
  /** Heights (cm) that 0 and 65535 stand for. */
  z: [number, number];
}

/** A map with its heights and, if rendered, its textured version (the game's own colours). */
export type MapImage3D = MapImage & { height: HeightImage; texture?: string };

/** Heights are drawn at this fraction of true scale: the game is very vertical, and at full height cliffs and shell walls hide the floors. */
const EXAGGERATION = 0.4;
/** Starting tilt (radians from straight down) and the steepest allowed. */
const TILT = 0.85;
const MAX_TILT = 1.25;
const FOV = 40;

// ---- loading, cached per file: maps are rebuilt on every selection.
interface Relief { geometry: BufferGeometry; heightAt: (c: number, r: number) => number }
const reliefs = new Map<string, Promise<Relief>>();
const textures = new Map<string, Promise<Texture>>();

/** The camera's angle, kept across rebuilds and between the two maps, so picking an item doesn't undo a turn. */
const angle = { tilt: TILT, turn: 0 };

async function loadHeights(h: HeightImage): Promise<{ q: Float32Array; valid: Uint8Array }> {
  const blob = await (await fetch(`/maps/${h.file}`)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const [w, hh] = h.size;
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = hh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, hh).data;
  const q = new Float32Array(w * hh), valid = new Uint8Array(w * hh);
  const [zlo, zhi] = h.z;
  for (let i = 0; i < w * hh; i++) {
    valid[i] = px[i * 4 + 2] > 127 ? 1 : 0;
    q[i] = valid[i] ? zlo + ((px[i * 4] * 256 + px[i * 4 + 1]) / 65535) * (zhi - zlo) : zlo;
  }
  return { q, valid };
}

function relief(img: MapImage3D): Promise<Relief> {
  const key = img.height.file;
  let p = reliefs.get(key);
  if (!p) {
    p = loadHeights(img.height).then(({ q, valid }) => {
      const { size: [w, h], step, z: [zlo] } = img.height;
      const [W, H] = img.size;
      const toY = (cm: number) => ((cm - zlo) / img.res) * EXAGGERATION;
      const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const i = r * w + c;
        // Each height pixel is the top of a step x step block; put its vertex at the block's centre.
        const x = Math.min((c + 0.5) * step, W), zz = Math.min((r + 0.5) * step, H);
        pos[i * 3] = x; pos[i * 3 + 1] = toY(q[i]); pos[i * 3 + 2] = zz;
        uv[i * 2] = x / W; uv[i * 2 + 1] = 1 - zz / H;
      }
      // Two triangles per square of vertices, leaving out any that touch empty space (no
      // geometry there), so floors and ledges end at their edges instead of dropping in walls
      // to the bottom of the map.
      const index = new Uint32Array((w - 1) * (h - 1) * 6);
      let k = 0;
      for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
        const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
        if (valid[a] && valid[d] && valid[b]) { index[k++] = a; index[k++] = d; index[k++] = b; }
        if (valid[b] && valid[d] && valid[e]) { index[k++] = b; index[k++] = d; index[k++] = e; }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(pos, 3));
      geometry.setAttribute("uv", new BufferAttribute(uv, 2));
      geometry.setIndex(new BufferAttribute(index.slice(0, k), 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      /** Scene height of the surface at an image pixel (bilinear between vertices). */
      const heightAt = (cpx: number, rpx: number) => {
        const fc = Math.min(Math.max(cpx / step - 0.5, 0), w - 1), fr = Math.min(Math.max(rpx / step - 0.5, 0), h - 1);
        const c0 = Math.floor(fc), r0 = Math.floor(fr), c1 = Math.min(c0 + 1, w - 1), r1 = Math.min(r0 + 1, h - 1);
        const tc = fc - c0, tr = fr - r0;
        const v = (rr: number, cc: number) => q[rr * w + cc];
        const cm = (v(r0, c0) * (1 - tc) + v(r0, c1) * tc) * (1 - tr) + (v(r1, c0) * (1 - tc) + v(r1, c1) * tc) * tr;
        return toY(cm);
      };
      return { geometry, heightAt };
    });
    p.catch(() => reliefs.delete(key));
    reliefs.set(key, p);
  }
  return p;
}

function texture(file: string): Promise<Texture> {
  let p = textures.get(file);
  if (!p) {
    p = new TextureLoader().loadAsync(`/maps/${file}`).then((t) => { t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; });
    p.catch(() => textures.delete(file));
    textures.set(file, p);
  }
  return p;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function rank(m: Marker): number {
  if (m.selected) return 5;
  if (m.emphasis) return 4;
  return { save: 0, teleporter: 0, got: 1, unknown: 2, missing: 2 }[m.kind];
}

export function createMapView3D(img: MapImage3D, markers: Marker[], opts: { height?: number; links?: Link[] } = {}): MapView {
  const [W, H] = img.size;
  const [, xmax, ymin] = img.bounds;
  const toPx = (x: number, y: number) => ({ c: (y - ymin) / img.res, r: (xmax - x) / img.res });

  const wrap = document.createElement("div");
  wrap.className = "mapview mapview3d";
  wrap.style.height = `${opts.height ?? 420}px`;

  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x0e0c09);
  renderer.outputColorSpace = SRGBColorSpace;
  const canvas = renderer.domElement;
  const scene = new Scene();
  // The map image already has its hill shading baked in, so the light here is mostly even
  // from above: floors keep their colours, while the steep sides of cliffs and walls (where
  // the top-down image can only be smeared downwards) come out darker and recede.
  scene.add(new AmbientLight(0xffffff, 0.55));
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.position.set(-0.25, 1, -0.2);
  scene.add(sun);
  const camera = new PerspectiveCamera(FOV, 1, 1, 100000);
  const controls = new MapControls(camera, canvas);
  controls.zoomToCursor = true;
  controls.maxPolarAngle = MAX_TILT;
  controls.minDistance = 40;
  controls.maxDistance = Math.max(W, H) * 4;
  controls.zoomSpeed = 1.2;

  const overlay = svg("svg", { class: "overlay" });
  const linkLayer = svg("g", { class: "links" });
  const layer = svg("g");
  overlay.append(linkLayer, layer);
  const tip = document.createElement("div");
  tip.className = "map-tip";
  tip.hidden = true;
  const loading = document.createElement("div");
  loading.className = "map-loading";
  loading.textContent = "Loading 3D map…";

  // ---- markers (the same elements and classes as the 2D map, laid out in screen pixels)
  const lines = (opts.links ?? []).map((l) => {
    const line = svg("line");
    linkLayer.append(line);
    return { l, line };
  });
  const items: { m: Marker; g: SVGGElement; dot: SVGElement; hit: SVGCircleElement; text?: SVGTextElement; p: Vector3 }[] = [];
  for (const m of [...markers].sort((a, b) => rank(a) - rank(b))) {
    const g = svg("g", { class: `mk ${m.kind}${m.selected ? " sel" : ""}${m.emphasis ? " em" : ""}` });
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
    layer.append(g);
    const { c, r } = toPx(m.x, m.y);
    items.push({ m, g, dot, hit, text, p: new Vector3(c, 0, r) });
  }
  hideMarkers(true);
  function hideMarkers(h: boolean) { overlay.style.visibility = h ? "hidden" : "visible"; }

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
    x = Math.min(x, rect.width - tip.offsetWidth - 6);
    if (y + tip.offsetHeight > rect.height - 6) y = ev.clientY - rect.top - tip.offsetHeight - 10;
    tip.style.left = `${Math.max(6, x)}px`;
    tip.style.top = `${Math.max(6, y)}px`;
  }

  // ---- projection and drawing
  const v = new Vector3();
  const project = (p: Vector3, w: number, h: number) => {
    v.copy(p).project(camera);
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, ok: v.z < 1 && v.z > -1 };
  };
  let ready = false;
  let hl: SVGGElement | null = null;
  const draw = () => {
    if (!ready) return;
    renderer.render(scene, camera);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    for (const { m, g, dot, hit, text, p } of items) {
      const s = project(p, w, h);
      const off = !s.ok || s.x < -40 || s.y < -40 || s.x > w + 40 || s.y > h + 40;
      g.style.display = off ? "none" : "";
      if (off) continue;
      const big = m.selected || g === hl;
      hit.setAttribute("cx", String(s.x)); hit.setAttribute("cy", String(s.y)); hit.setAttribute("r", "12");
      if (dot instanceof SVGRectElement) {
        const d = m.emphasis || big ? 8 : 6;
        dot.setAttribute("x", String(s.x - d)); dot.setAttribute("y", String(s.y - d));
        dot.setAttribute("width", String(2 * d)); dot.setAttribute("height", String(2 * d));
        dot.setAttribute("transform", `rotate(45 ${s.x} ${s.y})`);
      } else {
        dot.setAttribute("cx", String(s.x)); dot.setAttribute("cy", String(s.y));
        dot.setAttribute("r", String(big ? 9 : m.kind === "got" ? 4 : 6));
      }
      dot.setAttribute("stroke-width", String(big || m.emphasis ? 3 : 1.5));
      if (text) {
        text.setAttribute("x", String(s.x + 12)); text.setAttribute("y", String(s.y + 4));
        text.setAttribute("font-size", String(m.emphasis ? 13 : 12));
        text.setAttribute("stroke-width", "3");
      }
    }
    for (const { l, line } of lines) {
      const a = toPx(l.from.x, l.from.y), b = toPx(l.to.x, l.to.y);
      const pa = project(new Vector3(a.c, ground(a.c, a.r), a.r), w, h), pb = project(new Vector3(b.c, ground(b.c, b.r), b.r), w, h);
      line.style.display = pa.ok && pb.ok ? "" : "none";
      line.setAttribute("x1", String(pa.x)); line.setAttribute("y1", String(pa.y));
      line.setAttribute("x2", String(pb.x)); line.setAttribute("y2", String(pb.y));
      line.setAttribute("stroke-width", "2");
      line.setAttribute("stroke-dasharray", "6 5");
    }
  };
  let frame = 0;
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
  controls.addEventListener("change", () => { angle.tilt = controls.getPolarAngle(); angle.turn = controls.getAzimuthalAngle(); requestDraw(); });
  controls.addEventListener("start", () => { wrap.classList.add("dragging"); tip.hidden = true; });
  controls.addEventListener("end", () => wrap.classList.remove("dragging"));

  // ---- camera framing
  let ground = (_c: number, _r: number) => 0;
  const resize = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return false;
    renderer.setSize(w, h, false);
    canvas.style.width = "100%"; canvas.style.height = "100%";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return true;
  };
  /** Look at image pixel (c, r) from the remembered angle, far enough back to see `width` image pixels across. */
  const look = (c: number, r: number, width: number, tilt = angle.tilt, turn = angle.turn) => {
    const vfov = (FOV * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = Math.min(Math.max((width / 2) / Math.tan(hfov / 2), controls.minDistance), controls.maxDistance);
    const target = new Vector3(c, ground(c, r), r);
    controls.target.copy(target);
    camera.position.set(
      target.x + dist * Math.sin(tilt) * Math.sin(turn),
      target.y + dist * Math.cos(tilt),
      target.z + dist * Math.sin(tilt) * Math.cos(turn),
    );
    camera.lookAt(target);
    controls.update();
    requestDraw();
  };
  const fitAll = () => look(W / 2, H / 2, Math.max(W, H * camera.aspect) * 1.05, TILT, 0);
  const maxWidth = () => Math.max(W, H) * 3;

  // Framing asked for before the relief has loaded (or before the element has a size) waits.
  let pending: (() => void) | null = fitAll;
  const whenReady = (go: () => void) => { if (ready && wrap.clientWidth > 0) { pending = null; go(); } else pending = go; };

  const dolly = (k: number) => {
    const off = camera.position.clone().sub(controls.target).multiplyScalar(k);
    const d = Math.min(Math.max(off.length(), controls.minDistance), controls.maxDistance);
    camera.position.copy(controls.target).add(off.setLength(d));
    controls.update();
    requestDraw();
  };

  // ---- zoom buttons, as on the 2D map
  const ctrls = document.createElement("div");
  ctrls.className = "map-ctrls";
  const btn = (label: string, title: string, fn: () => void) => {
    const b = document.createElement("button");
    b.textContent = label; b.title = title; b.type = "button";
    b.addEventListener("click", fn);
    ctrls.append(b);
  };
  btn("+", "Zoom in", () => dolly(0.7));
  btn("−", "Zoom out", () => dolly(1.4));
  btn("⤢", "Show everything", () => fitAll());

  wrap.append(canvas, overlay, ctrls, tip, loading);

  let alive = true;
  // The textured render shows the game's own colours; the height-shaded one is the fallback
  // (and gets the same warm tint as the 2D map).
  if (!img.texture) wrap.classList.add("untextured");
  Promise.all([relief(img), texture(img.texture ?? img.file)]).then(([rel, tex]) => {
    if (!alive) return;
    const mesh = new Mesh(rel.geometry, new MeshLambertMaterial({ map: tex }));
    scene.add(mesh);
    ground = rel.heightAt;
    for (const it of items) it.p.y = ground(it.p.x, it.p.z) + 2;
    ready = true;
    loading.remove();
    hideMarkers(false);
    if (resize() && pending) { const p = pending; pending = null; p(); }
    requestDraw();
  }).catch(() => { loading.textContent = "The 3D map couldn’t be loaded. Switch back to 2D."; });

  const observer = new ResizeObserver(() => {
    if (!resize()) return;
    if (ready && pending) { const p = pending; pending = null; p(); }
    requestDraw();
  });
  observer.observe(wrap);

  return {
    el: wrap,
    focus(x, y, zoom = 4) {
      whenReady(() => { const { c, r } = toPx(x, y); look(c, r, Math.min(W, Math.max(60, W / zoom))); });
    },
    fitTo(points, minWidthPx = 300) {
      whenReady(() => {
        const px = points.map((p) => toPx(p.x, p.y));
        const c0 = Math.min(...px.map((p) => p.c)), c1 = Math.max(...px.map((p) => p.c));
        const r0 = Math.min(...px.map((p) => p.r)), r1 = Math.max(...px.map((p) => p.r));
        const w = Math.min(Math.max((c1 - c0) * 1.5, (r1 - r0) * 1.5 * camera.aspect, minWidthPx), maxWidth());
        look((c0 + c1) / 2, (r0 + r1) / 2, w);
      });
    },
    destroy() {
      alive = false;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      controls.dispose();
      scene.traverse((o) => { if (o instanceof Mesh) (o.material as MeshLambertMaterial).dispose(); });
      renderer.dispose();
      renderer.forceContextLoss();
    },
    highlight(m) {
      hl?.classList.remove("hl");
      hl = m ? items.find((i) => i.m === m)?.g ?? null : null;
      if (hl) { hl.classList.add("hl"); layer.append(hl); }
      requestDraw();
    },
  };
}
