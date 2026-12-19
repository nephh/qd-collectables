import { describe, expect, it } from "vitest";
import { DB, computeProgress } from "../lib/progress.ts";
import { NOT_PLACED, groupByArea, height, iconUrl, matches, nearestCheckpoint, whereText } from "../lib/view.ts";
import { fakeWorld } from "./helpers.ts";

describe("page wording", () => {
  it("mentions height only from 3 m", () => {
    expect(height(2)).toBe("");
    expect(height(-2.9)).toBe("");
    expect(height(3, ", ")).toBe(", 3 m higher");
    expect(height(-40, ", ")).toBe(", 40 m lower");
  });

  it("says how far an item is from its save point, with the height", () => {
    const it = DB.items.find((i) => i.near && !i.owned && Math.abs(i.near.dz) >= 3)!;
    const w = whereText(it);
    expect(w.text).toBe(`${it.near!.meters} m from ${it.near!.name}, ${Math.abs(it.near!.dz)} m ${it.near!.dz > 0 ? "higher" : "lower"}`);
    expect(w.title).toContain(it.near!.name);
  });

  it("finds the save point each item is measured from", () => {
    for (const it of DB.items.filter((i) => i.near)) expect(nearestCheckpoint(it)?.name, it.id).toBe(it.near!.name);
  });

  it("serves icons by texture name, and none for chests", () => {
    expect(iconUrl(DB.items.find((i) => i.category === "Orbewa eggs")!)).toMatch(/^\/icons\/.+\.webp$/);
    expect(iconUrl(DB.items.find((i) => i.category === "Chests")!)).toBeNull();
  });
});

describe("list", () => {
  const progress = computeProgress(fakeWorld({}))!;

  it("groups by area alphabetically, with items not placed in the world last", () => {
    const items = DB.items.filter((i) => i.category === "Weapons");
    const areas = groupByArea(items, progress).map(([a]) => a);
    expect(areas.at(-1)).toBe(NOT_PLACED);
    const placed = areas.filter((a) => a !== NOT_PLACED);
    expect(placed).toEqual([...placed].sort((a, b) => a.localeCompare(b)));
    expect(groupByArea(items, progress).flatMap(([, g]) => g)).toHaveLength(items.length);
  });

  it("searches names, areas and save points, ignoring case", () => {
    const it = DB.items.find((i) => i.near)!;
    expect(matches(it, "")).toBe(true);
    expect(matches(it, it.name.toUpperCase())).toBe(true);
    expect(matches(it, it.area.toLowerCase())).toBe(true);
    expect(matches(it, it.near!.name)).toBe(true);
    expect(matches(it, "no such thing anywhere")).toBe(false);
  });
});
