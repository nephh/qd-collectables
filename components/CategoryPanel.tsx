"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Collectible, Progress } from "@/lib/progress.ts";
import { STATUS_TEXT, badges, categoryNotes, groupByArea, matches, statusOf, whereText } from "@/lib/view.ts";
import { ItemIcon } from "./icons.tsx";
import { MapPair } from "./map/MapPair.tsx";

/** Selected item per category (by id), kept while switching categories and re-uploading. */
const selectedByCategory = new Map<string, string>();

const DOT: Record<string, string> = {
  missing: "border-2 border-ember",
  unknown: "border-2 border-dashed border-sulphur",
  got: "bg-verdigris border-2 border-verdigris",
};

export function CategoryPanel({ cat, items, progress, showCollected, onShowCollected, onToggle, Heading = "h2" }: {
  cat: string; items: Collectible[]; progress: Progress; showCollected: boolean; onShowCollected: (v: boolean) => void;
  /** Interactive map (no save file): tick or untick an item. */
  onToggle?: (it: Collectible) => void;
  /** h1 when the category has the page to itself (/chests); it looks the same. */
  Heading?: "h1" | "h2";
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(() => selectedByCategory.get(cat) ?? null);
  const [hovered, setHovered] = useState<Collectible | null>(null);
  const rows = useRef(new Map<Collectible, HTMLTableRowElement>());
  const scrollTo = useRef<Collectible | null>(null);

  const status = useCallback((i: Collectible) => statusOf(progress, i), [progress]);
  const missing = useMemo(() => items.filter((i) => status(i) !== "got"), [items, status]);
  const base = showCollected ? items : missing;
  const shown = useMemo(() => base.filter((i) => matches(i, query)), [base, query]);
  const groups = useMemo(() => groupByArea(shown, progress), [shown, progress]);
  const order = useMemo(() => groups.flatMap(([, g]) => g), [groups]);
  const notes = useMemo(() => categoryNotes(cat, items, progress), [cat, items, progress]);

  // Keep the previous selection for this category, else the first missing item.
  const selected = items.find((i) => i.id === picked) ?? base.find((i) => i.loc) ?? base[0] ?? items[0];
  useEffect(() => { if (selected) selectedByCategory.set(cat, selected.id); }, [cat, selected]);

  const select = useCallback((it: Collectible, scroll: boolean) => {
    setPicked(it.id);
    if (scroll) scrollTo.current = it;
  }, []);
  useEffect(() => {
    if (scrollTo.current) rows.current.get(scrollTo.current)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    scrollTo.current = null;
  });

  // Next missing item after the selected one, in list order (wrapping around).
  const nextMissing = useCallback(() => {
    const todo = order.filter((i) => status(i) !== "got");
    if (!todo.length) return;
    const at = order.indexOf(selected);
    const next = order.slice(at + 1).find((i) => status(i) !== "got") ?? todo[0];
    select(next, true);
  }, [order, selected, status, select]);

  // ↑ / ↓ move through the list; the maps follow.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const t = e.target;
      if ((t instanceof Element && t.closest("input, select, textarea, [contenteditable]")) || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!order.length) return;
      e.preventDefault();
      const at = order.indexOf(selected);
      const next = at < 0 ? order[0] : order[Math.min(order.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
      select(next, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, selected, select]);

  const unit = items[0]?.owned ? "owned" : "collected";
  const anyMissing = missing.length > 0;

  return (
    <div className="min-w-0">
      <Heading className="m-0 flex flex-wrap items-baseline gap-x-3 font-display text-[28px] leading-tight font-normal text-bone">
        {cat}
        <span className="font-sans text-[15px] text-ash">{items.length - missing.length} of {items.length} {unit}</span>
      </Heading>

      <div className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed">
        {notes.map((n, i) => n.kind === "challenge" ? (
          <p key={i} className="m-0">
            <span className="text-ash">In-game challenge </span>
            <strong className="font-semibold text-gilt">&ldquo;{n.name}&rdquo;</strong>
            <span>: {n.value} / {n.max}</span>
            {n.completed && <span className="font-semibold text-verdigris"> ✓ completed</span>}
            {n.remark && <span className="text-[12.5px] text-ash"> · {n.remark}</span>}
          </p>
        ) : (
          <p key={i} className="m-0 max-w-[80ch] text-[12.5px] text-ash">{n.text}</p>
        ))}
      </div>

      <div className="mt-3 mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={showCollected} onChange={(e) => onShowCollected(e.target.checked)} className="h-4 w-4 accent-brass" />
          Show collected too
        </label>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names, areas, save points"
          aria-label="Search this category"
          className="w-64 max-w-full rounded-[3px] border border-seam bg-crypt px-2.5 py-1.5 text-sm text-bone placeholder:text-ash/70 focus:border-brass focus:outline-none" />
        <button type="button" className="btn" onClick={nextMissing} disabled={!anyMissing} title="Jump to the next item you haven't collected">
          Next missing
        </button>
        <span className="hidden text-[12.5px] text-ash md:inline">
          {onToggle ? "Tick items as you collect them. " : ""}Click an item to see it on the map. ↑ ↓ to move through the list.
        </span>
      </div>

      {selected && <MapPair items={items} progress={progress} selected={selected} hovered={hovered} onPick={(it) => select(it, true)} />}

      <div className="mt-4">
        {base.length === 0 ? (
          <p className="font-semibold text-verdigris">All {items.length} collected.</p>
        ) : shown.length === 0 ? (
          <p className="text-ash">Nothing here matches &ldquo;{query}&rdquo;.</p>
        ) : groups.map(([area, group]) => (
          <section key={area} className="mb-4">
            <h3 className="m-0 mb-1 flex items-center gap-3 font-display text-[18px] font-normal text-brass">
              {area}
              <span className="h-px flex-1 bg-gradient-to-r from-brass/40 to-transparent" />
            </h3>
            <table className="w-full border-collapse">
              <tbody>
                {group.map((it) => {
                  const st = status(it);
                  const where = whereText(it);
                  const isSel = it === selected;
                  return (
                    <tr key={it.id}
                      ref={(el) => { if (el) rows.current.set(it, el); else rows.current.delete(it); }}
                      data-row={it.id}
                      className={`col-row cursor-pointer border-b border-seam/60 ${isSel ? "bg-stone shadow-[inset_3px_0_0_var(--color-brass)]" : "hover:bg-vault"} ${st === "got" ? "text-ash" : ""}`}
                      onClick={() => select(it, false)}
                      onMouseEnter={() => setHovered(it)}
                      onMouseLeave={() => setHovered(null)}>
                      {onToggle ? (
                        <td className="w-[30px] py-1 pl-2" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={st === "got"} onChange={() => onToggle(it)}
                            aria-label={`${it.name}, ${where.text || it.area}: collected`} title={st === "got" ? "Collected (untick)" : "Tick when collected"}
                            className="h-[18px] w-[18px] cursor-pointer accent-verdigris align-middle" />
                        </td>
                      ) : (
                        <td className="w-[30px] py-1 pl-2" title={STATUS_TEXT[st]}>
                          <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[st]}`} />
                          <span className="sr-only">{STATUS_TEXT[st]}</span>
                        </td>
                      )}
                      <td className="w-[40px] py-1"><ItemIcon item={it} size={32} className={st === "got" ? "opacity-60" : ""} /></td>
                      <td className="w-[34%] py-1 pr-3 font-medium">{it.name}</td>
                      <td className="py-1 pr-3 text-[14px]" title={where.title}>{where.text}</td>
                      <td className="py-1 pr-2 text-right whitespace-nowrap">
                        {badges(it).map((b) => (
                          <span key={b.text} title={b.title}
                            className="ml-1.5 inline-flex items-center gap-1 rounded-[3px] border border-seam bg-vault px-1.5 py-px align-middle text-[11.5px] text-ash">
                            {b.icon && <img src={b.icon} alt="" width={16} height={16} className="h-4 w-4" />}
                            {b.text}
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </div>
  );
}
