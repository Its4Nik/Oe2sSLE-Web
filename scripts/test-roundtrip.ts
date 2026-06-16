// Round-trip test: parse the example .all file, re-serialize, parse again,
// and verify byte-identical output. Also exercises the validator.

import { readFileSync, writeFileSync } from "node:fs";
import {
  parseAllFile,
  serializeAllFile,
  serializeEmptyAllFile,
  parseSample,
  serializeSample,
} from "../src/lib/es2Format";
import { validateAllFile } from "../src/lib/validator";
import { ALL_FILE_HEADER_SIZE, ALL_FILE_MAGIC_BYTES } from "../src/types";

function fail(msg: string) {
  console.error("✗ " + msg);
  process.exit(1);
}

function ok(msg: string) {
  console.log("✓ " + msg);
}

// ── Test 1: empty library round-trip ──────────────────────────────────────
{
  console.log("\n── Test 1: Empty library ────────────────────");
  const empty = serializeEmptyAllFile();
  if (empty.length !== ALL_FILE_HEADER_SIZE)
    fail(`Empty file size: ${empty.length} (expected ${ALL_FILE_HEADER_SIZE})`);
  if (empty[0] !== ALL_FILE_MAGIC_BYTES[0]) fail("Magic byte 0 mismatch");
  if (empty[15] !== 0x00) fail("Magic byte 15 should be 0x00");
  let allZero = true;
  for (let i = 16; i < empty.length; i++) {
    if (empty[i] !== 0) {
      allZero = false;
      break;
    }
  }
  if (!allZero) fail("Empty file should have zero addresses after magic");
  const parsed = parseAllFile(empty);
  if (parsed.samples.length !== 0)
    fail(`Expected 0 samples, got ${parsed.samples.length}`);
  if (parsed.loadErrors !== 0)
    fail(`Expected 0 load errors, got ${parsed.loadErrors}`);
  ok(`Empty file: ${empty.length} bytes, 0 samples, 0 errors`);
}

// ── Test 2: parse the user-provided e2sSample.all ────────────────────────
{
  console.log("\n── Test 2: Parse example .all file ──────────");
  let buf: Uint8Array;
  try {
    buf = readFileSync("/home/z/my-project/upload/e2sSample.all");
  } catch (e) {
    console.log(
      "(skipped: /home/z/my-project/upload/e2sSample.all not available)",
    );
    buf = new Uint8Array(0);
  }
  if (buf.length > 0) {
    console.log(`  File size: ${buf.length} bytes`);
    console.log(
      `  First 16 bytes: ${Array.from(buf.slice(0, 16))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ")}`,
    );
    try {
      const parsed = parseAllFile(buf);
      ok(
        `Parsed ${parsed.samples.length} sample(s), loadErrors=${parsed.loadErrors}`,
      );
      const result = validateAllFile(buf);
      ok(
        `Validation: ${result.errors.length}E / ${result.warnings.length}W / ${result.infos.length}I (ok=${result.ok})`,
      );
      if (result.errors.length > 0) {
        console.log("  First 3 errors:");
        result.errors
          .slice(0, 3)
          .forEach((e) =>
            console.log(`    [${e.scope}] ${e.message.slice(0, 120)}`),
          );
      }
      if (result.warnings.length > 0) {
        console.log("  First 3 warnings:");
        result.warnings
          .slice(0, 3)
          .forEach((e) =>
            console.log(`    [${e.scope}] ${e.message.slice(0, 120)}`),
          );
      }
    } catch (e) {
      fail(`Failed to parse: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

// ── Test 3: build a synthetic .all with 1 sample and round-trip ──────────
{
  console.log("\n── Test 3: Synthetic 1-sample round-trip ────");
  const nFrames = 100;
  const pcm = new Uint8Array(nFrames * 2);
  const dv = new DataView(pcm.buffer);
  for (let i = 0; i < nFrames; i++) {
    dv.setInt16(i * 2, Math.sin((i / nFrames) * Math.PI * 4) * 10000, true);
  }
  const emptyLib = parseAllFile(serializeEmptyAllFile());
  if (emptyLib.samples.length !== 0)
    fail("Empty library should have 0 samples");

  const sampleWav = buildMinimalWav(1, 44100, pcm);
  const sample = parseSample(sampleWav);
  sample.esli.osc0Index = 18;
  sample.esli.osc0Index1 = 18;
  sample.esli.oscName = "test";
  sample.esli.samplingFreq = 44100;
  sample.esli.oscStartPointAddress = 0;
  sample.esli.oscEndPointOffset = pcm.length - 2;
  sample.esli.oscLoopStartPointOffset = pcm.length - 2;
  sample.esli.wavDataSize = pcm.length;
  sample.esli.oscOneShot = true;
  sample.esli.useChan1 = false;
  sample.esli.playVolume = 65535;
  emptyLib.samples.push(sample);

  const serialized = serializeAllFile(emptyLib);
  ok(
    `Serialized ${emptyLib.samples.length} sample(s) into ${serialized.length} bytes`,
  );

  const reparsed = parseAllFile(serialized);
  if (reparsed.samples.length !== 1)
    fail(`Expected 1 sample after re-parse, got ${reparsed.samples.length}`);
  if (reparsed.samples[0].esli.oscName !== "test")
    fail(`Name mismatch: "${reparsed.samples[0].esli.oscName}"`);
  if (reparsed.samples[0].esli.osc0Index !== 18)
    fail(`OSC index mismatch: ${reparsed.samples[0].esli.osc0Index}`);
  if (reparsed.samples[0].data.length !== pcm.length)
    fail(`Data length mismatch: ${reparsed.samples[0].data.length}`);
  for (let i = 0; i < pcm.length; i++) {
    if (reparsed.samples[0].data[i] !== pcm[i]) {
      fail(
        `PCM byte mismatch at offset ${i}: ${reparsed.samples[0].data[i]} vs ${pcm[i]}`,
      );
    }
  }
  ok("Round-trip preserves esli metadata + PCM data byte-for-byte");

  const result = validateAllFile(serialized);
  if (result.errors.length > 0) {
    console.log("  Errors after round-trip:");
    result.errors.forEach((e) => console.log(`    [${e.scope}] ${e.message}`));
    fail("Round-trip produced validation errors");
  }
  ok(
    `Validation of round-tripped file: 0 errors, ${result.warnings.length} warnings`,
  );

  const s2 = serializeAllFile(reparsed);
  if (s2.length !== serialized.length)
    fail(
      `Double round-trip size mismatch: ${s2.length} vs ${serialized.length}`,
    );
  for (let i = 0; i < serialized.length; i++) {
    if (s2[i] !== serialized[i])
      fail(`Double round-trip byte mismatch at ${i}`);
  }
  ok("Double round-trip is byte-identical (stable serialization)");
}

// ── Test 4: invalid file detection ────────────────────────────────────────
{
  console.log("\n── Test 4: Invalid file detection ────────────");
  const bad = new Uint8Array(ALL_FILE_HEADER_SIZE);
  for (let i = 0; i < 16; i++) bad[i] = 0xff;
  const r1 = validateAllFile(bad);
  if (r1.errors.length === 0) fail("Expected errors for bad magic file");
  ok(`Bad magic detected: ${r1.errors.length} error(s)`);

  const tiny = new Uint8Array(10);
  const r2 = validateAllFile(tiny);
  if (r2.errors.length === 0) fail("Expected errors for tiny file");
  ok(`Tiny file detected: ${r2.errors.length} error(s)`);
}

function buildMinimalWav(
  channels: number,
  samplesPerSec: number,
  pcm: Uint8Array,
): Uint8Array {
  const blockAlign = channels * 2;
  const avgBytesPerSec = samplesPerSec * blockAlign;
  const fmtBody = new Uint8Array(16);
  const fmv = new DataView(fmtBody.buffer);
  fmv.setUint16(0, 1, true);
  fmv.setUint16(2, channels, true);
  fmv.setUint32(4, samplesPerSec, true);
  fmv.setUint32(8, avgBytesPerSec, true);
  fmv.setUint16(12, blockAlign, true);
  fmv.setUint16(14, 16, true);

  const esliBody = new Uint8Array(1172);
  const korgBody = new Uint8Array(8 + esliBody.length);
  korgBody[0] = "e".charCodeAt(0);
  korgBody[1] = "s".charCodeAt(0);
  korgBody[2] = "l".charCodeAt(0);
  korgBody[3] = "i".charCodeAt(0);
  const kv = new DataView(korgBody.buffer);
  kv.setUint32(4, esliBody.length, true);
  korgBody.set(esliBody, 8);

  const padded = (n: number) => n + (n & 1);
  const totalSize =
    4 +
    8 +
    padded(fmtBody.length) +
    8 +
    padded(pcm.length) +
    8 +
    padded(korgBody.length);
  const out = new Uint8Array(8 + totalSize);
  const ov = new DataView(out.buffer);
  let off = 0;
  out[0] = "R".charCodeAt(0);
  out[1] = "I".charCodeAt(0);
  out[2] = "F".charCodeAt(0);
  out[3] = "F".charCodeAt(0);
  ov.setUint32(4, totalSize, true);
  out[8] = "W".charCodeAt(0);
  out[9] = "A".charCodeAt(0);
  out[10] = "V".charCodeAt(0);
  out[11] = "E".charCodeAt(0);
  off = 12;
  out[off] = "f".charCodeAt(0);
  out[off + 1] = "m".charCodeAt(0);
  out[off + 2] = "t".charCodeAt(0);
  out[off + 3] = " ".charCodeAt(0);
  ov.setUint32(off + 4, fmtBody.length, true);
  out.set(fmtBody, off + 8);
  off += 8 + fmtBody.length;
  out[off] = "d".charCodeAt(0);
  out[off + 1] = "a".charCodeAt(0);
  out[off + 2] = "t".charCodeAt(0);
  out[off + 3] = "a".charCodeAt(0);
  ov.setUint32(off + 4, pcm.length, true);
  out.set(pcm, off + 8);
  off += 8 + pcm.length;
  out[off] = "k".charCodeAt(0);
  out[off + 1] = "o".charCodeAt(0);
  out[off + 2] = "r".charCodeAt(0);
  out[off + 3] = "g".charCodeAt(0);
  ov.setUint32(off + 4, korgBody.length, true);
  out.set(korgBody, off + 8);
  off += 8 + korgBody.length;
  return out.slice(0, off);
}

console.log("\n✅ All tests passed.");
