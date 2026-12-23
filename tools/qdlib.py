"""
Read-only access to Queen's Domain game data (UE 4.27).

Pieces:
  Pak        – pak v11 index + reading uncompressed, unencrypted entries
  Package    – cooked .uasset/.uexp: names, imports, exports, tagged properties
  World      – resolves StaticMeshComponents in a level to (mesh path, world transform),
               falling back to blueprint templates for values a level doesn't override
  read_static_mesh – LOD0 vertex positions + triangle indices of a cooked StaticMesh (and,
               on request, its first UV channel and which material slot each section uses)
  material_texture – the base colour texture (Texture_Main) of a material or instance

Nothing here ever writes to the game files.
"""
import math, os, struct

DEFAULT_GAME = r"D:\SteamLibrary\steamapps\common\QueensDomain"
PAK_REL = os.path.join("QueensDomain", "Content", "Paks", "QueensDomain-WindowsNoEditor.pak")
LEVEL_DIR = "QueensDomain/Content/RuinsLevel/Maps/"


def game_pak_path(game_dir):
    return os.path.join(game_dir, PAK_REL)


def game_to_pak(path):
    """/Game/Foo/Bar -> QueensDomain/Content/Foo/Bar"""
    return "QueensDomain/Content" + path[len("/Game"):]

# ---------------------------------------------------------------- binary reader
class R:
    def __init__(s, b, p=0): s.b = b; s.p = p
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def u16(s): v = struct.unpack_from('<H', s.b, s.p)[0]; s.p += 2; return v
    def i32(s): v = struct.unpack_from('<i', s.b, s.p)[0]; s.p += 4; return v
    def u32(s): v = struct.unpack_from('<I', s.b, s.p)[0]; s.p += 4; return v
    def i64(s): v = struct.unpack_from('<q', s.b, s.p)[0]; s.p += 8; return v
    def u64(s): v = struct.unpack_from('<Q', s.b, s.p)[0]; s.p += 8; return v
    def f32(s): v = struct.unpack_from('<f', s.b, s.p)[0]; s.p += 4; return v
    def raw(s, n): v = s.b[s.p:s.p+n]; s.p += n; return v
    def fstr(s):
        n = s.i32()
        if n == 0: return ''
        if n > 0: v = s.b[s.p:s.p+n-1].decode('latin1'); s.p += n; return v
        n = -n; v = s.b[s.p:s.p+2*n-2].decode('utf-16le'); s.p += 2*n; return v


# ---------------------------------------------------------------- pak (v11)
class Pak:
    def __init__(self, path):
        self.f = open(path, 'rb')
        size = os.path.getsize(path)
        self.f.seek(size - 221)
        ft = self.f.read(221)
        if ft[:16] != b'\0' * 16 or ft[16]:
            raise SystemExit("Pak index is encrypted; not supported")
        magic, ver, ioff, isz = struct.unpack('<IIqq', ft[17:41])
        if magic != 0x5A6F12E1 or ver != 11:
            raise SystemExit(f"Unsupported pak (magic {magic:#x}, version {ver})")
        self.f.seek(ioff)
        r = R(self.f.read(isz))
        mount = r.fstr()
        r.i32(); r.u64()
        if r.i32(): r.i64(); r.i64(); r.raw(20)
        if not r.i32(): raise SystemExit("Pak has no full directory index")
        doff = r.i64(); dsz = r.i64(); r.raw(20)
        self.encoded = r.raw(r.i32())
        if r.i32(): raise SystemExit("Unencoded pak entries not supported")
        self.f.seek(doff)
        d = R(self.f.read(dsz))
        self.files = {}
        for _ in range(d.i32()):
            dirname = d.fstr()
            for _ in range(d.i32()):
                fn = d.fstr(); loc = d.i32()
                self.files[(mount + dirname + fn).replace('../../../', '')] = loc

    def read(self, name):
        b = self.encoded; p = self.files[name]
        bits = struct.unpack_from('<I', b, p)[0]; p += 4
        if (bits >> 22) & 1: raise ValueError(f"{name} is encrypted")
        if (bits >> 23) & 0x3f: raise ValueError(f"{name} is compressed")
        if (bits & 0x3f) == 0x3f: p += 4
        def rd(is32):
            nonlocal p
            fmt, n = ('<I', 4) if is32 else ('<Q', 8)
            v = struct.unpack_from(fmt, b, p)[0]; p += n; return v
        offset = rd((bits >> 31) & 1); usize = rd((bits >> 30) & 1)
        header = 8 + 8 + 8 + 4 + 20 + 1 + 4  # serialized FPakEntry before the data
        self.f.seek(offset + header)
        return self.f.read(usize)


# ---------------------------------------------------------------- cooked package
class Package:
    def __init__(self, uasset, uexp):
        self.data = uasset + uexp
        r = R(uasset)
        assert r.u32() == 0x9E2A83C1, "bad package tag"
        if r.i32() != -4: r.i32()
        r.i32(); r.i32()
        for _ in range(r.i32()): r.raw(20)
        r.i32(); r.fstr()
        flags = r.u32()
        if flags & 0x2000: raise ValueError("unversioned properties not supported")
        name_count = r.i32(); name_off = r.i32()
        if not (flags & 0x80000000): r.fstr()
        r.i32(); r.i32()
        exp_count = r.i32(); exp_off = r.i32()
        imp_count = r.i32(); imp_off = r.i32()
        n = R(uasset, name_off)
        self.names = []
        for _ in range(name_count):
            self.names.append(n.fstr()); n.u16(); n.u16()
        i = R(uasset, imp_off)
        self.imports = []
        for _ in range(imp_count):
            self.fname(i); cname = self.fname(i); outer = i.i32(); oname = self.fname(i)
            self.imports.append(dict(class_name=cname, outer=outer, name=oname))
        e = R(uasset, exp_off)
        self.exports = []
        for _ in range(exp_count):
            cls = e.i32(); e.i32(); e.i32(); outer = e.i32(); name = self.fname(e)
            e.u32(); size = e.i64(); off = e.i64()
            e.raw(4 * 3 + 16 + 4 + 4 * 2 + 4 * 5)
            self.exports.append(dict(cls=cls, outer=outer, name=name, size=size, off=off))

    def fname(self, r):
        idx = r.i32(); num = r.i32()
        s = self.names[idx]
        return s if num == 0 else f'{s}_{num-1}'

    def obj_name(self, index):
        if index > 0: return self.exports[index-1]['name']
        if index < 0: return self.imports[-index-1]['name']
        return None

    def import_path(self, index):
        """Package path that an import lives in, e.g. /Game/Items/Weapons/Halberd/Halberd_Pickup."""
        while index < 0:
            imp = self.imports[-index-1]
            if imp['outer'] == 0: return imp['name']
            index = imp['outer']
        return None

    def props(self, exp):
        r = R(self.data, exp['off'])
        out = {}
        while True:
            name = self.fname(r)
            if name == 'None': break
            typ = self.fname(r); size = r.i32(); r.i32()
            extra = None
            if typ == 'StructProperty': extra = self.fname(r); r.raw(16)
            elif typ == 'BoolProperty': extra = r.u8()
            elif typ in ('ByteProperty', 'EnumProperty', 'ArrayProperty', 'SetProperty'): extra = self.fname(r)
            elif typ == 'MapProperty': extra = (self.fname(r), self.fname(r))
            if r.u8(): r.raw(16)
            out.setdefault(name, dict(type=typ, extra=extra, at=r.p, size=size))
            r.p += size
        return out

    def value(self, p):
        r = R(self.data, p['at'])
        t, x = p['type'], p['extra']
        if t == 'StructProperty' and x == 'Vector': return [r.f32(), r.f32(), r.f32()]
        if t == 'ObjectProperty': return r.i32()
        if t in ('EnumProperty', 'NameProperty'): return self.fname(r)
        if t == 'ByteProperty': return self.fname(r) if x != 'None' else r.u8()
        if t == 'TextProperty':
            r.u32()
            if struct.unpack('<b', r.raw(1))[0] != 11: return None  # only string-table texts
            self.fname(r)
            return ('strtable', r.fstr())
        raise ValueError(f"unhandled {t}")

    def guid_array(self, p):
        r = R(self.data, p['at']); n = r.i32()
        if n == 0: return []
        self.fname(r); self.fname(r); r.i32(); r.i32(); self.fname(r); r.raw(16)
        if r.u8(): r.raw(16)
        return [r.raw(16).hex() for _ in range(n)]

    def location(self, actor_props):
        if 'RootComponent' not in actor_props: return None
        idx = self.value(actor_props['RootComponent'])
        if idx <= 0: return None
        rp = self.props(self.exports[idx-1])
        return self.value(rp['RelativeLocation']) if 'RelativeLocation' in rp else [0.0, 0.0, 0.0]


def read_string_table(pak, path="QueensDomain/Content/StringTables/ImportedStringTable"):
    pkg = Package(pak.read(path + '.uasset'), pak.read(path + '.uexp'))
    r = R(pkg.data, pkg.exports[0]['off'])
    while pkg.fname(r) != 'None': pass
    r.i32()       # object GUID flag
    r.fstr()      # namespace
    return {r.fstr(): r.fstr() for _ in range(r.i32())}


# ---------------------------------------------------------------- helpers on Package
def _props_at(self, at):
    """Tagged properties starting at byte offset `at` (e.g. inside a struct value)."""
    r = R(self.data, at)
    out = {}
    while True:
        name = self.fname(r)
        if name == 'None': break
        typ = self.fname(r); size = r.i32(); r.i32()
        extra = None
        if typ == 'StructProperty': extra = self.fname(r); r.raw(16)
        elif typ == 'BoolProperty': extra = r.u8()
        elif typ in ('ByteProperty', 'EnumProperty', 'ArrayProperty', 'SetProperty'): extra = self.fname(r)
        elif typ == 'MapProperty': extra = (self.fname(r), self.fname(r))
        if r.u8(): r.raw(16)
        out.setdefault(name, dict(type=typ, extra=extra, at=r.p, size=size))
        r.p += size
    return out, r.p


def _vec(self, p):
    if not p: return None
    r = R(self.data, p['at'])
    return (r.f32(), r.f32(), r.f32())


Package.props_at = _props_at
Package.vec = _vec


# ---------------------------------------------------------------- transforms
def rot_axes(pitch, yaw, roll):
    """Unreal FRotationMatrix rows: the rotated X, Y and Z axes."""
    sp, cp = math.sin(math.radians(pitch)), math.cos(math.radians(pitch))
    sy, cy = math.sin(math.radians(yaw)), math.cos(math.radians(yaw))
    sr, cr = math.sin(math.radians(roll)), math.cos(math.radians(roll))
    return [
        (cp * cy, cp * sy, sp),
        (sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp),
        (-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp),
    ]


class Xf:
    """Affine transform: world = loc + sum_i local_i * axes[i] (axes already scaled)."""
    def __init__(self, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        m = rot_axes(*rot)
        self.axes = [tuple(c * scale[i] for c in m[i]) for i in range(3)]
        self.loc = tuple(loc)

    def apply(self, p):
        return tuple(self.loc[k] + sum(p[i] * self.axes[i][k] for i in range(3)) for k in range(3))

    def then(self, parent):
        out = Xf.__new__(Xf)
        out.loc = parent.apply(self.loc)
        out.axes = [tuple(sum(self.axes[i][j] * parent.axes[j][k] for j in range(3)) for k in range(3)) for i in range(3)]
        return out


# ---------------------------------------------------------------- world / levels
class World:
    """Caches packages so blueprint templates and meshes are read once."""
    def __init__(self, pak):
        self.pak = pak
        self._pkgs = {}

    def package(self, game_path):
        if game_path not in self._pkgs:
            pkg = None
            if game_path and game_path.startswith('/Game/'):
                base = game_to_pak(game_path)
                if base + '.uasset' in self.pak.files:
                    try:
                        pkg = Package(self.pak.read(base + '.uasset'), self.pak.read(base + '.uexp'))
                    except Exception:
                        pkg = None
            self._pkgs[game_path] = pkg
        return self._pkgs[game_path]

    def level(self, name):
        base = LEVEL_DIR + name
        return Package(self.pak.read(base + '.umap'), self.pak.read(base + '.uexp'))

    def levels(self):
        return sorted(n[len(LEVEL_DIR):-5] for n in self.pak.files
                      if n.startswith(LEVEL_DIR) and n.endswith('.umap') and n[:-5] + '.uexp' in self.pak.files)

    def template(self, class_path, comp_name):
        """A blueprint's component template (SCS '<name>_GEN_VARIABLE' or CDO subobject)."""
        pkg = self.package(class_path)
        if not pkg: return None, None
        for e in pkg.exports:
            if e['name'] in (comp_name + '_GEN_VARIABLE', comp_name):
                try:
                    return pkg, pkg.props(e)
                except Exception:
                    pass
        return pkg, None

    def mesh_components(self, pkg):
        """Yield (mesh game path, Xf world transform, material overrides) for visible
        StaticMeshComponents in a level. Overrides are material package paths per slot (None
        where a slot keeps the mesh's own material); an empty list if there are none."""
        exports = pkg.exports
        cache = {}

        def info(idx):
            if idx not in cache:
                e = exports[idx - 1]
                try: lp = pkg.props(e)
                except Exception: lp = {}
                owner = exports[e['outer'] - 1] if e['outer'] > 0 else None
                tpkg = tp = None
                if owner is not None and owner['cls'] < 0:
                    cpath = pkg.import_path(owner['cls'])
                    if cpath and cpath.startswith('/Game/'):
                        tpkg, tp = self.template(cpath, e['name'])
                cache[idx] = (lp, tp, tpkg)
            return cache[idx]

        def get(idx, key):
            lp, tp, tpkg = info(idx)
            if key in lp: return pkg, lp[key]
            if tp and key in tp: return tpkg, tp[key]
            return None, None

        def local(idx):
            p1, l = get(idx, 'RelativeLocation'); p2, r_ = get(idx, 'RelativeRotation'); p3, s = get(idx, 'RelativeScale3D')
            return Xf((p1.vec(l) if p1 else None) or (0, 0, 0),
                      (p2.vec(r_) if p2 else None) or (0, 0, 0),
                      (p3.vec(s) if p3 else None) or (1, 1, 1))

        def world(idx, depth=0):
            xf = local(idx)
            if depth > 12: return xf
            p, ap = get(idx, 'AttachParent')
            if ap is not None and p is pkg:
                parent = pkg.value(ap)
                if 0 < parent != idx: return xf.then(world(parent, depth + 1))
            return xf

        for i, e in enumerate(exports, start=1):
            if pkg.obj_name(e['cls']) != 'StaticMeshComponent': continue
            p, mp = get(i, 'StaticMesh')
            if mp is None: continue
            midx = p.value(mp)
            mpath = p.import_path(midx) if midx < 0 else None
            if not mpath: continue
            _, vis = get(i, 'bVisible')
            if vis is not None and vis['extra'] == 0: continue
            _, hid = get(i, 'bHiddenInGame')
            if hid is not None and hid['extra'] == 1: continue
            op, ov = get(i, 'OverrideMaterials')
            overrides = []
            if ov is not None:
                r = R(op.data, ov['at'])
                for _ in range(max(0, min(r.i32(), 64))):
                    x = r.i32()
                    overrides.append(op.import_path(x) if x < 0 else None)
            yield mpath, world(i), overrides


# ---------------------------------------------------------------- static mesh geometry
def read_static_mesh(pkg, uvs=False):
    """LOD0 of a cooked StaticMesh: (positions: bytes of float32 xyz, vertex count,
    indices: bytes, index size 2|4). With uvs=True, also (UV channel 0 as float32 pairs, one
    per vertex, the sections as (material slot, first index, triangle count), and the vertex
    normals as signed bytes x, y, z, w per vertex, or None if they aren't stored that way).
    Raises ValueError if the layout isn't as expected."""
    exp = next((e for e in pkg.exports if pkg.obj_name(e['cls']) == 'StaticMesh'), None)
    if exp is None: raise ValueError('no StaticMesh export')
    _, at = pkg.props_at(exp['off'])
    r = R(pkg.data, at)
    if r.i32(): r.raw(16)          # object GUID
    r.raw(2)                        # strip flags
    if not r.u32(): raise ValueError('not cooked')
    r.i32(); r.i32()                # BodySetup, NavCollision
    r.raw(16)                       # LightingGuid
    n_sockets = r.i32(); r.p += 4 * n_sockets
    if not 1 <= r.i32() <= 16: raise ValueError('bad LOD count')
    r.raw(2)                        # LOD strip flags
    n_sections = r.i32()
    if not 0 <= n_sections <= 1000: raise ValueError('bad section count')
    sections = []
    for _ in range(n_sections):     # FStaticMeshSection (UE4.27: 9 x 4 bytes)
        mat, first, ntri = struct.unpack_from('<iii', r.b, r.p)
        sections.append((mat, first, ntri))
        r.p += 36
    r.f32()                         # MaxDeviation
    if r.u32(): raise ValueError('LOD0 cooked out')
    if not r.u32(): raise ValueError('LOD0 not inlined')
    r.raw(2)                        # buffer strip flags
    stride = r.u32(); nverts = r.u32()
    elem = r.i32(); count = r.i32()
    if stride != 12 or elem != 12 or count != nverts: raise ValueError('unexpected position buffer')
    pos = r.raw(12 * nverts)
    # StaticMeshVertexBuffer: strip flags; NumTexCoords, NumVertices, full-precision UVs,
    # high-precision tangents; then the tangents and texcoords bulk arrays.
    r.raw(2)
    n_uv = r.u32(); r.u32(); full_uv = r.u32(); hp_tangents = r.u32()
    e2 = r.i32(); c2 = r.i32()
    normals = None
    if uvs and not hp_tangents and e2 == 8 and c2 == nverts:
        # Per vertex: TangentX then TangentZ (the normal), each 4 signed bytes.
        import numpy as np
        normals = np.frombuffer(r.b[r.p:r.p + 8 * nverts], dtype=np.int8).reshape(nverts, 8)[:, 4:8].copy()
    r.p += e2 * c2
    e2 = r.i32(); c2 = r.i32()
    uv = None
    if uvs:
        if n_uv < 1 or c2 != nverts * n_uv or e2 != (8 if full_uv else 4):
            raise ValueError('unexpected texcoord buffer')
        raw = r.b[r.p:r.p + e2 * c2]
        import numpy as np
        a = np.frombuffer(raw, dtype='<f4' if full_uv else '<f2').reshape(nverts, n_uv, 2)
        uv = a[:, 0, :].astype(np.float32)
    r.p += e2 * c2
    # ColorVertexBuffer: strip flags, stride, count, [bulk]
    r.raw(2); r.u32()
    if r.u32():
        e2 = r.i32(); c2 = r.i32(); r.p += e2 * c2
    # Index buffer
    is32 = r.u32()
    e2 = r.i32(); c2 = r.i32()
    if e2 != 1: raise ValueError('unexpected index storage')
    idx = r.raw(c2)
    isize = 4 if is32 else 2
    if len(idx) % (3 * isize): raise ValueError('index buffer not triangles')
    if uvs: return pos, nverts, idx, isize, uv, sections, normals
    return pos, nverts, idx, isize


def material_texture(pak, material_path, _depth=0):
    """Game path of a material's base colour texture: its Texture_Main parameter, or its
    parent's (instances inherit). None for engine materials and those without one."""
    if not material_path or not material_path.startswith('/Game/') or _depth > 8: return None
    pkg = load_package(pak, material_path)
    if pkg is None: return None
    e = next((e for e in pkg.exports if pkg.obj_name(e['cls']) in ('MaterialInstanceConstant', 'Material')), None)
    if e is None: return None
    try:
        d = pkg.decoded(e)
    except Exception:
        return None
    for t in d.get('TextureParameterValues') or []:
        if (t.get('ParameterInfo') or {}).get('Name') == 'Texture_Main' and isinstance(t.get('ParameterValue'), str):
            return t['ParameterValue']
    return material_texture(pak, d.get('Parent'), _depth + 1) if isinstance(d.get('Parent'), str) else None


# ---------------------------------------------------------------- generic property decoding
def _decode_tags(pkg, r):
    out = {}
    while True:
        name = pkg.fname(r)
        if name == 'None': return out
        typ = pkg.fname(r); size = r.i32(); r.i32()
        extra = None
        if typ == 'StructProperty': extra = pkg.fname(r); r.raw(16)
        elif typ == 'BoolProperty': extra = r.u8()
        elif typ in ('ByteProperty', 'EnumProperty', 'ArrayProperty', 'SetProperty'): extra = pkg.fname(r)
        elif typ == 'MapProperty': extra = (pkg.fname(r), pkg.fname(r))
        if r.u8(): r.raw(16)
        start = r.p
        try:
            v = _decode_value(pkg, r, typ, extra, size, top=True)
        except Exception:
            v = None   # not understood: skip, keep going
        r.p = start + size
        out.setdefault(name, v)


def _decode_struct(pkg, r, sname):
    if sname == 'Vector': return (r.f32(), r.f32(), r.f32())
    if sname == 'Guid': return r.raw(16).hex()
    if sname == 'GameplayTag': return pkg.fname(r)
    if sname == 'GameplayTagContainer': return [pkg.fname(r) for _ in range(r.i32())]
    if sname == 'LinearColor': return (r.f32(), r.f32(), r.f32(), r.f32())
    return _decode_tags(pkg, r)


def _decode_text(r, pkg):
    r.u32(); ht = struct.unpack('<b', r.raw(1))[0]
    if ht == 11: pkg.fname(r); return ('strtable', r.fstr())
    if ht == -1: return ('literal', r.fstr()) if r.i32() else None
    if ht == 0: r.fstr(); r.fstr(); return ('literal', r.fstr())
    return None


def _decode_value(pkg, r, typ, extra, size, top=False):
    if typ == 'IntProperty': return r.i32()
    if typ == 'FloatProperty': return r.f32()
    if typ == 'BoolProperty': return extra if top else r.u8()
    if typ in ('NameProperty', 'EnumProperty'): return pkg.fname(r)
    if typ == 'ByteProperty':
        if top: return pkg.fname(r) if extra != 'None' else r.u8()
        return pkg.fname(r) if size == 8 else r.u8()
    if typ == 'StrProperty': return r.fstr()
    if typ == 'TextProperty': return _decode_text(r, pkg)
    if typ == 'SoftObjectProperty': p = pkg.fname(r); r.fstr(); return p
    if typ == 'ObjectProperty':
        i = r.i32()
        if i < 0:
            path = pkg.import_path(i); name = pkg.obj_name(i)
            return f'{path}.{name}' if path and path != name else name
        return pkg.obj_name(i)
    if typ == 'StructProperty': return _decode_struct(pkg, r, extra)
    if typ in ('ArrayProperty', 'SetProperty'):
        if typ == 'SetProperty':   # elements removed relative to the parent's default
            for _ in range(r.i32()): _decode_value(pkg, r, extra, 0, 0)
        n = r.i32()
        if extra == 'StructProperty':
            pkg.fname(r); pkg.fname(r); r.i32(); r.i32(); sn = pkg.fname(r); r.raw(16)
            if r.u8(): r.raw(16)
            return [_decode_struct(pkg, r, sn) for _ in range(n)]
        return [_decode_value(pkg, r, extra, 8 if extra == 'ByteProperty' else 0, 0) for _ in range(n)]
    if typ == 'MapProperty':
        kt, vt = extra
        dec = lambda t: _decode_tags(pkg, r) if t == 'StructProperty' else _decode_value(pkg, r, t, 0, 0)
        for _ in range(r.i32()): dec(kt)   # keys removed relative to the parent's default
        n = r.i32()
        return [(dec(kt), dec(vt)) for _ in range(n)]
    raise ValueError(typ)


def _decoded(self, exp):
    """All tagged properties of an export, decoded to Python values (best effort).
    Object references come back as '/Game/Path/Asset.Object' (imports) or export names."""
    return _decode_tags(self, R(self.data, exp['off']))


Package.decoded = _decoded


def load_package(pak, game_path):
    """Package for a /Game/... path (or a pak-relative path without extension); None if absent."""
    base = game_path.split('.')[0]
    if base.startswith('/Game/'): base = 'QueensDomain/Content/' + base[len('/Game/'):]
    for ext in ('.uasset', '.umap'):
        if base + ext in pak.files:
            return Package(pak.read(base + ext), pak.read(base + '.uexp'))
    return None


def main_export(pkg, name=None):
    """The export that has the package's own name (data assets), or Default__X_C for blueprints."""
    for e in pkg.exports:
        if e['name'] == name: return e
    return None
