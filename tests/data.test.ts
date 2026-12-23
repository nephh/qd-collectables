import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DB } from "../lib/progress.ts";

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
    for (const cat of ["Secret walls", "Weapons", "Accessories", "Throwables", "Orbewa eggs", "Wind & storm gems"]) {
      expect(DB.items.filter((i) => i.category === cat).length, cat).toBe(DB.challenges[cat].max);
    }
  });

  it("measures each item from a save point in its own area, or a level one in the next area", () => {
    const placed = DB.items.filter((i) => i.loc);
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const it of placed) {
      expect(it.near, it.id).toBeTruthy();
      const cp = DB.checkpoints.find((c) => c.name === it.near!.name && c.area === it.near!.area)!;
      expect(cp, it.near!.name).toBeDefined();
      const level = (c: { loc: number[] }) => Math.abs(c.loc[2] - it.loc![2]) < 300;
      if (it.near!.area !== it.area) expect(level(cp), `${it.name} (${it.id})`).toBe(true);
      // Nothing allowed is nearer.
      const best = Math.min(...DB.checkpoints.filter((c) => c.area === it.area || level(c)).map((c) => dist(c.loc, it.loc!)));
      // Rounded by the extractor (Python rounds halves to even), so within half a metre.
      expect(Math.abs(it.near!.meters - best / 100), it.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(it.near!.dz - (it.loc![2] - cp.loc[2]) / 100), it.id).toBeLessThanOrEqual(0.5);
    }
  });

  it("has an icon image for every item that has an icon, and one for every item but chests and walls", () => {
    for (const it of DB.items) {
      if (it.icon) expect(existsSync(join("public", "icons", `${it.icon.split(".").pop()}.webp`)), it.icon).toBe(true);
      else expect(["Chests", "Secret walls"], `${it.name} has no icon`).toContain(it.category);
    }
  });

  it("calls every chest a chest, and names the key a locked one needs, with its icon", () => {
    const chests = DB.items.filter((i) => i.category === "Chests");
    for (const c of chests) expect(c.name).toBe("Chest");
    const locked = chests.filter((c) => c.key);
    expect(locked.length).toBeGreaterThan(0);
    for (const c of locked) {
      expect(c.key, c.id).toMatch(/Key$/);
      expect(existsSync(join("public", "icons", `${c.keyIcon!.split(".").pop()}.webp`)), c.key).toBe(true);
    }
    expect(DB.items.filter((i) => i.key && i.category !== "Chests")).toEqual([]);
  });

  it("says where to get every item that isn't placed in the world", () => {
    for (const it of DB.items.filter((i) => i.owned && !i.guids.length)) expect(it.source, it.name).toBeTruthy();
  });
});

describe("rendered maps", () => {
  const maps = JSON.parse(readFileSync("lib/data/maps.json", "utf-8")) as {
    world: { file: string };
    areas: { name: string; file: string; bounds: number[] }[];
    slices: { file: string; bounds: number[]; cut: number }[];
    itemSlice: Record<string, number>;
  };

  it("has an image for the overview and every floor plan", () => {
    for (const f of [maps.world.file, ...maps.areas.map((a) => a.file), ...maps.slices.map((s) => s.file)]) expect(existsSync(join("public", "maps", f)), f).toBe(true);
  });

  it("draws every area on its own, containing its collectibles and save points", () => {
    const areas = new Set(DB.items.filter((i) => i.loc).map((i) => i.area));
    expect(maps.areas.map((a) => a.name).sort()).toEqual([...areas].sort());
    for (const a of maps.areas) {
      const [xmin, xmax, ymin, ymax] = a.bounds;
      const pts = [...DB.items.filter((i) => i.loc && i.area === a.name).map((i) => i.loc!),
        ...DB.checkpoints.filter((c) => c.area === a.name).map((c) => c.loc)];
      for (const [x, y] of pts) expect(x >= xmin && x <= xmax && y >= ymin && y <= ymax, a.name).toBe(true);
    }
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

  it("has a height image for the 3D view of every map, matching its map image", () => {
    type Height = { file: string; size: [number, number]; step: number; z: [number, number] };
    const all = [maps.world, ...maps.areas, ...maps.slices] as unknown as { file: string; size: [number, number]; height: Height }[];
    for (const m of all) {
      const h = m.height;
      expect(h, m.file).toBeDefined();
      expect(existsSync(join("public", "maps", h.file)), h.file).toBe(true);
      expect(h.file.endsWith(".png"), h.file).toBe(true);
      // Covers the whole map image, at most 512 px a side.
      expect(h.size[0] * h.step).toBeGreaterThanOrEqual(m.size[0]);
      expect(h.size[1] * h.step).toBeGreaterThanOrEqual(m.size[1]);
      expect(Math.max(...h.size)).toBeLessThanOrEqual(512);
      expect(h.z[1]).toBeGreaterThanOrEqual(h.z[0]);
    }
  });

  it("has a textured version (the game's own colours) of every map for the 3D view", () => {
    const all = [maps.world, ...maps.areas, ...maps.slices] as unknown as { file: string; texture?: string }[];
    for (const m of all) {
      expect(m.texture, m.file).toBe(m.file.replace(".webp", "_tex.webp"));
      expect(existsSync(join("public", "maps", m.texture!)), m.texture).toBe(true);
    }
  });
});
