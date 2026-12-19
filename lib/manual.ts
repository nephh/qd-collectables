/**
 * Progress without a save file, for console players: items are collected when ticked by
 * hand. Ticks are item ids, kept in this browser's localStorage.
 */
import { DB, type Collectible, type Progress, type Status } from "./progress.ts";

export const TICKS_KEY = "qd-ticked";

export function manualProgress(ticked: ReadonlySet<string>, items: Collectible[] = DB.items): Progress {
  const status = new Map<Collectible, Status>();
  for (const it of items) status.set(it, ticked.has(it.id) ? "got" : "missing");
  return { status, counters: new Map(), unknownDone: new Map(), usedChallenges: false, manual: true };
}

/** Ticks from storage, keeping only ids that still exist (the data changes with game updates). */
export function loadTicks(storage: Pick<Storage, "getItem"> | null): Set<string> {
  try {
    const ids = JSON.parse(storage?.getItem(TICKS_KEY) ?? "[]");
    const known = new Set(DB.items.map((i) => i.id));
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && known.has(id)) : []);
  } catch {
    return new Set();
  }
}

export function saveTicks(storage: Pick<Storage, "setItem"> | null, ticked: ReadonlySet<string>): void {
  try { storage?.setItem(TICKS_KEY, JSON.stringify([...ticked])); } catch { /* storage full or blocked */ }
}
