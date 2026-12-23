"""
Render top-down maps of Queen's Domain from the game's own level geometry.

Outputs (for the Collectibles tab):
  public/maps/world.webp      overview of the whole world, shaded by height
  public/maps/area_NN.webp    the same for each area on its own (only its levels' geometry), so
                              areas stacked under one another can each be seen
  public/maps/slice_NNN.webp  "floor plans": geometry around a group of collectibles,
                              cut a few metres above them so roofs/ceilings don't hide them
  public/maps/*_h.png         heights for the 3D view: each map's top surface, block-maxed down to
                              at most HEIGHT_MAX px a side, 16 bits in red/green, blue = has geometry
  lib/data/maps.json          image bounds (world units) + which slice each collectible uses

Reads the pak only (never writes to the game). Needs numpy + Pillow:
    python -m venv tools/.venv
    tools/.venv/Scripts/python -m pip install numpy pillow
    tools/.venv/Scripts/python tools/render_maps.py [path/to/QueensDomain]

Run tools/extract_collectibles.py first: slices are planned around its output.
"""
import json, math, os, sys, time
from collections import Counter, defaultdict

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qdlib import DEFAULT_GAME, Pak, World, game_pak_path, read_static_mesh

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT_IMG = os.path.join(ROOT, "public", "maps")
OUT_JSON = os.path.join(ROOT, "lib", "data", "maps.json")
COLLECTIBLES = os.path.join(ROOT, "lib", "data", "collectibles.json")

# Levels that aren't part of the playable world (cutscenes, tests, lighting, ocean planes).
EXCLUDE_LEVELS = ("Intro_", "ShaderCompile", "997_", "998_", "999_", "000_Shared", "990_", "900_",
                  "050_Ocean", "060_Ocean")
# Mesh names that are invisible helpers, effects or foliage (they'd clutter or hide the map).
SKIP_MESH = ("ppc", "godray", "collision", "sky", "shadowbox", "preview", "cutout", "cloud", "fog", "beam",
             "grass", "plant", "fern", "leaves", "leaf", "ivy", "branch", "flower", "vine", "weed", "bush",
             "decal", "particle", "blocker", "volume", "flame", "glow", "light", "water", "ocean", "tree",
             "coin", "killz", "trigger", "mask")

WORLD_RES = 64.0     # world units (cm) per pixel for the overview
SLICE_RES = 40.0     # ... for floor plans
SLICE_MARGIN = 4500  # world units of context around a group of items
BAND_SPAN = 1500     # max height range of items sharing one floor plan
CUT_ABOVE = 350      # how far above the highest item the geometry is cut
SHADE_DEPTH = 2600   # height range (below the cut) mapped to the colour ramp
AREA_BELOW = 1500    # area maps: shared geometry kept from this far below an area's lowest item...
AREA_NEAR = 4000     # ...and within this distance of the area's own geometry
HEIGHT_MAX = 512     # 3D view: largest side of a height image (its mesh has one vertex per pixel)


# ---------------------------------------------------------------- geometry
def load_samples(world):
    """Point samples (x, y, z float32) covering every triangle, grouped by level."""
    meshes = {}
    levels = {}
    density = 2.0 / (min(WORLD_RES, SLICE_RES) ** 2)  # samples per square world unit
    rng = np.random.default_rng(1)
    for name in world.levels():
        if any(x in name for x in EXCLUDE_LEVELS): continue
        pkg = world.level(name)
        xs, ys, zs = [], [], []
        for mpath, xf in world.mesh_components(pkg):
            if any(s in mpath.lower() for s in SKIP_MESH): continue
            if mpath not in meshes:
                geo = None
                mp = world.package(mpath)
                if mp:
                    try:
                        pos, nv, idx, isz = read_static_mesh(mp)
                        geo = (np.frombuffer(pos, dtype="<f4").reshape(-1, 3).astype(np.float64),
                               np.frombuffer(idx, dtype="<u4" if isz == 4 else "<u2").reshape(-1, 3).astype(np.int64))
                    except ValueError:
                        geo = None
                meshes[mpath] = geo
            geo = meshes[mpath]
            if geo is None: continue
            v, t = geo
            A = np.array(xf.axes)
            T = (v @ A + np.array(xf.loc))[t]                           # (n, 3 verts, xyz)
            # Drop downward-facing triangles (ceilings, overhang undersides) so caves and
            # interiors stay visible from above. Unreal is left-handed: with this cross
            # product an up-facing triangle has negative Z; mirrored placements flip it.
            nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
            nz = nrm[:, 2] / np.maximum(np.linalg.norm(nrm, axis=1), 1e-9) * np.sign(np.linalg.det(A))
            T = T[nz < 0.2]
            if len(T) == 0: continue
            e1 = T[:, 1, :2] - T[:, 0, :2]; e2 = T[:, 2, :2] - T[:, 0, :2]
            area = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) / 2  # projected (top-down) area
            n = np.clip(np.ceil(area * density).astype(np.int64), 0, 50000) + 1
            rep = np.repeat(np.arange(len(T)), n)
            u = rng.random(len(rep)); w = rng.random(len(rep))
            flip = u + w > 1; u[flip] = 1 - u[flip]; w[flip] = 1 - w[flip]
            a = 1 - u - w
            P = a[:, None] * T[rep, 0] + u[:, None] * T[rep, 1] + w[:, None] * T[rep, 2]
            P = np.concatenate([P, T.reshape(-1, 3)])                   # plus the vertices themselves
            xs.append(P[:, 0].astype(np.float32)); ys.append(P[:, 1].astype(np.float32)); zs.append(P[:, 2].astype(np.float32))
        if xs:
            x = np.concatenate(xs); y = np.concatenate(ys); z = np.concatenate(zs)
            levels[name] = (x, y, z, (x.min(), x.max(), y.min(), y.max()))
            print(f"  {name:22s} {len(x):>10,} samples", flush=True)
    return levels


def rasterize(levels, bounds, res, zmax=None):
    """Highest surface (z <= zmax) per pixel. Image rows run along -X (X up), columns along +Y."""
    xmin, xmax, ymin, ymax = bounds
    W = int(math.ceil((ymax - ymin) / res)); H = int(math.ceil((xmax - xmin) / res))
    zbuf = np.full(H * W, -np.inf, dtype=np.float32)
    for x, y, z, (lx0, lx1, ly0, ly1) in levels.values():
        if lx1 < xmin or lx0 > xmax or ly1 < ymin or ly0 > ymax: continue
        m = (x >= xmin) & (x < xmax) & (y >= ymin) & (y < ymax)
        if zmax is not None: m &= z <= zmax
        if not m.any(): continue
        r = ((xmax - x[m]) / res).astype(np.int64); c = ((y[m] - ymin) / res).astype(np.int64)
        np.clip(r, 0, H - 1, out=r); np.clip(c, 0, W - 1, out=c)
        np.maximum.at(zbuf, r * W + c, z[m])
    return despeckle(fill_holes(zbuf.reshape(H, W)))


def neighbours(z):
    H, W = z.shape
    pad = np.pad(z, 1, constant_values=-np.inf)
    return np.stack([pad[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] for dy in (-1, 0, 1) for dx in (-1, 0, 1)])


def despeckle(z):
    """Random sampling leaves pixels that only caught a lower surface; lift each pixel to
    at least the median of its 3x3 neighbourhood (edges and walls survive, specks don't)."""
    med = np.median(neighbours(z), axis=0)
    return np.where(np.isfinite(med), np.maximum(z, med), z)


def fill_holes(z, passes=2):
    """Close single-pixel gaps left by sampling."""
    H, W = z.shape
    for _ in range(passes):
        missing = ~np.isfinite(z)
        if not missing.any(): break
        pad = np.pad(z, 1, constant_values=-np.inf)
        neigh = np.stack([pad[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx])
        z = np.where(missing & (np.isfinite(neigh).sum(0) >= 5), neigh.max(0), z)
    return z


# ---------------------------------------------------------------- shading
RAMP = np.array([[30, 40, 56], [52, 78, 84], [98, 116, 96], [160, 150, 116], [222, 212, 186], [246, 240, 226]], float)
BACKGROUND = np.array([16, 21, 30], float)


def shade(z, res, zlo, zhi):
    valid = np.isfinite(z)
    base = np.where(valid, z, zlo).astype(np.float64)
    gy, gx = np.gradient(base, res)
    slope = np.pi / 2 - np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = np.radians(315), np.radians(45)
    hs = np.clip(np.sin(alt) * np.sin(slope) + np.cos(alt) * np.cos(slope) * np.cos(az - aspect), 0, 1)
    t = np.clip((base - zlo) / (zhi - zlo), 0, 1)
    pos = t * (len(RAMP) - 1); i = np.clip(pos.astype(int), 0, len(RAMP) - 2); f = (pos - i)[..., None]
    rgb = (RAMP[i] * (1 - f) + RAMP[i + 1] * f) * (0.5 + 0.7 * hs[..., None])
    rgb = np.where(valid[..., None], rgb, BACKGROUND)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def save_height(z, name):
    """Heights for the 3D view, as a lossless PNG: each pixel is the highest surface in a
    step x step block of the map image. Returns the maps.json fields that describe it."""
    H, W = z.shape
    step = max(1, math.ceil(max(H, W) / HEIGHT_MAX))
    h, w = math.ceil(H / step), math.ceil(W / step)
    pad = np.full((h * step, w * step), -np.inf, dtype=np.float32)
    pad[:H, :W] = z
    blocks = pad.reshape(h, step, w, step).max(axis=(1, 3))
    valid = np.isfinite(blocks)
    zv = blocks[valid]
    zlo, zhi = (float(zv.min()), float(zv.max())) if zv.size else (0.0, 1.0)
    q = np.where(valid, np.round((blocks - zlo) / max(zhi - zlo, 1.0) * 65535), 0).astype(np.uint16)
    rgb = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), np.where(valid, 255, 0).astype(np.uint8)], -1)
    Image.fromarray(rgb, "RGB").save(os.path.join(OUT_IMG, name), optimize=True)
    return dict(height=dict(file=name, size=[w, h], step=step, z=[round(zlo), round(zhi)]))


# ---------------------------------------------------------------- areas
def level_areas(data, levels):
    """Area of each level: the one most of its collectibles and save points are in. Levels with
    none take the area of their numbered group (e.g. 1xx = Isle of Neasied), except the 7xx
    levels, which are separate places; anything else is left out of the area maps."""
    votes = defaultdict(Counter)
    for i in data["items"]:
        if i["loc"] and i["area"]: votes[i["map"]][i["area"]] += 1
    for c in data["checkpoints"]:
        if c["area"] and not c["area"].startswith("???"): votes[c["map"]][c["area"]] += 1
    area = {lv: v.most_common(1)[0][0] for lv, v in votes.items()}
    group = defaultdict(Counter)
    for lv, a in area.items():
        if lv[:1].isdigit() and not lv.startswith("7"): group[lv[0]][a] += 1
    for lv in levels:
        if lv not in area and lv[:1] in group: area[lv] = group[lv[0]].most_common(1)[0][0]
    return area


def dilate(mask, n):
    """Grow a mask by about n pixels, alternating square and cross steps so it grows roughly
    round instead of into squares."""
    for k in range(n):
        nb = neighbours(np.where(mask, 1.0, -np.inf))
        mask = (nb if k % 2 else nb[[1, 3, 4, 5, 7]]).max(0) > 0
    return mask


def render_area(a, levels, shared):
    """An area's own levels, plus the shared levels (the shells most areas' floors and walls are
    in) between just below its lowest item and just above its highest, near its own geometry,
    so areas stacked above or below and neighbours at the same depth stay out."""
    own = rasterize(a["geo"], a["bounds"], WORLD_RES)
    clipped = {}
    for k in shared:
        x, y, z, b = levels[k]
        m = (z >= a["zlo"] - AREA_BELOW) & (z <= a["zhi"] + CUT_ABOVE)
        clipped[k] = (x[m], y[m], z[m], b)
    shell = rasterize(clipped, a["bounds"], WORLD_RES)
    near = dilate(np.isfinite(own), int(AREA_NEAR / WORLD_RES))
    return np.fmax(own, np.where(near, shell, -np.inf))


def area_maps(data, levels):
    """One overview per area, ordered from the highest area to the lowest (by the median height
    of its collectibles), each framed on its own collectibles and save points."""
    of_level = level_areas(data, levels)
    out = []
    for a in sorted({i["area"] for i in data["items"] if i["loc"] and i["area"]}):
        lv = {k: v for k, v in levels.items() if of_level.get(k) == a}
        pts = [i["loc"] for i in data["items"] if i["loc"] and i["area"] == a]
        pts += [c["loc"] for c in data["checkpoints"] if c["area"] == a]
        if not lv or not pts: continue
        p = np.array(pts, float); m = 6000
        zs = [q[2] for q in pts]
        out.append(dict(name=a, levels=sorted(lv), z=float(np.median(zs)), zlo=min(zs), zhi=max(zs),
                        bounds=(p[:, 0].min() - m, p[:, 0].max() + m, p[:, 1].min() - m, p[:, 1].max() + m), geo=lv))
    return sorted(out, key=lambda r: -r["z"]), [k for k in levels if k not in of_level]


# ---------------------------------------------------------------- planning
def plan_slices(items):
    """Group collectibles by level and height band; each group gets one floor plan."""
    by_level = defaultdict(list)
    for it in items:
        if it.get("loc"): by_level[it["map"]].append(it)
    slices = []
    for level, group in sorted(by_level.items()):
        group.sort(key=lambda i: i["loc"][2])
        band = []
        for it in group:
            if band and it["loc"][2] - band[0]["loc"][2] > BAND_SPAN:
                slices.append((level, band)); band = []
            band.append(it)
        if band: slices.append((level, band))
    return slices


def main():
    game = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_GAME
    t0 = time.time()
    data = json.load(open(COLLECTIBLES, encoding="utf-8"))
    world = World(Pak(game_pak_path(game)))
    print("Reading level geometry…")
    levels = load_samples(world)
    os.makedirs(OUT_IMG, exist_ok=True)
    for f in os.listdir(OUT_IMG):
        if f.endswith((".webp", ".png")): os.remove(os.path.join(OUT_IMG, f))

    # World overview, framed on everything we might point at.
    pts = np.array([i["loc"] for i in data["items"] if i["loc"]] + [c["loc"] for c in data["checkpoints"]], float)
    m = 6000
    wb = (pts[:, 0].min() - m, pts[:, 0].max() + m, pts[:, 1].min() - m, pts[:, 1].max() + m)
    z = rasterize(levels, wb, WORLD_RES)
    zv = z[np.isfinite(z)]
    shade(z, WORLD_RES, np.percentile(zv, 2), np.percentile(zv, 98)).save(os.path.join(OUT_IMG, "world.webp"), quality=82)
    out = dict(world=dict(file="world.webp", bounds=[float(v) for v in wb], res=WORLD_RES, size=[z.shape[1], z.shape[0]],
                          **save_height(z, "world_h.png")),
               slices=[], itemSlice={})
    print(f"World overview {z.shape[1]}x{z.shape[0]}")

    out["areas"] = []
    areas, shared = area_maps(data, levels)
    for n, a in enumerate(areas):
        z = render_area(a, levels, shared)
        zv = z[np.isfinite(z)]
        name = f"area_{n:02d}.webp"
        shade(z, WORLD_RES, np.percentile(zv, 2), np.percentile(zv, 98)).save(os.path.join(OUT_IMG, name), quality=82)
        out["areas"].append(dict(name=a["name"], file=name, bounds=[float(v) for v in a["bounds"]], res=WORLD_RES,
                                 size=[z.shape[1], z.shape[0]], levels=a["levels"], **save_height(z, f"area_{n:02d}_h.png")))
        print(f"  {a['name']:22s} {z.shape[1]}x{z.shape[0]}  {', '.join(a['levels'])}")

    for n, (level, band) in enumerate(plan_slices(data["items"])):
        p = np.array([i["loc"] for i in band], float)
        cut = float(p[:, 2].max() + CUT_ABOVE)
        b = (p[:, 0].min() - SLICE_MARGIN, p[:, 0].max() + SLICE_MARGIN,
             p[:, 1].min() - SLICE_MARGIN, p[:, 1].max() + SLICE_MARGIN)
        z = rasterize(levels, b, SLICE_RES, zmax=cut)
        name = f"slice_{n:03d}.webp"
        shade(z, SLICE_RES, cut - SHADE_DEPTH, cut).save(os.path.join(OUT_IMG, name), quality=80)
        out["slices"].append(dict(file=name, level=level, bounds=[float(v) for v in b], res=SLICE_RES,
                                  size=[z.shape[1], z.shape[0]], cut=round(cut), **save_height(z, f"slice_{n:03d}_h.png")))
        for it in band: out["itemSlice"][it["id"]] = n
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    size = lambda ext: sum(os.path.getsize(os.path.join(OUT_IMG, f)) for f in os.listdir(OUT_IMG) if f.endswith(ext)) / 1e6
    print(f"{len(out['slices'])} floor plans, {size('.webp'):.1f} MB of images, {size('.png'):.1f} MB of heights, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
