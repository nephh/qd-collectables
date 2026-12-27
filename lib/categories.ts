/**
 * The category pages (/orbewa-eggs, /chests, ...): their addresses, and the titles and
 * descriptions search engines show. Titles use the words players search for ("silver skull locations",
 * "secret doors"); counts come from the game data, so they follow game updates.
 */
import { DB } from "./progress.ts";

export interface CategoryPage {
  cat: string;
  slug: string;
  /** Search result title, without the site name. */
  title: string;
  description: string;
}

/** What each page calls its items: `search` in titles (players' words), `name` in descriptions. */
const WORDING: Record<string, { slug: string; search: string; name: string }> = {
  "Orbewa eggs": { slug: "orbewa-eggs", search: "Orbewa Egg", name: "Orbewa eggs" },
  "Stat upgrades": { slug: "stat-upgrades", search: "Stat Upgrade", name: "stat upgrades" },
  "Data modules": { slug: "data-modules", search: "Data Module", name: "data modules" },
  "Silver etched skulls": { slug: "silver-etched-skulls", search: "Silver Skull", name: "silver etched skulls" },
  "Energy cells": { slug: "energy-cells", search: "Energy Cell", name: "energy cells" },
  "Wind & storm gems": { slug: "wind-and-storm-gems", search: "Wind & Storm Gem", name: "wind and storm gems" },
  "Books": { slug: "books", search: "Book", name: "books" },
  "Ceremonial stone tiaras": { slug: "ceremonial-stone-tiaras", search: "Stone Tiara", name: "ceremonial stone tiaras" },
  "Chests": { slug: "chests", search: "Chest", name: "chests" },
  "Secret walls": { slug: "secret-walls", search: "Secret Door", name: "secret walls (hidden doors)" },
  "Weapons": { slug: "weapons", search: "Weapon", name: "weapons" },
  "Accessories": { slug: "accessories", search: "Accessory", name: "accessories" },
  "Throwables": { slug: "throwables", search: "Throwing Weapon", name: "throwables" },
  "Treasures": { slug: "treasures", search: "Treasure", name: "treasures" },
  "Key items": { slug: "key-items", search: "Key Item", name: "key items" },
};

function build(cat: string): CategoryPage {
  const w = WORDING[cat];
  if (!w) throw new Error(`No page wording for the category "${cat}": add it to WORDING in lib/categories.ts`);
  const items = DB.items.filter((i) => i.category === cat);
  const placed = items.filter((i) => i.loc).length;
  const total = items.length;
  const challenge = DB.challenges[cat];
  // Some items (shop, rewards) have no place, so those pages don't promise every one on the map.
  const every = placed === total;

  // The game counts more chests and treasures than are placed in the world: don't say "all" there.
  const complete = !challenge || challenge.max <= total;
  const count = complete ? `all ${total}` : `${total}`;

  return {
    cat, slug: w.slug,
    title: `Queen's Domain ${w.search} Locations: ${complete ? "All " : ""}${total}${every ? " on a Map" : ""}`,
    description: every
      ? `Find ${count} ${w.name} in Queen's Domain on an interactive map, listed by area with the nearest save point to each. Tick them off as you go.`
      : `How to get ${count} ${w.name} in Queen's Domain: ${placed} on an interactive map with the nearest save point, plus shops and rewards. Tick them off as you go.`,
  };
}

export const CATEGORY_PAGES: CategoryPage[] = DB.categories.map(build);

export const categoryPage = (cat: string) => CATEGORY_PAGES.find((p) => p.cat === cat)!;

/** The category in an address ("/chests"), or null for any other page. */
export const categoryOf = (path: string | null) => CATEGORY_PAGES.find((p) => path?.replace(/\/$/, "") === `/${p.slug}`)?.cat ?? null;
