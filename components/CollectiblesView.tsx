"use client";
import { useEffect, useMemo, useState } from "react";
import { categoryPage } from "@/lib/categories.ts";
import { DB, type Collectible, type Progress } from "@/lib/progress.ts";
import { CategoryPanel } from "./CategoryPanel.tsx";
import { CategoryIcon, Emblem } from "./icons.tsx";

const CATEGORY_KEY = "qd-category";

/** Show collected items too: one setting for every category, kept across re-uploads. On the
 * interactive map (no save) it starts on, so ticked items stay in the list to untick. */
const showCollectedSetting = { save: false, map: true };

/**
 * The summary, categories and the selected category. `progress` comes from a save file, or
 * from ticks (the interactive map for console players), in which case `onToggle` ticks an item.
 * On the interactive map each category has its own address; `category` is the one in it.
 */
export function CollectiblesView({ progress, onToggle, category = null }: {
  progress: Progress | null; onToggle?: (it: Collectible) => void; category?: string | null;
}) {
  const mode = progress?.manual ? "map" : "save";
  const [picked, setPicked] = useState(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(CATEGORY_KEY) : null;
    return saved && DB.categories.includes(saved) ? saved : DB.categories.includes("Orbewa eggs") ? "Orbewa eggs" : DB.categories[0];
  });
  const active = category ?? picked;
  const [showCollected, setShowCollected] = useState(showCollectedSetting[mode]);
  useEffect(() => { window.localStorage.setItem(CATEGORY_KEY, active); }, [active]);

  const byCat = useMemo(() => {
    const m = new Map<string, Collectible[]>();
    for (const c of DB.categories) m.set(c, []);
    for (const it of DB.items) m.get(it.category)?.push(it);
    return m;
  }, []);

  if (!progress) {
    return <p className="text-ash">This file has no world state. Open World0.sav to see collectibles.</p>;
  }
  const got = (i: Collectible) => progress.status.get(i) === "got";
  let gotN = 0, total = 0;
  for (const items of byCat.values()) { total += items.length; gotN += items.filter(got).length; }
  const built = new Date(DB.source.mtime * 1000).toLocaleDateString();

  return (
    <div>
      <section className="flex items-center gap-4 sm:gap-5">
        <Emblem fraction={gotN / total} size={84} label={`${gotN} of ${total} found`} />
        <div className="min-w-0">
          <p className="col-summary m-0 font-display text-[24px] leading-tight text-bone sm:text-[30px]">
            {total === gotN ? "Everything collected!" : `${total - gotN} collectibles left`}
            <span className="ml-3 font-sans text-[15px] text-ash">{gotN} of {total} found</span>
          </p>
          <p className="col-note m-0 mt-1 max-w-[95ch] text-[12px] leading-relaxed text-ash sm:text-[12.5px]">
            {progress.manual
              ? "Every collectible in the game. Tick them off as you find them; your ticks are kept in this browser. "
              : `Matched against in-game data (game files dated ${built}). `}
            Distances are straight-line from the nearest
            save point or teleporter in the same area (or in the next area, if that one is closer and on the same level).
            {progress.manual || progress.usedChallenges ? "" : " Without the Challenges file, progress since the game last saved isn't shown."}
          </p>
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Categories"
          className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-2 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:border-r lg:border-seam lg:px-0 lg:pr-3 lg:pb-0">
          {DB.categories.map((cat) => {
            const items = byCat.get(cat)!;
            const n = items.filter(got).length;
            const done = n === items.length;
            const isActive = cat === active;
            const props = {
              "data-cat": cat,
              "aria-current": isActive ? "true" as const : undefined,
              className: `group flex shrink-0 items-center gap-2.5 rounded-[3px] border px-2 py-1.5 text-left transition-colors lg:w-full
                  ${isActive ? "border-brass/60 bg-stone" : "border-transparent hover:bg-vault"}`,
            };
            const content = (
              <>
                <CategoryIcon items={items} size={28} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={`truncate text-[14.5px] ${isActive ? "font-semibold text-gilt" : "text-bone"}`}>{cat}</span>
                    <span className={`text-[13px] tabular-nums ${done ? "font-semibold text-verdigris" : "text-ash"}`}>{n}/{items.length}</span>
                  </span>
                  <span className="block h-[3px] w-full min-w-24 overflow-hidden rounded-full bg-seam">
                    <span className={`block h-full ${done ? "bg-verdigris" : "bg-brass"}`} style={{ width: `${(100 * n) / items.length}%` }} />
                  </span>
                </span>
              </>
            );
            if (!progress.manual) return <button key={cat} type="button" onClick={() => setPicked(cat)} {...props}>{content}</button>;
            // A real link, for search engines and new tabs, but a plain click switches in place.
            const href = `/${categoryPage(cat).slug}`;
            return (
              <a key={cat} href={href} {...props} onClick={(e) => {
                if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                if (cat !== category) window.history.pushState(null, "", href);
              }}>{content}</a>
            );
          })}
        </nav>
        <CategoryPanel key={active} cat={active} Heading={category ? "h1" : "h2"} items={byCat.get(active)!} progress={progress} onToggle={onToggle}
          showCollected={showCollected} onShowCollected={(v) => { showCollectedSetting[mode] = v; setShowCollected(v); }} />
      </div>
    </div>
  );
}
