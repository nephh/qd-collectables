/**
 * Pick the right files out of whatever the user selected or dropped: a whole save
 * folder, or a few files. Files are classified by content, not by name.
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
  /** World saves found, newest first. */
  worlds: WorldCandidate[];
  challenges: { name: string; lastModified: number; data: ChallengeFile } | null;
  /** Files that weren't Queen's Domain saves (or couldn't be read). */
  skipped: string[];
}

/** Big files that can't be saves (screenshots, etc.) are skipped without parsing. */
const MAX_SAVE_BYTES = 64 * 1024 * 1024;

export function classifyFiles(files: InputFile[]): LoadedSet {
  const worlds: WorldCandidate[] = [];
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
    if (isWorldSave(save)) { worlds.push({ name: f.name, lastModified: f.lastModified, bytes: f.bytes, save }); continue; }
    const ch = readChallengeFile(save);
    if (ch) challenges.push({ name: f.name, lastModified: f.lastModified, data: ch });
    else skipped.push(f.name);
  }
  worlds.sort((a, b) => b.lastModified - a.lastModified || a.name.localeCompare(b.name));
  // "Challenges" and "Challenges_Backup" are usually identical; prefer the main one, then the newest.
  challenges.sort((a, b) => Number(/backup/i.test(a.name)) - Number(/backup/i.test(b.name)) || b.lastModified - a.lastModified);
  return { worlds, challenges: challenges[0] ?? null, skipped };
}

/** Default world save: the newest one (a suspend save if you quit mid-game). */
export function defaultWorld(set: LoadedSet): WorldCandidate | null {
  return set.worlds[0] ?? null;
}
