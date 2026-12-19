/**
 * Pick the right files out of whatever the user selected or dropped: a whole save
 * folder, or a few files. Files are classified by content; world saves are only
 * offered when named like the game's own (World0.sav, World1.sav, ...), so backups
 * and other copies aren't listed.
 */
import { readSave, type SaveFile } from "./gvas/index.ts";
import { isWorldSave, readChallengeFile, type ChallengeFile } from "./ui/progress.ts";

export interface InputFile {
  name: string;
  lastModified: number;
  bytes: Uint8Array;
}

export interface WorldCandidate {
  name: string;
  lastModified: number;
  bytes: Uint8Array;
  save: SaveFile;
}

export interface LoadedSet {
  /** Main world saves (WorldN.sav), newest first. */
  worlds: WorldCandidate[];
  /** World saves left out because of their name (backups, renamed copies). */
  otherWorlds: string[];
  challenges: { name: string; lastModified: number; data: ChallengeFile } | null;
  /** Files that weren't Queen's Domain saves (or couldn't be read). */
  skipped: string[];
}

/** Big files that can't be saves (screenshots, etc.) are skipped without parsing. */
const MAX_SAVE_BYTES = 64 * 1024 * 1024;

/** The game's main world saves: World0.sav, World1.sav, ... and nothing after the number. */
export const MAIN_WORLD_NAME = /^World\d+\.sav$/i;

export function classifyFiles(files: InputFile[]): LoadedSet {
  const worlds: WorldCandidate[] = [];
  const otherWorlds: string[] = [];
  const challenges: { name: string; lastModified: number; data: ChallengeFile }[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (f.bytes.length > MAX_SAVE_BYTES || f.bytes.length < 4) { skipped.push(f.name); continue; }
    let save: SaveFile;
    try {
      save = readSave(f.bytes);
    } catch {
      skipped.push(f.name);
      continue;
    }
    if (isWorldSave(save)) {
      if (MAIN_WORLD_NAME.test(f.name)) worlds.push({ name: f.name, lastModified: f.lastModified, bytes: f.bytes, save });
      else otherWorlds.push(f.name);
      continue;
    }
    const ch = readChallengeFile(save);
    if (ch) challenges.push({ name: f.name, lastModified: f.lastModified, data: ch });
    else skipped.push(f.name);
  }
  worlds.sort((a, b) => b.lastModified - a.lastModified || a.name.localeCompare(b.name));
  // "Challenges" and "Challenges_Backup" are usually identical; prefer the main one, then the newest.
  challenges.sort((a, b) => Number(/backup/i.test(a.name)) - Number(/backup/i.test(b.name)) || b.lastModified - a.lastModified);
  return { worlds, otherWorlds, challenges: challenges[0] ?? null, skipped };
}

/** Default world save: the newest one. */
export function defaultWorld(set: LoadedSet): WorldCandidate | null {
  return set.worlds[0] ?? null;
}
