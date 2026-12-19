/**
 * What the collectibles page says about items and categories. No DOM or React: shared
 * by the components and tested. The wording matches the original site exactly.
 */
import { DB, type Checkpoint, type Collectible, type Progress, type Status } from "./progress.ts";

export const STATUS_TEXT: Record<Status, string> = { got: "Collected", missing: "Not collected", unknown: "Can't tell from the save" };

/** List order within an area: missing, then can't tell, then collected. */
export const STATUS_ORDER: Record<Status, number> = { missing: 0, unknown: 1, got: 2 };

export const statusOf = (progress: Progress, it: Collectible): Status => progress.status.get(it) ?? "missing";

/**
 * How much higher or lower an item is than its save point (dz in metres, item minus save
 * point), e.g. ", 20 m higher"; empty under 3 m, where they count as level.
 */
export function height(dz: number, prefix = ""): string {
  return Math.abs(dz) >= 3 ? `${prefix}${Math.abs(dz)} m ${dz > 0 ? "higher" : "lower"}` : "";
}

/** The save point / teleporter an item's distance is measured from. */
export function nearestCheckpoint(it: Collectible): Checkpoint | null {
  if (!it.loc || !it.near) return null;
  const d = (cp: Checkpoint) => Math.hypot(cp.loc[0] - it.loc![0], cp.loc[1] - it.loc![1], cp.loc[2] - it.loc![2]);
  const same = DB.checkpoints.filter((cp) => cp.name === it.near!.name && cp.area === it.near!.area);
  return (same.length ? same : DB.checkpoints).reduce<Checkpoint | null>((best, cp) => (!best || d(cp) < d(best) ? cp : best), null);
}

/** URL of an item's icon, or null for chests and walls (which have none in the game). */
const iconFile = (texture: string | null | undefined) => (texture ? `/icons/${texture.split(".").pop()}.webp` : null);
export function iconUrl(it: Collectible): string | null {
  return iconFile(it.icon);
}

/** The "where" column: distance from its save point, or how to get it; and its tooltip. */
export function whereText(it: Collectible): { text: string; title: string } {
  let text = "", title = "";
  const fromNpc = it.owned && !it.guids.length;
  if (it.near && !fromNpc) {
    text = `${it.near.meters} m from ${it.near.name}${height(it.near.dz, ", ")}`;
    title = `Nearest ${it.near.kind === "save" ? "save point" : "teleporter"}: ${it.near.area} – ${it.near.name}`;
  } else if (it.source) {
    text = it.source.split("; ")[0];
  }
  if (it.source) title = (title ? title + "\n" : "") + it.source.split("; ").join("\n");
  return { text, title };
}

/** Badges after an item: its hint, and whether an owned item can also be had elsewhere. */
export function badges(it: Collectible): { text: string; hint: boolean; icon?: string | null; title?: string }[] {
  const out: { text: string; hint: boolean; icon?: string | null; title?: string }[] = [];
  if (it.key) out.push({ text: `Needs ${it.key}`, hint: true, icon: iconFile(it.keyIcon), title: `Locked: open it with the ${it.key}` });
  if (it.hint) out.push({ text: it.hint, hint: true });
  if (it.owned && it.source && it.source.split("; ").length > 1) out.push({ text: "also elsewhere", hint: false });
  return out;
}

/** Map tooltip lines for an item: name, then status, area and distance, then sources. */
export function itemTitle(it: Collectible, st: Status): string {
  const lines = [it.name, `${STATUS_TEXT[st]} · ${it.area}${it.near ? ` · ${it.near.meters} m from ${it.near.name}${height(it.near.dz, ", ")}` : ""}`];
  if (it.owned && it.source) lines.push(...it.source.split("; "));
  if (it.key) lines.push(`Needs the ${it.key}`);
  return lines.join("\n");
}

export const NOT_PLACED = "Not placed in the world";

/** Shown items grouped by area (alphabetical, "Not placed in the world" last), each sorted. */
export function groupByArea(shown: Collectible[], progress: Progress): [string, Collectible[]][] {
  const groups = new Map<string, Collectible[]>();
  for (const it of shown) {
    const key = it.area || (it.loc ? "Unknown area" : NOT_PLACED);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(it);
  }
  const last = (a: string) => (a === NOT_PLACED ? 1 : 0);
  const st = (i: Collectible) => statusOf(progress, i);
  return [...groups]
    .sort((a, b) => last(a[0]) - last(b[0]) || a[0].localeCompare(b[0]))
    .map(([area, group]) => [area, [...group].sort((a, b) =>
      STATUS_ORDER[st(a)] - STATUS_ORDER[st(b)] || (a.near?.name ?? "").localeCompare(b.near?.name ?? "") || a.name.localeCompare(b.name))]);
}

export type CategoryNote =
  | { kind: "challenge"; name: string; value: number; max: number; completed: boolean; remark: string }
  | { kind: "text"; text: string };

/** The game's own counter for a category and what it means for the list below. */
export function categoryNotes(cat: string, items: Collectible[], progress: Progress): CategoryNote[] {
  const notes: CategoryNote[] = [];
  const c = progress.counters.get(cat);
  if (c) {
    const src: string[] = [];
    if (c.file !== null && c.file > c.world) src.push(`the Challenges file is ahead of this world save (${c.world}): progress made since the game last saved`);
    if (c.file === null && !progress.usedChallenges) src.push("from the world save only; add your Challenges file for the latest progress");
    notes.push({ kind: "challenge", name: c.challenge.name, value: c.value, max: c.challenge.max, completed: c.completed, remark: src.join("; ") });
    if (c.forced) notes.push({ kind: "text", text: "The challenge is complete, so everything here counts as collected." });
  }
  if (items.some((i) => i.owned)) {
    notes.push({ kind: "text", text: "The game counts items you own, however you got them (found, bought, rewarded)." +
      (progress.manual ? "" : " Status comes from your inventory.") });
  }
  const unknown = items.filter((i) => progress.status.get(i) === "unknown");
  if (unknown.length) {
    const done = progress.unknownDone.get(cat) ?? 0;
    notes.push({ kind: "text", text:
      `${unknown.length} of these are opened by a switch, which the save doesn't record per wall. ` +
      `From the game's counter, ${done} of them ${done === 1 ? "is" : "are"} open.` });
  }
  // Counted things that aren't all placed in the world (treasures from drops and rewards).
  if (c && !c.completed && !items.some((i) => i.owned)) {
    const placedLeft = items.filter((i) => progress.status.get(i) !== "got").length;
    const left = c.challenge.max - c.value;
    if (left > placedLeft) {
      notes.push({ kind: "text", text:
        `The challenge still needs ${left}, but only ${placedLeft} of those are placed in the world. ` +
        `The other ${left - placedLeft} come from enemy drops or rewards, which the save doesn't record per item.` });
    }
  }
  return notes;
}

/** Does an item match the search box? Name, area, or the save point it's measured from. */
export function matches(it: Collectible, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [it.name, it.area, it.near?.name ?? "", it.source ?? "", it.key ?? ""].some((s) => s.toLowerCase().includes(q));
}
