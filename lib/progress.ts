/**
 * What's collected, using the same rules as the game's challenges. No DOM: shared and tested.
 *
 * - World pickups, chests and walls: World0.sav SavableActorStates (GUID -> state >= 1).
 * - "Collect every weapon/accessory/throwable": items you own (InventoryContents).
 * - Challenge counters: World0.sav NamedSaveData, and the account-wide Challenges file
 *   (ChallengeStats / CompletedChallenges). The Challenges file is written immediately,
 *   the world only when the game saves, so it can be ahead.
 */
import type { SaveFile } from "./gvas/types.ts";
import data from "./data/collectibles.json";

export interface Collectible {
  /** Stable key: first GUID for world objects, item path for owned items. */
  id: string;
  guids: string[];
  category: string;
  name: string;
  cls: string;
  map: string;
  actor: string;
  loc: [number, number, number] | null;
  hint: string;
  area: string;
  /** Save point / teleporter it's measured from; dz = metres the item is above it (negative: below). */
  near: { name: string; area: string; kind: "save" | "teleporter"; meters: number; dz: number } | null;
  /** Inventory item path: collected = owned (not = its world pickup taken). */
  owned?: string;
  /** How to get an owned-type item: world, shop, NPC reward... */
  source?: string;
  /** Inventory icon texture (/Game/... path); the site serves it as /icons/<name>.webp. Chests and walls have none. */
  icon?: string | null;
  /** Chests: the key it needs (in-game name) and that key's icon texture. */
  key?: string;
  keyIcon?: string | null;
  /** Wall opened by a switch: the save doesn't record it per wall. */
  switch?: boolean;
}
export interface Checkpoint {
  asset: string;
  kind: "save" | "teleporter";
  map: string;
  area: string;
  name: string;
  loc: [number, number, number];
}
export interface Challenge {
  id: string;
  name: string;
  max: number;
  /** NamedSaveData counters in the world save; progress is their sum. */
  stats: string[];
}
export interface CollectibleData {
  source: { pak: string; size: number; mtime: number };
  categories: string[];
  challenges: Record<string, Challenge>;
  checkpoints: Checkpoint[];
  items: Collectible[];
}

export const DB = data as unknown as CollectibleData;

export type Status = "got" | "missing" | "unknown";

export interface CategoryCounter {
  challenge: Challenge;
  /** Counter in the world save. */
  world: number;
  /** Counter in the Challenges file, if loaded. */
  file: number | null;
  /** Best known value: the higher of the two. */
  value: number;
  /** Marked completed (Challenges file) or counter at its target. */
  completed: boolean;
  /** Everything in the category was marked collected because the challenge is complete. */
  forced: boolean;
}

export interface Progress {
  status: Map<Collectible, Status>;
  counters: Map<string, CategoryCounter>;
  /** Per category: how many of its "unknown" items the counter says are done. */
  unknownDone: Map<string, number>;
  /** A Challenges file was used. */
  usedChallenges: boolean;
  /** No save file: items are ticked off by hand (see lib/manual.ts). */
  manual?: boolean;
}

export interface ChallengeFile {
  stats: Map<string, number>;
  completed: Set<string>;
}

function prop(save: SaveFile, name: string) {
  return save.properties.find((p) => p.name === name)?.value;
}

/** GUID -> state number from the save, or null if this isn't a world save. */
export function actorStates(save: SaveFile): Map<string, number> | null {
  const m = prop(save, "SavableActorStates");
  if (!m || m.kind !== "map") return null;
  const out = new Map<string, number>();
  for (const e of m.entries) {
    if (e.key.kind === "struct" && e.key.body.kind === "guid" && e.value.kind === "int") out.set(e.key.body.v, e.value.v);
  }
  return out;
}

function strKeyed(save: SaveFile, name: string): Map<string, number> {
  const out = new Map<string, number>();
  const m = prop(save, name);
  if (m?.kind !== "map") return out;
  for (const e of m.entries) {
    if (e.key.kind === "str" && e.key.v !== null && (e.value.kind === "int" || e.value.kind === "float")) out.set(e.key.v, e.value.v);
  }
  return out;
}

/** Counters and completed challenges from the Challenges file, or null if it isn't one. */
export function readChallengeFile(save: SaveFile): ChallengeFile | null {
  const stats = prop(save, "ChallengeStats");
  if (stats?.kind !== "map") return null;
  const completed = new Set<string>();
  const set = prop(save, "CompletedChallenges");
  if (set?.kind === "set") for (const i of set.items) if (i.kind === "str" && i.v) completed.add(i.v);
  return { stats: strKeyed(save, "ChallengeStats"), completed };
}

export function isWorldSave(save: SaveFile): boolean {
  return actorStates(save) !== null;
}

/**
 * Collected / missing / unknown for every item.
 * With a Challenges file, a completed challenge marks its whole category collected.
 */
export function computeProgress(world: SaveFile, challenges: ChallengeFile | null = null, items: Collectible[] = DB.items): Progress | null {
  const states = actorStates(world);
  if (!states) return null;
  const inventory = strKeyed(world, "InventoryContents");
  const nsd = strKeyed(world, "NamedSaveData");
  const status = new Map<Collectible, Status>();
  for (const it of items) {
    if (it.owned) status.set(it, inventory.has(it.owned) ? "got" : "missing");
    else if (it.guids.some((g) => (states.get(g) ?? 0) >= 1)) status.set(it, "got");
    else status.set(it, it.switch ? "unknown" : "missing");
  }

  const counters = new Map<string, CategoryCounter>();
  const unknownDone = new Map<string, number>();
  for (const [cat, ch] of Object.entries(DB.challenges ?? {})) {
    const worldValue = ch.stats.reduce((sum, k) => sum + (nsd.get(k) ?? 0), 0);
    const file = challenges ? challenges.stats.get(ch.id) ?? null : null;
    const value = Math.max(worldValue, file ?? 0);
    const completed = value >= ch.max || (challenges?.completed.has(ch.id) ?? false);
    const inCat = items.filter((i) => i.category === cat);
    // A completed challenge means everything it counts is collected, even if the world save is older.
    const forced = completed && inCat.some((i) => status.get(i) !== "got");
    if (completed) for (const i of inCat) status.set(i, "got");
    counters.set(cat, { challenge: ch, world: worldValue, file, value, completed, forced });
    if (completed) continue;

    // Walls opened by switches aren't saved per wall; the counter tells how many are open.
    const unknown = inCat.filter((i) => status.get(i) === "unknown");
    if (!unknown.length) continue;
    const known = inCat.filter((i) => status.get(i) === "got").length;
    const done = Math.max(0, Math.min(unknown.length, value - known));
    unknownDone.set(cat, done);
    if (done === unknown.length) for (const i of unknown) status.set(i, "got");
    else if (done === 0) for (const i of unknown) status.set(i, "missing");
  }
  return { status, counters, unknownDone, usedChallenges: challenges !== null };
}
