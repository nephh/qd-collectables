/**
 * "Collectibles" view: what's still missing, matching the game's own challenge counters.
 *
 * World pickups, chests and walls are recorded by GUID (SavableActorStates: GUID -> state).
 * The "collect every weapon/accessory/throwable" challenges count items you *own*
 * (InventoryContents), wherever they came from. src/data/collectibles.json (built by
 * tools/extract_collectibles.py from the game's pak) says which GUID/item is which,
 * where it is, and how the game counts it.
 */
import type { SaveFile } from "../gvas/types.ts";
import { DB, computeProgress, type ChallengeFile, type Collectible, type Checkpoint, type Progress, type Status } from "./progress.ts";
import mapsData from "../data/maps.json";
import { createMapView, type MapImage, type MapView, type Marker } from "./mapview.ts";


let activeCategory = "Fish Wife eggs";
let showCollected = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export { actorStates } from "./progress.ts";

export function renderCollectibles(view: HTMLElement, save: SaveFile, challenges: ChallengeFile | null = null): void {
  const progress = computeProgress(save, challenges);
  if (!progress) {
    view.append(el("p", "muted", "This file has no world state. Open World0.sav (or a backup/suspend copy) to see collectibles."));
    return;
  }
  const got = (i: Collectible) => progress.status.get(i) === "got";

  const byCat = new Map<string, Collectible[]>();
  for (const c of DB.categories) byCat.set(c, []);
  for (const it of DB.items) byCat.get(it.category)?.push(it);
  if (!byCat.has(activeCategory)) activeCategory = DB.categories[0];

  // ---- summary
  let gotN = 0, total = 0;
  for (const [cat, items] of byCat) {
    total += items.length;
    gotN += items.filter(got).length;
  }
  const summary = el("div", "col-summary");
  summary.append(
    el("strong", undefined, total === gotN ? "Everything collected!" : `${total - gotN} collectibles left`),
    el("span", "muted", ` · ${gotN} of ${total} found`),
  );
  const built = new Date(DB.source.mtime * 1000).toLocaleDateString();
  const note = el("p", "muted small",
    `Matched against the game data from ${DB.source.pak} (game files dated ${built}). ` +
    "Distances are straight-line from the nearest save point or teleporter." +
    (progress.usedChallenges ? "" : " Without the Challenges file, progress since the game last saved isn't shown."));

  // ---- layout
  const layout = el("div", "col-layout");
  const side = el("nav", "side");
  const main = el("div", "table-main");
  layout.append(side, main);
  view.append(summary, note, layout);

  const select = (cat: string) => {
    activeCategory = cat;
    for (const b of side.querySelectorAll<HTMLButtonElement>("button")) b.classList.toggle("active", b.dataset.cat === cat);
    renderCategory(main, cat, byCat.get(cat)!, progress, () => select(cat));
  };

  for (const cat of DB.categories) {
    const items = byCat.get(cat)!;
    const n = items.filter(got).length;
    const b = el("button");
    b.dataset.cat = cat;
    const label = el("span", "col-label");
    label.append(el("span", undefined, cat));
    const bar = el("span", "bar");
    const fill = el("span", "fill");
    fill.style.width = `${(100 * n) / items.length}%`;
    bar.append(fill);
    label.append(bar);
    const count = el("span", n === items.length ? "count done" : "count", `${n}/${items.length}`);
    b.append(label, count);
    b.addEventListener("click", () => select(cat));
    side.append(b);
  }
  select(activeCategory);
}

/** The game's own counter for a category and what it means for the list below. */
function categoryNotes(cat: string, items: Collectible[], progress: Progress): HTMLElement[] {
  const notes: HTMLElement[] = [];
  const c = progress.counters.get(cat);
  if (c) {
    const p = el("p", "challenge");
    p.append(el("span", "muted", "In-game challenge "), el("strong", undefined, `“${c.challenge.name}”`),
      el("span", undefined, `: ${c.value} / ${c.challenge.max}`));
    if (c.completed) p.append(el("span", "count done", " ✓ completed"));
    const src: string[] = [];
    if (c.file !== null && c.file > c.world) src.push(`the Challenges file is ahead of this world save (${c.world}): progress made since the game last saved`);
    if (c.file === null && !progress.usedChallenges) src.push("from the world save only; add your Challenges file for the latest progress");
    if (src.length) p.append(el("span", "muted small", ` · ${src.join("; ")}`));
    notes.push(p);
    if (c.forced) notes.push(el("p", "muted small", "The challenge is complete, so everything here counts as collected."));
  }
  if (items.some((i) => i.owned)) {
    notes.push(el("p", "muted small", "The game counts items you own, however you got them (found, bought, rewarded). Status comes from your inventory."));
  }
  const unknown = items.filter((i) => progress.status.get(i) === "unknown");
  if (unknown.length) {
    const done = progress.unknownDone.get(cat) ?? 0;
    notes.push(el("p", "muted small",
      `${unknown.length} of these are opened by a switch, which the save doesn't record per wall. ` +
      `From the game's counter, ${done} of them ${done === 1 ? "is" : "are"} open.`));
  }
  // Counted things that aren't all placed in the world (treasures from drops and rewards).
  if (c && !c.completed && !items.some((i) => i.owned)) {
    const placedLeft = items.filter((i) => progress.status.get(i) !== "got").length;
    const left = c.challenge.max - c.value;
    if (left > placedLeft) {
      notes.push(el("p", "muted small",
        `The challenge still needs ${left}, but only ${placedLeft} of those are placed in the world. ` +
        `The other ${left - placedLeft} come from enemy drops or rewards, which the save doesn't record per item.`));
    }
  }
  return notes;
}

const STATUS_TEXT: Record<Status, string> = { got: "Collected", missing: "Not collected", unknown: "Can't tell from the save" };

function renderCategory(main: HTMLElement, cat: string, items: Collectible[], progress: Progress, rerender: () => void): void {
  const status = (i: Collectible) => progress.status.get(i) ?? "missing";
  const missing = items.filter((i) => status(i) !== "got");
  const h = el("h2", undefined, cat);
  h.append(el("span", "muted", ` ${items.length - missing.length} of ${items.length} ${items[0]?.owned ? "owned" : "collected"}`));

  const notes = categoryNotes(cat, items, progress);

  const toolbar = el("div", "toolbar");
  const toggle = el("label", "check");
  const box = el("input");
  box.type = "checkbox";
  box.checked = showCollected;
  box.addEventListener("change", () => { showCollected = box.checked; rerender(); });
  toggle.append(box, el("span", undefined, "Show collected too"));
  toolbar.append(toggle, el("span", "muted small", "Click an item to see it on the floor plan. Scroll to zoom, drag to pan."));

  const shown = showCollected ? items : missing;
  const rows = new Map<Collectible, HTMLTableRowElement>();
  const maps = createMaps(items, progress, (it) => select(it, true));
  const list = el("div", "col-list");

  const select = (it: Collectible, scroll: boolean) => {
    selected.set(cat, it.id);
    for (const [k, tr] of rows) tr.classList.toggle("sel", k === it);
    maps.select(it);
    if (scroll) rows.get(it)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const order: Record<Status, number> = { missing: 0, unknown: 1, got: 2 };
  if (shown.length === 0) {
    list.append(el("p", "done-msg", `All ${items.length} collected.`));
  } else {
    const groups = new Map<string, Collectible[]>();
    for (const it of shown) {
      const key = it.area || (it.loc ? "Unknown area" : "Not placed in the world");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
    const last = (a: string) => (a === "Not placed in the world" ? 1 : 0);
    for (const [area, group] of [...groups].sort((a, b) => last(a[0]) - last(b[0]) || a[0].localeCompare(b[0]))) {
      group.sort((a, b) => order[status(a)] - order[status(b)] || (a.near?.name ?? "").localeCompare(b.near?.name ?? "") || a.name.localeCompare(b.name));
      list.append(el("h3", undefined, area));
      const table = el("table", "grid col-table");
      const tbody = table.createTBody();
      for (const it of group) {
        const st = status(it);
        const tr = tbody.insertRow();
        tr.className = st;
        const cell = tr.insertCell();
        cell.append(el("span", `dot ${st}`, ""));
        cell.title = STATUS_TEXT[st];
        tr.insertCell().textContent = it.name;
        const where = tr.insertCell();
        const fromNpc = it.owned && !it.guids.length;
        if (it.near && !fromNpc) {
          where.textContent = `${it.near.meters} m from ${it.near.name}`;
          where.title = `Nearest ${it.near.kind === "save" ? "save point" : "teleporter"}: ${it.near.area} – ${it.near.name}`;
        } else if (it.source) {
          where.textContent = it.source.split("; ")[0];
        }
        if (it.source) where.title = (where.title ? where.title + "\n" : "") + it.source.split("; ").join("\n");
        const hint = tr.insertCell();
        if (it.hint) hint.append(el("span", "badge hint", it.hint));
        if (it.owned && it.source && it.source.split("; ").length > 1) hint.append(el("span", "badge", "also elsewhere"));
        const tech = tr.insertCell();
        tech.className = "raw-key";
        tech.textContent = it.owned ? it.cls : `${it.map} · ${it.actor}`;
        tech.title = it.owned
          ? `${it.owned}${it.map ? `\nPlaced at ${it.map} / ${it.actor}` : ""}`
          : `${it.map} / ${it.actor}\nPosition: ${it.loc?.join(", ") ?? "?"}\nGUID: ${it.guids.join(", ")}`;
        tr.addEventListener("click", () => select(it, false));
        tr.addEventListener("mouseenter", () => maps.hover(it));
        tr.addEventListener("mouseleave", () => maps.hover(null));
        rows.set(it, tr);
      }
      list.append(table);
    }
  }
  main.replaceChildren(h, ...notes, toolbar, maps.el, list);

  // Keep the previous selection for this category, else the first missing item.
  const prev = items.find((i) => i.id === selected.get(cat));
  const first = prev ?? shown.find((i) => i.loc) ?? shown[0] ?? items[0];
  if (first) select(first, false);
}

// ---------------------------------------------------------------- maps

const MAPS = mapsData as unknown as {
  world: MapImage;
  slices: (MapImage & { level: string; cut: number })[];
  itemSlice: Record<string, number>;
};

/** Selected item per category (by first GUID), kept while switching categories. */
const selected = new Map<string, string>();

function itemMarker(it: Collectible, progress: Progress, onPick: (it: Collectible) => void, selectedItem?: Collectible): Marker {
  const st = progress.status.get(it) ?? "missing";
  const lines = [it.name, `${STATUS_TEXT[st]} · ${it.area}${it.near ? ` · ${it.near.meters} m from ${it.near.name}` : ""}`];
  if (it.owned && it.source) lines.push(...it.source.split("; "));
  return {
    x: it.loc![0],
    y: it.loc![1],
    kind: st,
    selected: it === selectedItem,
    label: it === selectedItem ? it.name : undefined,
    title: lines.join("\n"),
    onClick: () => onPick(it),
  };
}

/** The save point / teleporter an item's distance is measured from. */
function nearestCheckpoint(it: Collectible): Checkpoint | null {
  if (!it.loc || !it.near) return null;
  const d = (cp: Checkpoint) => Math.hypot(cp.loc[0] - it.loc![0], cp.loc[1] - it.loc![1], cp.loc[2] - it.loc![2]);
  const same = DB.checkpoints.filter((cp) => cp.name === it.near!.name && cp.area === it.near!.area);
  return (same.length ? same : DB.checkpoints).reduce<Checkpoint | null>((best, cp) => (!best || d(cp) < d(best) ? cp : best), null);
}

function checkpointMarker(cp: Checkpoint, opts: { label?: boolean; emphasis?: boolean; sel?: Collectible } = {}): Marker {
  const kind = cp.kind === "save" ? "Save point" : "Teleporter";
  const lines = [cp.name, `${kind} · ${cp.area}`];
  if (opts.emphasis && opts.sel?.near) lines.push(`Nearest to the selected item (${opts.sel.near.meters} m)`);
  return {
    x: cp.loc[0], y: cp.loc[1], kind: cp.kind,
    label: opts.label ? cp.name : undefined,
    emphasis: opts.emphasis,
    title: lines.join("\n"),
  };
}

/**
 * Two linked maps: a world overview with every item in the category, and a
 * floor plan of the selected item's surroundings (cut just above it).
 * Both label the selected item's nearest save point and draw a line to it,
 * so you can find the item from a place you can travel to.
 */
function createMaps(items: Collectible[], progress: Progress, onPick: (it: Collectible) => void) {
  const placed = items.filter((i) => i.loc);
  const wrap = el("div", "col-maps");
  const worldBox = el("figure", "map-box");
  const planBox = el("figure", "map-box");
  wrap.append(worldBox, planBox);

  let world: MapView | null = null;
  let worldMarkers: Map<Collectible, Marker> = new Map();
  let plan: MapView | null = null;
  let planMarkers: Map<Collectible, Marker> = new Map();

  const pt = (loc: [number, number, number] | number[]) => ({ x: loc[0], y: loc[1] });

  const drawWorld = (sel: Collectible) => {
    const near = nearestCheckpoint(sel);
    worldMarkers = new Map(placed.map((it) => [it, itemMarker(it, progress, onPick, sel)]));
    const landmarks = DB.checkpoints.map((cp) => checkpointMarker(cp, { label: cp === near, emphasis: cp === near, sel }));
    const links = near && sel.loc ? [{ from: pt(sel.loc), to: pt(near.loc) }] : [];
    world = createMapView(MAPS.world, [...landmarks, ...worldMarkers.values()], { height: 440, links });
    if (sel.loc) world.fitTo(near ? [pt(sel.loc), pt(near.loc)] : [pt(sel.loc)], MAPS.world.size[0] / 2.5);
    const cap = el("figcaption");
    cap.append(el("strong", undefined, "World map"), el("span", "muted", " · hover a ◆ for its name, higher ground is lighter"));
    worldBox.replaceChildren(cap, world.el);
  };

  const drawPlan = (sel: Collectible) => {
    const idx = MAPS.itemSlice[sel.id];
    const slice = idx === undefined ? null : MAPS.slices[idx];
    const cap = el("figcaption");
    if (!slice || !sel.loc) {
      cap.append(el("strong", undefined, "Floor plan"), el("span", "muted", " · not available for this item"));
      planBox.replaceChildren(cap);
      plan = null;
      return;
    }
    const near = nearestCheckpoint(sel);
    const [xmin, xmax, ymin, ymax] = slice.bounds;
    const inside = (x: number, y: number) => x >= xmin && x <= xmax && y >= ymin && y <= ymax;
    planMarkers = new Map(
      placed
        .filter((it) => MAPS.itemSlice[it.id] === idx || it === sel)
        .map((it) => [it, itemMarker(it, progress, onPick, sel)]),
    );
    // Save points on (roughly) this floor, plus always the nearest one, all labelled.
    const landmarks = DB.checkpoints
      .filter((cp) => cp === near || (inside(cp.loc[0], cp.loc[1]) && cp.loc[2] <= slice.cut + 500 && cp.loc[2] >= slice.cut - 3500))
      .map((cp) => checkpointMarker(cp, { label: true, emphasis: cp === near, sel }));
    const links = near ? [{ from: pt(sel.loc), to: pt(near.loc) }] : [];
    plan = createMapView(slice, [...landmarks, ...planMarkers.values()], { height: 440, links });
    // Frame the item and its nearest save point; at least ~200 m across (500 px at 40 cm/px).
    plan.fitTo(near ? [pt(sel.loc), pt(near.loc)] : [pt(sel.loc)], Math.min(500, slice.size[0]));
    const dz = near ? Math.round((sel.loc[2] - near.loc[2]) / 100) : 0;
    cap.append(
      el("strong", undefined, `Floor plan: ${sel.area || slice.level}`),
      el("span", "muted", near
        ? ` · ${sel.near!.meters} m from ${near.name}${Math.abs(dz) >= 3 ? `, ${Math.abs(dz)} m ${dz > 0 ? "higher" : "lower"}` : ""}`
        : ` · cut ${Math.round((slice.cut - sel.loc[2]) / 100)} m above the item`),
    );
    cap.title = `Everything more than ${Math.round((slice.cut - sel.loc[2]) / 100)} m above the item is removed so roofs and ceilings don't hide it. Lighter = higher.`;
    planBox.replaceChildren(cap, plan.el);
  };

  return {
    el: wrap,
    select(it: Collectible) {
      drawWorld(it);
      drawPlan(it);
    },
    hover(it: Collectible | null) {
      world?.highlight(it ? worldMarkers.get(it) ?? null : null);
      plan?.highlight(it ? planMarkers.get(it) ?? null : null);
    },
  };
}
