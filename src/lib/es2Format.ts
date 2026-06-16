// Core e2sSample.all parser and serializer.
// Direct port of the Python Oe2sSLE logic, adapted to TypeScript / ArrayBuffer.

import {
  ALL_FILE_ADDR_COUNT,
  ALL_FILE_FIRST_RIFF_ADDR,
  ALL_FILE_HEADER_SIZE,
  ALL_FILE_MAGIC_BYTES,
  ESLI_16_22_UFIX,
  ESLI_27_UFIX,
  ESLI_35_3C_UFIX,
  ESLI_43_48_UFIX,
  ESLI_4C_UFIX,
  ESLI_DATA_SIZE,
  ESLI_USE_CHAN0_UFIX,
  E2sSample,
  E2sSampleAll,
  EsliData,
  FACTORY_IMPORT_NUMS,
  MAX_SLICES,
  MAX_SLICE_STEPS,
  SliceData,
  WavFmt,
} from "../types";
import {
  BinaryReader,
  BinaryWriter,
  readChunkId,
  writeChunkId,
} from "./binary";

// ─────────────────────────────────────────────────────────────────────────────
// esli chunk (1172 bytes) — KORG Electribe Sampler sample metadata
// ─────────────────────────────────────────────────────────────────────────────

export function parseEsli(buf: Uint8Array): EsliData {
  if (buf.length < ESLI_DATA_SIZE)
    throw new Error(`esli chunk too small: ${buf.length} < ${ESLI_DATA_SIZE}`);
  // Preserve a copy of the raw bytes so unknown fields survive round-tripping.
  const raw = buf.slice(0, ESLI_DATA_SIZE);
  const r = new BinaryReader(raw);

  const osc0Index = r.readU16();
  const oscName = r.readAscii(16);
  const oscCategory = r.readU16();
  const oscImportNum = r.readU16();
  r.readBytes(12); // _16_22_UFix (fixed)
  const playLogPeriod = r.readU16();
  const playVolume = r.readU16();
  r.readBytes(1); // _26_UVar
  r.readBytes(1); // _27_UFix
  const oscStartPointAddress = r.readU32();
  const oscLoopStartPointOffset = r.readU32();
  const oscEndPointOffset = r.readU32();
  const oscOneShot = r.readBool();
  r.readBytes(7); // _35_3C_UFix
  const wavDataSize = r.readU32();
  r.readBytes(1); // useChan0_UFix
  const useChan1 = r.readBool();
  const playLevel12dB = r.readBool();
  r.readBytes(5); // _43_48_UFix
  const samplingFreq = r.readU32();
  r.readBytes(1); // _4C_UFix
  const sampleTune = r.readI8();
  const osc0Index1 = r.readU16();

  const slices: SliceData[] = [];
  for (let i = 0; i < MAX_SLICES; i++) {
    const start = r.readI32();
    const length = r.readU32();
    const attackLength = r.readU32();
    const amplitude = r.readU32();
    slices.push({ start, length, attackLength, amplitude });
  }

  const sliceSteps: number[] = [];
  for (let i = 0; i < MAX_SLICE_STEPS; i++) sliceSteps.push(r.readI8());

  const slicingNumSteps = r.readU8();
  const slicingBeat = r.readU8();
  const slicesNumActiveSteps = r.readU8();
  r.readBytes(1); // _493_UVar

  return {
    osc0Index,
    oscName,
    oscCategory,
    oscImportNum,
    playLogPeriod,
    playVolume,
    oscStartPointAddress,
    oscLoopStartPointOffset,
    oscEndPointOffset,
    oscOneShot,
    wavDataSize,
    useChan1,
    playLevel12dB,
    samplingFreq,
    sampleTune,
    osc0Index1,
    slices,
    sliceSteps,
    slicingNumSteps,
    slicingBeat,
    slicesNumActiveSteps,
    raw,
  };
}

export function serializeEsli(esli: EsliData): Uint8Array {
  // Always rebuild the raw buffer from scratch to keep unknown fields at
  // their canonical fixed values, mirroring the Python `reset()` behavior
  // while preserving the user-edited known fields.
  const w = new BinaryWriter(ESLI_DATA_SIZE);
  w.writeU16(esli.osc0Index & 0xffff);
  w.writeAscii(esli.oscName, 16);
  w.writeU16(esli.oscCategory & 0xffff);
  w.writeU16(esli.oscImportNum & 0xffff);
  w.writeBytes(ESLI_16_22_UFIX);
  w.writeU16(esli.playLogPeriod & 0xffff);
  w.writeU16(esli.playVolume & 0xffff);
  w.writeU8(0x00); // _26_UVar
  w.writeU8(ESLI_27_UFIX);
  w.writeU32(esli.oscStartPointAddress >>> 0);
  w.writeU32(esli.oscLoopStartPointOffset >>> 0);
  w.writeU32(esli.oscEndPointOffset >>> 0);
  w.writeBool(esli.oscOneShot);
  w.writeBytes(ESLI_35_3C_UFIX);
  w.writeU32(esli.wavDataSize >>> 0);
  w.writeU8(ESLI_USE_CHAN0_UFIX);
  w.writeBool(esli.useChan1);
  w.writeBool(esli.playLevel12dB);
  w.writeBytes(ESLI_43_48_UFIX);
  w.writeU32(esli.samplingFreq >>> 0);
  w.writeU8(ESLI_4C_UFIX);
  w.writeI8(esli.sampleTune);
  w.writeU16(esli.osc0Index1 & 0xffff);

  // 64 slices × (int32, uint32, uint32, uint32) = 64 × 16 = 1024 bytes
  for (let i = 0; i < MAX_SLICES; i++) {
    const s = esli.slices[i] ?? {
      start: 0,
      length: 0,
      attackLength: 0,
      amplitude: 0,
    };
    w.writeI32(s.start | 0);
    w.writeU32(s.length >>> 0);
    w.writeU32(s.attackLength >>> 0);
    w.writeU32(s.amplitude >>> 0);
  }
  // 64 signed bytes for slice steps
  for (let i = 0; i < MAX_SLICE_STEPS; i++) {
    w.writeI8(esli.sliceSteps[i] ?? 0);
  }
  w.writeU8(esli.slicingNumSteps & 0xff);
  w.writeU8(esli.slicingBeat & 0xff);
  w.writeU8(esli.slicesNumActiveSteps & 0xff);
  w.writeU8(0x00); // _493_UVar

  if (w.tell() !== ESLI_DATA_SIZE) {
    throw new Error(
      `esli serialization size mismatch: ${w.tell()} != ${ESLI_DATA_SIZE}`,
    );
  }
  return w.toUint8Array();
}

export function makeEmptyEsli(): EsliData {
  return {
    osc0Index: 0,
    oscName: "",
    oscCategory: 17, // USER
    oscImportNum: 550,
    playLogPeriod: 0,
    playVolume: 65535,
    oscStartPointAddress: 0,
    oscLoopStartPointOffset: 0,
    oscEndPointOffset: 0,
    oscOneShot: true,
    wavDataSize: 0,
    useChan1: false,
    playLevel12dB: false,
    samplingFreq: 44100,
    sampleTune: 0,
    osc0Index1: 0,
    slices: Array.from({ length: MAX_SLICES }, () => ({
      start: 0,
      length: 0,
      attackLength: 0,
      amplitude: 0,
    })),
    sliceSteps: Array.from({ length: MAX_SLICE_STEPS }, () => 0),
    slicingNumSteps: 0,
    slicingBeat: 0,
    slicesNumActiveSteps: 0,
    raw: new Uint8Array(ESLI_DATA_SIZE),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE fmt  chunk
// ─────────────────────────────────────────────────────────────────────────────

export function parseFmt(buf: Uint8Array): WavFmt {
  if (buf.length < 16) throw new Error(`fmt chunk too small: ${buf.length}`);
  const r = new BinaryReader(buf);
  const formatTag = r.readU16();
  const channels = r.readU16();
  const samplesPerSec = r.readU32();
  const avgBytesPerSec = r.readU32();
  const blockAlign = r.readU16();
  let bitPerSample = 0;
  let otherFieldsRaw: Uint8Array | null = null;
  if (formatTag === 1) {
    bitPerSample = r.readU16();
    if (r.remaining() > 0) otherFieldsRaw = r.readBytes(r.remaining()).slice();
  } else {
    // non-PCM: leave bitPerSample 0, stash the rest
    otherFieldsRaw = r.readBytes(r.remaining()).slice();
  }
  return {
    formatTag,
    channels,
    samplesPerSec,
    avgBytesPerSec,
    blockAlign,
    bitPerSample,
    otherFieldsRaw,
  };
}

export function serializeFmt(fmt: WavFmt): Uint8Array {
  const w = new BinaryWriter(16 + (fmt.otherFieldsRaw?.length ?? 0));
  w.writeU16(fmt.formatTag & 0xffff);
  w.writeU16(fmt.channels & 0xffff);
  w.writeU32(fmt.samplesPerSec >>> 0);
  w.writeU32(fmt.avgBytesPerSec >>> 0);
  w.writeU16(fmt.blockAlign & 0xffff);
  if (fmt.formatTag === 1) w.writeU16(fmt.bitPerSample & 0xffff);
  if (fmt.otherFieldsRaw) w.writeBytes(fmt.otherFieldsRaw);
  return w.toUint8Array();
}

// ─────────────────────────────────────────────────────────────────────────────
// RIFF/WAVE chunk walker
// ─────────────────────────────────────────────────────────────────────────────

interface RawChunk {
  id: string;
  size: number;
  data: Uint8Array;
  // start of body inside the original buffer (for diagnostics)
  bodyOffset: number;
}

function walkChunks(reader: BinaryReader, endOffset: number): RawChunk[] {
  const out: RawChunk[] = [];
  while (reader.offset < endOffset) {
    if (endOffset - reader.offset < 8) break; // not enough for header
    const id = readChunkId(reader);
    const size = reader.readU32();
    const bodyOffset = reader.offset;
    if (reader.offset + size > endOffset) {
      // truncated
      out.push({
        id,
        size,
        data: reader.bytes.subarray(reader.offset, endOffset),
        bodyOffset,
      });
      reader.offset = endOffset;
      break;
    }
    const data = reader.bytes.subarray(reader.offset, reader.offset + size);
    reader.offset += size;
    if (size & 1) reader.offset += 1; // word-align
    out.push({ id, size, data, bodyOffset });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Single sample (RIFF WAVE with korg/esli)
// ─────────────────────────────────────────────────────────────────────────────

export function parseSample(buf: Uint8Array, sourceAddress = 0): E2sSample {
  const r = new BinaryReader(buf);
  if (r.remaining() < 12) throw new Error("RIFF header too small");
  const riffId = readChunkId(r);
  if (riffId !== "RIFF") throw new Error(`Expected 'RIFF', got '${riffId}'`);
  const riffSize = r.readU32();
  const waveId = readChunkId(r);
  if (waveId !== "WAVE") throw new Error(`Expected 'WAVE', got '${waveId}'`);

  const endOffset = Math.min(buf.length, 12 + riffSize - 4 + 4); // -4 (form type) +4 (header) ... we already consumed 12 bytes
  // Actually: total RIFF = 8 (id+size) + riffSize. We've consumed 12 bytes.
  // So body ends at 8 + riffSize.
  const realEnd = Math.min(buf.length, 8 + riffSize);
  const chunks = walkChunks(r, realEnd);

  const fmtChunk = chunks.find((c) => c.id === "fmt ");
  if (!fmtChunk) throw new Error("Missing 'fmt ' chunk");
  const fmt = parseFmt(fmtChunk.data);

  const dataChunk = chunks.find((c) => c.id === "data");
  if (!dataChunk) throw new Error("Missing 'data' chunk");
  const data = dataChunk.data.slice();

  const korgChunk = chunks.find((c) => c.id === "korg");
  let esli: EsliData = makeEmptyEsli();
  if (korgChunk) {
    // korg chunk is itself a chunk list containing an esli chunk
    const kr = new BinaryReader(korgChunk.data);
    const korgChunks = walkChunks(kr, korgChunk.data.length);
    const esliChunk = korgChunks.find((c) => c.id === "esli");
    if (esliChunk) {
      esli = parseEsli(esliChunk.data);
    }
  }

  const smpl = chunks.find((c) => c.id === "smpl")?.data.slice() ?? null;
  const cue = chunks.find((c) => c.id === "cue ")?.data.slice() ?? null;
  const extraChunks = chunks
    .filter(
      (c) =>
        c.id !== "fmt " &&
        c.id !== "data" &&
        c.id !== "korg" &&
        c.id !== "smpl" &&
        c.id !== "cue ",
    )
    .map((c) => ({ id: c.id, data: c.data.slice() }));

  return {
    fmt,
    data,
    esli,
    smpl,
    cue,
    extraChunks,
    sourceAddress,
    parseError: null,
  };
}

// Serializes a single sample into a clean RIFF WAVE byte buffer.
// Mirrors the Python `get_clean_copy()` + `write()` logic:
// only fmt, data, and korg/esli chunks are written (smpl/cue are export-only).
export function serializeSample(sample: E2sSample): Uint8Array {
  // Build bodies first so we know the size.
  const fmtBody = serializeFmt(sample.fmt);
  const dataBody = sample.data;
  const esliBody = serializeEsli(sample.esli);
  // korg chunk body = esli chunk header (8) + esli body
  const korgBodySize = 8 + esliBody.length;
  const korgBody = new Uint8Array(korgBodySize);
  {
    const w = new BinaryWriter(korgBodySize);
    writeChunkId(w, "esli");
    w.writeU32(esliBody.length);
    w.writeBytes(esliBody);
    korgBody.set(w.toUint8Array());
  }

  // Compute chunk sizes (with padding for odd-sized bodies)
  const padded = (n: number) => n + (n & 1);
  const fmtChunkSize = 8 + padded(fmtBody.length);
  const dataChunkSize = 8 + padded(dataBody.length);
  const korgChunkSize = 8 + padded(korgBody.length);

  // RIFF form: 'RIFF' + size + 'WAVE' + chunks
  const riffBodySize = 4 + fmtChunkSize + dataChunkSize + korgChunkSize;
  const totalSize = 8 + riffBodySize;

  const out = new BinaryWriter(totalSize);
  writeChunkId(out, "RIFF");
  out.writeU32(riffBodySize);
  writeChunkId(out, "WAVE");

  // fmt  chunk
  writeChunkId(out, "fmt ");
  out.writeU32(fmtBody.length);
  out.writeBytes(fmtBody);
  if (fmtBody.length & 1) out.writeU8(0);

  // data chunk
  writeChunkId(out, "data");
  out.writeU32(dataBody.length);
  out.writeBytes(dataBody);
  if (dataBody.length & 1) out.writeU8(0);

  // korg chunk
  writeChunkId(out, "korg");
  out.writeU32(korgBody.length);
  out.writeBytes(korgBody);
  if (korgBody.length & 1) out.writeU8(0);

  return out.toUint8Array();
}

// Serializes a sample for WAV export, optionally including smpl/cue chunks.
export function serializeSampleAsWav(
  sample: E2sSample,
  opts: { exportSmpl: boolean; exportCue: boolean },
): Uint8Array {
  // First get the clean copy
  const clean = serializeSample(sample);
  // Reparse to extract just fmt/data/korg, then optionally append smpl/cue
  const reparsed = parseSample(clean);

  const fmtBody = serializeFmt(reparsed.fmt);
  const dataBody = reparsed.data;
  const esliBody = serializeEsli(reparsed.esli);
  const korgBody = new Uint8Array(8 + esliBody.length);
  {
    const w = new BinaryWriter(8 + esliBody.length);
    writeChunkId(w, "esli");
    w.writeU32(esliBody.length);
    w.writeBytes(esliBody);
    korgBody.set(w.toUint8Array());
  }

  const padded = (n: number) => n + (n & 1);
  const parts: { id: string; body: Uint8Array }[] = [
    { id: "fmt ", body: fmtBody },
    { id: "data", body: dataBody },
    { id: "korg", body: korgBody },
  ];

  // Optional smpl chunk
  if (
    opts.exportSmpl &&
    reparsed.esli.oscLoopStartPointOffset < reparsed.esli.oscEndPointOffset
  ) {
    const smplBody = buildSmplBody(reparsed);
    parts.push({ id: "smpl", body: smplBody });
  }
  // Optional cue chunk
  if (opts.exportCue) {
    const cueBody = buildCueBody(reparsed);
    if (cueBody) parts.push({ id: "cue ", body: cueBody });
  }

  let riffBodySize = 4; // 'WAVE'
  for (const p of parts) riffBodySize += 8 + padded(p.body.length);

  const out = new BinaryWriter(8 + riffBodySize);
  writeChunkId(out, "RIFF");
  out.writeU32(riffBodySize);
  writeChunkId(out, "WAVE");
  for (const p of parts) {
    writeChunkId(out, p.id);
    out.writeU32(p.body.length);
    out.writeBytes(p.body);
    if (p.body.length & 1) out.writeU8(0);
  }
  return out.toUint8Array();
}

function buildSmplBody(sample: E2sSample): Uint8Array {
  const esli = sample.esli;
  const fmt = sample.fmt;
  const samplePeriod = Math.round(
    1_000_000_000 / Math.max(1, esli.samplingFreq),
  );
  const loopStart =
    ((esli.oscStartPointAddress + esli.oscLoopStartPointOffset) /
      Math.max(1, fmt.blockAlign)) |
    0;
  const loopEnd =
    ((esli.oscStartPointAddress + esli.oscEndPointOffset) /
      Math.max(1, fmt.blockAlign)) |
    0;
  // 9 uint32 header + 1 loop × 6 uint32
  const w = new BinaryWriter(36 + 24);
  w.writeU32(0); // manufacturer
  w.writeU32(0); // product
  w.writeU32(samplePeriod >>> 0);
  w.writeU32(60); // MIDIUnityNote
  w.writeU32(0); // MIDIPitchFraction
  w.writeU32(0); // SMPTEFormat
  w.writeU32(0); // SMPTEOffset
  w.writeU32(1); // numSampleLoops
  w.writeU32(0); // numAdditionalBytes
  // loop data
  w.writeU32(0); // identifier
  w.writeU32(0); // type (forward)
  w.writeU32(loopStart >>> 0);
  w.writeU32(loopEnd >>> 0);
  w.writeU32(0); // fraction
  w.writeU32(0); // playCount (0 = infinite)
  return w.toUint8Array();
}

function buildCueBody(sample: E2sSample): Uint8Array | null {
  const esli = sample.esli;
  const fmt = sample.fmt;
  const numSamples = (sample.data.length / Math.max(1, fmt.blockAlign)) | 0;
  const startSample =
    (esli.oscStartPointAddress / Math.max(1, fmt.blockAlign)) | 0;
  const slices = [];
  const seen = new Set<number>();
  for (const s of esli.slices) {
    if (!s.length) continue;
    if (s.start >= numSamples) continue;
    if (seen.has(s.start)) continue;
    seen.add(s.start);
    slices.push(s);
  }
  if (!slices.length) return null;
  const w = new BinaryWriter(4 + slices.length * 24);
  w.writeU32(slices.length);
  let uid = 0;
  for (const s of slices) {
    w.writeU32(uid++); // identifier
    w.writeU32((s.start + startSample) >>> 0); // position
    writeChunkId(w, "data");
    w.writeU32(0); // chunkStart
    w.writeU32(0); // blockStart
    w.writeU32((s.start + startSample) >>> 0); // sampleOffset
  }
  return w.toUint8Array();
}

// ─────────────────────────────────────────────────────────────────────────────
// .all file top-level
// ─────────────────────────────────────────────────────────────────────────────

export function parseAllFile(buf: Uint8Array): E2sSampleAll {
  if (buf.length < ALL_FILE_HEADER_SIZE) {
    throw new Error(
      `File too small to be an e2sSample.all file (${buf.length} bytes)`,
    );
  }
  // Verify magic
  for (let i = 0; i < ALL_FILE_MAGIC_BYTES.length; i++) {
    if (buf[i] !== ALL_FILE_MAGIC_BYTES[i]) {
      throw new Error(
        `Invalid e2sSample.all magic header. Got: ${formatBytesForError(buf, 0, 16)}`,
      );
    }
  }
  const r = new BinaryReader(buf, ALL_FILE_MAGIC_BYTES.length);
  const addresses: number[] = [];
  for (let i = 0; i < ALL_FILE_ADDR_COUNT; i++) addresses.push(r.readU32());

  const samples: E2sSample[] = [];
  let loadErrors = 0;
  for (let i = 0; i < addresses.length; i++) {
    const addr = addresses[i];
    if (addr === 0) continue;
    if (addr >= buf.length) {
      loadErrors++;
      continue;
    }
    try {
      // Each sample is a complete RIFF WAVE structure starting at addr.
      const sampleBuf = buf.subarray(addr);
      const sample = parseSample(sampleBuf, addr);
      samples.push(sample);
    } catch (e) {
      loadErrors++;
      // Push a stub so the user sees something
      samples.push({
        fmt: {
          formatTag: 1,
          channels: 1,
          samplesPerSec: 44100,
          avgBytesPerSec: 88200,
          blockAlign: 2,
          bitPerSample: 16,
          otherFieldsRaw: null,
        },
        data: new Uint8Array(0),
        esli: makeEmptyEsli(),
        smpl: null,
        cue: null,
        extraChunks: [],
        sourceAddress: addr,
        parseError: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return { samples, loadErrors };
}

function formatBytesForError(
  buf: Uint8Array,
  offset: number,
  len: number,
): string {
  const parts: string[] = [];
  for (let i = 0; i < Math.min(len, buf.length - offset); i++) {
    parts.push(buf[offset + i].toString(16).padStart(2, "0"));
  }
  return parts.join(" ");
}

export function serializeAllFile(lib: E2sSampleAll): Uint8Array {
  // Assign correct OSC_importNum (mirror Python save() behavior)
  for (const s of lib.samples) {
    const idx = s.esli.osc0Index;
    if (idx < 500) {
      // 18..499 maps to FACTORY_IMPORT_NUMS[idx-18]
      const factoryIdx = idx - 18;
      if (factoryIdx >= 0 && factoryIdx < FACTORY_IMPORT_NUMS.length) {
        s.esli.oscImportNum = FACTORY_IMPORT_NUMS[factoryIdx];
      }
    } else {
      s.esli.oscImportNum = 550 + idx - 500;
    }
    // also mirror osc0Index1
    s.esli.osc0Index1 = s.esli.osc0Index;
  }

  // Build address table — entries are keyed by esli.osc0Index
  // (which represents 0-indexed sample number, range 0..1019)
  const entries: { addr: number; sample: E2sSample | null }[] = Array.from(
    { length: ALL_FILE_ADDR_COUNT },
    () => ({
      addr: 0,
      sample: null,
    }),
  );
  let nextAddr = ALL_FILE_FIRST_RIFF_ADDR;
  for (const s of lib.samples) {
    const idx = s.esli.osc0Index;
    if (idx < 0 || idx >= ALL_FILE_ADDR_COUNT) {
      throw new Error(
        `Sample OSC index out of range: ${idx} (must be 0..${ALL_FILE_ADDR_COUNT - 1})`,
      );
    }
    if (entries[idx].sample) {
      // duplicate — keep first, drop the rest (mirrors Python warning)
      console.warn(
        `Multiple samples with same OSC number ${idx + 1}, duplicates lost`,
      );
      continue;
    }
    const serialized = serializeSample(s);
    entries[idx] = { addr: nextAddr, sample: s };
    nextAddr += serialized.length;
  }

  // Now write out: header + addresses + serialized samples (with zero padding between)
  const out = new BinaryWriter(Math.max(ALL_FILE_HEADER_SIZE, nextAddr));
  out.writeBytes(ALL_FILE_MAGIC_BYTES);
  for (const e of entries) out.writeU32(e.addr);
  if (out.tell() !== ALL_FILE_HEADER_SIZE) {
    throw new Error("Header size mismatch");
  }
  for (const e of entries) {
    if (!e.sample) continue;
    const serialized = serializeSample(e.sample);
    const diff = e.addr - out.tell();
    if (diff > 0) out.writeZeros(diff);
    if (diff < 0) throw new Error("Address overlap detected");
    out.writeBytes(serialized);
  }
  return out.toUint8Array();
}

// Build a fresh empty .all file (header + 1020 zero addresses).
export function serializeEmptyAllFile(): Uint8Array {
  const out = new BinaryWriter(ALL_FILE_HEADER_SIZE);
  out.writeBytes(ALL_FILE_MAGIC_BYTES);
  for (let i = 0; i < ALL_FILE_ADDR_COUNT; i++) out.writeU32(0);
  return out.toUint8Array();
}
