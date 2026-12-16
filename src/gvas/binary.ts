/** Little-endian binary reader/writer with Unreal FString support. */

export class ParseError extends Error {
  offset: number;
  constructor(message: string, offset: number) {
    super(`${message} (at offset 0x${offset.toString(16)})`);
    this.offset = offset;
  }
}

export class Reader {
  private view: DataView;
  bytes: Uint8Array;
  pos = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.length;
  }

  get remaining(): number {
    return this.bytes.length - this.pos;
  }

  private need(n: number): void {
    if (n < 0 || this.pos + n > this.bytes.length) {
      throw new ParseError(`Unexpected end of data (wanted ${n} bytes)`, this.pos);
    }
  }

  u8(): number { this.need(1); return this.view.getUint8(this.pos++); }
  i8(): number { this.need(1); return this.view.getInt8(this.pos++); }
  u16(): number { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16(): number { this.need(2); const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  u32(): number { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i32(): number { this.need(4); const v = this.view.getInt32(this.pos, true); this.pos += 4; return v; }
  i64(): bigint { this.need(8); const v = this.view.getBigInt64(this.pos, true); this.pos += 8; return v; }
  u64(): bigint { this.need(8); const v = this.view.getBigUint64(this.pos, true); this.pos += 8; return v; }
  f32(): number { this.need(4); const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v; }
  f64(): number { this.need(8); const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v; }

  raw(n: number): Uint8Array {
    this.need(n);
    const out = this.bytes.slice(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  peekI32(at = this.pos): number | null {
    if (at + 4 > this.bytes.length) return null;
    return this.view.getInt32(at, true);
  }

  guid(): string {
    return bytesToHex(this.raw(16));
  }

  /**
   * Unreal FString. Length counts the null terminator; negative means UTF-16.
   * A length of 0 is a null string, which we model as `null` so it round-trips
   * distinctly from "" (length 1, just the terminator).
   */
  fstring(): string | null {
    const start = this.pos;
    const len = this.i32();
    if (len === 0) return null;
    if (len > 0) {
      if (len > 1 << 24) throw new ParseError(`Implausible string length ${len}`, start);
      const b = this.raw(len);
      if (b[len - 1] !== 0) throw new ParseError("String missing null terminator", start);
      let s = "";
      for (let i = 0; i < len - 1; i++) s += String.fromCharCode(b[i]);
      return s;
    }
    const n = -len;
    if (n > 1 << 24) throw new ParseError(`Implausible string length ${len}`, start);
    this.need(n * 2);
    let s = "";
    for (let i = 0; i < n - 1; i++) s += String.fromCharCode(this.view.getUint16(this.pos + i * 2, true));
    if (this.view.getUint16(this.pos + (n - 1) * 2, true) !== 0) {
      throw new ParseError("UTF-16 string missing null terminator", start);
    }
    this.pos += n * 2;
    return s;
  }

  /** FString that must be present (property names, type names). */
  name(): string {
    const at = this.pos;
    const s = this.fstring();
    if (s === null) throw new ParseError("Expected a name, got a null string", at);
    return s;
  }
}

export function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}
