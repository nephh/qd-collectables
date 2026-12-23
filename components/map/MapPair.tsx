"use client";
/**
 * The map: the whole world with every item in the category, one area on its own, or a close-up
 * around the selected item with everything just above it cut away (the floor plan), picked with
 * the level control. It labels the selected item's nearest save point and draws a line to it, so
 * you can find the item from a place you can travel to.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import mapsData from "@/lib/data/maps.json";
import { DB, type Checkpoint, type Collectible, type Progress } from "@/lib/progress.ts";
import { height, iconUrl, itemTitle, nearestCheckpoint, statusOf } from "@/lib/view.ts";
import { createMapView, type Link, type MapImage, type MapView, type Marker } from "./createMapView.ts";
import type { Scene3D } from "./createMapView3D.ts";

const MAPS = mapsData as unknown as {
  world: MapImage;
  /** Each area drawn on its own, highest first, so areas stacked under others can be seen. */
  areas: (MapImage & { name: string })[];
  slices: (MapImage & { level: string; cut: number })[];
  itemSlice: Record<string, number>;
};

const AREA_NAMES = MAPS.areas.map((a) => a.name);
/** The level control's "around the selected item" choice (the floor plan). */
const PLAN = "@plan";
/** What the map shows (null = the whole world, an area's name, or PLAN), kept across categories. */
let levelSetting: string | null = null;

/** 2D or 3D maps: 3D by default on desktops, 2D on phones and tablets (smaller screens, touch,
 * and the 3D geometry is a big download); a choice made with the switch is remembered in this
 * browser and wins. 3D needs WebGL; without it the switch isn't shown. */
const DIMS_KEY = "qd-map-3d";
function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
function useThreeD(): [boolean, boolean, (on: boolean) => void] {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const ok = webglAvailable();
    setCan(ok);
    let saved: string | null = null;
    try { saved = localStorage.getItem(DIMS_KEY); } catch { /* storage blocked */ }
    const desktop = window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches;
    setOn(ok && (saved === null ? desktop : saved === "1"));
  }, []);
  const set = (v: boolean) => {
    setOn(v);
    try { localStorage.setItem(DIMS_KEY, v ? "1" : "0"); } catch { /* storage blocked */ }
  };
  return [can, on, set];
}

const pt = (loc: [number, number, number] | number[]) => ({ x: loc[0], y: loc[1], z: loc[2] });

function itemMarker(it: Collectible, progress: Progress, onPick: (it: Collectible) => void, selected: Collectible): Marker {
  const st = statusOf(progress, it);
  return {
    x: it.loc![0], y: it.loc![1], z: it.loc![2], kind: st,
    selected: it === selected,
    label: it === selected ? it.name : undefined,
    title: itemTitle(it, st),
    icon: iconUrl(it),
    onClick: () => onPick(it),
  };
}

function checkpointMarker(cp: Checkpoint, opts: { label?: boolean; emphasis?: boolean; sel?: Collectible } = {}): Marker {
  const kind = cp.kind === "save" ? "Save point" : "Teleporter";
  const lines = [cp.name, `${kind} · ${cp.area}`];
  if (opts.emphasis && opts.sel?.near) lines.push(`Nearest to the selected item (${opts.sel.near.meters} m)`);
  return { x: cp.loc[0], y: cp.loc[1], z: cp.loc[2], kind: cp.kind, label: opts.label ? cp.name : undefined, emphasis: opts.emphasis, title: lines.join("\n") };
}

/** A map element made by createMapView (or, in 3D, createMapView3D), rebuilt when its content changes. */
function MapCanvas({ image, markers, links, fit, highlight, height: h, threeD, scene }: {
  image: MapImage; markers: Marker[]; links: Link[]; fit: (v: MapView) => void; highlight: Marker | null; height: number;
  threeD: boolean; scene: Scene3D;
}) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const highlightRef = useRef(highlight);
  highlightRef.current = highlight;
  useEffect(() => {
    let v: MapView | null = null;
    let gone = false;
    const show = (made: MapView) => {
      v = made;
      box.current!.replaceChildren(made.el);
      fit(made);
      made.highlight(highlightRef.current);
      view.current = made;
    };
    if (threeD) {
      // three.js and the game's geometry are only downloaded once someone turns 3D on.
      import("./createMapView3D.ts").then(({ createMapView3D }) => {
        if (!gone) show(createMapView3D(image, markers, { height: h, links, scene }));
      });
    } else {
      show(createMapView(image, markers, { height: h, links }));
    }
    return () => { gone = true; v?.destroy(); view.current = null; };
  }, [image, markers, links, fit, h, threeD, scene]);
  useEffect(() => { view.current?.highlight(highlight); }, [highlight, markers]);
  return <div ref={box} style={{ minHeight: h }} />;
}

/** The 2D / 3D switch for both maps. */
function DimsSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const opt = (three: boolean, label: string, title: string) => (
    <button type="button" aria-pressed={on === three} title={title} onClick={() => onChange(three)}
      className={`h-[28px] px-2 text-[13px] ${on === three ? "bg-brass/25 text-gilt" : "text-ash hover:text-bone"}`}>
      {label}
    </button>
  );
  return (
    <span role="group" aria-label="Map style" className="flex shrink-0 overflow-hidden rounded-[3px] border border-seam bg-stone">
      {opt(false, "2D", "Flat maps, seen from above")}
      {opt(true, "3D", "Raised maps you can tilt and turn: drag to move, right-drag (or Ctrl + drag, or two fingers) to turn, scroll to zoom")}
    </span>
  );
}

function useMapHeight(): number {
  const [h, setH] = useState(520);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const set = () => setH(mq.matches ? 340 : 520);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  return h;
}

function Caption({ title, children, hint, extra }: { title: string; children?: ReactNode; hint?: string; extra?: ReactNode }) {
  return (
    <figcaption className="mb-1.5 flex min-h-[30px] min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {/* At least 6rem for the title; past that the controls wrap onto their own line (phones). */}
      <span className="flex min-w-0 grow basis-[6rem] items-baseline gap-2" title={hint}>
        <span className="shrink-0 font-display text-[17px] text-gilt">{title}</span>
        <span className="truncate text-[13px] text-ash">{children}</span>
      </span>
      {extra}
    </figcaption>
  );
}

/** Up / down a level: around the selected item, the whole world, then each area from the
 * highest to the lowest. */
function LevelControl({ level, onChange }: { level: string | null; onChange: (l: string | null) => void }) {
  const order = [PLAN, null, ...AREA_NAMES];
  const i = order.indexOf(level);
  const step = "h-[28px] w-[28px] justify-center px-0 disabled:opacity-35";
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button type="button" className={`btn ${step}`} disabled={i <= 0} onClick={() => onChange(order[i - 1])}
        title="Up a level" aria-label="Up a level">▲</button>
      <select aria-label="What the map shows" value={level ?? ""} onChange={(e) => onChange(e.target.value || null)}
        className="h-[28px] max-w-[8.5rem] rounded-[3px] sm:max-w-[13rem] border border-seam bg-stone px-1.5 text-[13px] text-bone hover:border-brass">
        <option value={PLAN}>Around the selected item</option>
        <option value="">Whole world</option>
        <optgroup label="One area">
          {AREA_NAMES.map((a) => <option key={a} value={a}>{a}</option>)}
        </optgroup>
      </select>
      <button type="button" className={`btn ${step}`} disabled={i >= order.length - 1} onClick={() => onChange(order[i + 1])}
        title="Down a level" aria-label="Down a level">▼</button>
    </span>
  );
}

export function MapPair({ items, progress, selected, hovered, onPick }: {
  items: Collectible[]; progress: Progress; selected: Collectible; hovered: Collectible | null; onPick: (it: Collectible) => void;
}) {
  const h = useMapHeight();
  const [canThreeD, threeD, setThreeD] = useThreeD();
  // Marker clicks call the latest onPick without rebuilding the map when it changes.
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const pick = useMemo(() => (it: Collectible) => pickRef.current(it), []);

  const placed = useMemo(() => items.filter((i) => i.loc), [items]);
  const near = useMemo(() => nearestCheckpoint(selected), [selected]);

  // ---- level: the whole world, one area on its own, or around the selected item. While an
  // area is shown, picking an item elsewhere goes to that item's area.
  const valid = (l: string | null) => l === null || l === PLAN || AREA_NAMES.includes(l);
  const [level, setLevelState] = useState<string | null>(() => (valid(levelSetting) ? levelSetting : null));
  const setLevel = (l: string | null) => { levelSetting = l; setLevelState(l); };
  useEffect(() => {
    if (level && level !== PLAN && selected.loc && selected.area !== level && AREA_NAMES.includes(selected.area)) setLevel(selected.area);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = level && level !== PLAN ? MAPS.areas.find((a) => a.name === level) ?? null : null;

  // The floor plan for the selected item, if it has one (items without a place don't).
  const idx = MAPS.itemSlice[selected.id];
  const slice = idx === undefined || !selected.loc ? null : MAPS.slices[idx];
  const planWanted = level === PLAN;
  const planShown = planWanted && !!slice;

  const map = useMemo(() => {
    if (planShown && slice && selected.loc) {
      // ---- around the selected item: its floor plan, cut just above it.
      const [xmin, xmax, ymin, ymax] = slice.bounds;
      const inside = (x: number, y: number) => x >= xmin && x <= xmax && y >= ymin && y <= ymax;
      const itemMarkers = new Map(placed
        .filter((it) => MAPS.itemSlice[it.id] === idx || it === selected)
        .map((it) => [it, itemMarker(it, progress, pick, selected)]));
      // Save points on (roughly) this floor, plus always the nearest one, all labelled.
      const landmarks = DB.checkpoints
        .filter((cp) => cp === near || (inside(cp.loc[0], cp.loc[1]) && cp.loc[2] <= slice.cut + 500 && cp.loc[2] >= slice.cut - 3500))
        .map((cp) => checkpointMarker(cp, { label: true, emphasis: cp === near, sel: selected }));
      const links: Link[] = near ? [{ from: pt(selected.loc), to: pt(near.loc) }] : [];
      const loc = selected.loc;
      // Frame the item and its nearest save point; at least ~200 m across (500 px at 40 cm/px).
      const fit = (v: MapView) => v.fitTo(near ? [pt(loc), pt(near.loc)] : [pt(loc)], Math.min(500, slice.size[0]));
      const scene: Scene3D = { kind: "plan", bounds: slice.bounds, cut: slice.cut };
      return { image: slice as MapImage, scene, itemMarkers, markers: [...landmarks, ...itemMarkers.values()], links, fit };
    }
    // ---- the whole world, or one area.
    const inView = (a: string) => !area || a === area.name;
    const itemMarkers = new Map(placed.filter((it) => inView(it.area)).map((it) => [it, itemMarker(it, progress, pick, selected)]));
    // The selected item, if it's in view, with its nearest save point (which may be just
    // through a doorway into the next area).
    const shown = !!selected.loc && inView(selected.area);
    const isNear = (cp: Checkpoint) => shown && cp === near;
    const landmarks = DB.checkpoints.filter((cp) => inView(cp.area) || isNear(cp))
      .map((cp) => checkpointMarker(cp, { label: isNear(cp), emphasis: isNear(cp), sel: selected }));
    const links: Link[] = near && shown ? [{ from: pt(selected.loc!), to: pt(near.loc) }] : [];
    const image = area ?? MAPS.world;
    const scene: Scene3D = area ? { kind: "area", index: MAPS.areas.indexOf(area) } : { kind: "world" };
    const fit = (v: MapView) => {
      if (shown) v.fitTo(near ? [pt(selected.loc!), pt(near.loc)] : [pt(selected.loc!)], Math.min(MAPS.world.size[0] / 2.5, image.size[0]));
    };
    return { image, scene, itemMarkers, markers: [...landmarks, ...itemMarkers.values()], links, fit };
  }, [planShown, slice, idx, placed, progress, pick, selected, near, area]);

  const cutM = slice && selected.loc ? Math.round((slice.cut - selected.loc[2]) / 100) : 0;
  const title = planShown ? `Around the item: ${selected.area || slice!.level}` : area ? area.name : "World map";
  const hint = planShown
    ? `Everything more than ${cutM} m above the item is cut away so roofs and ceilings don't hide it.`
    : area ? "This area on its own, without the areas above or below it." : "Every item in this category. Hover a marker for its name.";
  const turn = threeD ? " Drag to move, right-drag (or Ctrl + drag, or two fingers) to turn, scroll to zoom." : " Lighter = higher.";
  const distance = near && selected.near ? `${selected.near.meters} m from ${near.name}${height(selected.near.dz, ", ")}` : null;

  return (
    <figure className="m-0 min-w-0">
      <Caption title={title} hint={hint + turn}
        extra={<span className="ml-auto flex shrink-0 items-center gap-2">
          {canThreeD && <DimsSwitch on={threeD} onChange={setThreeD} />}
          <LevelControl level={level} onChange={setLevel} />
        </span>}>
        {planWanted && !slice ? "no close-up for this item, showing the whole world" : distance ?? (threeD ? "right-drag or two fingers to turn" : "")}
      </Caption>
      <div className="frame overflow-hidden p-1">
        <MapCanvas image={map.image} markers={map.markers} links={map.links} fit={map.fit}
          highlight={hovered ? map.itemMarkers.get(hovered) ?? null : null} height={h} threeD={threeD} scene={map.scene} />
      </div>
    </figure>
  );
}
