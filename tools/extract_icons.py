"""
Item icons and site art from a Queen's Domain install, for the qd-collectables site.

  public/icons/<Texture>.webp   every item's inventory icon (64x64), as named by the
                                "icon" field of lib/data/collectibles.json, and the keys
                                chests need ("keyIcon")
  public/art/emblem.webp        the gold rosette from the loading-screen logo
  public/art/medallion.webp     the bronze disc behind it

Run after tools/extract_collectibles.py (it reads the icon list from its output):

  tools/.venv/Scripts/python tools/extract_icons.py "D:\\SteamLibrary\\steamapps\\common\\QueensDomain"

Only reads the game's .pak. Textures are uncompressed BGRA or DXT1/DXT5 (decoded by Pillow).
"""
import json, os, re, struct, sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qdlib import DEFAULT_GAME, Pak, game_pak_path

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
COLLECTIBLES = os.path.join(ROOT, "lib", "data", "collectibles.json")
OUT_ICONS = os.path.join(ROOT, "public", "icons")
OUT_ART = os.path.join(ROOT, "public", "art")

ART = {
    "emblem": "/Game/UI/LoadingScreen/LoadScreenAssets/QD_LogoBackerB_TX",
    "medallion": "/Game/UI/LoadingScreen/LoadScreenAssets/QD_LogoBackerA_TX",
}

# Bytes per pixel, and Pillow's decoder for compressed formats.
FORMATS = {"PF_B8G8R8A8": (4, None), "PF_DXT1": (0.5, 1), "PF_DXT5": (1, 3)}
BULK_IN_SEPARATE_FILE = 0x0100


def pak_name(game_path):
    """/Game/X/Y(.Y) -> QueensDomain/Content/X/Y"""
    return "QueensDomain/Content/" + game_path.split(".", 1)[0][len("/Game/"):]


def read_texture(pak, game_path):
    """The first (largest) mip of a Texture2D as an RGBA image."""
    base = pak_name(game_path)
    uexp = pak.read(base + ".uexp")
    m = re.search(rb"PF_[A-Z0-9_]+\x00", uexp)
    if not m: raise ValueError(f"{game_path}: no pixel format")
    pf = m.group()[:-1].decode()
    if pf not in FORMATS: raise ValueError(f"{game_path}: unsupported {pf}")
    bpp, bcn = FORMATS[pf]
    # FTexturePlatformData: SizeX, SizeY, PackedData, then the pixel format string.
    sx, sy = struct.unpack_from("<ii", uexp, m.start() - 4 - 12)
    need = int(sx * sy * bpp)
    # First mip's bulk data header: flags u32, element count i32, size on disk i32, offset i64.
    i = uexp.find(struct.pack("<ii", need, need), m.end())
    if i < 4: raise ValueError(f"{game_path}: no mip data")
    flags = struct.unpack_from("<I", uexp, i - 4)[0]
    offset = struct.unpack_from("<q", uexp, i + 8)[0]
    if flags & BULK_IN_SEPARATE_FILE:
        data = pak.read(base + ".ubulk")[offset:offset + need]
    else:
        data = uexp[i + 16:i + 16 + need]
    if len(data) != need: raise ValueError(f"{game_path}: short mip data")
    if bcn is None:
        return Image.frombytes("RGBA", (sx, sy), data, "raw", "BGRA")
    return Image.frombytes("RGBA", (sx, sy), data, "bcn", bcn)


def main():
    game = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_GAME
    pak = Pak(game_pak_path(game))
    data = json.load(open(COLLECTIBLES, encoding="utf-8"))
    icons = sorted({it[k] for it in data["items"] for k in ("icon", "keyIcon") if it.get(k)})

    # The site finds an icon by its texture name, so names must be unique.
    names = {}
    for path in icons:
        name = path.rsplit(".", 1)[-1]
        if names.setdefault(name, path) != path: raise SystemExit(f"two icons named {name}: {names[name]}, {path}")

    os.makedirs(OUT_ICONS, exist_ok=True)
    for path in icons:
        img = read_texture(pak, path)
        if img.getextrema()[3][1] == 0: raise SystemExit(f"{path}: fully transparent, decoding went wrong")
        img.save(os.path.join(OUT_ICONS, path.rsplit(".", 1)[-1] + ".webp"), lossless=True, quality=100)

    os.makedirs(OUT_ART, exist_ok=True)
    for name, path in ART.items():
        read_texture(pak, path).save(os.path.join(OUT_ART, f"{name}.webp"), quality=90)

    without = sum(1 for it in data["items"] if not it.get("icon"))
    print(f"{len(icons)} icons -> {OUT_ICONS} ({without} items have none: chests, walls...); art -> {OUT_ART}")


if __name__ == "__main__":
    main()
