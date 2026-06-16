// Type definitions for the e2sSample.all format
// Ported from Jonathan Taquet's Python Oe2sSLE project.

export type OSCCategory =
  | "Analog"
  | "Audio In"
  | "Kick"
  | "Snare"
  | "Clap"
  | "HiHat"
  | "Cymbal"
  | "Hits"
  | "Shots"
  | "Voice"
  | "SE"
  | "FX"
  | "Tom"
  | "Perc."
  | "Phrase"
  | "Loop"
  | "PCM"
  | "User";

export const OSC_CATEGORIES: OSCCategory[] = [
  "Analog",
  "Audio In",
  "Kick",
  "Snare",
  "Clap",
  "HiHat",
  "Cymbal",
  "Hits",
  "Shots",
  "Voice",
  "SE",
  "FX",
  "Tom",
  "Perc.",
  "Phrase",
  "Loop",
  "PCM",
  "User",
];

export const OSC_CATEGORY_TO_NUM: Record<OSCCategory, number> = {
  Analog: 0,
  "Audio In": 1,
  Kick: 2,
  Snare: 3,
  Clap: 4,
  HiHat: 5,
  Cymbal: 6,
  Hits: 7,
  Shots: 8,
  Voice: 9,
  SE: 10,
  FX: 11,
  Tom: 12,
  "Perc.": 13,
  Phrase: 14,
  Loop: 15,
  PCM: 16,
  User: 17,
};

export const NUM_TO_OSC_CATEGORY: Record<number, OSCCategory> =
  Object.fromEntries(
    Object.entries(OSC_CATEGORY_TO_NUM).map(([k, v]) => [v, k as OSCCategory]),
  ) as Record<number, OSCCategory>;

export type SliceBeat = "16" | "32" | "8 Tri" | "16 Tri";
export const SLICE_BEATS: SliceBeat[] = ["16", "32", "8 Tri", "16 Tri"];
export const SLICE_BEAT_TO_NUM: Record<SliceBeat, number> = {
  "16": 0,
  "32": 1,
  "8 Tri": 2,
  "16 Tri": 3,
};
export const NUM_TO_SLICE_BEAT: Record<number, SliceBeat> = {
  0: "16",
  1: "32",
  2: "8 Tri",
  3: "16 Tri",
};

export interface SliceData {
  start: number; // sample offset (signed int32)
  length: number; // uint32
  attackLength: number; // uint32
  amplitude: number; // uint32
}

export interface EsliData {
  osc0Index: number; // uint16
  oscName: string; // 16-char ASCII
  oscCategory: number; // uint16 -> OSCCategory
  oscImportNum: number; // uint16
  // _16_22_UFix (12 bytes) - fixed
  playLogPeriod: number; // uint16
  playVolume: number; // uint16 (0..65535)
  // _26_UVar (1 byte), _27_UFix (1 byte)
  oscStartPointAddress: number; // uint32 (byte offset in WAV data)
  oscLoopStartPointOffset: number; // uint32 (byte offset from start point)
  oscEndPointOffset: number; // uint32 (byte offset from start point)
  oscOneShot: boolean;
  // _35_3C_UFix (7 bytes)
  wavDataSize: number; // uint32
  // useChan0_UFix (1 byte) - fixed = 1
  useChan1: boolean; // stereo flag
  playLevel12dB: boolean;
  // _43_48_UFix (5 bytes) - fixed
  samplingFreq: number; // uint32 (Hz)
  // _4C_UFix (1 byte)
  sampleTune: number; // signed int8
  osc0Index1: number; // uint16 (mirror of osc0Index)
  slices: SliceData[]; // 64 slices
  sliceSteps: number[]; // 64 signed int8 (-1 = Off, 0..63 = slice index)
  slicingNumSteps: number; // uint8
  slicingBeat: number; // uint8 -> SliceBeat
  slicesNumActiveSteps: number; // uint8
  // raw bytes preserved for round-trip safety on unknown fields
  raw: Uint8Array; // 1172 bytes
}

export interface WavFmt {
  formatTag: number; // 1 = PCM
  channels: number; // 1 = mono, 2 = stereo
  samplesPerSec: number; // Hz
  avgBytesPerSec: number;
  blockAlign: number; // channels * bitPerSample/8
  bitPerSample: number;
  otherFieldsRaw: Uint8Array | null;
}

export interface RiffChunk {
  id: string; // 4-char
  size: number; // body size
  data: Uint8Array;
}

export interface E2sSample {
  // RIFF/WAVE chunks
  fmt: WavFmt;
  data: Uint8Array; // raw PCM bytes
  esli: EsliData;
  // optional chunks not in original Python but kept for round-trip
  smpl: Uint8Array | null;
  cue: Uint8Array | null;
  extraChunks: { id: string; data: Uint8Array }[];
  // source address in the .all file (for diagnostics)
  sourceAddress: number;
  // any errors found while parsing this sample
  parseError: string | null;
}

export interface E2sSampleAll {
  samples: E2sSample[];
  loadErrors: number;
  // map from OSC number (1-based) to sample array index, for lookup
  // (samples are stored in file order, not OSC order)
}

export interface ValidationIssue {
  level: "error" | "warning" | "info";
  scope: "file" | "sample";
  sampleIndex?: number;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  infos: ValidationIssue[];
}

export interface ImportOptions {
  oscCat: OSCCategory;
  loopType: 0 | 1; // 0 = one-shot, 1 = loop all
  plus12dB: boolean;
  forceOscCat: boolean;
  forceLoopType: boolean;
  forcePlus12dB: boolean;
  smpNumFrom: number; // start searching free slot from this number (1-based)
  forceMono: boolean;
  monoMix: number; // -1 (L) .. 0 (center) .. 1 (R)
}

export interface ExportOptions {
  exportSmpl: boolean;
  exportCue: boolean;
}

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = {
  oscCat: "User",
  loopType: 0,
  plus12dB: false,
  forceOscCat: false,
  forceLoopType: false,
  forcePlus12dB: false,
  smpNumFrom: 19,
  forceMono: false,
  monoMix: 0.0,
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  exportSmpl: false,
  exportCue: false,
};

// 26,214,396 bytes — Electribe Sampler memory limit (per Python source)
export const WAV_DATA_MAX_SIZE = 26214396;

// Fixed bytes used by esli "UFix" fields (per Python source).
export const ESLI_16_22_UFIX = new Uint8Array([
  0x00, 0x00, 0x00, 0x7f, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);
export const ESLI_27_UFIX = 0x00;
export const ESLI_35_3C_UFIX = new Uint8Array([
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);
export const ESLI_43_48_UFIX = new Uint8Array([0x01, 0xb0, 0x04, 0x00, 0x00]);
export const ESLI_4C_UFIX = 0x00;
export const ESLI_USE_CHAN0_UFIX = 1;

// 16-byte header at the start of every e2sSample.all file.
// We always work with the byte form (ALL_FILE_MAGIC_BYTES).
export const ALL_FILE_MAGIC_BYTES = (() => {
  const b = new Uint8Array(16);
  const s = "e2s sample all";
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  b[14] = 0x1a;
  b[15] = 0x00;
  return b;
})();

// 1020 RIFF addresses in the header table
export const ALL_FILE_ADDR_COUNT = 1020;
export const ALL_FILE_HEADER_SIZE = 16 + ALL_FILE_ADDR_COUNT * 4; // 4096
export const ALL_FILE_FIRST_RIFF_ADDR = 0x1000;

// esli chunk is always 1172 bytes
export const ESLI_DATA_SIZE = 1172;
export const MAX_SLICES = 64;
export const MAX_SLICE_STEPS = 64;

// OSC numbers ≥ 1 (esli stores 0-indexed). 1..999 are user samples in practice.
export const OSC_NUM_MIN = 1;
export const OSC_NUM_MAX = 999;

// factory import number table — used when serializing samples with OSC_0index < 500
// (per Python source)
export const FACTORY_IMPORT_NUMS: number[] = (() => {
  const ranges: [number, number][] = [
    [50, 86],
    [87, 113],
    [114, 126],
    [127, 136],
    [137, 182],
    [183, 184],
    [185, 186],
    [187, 189],
    [190, 461],
  ];
  const out: number[] = [];
  for (const [a, b] of ranges) for (let i = a; i < b; i++) out.push(i);
  return out;
})();
