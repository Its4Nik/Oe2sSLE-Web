// Binary reader / writer helpers for little-endian primitive types.
// Used by the e2sSample.all parser.

export class BinaryReader {
  view: DataView;
  bytes: Uint8Array;
  offset: number;

  constructor(buffer: ArrayBuffer | Uint8Array, offset = 0) {
    if (buffer instanceof Uint8Array) {
      this.bytes = buffer;
      this.view = new DataView(
        buffer.buffer,
        buffer.byteOffset,
        buffer.byteLength,
      );
    } else {
      this.bytes = new Uint8Array(buffer);
      this.view = new DataView(buffer);
    }
    this.offset = offset;
  }

  seek(o: number) {
    this.offset = o;
  }
  tell() {
    return this.offset;
  }
  remaining() {
    return this.bytes.length - this.offset;
  }
  eof() {
    return this.offset >= this.bytes.length;
  }

  readBytes(n: number): Uint8Array {
    if (this.offset + n > this.bytes.length)
      throw new Error(
        `Unexpected EOF reading ${n} bytes at offset ${this.offset}`,
      );
    const out = this.bytes.subarray(this.offset, this.offset + n);
    this.offset += n;
    return out;
  }

  readU8(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }
  readI8(): number {
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }
  readU16(): number {
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }
  readI16(): number {
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }
  readU32(): number {
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }
  readI32(): number {
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }
  readBool(): boolean {
    return this.readU8() !== 0;
  }
  readAscii(n: number): string {
    const b = this.readBytes(n);
    let s = "";
    for (let i = 0; i < b.length; i++) {
      const c = b[i];
      if (c === 0) break;
      // The electribe allows a limited character set; we decode byte-for-byte
      // and let higher layers validate.
      s += String.fromCharCode(c);
    }
    return s;
  }
}

export class BinaryWriter {
  bytes: Uint8Array;
  view: DataView;
  offset: number;

  constructor(size: number) {
    this.bytes = new Uint8Array(size);
    this.view = new DataView(this.bytes.buffer);
    this.offset = 0;
  }

  seek(o: number) {
    this.offset = o;
  }
  tell() {
    return this.offset;
  }
  capacity() {
    return this.bytes.length;
  }
  remaining() {
    return this.bytes.length - this.offset;
  }

  ensure(n: number) {
    if (this.offset + n > this.bytes.length) {
      const grown = new Uint8Array(
        Math.max(this.bytes.length * 2, this.bytes.length + n, 1024),
      );
      grown.set(this.bytes);
      this.bytes = grown;
      this.view = new DataView(this.bytes.buffer);
    }
  }

  writeBytes(b: Uint8Array | number[]) {
    const arr = b instanceof Uint8Array ? b : new Uint8Array(b);
    this.ensure(arr.length);
    this.bytes.set(arr, this.offset);
    this.offset += arr.length;
  }
  writeU8(v: number) {
    this.ensure(1);
    this.view.setUint8(this.offset, v & 0xff);
    this.offset += 1;
  }
  writeI8(v: number) {
    this.ensure(1);
    this.view.setInt8(this.offset, v);
    this.offset += 1;
  }
  writeU16(v: number) {
    this.ensure(2);
    this.view.setUint16(this.offset, v & 0xffff, true);
    this.offset += 2;
  }
  writeI16(v: number) {
    this.ensure(2);
    this.view.setInt16(this.offset, v, true);
    this.offset += 2;
  }
  writeU32(v: number) {
    this.ensure(4);
    this.view.setUint32(this.offset, v >>> 0, true);
    this.offset += 4;
  }
  writeI32(v: number) {
    this.ensure(4);
    this.view.setInt32(this.offset, v, true);
    this.offset += 4;
  }
  writeBool(v: boolean) {
    this.writeU8(v ? 1 : 0);
  }
  writeAscii(s: string, n: number) {
    this.ensure(n);
    for (let i = 0; i < n; i++) {
      this.bytes[this.offset + i] = i < s.length ? s.charCodeAt(i) & 0xff : 0;
    }
    this.offset += n;
  }
  writeZeros(n: number) {
    this.ensure(n);
    for (let i = 0; i < n; i++) this.bytes[this.offset + i] = 0;
    this.offset += n;
  }

  toUint8Array(): Uint8Array {
    return this.bytes.subarray(0, this.offset);
  }
  toBuffer(): ArrayBuffer {
    return this.bytes.subarray(0, this.offset).slice().buffer;
  }
}

// Convert a Uint8Array to an ArrayBuffer (slice to avoid shared-view pitfalls).
export function toArrayBuffer(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(
    u.byteOffset,
    u.byteOffset + u.byteLength,
  ) as ArrayBuffer;
}

// Read a 4-char ASCII chunk ID
export function readChunkId(r: BinaryReader): string {
  const b = r.readBytes(4);
  let s = "";
  for (let i = 0; i < 4; i++) s += String.fromCharCode(b[i]);
  return s;
}

export function writeChunkId(w: BinaryWriter, id: string) {
  if (id.length !== 4) throw new Error(`Chunk id must be 4 chars: "${id}"`);
  for (let i = 0; i < 4; i++) w.writeU8(id.charCodeAt(i));
}
