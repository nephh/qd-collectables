# Queen's Domain – Missing Collectibles

A website that shows a Queen's Domain player which collectibles they still haven't found,
and where. The player picks their world save; the site reads it **in the browser** (the file
is never changed or uploaded anywhere), works out what's missing, and shows each item in a
list and on maps generated from the game's own level geometry, measured from the nearest save
point or teleporter so they know where to travel to.

Unofficial fan tool, not affiliated with the developers of Queen's Domain. The item icons,
emblem and maps come from the game's files (see [Game data](#game-data-icons-and-maps)); the
site's footer says so.

Live at **https://www.queenscollect.com** (on Vercel; the bare domain redirects there. The site's name is "Queen's Collect").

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
- **Map** (one, full width): its **level control** (▲ / ▼ or the list) chooses what it shows:
  - *Around the selected item*: the item's floor plan, a close-up with everything more than a
    few metres above it cut away so roofs and ceilings don't hide it.
  - *Whole world*: every item in the category.
  - *One area*: each area on its own, from the highest to the lowest, so areas stacked under
    others can be seen (Verdant Hollow is under Obmuer Temple). While an area is shown,
    picking an item elsewhere switches to that item's area.
  - The choice is kept across categories. The title shows the selected item's distance from
    its nearest save point, and the map draws a line between them. Clicking a marker selects
    the item and scrolls the list to it; hovering a row highlights its marker.
  - **2D / 3D switch** (next to the level control). 3D is the default on
    desktops (`(min-width: 1024px) and (pointer: fine)`), 2D on phones and tablets; a choice
    made with the switch is remembered (localStorage `qd-map-3d`) and wins. Hidden without
    WebGL. 3D draws the game's real level geometry with its textures
    (`tools/export_meshes.py`): drag to move, right-drag / Ctrl or Shift + drag / two fingers
    to turn, scroll to zoom, and the same + / − / ⤢ buttons.
    - *Whole world*: one light mesh of everything but plants (11 MB).
    - *One area*: that area's own pack (1-9 MB), plants included.
    - *Around the selected item*: the packs of every area its floor plan reaches, with
      everything above the cut height clipped away, as in 2D.
    - Markers, labels, tooltips, the save point line, clicking and highlighting are the same
      SVG markers as in 2D, placed at the items' real heights and re-projected whenever the
      camera moves, so they behave identically (and, as in 2D, are never hidden behind walls).
    - three.js, the geometry and the textures are only downloaded once 3D is shown; the last
      five packs stay in memory, so going back to an area is instant.
- **Interactive map for console players** (no save file): a *Console player?* box on the
  landing page opens every collectible on the same maps and lists, with a checkbox on each row
  to tick items off by hand. Ticks are kept in the browser (localStorage `qd-ticked`, item ids;
  ids that disappear after a game update are dropped). The header has **Clear ticks** (click
  twice) and **Open a save file**, which switches to the normal save view. `/?map` opens it
  directly, so it can be linked to. The progress comes from `lib/manual.ts`, the same shape
  `computeProgress` returns, so the rest of the page is shared; challenge counters and
  "can't tell" don't apply there.
- **Category addresses** (`/orbewa-eggs`, `/silver-etched-skulls`, `/secret-walls`, ...): on the
  interactive map, picking a category changes the address. It's the same page and looks the same;
  each address is also a static page with its own search title and description, so Google can
  show it for people searching for just that. With a save open the address stays `/`, since the
  save can't be reopened from a link.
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
tools/.venv/Scripts/python -I tools/export_meshes.py "D:\SteamLibrary\steamapps\common\QueensDomain"   # 3D, after render_maps
```

Run the extractor first: the maps and icons are planned around its output. **After a game
update, re-run all four**, then `npm test` (the data tests check that every item has a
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
  - `lib/data/maps.json`: each image's world bounds and which floor plan each item uses.
- **`export_meshes.py`** writes the game's level geometry for the 3D view to
  `public/maps/3d/` (about 57 MB of geometry and 13 MB of textures in all, per-area files
  loaded on demand):
  - `area_NN.bin.gz`, one per area of `maps.json` (same order): every mesh its levels place,
    stored once (LOD0; positions as int16 within the mesh's bounds, the game's own normals as
    4 signed bytes, UVs as half floats), and every placement as an instance (a 3x4 matrix
    straight to scene space: metres, x = Unreal Y, y = Z, z = -X). Placements with a negative
    scale are flagged, since their triangles need reversing. The shared shell levels are cut
    to each area as in 2D (height band, and within 40 m of the area's own geometry), merged
    on a 40 cm grid, since the shell is huge and finely tessellated.
  - `world.bin.gz`: everything but plants in one mesh, merged on a 1.5 m grid.
  - `tex/N.webp`: each material's base colour texture (`Texture_Main`, or its parent's), at
    most 256 px. A mesh section's material is the component's `OverrideMaterials` entry for
    its slot, else the mesh's `StaticMaterials`. Plants are alpha-tested and two-sided.
    Backdrop materials (`OW_BGCliff`, `M_BlackBackground`), which surround areas and are only
    meant to be seen from inside, are marked hidden.
  - `lib/data/meshes.json`: the files, each area pack's bounds (the floor plan picks packs by
    them), and the materials.
  - Packs are gzipped and unpacked in the browser with `DecompressionStream`, so any static
    host can serve them; the format is described at the top of the script.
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
  [category]/page.tsx  one static page per category, with its own search metadata
  globals.css          Tailwind theme (colour and font tokens), buttons, map styles
components/
  App.tsx              loading files, drag and drop, header, dev URL parameters
  Landing.tsx          the first page (steps, Copy path, errors)
  CollectiblesView.tsx summary, category sidebar
  CategoryPanel.tsx    challenge notes, search, list, keyboard, Next missing
  icons.tsx            item and category icons, the emblem progress ring, chest/wall drawings
  map/MapPair.tsx      the map: whole world, one area, or around the selected item
  map/createMapView.ts the pan/zoom SVG map itself (framework-free)
  map/createMapView3D.ts the 3D (three.js) version: game geometry, same markers, same MapView, loaded on demand
lib/
  gvas/                read-only Unreal save (GVAS) parser
  load.ts              picks world saves and the Challenges file from the chosen files
  files.ts             reading picked and dropped files and folders
  progress.ts          collected / missing rules (no DOM)
  site.ts              the site's address and name (canonical links, sitemap)
  categories.ts        category pages: addresses, search titles and descriptions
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
  robots.txt) comes from it, so a domain change is one line. It must be the `www` address while
  the bare domain redirects there, or the canonical link points Google at a redirect.
- The title and description in `app/layout.tsx` are what Google shows. They're worded after the
  autocomplete suggestions of Google, YouTube and DuckDuckGo (checked 2026-12-26): "interactive
  map", "collectible tracker", "silver skulls", "egg locations", "data module locations", "secret
  doors". Google ignores the keywords tag. The visible text stays as it is.
- Category pages get their wording from `lib/categories.ts`: search titles use players' words
  ("secret door"), the page itself the in-game names. Google finds them through the sitemap. A new category needs an entry there; the build
  fails without one. They export as `out/<slug>.html`, which Vercel serves at `/<slug>`; another
  host may need "clean URLs" turned on.
- JSON-LD gives Google the site name ("Queen's Collect") and describes it as a free web app.
- `public/og.jpg` (1200x630) is the preview in Discord, Reddit, X and iMessage links. Re-make it
  and the PNG icons with `tools/.venv/Scripts/python -I tools/render_og.py` (uses Georgia from
  the Windows fonts folder).
- The interactive map (`?map`) is the same page, so it shares the canonical `/` and isn't in
  the sitemap.
- To get indexed: add the domain in Google Search Console (a DNS TXT record verifies the whole
  domain), then submit `https://www.queenscollect.com/sitemap.xml` and request indexing for `/`.
