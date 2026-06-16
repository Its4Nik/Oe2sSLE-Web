// Audio engine — Web Audio API playback of e2s samples.
// Supports full-sample playback and loop-aware playback (start → end, loop back to loopStart).

import type { E2sSample } from "../types";

let audioCtx: AudioContext | null = null;
function ctx(): AudioContext {
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

// Decode 16-bit signed PCM into a Float32Array, one channel per element.
export function decodePcm16(
  data: Uint8Array,
  channels: number,
): Float32Array[] {
  const nFrames = Math.floor(data.length / 2 / channels);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c++) out.push(new Float32Array(nFrames));
  for (let i = 0; i < nFrames; i++) {
    for (let c = 0; c < channels; c++) {
      const v = dv.getInt16((i * channels + c) * 2, true);
      out[c][i] = v / 32768;
    }
  }
  return out;
}

export function makeAudioBuffer(sample: E2sSample): AudioBuffer {
  const fmt = sample.fmt;
  const channels = Math.max(1, fmt.channels);
  const decoded = decodePcm16(sample.data, channels);
  const nFrames = decoded[0].length;
  const ac = ctx();
  const buf = ac.createBuffer(channels, nFrames, fmt.samplesPerSec);
  for (let c = 0; c < channels; c++) {
    // Wrap in a fresh Float32Array over a pure ArrayBuffer to satisfy strict TS typing.
    const copy = new Float32Array(decoded[c].length);
    copy.set(decoded[c]);
    buf.copyToChannel(copy, c);
  }
  return buf;
}

export interface PlaybackHandle {
  stop: () => void;
  onEnded?: () => void;
}

// Play the full sample from start to end (ignores start/loop/end points).
export function playFullSample(
  sample: E2sSample,
  onEnded?: () => void,
): PlaybackHandle {
  const ac = ctx();
  const buffer = makeAudioBuffer(sample);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.connect(ac.destination);
  src.onended = () => onEnded?.();
  src.start();
  return {
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

// Play with start/loop/end points honored.
// If one-shot: plays start..end then stops.
// If looped: plays start..end, then jumps to loopStart and plays back to end in a loop, until stop() is called.
export function playSampleWithLoop(
  sample: E2sSample,
  onEnded?: () => void,
): PlaybackHandle {
  const ac = ctx();
  const buffer = makeAudioBuffer(sample);
  const fmt = sample.fmt;
  const blockAlign = Math.max(1, fmt.blockAlign);
  const totalFrames = buffer.length;
  const startFrame = Math.min(
    totalFrames - 1,
    Math.floor(sample.esli.oscStartPointAddress / blockAlign),
  );
  const endFrame = Math.min(
    totalFrames,
    Math.floor(
      (sample.esli.oscStartPointAddress + sample.esli.oscEndPointOffset) /
        blockAlign,
    ),
  );
  const loopStartFrame = Math.min(
    totalFrames - 1,
    Math.floor(
      (sample.esli.oscStartPointAddress + sample.esli.oscLoopStartPointOffset) /
        blockAlign,
    ),
  );

  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.connect(ac.destination);

  if (!sample.esli.oscOneShot && loopStartFrame < endFrame) {
    src.loop = true;
    src.loopStart = loopStartFrame / buffer.sampleRate;
    src.loopEnd = endFrame / buffer.sampleRate;
  }

  src.onended = () => onEnded?.();
  const offset = startFrame / buffer.sampleRate;
  const duration = (endFrame - startFrame) / buffer.sampleRate;
  if (!src.loop) {
    src.start(0, offset, Math.max(0.001, duration));
  } else {
    src.start(0, offset);
  }

  return {
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

// Play a single slice of a sample (by index).
export function playSlice(
  sample: E2sSample,
  sliceIndex: number,
  onEnded?: () => void,
): PlaybackHandle {
  const fmt = sample.fmt;
  const blockAlign = Math.max(1, fmt.blockAlign);
  const slice = sample.esli.slices[sliceIndex];
  if (!slice || slice.length === 0) {
    return { stop: () => {} };
  }
  const ac = ctx();
  const buffer = makeAudioBuffer(sample);
  const startSample = Math.floor(sample.esli.oscStartPointAddress / blockAlign);
  const startFrame = Math.min(buffer.length - 1, startSample + slice.start);
  const endFrame = Math.min(
    buffer.length,
    startSample + slice.start + slice.length,
  );
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.connect(ac.destination);
  src.onended = () => onEnded?.();
  const offset = startFrame / buffer.sampleRate;
  const duration = Math.max(0.001, (endFrame - startFrame) / buffer.sampleRate);
  src.start(0, offset, duration);
  return {
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

// Compute peak waveform data for canvas rendering.
// Returns an array of [min, max] pairs in the range [-1, 1], one per pixel column.
export function computeWaveformPeaks(
  sample: E2sSample,
  columns: number,
  channel = 0,
): [number, number][] {
  const decoded = decodePcm16(sample.data, Math.max(1, sample.fmt.channels));
  const chan = decoded[Math.min(channel, decoded.length - 1)] ?? decoded[0];
  const n = chan.length;
  if (n === 0)
    return Array.from({ length: columns }, () => [0, 0] as [number, number]);
  const out: [number, number][] = [];
  const perCol = Math.max(1, Math.floor(n / columns));
  for (let c = 0; c < columns; c++) {
    let min = 1;
    let max = -1;
    const start = c * perCol;
    const end = Math.min(n, start + perCol);
    for (let i = start; i < end; i++) {
      const v = chan[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (min > max) {
      min = 0;
      max = 0;
    }
    out.push([min, max]);
  }
  return out;
}
