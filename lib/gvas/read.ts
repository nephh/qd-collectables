import { ParseError, Reader, bytesToHex } from "./binary.ts";
import {
  NATIVE_STRUCTS,
  type ArrayStructTag,
  type NativeField,
  type Property,
  type SaveFile,
  type SaveHeader,
  type StructBody,
  type TextHistory,
  type Value,
} from "./types.ts";

/** Where a value sits, which decides how some ambiguous types are encoded. */
type Ctx = "tag" | "container";

export function readSave(bytes: Uint8Array): SaveFile {
  const r = new Reader(bytes);
  const header = readHeader(r);
  const properties = readPropertyList(r);
  const trailer = bytesToHex(r.raw(r.remaining));
  return { header, properties, trailer };
}

function readHeader(r: Reader): SaveHeader {
  const magic = r.raw(4);
  if (String.fromCharCode(...magic) !== "GVAS") {
    throw new ParseError("Not a GVAS save file (bad magic)", 0);
  }
  const saveGameVersion = r.i32();
  const packageVersion = r.i32();
  const packageVersionUE5 = saveGameVersion >= 3 ? r.i32() : undefined;
  const engine = {
    major: r.u16(),
    minor: r.u16(),
    patch: r.u16(),
    changelist: r.u32(),
    branch: r.fstring(),
  };
  const customVersionFormat = r.i32();
  const count = r.i32();
  const customVersions = [];
  for (let i = 0; i < count; i++) customVersions.push({ guid: r.guid(), version: r.i32() });
  const saveGameClass = r.fstring();
  const h: SaveHeader = { saveGameVersion, packageVersion, engine, customVersionFormat, customVersions, saveGameClass };
  if (packageVersionUE5 !== undefined) h.packageVersionUE5 = packageVersionUE5;
  return h;
}

/** Reads tagged properties until a "None" terminator. */
function readPropertyList(r: Reader): Property[] {
  const props: Property[] = [];
  for (;;) {
    const name = r.name();
    if (name === "None") return props;
    props.push(readPropertyAfterName(r, name));
  }
}

function readOptGuid(r: Reader): string | null {
  return r.u8() ? r.guid() : null;
}

function readPropertyAfterName(r: Reader, name: string): Property {
  const type = r.name();
  const size = r.i32();
  const arrayIndex = r.i32();
  const p: Property = { name, type, arrayIndex, propGuid: null, value: { kind: "raw", bytes: "" } };

  switch (type) {
    case "StructProperty":
      p.structType = r.name();
      p.structGuid = r.guid();
      break;
    case "BoolProperty":
      p.value = { kind: "bool", v: r.u8() !== 0 };
      break;
    case "ByteProperty":
    case "EnumProperty":
      p.enumName = r.name();
      break;
    case "ArrayProperty":
    case "SetProperty":
      p.innerType = r.name();
      break;
    case "MapProperty":
      p.keyType = r.name();
      p.valueType = r.name();
      break;
  }
  p.propGuid = readOptGuid(r);

  if (type === "BoolProperty") {
    if (size !== 0) throw new ParseError(`BoolProperty ${name} has nonzero size ${size}`, r.pos);
    return p;
  }

  // Parse the value; if anything goes wrong, or the parse doesn't consume
  // exactly `size` bytes, keep the bytes verbatim so the file still round-trips.
  const start = r.pos;
  const end = start + size;
  if (size < 0 || end > r.length) throw new ParseError(`Property ${name} has bad size ${size}`, start);
  try {
    p.value = readTagValue(r, p, size);
    if (r.pos !== end) throw new ParseError(`Property ${name} consumed ${r.pos - start} of ${size} bytes`, start);
  } catch (e) {
    r.pos = start;
    p.value = { kind: "raw", bytes: bytesToHex(r.raw(size)) };
    if (typeof console !== "undefined") console.warn(`[gvas] kept ${name} (${type}) as raw bytes:`, (e as Error).message);
  }
  return p;
}

function readTagValue(r: Reader, p: Property, size: number): Value {
  switch (p.type) {
    case "StructProperty":
      return { kind: "struct", body: readStructBody(r, p.structType!) };
    case "ByteProperty":
      return p.enumName === "None" ? { kind: "int", v: r.u8() } : { kind: "str", v: r.fstring() };
    case "ArrayProperty":
      return readArray(r, p.innerType!, size);
    case "SetProperty":
      return readSet(r, p.innerType!);
    case "MapProperty":
      return readMap(r, p.keyType!, p.valueType!);
    default:
      return readScalar(r, p.type, "tag");
  }
}

function readScalar(r: Reader, type: string, ctx: Ctx): Value {
  switch (type) {
    case "IntProperty": return { kind: "int", v: r.i32() };
    case "Int8Property": return { kind: "int", v: r.i8() };
    case "Int16Property": return { kind: "int", v: r.i16() };
    case "UInt16Property": return { kind: "int", v: r.u16() };
    case "UInt32Property": return { kind: "int", v: r.u32() };
    case "Int64Property": return { kind: "int64", v: r.i64().toString() };
    case "UInt64Property": return { kind: "int64", v: r.u64().toString() };
    case "FloatProperty": return { kind: "float", v: r.f32() };
    case "DoubleProperty": return { kind: "float", v: r.f64() };
    case "BoolProperty": return { kind: "bool", v: r.u8() !== 0 };
    case "ByteProperty": return { kind: "int", v: r.u8() }; // containers: plain byte
    case "StrProperty":
    case "NameProperty":
    case "ObjectProperty":
    case "ClassProperty":
    case "EnumProperty":
    case "InterfaceProperty":
      return { kind: "str", v: r.fstring() };
    case "SoftObjectProperty":
    case "SoftClassProperty":
      return { kind: "softobj", path: r.fstring(), sub: r.fstring() };
    case "TextProperty":
      return readText(r);
    case "MulticastInlineDelegateProperty":
    case "MulticastSparseDelegateProperty":
    case "MulticastDelegateProperty": {
      const n = r.i32();
      const items = [];
      for (let i = 0; i < n; i++) items.push({ object: r.fstring(), func: r.fstring() });
      return { kind: "delegates", items };
    }
    case "DelegateProperty":
      return { kind: "delegates", items: [{ object: r.fstring(), func: r.fstring() }] };
    default:
      throw new ParseError(`Unsupported ${ctx} value type ${type}`, r.pos);
  }
}

function readText(r: Reader): Value {
  const flags = r.u32();
  const type = r.i8();
  let history: TextHistory;
  if (type === -1) {
    history = { type: -1, invariant: r.u32() ? r.fstring() : undefined };
  } else if (type === 0) {
    history = { type: 0, namespace: r.fstring(), key: r.fstring(), source: r.fstring() };
  } else {
    throw new ParseError(`Unsupported FText history type ${type}`, r.pos);
  }
  return { kind: "text", flags, history };
}

export function readStructBody(r: Reader, structType: string): StructBody {
  if (structType === "Guid") return { kind: "guid", v: r.guid() };
  const layout = NATIVE_STRUCTS[structType];
  if (layout) {
    const fields: NativeField[] = layout.map(([name, t]) => {
      switch (t) {
        case "f32": return { name, t, v: r.f32() };
        case "f64": return { name, t, v: r.f64() };
        case "i32": return { name, t, v: r.i32() };
        case "u8": return { name, t, v: r.u8() };
        case "i64": return { name, t, v: r.i64().toString() };
      }
    });
    return { kind: "native", structType, fields };
  }
  return { kind: "props", props: readPropertyList(r) };
}

/**
 * Struct keys/values inside Maps and Sets don't record their struct type.
 * If the bytes look like a tagged property list we read that, otherwise we
 * assume a GUID (the common case for actor-keyed maps).
 */
function readUntypedStruct(r: Reader): StructBody {
  if (looksLikePropertyList(r)) return { kind: "props", props: readPropertyList(r) };
  return { kind: "guid", v: r.guid() };
}

function looksLikePropertyList(r: Reader): boolean {
  const save = r.pos;
  try {
    const first = r.fstring();
    if (first === null || !/^[\x20-\x7e]+$/.test(first)) return false;
    if (first === "None") return true;
    const type = r.fstring();
    return type !== null && type.endsWith("Property");
  } catch {
    return false;
  } finally {
    r.pos = save;
  }
}

function readContainerValue(r: Reader, type: string): Value {
  if (type === "StructProperty") return { kind: "struct", body: readUntypedStruct(r) };
  return readScalar(r, type, "container");
}

function readArray(r: Reader, inner: string, size: number): Value {
  const start = r.pos;
  const count = r.i32();
  if (inner === "ByteProperty") {
    // Byte arrays are plain bytes when the payload is exactly count bytes.
    if (size - 4 === count) return { kind: "array", items: [], bytes: bytesToHex(r.raw(count)) };
    throw new ParseError("Enum-valued byte array not supported", start);
  }
  if (inner === "StructProperty") {
    const tagName = r.name();
    const tagType = r.name();
    if (tagType !== "StructProperty") throw new ParseError(`Array struct tag has type ${tagType}`, r.pos);
    const tagSize = r.i32();
    const structTag: ArrayStructTag = {
      name: tagName,
      arrayIndex: r.i32(),
      structType: r.name(),
      structGuid: r.guid(),
      propGuid: null,
    };
    structTag.propGuid = readOptGuid(r);
    const bodyStart = r.pos;
    const items: Value[] = [];
    for (let i = 0; i < count; i++) items.push({ kind: "struct", body: readStructBody(r, structTag.structType) });
    if (r.pos - bodyStart !== tagSize) {
      throw new ParseError(`Array struct payload is ${r.pos - bodyStart} bytes, tag says ${tagSize}`, bodyStart);
    }
    return { kind: "array", items, structTag };
  }
  const items: Value[] = [];
  for (let i = 0; i < count; i++) items.push(readScalar(r, inner, "container"));
  return { kind: "array", items };
}

function readSet(r: Reader, inner: string): Value {
  const removed: Value[] = [];
  const nRemoved = r.i32();
  for (let i = 0; i < nRemoved; i++) removed.push(readContainerValue(r, inner));
  const items: Value[] = [];
  const n = r.i32();
  for (let i = 0; i < n; i++) items.push(readContainerValue(r, inner));
  return { kind: "set", removed, items };
}

function readMap(r: Reader, keyType: string, valueType: string): Value {
  const removed: Value[] = [];
  const nRemoved = r.i32();
  for (let i = 0; i < nRemoved; i++) removed.push(readContainerValue(r, keyType));
  const entries: { key: Value; value: Value }[] = [];
  const n = r.i32();
  for (let i = 0; i < n; i++) {
    const key = readContainerValue(r, keyType);
    const value = readContainerValue(r, valueType);
    entries.push({ key, value });
  }
  return { kind: "map", removed, entries };
}
