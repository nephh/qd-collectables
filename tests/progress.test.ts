import { describe, expect, it } from "vitest";
import { DB, computeProgress, readChallengeFile, type Collectible } from "../src/ui/progress.ts";
import { MAIN_WORLD_NAME, classifyFiles } from "../src/load.ts";
import { fakeChallenges, fakeWorld } from "./helpers.ts";

const inCat = (cat: string) => DB.items.filter((i) => i.category === cat);
const statusOf = (p: NonNullable<ReturnType<typeof computeProgress>>, items: Collectible[]) => items.map((i) => p.status.get(i));

describe("progress rules", () => {
  it("returns null for a save that isn't a world save", () => {
    expect(computeProgress(fakeChallenges({}, []))).toBeNull();
  });

  it("marks world objects collected by their GUID state", () => {
    const eggs = inCat("Orbewa eggs");
    const p = computeProgress(fakeWorld({ states: { [eggs[0].guids[0]]: 1, [eggs[1].guids[0]]: 0 } }))!;
    expect(p.status.get(eggs[0])).toBe("got");
    expect(p.status.get(eggs[1])).toBe("missing");
    expect(p.status.get(eggs[2])).toBe("missing");
  });

  it("counts weapons/accessories/throwables by ownership, not by pickup", () => {
    for (const cat of ["Weapons", "Accessories", "Throwables"]) {
      const items = inCat(cat);
      expect(items.every((i) => i.owned), cat).toBe(true);
      // Taking a world pickup doesn't matter; owning the item does.
      const withPickup = items.find((i) => i.guids.length)!;
      const p = computeProgress(fakeWorld({ states: { [withPickup.guids[0]]: 1 }, inventory: [items[1].owned!] }))!;
      expect(p.status.get(items[1]), cat).toBe("got");
      if (withPickup !== items[1]) expect(p.status.get(withPickup), cat).toBe("missing");
    }
  });

  it("resolves switch-opened walls from the game's counter", () => {
    const walls = inCat("Secret walls");
    const switches = walls.filter((w) => w.switch);
    const normal = walls.filter((w) => !w.switch);
    expect(switches.length).toBeGreaterThan(0);
    const states = Object.fromEntries(normal.slice(0, 10).map((w) => [w.guids[0], 1]));
    const all = computeProgress(fakeWorld({ states, nsd: { TotalSecretDoorsOpened: 10 + switches.length } }))!;
    expect(statusOf(all, switches).every((s) => s === "got")).toBe(true);
    const none = computeProgress(fakeWorld({ states, nsd: { TotalSecretDoorsOpened: 10 } }))!;
    expect(statusOf(none, switches).every((s) => s === "missing")).toBe(true);
    if (switches.length > 1) {
      const some = computeProgress(fakeWorld({ states, nsd: { TotalSecretDoorsOpened: 11 } }))!;
      expect(statusOf(some, switches).every((s) => s === "unknown")).toBe(true);
      expect(some.unknownDone.get("Secret walls")).toBe(1);
    }
  });

  it("uses the Challenges file when it is ahead of the world save", () => {
    const ch = DB.challenges["Treasures"];
    const file = readChallengeFile(fakeChallenges({ [ch.id]: ch.max - 1 }, []))!;
    const p = computeProgress(fakeWorld({ nsd: { [ch.stats[0]]: 5 } }), file)!;
    const c = p.counters.get("Treasures")!;
    expect([c.world, c.file, c.value, c.completed]).toEqual([5, ch.max - 1, ch.max - 1, false]);
  });

  it("marks a whole category collected when its challenge is completed", () => {
    const ch = DB.challenges["Treasures"];
    const file = readChallengeFile(fakeChallenges({ [ch.id]: ch.max }, [ch.id]))!;
    const world = fakeWorld({});
    const withFile = computeProgress(world, file)!;
    expect(statusOf(withFile, inCat("Treasures")).every((s) => s === "got")).toBe(true);
    expect(withFile.counters.get("Treasures")!.forced).toBe(true);
    // Other categories are unaffected.
    expect(statusOf(withFile, inCat("Orbewa eggs")).every((s) => s === "missing")).toBe(true);
    // Without the file (e.g. a new game on another slot) nothing is forced.
    const without = computeProgress(world, null)!;
    expect(statusOf(without, inCat("Treasures")).every((s) => s === "missing")).toBe(true);
  });

  it("treats a world counter at its target as completed too", () => {
    const ch = DB.challenges["Orbewa eggs"];
    const p = computeProgress(fakeWorld({ nsd: { [ch.stats[0]]: ch.max } }))!;
    expect(statusOf(p, inCat("Orbewa eggs")).every((s) => s === "got")).toBe(true);
  });
});

describe("file classification", () => {
  it("skips files that aren't saves", () => {
    const set = classifyFiles([
      { name: "steam_autocloud.vdf", lastModified: 0, bytes: new TextEncoder().encode('"cloud" { }') },
      { name: "empty", lastModified: 0, bytes: new Uint8Array() },
    ]);
    expect(set.worlds).toEqual([]);
    expect(set.challenges).toBeNull();
    expect(set.skipped).toEqual(["steam_autocloud.vdf", "empty"]);
  });

  it("offers only the main world saves, named WorldN.sav", () => {
    for (const name of ["World0.sav", "world12.SAV"]) expect(MAIN_WORLD_NAME.test(name), name).toBe(true);
    for (const name of ["World0_backup.sav", "World0_backup_1.sav", "World0 - Copy.sav", "World.sav", "World0.sav.bak", "System0.sav"])
      expect(MAIN_WORLD_NAME.test(name), name).toBe(false);
  });
});
