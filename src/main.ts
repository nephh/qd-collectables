import "./style.css";
import { classifyFiles, type InputFile, type LoadedSet } from "./load.ts";
import { renderCollectibles } from "./ui/collectibles.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const landing = $("landing");
const landingError = $("landing-error");
const view = $("view");
const filesBar = $("files");
const worldSelect = $<HTMLSelectElement>("world-select");
const useChallenges = $<HTMLInputElement>("use-challenges");
const useChallengesLabel = $("use-challenges-label");
const filesNote = $("files-note");
const openBtn = $<HTMLButtonElement>("open-btn");
const folderInput = $<HTMLInputElement>("folder-input");
const fileInput = $<HTMLInputElement>("file-input");

let loaded: LoadedSet | null = null;

// ---- loading ---------------------------------------------------------------

async function readFiles(files: File[]): Promise<InputFile[]> {
  // Only small files can be saves; skip anything else in the folder without reading it.
  const small = files.filter((f) => f.size > 0 && f.size < 64 * 1024 * 1024);
  return Promise.all(small.map(async (f) => ({ name: f.name, lastModified: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) })));
}

async function openFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  const set = classifyFiles(await readFiles(files));
  if (!set.worlds.length) {
    const what = set.otherWorlds.length
      ? `Only backup or renamed world saves were found (${set.otherWorlds.join(", ")}); just the game's own WorldN.sav files are read.`
      : set.challenges ? "Only the Challenges file was found." : "None of these are Queen's Domain saves.";
    showLandingError(`${what} Choose the save folder, or include World0.sav.`);
    return;
  }
  loaded = set;
  landingError.hidden = true;
  worldSelect.replaceChildren(...set.worlds.map((w, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `${w.name}${w.lastModified ? ` · ${new Date(w.lastModified).toLocaleString()}` : ""}`;
    return o;
  }));
  worldSelect.disabled = set.worlds.length < 2;
  useChallenges.checked = set.challenges !== null;
  useChallengesLabel.hidden = set.challenges === null;
  filesNote.textContent = set.challenges ? "" : "No Challenges file: results may be a little behind.";
  filesNote.className = set.challenges ? "muted small" : "small warn";
  filesNote.title = set.challenges ? "" : "The Challenges file is written as soon as you complete something; World0.sav only when the game saves. Open the whole save folder to include it.";
  render();
}

function render(): void {
  if (!loaded) return;
  const world = loaded.worlds[Number(worldSelect.value) || 0];
  const challenges = useChallenges.checked ? loaded.challenges?.data ?? null : null;
  landing.hidden = true;
  view.hidden = false;
  filesBar.hidden = false;
  openBtn.hidden = false;
  view.replaceChildren();
  renderCollectibles(view, world.save, challenges);
}

function showLandingError(msg: string): void {
  landing.hidden = false;
  view.hidden = true;
  landingError.textContent = msg;
  landingError.hidden = false;
}

/** Files from a drop, including the contents of dropped folders (one level of subfolders). */
async function droppedFiles(dt: DataTransfer): Promise<File[]> {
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

// ---- wiring ----------------------------------------------------------------

$("landing-folder").addEventListener("click", () => folderInput.click());
$("landing-files").addEventListener("click", () => fileInput.click());
openBtn.addEventListener("click", () => folderInput.click());
for (const input of [folderInput, fileInput]) {
  input.addEventListener("change", () => {
    void openFiles([...(input.files ?? [])]);
    input.value = "";
  });
}
worldSelect.addEventListener("change", render);
useChallenges.addEventListener("change", render);

document.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("dragging");
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  if (e.dataTransfer) void droppedFiles(e.dataTransfer).then(openFiles);
});

// Dev only: ?load=/samples/World0.sav,/samples/Challenges.sav opens files served by the dev server.
// Then &cat=<category>, &pick=<row index or text>, &hover=<marker name> for screenshots.
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search);
  const paths = q.get("load");
  if (paths) {
    void Promise.all(paths.split(",").map((p) => fetch(p)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${r.statusText}`))))
      .then((b) => new File([b], p.split("/").pop()!))))
      .then(async (fs) => {
        await openFiles(fs);
        if (q.get("challenges") === "off") { useChallenges.checked = false; render(); }
        const cat = q.get("cat");
        if (cat) document.querySelector<HTMLButtonElement>(`button[data-cat="${CSS.escape(cat)}"]`)?.click();
        const pick = q.get("pick");
        if (pick) {
          const rows = [...document.querySelectorAll<HTMLTableRowElement>(".col-table tr")];
          (/^\d+$/.test(pick) ? rows[Number(pick)] : rows.find((r) => r.textContent?.includes(pick)))?.click();
        }
        const hover = q.get("hover");
        if (hover) setTimeout(() => {
          const g = document.querySelector<SVGGElement>(`.col-maps .mk[data-name="${CSS.escape(hover)}"]`);
          const r = g?.getBoundingClientRect();
          if (g && r) g.dispatchEvent(new PointerEvent("pointerenter", { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
        }, 300);
      })
      .catch((e) => showLandingError(`Couldn't load ${paths}: ${e.message}`));
  }
}
