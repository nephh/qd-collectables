"use client";
/**
 * Two linked maps: a world overview with every item in the category, and a floor plan
 * of the selected item's surroundings (cut just above it). Both label the selected
 * item's nearest save point and draw a line to it, so you can find the item from a
 * place you can travel to.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import mapsData from "@/lib/data/maps.json";
import { DB, type Checkpoint, type Collectible, type Progress } from "@/lib/progress.ts";
import { height, iconUrl, itemTitle, nearestCheckpoint, statusOf } from "@/lib/view.ts";
import { createMapView, type Link, type MapImage, type MapView, type Marker } from "./createMapView.ts";

const MAPS = mapsData as unknown as {
  world: MapImage;
  slices: (MapImage & { level: string; cut: number })[];
  itemSlice: Record<string, number>;
};

const pt = (loc: [number, number, number] | number[]) => ({ x: loc[0], y: loc[1] });

function itemMarker(it: Collectible, progress: Progress, onPick: (it: Collectible) => void, selected: Collectible): Marker {
  const st = statusOf(progress, it);
  return {
    x: it.loc![0], y: it.loc![1], kind: st,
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
  return { x: cp.loc[0], y: cp.loc[1], kind: cp.kind, label: opts.label ? cp.name : undefined, emphasis: opts.emphasis, title: lines.join("\n") };
}

/** A map element made by createMapView, rebuilt when its content changes (as the original did). */
function MapCanvas({ image, markers, links, fit, highlight, height: h }: {
  image: MapImage; markers: Marker[]; links: Link[]; fit: (v: MapView) => void; highlight: Marker | null; height: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  useEffect(() => {
    const v = createMapView(image, markers, { height: h, links });
    box.current!.replaceChildren(v.el);
    fit(v);
    view.current = v;
    return () => { v.destroy(); view.current = null; };
  }, [image, markers, links, fit, h]);
  useEffect(() => { view.current?.highlight(highlight); }, [highlight, markers]);
  return <div ref={box} />;
}

function useMapHeight(): number {
  const [h, setH] = useState(440);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const set = () => setH(mq.matches ? 320 : 440);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  return h;
}

function Caption({ title, children, hint }: { title: string; children?: ReactNode; hint?: string }) {
  return (
    <figcaption className="mb-1.5 flex min-w-0 items-baseline gap-2" title={hint}>
      <span className="shrink-0 font-display text-[17px] text-gilt">{title}</span>
      <span className="truncate text-[13px] text-ash">{children}</span>
    </figcaption>
  );
}

export function MapPair({ items, progress, selected, hovered, onPick }: {
  items: Collectible[]; progress: Progress; selected: Collectible; hovered: Collectible | null; onPick: (it: Collectible) => void;
}) {
  const h = useMapHeight();
  // Marker clicks call the latest onPick without rebuilding the maps when it changes.
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const pick = useMemo(() => (it: Collectible) => pickRef.current(it), []);

  const placed = useMemo(() => items.filter((i) => i.loc), [items]);
  const near = useMemo(() => nearestCheckpoint(selected), [selected]);

  // ---- world map
  const world = useMemo(() => {
    const itemMarkers = new Map(placed.map((it) => [it, itemMarker(it, progress, pick, selected)]));
    const landmarks = DB.checkpoints.map((cp) => checkpointMarker(cp, { label: cp === near, emphasis: cp === near, sel: selected }));
    const links: Link[] = near && selected.loc ? [{ from: pt(selected.loc), to: pt(near.loc) }] : [];
    const fit = (v: MapView) => {
      if (selected.loc) v.fitTo(near ? [pt(selected.loc), pt(near.loc)] : [pt(selected.loc)], MAPS.world.size[0] / 2.5);
    };
    return { itemMarkers, markers: [...landmarks, ...itemMarkers.values()], links, fit };
  }, [placed, progress, pick, selected, near]);

  // ---- floor plan
  const idx = MAPS.itemSlice[selected.id];
  const slice = idx === undefined || !selected.loc ? null : MAPS.slices[idx];
  const plan = useMemo(() => {
    if (!slice || !selected.loc) return null;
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
    return { itemMarkers, markers: [...landmarks, ...itemMarkers.values()], links, fit };
  }, [slice, idx, placed, progress, pick, selected, near]);

  const cutM = slice && selected.loc ? Math.round((slice.cut - selected.loc[2]) / 100) : 0;

  return (
    <div className="grid gap-3 min-[1250px]:grid-cols-2">
      <figure className="m-0 min-w-0">
        <Caption title="World map">hover a ◆ for its name, higher ground is lighter</Caption>
        <div className="frame overflow-hidden p-1">
          <MapCanvas image={MAPS.world} markers={world.markers} links={world.links} fit={world.fit}
            highlight={hovered ? world.itemMarkers.get(hovered) ?? null : null} height={h} />
        </div>
      </figure>
      <figure className="m-0 min-w-0">
        {slice && plan && selected.loc ? (
          <>
            <Caption title={`Floor plan: ${selected.area || slice.level}`}
              hint={`Everything more than ${cutM} m above the item is removed so roofs and ceilings don't hide it. Lighter = higher.`}>
              {near ? `${selected.near!.meters} m from ${near.name}${height(selected.near!.dz, ", ")}` : `cut ${cutM} m above the item`}
            </Caption>
            <div className="frame overflow-hidden p-1">
              <MapCanvas image={slice} markers={plan.markers} links={plan.links} fit={plan.fit}
                highlight={hovered ? plan.itemMarkers.get(hovered) ?? null : null} height={h} />
            </div>
          </>
        ) : (
          <Caption title="Floor plan">not available for this item</Caption>
        )}
      </figure>
    </div>
  );
}
