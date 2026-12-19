import "./style.css";
import { classifyFiles, type InputFile, type LoadedSet } from "./load.ts";
import { renderCollectibles } from "./ui/collectibles.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const landing = $("landing");
const landingError = $("landing-error");
const view = $("view");
const filesBar = $("files");
const worldName = $("world-name");
const refreshBtn = $<HTMLButtonElement>("refresh-btn");
const useChallenges = $<HTMLInputElement>("use-challenges");
const useChallengesLabel = $("use-challenges-label");
const filesNote = $("files-note");
const folderInput = $<HTMLInputElement>("folder-input");
const fileInput = $<HTMLInputElement>("file-input");
const challengesInput = $<HTMLInputElement>("challenges-input");
const addChallengesBtn = $<HTMLButtonElement>("add-challenges");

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
  if (!set.worlds.length && set.challenges && loaded) {
    // Just the Challenges file (e.g. dropped onto an open save): add it.
    loaded.challenges = set.challenges;
    useChallenges.checked = true;
    showChallengesState();
    render();
    return;
  }
  if (!set.worlds.length) {
    const what = set.otherWorlds.length
      ? `Only backup or renamed world saves were found (${set.otherWorlds.join(", ")}); just the game's own WorldN.sav files are read.`
      : set.challenges ? "Only the Challenges file was found." : "None of these are Queen's Domain saves.";
    showLandingError(`${what} Choose World0.sav from your save folder first.`);
    return;
  }
  loaded = set;
  landingError.hidden = true;
  useChallenges.checked = set.challenges !== null;
  showChallengesState();
  render();
}

/** Checkbox when there's a Challenges file, otherwise a button to add one; and a note. */
function showChallengesState(note = "", kind: "info" | "warn" = "info"): void {
  const has = loaded?.challenges != null;
  useChallengesLabel.hidden = !has;
  addChallengesBtn.hidden = has;
  filesNote.textContent = note || (has ? "" : "For the latest progress, add Challenges from the same folder.");
  filesNote.className = kind === "warn" ? "small warn" : "muted small";
}

/** The "Add Challenges file" button: read it and add it to the loaded world save. */
async function addChallenges(files: File[]): Promise<void> {
  if (!loaded || !files.length) return;
  const set = classifyFiles(await readFiles(files));
  if (!set.challenges) {
    showChallengesState(`${files.map((f) => f.name).join(", ")} isn't the Challenges file. It's next to World0.sav, named "Challenges".`, "warn");
    return;
  }
  loaded.challenges = set.challenges;
  useChallenges.checked = true;
  showChallengesState();
  render();
}

function render(): void {
  if (!loaded) return;
  const world = loaded.worlds[0];   // the newest, if several were picked
  worldName.textContent = world.name;
  if (world.lastModified) {
    worldName.append(" ", Object.assign(document.createElement("small"), {
      textContent: `saved ${new Date(world.lastModified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`,
    }));
  }
  worldName.title = loaded.worlds.length > 1 ? `Newest of ${loaded.worlds.map((w) => w.name).join(", ")}` : "";
  const challenges = useChallenges.checked ? loaded.challenges?.data ?? null : null;
  landing.hidden = true;
  view.hidden = false;
  filesBar.hidden = false;
  refreshBtn.hidden = false;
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
addChallengesBtn.addEventListener("click", () => challengesInput.click());
challengesInput.addEventListener("change", () => {
  void addChallenges([...(challengesInput.files ?? [])]);
  challengesInput.value = "";
});
for (const input of [folderInput, fileInput]) {
  input.addEventListener("change", () => {
    void openFiles([...(input.files ?? [])]);
    input.value = "";
  });
}
// Browsers won't re-read a picked file once the game has rewritten it, so this picks it again.
refreshBtn.addEventListener("click", () => fileInput.click());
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
