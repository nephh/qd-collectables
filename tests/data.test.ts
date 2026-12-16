import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DB } from "../src/ui/progress.ts";

const REMOVED = ["Crystal fragments", "Teleporter fragments", "Coins", "Consumables", "Other equipment"];

describe("collectibles data", () => {
  it("has unique ids and GUIDs, and only known categories", () => {
    const ids = new Set<string>(), guids = new Set<string>();
    for (const it of DB.items) {
      expect(DB.categories).toContain(it.category);
      expect(ids.has(it.id), it.id).toBe(false);
      ids.add(it.id);
      for (const g of it.guids) {
        expect(g).toMatch(/^[0-9a-f]{32}$/);
        expect(guids.has(g)).toBe(false);
        guids.add(g);
      }
    }
  });

  it("leaves out the categories this site doesn't show", () => {
    for (const c of REMOVED) expect(DB.categories).not.toContain(c);
  });

  it("has exactly as many entries as the game's challenges count", () => {
    for (const cat of ["Secret walls", "Weapons", "Accessories", "Throwables", "Fish Wife eggs", "Flying sword relics"]) {
      expect(DB.items.filter((i) => i.category === cat).length, cat).toBe(DB.challenges[cat].max);
    }
  });

  it("says where to get every item that isn't placed in the world", () => {
    for (const it of DB.items.filter((i) => i.owned && !i.guids.length)) expect(it.source, it.name).toBeTruthy();
  });
});

describe("rendered maps", () => {
  const maps = JSON.parse(readFileSync("src/data/maps.json", "utf-8")) as {
    world: { file: string };
    slices: { file: string; bounds: number[]; cut: number }[];
    itemSlice: Record<string, number>;
  };

  it("has an image for the overview and every floor plan", () => {
    for (const f of [maps.world.file, ...maps.slices.map((s) => s.file)]) expect(existsSync(join("public", "maps", f)), f).toBe(true);
  });

  it("gives every placed collectible a floor plan that contains it, cut above it", () => {
    for (const it of DB.items.filter((i) => i.loc)) {
      const s = maps.slices[maps.itemSlice[it.id]];
      expect(s, it.id).toBeDefined();
      const [x, y, z] = it.loc!;
      const [xmin, xmax, ymin, ymax] = s.bounds;
      expect(x >= xmin && x <= xmax && y >= ymin && y <= ymax).toBe(true);
      expect(s.cut).toBeGreaterThan(z);
    }
  });
});
