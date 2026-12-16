"""
Render top-down maps of Queen's Domain from the game's own level geometry.

Outputs (for the Collectibles tab):
  public/maps/world.webp      overview of the whole world, shaded by height
  public/maps/slice_NNN.webp  "floor plans": geometry around a group of collectibles,
                              cut a few metres above them so roofs/ceilings don't hide them
  src/data/maps.json          image bounds (world units) + which slice each collectible uses

Reads the pak only (never writes to the game). Needs numpy + Pillow:
    python -m venv tools/.venv
    tools/.venv/Scripts/python -m pip install numpy pillow
    tools/.venv/Scripts/python tools/render_maps.py [path/to/QueensDomain]

Run tools/extract_collectibles.py first: slices are planned around its output.
"""
import json, math, os, sys, time
from collections import defaultdict

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qdlib import DEFAULT_GAME, Pak, World, game_pak_path, read_static_mesh

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT_IMG = os.path.join(ROOT, "public", "maps")
OUT_JSON = os.path.join(ROOT, "src", "data", "maps.json")
COLLECTIBLES = os.path.join(ROOT, "src", "data", "collectibles.json")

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
        if f.endswith(".webp"): os.remove(os.path.join(OUT_IMG, f))

    # World overview, framed on everything we might point at.
    pts = np.array([i["loc"] for i in data["items"] if i["loc"]] + [c["loc"] for c in data["checkpoints"]], float)
    m = 6000
    wb = (pts[:, 0].min() - m, pts[:, 0].max() + m, pts[:, 1].min() - m, pts[:, 1].max() + m)
    z = rasterize(levels, wb, WORLD_RES)
    zv = z[np.isfinite(z)]
    shade(z, WORLD_RES, np.percentile(zv, 2), np.percentile(zv, 98)).save(os.path.join(OUT_IMG, "world.webp"), quality=82)
    out = dict(world=dict(file="world.webp", bounds=[float(v) for v in wb], res=WORLD_RES, size=[z.shape[1], z.shape[0]]),
               slices=[], itemSlice={})
    print(f"World overview {z.shape[1]}x{z.shape[0]}")

    for n, (level, band) in enumerate(plan_slices(data["items"])):
        p = np.array([i["loc"] for i in band], float)
        cut = float(p[:, 2].max() + CUT_ABOVE)
        b = (p[:, 0].min() - SLICE_MARGIN, p[:, 0].max() + SLICE_MARGIN,
             p[:, 1].min() - SLICE_MARGIN, p[:, 1].max() + SLICE_MARGIN)
        z = rasterize(levels, b, SLICE_RES, zmax=cut)
        name = f"slice_{n:03d}.webp"
        shade(z, SLICE_RES, cut - SHADE_DEPTH, cut).save(os.path.join(OUT_IMG, name), quality=80)
        out["slices"].append(dict(file=name, level=level, bounds=[float(v) for v in b], res=SLICE_RES,
                                  size=[z.shape[1], z.shape[0]], cut=round(cut)))
        for it in band: out["itemSlice"][it["id"]] = n
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    total = sum(os.path.getsize(os.path.join(OUT_IMG, f)) for f in os.listdir(OUT_IMG))
    print(f"{len(out['slices'])} floor plans, {total / 1e6:.1f} MB of images, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
