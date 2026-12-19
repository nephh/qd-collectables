# Queen's Domain – Missing Collectibles

A website that shows where your remaining Queen's Domain collectibles are. Choose your
world save; it reads your saves in the browser (never changes or uploads them) and
lists every missing collectible, with its in-game icon, on a generated map of the game world.

Built with Next.js (App Router, static export), React and Tailwind CSS.

```sh
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # type-checks, then writes the static site to out/ (host it anywhere)
```

Unofficial fan tool, not affiliated with the developers of Queen's Domain. The icons and
emblem are the game's own art, extracted from your install (see below).

## Which files it reads

Saves are in `%LOCALAPPDATA%\QueensDomain\Saved\SaveGames\<Steam ID>\`. The site picks
the right files by their contents, not their names:

| File | What it gives |
|---|---|
| `World0.sav`, `World1.sav`, … | Which world objects are collected, your inventory, and the game's progress counters. Only files named exactly `World<number>.sav` are listed; backups such as `World0_backup.sav` are left out. With more than one, the newest is shown. |
| `Challenges` | The game's challenge progress. It is written as soon as you complete something, while `World0.sav` is only written when the game saves, so it can be ahead. It's shared by every save slot, so there's a switch to ignore it if you started a new game. |

The main button picks `World0.sav`; once it's open, an **Add Challenges file** button
adds `Challenges`. Choosing files this way avoids the "Upload files to this site?" prompt
Chrome and Edge show for any folder picker (nothing is uploaded either way). Choosing the
whole folder, or dropping the files or the folder onto the page, also works. Chrome's
newer folder picker (`showDirectoryPicker`) can't be used: it refuses everything under
`%LOCALAPPDATA%`, where the saves are.

## How it decides what's missing

The categories follow the game's own challenges (`FS_ChallengeData` in the game files):

- **World pickups, chests, walls**: `SavableActorStates` in the world save (GUID → state).
- **Weapons, Accessories, Throwables**: the game counts items you *own*, however you got
  them. These are exactly the items it tags `ItemTags.AchievementWeapon` / `AchievementAccessory` /
  `AchievementThrowables`. Each one says where to get it: a world pickup, the shop (with its
  unlock condition), or an NPC reward (shown at the NPC on the map).
- **Secret walls**: only walls the game counts (not those flagged `Don'tCountForAchievement`).
  Walls opened by a switch aren't recorded per wall; the game's counter says how many are open.
- **Challenge counters** are shown next to each category, taking the higher of the world
  save's and the Challenges file's value. A completed challenge marks its whole category
  as collected. This also covers treasures from enemy drops, which aren't placed in the world.

Crystal fragments, teleporter fragments, coins and consumables aren't shown.

## Game data and maps

`lib/data/collectibles.json`, `lib/data/maps.json`, `public/maps/*.webp`, `public/icons/*.webp`
and `public/art/*.webp` are generated from the installed game. The scripts only read the
game's `.pak`:

```sh
python -I tools/extract_collectibles.py "D:\SteamLibrary\steamapps\common\QueensDomain"
python -m venv tools/.venv
tools/.venv/Scripts/python -m pip install numpy pillow
tools/.venv/Scripts/python tools/render_maps.py "D:\SteamLibrary\steamapps\common\QueensDomain"
tools/.venv/Scripts/python tools/extract_icons.py "D:\SteamLibrary\steamapps\common\QueensDomain"
```

The world map has a level control (▲ / ▼) that shows one area on its own, from the highest
to the lowest, so areas stacked under one another (Verdant Hollow under Obmuer Temple) can
each be seen. Each area map is drawn from that area's own levels plus the shared shell levels
(`070_UpperShell`) between its lowest and highest items.

Run the extractor first; the floor plans and icons are planned around its output. Re-run
all three after a game update.

## Layout

```
app/               Next.js layout (fonts, footer), page and Tailwind theme (globals.css)
components/        the page: App (loading files, header), Landing, CollectiblesView
                   (summary, categories), CategoryPanel (notes, search, list), map/ (pan/zoom maps)
lib/gvas/          read-only Unreal save (GVAS) parser
lib/load.ts        picks world saves and the Challenges file from the chosen files
lib/progress.ts    collected/missing rules (no DOM; tested)
lib/view.ts        what the page says about items and categories (no DOM; shared)
lib/data/          generated game data
tools/             game-data extractor, map renderer and icon extractor (Python)
tests/             rules (synthetic saves), game data, maps and icons, and your real saves
```

Tests read real saves from `QD_SAVE_DIR`, or by default the game's save folder (read-only),
and skip those checks if there are none. For development, copy saves into the gitignored
`samples/` folder (`npm run dev` serves a copy; `npm run build` never includes it) and open
`?load=/samples/World0.sav,/samples/Challenges.sav&cat=Accessories`.
