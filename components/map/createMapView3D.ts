/**
 * The 3D version of createMapView: the game's own level geometry and textures (exported by
 * tools/export_meshes.py), which you can tilt and turn. It takes the same markers and links and
 * returns the same MapView, so MapPair treats both alike. Markers are an SVG layer on top,
 * re-projected whenever the camera moves, so they keep their look, size, tooltips and clicks;
 * like the 2D map they are never hidden behind walls.
 *
 * Scene units are metres: x = Unreal Y, y = Unreal Z (up), z = -Unreal X.
 */
import {
  AmbientLight, Box3, BufferAttribute, BufferGeometry, Color, DataUtils, DirectionalLight, DoubleSide, FrontSide,
  HemisphereLight, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute, Material, Matrix4,
  MeshLambertMaterial, PerspectiveCamera, Plane, RepeatWrapping, SRGBColorSpace, Scene, Texture,
  TextureLoader, Vector3, WebGLRenderer,
} from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import meshesData from "@/lib/data/meshes.json";
import type { Link, MapImage, MapView, Marker } from "./createMapView.ts";

const SVG = "http://www.w3.org/2000/svg";

const MESHES = meshesData as unknown as {
  /** hide: a backdrop (distant cliffs around an area) that would wall off the view from above. */
  materials: { tex: number | null; alpha: boolean; two: boolean; hide?: boolean }[];
  untextured: [number, number, number];
  areas: { name: string; file: string; bounds: number[] }[];
  world: { file: string };
};

/** What a 3D map shows: the whole world, one area (by its index in maps.json), or a floor plan
 * (its bounds, and the height above which everything is cut away). */
export type Scene3D = { kind: "world" } | { kind: "area"; index: number } | { kind: "plan"; bounds: number[]; cut: number };

/** Geometry files for a scene. A floor plan loads every area it reaches, as the 2D one shows all levels. */
function packFiles(s: Scene3D): string[] {
  if (s.kind === "world") return [MESHES.world.file];
  if (s.kind === "area") return [MESHES.areas[s.index].file];
  const [x0, x1, y0, y1] = s.bounds;
  return MESHES.areas
    .filter(({ bounds: [ax0, ax1, ay0, ay1, az0, az1] }) => ax1 >= x0 && ax0 <= x1 && ay1 >= y0 && ay0 <= y1 && az0 <= s.cut && az1 >= s.cut - 6000)
    .map((a) => a.file);
}

/** Starting tilt (radians from straight down) and the steepest allowed. */
const TILT = 0.85;
const MAX_TILT = 1.3;
const FOV = 40;

/** Unreal world position (cm) -> scene (m). */
const toScene = (x: number, y: number, z: number) => new Vector3(y / 100, z / 100, -x / 100);

/** The camera's angle, kept across rebuilds and between the two maps, so picking an item doesn't undo a turn. */
const angle = { tilt: TILT, turn: 0 };

// ---------------------------------------------------------------- loading
interface Group { geometry: BufferGeometry; mats: number[]; matrices: Float32Array; n: number; foliage: boolean }
interface Pack { groups: Group[]; bounds: number[] }

const packs = new Map<string, Promise<Pack>>();
const MAX_PACKS = 5;

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  // A host may already have undone the gzip (Content-Encoding); then it's used as it is.
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

function parsePack(buf: ArrayBuffer): Pack {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x314d4451) throw new Error("not a QDM1 pack"); // "QDM1"
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen))) as {
    meshes: { v: number; i: number; idx32: boolean; pos: number; nrm: number; uv: number; idx: number; min: number[]; max: number[]; sections: number[][] }[];
    groups: { mesh: number; mats: number[]; mirrored: boolean | "flat"; foliage: boolean; shell: boolean; inst: number; n: number }[];
    bounds: number[];
  };
  const base = (8 + hlen + 3) & ~3;
  const geos = header.meshes.map((m) => {
    const q = new Int16Array(buf, base + m.pos, m.v * 3);
    const pos = new Float32Array(m.v * 3);
    for (let k = 0; k < 3; k++) {
      const lo = m.min[k], span = (m.max[k] - m.min[k]) / 65535;
      for (let i = k; i < pos.length; i += 3) pos[i] = lo + (q[i] + 32768) * span;
    }
    const half = new Uint16Array(buf, base + m.uv, m.v * 2);
    const uv = new Float32Array(m.v * 2);
    for (let i = 0; i < uv.length; i++) uv[i] = DataUtils.fromHalfFloat(half[i]);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    // The game's normals: 4 signed bytes per vertex, of which x, y, z are used.
    g.setAttribute("normal", new InterleavedBufferAttribute(new InterleavedBuffer(new Int8Array(buf, base + m.nrm, m.v * 4), 4), 3, 0, true));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    const idx = m.idx32 ? new Uint32Array(buf, base + m.idx, m.i) : new Uint16Array(buf, base + m.idx, m.i);
    g.setIndex(new BufferAttribute(idx, 1));
    m.sections.forEach(([, first, count], k) => g.addGroup(first, count, k));
    return { g, m };
  });
  const reversed = new Map<number, BufferGeometry>();
  /** The same mesh with each triangle reversed, for placements with a negative scale. */
  const flipped = (k: number) => {
    let r = reversed.get(k);
    if (!r) {
      const { g } = geos[k];
      const src = g.index!.array;
      const dst = src instanceof Uint32Array ? new Uint32Array(src.length) : new Uint16Array(src.length);
      for (let i = 0; i < src.length; i += 3) { dst[i] = src[i]; dst[i + 1] = src[i + 2]; dst[i + 2] = src[i + 1]; }
      r = new BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) r.setAttribute(name, attr);
      r.setIndex(new BufferAttribute(dst, 1));
      for (const gr of g.groups) r.addGroup(gr.start, gr.count, gr.materialIndex);
      reversed.set(k, r);
    }
    return r;
  };
  const groups = header.groups.map((gr) => {
    const { g, m } = geos[gr.mesh];
    return {
      geometry: gr.mirrored === true ? flipped(gr.mesh) : g,
      // Section k of the mesh uses the material of its slot.
      mats: m.sections.map(([slot]) => gr.mats[slot] ?? gr.mats[0] ?? -1),
      matrices: new Float32Array(buf, base + gr.inst, gr.n * 12),
      n: gr.n,
      foliage: gr.foliage,
    };
  });
  return { groups, bounds: header.bounds };
}

function loadPack(file: string): Promise<Pack> {
  let p = packs.get(file);
  if (p) { packs.delete(file); packs.set(file, p); return p; }   // most recently used last
  p = fetch(`/maps/${file}`)
    .then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); })
    .then(gunzip)
    .then(parsePack);
  p.catch(() => packs.delete(file));
  packs.set(file, p);
  // Keep the last few: going back to an area is instant, and memory stays bounded.
  while (packs.size > MAX_PACKS) {
    const [oldest, old] = packs.entries().next().value!;
    packs.delete(oldest);
    old.then((pk) => { for (const gr of pk.groups) gr.geometry.dispose(); }).catch(() => {});
  }
  return p;
}

// ---- materials and textures (shared by every view)
const loader = new TextureLoader();
const textures = new Map<number, Texture>();
const materials = new Map<number, Material>();

function texture(id: number): Texture {
  let t = textures.get(id);
  if (!t) {
    t = loader.load(`/maps/3d/tex/${id}.webp`);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;   // the game's textures tile
    t.anisotropy = 4;
    textures.set(id, t);
  }
  return t;
}

function material(id: number): Material {
  let m = materials.get(id);
  if (!m) {
    const info = MESHES.materials[id];
    m = info?.tex != null
      ? new MeshLambertMaterial({ map: texture(info.tex), alphaTest: info.alpha ? 0.5 : 0, side: info.two ? DoubleSide : FrontSide })
      : new MeshLambertMaterial({ color: new Color().setRGB(...(MESHES.untextured.map((c) => c / 255) as [number, number, number]), SRGBColorSpace) });
    if (info?.hide) m.visible = false;
    materials.set(id, m);
  }
  return m;
}

// ---------------------------------------------------------------- view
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

export function createMapView3D(img: MapImage, markers: Marker[], opts: { height?: number; links?: Link[]; scene: Scene3D }): MapView {
  const wrap = document.createElement("div");
  wrap.className = "mapview mapview3d";
  wrap.style.height = `${opts.height ?? 420}px`;

  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x0e0c09);
  renderer.outputColorSpace = SRGBColorSpace;
  // Floor plans: everything a few metres above the item is cut away, as in 2D.
  if (opts.scene.kind === "plan") renderer.clippingPlanes = [new Plane(new Vector3(0, -1, 0), opts.scene.cut / 100)];
  const canvas = renderer.domElement;
  const scene = new Scene();
  scene.add(new HemisphereLight(0xfff4e0, 0x2a2620, 1.1));
  scene.add(new AmbientLight(0xffffff, 0.35));
  const sun = new DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-0.4, 1, -0.3);
  scene.add(sun);
  const camera = new PerspectiveCamera(FOV, 1, 0.3, 20000);
  const controls = new MapControls(camera, canvas);
  controls.zoomToCursor = true;
  controls.maxPolarAngle = MAX_TILT;
  controls.minDistance = 3;
  controls.maxDistance = 6000;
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
    return { a: toScene(l.from.x, l.from.y, (l.from.z ?? 0) + 40), b: toScene(l.to.x, l.to.y, (l.to.z ?? 0) + 40), line };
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
    // A little above the spot, so the marker sits on the floor rather than in it.
    items.push({ m, g, dot, hit, text, p: toScene(m.x, m.y, (m.z ?? 0) + 40) });
  }
  overlay.style.visibility = "hidden";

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
    for (const { a, b, line } of lines) {
      const pa = project(a, w, h), pb = project(b, w, h);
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
  const box = new Box3();
  const resize = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return false;
    renderer.setSize(w, h, false);
    canvas.style.width = "100%"; canvas.style.height = "100%";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return true;
  };
  /** Look at a scene point from the remembered angle, far enough back to see `width` metres across. */
  const look = (target: Vector3, width: number, tilt = angle.tilt, turn = angle.turn) => {
    const vfov = (FOV * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = Math.min(Math.max((width / 2) / Math.tan(hfov / 2), controls.minDistance), controls.maxDistance);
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
  const [bx0, bx1, by0, by1] = img.bounds;
  const fitAll = () => {
    const c = box.isEmpty() ? toScene((bx0 + bx1) / 2, (by0 + by1) / 2, 0) : box.getCenter(new Vector3());
    c.x = (by0 + by1) / 200; c.z = -(bx0 + bx1) / 200;     // centre on the map's own frame
    const w = (by1 - by0) / 100, d = (bx1 - bx0) / 100;
    look(c, Math.max(w, d * camera.aspect) * 1.05, TILT, 0);
  };
  const pxToM = (px: number) => (px * img.res) / 100;
  const maxWidth = () => (Math.max(bx1 - bx0, by1 - by0) / 100) * 3;

  // Framing asked for before the geometry has loaded (or before the element has a size) waits.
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
  const meshes: InstancedMesh[] = [];
  const m4 = new Matrix4();
  Promise.all(packFiles(opts.scene).map(loadPack)).then((loaded) => {
    if (!alive) return;
    for (const pk of loaded) {
      const [x0, x1, y0, y1, z0, z1] = pk.bounds;
      box.expandByPoint(toScene(x0, y0, z0)).expandByPoint(toScene(x1, y1, z1));
      for (const gr of pk.groups) {
        const im = new InstancedMesh(gr.geometry, gr.mats.map(material), gr.n);
        const a = gr.matrices;
        for (let i = 0; i < gr.n; i++) {
          const o = i * 12;
          m4.set(a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 4], a[o + 5], a[o + 6], a[o + 7], a[o + 8], a[o + 9], a[o + 10], a[o + 11], 0, 0, 0, 1);
          im.setMatrixAt(i, m4);
        }
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        scene.add(im);
        meshes.push(im);
      }
    }
    ready = true;
    loading.remove();
    overlay.style.visibility = "visible";
    if (resize() && pending) { const p = pending; pending = null; p(); }
    requestDraw();
    // Textures arrive after the geometry: draw again as they do.
    let left = 20;
    const again = () => { requestDraw(); if (alive && --left > 0) setTimeout(again, 400); };
    setTimeout(again, 400);
  }).catch(() => { loading.textContent = "The 3D map couldn’t be loaded. Switch back to 2D."; });

  const observer = new ResizeObserver(() => {
    if (!resize()) return;
    if (ready && pending) { const p = pending; pending = null; p(); }
    requestDraw();
  });
  observer.observe(wrap);

  /** Height to look at: the points' own, else the middle of what's loaded. */
  const groundZ = (points: { z?: number }[]) => {
    const zs = points.map((p) => p.z).filter((z): z is number => z !== undefined);
    return zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : box.isEmpty() ? 0 : box.getCenter(new Vector3()).y * 100;
  };

  return {
    el: wrap,
    focus(x, y, zoom = 4) {
      whenReady(() => look(toScene(x, y, groundZ([])), Math.max(10, (by1 - by0) / 100 / zoom)));
    },
    fitTo(points, minWidthPx = 300) {
      whenReady(() => {
        const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        // The same framing as 2D: 25% margins, never closer than minWidthPx map pixels across.
        const w = Math.min(Math.max(((y1 - y0) / 100) * 1.5, ((x1 - x0) / 100) * 1.5 * camera.aspect, pxToM(minWidthPx)), maxWidth());
        look(toScene((x0 + x1) / 2, (y0 + y1) / 2, groundZ(points)), w);
      });
    },
    destroy() {
      alive = false;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      controls.dispose();
      for (const im of meshes) im.dispose();   // instance buffers only; geometry and materials are shared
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
