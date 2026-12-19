# Queen's Domain – Missing Collectibles

A website that shows where your remaining Queen's Domain collectibles are. Choose your
save folder; it reads your saves in the browser (never changes or uploads them) and
lists every missing collectible on a generated map of the game world.

```sh
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # static site in dist/
```

## Which files it reads

Saves are in `%LOCALAPPDATA%\QueensDomain\Saved\SaveGames\<Steam ID>\`. The site picks
the right files by their contents, not their names:

| File | What it gives |
|---|---|
| `World0.sav`, `World1.sav`, … | Which world objects are collected, your inventory, and the game's progress counters. Only files named exactly `World<number>.sav` are listed; backups such as `World0_backup.sav` are left out. With more than one, the newest is shown by default and a menu switches between them. |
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

`src/data/collectibles.json`, `src/data/maps.json` and `public/maps/*.webp` are generated
from the installed game. The scripts only read the game's `.pak`:

```sh
python -I tools/extract_collectibles.py "D:\SteamLibrary\steamapps\common\QueensDomain"
python -m venv tools/.venv
tools/.venv/Scripts/python -m pip install numpy pillow
tools/.venv/Scripts/python tools/render_maps.py "D:\SteamLibrary\steamapps\common\QueensDomain"
```

Run the extractor first; the floor plans are planned around its output. Re-run both
after a game update.

## Layout

```
src/gvas/          read-only Unreal save (GVAS) parser
src/load.ts        picks world saves and the Challenges file from the chosen files
src/ui/progress.ts collected/missing rules (no DOM; tested)
src/ui/collectibles.ts, mapview.ts   the page: categories, lists, pan/zoom maps
tools/             game-data extractor and map renderer (Python)
tests/             rules (synthetic saves), game data and maps, and your real saves
```

Tests read real saves from `QD_SAVE_DIR`, or by default the game's save folder (read-only),
and skip those checks if there are none. For development, copy saves into the gitignored
`samples/` folder and open `?load=/samples/World0.sav,/samples/Challenges.sav&cat=Accessories`.
