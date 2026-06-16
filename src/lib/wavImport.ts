// WAV import — turns an external .wav file into an e2s_sample with esli metadata.
// Ported from Python e2s_sample_import.py + wav_tools.py.

import {
  DEFAULT_IMPORT_OPTIONS,
  E2sSample,
  EsliData,
  ImportOptions,
  MAX_SLICES,
  NUM_TO_OSC_CATEGORY,
  OSC_CATEGORY_TO_NUM,
  SliceData,
  WavFmt,
} from "../types";
import {
  BinaryReader,
  BinaryWriter,
  readChunkId,
  writeChunkId,
} from "./binary";
import {
  makeEmptyEsli,
  parseFmt,
  parseSample,
  serializeEsli,
  serializeFmt,
} from "./es2Format";

// ─────────────────────────────────────────────────────────────────────────────
// WAV file parsing
// ─────────────────────────────────────────────────────────────────────────────

interface WavFile {
  fmt: WavFmt;
  data: Uint8Array;
  smplBody: Uint8Array | null;
  cueBody: Uint8Array | null;
}

function parseWav(buf: Uint8Array): WavFile {
  const r = new BinaryReader(buf);
  const id = readChunkId(r);
  if (id !== "RIFF")
    throw new Error(`Not a WAV file: missing 'RIFF' header (got '${id}')`);
  r.readU32(); // size
  const formType = readChunkId(r);
  if (formType !== "WAVE")
    throw new Error(
      `Not a WAV file: RIFF form type is '${formType}' (expected 'WAVE')`,
    );

  let fmt: WavFmt | null = null;
  let data: Uint8Array = new Uint8Array(0);
  let smplBody: Uint8Array | null = null;
  let cueBody: Uint8Array | null = null;

  while (r.remaining() >= 8) {
    const chunkId = readChunkId(r);
    const chunkSize = r.readU32();
    if (r.remaining() < chunkSize) break;
    const body = r.readBytes(chunkSize);
    if (chunkSize & 1) r.readBytes(1); // word-align
    if (chunkId === "fmt ") fmt = parseFmt(body);
    else if (chunkId === "data") data = body.slice();
    else if (chunkId === "smpl") smplBody = body.slice();
    else if (chunkId === "cue ") cueBody = body.slice();
  }
  if (!fmt) throw new Error("WAV file is missing 'fmt ' chunk");
  return { fmt, data, smplBody, cueBody };
}

// ─────────────────────────────────────────────────────────────────────────────
// Bit-depth conversion (matches Python wav_tools.py)
// ─────────────────────────────────────────────────────────────────────────────

function convert8to16(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) * 256;
    dv.setInt16(i * 2, v, true);
  }
  return out;
}

function convert24to16(data: Uint8Array): Uint8Array {
  const nSamples = Math.floor(data.length / 3);
  const out = new Uint8Array(nSamples * 2);
  for (let i = 0; i < nSamples; i++) {
    // Take the upper 2 bytes (the Python source uses bytes i*3+1 and i*3+2,
    // which means it drops the low byte of the 24-bit sample).
    out[i * 2] = data[i * 3 + 1];
    out[i * 2 + 1] = data[i * 3 + 2];
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Stereo → mono mix
// ─────────────────────────────────────────────────────────────────────────────

// mix: -1 (full L) .. 0 (center) .. 1 (full R)
// weights = ((1-mix)/2, 1-(1-mix)/2) for stereo
export function stereoToMonoBytes(
  data: Uint8Array,
  channels: number,
  mix: number,
): Uint8Array {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const nFrames = Math.floor(data.length / 2 / channels);
  const out = new Uint8Array(nFrames * 2);
  const outDv = new DataView(out.buffer);
  const weights: number[] = [];
  const ws = Math.abs((1 - mix) / 2) + Math.abs(1 - (1 - mix) / 2);
  weights.push((1 - mix) / 2 / ws);
  weights.push((1 - (1 - mix) / 2) / ws);
  for (let c = 2; c < channels; c++) weights.push(0);
  for (let i = 0; i < nFrames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const v = dv.getInt16((i * channels + c) * 2, true);
      sum += v * weights[c];
    }
    outDv.setInt16(i * 2, Math.round(sum), true);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// smpl / cue parsing
// ─────────────────────────────────────────────────────────────────────────────

interface SmplLoop {
  identifier: number;
  type: number;
  start: number; // sample index (not byte)
  end: number;
  fraction: number;
  playCount: number;
}

function parseSmplLoops(body: Uint8Array): SmplLoop[] {
  if (body.length < 36) return [];
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const numLoops = dv.getUint32(32, true);
  const loops: SmplLoop[] = [];
  for (let i = 0; i < numLoops; i++) {
    const off = 36 + i * 24;
    if (off + 24 > body.length) break;
    loops.push({
      identifier: dv.getUint32(off, true),
      type: dv.getUint32(off + 4, true),
      start: dv.getUint32(off + 8, true),
      end: dv.getUint32(off + 12, true),
      fraction: dv.getUint32(off + 16, true),
      playCount: dv.getUint32(off + 20, true),
    });
  }
  return loops;
}

interface CuePoint {
  identifier: number;
  position: number;
  fccChunk: string;
  chunkStart: number;
  blockStart: number;
  sampleOffset: number;
}

function parseCuePoints(body: Uint8Array): CuePoint[] {
  if (body.length < 4) return [];
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const num = dv.getUint32(0, true);
  const out: CuePoint[] = [];
  for (let i = 0; i < num; i++) {
    const off = 4 + i * 24;
    if (off + 24 > body.length) break;
    let fcc = "";
    for (let c = 0; c < 4; c++) fcc += String.fromCharCode(body[off + 8 + c]);
    out.push({
      identifier: dv.getUint32(off, true),
      position: dv.getUint32(off + 4, true),
      fccChunk: fcc,
      chunkStart: dv.getUint32(off + 12, true),
      blockStart: dv.getUint32(off + 16, true),
      sampleOffset: dv.getUint32(off + 20, true),
    });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Build an e2s_sample from a WAV file
// ─────────────────────────────────────────────────────────────────────────────

export interface WavImportResult {
  sample: E2sSample;
  convertedFromBitDepth: 0 | 8 | 24 | null;
  convertedToMono: boolean;
  warnings: string[];
}

export function importWavFile(
  buf: Uint8Array,
  baseName: string,
  opts: ImportOptions = DEFAULT_IMPORT_OPTIONS,
): WavImportResult {
  const warnings: string[] = [];
  const wav = parseWav(buf);

  if (wav.fmt.formatTag !== 1) {
    throw new Error(
      `WAV format must be WAVE_FORMAT_PCM (1), got formatTag=${wav.fmt.formatTag}`,
    );
  }
  if (wav.data.length === 0)
    throw new Error(
      "WAV data chunk is empty — empty samples are not allowed by e2s format.",
    );

  let convertedFromBitDepth: 0 | 8 | 24 | null = null;
  let fmt: WavFmt = { ...wav.fmt };
  let data = wav.data;

  if (fmt.bitPerSample !== 16) {
    if (fmt.bitPerSample === 8) {
      data = convert8to16(data);
      fmt.bitPerSample = 16;
      fmt.avgBytesPerSec *= 2;
      fmt.blockAlign *= 2;
      convertedFromBitDepth = 8;
    } else if (fmt.bitPerSample === 24) {
      data = convert24to16(data);
      fmt.bitPerSample = 16;
      fmt.avgBytesPerSec = Math.floor((fmt.avgBytesPerSec * 2) / 3);
      fmt.blockAlign = Math.floor((fmt.blockAlign * 2) / 3);
      convertedFromBitDepth = 24;
    } else {
      throw new Error(
        `Unsupported bit depth: ${fmt.bitPerSample} (only 8, 16, 24 supported)`,
      );
    }
  }

  // Build fresh esli
  const esli = makeEmptyEsli();
  esli.oscName = baseName.slice(0, 16);
  esli.samplingFreq = fmt.samplesPerSec;
  // end point at last sample (last frame's last byte - blockAlign)
  const endOffset = Math.max(0, data.length - fmt.blockAlign);
  esli.oscEndPointOffset = endOffset;
  esli.oscLoopStartPointOffset = endOffset; // default one-shot
  esli.oscOneShot = true;
  esli.wavDataSize = data.length;
  esli.useChan1 = fmt.channels >= 2;
  esli.playVolume = 65535;
  esli.oscCategory = OSC_CATEGORY_TO_NUM[opts.oscCat] ?? 17;
  esli.playLevel12dB = opts.plus12dB;
  esli.oscImportNum = 550;
  // playLogPeriod: matches Python formula `max(0, int(round(63132 - log2(samplesPerSec) * 3072)))`
  const playLogPeriod =
    fmt.samplesPerSec === 0
      ? 65535
      : Math.max(0, Math.round(63132 - Math.log2(fmt.samplesPerSec) * 3072));
  esli.playLogPeriod = playLogPeriod;

  // smpl chunk → loop point
  let smplUsed = false;
  if (wav.smplBody) {
    const loops = parseSmplLoops(wav.smplBody);
    if (loops.length > 0) {
      const l = loops[0];
      if (l.playCount !== 1) {
        const start = l.start * fmt.blockAlign;
        const end = l.end * fmt.blockAlign;
        if (start < end && end <= data.length - fmt.blockAlign) {
          esli.oscLoopStartPointOffset = start - esli.oscStartPointAddress;
          esli.oscOneShot = false;
          esli.oscEndPointOffset = end - esli.oscStartPointAddress;
          smplUsed = true;
        }
      }
    }
  }
  if (!smplUsed && opts.loopType === 1) {
    // loop all
    esli.oscLoopStartPointOffset = 0;
    esli.oscOneShot = false;
  }

  // cue chunk → slices
  if (wav.cueBody) {
    const cuePoints = parseCuePoints(wav.cueBody).filter(
      (cp) => cp.fccChunk === "data",
    );
    const numSamples = Math.floor(data.length / fmt.blockAlign);
    const startSample = Math.floor(esli.oscStartPointAddress / fmt.blockAlign);
    cuePoints.sort((a, b) => a.sampleOffset - b.sampleOffset);
    let numSlices = 0;
    for (const cp of cuePoints) {
      if (numSlices >= MAX_SLICES) break;
      if (cp.sampleOffset >= numSamples) continue;
      esli.slices[numSlices].start = cp.sampleOffset - startSample;
      esli.slices[numSlices].length = numSamples - cp.sampleOffset;
      if (numSlices > 0) {
        esli.slices[numSlices - 1].length =
          esli.slices[numSlices].start - esli.slices[numSlices - 1].start;
      }
      numSlices++;
    }
  }

  // Apply forced options
  let convertedToMono = false;
  if (opts.forceOscCat) {
    esli.oscCategory = OSC_CATEGORY_TO_NUM[opts.oscCat] ?? 17;
  }
  if (opts.forceLoopType) {
    if (opts.loopType === 0) {
      esli.oscLoopStartPointOffset = esli.oscEndPointOffset;
      esli.oscOneShot = true;
    } else {
      esli.oscLoopStartPointOffset = 0;
      esli.oscOneShot = false;
    }
  }
  if (opts.forcePlus12dB) {
    esli.playLevel12dB = opts.plus12dB;
  }
  if (opts.forceMono && fmt.channels > 1) {
    data = stereoToMonoBytes(data, fmt.channels, opts.monoMix);
    esli.useChan1 = false;
    esli.oscStartPointAddress = Math.floor(
      esli.oscStartPointAddress / fmt.channels,
    );
    esli.oscLoopStartPointOffset = Math.floor(
      esli.oscLoopStartPointOffset / fmt.channels,
    );
    esli.oscEndPointOffset = Math.floor(esli.oscEndPointOffset / fmt.channels);
    esli.wavDataSize = data.length;
    fmt.channels = 1;
    fmt.avgBytesPerSec = Math.floor(
      fmt.avgBytesPerSec / (fmt.channels || 1) / 1,
    ); // we already set channels=1
    // Recompute properly:
    fmt.avgBytesPerSec = fmt.samplesPerSec * fmt.blockAlign;
    convertedToMono = true;
  }

  if (convertedFromBitDepth) {
    warnings.push(`Converted ${convertedFromBitDepth}-bit → 16-bit PCM.`);
  }
  if (convertedToMono) {
    warnings.push(
      `Converted stereo → mono (mix: L${opts.monoMix < 0 ? "↑" : opts.monoMix > 0 ? "↓" : "="}R).`,
    );
  }

  return {
    sample: {
      fmt,
      data,
      esli,
      smpl: null,
      cue: null,
      extraChunks: [],
      sourceAddress: 0,
      parseError: null,
    },
    convertedFromBitDepth,
    convertedToMono,
    warnings,
  };
}

// Find the first free OSC number (1-based) starting from `from` and skipping any used set.
export function findFreeOscNumber(
  usedOscNumbers: Set<number>,
  from: number,
): number {
  for (let n = Math.max(1, from); n <= 999; n++) {
    if (!usedOscNumbers.has(n - 1)) return n; // OSC_0index is 0-based
  }
  // fall back to 1000+ if absolutely needed
  for (let n = 1000; n < 1020; n++) {
    if (!usedOscNumbers.has(n - 1)) return n;
  }
  throw new Error("No free OSC numbers available (1..1019 all used).");
}
