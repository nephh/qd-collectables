import { describe, expect, it } from "vitest";
import { TICKS_KEY, loadTicks, manualProgress, saveTicks } from "../lib/manual.ts";
import { DB } from "../lib/progress.ts";
import { categoryNotes } from "../lib/view.ts";

function memoryStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("interactive map (no save file)", () => {
  it("counts ticked items as collected and everything else as missing", () => {
    const [a, b] = DB.items;
    const p = manualProgress(new Set([a.id]));
    expect(p.manual).toBe(true);
    expect(p.status.get(a)).toBe("got");
    expect(p.status.get(b)).toBe("missing");
    expect(DB.items.every((i) => p.status.has(i))).toBe(true);
    expect(DB.items.some((i) => p.status.get(i) === "unknown")).toBe(false);
  });

  it("keeps ticks in storage, dropping ids no longer in the game data", () => {
    const s = memoryStorage();
    const ids = DB.items.slice(0, 3).map((i) => i.id);
    saveTicks(s, new Set(ids));
    expect([...loadTicks(s)].sort()).toEqual([...ids].sort());
    s.setItem(TICKS_KEY, JSON.stringify([ids[0], "not-an-item", 42]));
    expect([...loadTicks(s)]).toEqual([ids[0]]);
  });

  it("survives missing or broken storage", () => {
    expect(loadTicks(null).size).toBe(0);
    expect(loadTicks(memoryStorage({ [TICKS_KEY]: "{not json" })).size).toBe(0);
  });

  it("shows no challenge counters and doesn't mention the save's inventory", () => {
    const p = manualProgress(new Set());
    for (const cat of DB.categories) {
      const notes = categoryNotes(cat, DB.items.filter((i) => i.category === cat), p);
      expect(notes.some((n) => n.kind === "challenge"), cat).toBe(false);
      expect(notes.some((n) => n.kind === "text" && n.text.includes("inventory")), cat).toBe(false);
    }
  });
});
