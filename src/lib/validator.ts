// .all file validator — comprehensive syntax + semantic checks.
// Returns a structured report the UI can render.

import {
  ALL_FILE_ADDR_COUNT,
  ALL_FILE_FIRST_RIFF_ADDR,
  ALL_FILE_HEADER_SIZE,
  ALL_FILE_MAGIC_BYTES,
  E2sSampleAll,
  ESLI_16_22_UFIX,
  ESLI_27_UFIX,
  ESLI_35_3C_UFIX,
  ESLI_43_48_UFIX,
  ESLI_4C_UFIX,
  ESLI_DATA_SIZE,
  ESLI_USE_CHAN0_UFIX,
  MAX_SLICES,
  MAX_SLICE_STEPS,
  NUM_TO_OSC_CATEGORY,
  OSC_CATEGORIES,
  OSC_NUM_MAX,
  OSC_NUM_MIN,
  ValidationIssue,
  ValidationResult,
  WAV_DATA_MAX_SIZE,
} from "../types";
import { BinaryReader, readChunkId } from "./binary";
import { parseAllFile } from "./es2Format";

function issue(
  level: ValidationIssue["level"],
  scope: ValidationIssue["scope"],
  message: string,
  sampleIndex?: number,
): ValidationIssue {
  return { level, scope, message, sampleIndex };
}

function bytesEqual(a: Uint8Array, b: Uint8Array | number): boolean {
  if (typeof b === "number") return a.length === 1 && a[0] === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function validateAllFile(buf: Uint8Array): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const infos: ValidationIssue[] = [];

  // ── 1. File size sanity ─────────────────────────────────────────────────
  if (buf.length < ALL_FILE_HEADER_SIZE) {
    errors.push(
      issue(
        "error",
        "file",
        `File is too small (${buf.length} bytes). An e2sSample.all file must be at least ${ALL_FILE_HEADER_SIZE} bytes (16-byte magic + 1020 × 4-byte RIFF addresses).`,
      ),
    );
    return { ok: false, errors, warnings, infos };
  }

  // ── 2. Magic header ─────────────────────────────────────────────────────
  for (let i = 0; i < ALL_FILE_MAGIC_BYTES.length; i++) {
    if (buf[i] !== ALL_FILE_MAGIC_BYTES[i]) {
      const got = Array.from(buf.slice(0, 16))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
      errors.push(
        issue(
          "error",
          "file",
          `Invalid magic header. Expected "e2s sample all\\x1a\\x00" (16 bytes), got: ${got}`,
        ),
      );
      return { ok: false, errors, warnings, infos };
    }
  }
  infos.push(issue("info", "file", `Magic header OK (16 bytes).`));

  // ── 3. Address table ────────────────────────────────────────────────────
  const r = new BinaryReader(buf, ALL_FILE_MAGIC_BYTES.length);
  const addresses: number[] = [];
  for (let i = 0; i < ALL_FILE_ADDR_COUNT; i++) addresses.push(r.readU32());

  let nonZero = 0;
  for (const a of addresses) if (a) nonZero++;
  infos.push(
    issue(
      "info",
      "file",
      `Address table OK (1020 entries, ${nonZero} non-zero, ${ALL_FILE_ADDR_COUNT - nonZero} empty slots).`,
    ),
  );

  // Addresses must be ≥ ALL_FILE_FIRST_RIFF_ADDR (0x1000) and < file length.
  for (let i = 0; i < addresses.length; i++) {
    const a = addresses[i];
    if (a === 0) continue;
    if (a < ALL_FILE_FIRST_RIFF_ADDR) {
      errors.push(
        issue(
          "error",
          "file",
          `Address table entry ${i} points before RIFF data area: 0x${a.toString(16)} (must be ≥ 0x${ALL_FILE_FIRST_RIFF_ADDR.toString(16)}).`,
        ),
      );
    }
    if (a >= buf.length) {
      errors.push(
        issue(
          "error",
          "file",
          `Address table entry ${i} points past end of file: 0x${a.toString(16)} (file length: 0x${buf.length.toString(16)}).`,
        ),
      );
    }
  }

  // Addresses should be monotonically non-decreasing (electribe convention).
  let prev = 0;
  for (let i = 0; i < addresses.length; i++) {
    const a = addresses[i];
    if (a === 0) continue;
    if (a < prev) {
      warnings.push(
        issue(
          "warning",
          "file",
          `Address table entry ${i} (0x${a.toString(16)}) is before previous entry (0x${prev.toString(16)}). The electribe normally writes addresses in increasing order.`,
        ),
      );
    }
    if (a > prev) prev = a;
  }

  // ── 4. Try to parse the whole library ──────────────────────────────────
  let lib: E2sSampleAll;
  try {
    lib = parseAllFile(buf);
  } catch (e) {
    errors.push(
      issue(
        "error",
        "file",
        `Failed to parse library: ${e instanceof Error ? e.message : String(e)}`,
      ),
    );
    return { ok: false, errors, warnings, infos };
  }
  if (lib.loadErrors > 0) {
    errors.push(
      issue(
        "error",
        "file",
        `${lib.loadErrors} sample(s) failed to parse and were skipped.`,
      ),
    );
  }

  // ── 5. Per-sample validation ───────────────────────────────────────────
  lib.samples.forEach((s, i) => {
    const scope = `Sample #${i + 1} (OSC ${s.esli.osc0Index + 1}, "${s.esli.oscName || "<unnamed>"}")`;

    if (s.parseError) {
      errors.push(
        issue("error", "sample", `${scope}: parse error — ${s.parseError}`, i),
      );
      return;
    }

    // fmt checks
    const fmt = s.fmt;
    if (fmt.formatTag !== 1) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: fmt.formatTag is ${fmt.formatTag} but must be 1 (WAVE_FORMAT_PCM).`,
          i,
        ),
      );
    }
    if (fmt.bitPerSample !== 16) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: fmt.bitPerSample is ${fmt.bitPerSample} but the electribe requires 16-bit.`,
          i,
        ),
      );
    }
    if (fmt.channels !== 1 && fmt.channels !== 2) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: fmt.channels is ${fmt.channels} (must be 1 or 2).`,
          i,
        ),
      );
    }
    if (fmt.blockAlign !== (fmt.channels * fmt.bitPerSample) / 8) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: fmt.blockAlign is ${fmt.blockAlign} but should be ${(fmt.channels * fmt.bitPerSample) / 8}.`,
          i,
        ),
      );
    }
    if (fmt.avgBytesPerSec !== fmt.samplesPerSec * fmt.blockAlign) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: fmt.avgBytesPerSec is ${fmt.avgBytesPerSec} but should be ${fmt.samplesPerSec * fmt.blockAlign}.`,
          i,
        ),
      );
    }
    if (fmt.samplesPerSec < 4000 || fmt.samplesPerSec > 192000) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: sampling frequency ${fmt.samplesPerSec} Hz is outside the typical 4–192 kHz range.`,
          i,
        ),
      );
    }

    // data checks
    if (s.data.length === 0) {
      errors.push(
        issue("error", "sample", `${scope}: data chunk is empty.`, i),
      );
    }
    if (s.data.length % fmt.blockAlign !== 0) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: data length ${s.data.length} is not a multiple of blockAlign ${fmt.blockAlign}.`,
          i,
        ),
      );
    }
    if (s.data.length > WAV_DATA_MAX_SIZE) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: data length ${s.data.length} exceeds electribe memory limit of ${WAV_DATA_MAX_SIZE} bytes per sample.`,
          i,
        ),
      );
    }

    // esli size
    if (s.esli.raw.length < ESLI_DATA_SIZE) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: esli chunk body is ${s.esli.raw.length} bytes (must be ${ESLI_DATA_SIZE}).`,
          i,
        ),
      );
    }

    // esli fixed-field sanity
    const raw = s.esli.raw;
    if (!bytesEqual(raw.subarray(22, 34), ESLI_16_22_UFIX)) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli._16_22_UFix has non-default values.`,
          i,
        ),
      );
    }
    if (raw[39] !== ESLI_27_UFIX) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli._27_UFix has non-default value.`,
          i,
        ),
      );
    }
    if (!bytesEqual(raw.subarray(53, 60), ESLI_35_3C_UFIX)) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli._35_3C_UFix has non-default values.`,
          i,
        ),
      );
    }
    if (!bytesEqual(raw.subarray(67, 72), ESLI_43_48_UFIX)) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli._43_48_UFix has non-default values.`,
          i,
        ),
      );
    }
    if (raw[76] !== ESLI_4C_UFIX) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli._4C_UFix has non-default value.`,
          i,
        ),
      );
    }
    if (raw[64] !== ESLI_USE_CHAN0_UFIX) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.useChan0_UFix is ${raw[64]} (expected 1).`,
          i,
        ),
      );
    }

    // osc0Index consistency
    if (s.esli.osc0Index !== s.esli.osc0Index1) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.OSC_0index (${s.esli.osc0Index}) does not match esli.OSC_0index1 (${s.esli.osc0Index1}).`,
          i,
        ),
      );
    }
    if (s.esli.osc0Index < 0 || s.esli.osc0Index >= ALL_FILE_ADDR_COUNT) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: esli.OSC_0index ${s.esli.osc0Index} is out of range (must be 0..${ALL_FILE_ADDR_COUNT - 1}).`,
          i,
        ),
      );
    }
    if (
      s.esli.osc0Index + 1 < OSC_NUM_MIN ||
      s.esli.osc0Index + 1 > OSC_NUM_MAX
    ) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: OSC number ${s.esli.osc0Index + 1} is outside the typical electribe range (1..999).`,
          i,
        ),
      );
    }

    // OSC category
    if (!NUM_TO_OSC_CATEGORY[s.esli.oscCategory]) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.OSC_category ${s.esli.oscCategory} is not a known category (valid: 0..${OSC_CATEGORIES.length - 1}).`,
          i,
        ),
      );
    }

    // Start/Loop/End point consistency
    const startAddr = s.esli.oscStartPointAddress;
    const loopOff = s.esli.oscLoopStartPointOffset;
    const endOff = s.esli.oscEndPointOffset;
    if (startAddr > s.data.length) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: esli.OSC_StartPoint_address ${startAddr} is past end of WAV data (${s.data.length}).`,
          i,
        ),
      );
    }
    if (startAddr + endOff > s.data.length) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: end point (start+${endOff}=${startAddr + endOff}) is past end of WAV data (${s.data.length}).`,
          i,
        ),
      );
    }
    if (startAddr + loopOff > s.data.length) {
      errors.push(
        issue(
          "error",
          "sample",
          `${scope}: loop start point (start+${loopOff}=${startAddr + loopOff}) is past end of WAV data (${s.data.length}).`,
          i,
        ),
      );
    }
    if (loopOff > endOff) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: loop start offset (${loopOff}) is after end offset (${endOff}). This is unusual.`,
          i,
        ),
      );
    }
    // one-shot requires loop == end
    if (s.esli.oscOneShot && loopOff !== endOff) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: sample is marked one-shot but loop offset (${loopOff}) ≠ end offset (${endOff}). The electribe requires these to be equal for one-shot samples.`,
          i,
        ),
      );
    }

    // WAV_dataSize should match data.length
    if (s.esli.wavDataSize !== s.data.length) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.WAV_dataSize (${s.esli.wavDataSize}) does not match actual data length (${s.data.length}).`,
          i,
        ),
      );
    }

    // samplingFreq should match fmt.samplesPerSec
    if (s.esli.samplingFreq !== s.fmt.samplesPerSec) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.samplingFreq (${s.esli.samplingFreq}) does not match fmt.samplesPerSec (${s.fmt.samplesPerSec}).`,
          i,
        ),
      );
    }

    // useChan1 should match channels
    const expectedUseChan1 = s.fmt.channels >= 2;
    if (s.esli.useChan1 !== expectedUseChan1) {
      warnings.push(
        issue(
          "warning",
          "sample",
          `${scope}: esli.useChan1 (${s.esli.useChan1}) does not match fmt.channels (${s.fmt.channels}).`,
          i,
        ),
      );
    }

    // slice sanity
    s.esli.slices.forEach((sl, idx) => {
      if (idx >= MAX_SLICES) return;
      if (sl.length > 0 && sl.start < 0) {
        warnings.push(
          issue(
            "warning",
            "sample",
            `${scope}: slice ${idx} has negative start (${sl.start}).`,
            i,
          ),
        );
      }
    });

    // slice steps sanity
    s.esli.sliceSteps.forEach((step, idx) => {
      if (idx >= MAX_SLICE_STEPS) return;
      if (step !== -1 && (step < 0 || step >= MAX_SLICES)) {
        warnings.push(
          issue(
            "warning",
            "sample",
            `${scope}: slice step ${idx} has invalid value ${step} (must be -1 (Off) or 0..${MAX_SLICES - 1}).`,
            i,
          ),
        );
      }
    });

    // OSC name characters — the electribe uses a limited ASCII set.
    const name = s.esli.oscName;
    for (let c = 0; c < name.length; c++) {
      const code = name.charCodeAt(c);
      // Allow printable ASCII 32..126; warn on anything else.
      if (code !== 0 && (code < 32 || code > 126)) {
        warnings.push(
          issue(
            "warning",
            "sample",
            `${scope}: OSC name contains non-printable ASCII byte 0x${code.toString(16)} at position ${c}.`,
            i,
          ),
        );
        break;
      }
    }
  });

  // ── 6. Duplicate OSC numbers ────────────────────────────────────────────
  const oscSeen = new Map<number, number>();
  lib.samples.forEach((s, i) => {
    const n = s.esli.osc0Index;
    if (oscSeen.has(n)) {
      errors.push(
        issue(
          "error",
          "sample",
          `Duplicate OSC number ${n + 1} found in samples #${oscSeen.get(n)! + 1} and #${i + 1}.`,
          i,
        ),
      );
    } else {
      oscSeen.set(n, i);
    }
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    infos,
  };
}
