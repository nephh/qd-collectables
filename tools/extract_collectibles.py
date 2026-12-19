"""
Build lib/data/collectibles.json for the qd-collectables site from a Queen's Domain install.

The save file only stores world objects by GUID (SavableActorStates: GUID -> state).
The level maps inside the game's .pak say which GUID belongs to which pickup, where
it is, and what it is. This script reads (never writes) the pak and produces that
lookup table so the editor can show what is still uncollected.

Usage:
    python -I tools/extract_collectibles.py [path/to/QueensDomain] [out.json]

Supports exactly what this game ships: UE 4.27, pak v11, uncompressed,
unencrypted, versioned (tagged) cooked packages.
"""
import json, math, os, re, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qdlib import DEFAULT_GAME, LEVEL_DIR, Package, Pak, game_pak_path, load_package, main_export, read_string_table



# ---------------------------------------------------------------- categorisation
# Ordered (category, test on class name / class package path). First match wins.
CATEGORIES = [
    ("Orbewa eggs",       lambda c, p: c.startswith("FishWife_Egg")),
    ("Stat upgrades",        lambda c, p: re.search(r"Upgrade_?Pedestal|Upgrade_?Pickup", c) is not None),
    ("Data modules", lambda c, p: c.startswith("WeaponUpgradeUnlock")),
    ("Crystal fragments",    lambda c, p: c.startswith("CrystalFragment")),
    ("Silver etched skulls",     lambda c, p: c.startswith("SkullKeyRelic")),
    ("Teleporter fragments", lambda c, p: c.startswith("TeleporterFragment")),
    ("Energy cells",         lambda c, p: c.startswith("EnergyCell")),
    ("Wind & storm gems",  lambda c, p: c.startswith("FlyingSword")),
    ("Books",            lambda c, p: c.startswith("BookKey")),
    ("Ceremonial stone tiaras",   lambda c, p: c.startswith("FishMaidenTiara")),
    ("Chests",               lambda c, p: "Chest" in c),
    ("Secret walls",         lambda c, p: "SecretWall" in c),
    ("Weapons",              lambda c, p: False),   # built from item tags, see ACHIEVEMENT_GROUPS
    ("Accessories",          lambda c, p: False),
    ("Throwables",           lambda c, p: False),
    ("Other equipment",      lambda c, p: p.startswith(("/Game/Items/Weapons/", "/Game/Items/Accessories/"))),
    ("Artifacts",            lambda c, p: p.startswith("/Game/Artifacts/")),
    ("Treasures",            lambda c, p: p.startswith("/Game/Items/Treasure/") and "Coin" not in c),
    ("Key items",            lambda c, p: p.startswith("/Game/Items/KeyItems/")),
    ("Upgrades & relics",    lambda c, p: p.startswith("/Game/Items/Upgrades/")),
    ("Coins",                lambda c, p: "Coin" in c),
    ("Consumables",          lambda c, p: p.startswith("/Game/Items/Consumables/")),
]

# "Collect every X" challenges count items you own (bought, found, rewarded...), not
# pickups: the game tags the items that count. (category, item tag, challenge id)
ACHIEVEMENT_GROUPS = [
    ("Weapons",     "ItemTags.AchievementWeapon",      "cha_Item_GotAllWeps"),
    ("Accessories", "ItemTags.AchievementAccessory",   "cha_Item_GotAllAcc"),
    ("Throwables",  "ItemTags.AchievementThrowables",  "cha_Item_GotAllThrowables"),
]

# In-game challenge whose counter matches a category (shown next to it as a cross-check).
CATEGORY_CHALLENGE = {
    "Orbewa eggs": "cha_Quest_Fish",
    "Chests": "cha_Challenge_AllChests",
    "Secret walls": "cha_Challenge_AllSecretDoors",
    "Treasures": "cha_Item_GotAllTreasures",
    "Wind & storm gems": "cha_Item_AllDashGems",
    **{cat: cha for cat, _, cha in ACHIEVEMENT_GROUPS},
}

# What an NPC's reward thresholds count, by its reward-counter name.
NPC_COUNTS = {
    "SkullDoorRewardCount": "skulls handed in",
    "FishWifeQuestRewardCount": "eggs handed in",
    "ChefQuestRewardCount": "meal tickets handed in",
    "LibrarianQuestRewardCount": "% of the bestiary",
}

# The level data's PickupDifficulty hints (Hidden / OutOfView / AccessibleLater) are not
# used: the developers set them by hand on only some pickups, so a missing badge would
# wrongly suggest an item is easy to reach. The only badge is "Opened by a switch", which
# comes from how the wall itself is set up.


# A save point / teleporter in another area counts as "level" with an item, and can be the
# one it's measured from, when their heights differ by less than this (cm; 3 m). The site
# also only mentions a height difference from 3 m.
LEVEL_CM = 300


# Matched (so they don't fall into a later category) but not shown on the site.
# Artifacts: just the Pigeon Fossil, a reward for handing in the skulls rather than something found.
NOT_SHOWN = {"Crystal fragments", "Teleporter fragments", "Coins", "Consumables", "Other equipment", "Artifacts"}


# Classes that match a category but aren't something you collect (class name, no _C).
NOT_COLLECTIBLE = {
    "LIB_BookRecepticle_BP",   # the library's book slots, where the books are placed
}


def categorise(cls, path):
    if (cls[:-2] if cls.endswith("_C") else cls) in NOT_COLLECTIBLE: return None
    for name, test in CATEGORIES:
        if test(cls, path or ""): return None if name in NOT_SHOWN else name
    return None


# Pickups are named after the item they give, as the game names it. These are for pickups
# that give no named item (chests, ...) or whose in-game name is shared by several
# (class name without the _C suffix -> name shown on the site).
DISPLAY_NAMES = {
    # Four different tiaras, all called "Ceremonial Stone Tiara" in the game; the class
    # name gives their colours (R = red, W = white).
    "FishMaidenTiara_RWW_BP": "Ceremonial Stone Tiara (red, white, white)",
    "FishMaidenTiara_WRR_BP": "Ceremonial Stone Tiara (white, red, red)",
    "FishMaidenTiara_WRW_BP": "Ceremonial Stone Tiara (white, red, white)",
    "FishMaidenTiara_WWW_BP": "Ceremonial Stone Tiara (white, white, white)",
}


def pretty(cls):
    """A readable name from a class name, for pickups the game gives no name."""
    base = cls[:-2] if cls.endswith("_C") else cls
    if base in DISPLAY_NAMES: return DISPLAY_NAMES[base]
    s = re.sub(r"_C$", "", cls)
    s = re.sub(r"(_Item)?_?(Bp|BP|Pickup|PickupBP|Pickup_BP|Pickup_Bp|ItemBP|ItemPickup|BP1|Pickup1)$", "", s)
    s = re.sub(r"_(Item|BP|Bp)\b", "", s)
    s = s.replace("_", " ")
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", s)
    s = re.sub(r"^(\d+)([A-Za-z])", r"\1 \2", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


# ---------------------------------------------------------------- game data
def text_of(strings, t):
    if not t: return None
    return strings.get(t[1], t[1]) if t[0] == "strtable" else t[1]


def read_challenges(pak, strings):
    """Challenge id -> {name, max, stats (NamedSaveData counters summed for progress)}."""
    pkg = load_package(pak, "/Game/Blueprints/Challenges/FS_ChallengeData")
    out = {}
    for d in pkg.decoded(pkg.exports[0]).get("ChallengeDefinitions") or []:
        if isinstance(d, tuple): d = d[1]      # stored as a map: id -> definition
        if not isinstance(d, dict) or not d.get("ID"): continue
        out[d["ID"]] = dict(id=d["ID"], name=(text_of(strings, d.get("ImportedName")) or d["ID"]).strip(),
                            max=d.get("StatMax") or 0,
                            stats=[k for k, _ in d.get("NSDCondition") or []])
    return out


def asset_files(pak, prefixes, needle):
    """Data/blueprint assets under the given /Game prefixes whose header mentions `needle`."""
    for n in sorted(pak.files):
        if not n.endswith(".uasset"): continue
        game = "/Game/" + n[len("QueensDomain/Content/"):-len(".uasset")]
        if not game.startswith(prefixes): continue
        if needle in pak.read(n): yield game


def read_tagged_items(pak, strings):
    """Items carrying an achievement tag: path, name, tag, and the pickup classes that give them."""
    out = []
    tags = {t for _, t, _ in ACHIEVEMENT_GROUPS}
    for game in asset_files(pak, ("/Game/Items/", "/Game/Artifacts/"), b"ItemTags.Achievement"):
        base = game.rsplit("/", 1)[1]
        pkg = load_package(pak, game); e = main_export(pkg, base)
        if not e: continue
        d = pkg.decoded(e)
        hit = [t for t in d.get("ItemTags") or [] if t in tags]
        if not hit: continue
        pickups = {v for k in ("Default Visual BP", "Drop BP / Fallback Visual BP") if isinstance(v := d.get(k), str)}
        out.append(dict(path=f"{game}.{base}", name=text_of(strings, d.get("Name")) or base,
                        tag=hit[0], pickups=pickups))
    return out


def item_name(pak, strings, path, cache={}):
    if path not in cache:
        pkg = load_package(pak, path); name = path.rsplit(".", 1)[-1]
        e = pkg and main_export(pkg, name)
        cache[path] = (text_of(strings, pkg.decoded(e).get("Name")) if e else None) or name
    return cache[path]


def item_icon(pak, path, cache={}):
    """An item's inventory icon texture (/Game/... object path), or None."""
    if path not in cache:
        pkg = load_package(pak, path); name = path.rsplit(".", 1)[-1]
        e = pkg and main_export(pkg, name)
        icon = pkg.decoded(e).get("ItemIcon") if e else None
        cache[path] = icon if isinstance(icon, str) and icon not in ("", "None") else None
    return cache[path]


def read_shop(pak, strings):
    """Item path -> how to buy it."""
    pkg = load_package(pak, "/Game/Blueprints/Shop/Shop")
    out = {}
    for _, entry in pkg.decoded(main_export(pkg, "Shop")).get("Stock") or []:
        unlock = entry.get("UnlockItem")
        text = f"Sold in the shop for {entry.get('Price')}"
        if unlock and unlock != "None": text += f", once you have {item_name(pak, strings, unlock)}"
        for path, _ in entry.get("ItemsToGrant") or []:
            out.setdefault(path, text)
    return out


def read_npc_rewards(pak, strings):
    """Pickup class -> [(npc class, npc name, amount, what's counted)] from NPC reward lists."""
    out = defaultdict(list)
    for game in asset_files(pak, ("/Game/NPCs/", "/Game/Enemies/"), b"RewardList"):
        base = game.rsplit("/", 1)[1]
        pkg = load_package(pak, game); e = main_export(pkg, f"Default__{base}_C")
        if not e: continue
        d = pkg.decoded(e)
        if not d.get("RewardList"): continue
        npc = None
        if isinstance(d.get("NPC Data"), str):
            q = load_package(pak, d["NPC Data"])
            npc = q and text_of(strings, q.decoded(q.exports[0]).get("Name"))
        counts = NPC_COUNTS.get(d.get("RewardCountNamedData") or "")
        for r in d["RewardList"]:
            vals = list(r.values())
            amount = next((v for v in vals if isinstance(v, float)), 0)
            pickup = next((v for v in vals if isinstance(v, str)), None)
            if pickup: out[pickup].append((f"{base}_C", npc or base.replace("_", " "), amount, counts))
    return out


def reward_text(npc, amount, counts):
    if not counts or not amount: return f"Reward from {npc}"
    if counts.startswith("%"): return f"Reward from {npc} at {round(amount * 100)}{counts}"
    return f"Reward from {npc} at {int(amount)} {counts}"


# ---------------------------------------------------------------- main
def main():
    game = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_GAME
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "lib", "data", "collectibles.json")
    pak_path = game_pak_path(game)
    pak = Pak(pak_path)
    strings = read_string_table(pak)

    print("Reading item, shop and NPC data...")
    challenges = read_challenges(pak, strings)
    tagged = read_tagged_items(pak, strings)
    shop = read_shop(pak, strings)
    rewards = read_npc_rewards(pak, strings)
    pickup_item = {p: t for t in tagged for p in t["pickups"]}
    by_path = {t["path"]: t for t in tagged}
    pickup_cache = {}

    def item_for_pickup(class_path, cls):
        """The tagged item a pickup class grants: from the item's own pickup reference,
        else from the pickup blueprint's ItemsToGrant."""
        full = f"{class_path}.{cls}"
        if full in pickup_item: return pickup_item[full]
        if full not in pickup_cache:
            pickup_cache[full] = None
            pkg = load_package(pak, class_path) if class_path.startswith("/Game/") else None
            e = pkg and main_export(pkg, f"Default__{cls}")
            if e:
                for path, _ in pkg.decoded(e).get("ItemsToGrant") or []:
                    if path in by_path: pickup_cache[full] = by_path[path]; break
        return pickup_cache[full]
    granted_items = {}

    def granted_item(class_path, cls):
        """The item (data asset path) a world pickup grants, or None (chests, walls...)."""
        full = f"{class_path}.{cls}"
        if full not in granted_items:
            granted_items[full] = None
            pkg = load_package(pak, class_path) if class_path.startswith("/Game/") else None
            e = pkg and main_export(pkg, f"Default__{cls}")
            grants = (pkg.decoded(e).get("ItemsToGrant") or []) if e else []
            if grants: granted_items[full] = grants[0][0]
        return granted_items[full]

    def pickup_name(class_path, cls):
        """The site's name for a world pickup: an override, else the in-game name of the
        item it grants, else one made from its class name."""
        base = cls[:-2] if cls.endswith("_C") else cls
        if base in DISPLAY_NAMES: return DISPLAY_NAMES[base]
        item = granted_item(class_path, cls)
        if item:
            name = item_name(pak, strings, item)
            if name != item.rsplit(".", 1)[-1]: return name
        return pretty(cls)

    npc_classes = {npc for rs in rewards.values() for npc, *_ in rs}
    npc_places = {}                      # NPC class -> (level, location)
    tagged_pickups = defaultdict(list)   # item path -> world pickups that give it
    class_defaults = {}

    def class_default(class_path, key):
        if class_path not in class_defaults:
            pkg = load_package(pak, class_path); base = class_path.rsplit("/", 1)[1]
            e = pkg and main_export(pkg, f"Default__{base}_C")
            class_defaults[class_path] = pkg.decoded(e) if e else {}
        return class_defaults[class_path].get(key)

    items, checkpoints = [], []
    area_names = {}
    maps = sorted(n for n in pak.files if n.startswith(LEVEL_DIR) and n.endswith(".umap"))
    for m in maps:
        uexp = m[:-5] + ".uexp"
        if uexp not in pak.files: continue
        map_name = m[len(LEVEL_DIR):-5]
        pkg = Package(pak.read(m), pak.read(uexp))
        for e in pkg.exports:
            if pkg.obj_name(e['outer']) != 'PersistentLevel': continue
            cls = pkg.obj_name(e['cls']) or ""
            try:
                props = pkg.props(e)
            except Exception:
                continue

            if cls in ("Checkpoint_C", "Teleporter_C") and "LocationData" in props:
                area_idx = pkg.value(props["LocationData"])
                area_asset = pkg.obj_name(area_idx)
                loc = pkg.location(props)
                if area_asset and loc:
                    checkpoints.append(dict(asset=area_asset, kind="teleporter" if cls == "Teleporter_C" else "save",
                                            map=map_name, loc=loc, path=pkg.import_path(area_idx)))
                continue

            if cls in npc_classes and cls not in npc_places:
                loc = pkg.location(props)
                if loc: npc_places[cls] = (map_name, [round(v) for v in loc])

            if "GUIDs" not in props: continue
            path = pkg.import_path(e['cls']) or ""
            guids = pkg.guid_array(props["GUIDs"])
            if not guids: continue
            loc = pkg.location(props)
            rec = dict(
                id=guids[0], guids=guids, category=None, name=pretty(cls), cls=cls[:-2] if cls.endswith("_C") else cls,
                map=map_name, actor=e['name'],
                loc=[round(v) for v in loc] if loc else None,
                hint="",
            )
            item = item_for_pickup(path, cls) if path.startswith(("/Game/Items/", "/Game/Artifacts/")) else None
            if item:
                tagged_pickups[item["path"]].append(rec); continue
            category = categorise(cls, path)
            if not category: continue
            rec["category"] = category
            rec["name"] = pickup_name(path, cls)
            granted = granted_item(path, cls)
            rec["icon"] = item_icon(pak, granted) if granted else None
            if category == "Chests":
                # Every kind of chest is just a chest in the game. Some need a key: the chest
                # blueprint names it (RequiredKey), or the placed chest does.
                rec["name"] = "Chest"
                key = pkg.decoded(e).get("RequiredKey") or class_default(path, "RequiredKey")
                if isinstance(key, str) and key not in ("", "None"):
                    rec["key"] = item_name(pak, strings, key)
                    rec["keyIcon"] = item_icon(pak, key)
            if category == "Secret walls":
                d = pkg.decoded(e)
                no_count = d.get("Don'tCountForAchievement")
                if no_count is None: no_count = class_default(path, "Don'tCountForAchievement")
                if no_count: continue      # puzzle gates etc.: not part of "Concealed Passages"
                if d.get("ActivatableMode"):
                    rec["switch"] = True   # opened by a switch/puzzle; the save doesn't record it
                    rec["hint"] = "Opened by a switch"
            items.append(rec)

    # Items the "collect every X" challenges count: one entry per item, owned or not,
    # placed at its world pickup if it has one, else at the NPC that gives it.
    for cat, tag, _ in ACHIEVEMENT_GROUPS:
        for t in sorted((t for t in tagged if t["tag"] == tag), key=lambda t: t["name"]):
            picks = tagged_pickups.get(t["path"], [])
            sources = []
            if picks: sources.append("Found in the world" + (f" ({len(picks)} places)" if len(picks) > 1 else ""))
            if t["path"] in shop: sources.append(shop[t["path"]])
            npc_at = None
            for pk in t["pickups"]:
                for npc_cls, npc, amount, counts in rewards.get(pk, []):
                    sources.append(reward_text(npc, amount, counts))
                    npc_at = npc_at or npc_places.get(npc_cls) and (npc_cls, npc_places.get(npc_cls))
            first = picks[0] if picks else None
            rec = dict(
                id=t["path"], guids=[g for p in picks for g in p["guids"]], category=cat, name=t["name"],
                cls=t["path"].rsplit(".", 1)[1], owned=t["path"],
                map=first["map"] if first else (npc_at[1][0] if npc_at else ""),
                actor=first["actor"] if first else (npc_at[0][:-2] if npc_at else ""),
                loc=first["loc"] if first else (npc_at[1][1] if npc_at else None),
                hint=first["hint"] if first else "",
                source="; ".join(dict.fromkeys(sources)) or "Chest, enemy drop or other",
                icon=item_icon(pak, t["path"]),
            )
            items.append(rec)

    # Resolve checkpoint display names ("Isle of Neasied: Knight's Encampment").
    def area_texts(path):
        """(area name, save point name) from an AreaName data asset, via the string table."""
        if path not in area_names:
            texts = {}
            asset = "QueensDomain/Content" + path[len("/Game"):] if path and path.startswith("/Game/") else None
            if asset and asset + ".uasset" in pak.files:
                ap = Package(pak.read(asset + ".uasset"), pak.read(asset + ".uexp"))
                aprops = ap.props(ap.exports[0])
                for key in ("Name", "AreaName"):
                    v = ap.value(aprops[key]) if key in aprops else None
                    if v: texts[key] = strings.get(v[1], v[1])
            area_names[path] = (texts.get("Name", ""), texts.get("AreaName", ""))
        return area_names[path]

    for cp in checkpoints:
        area, name = area_texts(cp.pop("path"))
        cp["area"] = area
        cp["name"] = name or re.sub(r"_?Teleporter$", " teleporter", cp["asset"]).replace("_", " ").strip()
        cp["loc"] = [round(v) for v in cp["loc"]]

    # The drop tunnel's in-game area name is literally "???"; say where that is.
    for cp in checkpoints:
        if cp["area"] == "???" and "droptunnel" in cp["map"].lower(): cp["area"] = "??? (drop tunnel)"

    # Area of each level: from its own save points; else from a sibling level in the same
    # numbered group (1xx = Isle of Neasied, 2xx = Obmuer Temple, ...; not 7xx, whose
    # secret zones are unrelated); else from the nearest save point.
    map_area = {}
    for cp in checkpoints:
        if cp["area"] and not cp["area"].startswith("???"): map_area.setdefault(cp["map"], cp["area"])
    group_area = {}
    for m, a in sorted(map_area.items()):
        if m[:1].isdigit() and not m.startswith("7"): group_area.setdefault(m[0], a)

    def area_of(level, fallback):
        return map_area.get(level) or group_area.get(level[:1]) or fallback

    # Area of each item (all levels share world space): its level's area, else that of
    # the nearest save point / teleporter in any area.
    nearest_area = {}
    for it in items:
        if not it["loc"] or not checkpoints:
            it["area"] = area_of(it["map"], ""); continue
        best = min(checkpoints, key=lambda c: math.dist(c["loc"], it["loc"]))
        nearest_area[id(it)] = best["area"]
        it["area"] = area_of(it["map"], best["area"])

    # Levels still unresolved: use the most common nearby area so a level reads as one place.
    votes = defaultdict(lambda: defaultdict(int))
    for it in items:
        if id(it) in nearest_area and it["map"] not in map_area and it["map"][:1] not in group_area:
            votes[it["map"]][nearest_area[id(it)]] += 1
    for it in items:
        if it["map"] in votes:
            it["area"] = max(votes[it["map"]].items(), key=lambda kv: kv[1])[0]

    # The save point / teleporter each item is measured from: the nearest one in the item's
    # own area. Areas are stacked and interleaved, so one in another area is often close in
    # a straight line but right above or below, behind walls. One in another area is still
    # used when it's nearer and level with the item (less than LEVEL_CM apart in height),
    # e.g. a chest just through a doorway into the next area.
    for it in items:
        if not it["loc"] or not checkpoints:
            it["near"] = None; continue
        usable = [c for c in checkpoints
                  if c["area"] == it["area"] or abs(c["loc"][2] - it["loc"][2]) < LEVEL_CM]
        best = min(usable or checkpoints, key=lambda c: math.dist(c["loc"], it["loc"]))
        it["near"] = dict(name=best["name"], area=best["area"], kind=best["kind"],
                          meters=round(math.dist(best["loc"], it["loc"]) / 100),
                          dz=round((it["loc"][2] - best["loc"][2]) / 100))

    st = os.stat(pak_path)
    out = dict(
        source=dict(pak=os.path.basename(pak_path), size=st.st_size, mtime=int(st.st_mtime)),
        categories=[c for c, _ in CATEGORIES if any(i["category"] == c for i in items)],
        challenges={cat: challenges[cha] for cat, cha in CATEGORY_CHALLENGE.items() if cha in challenges},
        checkpoints=checkpoints,
        items=items,
    )
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)

    counts = defaultdict(int)
    for it in items: counts[it["category"]] += 1
    print(f"{len(items)} collectibles, {len(checkpoints)} save points/teleporters -> {out_path}")
    for c in out["categories"]: print(f"  {c:26s} {counts[c]}")


if __name__ == "__main__":
    main()
