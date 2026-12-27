"use client";
/**
 * The whole page: the landing page until a world save is open, then the header and the
 * collectibles. Files are read in the browser only. Without a save (console players), the
 * interactive map shows every collectible to tick off by hand; ?map opens it directly, and
 * each category has its own address there (/chests), which is this same page.
 */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { categoryOf, categoryPage } from "@/lib/categories.ts";
import { droppedFiles, readFiles } from "@/lib/files.ts";
import { classifyFiles, type LoadedSet } from "@/lib/load.ts";
import { loadTicks, manualProgress, saveTicks } from "@/lib/manual.ts";
import { computeProgress, type Collectible } from "@/lib/progress.ts";
import { HOME_TITLE, SITE_NAME } from "@/lib/site.ts";
import { CollectiblesView } from "./CollectiblesView.tsx";
import { Emblem } from "./icons.tsx";
import { Landing } from "./Landing.tsx";

type Note = { text: string; kind: "info" | "warn" } | null;

export function App() {
  const [loaded, setLoaded] = useState<LoadedSet | null>(null);
  const [useChallenges, setUseChallenges] = useState(true);
  const [note, setNote] = useState<Note>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // The category in the address (/chests), if any: the interactive map, open on it.
  const category = categoryOf(usePathname());
  const [mapMode, setMapModeState] = useState(category !== null);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const loadedRef = useRef<LoadedSet | null>(null);
  loadedRef.current = loaded;

  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const challengesInput = useRef<HTMLInputElement>(null);

  /** The interactive map, reflected in the URL (?map) so it can be linked to and survives a refresh. */
  const setMapMode = useCallback((on: boolean) => {
    setMapModeState(on);
    const url = new URL(location.href);
    url.pathname = "/";
    if (on) url.searchParams.set("map", ""); else url.searchParams.delete("map");
    history.replaceState(null, "", url.toString().replace("map=", "map"));
    if (on) window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    setTicked(loadTicks(window.localStorage));
    if (new URLSearchParams(location.search).has("map")) setMapModeState(true);
  }, []);
  const toggle = useCallback((it: Collectible) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(it.id)) next.add(it.id);
      saveTicks(window.localStorage, next);
      return next;
    });
    setConfirmClear(false);
  }, []);
  const clearTicks = () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setTicked(new Set());
    saveTicks(window.localStorage, new Set());
    setConfirmClear(false);
  };

  const openFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setMapMode(false);
    const set = classifyFiles(await readFiles(files));
    const current = loadedRef.current;
    if (!set.worlds.length && set.challenges && current) {
      // Just the Challenges file (e.g. dropped onto an open save): add it.
      setLoaded({ ...current, challenges: set.challenges });
      setUseChallenges(true);
      setNote(null);
      return;
    }
    if (!set.worlds.length) {
      const what = set.otherWorlds.length
        ? `Only backup or renamed world saves were found (${set.otherWorlds.join(", ")}); just the game's own WorldN.sav files are read.`
        : set.challenges ? "Only the Challenges file was found." : "None of these are Queen's Domain saves.";
      setLoaded(null);
      setLandingError(`${what} Choose World0.sav from your save folder first.`);
      return;
    }
    setLoaded(set);
    setLandingError(null);
    setUseChallenges(set.challenges !== null);
    setNote(null);
  }, [setMapMode]);

  /** The "Add Challenges file" button: read it and add it to the open world save. */
  const addChallenges = useCallback(async (files: File[]) => {
    const current = loadedRef.current;
    if (!current || !files.length) return;
    const set = classifyFiles(await readFiles(files));
    if (!set.challenges) {
      setNote({ text: `${files.map((f) => f.name).join(", ")} isn't the Challenges file. It's next to World0.sav, named "Challenges".`, kind: "warn" });
      return;
    }
    setLoaded({ ...current, challenges: set.challenges });
    setUseChallenges(true);
    setNote(null);
  }, []);

  // Drop files or a folder anywhere on the page.
  useEffect(() => {
    const over = (e: DragEvent) => { e.preventDefault(); setDragging(true); };
    const leave = (e: DragEvent) => { if (e.relatedTarget === null) setDragging(false); };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer) void droppedFiles(e.dataTransfer).then(openFiles);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
    };
  }, [openFiles]);

  useDevLoader(openFiles, setUseChallenges);

  const world = loaded?.worlds[0];   // the newest, if several were picked
  const hasChallenges = loaded?.challenges != null;
  const challengeData = useChallenges ? loaded?.challenges?.data ?? null : null;
  const progress = useMemo(() => (world ? computeProgress(world.save, challengeData) : null), [world, challengeData]);
  const manual = useMemo(() => manualProgress(ticked), [ticked]);
  const showMap = mapMode && !loaded;
  // Categories switch in place, so the tab title has to follow the address.
  useEffect(() => {
    document.title = showMap && category ? `${categoryPage(category).title} | ${SITE_NAME}` : HOME_TITLE;
  }, [showMap, category]);
  const pickedFiles = (input: HTMLInputElement | null, then: (f: File[]) => Promise<void>) => {
    if (!input) return;
    void then([...(input.files ?? [])]);
    input.value = "";
  };

  return (
    <>
      <header className="z-10 border-b border-seam bg-crypt/92 backdrop-blur md:sticky md:top-0">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5">
          <a href="/" className="flex items-center gap-2.5 no-underline" onClick={(e) => { if (loaded) { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); } }}>
            <img src="/art/emblem.webp" alt="" className="h-8 w-8" />
            <span className="font-display text-[19px] leading-none text-bone">Queen&rsquo;s Collect</span>
          </a>
          {loaded && world && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-semibold" title={loaded.worlds.length > 1 ? `Newest of ${loaded.worlds.map((w) => w.name).join(", ")}` : undefined}>
                {world.name}
                {world.lastModified ? (
                  <small className="ml-1.5 text-[13px] font-normal text-ash">
                    saved {new Date(world.lastModified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                  </small>
                ) : null}
              </span>
              {hasChallenges ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm" title="The Challenges file is shared by every save slot. Turn this off if you started a new game.">
                  <input type="checkbox" checked={useChallenges} onChange={(e) => setUseChallenges(e.target.checked)} className="h-4 w-4 accent-brass" />
                  Use Challenges file
                </label>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => challengesInput.current?.click()}
                  title="The Challenges file is written as soon as you complete something; World0.sav only when the game saves. Adding it shows your latest progress.">
                  Add Challenges file
                </button>
              )}
              {(note || !hasChallenges) && (
                <span className={`text-[13px] ${note?.kind === "warn" ? "text-blood" : "text-ash"}`}>
                  {note?.text ?? "For the latest progress, add Challenges from the same folder."}
                </span>
              )}
            </div>
          )}
          {showMap && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-semibold">Interactive map</span>
              <span className="text-[13px] text-ash">Your ticks are kept in this browser.</span>
              <button type="button" className={`btn ${confirmClear ? "border-blood text-blood" : ""}`} onClick={clearTicks}
                onBlur={() => setConfirmClear(false)} disabled={!ticked.size && !confirmClear}>
                {confirmClear ? `Untick all ${ticked.size}? Click again` : "Clear ticks"}
              </button>
            </div>
          )}
          {showMap && (
            <button type="button" className="btn ml-auto" onClick={() => fileInput.current?.click()}
              title="On PC? Open World0.sav to see your progress from the save instead">
              Open a save file
            </button>
          )}
          {loaded && (
            <button type="button" className="btn ml-auto" onClick={() => fileInput.current?.click()}
              title="After the game has saved, pick World0.sav again (and Challenges with it) to see your latest progress">
              Re-upload save
            </button>
          )}
        </div>
        <input ref={folderInput} type="file" multiple hidden {...{ webkitdirectory: "" }} onChange={(e) => pickedFiles(e.currentTarget, openFiles)} />
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => pickedFiles(e.currentTarget, openFiles)} />
        <input ref={challengesInput} type="file" hidden onChange={(e) => pickedFiles(e.currentTarget, addChallenges)} />
      </header>

      <main className={`mx-auto w-full max-w-[1480px] px-5 pt-5 ${loaded || showMap ? "pb-14" : "pb-3"} ${dragging ? "outline-2 outline-dashed -outline-offset-8 outline-brass" : ""}`}>
        {loaded && world ? (
          <CollectiblesView progress={progress} />
        ) : showMap ? (
          <CollectiblesView progress={manual} onToggle={toggle} category={category} />
        ) : (
          <Landing error={landingError} onPickWorld={() => fileInput.current?.click()} onPickFolder={() => folderInput.current?.click()}
            onOpenMap={() => setMapMode(true)} />
        )}
      </main>
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-20 grid place-items-center bg-crypt/70">
          <div className="flex flex-col items-center gap-3 text-center">
            <Emblem fraction={1} size={120} />
            <p className="m-0 font-display text-[26px] text-gilt">Drop your save files or folder</p>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Dev only: ?load=/samples/World0.sav,/samples/Challenges.sav opens files served by the dev
 * server (copied from samples/). Then &challenges=off, &cat=<category>, &pick=<row index or
 * text>, &hover=<marker name> for screenshots.
 */
function useDevLoader(openFiles: (f: File[]) => Promise<void>, setUseChallenges: (v: boolean) => void) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const q = new URLSearchParams(location.search);
    const paths = q.get("load");
    if (!paths) return;
    const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void Promise.all(paths.split(",").map((p) => fetch(p)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${r.statusText}`))))
      .then((b) => new File([b], p.split("/").pop()!))))
      .then(async (fs) => {
        await openFiles(fs);
        if (q.get("challenges") === "off") setUseChallenges(false);
        await later(100);
        const cat = q.get("cat");
        if (cat) document.querySelector<HTMLButtonElement>(`button[data-cat="${CSS.escape(cat)}"]`)?.click();
        await later(100);
        const pick = q.get("pick");
        if (pick) {
          const rows = [...document.querySelectorAll<HTMLTableRowElement>(".col-row")];
          (/^\d+$/.test(pick) ? rows[Number(pick)] : rows.find((r) => r.textContent?.includes(pick)))?.click();
        }
        const hover = q.get("hover");
        if (hover) setTimeout(() => {
          const g = document.querySelector<SVGGElement>(`.mk[data-name="${CSS.escape(hover)}"]`);
          const r = g?.getBoundingClientRect();
          if (g && r) g.dispatchEvent(new PointerEvent("pointerenter", { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
        }, 400);
      })
      .catch((e) => console.error(`Couldn't load ${paths}: ${e.message}`));
  }, [openFiles, setUseChallenges]);
}
