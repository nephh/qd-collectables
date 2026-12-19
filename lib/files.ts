/** Reading picked or dropped files in the browser. */
import type { InputFile } from "./load.ts";

/** Only small files can be saves; anything else in a folder is skipped without reading it. */
export async function readFiles(files: File[]): Promise<InputFile[]> {
  const small = files.filter((f) => f.size > 0 && f.size < 64 * 1024 * 1024);
  return Promise.all(small.map(async (f) => ({ name: f.name, lastModified: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) })));
}

/** Files from a drop, including the contents of dropped folders (one level of subfolders). */
export async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory)) return [...dt.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
    if (entry.isFile) {
      out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
    } else if (entry.isDirectory && depth < 2) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, depth + 1);
      }
    }
  };
  for (const e of entries) await walk(e, 0);
  return out;
}
