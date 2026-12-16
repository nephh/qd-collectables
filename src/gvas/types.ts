/**
 * In-memory model of an Unreal Engine 4 GVAS save file.
 *
 * Everything here is plain JSON-compatible data (64-bit ints are decimal
 * strings, raw bytes are hex strings) so a save can be dumped to JSON,
 * inspected, and edited without losing information.
 */

export interface SaveFile {
  header: SaveHeader;
  properties: Property[];
  /** Bytes after the terminating "None" (usually 4 zero bytes). Hex. */
  trailer: string;
}

export interface SaveHeader {
  saveGameVersion: number;
  packageVersion: number;
  /** Only present when saveGameVersion >= 3 (UE5). */
  packageVersionUE5?: number;
  engine: { major: number; minor: number; patch: number; changelist: number; branch: string | null };
  customVersionFormat: number;
  customVersions: { guid: string; version: number }[];
  saveGameClass: string | null;
}

/** A tagged property, as it appears at the top level or inside a struct. */
export interface Property {
  name: string;
  type: string;
  arrayIndex: number;
  /** Optional property GUID from the tag (rare). Hex. */
  propGuid: string | null;
  // ---- tag extras, depending on `type` ----
  structType?: string;
  structGuid?: string;
  enumName?: string;
  innerType?: string;
  keyType?: string;
  valueType?: string;
  value: Value;
}

export type Value =
  | { kind: "int"; v: number }            // Int8/16/32, UInt16/32 (width from context type)
  | { kind: "int64"; v: string }          // Int64/UInt64 as decimal string
  | { kind: "float"; v: number }          // Float/Double
  | { kind: "bool"; v: boolean }
  | { kind: "str"; v: string | null }     // Str, Name, Object, Enum, ByteProperty-as-enum
  | { kind: "softobj"; path: string | null; sub: string | null }
  | { kind: "text"; flags: number; history: TextHistory }
  | { kind: "delegates"; items: { object: string | null; func: string | null }[] }
  | { kind: "struct"; body: StructBody }
  | { kind: "array"; items: Value[]; structTag?: ArrayStructTag; bytes?: string }
  | { kind: "set"; removed: Value[]; items: Value[] }
  | { kind: "map"; removed: Value[]; entries: { key: Value; value: Value }[] }
  /** Bytes we couldn't (or chose not to) interpret. Round-trips verbatim. Hex. */
  | { kind: "raw"; bytes: string };

export type TextHistory =
  | { type: -1; invariant: string | null | undefined }      // None; undefined = no invariant string
  | { type: 0; namespace: string | null; key: string | null; source: string | null };

export interface ArrayStructTag {
  name: string;
  arrayIndex: number;
  structType: string;
  structGuid: string;
  propGuid: string | null;
}

export type StructBody =
  /** Generic struct: a list of tagged properties terminated by "None". */
  | { kind: "props"; props: Property[] }
  /** A 16-byte GUID. */
  | { kind: "guid"; v: string }
  /** A fixed-layout engine struct (Vector, Rotator, Color, ...). */
  | { kind: "native"; structType: string; fields: NativeField[] };

export type NativeFieldType = "f32" | "f64" | "i32" | "u8" | "i64";
export interface NativeField {
  name: string;
  t: NativeFieldType;
  v: number | string; // i64 as string
}

/** Field layouts of engine structs that are serialized natively (no tags). */
export const NATIVE_STRUCTS: Record<string, [string, NativeFieldType][]> = {
  Vector: [["X", "f32"], ["Y", "f32"], ["Z", "f32"]],
  Vector2D: [["X", "f32"], ["Y", "f32"]],
  Vector4: [["X", "f32"], ["Y", "f32"], ["Z", "f32"], ["W", "f32"]],
  Rotator: [["Pitch", "f32"], ["Yaw", "f32"], ["Roll", "f32"]],
  Quat: [["X", "f32"], ["Y", "f32"], ["Z", "f32"], ["W", "f32"]],
  LinearColor: [["R", "f32"], ["G", "f32"], ["B", "f32"], ["A", "f32"]],
  Color: [["B", "u8"], ["G", "u8"], ["R", "u8"], ["A", "u8"]],
  IntPoint: [["X", "i32"], ["Y", "i32"]],
  IntVector: [["X", "i32"], ["Y", "i32"], ["Z", "i32"]],
  DateTime: [["Ticks", "i64"]],
  Timespan: [["Ticks", "i64"]],
  FrameNumber: [["Value", "i32"]],
  Box: [["MinX", "f32"], ["MinY", "f32"], ["MinZ", "f32"], ["MaxX", "f32"], ["MaxY", "f32"], ["MaxZ", "f32"], ["IsValid", "u8"]],
  Box2D: [["MinX", "f32"], ["MinY", "f32"], ["MaxX", "f32"], ["MaxY", "f32"], ["IsValid", "u8"]],
};
