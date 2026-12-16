import type { Property, SaveFile, Value } from "../src/gvas/index.ts";

const prop = (name: string, value: Value): Property => ({ name, type: "MapProperty", arrayIndex: 0, propGuid: null, value });
const str = (v: string): Value => ({ kind: "str", v });
const int = (v: number): Value => ({ kind: "int", v });

/** A minimal world save: actor states by GUID, inventory paths, NamedSaveData counters. */
export function fakeWorld(opts: { states?: Record<string, number>; inventory?: string[]; nsd?: Record<string, number> }): SaveFile {
  return {
    header: { saveGameVersion: 2, packageVersion: 522, engine: { major: 4, minor: 27, patch: 2, changelist: 0, branch: null }, customVersionFormat: 3, customVersions: [], saveGameClass: null },
    trailer: "00000000",
    properties: [
      prop("SavableActorStates", { kind: "map", removed: [], entries: Object.entries(opts.states ?? {}).map(([g, s]) => ({ key: { kind: "struct", body: { kind: "guid", v: g } }, value: int(s) })) }),
      prop("NamedSaveData", { kind: "map", removed: [], entries: Object.entries(opts.nsd ?? {}).map(([k, v]) => ({ key: str(k), value: int(v) })) }),
      prop("InventoryContents", { kind: "map", removed: [], entries: (opts.inventory ?? []).map((k) => ({ key: str(k), value: int(1) })) }),
    ],
  };
}

/** A minimal Challenges file. */
export function fakeChallenges(stats: Record<string, number>, completed: string[]): SaveFile {
  const w = fakeWorld({});
  return {
    ...w,
    properties: [
      prop("ChallengeStats", { kind: "map", removed: [], entries: Object.entries(stats).map(([k, v]) => ({ key: str(k), value: int(v) })) }),
      { name: "CompletedChallenges", type: "SetProperty", arrayIndex: 0, propGuid: null, value: { kind: "set", removed: [], items: completed.map(str) } },
    ],
  };
}
