import type { Collectible } from "@/lib/progress.ts";
import { iconUrl } from "@/lib/view.ts";

/** Chests have no inventory icon in the game: a brass-bound chest in the same spirit. */
function ChestIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <path d="M5 14c0-5 4-8 11-8s11 3 11 8v1H5z" fill="#6b4a2b" stroke="#2a1c10" strokeWidth="1" />
      <rect x="5" y="15" width="22" height="11" rx="1" fill="#5a3d23" stroke="#2a1c10" strokeWidth="1" />
      <path d="M5 15h22M9 7.5V26M23 7.5V26" stroke="#c9a45c" strokeWidth="2" fill="none" />
      <rect x="13.5" y="13" width="5" height="6" rx="1" fill="#e3c47e" stroke="#2a1c10" strokeWidth="0.8" />
      <circle cx="16" cy="16.2" r="0.9" fill="#2a1c10" />
    </svg>
  );
}

/** Secret walls have no icon either: cracked masonry. */
function WallIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect x="4" y="5" width="24" height="22" rx="1" fill="#6d6455" stroke="#26211a" strokeWidth="1" />
      <path d="M4 12h24M4 19.5h24M12 5v7M21 12v7.5M10 19.5V27M19 19.5V27" stroke="#3b342a" strokeWidth="1.3" />
      <path d="M17 6l-2 5 3 3-2 4 2 3-1 5" stroke="#16120d" strokeWidth="1.6" fill="none" strokeLinejoin="round" />
      <path d="M17 6l-2 5 3 3-2 4 2 3-1 5" stroke="#e3c47e" strokeWidth="0.6" fill="none" opacity="0.7" />
    </svg>
  );
}

/** An item's in-game icon, or a drawn one for chests and walls. */
export function ItemIcon({ item, size = 32, className = "" }: { item: Collectible; size?: number; className?: string }) {
  const url = iconUrl(item);
  if (url) return <img src={url} alt="" width={size} height={size} className={`shrink-0 ${className}`} loading="lazy" decoding="async" />;
  return <span className={`inline-flex shrink-0 ${className}`}>{item.category === "Secret walls" ? <WallIcon size={size} /> : <ChestIcon size={size} />}</span>;
}

/** The category's icon: the icon of its first item that has one. */
export function CategoryIcon({ items, size = 28 }: { items: Collectible[]; size?: number }) {
  const withIcon = items.find((i) => i.icon) ?? items[0];
  return withIcon ? <ItemIcon item={withIcon} size={size} /> : null;
}

/**
 * The game's gold rosette with a progress ring: how much of everything is found.
 * `fraction` 0..1.
 */
export function Emblem({ fraction, size = 96, label }: { fraction: number; size?: number; label?: string }) {
  const r = 46, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role={label ? "img" : undefined} aria-label={label}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#3b3226" strokeWidth="3" />
        {fraction > 0 && (
          <circle cx="50" cy="50" r={r} fill="none" stroke="url(#gilt)" strokeWidth="3" strokeLinecap={fraction >= 1 ? "butt" : "round"}
            strokeDasharray={`${c * Math.min(1, fraction)} ${c}`} />
        )}
        <defs>
          <linearGradient id="gilt" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f0d595" /><stop offset="1" stopColor="#9a7a3d" />
          </linearGradient>
        </defs>
      </svg>
      <img src="/art/emblem.webp" alt="" className="h-[82%] w-[82%] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
    </span>
  );
}
