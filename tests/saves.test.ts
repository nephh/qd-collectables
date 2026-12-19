/**
 * Checks against real saves, which are only ever READ. Uses QD_SAVE_DIR, or the game's own
 * SaveGames folder for the first Steam user; skipped when there are none.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readSave, type Property, type Value } from "../src/gvas/index.ts";
import { classifyFiles } from "../src/load.ts";
import { DB, computeProgress } from "../src/ui/progress.ts";

function saveDir(): string | null {
  if (process.env.QD_SAVE_DIR) return process.env.QD_SAVE_DIR;
  const root = join(process.env.LOCALAPPDATA ?? "", "QueensDomain", "Saved", "SaveGames");
  if (!existsSync(root)) return null;
  const user = readdirSync(root).find((d) => /^\d+$/.test(d));
  return user ? join(root, user) : null;
}
const dir = saveDir();
const names = dir ? readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()) : [];
const saves = names.filter((f) => f.endsWith(".sav") || /^Challenges/.test(f));

function rawPaths(props: Property[]): string[] {
  const out: string[] = [];
  const visit = (v: Value, path: string) => {
    switch (v.kind) {
      case "raw": out.push(path); break;
      case "struct": if (v.body.kind === "props") v.body.props.forEach((p) => visit(p.value, `${path}.${p.name}`)); break;
      case "array": case "set": v.items.forEach((x, i) => visit(x, `${path}[${i}]`)); break;
      case "map": v.entries.forEach((e, i) => { visit(e.key, `${path}{${i}}.key`); visit(e.value, `${path}{${i}}.value`); }); break;
    }
  };
  props.forEach((p) => visit(p.value, p.name));
  return out;
}

describe.skipIf(!saves.length)("real saves", () => {
  for (const f of saves) {
    it(`${f} is fully understood`, () => {
      expect(rawPaths(readSave(new Uint8Array(readFileSync(join(dir!, f)))).properties)).toEqual([]);
    });
  }

  const set = classifyFiles(names.map((name) => ({ name, lastModified: statSync(join(dir!, name)).mtimeMs, bytes: new Uint8Array(readFileSync(join(dir!, name))) })));

  it("finds the world saves and the Challenges file in the save folder", () => {
    expect(set.worlds.map((w) => w.name)).toContain("World0.sav");
    for (const w of set.worlds) expect(w.name).toMatch(/^World\d+\.sav$/i);
    for (const n of names.filter((n) => /^World\d+_backup/i.test(n))) expect(set.otherWorlds).toContain(n);
    expect(set.challenges).not.toBeNull();
    expect(set.skipped).toContain("steam_autocloud.vdf");
  });

  for (const w of set.worlds) {
    it(`${w.name}: owned/opened counts equal the game's own counters`, () => {
      const p = computeProgress(w.save)!;
      for (const cat of ["Secret walls", "Weapons", "Accessories", "Throwables"]) {
        const got = DB.items.filter((i) => i.category === cat && p.status.get(i) === "got").length;
        expect(got, cat).toBe(Math.min(p.counters.get(cat)!.world, DB.challenges[cat].max));
      }
    });

    it(`${w.name}: eggs found = eggs handed in + eggs carried`, () => {
      const nsd = w.save.properties.find((x) => x.name === "NamedSaveData")!.value;
      const inv = w.save.properties.find((x) => x.name === "InventoryContents")!.value;
      const num = (m: Value, k: string) => (m.kind === "map" ? m.entries.find((e) => e.key.kind === "str" && e.key.v === k)?.value : undefined);
      const handed = num(nsd, "FishWifeTotalEggs"), carried = num(inv, "/Game/Items/KeyItems/Egg/FishWifeEgg.FishWifeEgg");
      const n = (v: Value | undefined) => (v?.kind === "int" ? v.v : 0);
      const p = computeProgress(w.save)!;   // world only: no challenge forcing
      const found = DB.items.filter((i) => i.category === "Orbewa eggs" && p.status.get(i) === "got").length;
      expect(found).toBe(Math.min(50, n(handed) + n(carried)));
    });

    it(`${w.name} + Challenges: completed challenges leave nothing missing in their category`, () => {
      const p = computeProgress(w.save, set.challenges!.data)!;
      for (const [cat, c] of p.counters) {
        expect(c.value).toBeGreaterThanOrEqual(c.world);
        if (set.challenges!.data.completed.has(c.challenge.id)) {
          expect(DB.items.filter((i) => i.category === cat).every((i) => p.status.get(i) === "got"), cat).toBe(true);
        }
      }
    });
  }
});
