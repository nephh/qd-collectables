# Queen's Domain – Missing Collectibles

A website that shows a Queen's Domain player which collectibles they still haven't found,
and where. The player picks their world save; the site reads it **in the browser** (the file
is never changed or uploaded anywhere), works out what's missing, and shows each item in a
list and on maps generated from the game's own level geometry, measured from the nearest save
point or teleporter so they know where to travel to.

Unofficial fan tool, not affiliated with the developers of Queen's Domain. The item icons,
emblem and maps come from the game's files (see [Game data](#game-data-icons-and-maps)); the
site's footer says so.

Live at **https://queenscollect.com** (Vercel; the site's name is "Queen's Collect").

**Stack:** Next.js 16 (App Router, `output: "export"`, so the result is a plain static site),
React 19, Tailwind CSS 4, TypeScript, Vitest. The game-data tools are Python.

## What the site does

- **Landing page:** three steps: where the saves are (with a Copy path button that copies
  `%LOCALAPPDATA%\QueensDomain\Saved\SaveGames`, which pastes straight into File Explorer;
  the Steam ID folder is shown but not copied), pick `World0.sav`, then add `Challenges`.
  Files can also be dropped onto the page, or a whole folder chosen.
- **Header:** the open save and when the game wrote it, **Add Challenges file** /
  **Use Challenges file**, and **Re-upload save**.
- **Summary:** collectibles left and found, with a progress ring around the game's emblem.
- **Categories** (sidebar): Orbewa eggs, Stat upgrades, Data modules, Silver etched skulls,
  Energy cells, Wind & storm gems, Books, Ceremonial stone tiaras, Chests, Secret walls,
  Weapons, Accessories, Throwables, Treasures, Key items. Each shows found / total; the last
  one viewed is remembered (localStorage `qd-category`).
- **Category panel:** the in-game challenge and its progress, a search box (names, areas, save
  points, keys), **Show collected too**, **Next missing**, and the list grouped by area. Each
  row: status, icon, name, distance and height from the nearest save point, and badges
  (e.g. *Needs Brass Key* on locked chests, *Opened by a switch* on some secret walls).
  ↑ / ↓ move through the list.
- **Maps:**
  - *World map*: every item in the category. Its **level control** (▲ / ▼ or the list)
    switches between the whole world and each area on its own, from the highest area to the
    lowest, so areas stacked under others can be seen (Verdant Hollow is under Obmuer Temple).
    While an area is shown, picking an item elsewhere switches to that item's area.
  - *Floor plan*: the selected item's surroundings, with everything more than a few metres
    above it cut away so roofs and ceilings don't hide it.
  - Both draw a line from the item to its nearest save point. Clicking a marker selects the
    item and scrolls the list to it; hovering a row highlights its marker.
  - **2D / 3D switch** (next to the level control, for both maps; remembered in localStorage
    `qd-map-3d`, 2D by default, hidden without WebGL). 3D lays a textured version of the map
    (the game's own surface colours) over a raised relief built from its heights: drag to move, right-drag / Ctrl or Shift + drag / two
    fingers to turn, scroll to zoom, and the same + / − / ⤢ buttons. Markers, labels, tooltips,
    the save point line, clicking and highlighting are the same SVG markers as in 2D, re-placed
    whenever the camera moves, so they behave identically (and, as in 2D, are never hidden
    behind hills). Heights are drawn at 0.4x: at true scale the game's cliffs and shell walls
    hide the floors. The relief is lit mostly from above, so floors keep their colours and the
    steep sides of walls (where a top-down image can only be smeared downwards) come out darker. Empty space (no geometry) is left out of the mesh so ledges end at their
    edges. three.js and the height images are only downloaded once 3D is turned on.
- **Interactive map for console players** (no save file): a *Console player?* box on the
  landing page opens every collectible on the same maps and lists, with a checkbox on each row
  to tick items off by hand. Ticks are kept in the browser (localStorage `qd-ticked`, item ids;
  ids that disappear after a game update are dropped). The header has **Clear ticks** (click
  twice) and **Open a save file**, which switches to the normal save view. `/?map` opens it
  directly, so it can be linked to. The progress comes from `lib/manual.ts`, the same shape
  `computeProgress` returns, so the rest of the page is shared; challenge counters and
  "can't tell" don't apply there.
- **Phones and tablets:** the sidebar becomes a horizontal strip and the maps stack.

## Running it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest
npm run build      # tsc --noEmit, then next build → static site in out/
```

`out/` can be hosted on any static host (GitHub Pages, Netlify, Cloudflare Pages, an S3
bucket…). There is no server code.

### Developing with real saves

Copy saves into `samples/` (gitignored, along with every `*.sav`). `npm run dev` copies it to
`public/samples/` so the dev server can serve it, and `npm run build` deletes `out/samples`
afterwards, so dev saves never ship (`scripts/dev-samples.mjs`, `scripts/strip-dev-samples.mjs`).

In development only, URL parameters drive the page, which makes checking changes quick:

| Parameter | Does |
|---|---|
| `load=/samples/World0.sav,/samples/Challenges.sav` | opens those files |
| `challenges=off` | unticks *Use Challenges file* |
| `cat=Chests` | opens a category |
| `pick=3` | selects the 3rd row |
| `hover=Orbewa Egg` | hovers the map marker with that name |

e.g. `http://localhost:5173/?load=/samples/World0.sav,/samples/Challenges.sav&cat=Chests`

Tests also read real saves from `QD_SAVE_DIR`, or by default the game's save folder
(read-only), and skip those checks if none are found.

## The save files

Saves are in `%LOCALAPPDATA%\QueensDomain\Saved\SaveGames\<Steam ID>\`. The site recognises
files by their contents, not their names:

| File | What it gives |
|---|---|
| `World0.sav`, `World1.sav`, … | Which world objects are collected, the inventory, and the game's progress counters. Only files named exactly `World<number>.sav` are used; backups such as `World0_backup.sav` and suspend saves are ignored. With several, the newest is shown. |
| `Challenges` | Challenge progress. The game writes it the moment something is completed, while `World0.sav` is only written when the game saves, so it can be ahead. It's shared by every save slot, hence the *Use Challenges file* switch for someone who started a new game. |

Both are Unreal Engine GVAS files, read by the parser in `lib/gvas/` (read-only).

### Why the file picking works the way it does

- **One file, then another, rather than the folder.** Chrome and Edge ask "Upload N files to
  this site?" for any folder picker. Nothing is uploaded, but it looks alarming, so the main
  button picks `World0.sav` with a normal file picker and an **Add Challenges file** button
  appears afterwards. Choosing the whole folder is still offered as a secondary link, with a
  note explaining the prompt.
- **No `showDirectoryPicker`.** Chromium refuses every folder under `%LOCALAPPDATA%`, where
  the saves are.
- **Re-upload, not refresh.** After the game saves again, Chrome won't re-read a file it was
  given earlier (tested), so the button opens the picker again.

## How it decides what's missing (`lib/progress.ts`)

The categories follow the game's own challenges (`FS_ChallengeData` in the game files).

- **World pickups, chests and secret walls:** `SavableActorStates` in the world save, GUID →
  state.
- **Weapons, Accessories, Throwables:** the game counts items you *own*, however you got
  them; these are the items tagged `ItemTags.AchievementWeapon` / `AchievementAccessory` /
  `AchievementThrowables`. Each says where to get it: a world pickup, the shop (with its
  unlock condition), or an NPC reward (shown at the NPC on the map).
- **Secret walls:** only the walls the game counts (not those flagged
  `Don'tCountForAchievement`). Walls opened by a switch aren't recorded one by one; the
  game's counter says how many are open, so those show as *can't tell*.
- **Challenge counters** appear above each category, taking the higher of the world save's
  and the Challenges file's value. A completed challenge marks its whole category as
  collected, which also covers treasures from enemy drops (not placed in the world).

Not shown at all: crystal fragments, teleporter fragments, coins, consumables, other
equipment, and the Artifacts category (its only item, the Pigeon Fossil, is the reward for
handing in all the skulls, not something you find).

### Distance from a save point

Each item is measured from the nearest save point or teleporter **in its own area**. Areas
are stacked and interleaved, so a checkpoint in another area is often close in a straight
line but directly above or below, behind walls. One in another area is used only when it is
nearer *and* level with the item: less than 3 m apart in height (`LEVEL_CM` in the
extractor), e.g. a chest just through a doorway into the next area. A height difference of
3 m or more is shown as "N m higher / lower".

### Names

The site shows only in-game names, never class or actor names:

- Pickups are named after the item they grant (`ItemsToGrant` → the item's `Name`).
- Overrides live in `DISPLAY_NAMES` in `tools/extract_collectibles.py`: the four tiaras the
  game calls just "Ceremonial Stone Tiara" are named by colour from their class names
  (R = red, W = white).
- Every chest is called **Chest**. Locked chests carry a *Needs …* badge naming the key, from
  the chest blueprint's `RequiredKey` (or the placed chest's own): Knights Expedition Chest
  Key, Iryupe Raiders Treasure Key, Blood Angel Josami Key, Brass Key, Umbada's Lost
  Merchandise Key.
- Things that look collectible but aren't (e.g. the library's book receptacle) are in
  `NOT_COLLECTIBLE`; whole categories left out are in `NOT_SHOWN`.

## Game data, icons and maps

Everything under `lib/data/`, `public/maps/`, `public/icons/` and `public/art/` is generated
from the installed game by the scripts in `tools/`. They only read the game's `.pak`
(uncompressed and unencrypted; parsed by `tools/qdlib.py`) and never touch the game or saves.

```sh
# 1. collectibles, categories, save points, names, keys → lib/data/collectibles.json
python -I tools/extract_collectibles.py "D:\SteamLibrary\steamapps\common\QueensDomain"

# 2. maps and icons need numpy + Pillow
python -m venv tools/.venv
tools/.venv/Scripts/python -m pip install numpy pillow
tools/.venv/Scripts/python tools/render_maps.py   "D:\SteamLibrary\steamapps\common\QueensDomain"
tools/.venv/Scripts/python tools/extract_icons.py "D:\SteamLibrary\steamapps\common\QueensDomain"
```

Run the extractor first: the maps and icons are planned around its output. **After a game
update, re-run all three**, then `npm test` (the data tests check that every item has a
save point, an icon, a floor plan and an area map).

- **`render_maps.py`** samples every visible static mesh in the game's levels (skipping
  foliage, effects, water and helper meshes by name, and downward-facing triangles so caves
  stay visible from above) and renders top-down height maps (lighter = higher):
  - `world.webp`: the whole world.
  - `area_NN.webp`: each area alone (the level control), ordered highest first. An area's
    levels are found by which area most of their collectibles and save points belong to.
    Most underground floors are in a shared level, `070_UpperShell`, that holds no
    collectibles, so each area map also includes that shell between just below the area's
    lowest item and just above its highest, near the area's own geometry.
  - `slice_NNN.webp`: floor plans, one per group of items on the same level within 15 m of
    height, cut 3.5 m above the highest of them.
  - `*_tex.webp`: the same maps in the game's own colours, for the 3D view. Every sample also
    takes the colour of its surface: the mesh's first UV channel gives the spot on the texture,
    the triangle's section gives the material slot, the component's `OverrideMaterials` (or
    the mesh's `StaticMaterials`) gives the material, and the material's `Texture_Main`
    parameter (or its parent's) is the base colour texture, averaged down to 64x64 since a
    map pixel covers 40-64 cm. The top surface's colour is lit by the same hill shading and
    darkened a little with depth. About 1 in 8 materials (engine and effect materials) have
    no base colour and get a neutral stone colour. Rendering everything takes about 2 minutes.
  - `*_h.png`: heights for the 3D view, one per image above: the top surface, max-pooled to at
    most 512 px a side, as 16 bits in red/green (blue = there is geometry). Lossless PNG,
    since the 3D view reads the values back.
  - `lib/data/maps.json`: each image's world bounds, its height image (`height`: file, size,
    step in map pixels, and the heights 0 and 65535 stand for), and which floor plan each item
    uses.
- **`extract_icons.py`** decodes the inventory icon of every item (and of every chest key)
  from the game's Texture2D assets (raw BGRA or DXT1/DXT5) to `public/icons/*.webp`, plus the
  emblem and medallion in `public/art/`. Chests and secret walls have no game icon; the site
  draws its own for those.

## Code layout

```
app/
  layout.tsx           fonts, footer, search metadata (title, description, social card, JSON-LD)
  robots.ts, sitemap.ts, manifest.ts   generated robots.txt, sitemap.xml, web app manifest
  page.tsx             renders <App/>
  globals.css          Tailwind theme (colour and font tokens), buttons, map styles
components/
  App.tsx              loading files, drag and drop, header, dev URL parameters
  Landing.tsx          the first page (steps, Copy path, errors)
  CollectiblesView.tsx summary, category sidebar
  CategoryPanel.tsx    challenge notes, search, list, keyboard, Next missing
  icons.tsx            item and category icons, the emblem progress ring, chest/wall drawings
  map/MapPair.tsx      world map (with levels) and floor plan for the selected item
  map/createMapView.ts the pan/zoom SVG map itself (framework-free)
  map/createMapView3D.ts the 3D (three.js) version: same inputs, same MapView, loaded on demand
lib/
  gvas/                read-only Unreal save (GVAS) parser
  load.ts              picks world saves and the Challenges file from the chosen files
  files.ts             reading picked and dropped files and folders
  progress.ts          collected / missing rules (no DOM)
  site.ts              the site's address and name (canonical links, sitemap)
  manual.ts            progress from ticks, for the interactive map (no save file)
  view.ts              what the page says about items: distances, badges, grouping, search
  data/                generated game data (collectibles.json, maps.json)
public/                generated icons, art and maps
scripts/               dev-only sample copying and stripping
tools/                 Python: pak reader, extractor, map renderer, icon extractor,
                       social card and PNG icons (render_og.py)
tests/                 rules (synthetic saves), game data, maps, icons, wording, real saves
```

## Colours and type

Defined as Tailwind tokens in `app/globals.css`: crypt `#16120d`, vault `#211b14`, stone
`#2b241b`, seam `#3b3226`, brass `#b8954f`, gilt `#e3c47e`, bone `#ebe1ca`, ash `#a2957b`;
status colours ember `#e0733b` (missing), verdigris `#72a78e` (collected), sulphur `#d4ad3e`
(can't tell), blood `#e0675a` (errors). Headings are IM Fell English, text Alegreya Sans, with
lining numerals everywhere (Alegreya's old-style "0" reads like an "o").

## Notes

- The type check runs as its own step (`tsc --noEmit` in `npm run build`) and Next's built-in
  one is off (`typescript.ignoreBuildErrors`), because Next 16 doesn't support TypeScript 7.
- `next.config.ts` turns off the `AGENTS.md` file `next dev` would otherwise write into the
  project (`agentRules: false`, `experimental.agentUpgrade: false`).
- The Python scripts are run with `-I` (isolated mode) so nothing in the working folder can
  shadow a standard module.

## Search and sharing

- `lib/site.ts` holds the address. Every absolute URL (canonical link, social card, sitemap,
  robots.txt) comes from it, so a domain change is one line.
- The title and description in `app/layout.tsx` are what Google shows; they name the game,
  "map", "collectibles" and console, which is how players search. The landing intro also names
  the game, since Google reads the visible text too.
- JSON-LD gives Google the site name ("Queen's Collect") and describes it as a free web app.
- `public/og.jpg` (1200x630) is the preview in Discord, Reddit, X and iMessage links. Re-make it
  and the PNG icons with `tools/.venv/Scripts/python -I tools/render_og.py` (uses Georgia from
  the Windows fonts folder).
- The interactive map (`?map`) is the same page, so it shares the canonical `/` and isn't in
  the sitemap.
- To get indexed: add the domain in Google Search Console (a DNS TXT record verifies the whole
  domain), then submit `https://queenscollect.com/sitemap.xml` and request indexing for `/`.
