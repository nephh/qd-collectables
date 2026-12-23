"""
Export the game's real level geometry for the site's 3D maps.

Outputs:
  public/maps/3d/area_NN.bin.gz  one per area of lib/data/maps.json (same order): the meshes its
                               levels place and every placement as an instance, plus the shared
                               shell levels' triangles cut to the area (as for the 2D area maps)
  public/maps/3d/world.bin.gz    the whole world in one lighter mesh for the whole-world view:
                               everything but plants, vertices merged on a WORLD_CELL grid
  public/maps/3d/tex/N.webp    each material's base colour texture, at most TEX_MAX px a side
  lib/data/meshes.json           the files above, each area pack's bounds ([xmin, xmax, ymin, ymax,
                               zmin, zmax], Unreal units), and the materials

Run after tools/render_maps.py (areas come from its maps.json). Needs numpy + Pillow:
    tools/.venv/Scripts/python -I tools/export_meshes.py [path/to/QueensDomain]

Pack format (gzipped; inside, little-endian): "QDM1", u32 header length, a JSON header, padding to 4 bytes, then
the binary data the header points into (offsets from the start of that data):
  meshes: [{v: vertex count, i: index count, idx32, pos, nrm, uv, idx, min, max, sections}]
    pos: int16 x3 per vertex, quantised between min and max (mesh-local, Unreal units)
    nrm: int8 x4 per vertex (the game's own normals); uv: float16 x2 per vertex
    sections: [[material slot, first index, index count]]
  groups: [{mesh, mats: material id per slot, mirrored, foliage, shell, inst, n}]
    mirrored: true for placements with a negative scale (their triangles must be reversed),
    "flat" for the cut shell (already in scene space and wound for WebGL)
    inst: n x 12 float32, row-major 3x4: Unreal mesh-local -> scene (metres; x = Y, y = Z,
    z = -X), so the site never needs Unreal's axes
  bounds: [xmin, xmax, ymin, ymax, zmin, zmax] in Unreal world units
"""
import gzip, json, os, struct, sys, time
from collections import defaultdict

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qdlib import DEFAULT_GAME, Pak, World, game_pak_path, load_package, read_static_mesh
from extract_icons import read_texture
from render_maps import AREA_BELOW, AREA_NEAR, CUT_ABOVE, EXCLUDE_LEVELS, level_areas

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "maps", "3d")
OUT_JSON = os.path.join(ROOT, "lib", "data", "meshes.json")
MAPS = os.path.join(ROOT, "lib", "data", "maps.json")
COLLECTIBLES = os.path.join(ROOT, "lib", "data", "collectibles.json")

# Meshes that aren't solid scenery: helpers, effects, water, pickups.
SKIP = ("ppc", "godray", "collision", "sky", "shadowbox", "preview", "cutout", "cloud", "fog", "beam",
        "decal", "particle", "blocker", "volume", "flame", "glow", "light", "water", "ocean", "coin",
        "killz", "trigger", "mask", "vfx")
# Plants: drawn with alpha cut-outs and both sides, and left out of the whole-world view.
FOLIAGE = ("grass", "plant", "fern", "leaves", "leaf", "ivy", "branch", "flower", "vine", "weed", "bush", "tree")
# Backdrop materials: distant cliffs and black walls that surround areas in the game, seen only
# from inside; from a map camera they would wall everything off, so they aren't drawn.
BACKDROP = ("bgcliff", "blackbackground")
TEX_MAX = 256
WORLD_CELL = 150     # the whole-world mesh's grid (cm)
NEAR_CELL = 1000     # grid (cm) for "near the area's own geometry"
SHELL_CELL = 40      # the cut shell's vertices are merged on a grid this fine (cm): it is big
                     # rough rock, far denser than the maps need
UNTEXTURED = [118, 112, 100]
# Unreal world (X forward, Y right, Z up; cm) -> scene (metres; x = Y, y = Z, z = -X). Its
# determinant is -1, which also turns Unreal's clockwise front faces into WebGL's counter-clockwise.
C = np.array([[0, 1, 0], [0, 0, 1], [-1, 0, 0]], float) / 100


def chain(pak, path, depth=0):
    """A material and its parents: [(path, decoded properties)]."""
    if not path or not path.startswith("/Game/") or depth > 8: return []
    pkg = load_package(pak, path)
    if pkg is None: return []
    e = next((e for e in pkg.exports if pkg.obj_name(e["cls"]) in ("MaterialInstanceConstant", "Material")), None)
    if e is None: return []
    try:
        d = pkg.decoded(e)
    except Exception:
        return []
    parent = d.get("Parent")
    return [(path, d)] + (chain(pak, parent.split(".")[0], depth + 1) if isinstance(parent, str) else [])


class Materials:
    def __init__(self, pak):
        self.pak = pak
        self.ids = {}           # (material path, foliage) -> id
        self.list = []          # id -> {tex, alpha, side}
        self.textures = {}      # texture path -> id
        self.tex_alpha = {}     # texture id -> needs alpha

    def get(self, path, foliage):
        key = (path, foliage)
        if key in self.ids: return self.ids[key]
        tex = None
        masked = foliage
        for p, d in chain(self.pak, path):
            if tex is None:
                for t in d.get("TextureParameterValues") or []:
                    if (t.get("ParameterInfo") or {}).get("Name") == "Texture_Main" and isinstance(t.get("ParameterValue"), str):
                        tex = t["ParameterValue"]
                        break
            if "mask" in p.rsplit("/", 1)[-1].lower(): masked = True
        tid = None
        if tex:
            tid = self.textures.setdefault(tex, len(self.textures))
            if masked: self.tex_alpha[tid] = True
        self.ids[key] = len(self.list)
        hide = any(b in (p or "").rsplit("/", 1)[-1].lower() for p in [path] for b in BACKDROP)
        self.list.append(dict(tex=tid, alpha=bool(masked and tid is not None), two=bool(foliage), **({"hide": True} if hide else {})))
        return self.ids[key]

    def write_textures(self):
        os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
        bad = []
        for path, tid in self.textures.items():
            try:
                img = read_texture(self.pak, path)
            except Exception:
                bad.append(tid)
                continue
            img.thumbnail((TEX_MAX, TEX_MAX), Image.LANCZOS)
            if not self.tex_alpha.get(tid): img = img.convert("RGB")
            img.save(os.path.join(OUT, "tex", f"{tid}.webp"), quality=80, method=6)
        for m in self.list:
            if m["tex"] in bad: m["tex"] = None; m["alpha"] = False
        return len(self.textures) - len(bad), len(bad)


class Mesh:
    """A mesh's LOD0 ready to write: quantised positions, normals, UVs, indices, sections."""
    def __init__(self, pos, idx, isz, uv, sections, normals, slots):
        v = np.frombuffer(pos, dtype="<f4").reshape(-1, 3).astype(np.float64)
        self.init(v, np.frombuffer(idx, dtype="<u4" if isz == 4 else "<u2").astype(np.uint32), uv, sections, normals, slots)

    def init(self, v, idx, uv, sections, normals, slots):
        self.v = v
        self.min = v.min(0); self.max = v.max(0)
        span = np.maximum(self.max - self.min, 1e-3)
        self.q = (np.round((v - self.min) / span * 65535) - 32768).astype("<i2")
        self.idx = idx
        self.uv = uv.astype("<f2")
        self.sections = sections
        self.normals = normals if normals is not None else self.computed_normals()
        self.slots = slots

    @classmethod
    def merged(cls, v, nrm, uv, tri, mats, cell):
        """A mesh from triangles already in place (the cut-down shell), with vertices merged on a
        grid of `cell`: v (n, 3), nrm (n, 4), uv (n, 2), tri (m, 3) indices, mats (m) material id
        per triangle; sections are per material. A merged vertex keeps the first one's UV."""
        key = np.floor(v / cell).astype(np.int64)
        _, first, remap = np.unique(key, axis=0, return_index=True, return_inverse=True)
        remap = remap.ravel()
        nsum = np.zeros((len(first), 3)); np.add.at(nsum, remap, nrm[:, :3].astype(np.float64))
        nsum /= np.maximum(np.linalg.norm(nsum, axis=1, keepdims=True), 1e-9)
        n4 = np.zeros((len(first), 4), np.int8); n4[:, :3] = np.round(nsum * 127); n4[:, 3] = 127
        t = remap[tri]
        ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])   # drop collapsed ones
        t = t[ok]; mats = mats[ok]
        used, t = np.unique(t, return_inverse=True)        # keep only vertices still in use
        t = t.reshape(-1, 3); first = first[used]; n4 = n4[used]
        order = np.argsort(mats, kind="stable"); t = t[order]; mats = mats[order]
        sections, slots, start = [], [], 0
        for k, mid in enumerate(np.unique(mats)):
            n = int((mats == mid).sum())
            sections.append((k, start * 3, n)); slots.append(int(mid)); start += n
        m = cls.__new__(cls)
        m.init(v[first], t.ravel().astype(np.uint32), uv[first], sections, n4, slots)
        return m

    def computed_normals(self):
        t = self.idx.reshape(-1, 3)
        f = np.cross(self.v[t[:, 1]] - self.v[t[:, 0]], self.v[t[:, 2]] - self.v[t[:, 0]])
        n = np.zeros_like(self.v)
        for k in range(3): np.add.at(n, t[:, k], f)
        # Unreal winds front faces clockwise, so the cross product points inwards.
        n = -n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        out = np.zeros((len(n), 4), np.int8); out[:, :3] = np.round(n * 127); out[:, 3] = 127
        return out


def placed(m, A, loc, mirrored, mids):
    """A placed mesh's triangles in scene space (cm), wound for WebGL: (v, nrm, uv, tri, mats)."""
    W = m.v @ A + loc
    R = C @ A.T
    nr = m.normals.astype(np.float64)[:, :3] / 127 @ np.linalg.inv(R)
    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9)
    n4 = np.zeros((len(nr), 4), np.int8); n4[:, :3] = np.round(nr * 127); n4[:, 3] = 127
    tri = m.idx.reshape(-1, 3).astype(np.int64)
    slot = np.zeros(len(tri), np.int64)
    for s_, f, n in m.sections: slot[f // 3:f // 3 + n] = s_
    mats = np.array(mids, np.int64)[np.clip(slot, 0, len(mids) - 1)]
    if mirrored: tri = tri[:, ::-1]
    return W @ C.T * 100, n4, m.uv.astype(np.float32), tri, mats


def merge_parts(parts, cell):
    """Merge [(v, nrm, uv, tri, mats)] into one part on a grid of `cell`."""
    m = Mesh.merged(*concat(parts), cell)
    tri = m.idx.reshape(-1, 3).astype(np.int64)
    mats = np.concatenate([np.full(n, m.slots[s_], np.int64) for s_, f, n in m.sections]) if m.sections else np.zeros(0, np.int64)
    return (m.v, m.normals, m.uv.astype(np.float32), tri, mats)


def concat(parts):
    offs = np.cumsum([0] + [len(p[0]) for p in parts[:-1]])
    return (np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts]),
            np.concatenate([p[2] for p in parts]), np.concatenate([p[3] + o for p, o in zip(parts, offs)]),
            np.concatenate([p[4] for p in parts]))


def world_axes(xf):
    A = np.array(xf.axes)               # rows: mesh-local axes in world (scaled)
    return A, np.array(xf.loc)


def scene_matrix(A, loc):
    """Row-major 3x4: mesh-local -> scene."""
    M = C @ A.T
    return np.concatenate([M, (C @ loc)[:, None]], axis=1).astype("<f4").ravel()


class Pack:
    def __init__(self):
        self.meshes = []            # Mesh
        self.local = {}             # mesh path -> index in this pack
        self.groups = defaultdict(list)   # (mesh index, mats, mirrored, foliage, shell) -> [matrix]
        self.lo = np.full(3, np.inf); self.hi = np.full(3, -np.inf)

    def add(self, key, mesh, matrix, corners):
        if key not in self.local:
            self.local[key] = len(self.meshes); self.meshes.append(mesh)
        return self.local[key]

    def extend(self, pts):
        self.lo = np.minimum(self.lo, pts.min(0)); self.hi = np.maximum(self.hi, pts.max(0))

    def write(self, path):
        header = dict(meshes=[], groups=[], bounds=[float(self.lo[0]), float(self.hi[0]), float(self.lo[1]),
                                                     float(self.hi[1]), float(self.lo[2]), float(self.hi[2])])
        blob = bytearray()

        def put(b):
            while len(blob) % 4: blob.append(0)
            at = len(blob); blob.extend(b); return at
        for m in self.meshes:
            idx32 = len(m.v) > 65535
            header["meshes"].append(dict(
                v=len(m.v), i=len(m.idx), idx32=idx32,
                pos=put(m.q.tobytes()), nrm=put(m.normals.astype(np.int8).tobytes()), uv=put(m.uv.tobytes()),
                idx=put(m.idx.astype("<u4" if idx32 else "<u2").tobytes()),
                min=[float(x) for x in m.min], max=[float(x) for x in m.max],
                sections=[[int(s), int(f), int(n) * 3] for s, f, n in m.sections]))
        for (mi, mats, mirrored, foliage, shell), mats_list in self.groups.items():
            arr = np.stack(mats_list).astype("<f4")
            header["groups"].append(dict(mesh=mi, mats=list(mats), mirrored=mirrored, foliage=foliage, shell=shell,
                                         inst=put(arr.tobytes()), n=len(mats_list)))
        h = json.dumps(header, separators=(",", ":")).encode()
        out = bytearray(b"QDM1") + struct.pack("<I", len(h)) + h
        while len(out) % 4: out.append(0)
        out += blob
        # Gzipped: the site unpacks it with DecompressionStream, so any static host can serve it.
        with open(path, "wb") as f: f.write(gzip.compress(bytes(out), 9, mtime=0))
        return os.path.getsize(path)


def main():
    game = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_GAME
    t0 = time.time()
    pak = Pak(game_pak_path(game)); world = World(pak)
    data = json.load(open(COLLECTIBLES, encoding="utf-8"))
    maps = json.load(open(MAPS, encoding="utf-8"))
    names = [n for n in world.levels() if not any(x in n for x in EXCLUDE_LEVELS)]
    of_level = level_areas(data, names)
    area_index = {a["name"]: k for k, a in enumerate(maps["areas"])}
    # Height range of each area's items and save points: the shell is cut to it, as in 2D.
    zr = {}
    for a in maps["areas"]:
        zs = [i["loc"][2] for i in data["items"] if i["loc"] and i["area"] == a["name"]]
        zs += [c["loc"][2] for c in data["checkpoints"] if c["area"] == a["name"]]
        zr[a["name"]] = (min(zs) - AREA_BELOW, max(zs) + CUT_ABOVE)

    mats = Materials(pak)
    raw = {}                                   # mesh path -> read_static_mesh result or None
    slots_of = {}

    def mesh(mpath):
        if mpath not in raw:
            raw[mpath] = None
            mp = world.package(mpath)
            if mp:
                try:
                    raw[mpath] = read_static_mesh(mp, uvs=True)
                    exp = next(e for e in mp.exports if mp.obj_name(e["cls"]) == "StaticMesh")
                    sm = mp.decoded(exp).get("StaticMaterials") or []
                    slots_of[mpath] = [m.get("MaterialInterface", "").split(".")[0] if isinstance(m, dict) and isinstance(m.get("MaterialInterface"), str) else None for m in sm]
                except Exception:
                    raw[mpath] = None
        return raw[mpath]

    packs = [Pack() for _ in maps["areas"]]
    world_parts = []                           # per level, merged on WORLD_CELL
    own_cells = defaultdict(set)               # area -> grid cells its own geometry covers
    built = {}                                 # mesh path -> Mesh
    shell_parts = defaultdict(list)           # area index -> [(v, nrm, uv, tri, mats)] in scene space
    n_inst = n_fol = 0
    for name in names:
        area = of_level.get(name)
        pk = packs[area_index[area]] if area in area_index else None
        is_shared = area is None
        if pk is None and not is_shared: continue
        lv = world.level(name)
        level_parts = []
        for mpath, xf, overrides in world.mesh_components(lv):
            low = mpath.lower()
            if any(s in low for s in SKIP): continue
            foliage = any(s in low for s in FOLIAGE)
            r = mesh(mpath)
            if r is None: continue
            pos, nv, idx, isz, uv, sections, normals = r
            if mpath not in built: built[mpath] = Mesh(pos, idx, isz, uv, sections, normals, slots_of.get(mpath, []))
            m = built[mpath]
            slots = slots_of.get(mpath, [])
            mids = tuple(mats.get((overrides[k] if k < len(overrides) and overrides[k] else None) or s, foliage)
                         for k, s in enumerate(slots)) or (mats.get(None, foliage),)
            A, loc = world_axes(xf)
            corners = np.array([[x, y, z] for x in (m.min[0], m.max[0]) for y in (m.min[1], m.max[1]) for z in (m.min[2], m.max[2])]) @ A + loc
            mirrored = bool(np.linalg.det(A) < 0)
            matrix = scene_matrix(A, loc)
            if not foliage: level_parts.append(placed(m, A, loc, mirrored, mids))
            if is_shared:
                # Cut the shell to each area it reaches, between just below the area's lowest
                # item and just above its highest.
                W = m.v @ A + loc                                   # world positions
                tri = m.idx.reshape(-1, 3)
                slot_of_tri = np.zeros(len(tri), np.int64)
                for s, f, n in m.sections: slot_of_tri[f // 3:f // 3 + n] = s
                for k, a in enumerate(maps["areas"]):
                    x0, x1, y0, y1 = a["bounds"]; z0, z1 = zr[a["name"]]
                    if corners[:, 0].max() < x0 or corners[:, 0].min() > x1 or corners[:, 1].max() < y0 or corners[:, 1].min() > y1: continue
                    c = W[tri].mean(1)
                    keep = (c[:, 0] >= x0) & (c[:, 0] <= x1) & (c[:, 1] >= y0) & (c[:, 1] <= y1) & (c[:, 2] >= z0) & (c[:, 2] <= z1)
                    if not keep.any(): continue
                    t = tri[keep]
                    used, local = np.unique(t, return_inverse=True)
                    local = local.reshape(-1, 3)
                    if mirrored: local = local[:, ::-1]              # wind them like the rest
                    R = C @ A.T
                    nr = m.normals[used].astype(np.float64)[:, :3] / 127 @ np.linalg.inv(R)
                    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9)
                    n4 = np.zeros((len(nr), 4), np.int8); n4[:, :3] = np.round(nr * 127); n4[:, 3] = 127
                    vs = W[used] @ C.T * 100                        # scene, in cm (quantised later)
                    sm = slot_of_tri[keep]
                    tm = np.array([mids[s] if 0 <= s < len(mids) else mids[0] for s in sm], np.int64)
                    cen = W[t].mean(1)[:, :2]                       # for the "near" test at the end
                    shell_parts[k].append((vs, n4, m.uv[used].astype(np.float32), local, tm, cen))
            else:
                mi = pk.add(mpath, m, matrix, corners)
                pk.groups[(mi, mids, mirrored, foliage, False)].append(matrix)
                pk.extend(corners)
                # Where the area's own geometry is, on a coarse grid, for cutting the shell.
                W = m.v[::max(1, len(m.v) // 400)] @ A + loc
                own_cells[area].update(map(tuple, np.floor(W[:, :2] / NEAR_CELL).astype(np.int64).tolist()))
            n_inst += 1; n_fol += foliage
        if level_parts: world_parts.append(merge_parts(level_parts, WORLD_CELL))
    # Each area's cut shell is one more mesh, already in scene space (cm; the matrix scales it to
    # metres) and wound counter-clockwise for WebGL, so it is drawn as it is: "flat" groups, unlike
    # Unreal meshes, aren't turned by a matrix with a negative determinant.
    ident = np.array([[0.01, 0, 0, 0], [0, 0.01, 0, 0], [0, 0, 0.01, 0]], "<f4").ravel()
    reach = int(AREA_NEAR / NEAR_CELL)
    for k, parts in shell_parts.items():
        # As in 2D, keep only the shell within AREA_NEAR of the area's own geometry, so the
        # shell around neighbouring areas (and its huge outer walls) stays out.
        cells = own_cells[maps["areas"][k]["name"]]
        near = {(x + dx, y + dy) for x, y in cells for dx in range(-reach, reach + 1) for dy in range(-reach, reach + 1)
                if dx * dx + dy * dy <= reach * reach}
        kept = []
        for vs, n4, uv, local, tm, cen in parts:
            c = np.floor(cen / NEAR_CELL).astype(np.int64)
            keep = np.fromiter((tuple(x) in near for x in c.tolist()), bool, len(c))
            if keep.any(): kept.append((vs, n4, uv, local[keep], tm[keep]))
        if not kept: continue
        parts = kept
        # Positions already went through C, which turned Unreal's front faces into WebGL's
        # (mirrored placements were reversed above), so the triangles are used as they are.
        m = Mesh.merged(*concat(parts), SHELL_CELL)
        # Bounds, back from scene cm (x = Y, y = Z, z = -X) to Unreal.
        packs[k].extend(np.stack([-m.v[:, 2], m.v[:, 0], m.v[:, 1]], 1))
        mi = len(packs[k].meshes); packs[k].meshes.append(m)
        packs[k].groups[(mi, tuple(m.slots), "flat", False, True)].append(ident)

    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith((".bin", ".bin.gz")): os.remove(os.path.join(OUT, f))
    if os.path.isdir(os.path.join(OUT, "tex")):
        for f in os.listdir(os.path.join(OUT, "tex")): os.remove(os.path.join(OUT, "tex", f))
    ntex, bad = mats.write_textures()
    out = dict(materials=mats.list, untextured=UNTEXTURED, areas=[], world=None)
    total = 0
    for k, (a, pk) in enumerate(zip(maps["areas"], packs)):
        size = pk.write(os.path.join(OUT, f"area_{k:02d}.bin.gz")); total += size
        out["areas"].append(dict(name=a["name"], file=f"3d/area_{k:02d}.bin.gz", bytes=size,
                                 bounds=[float(pk.lo[0]), float(pk.hi[0]), float(pk.lo[1]), float(pk.hi[1]), float(pk.lo[2]), float(pk.hi[2])]))
        print(f"  {a['name']:22s} {len(pk.meshes):4d} meshes {sum(len(g) for g in pk.groups.values()):6d} placements  {size / 1e6:5.1f} MB")
    wm = Mesh.merged(*concat(world_parts), WORLD_CELL)
    wp = Pack(); wp.meshes.append(wm); wp.groups[(0, tuple(wm.slots), "flat", False, False)].append(ident)
    # Its vertices are scene cm (x = Y, y = Z, z = -X): back to Unreal for the bounds.
    wp.lo = np.array([-wm.v[:, 2].max(), wm.v[:, 0].min(), wm.v[:, 1].min()])
    wp.hi = np.array([-wm.v[:, 2].min(), wm.v[:, 0].max(), wm.v[:, 1].max()])
    size = wp.write(os.path.join(OUT, "world.bin.gz")); total += size
    out["world"] = dict(file="3d/world.bin.gz", bytes=size)
    print(f"  {'Whole world':22s} {len(wm.v):,} vertices {len(wm.idx) // 3:,} triangles  {size / 1e6:5.1f} MB")
    with open(OUT_JSON, "w", encoding="utf-8") as f: json.dump(out, f, separators=(",", ":"))
    tex_bytes = sum(os.path.getsize(os.path.join(OUT, "tex", f)) for f in os.listdir(os.path.join(OUT, "tex")))
    print(f"{n_inst} placements ({n_fol} plants), {len(mats.list)} materials, {ntex} textures ({bad} unreadable)")
    print(f"{total / 1e6:.1f} MB of geometry (gzipped), {tex_bytes / 1e6:.1f} MB of textures, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
