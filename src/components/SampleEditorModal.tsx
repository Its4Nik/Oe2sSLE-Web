// The sample editor modal — waveform with start/loop/end markers, slices grid, steps grid.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  E2sSample,
  MAX_SLICES,
  MAX_SLICE_STEPS,
  NUM_TO_OSC_CATEGORY,
  NUM_TO_SLICE_BEAT,
  OSC_CATEGORIES,
  SLICE_BEATS,
  SLICE_BEAT_TO_NUM,
  SliceBeat,
} from "../types";
import {
  computeWaveformPeaks,
  playFullSample,
  playSampleWithLoop,
  playSlice,
  PlaybackHandle,
} from "../lib/audio";
import {
  formatBytes,
  formatDuration,
  sampleDurationSeconds,
} from "../lib/util";

interface Props {
  sample: E2sSample;
  sampleIndex: number;
  onChange: (updated: E2sSample) => void;
  onClose: () => void;
  onTrim: () => void;
}

type MarkerKind = "start" | "end" | "loop";

export function SampleEditorModal({
  sample,
  sampleIndex,
  onChange,
  onClose,
  onTrim,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1); // 1 = full sample
  const [scroll, setScroll] = useState(0); // 0..1
  const [activeMarker, setActiveMarker] = useState<MarkerKind>("start");
  const [activeSlice, setActiveSlice] = useState<number>(0);
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const blockAlign = Math.max(1, sample.fmt.blockAlign);
  const totalFrames = Math.floor(sample.data.length / blockAlign);
  const totalBytes = sample.data.length;

  const peaks = useMemo(() => computeWaveformPeaks(sample, 2000, 0), [sample]);

  // Visible window of frames
  const visibleFrames = Math.max(8, Math.floor(totalFrames / zoom));
  const startFrame = Math.floor(
    scroll * Math.max(0, totalFrames - visibleFrames),
  );
  const endFrame = Math.min(totalFrames, startFrame + visibleFrames);

  // Marker positions in frames
  const startPointFrame = Math.min(
    totalFrames - 1,
    Math.floor(sample.esli.oscStartPointAddress / blockAlign),
  );
  const endPointFrame = Math.min(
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

  // Draw waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

    const W = rect.width;
    const H = rect.height;
    ctx.fillStyle = "#0a0d15";
    ctx.fillRect(0, 0, W, H);

    // Center line
    ctx.strokeStyle = "#1c2334";
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();

    // Visible portion of peaks
    const visibleStart = Math.floor(
      (startFrame / Math.max(1, totalFrames)) * peaks.length,
    );
    const visibleEnd = Math.floor(
      (endFrame / Math.max(1, totalFrames)) * peaks.length,
    );
    const slice = peaks.slice(
      visibleStart,
      Math.max(visibleStart + 1, visibleEnd),
    );
    const colWidth = W / Math.max(1, slice.length);

    // Highlighted region between start and loop/end
    const xStart = frameToX(startPointFrame);
    const xEnd = frameToX(endPointFrame);
    const xLoop = frameToX(loopStartFrame);
    if (sample.esli.oscOneShot) {
      ctx.fillStyle = "rgba(56,189,248,0.06)";
      ctx.fillRect(xStart, 0, Math.max(0, xEnd - xStart), H);
    } else {
      ctx.fillStyle = "rgba(56,189,248,0.10)";
      ctx.fillRect(xStart, 0, Math.max(0, xLoop - xStart), H);
      ctx.fillStyle = "rgba(74,222,128,0.10)";
      ctx.fillRect(xLoop, 0, Math.max(0, xEnd - xLoop), H);
    }

    // Waveform
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < slice.length; i++) {
      const [min, max] = slice[i];
      const x = i * colWidth;
      const yMin = H / 2 - max * (H / 2 - 4);
      const yMax = H / 2 - min * (H / 2 - 4);
      ctx.moveTo(x, yMin);
      ctx.lineTo(x, yMax);
    }
    ctx.stroke();

    // Slice markers
    ctx.strokeStyle = "rgba(251,191,36,0.5)";
    ctx.lineWidth = 1;
    for (let i = 0; i < MAX_SLICES; i++) {
      const sl = sample.esli.slices[i];
      if (!sl || !sl.length) continue;
      const sliceStartFrame =
        Math.floor(sample.esli.oscStartPointAddress / blockAlign) + sl.start;
      if (sliceStartFrame < startFrame || sliceStartFrame > endFrame) continue;
      const x = frameToX(sliceStartFrame);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Markers (start, end, loop)
    const drawMarker = (
      frame: number,
      color: string,
      label: string,
      active: boolean,
    ) => {
      if (frame < startFrame || frame > endFrame) return;
      const x = frameToX(frame);
      ctx.strokeStyle = color;
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(x - 12, 0, 24, 14);
      ctx.fillStyle = "#061018";
      ctx.font = "bold 10px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(label, x, 10);
    };
    drawMarker(startPointFrame, "#38bdf8", "S", activeMarker === "start");
    drawMarker(loopStartFrame, "#4ade80", "L", activeMarker === "loop");
    drawMarker(endPointFrame, "#f87171", "E", activeMarker === "end");

    // Active slice marker
    if (activeSlice >= 0 && activeSlice < MAX_SLICES) {
      const sl = sample.esli.slices[activeSlice];
      if (sl && sl.length) {
        const sliceStartFrame =
          Math.floor(sample.esli.oscStartPointAddress / blockAlign) + sl.start;
        const sliceEndFrame = sliceStartFrame + sl.length;
        const x1 = frameToX(sliceStartFrame);
        const x2 = frameToX(sliceEndFrame);
        if (x1 >= 0 && x1 <= W) {
          ctx.strokeStyle = "#fbbf24";
          ctx.lineWidth = 2;
          ctx.strokeRect(x1, 0, Math.max(1, x2 - x1), H);
        }
      }
    }
  }, [
    sample,
    peaks,
    zoom,
    scroll,
    activeMarker,
    activeSlice,
    startFrame,
    endFrame,
    totalFrames,
    blockAlign,
  ]);

  function frameToX(frame: number): number {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const W = canvas.getBoundingClientRect().width;
    const t = (frame - startFrame) / Math.max(1, visibleFrames);
    return t * W;
  }

  function xToFrame(x: number): number {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const W = canvas.getBoundingClientRect().width;
    const t = x / W;
    return Math.floor(startFrame + t * visibleFrames);
  }

  function onCanvasMouseDown(e: React.MouseEvent) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const frame = xToFrame(x);
    setMarkerToFrame(frame);
  }

  function onCanvasMouseMove(e: React.MouseEvent) {
    if (!(e.buttons & 1)) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const frame = xToFrame(x);
    setMarkerToFrame(frame);
  }

  function setMarkerToFrame(frame: number) {
    const updated = { ...sample, esli: { ...sample.esli } };
    const byteAddr = frame * blockAlign;
    if (activeMarker === "start") {
      updated.esli.oscStartPointAddress = Math.max(
        0,
        Math.min(totalBytes - blockAlign, byteAddr),
      );
    } else if (activeMarker === "end") {
      updated.esli.oscEndPointOffset = Math.max(
        0,
        byteAddr - updated.esli.oscStartPointAddress,
      );
      updated.esli.oscEndPointOffset = Math.min(
        updated.esli.oscEndPointOffset,
        totalBytes - updated.esli.oscStartPointAddress,
      );
      if (updated.esli.oscOneShot) {
        updated.esli.oscLoopStartPointOffset = updated.esli.oscEndPointOffset;
      }
    } else if (activeMarker === "loop") {
      updated.esli.oscLoopStartPointOffset = Math.max(
        0,
        byteAddr - updated.esli.oscStartPointAddress,
      );
      updated.esli.oscLoopStartPointOffset = Math.min(
        updated.esli.oscLoopStartPointOffset,
        updated.esli.oscEndPointOffset,
      );
      // If loop != end, auto-uncheck one-shot
      if (
        updated.esli.oscLoopStartPointOffset < updated.esli.oscEndPointOffset
      ) {
        updated.esli.oscOneShot = false;
      } else {
        updated.esli.oscOneShot = true;
      }
    }
    // Re-serialize raw bytes for downstream validation
    onChange(updated);
  }

  function stopPlayback() {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setIsPlaying(false);
  }

  function handlePlayFull() {
    stopPlayback();
    playbackRef.current = playFullSample(sample, () => setIsPlaying(false));
    setIsPlaying(true);
  }

  function handlePlayLoop() {
    stopPlayback();
    playbackRef.current = playSampleWithLoop(sample, () => setIsPlaying(false));
    setIsPlaying(true);
  }

  function handlePlaySlice(idx: number) {
    stopPlayback();
    setActiveSlice(idx);
    playbackRef.current = playSlice(sample, idx, () => setIsPlaying(false));
    setIsPlaying(true);
  }

  useEffect(() => () => stopPlayback(), []);

  function updateEsliField<T extends keyof typeof sample.esli>(
    field: T,
    value: (typeof sample.esli)[T],
  ) {
    const updated = { ...sample, esli: { ...sample.esli, [field]: value } };
    onChange(updated);
  }

  function updateSliceField(
    idx: number,
    field: "start" | "length" | "attackLength" | "amplitude",
    value: number,
  ) {
    const slices = sample.esli.slices.map((s, i) =>
      i === idx ? { ...s, [field]: value } : s,
    );
    updateEsliField("slices", slices);
  }

  function updateStep(idx: number, value: number) {
    const steps = sample.esli.sliceSteps.map((s, i) => (i === idx ? value : s));
    updateEsliField("sliceSteps", steps);
  }

  function offAllSteps() {
    const steps = sample.esli.sliceSteps.map(() => -1);
    updateEsliField("sliceSteps", steps);
  }

  const categoryLabel = NUM_TO_OSC_CATEGORY[sample.esli.oscCategory] ?? "User";
  const beatLabel: SliceBeat =
    NUM_TO_SLICE_BEAT[sample.esli.slicingBeat] ?? "16";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="tag blue">OSC {sample.esli.osc0Index + 1}</span>
          <span className="tag">{categoryLabel}</span>
          <span className="title">Sample Editor</span>
          <span className="muted mono">
            {formatBytes(sample.data.length)} ·{" "}
            {formatDuration(sampleDurationSeconds(sample))} ·{" "}
            {sample.fmt.samplesPerSec} Hz ·{" "}
            {sample.fmt.channels === 2 ? "Stereo" : "Mono"} · 16-bit
          </span>
          <span className="spacer" />
          <button onClick={handlePlayFull} className="ghost small">
            ▶ Full
          </button>
          <button onClick={handlePlayLoop} className="ghost small">
            ▶ Loop
          </button>
          {isPlaying && (
            <button onClick={stopPlayback} className="danger small">
              ■ Stop
            </button>
          )}
          <button onClick={onClose}>Close</button>
        </div>
        <div className="modal-body">
          {/* Waveform */}
          <div className="waveform-wrapper" ref={wrapRef}>
            <canvas
              ref={canvasRef}
              className="waveform-canvas"
              style={{ height: 200 }}
              onMouseDown={onCanvasMouseDown}
              onMouseMove={onCanvasMouseMove}
            />
          </div>
          <div className="waveform-controls">
            <div className="zoom">
              <span className="muted">Zoom:</span>
              <input
                type="range"
                min={1}
                max={200}
                step={1}
                value={zoom}
                onChange={(e) => setZoom(parseInt(e.target.value))}
              />
              <span className="mono muted">{zoom}×</span>
            </div>
            <div className="zoom">
              <span className="muted">Scroll:</span>
              <input
                type="range"
                min={0}
                max={1000}
                step={1}
                value={scroll * 1000}
                onChange={(e) => setScroll(parseInt(e.target.value) / 1000)}
              />
            </div>
            <span className="spacer" style={{ flex: 1 }} />
            <span className="muted mono">
              Visible: {startFrame}–{endFrame} of {totalFrames} frames
            </span>
          </div>

          {/* Marker selector */}
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="muted">Drag on waveform to move:</span>
            <button
              className={
                activeMarker === "start" ? "primary small" : "ghost small"
              }
              onClick={() => setActiveMarker("start")}
            >
              Start
            </button>
            <button
              className={
                activeMarker === "loop" ? "primary small" : "ghost small"
              }
              onClick={() => setActiveMarker("loop")}
            >
              Loop Start
            </button>
            <button
              className={
                activeMarker === "end" ? "primary small" : "ghost small"
              }
              onClick={() => setActiveMarker("end")}
            >
              End
            </button>
          </div>

          {/* Normal sample options */}
          <h3
            style={{
              margin: "16px 0 8px",
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
            }}
          >
            Normal sample options
          </h3>
          <div className="field-row">
            <div className="field">
              <label>Start point (bytes)</label>
              <input
                type="number"
                min={0}
                max={totalBytes - blockAlign}
                step={blockAlign}
                value={sample.esli.oscStartPointAddress}
                onChange={(e) =>
                  updateEsliField(
                    "oscStartPointAddress",
                    Math.max(
                      0,
                      Math.min(
                        totalBytes - blockAlign,
                        parseInt(e.target.value) || 0,
                      ),
                    ),
                  )
                }
              />
            </div>
            <div className="field">
              <label>End offset (bytes from start)</label>
              <input
                type="number"
                min={0}
                max={totalBytes - sample.esli.oscStartPointAddress}
                step={blockAlign}
                value={sample.esli.oscEndPointOffset}
                onChange={(e) => {
                  const v = Math.max(
                    0,
                    Math.min(
                      totalBytes - sample.esli.oscStartPointAddress,
                      parseInt(e.target.value) || 0,
                    ),
                  );
                  const updated = {
                    ...sample,
                    esli: { ...sample.esli, oscEndPointOffset: v },
                  };
                  if (updated.esli.oscOneShot)
                    updated.esli.oscLoopStartPointOffset = v;
                  onChange(updated);
                }}
              />
            </div>
            <div className="field">
              <label>Loop start offset (bytes from start)</label>
              <input
                type="number"
                min={0}
                max={sample.esli.oscEndPointOffset}
                step={blockAlign}
                value={sample.esli.oscLoopStartPointOffset}
                onChange={(e) => {
                  const v = Math.max(
                    0,
                    Math.min(
                      sample.esli.oscEndPointOffset,
                      parseInt(e.target.value) || 0,
                    ),
                  );
                  const updated = {
                    ...sample,
                    esli: {
                      ...sample.esli,
                      oscLoopStartPointOffset: v,
                      oscOneShot: v === sample.esli.oscEndPointOffset,
                    },
                  };
                  onChange(updated);
                }}
              />
            </div>
            <div className="field">
              <label>Play volume (0–65535)</label>
              <input
                type="number"
                min={0}
                max={65535}
                value={sample.esli.playVolume}
                onChange={(e) =>
                  updateEsliField(
                    "playVolume",
                    Math.max(0, Math.min(65535, parseInt(e.target.value) || 0)),
                  )
                }
              />
            </div>
            <div className="field">
              <label>Tune (semitones, signed)</label>
              <input
                type="number"
                min={-127}
                max={127}
                value={sample.esli.sampleTune}
                onChange={(e) =>
                  updateEsliField(
                    "sampleTune",
                    Math.max(
                      -127,
                      Math.min(127, parseInt(e.target.value) || 0),
                    ),
                  )
                }
              />
            </div>
            <div className="field">
              <label>Sampling frequency (Hz)</label>
              <input
                type="number"
                min={1}
                max={192000}
                value={sample.esli.samplingFreq}
                onChange={(e) =>
                  updateEsliField(
                    "samplingFreq",
                    Math.max(
                      1,
                      Math.min(192000, parseInt(e.target.value) || 44100),
                    ),
                  )
                }
              />
            </div>
            <div className="field" style={{ justifyContent: "flex-end" }}>
              <label>&nbsp;</label>
              <div className="checkbox-row">
                <input
                  type="checkbox"
                  checked={sample.esli.oscOneShot}
                  onChange={(e) => {
                    const v = e.target.checked;
                    const updated = {
                      ...sample,
                      esli: { ...sample.esli, oscOneShot: v },
                    };
                    if (v)
                      updated.esli.oscLoopStartPointOffset =
                        updated.esli.oscEndPointOffset;
                    onChange(updated);
                  }}
                />
                <label>One-shot</label>
              </div>
            </div>
            <div className="field" style={{ justifyContent: "flex-end" }}>
              <label>&nbsp;</label>
              <button onClick={onTrim} className="ghost">
                ✂ Trim (delete outside Start–End)
              </button>
            </div>
          </div>

          {/* Sliced sample options */}
          <h3
            style={{
              margin: "16px 0 8px",
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
            }}
          >
            Sliced sample options — 64 slices max
          </h3>
          <div className="slices-grid">
            {Array.from({ length: MAX_SLICES }).map((_, i) => {
              const s = sample.esli.slices[i];
              const has = s && s.length > 0;
              return (
                <div
                  key={i}
                  className={`slice-cell${has ? " has-data" : ""}${activeSlice === i ? " active" : ""}`}
                  onClick={() => setActiveSlice(i)}
                  onDoubleClick={() => handlePlaySlice(i)}
                  title={
                    has
                      ? `Start: ${s.start}, Length: ${s.length}`
                      : "Empty — click to edit"
                  }
                >
                  <span className="label">#{i}</span>
                  <span className="value">
                    {has ? `${s.start}/${s.length}` : "—"}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Active slice editor */}
          {activeSlice >= 0 && activeSlice < MAX_SLICES && (
            <div className="field-row" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Slice {activeSlice} — start (sample frame)</label>
                <input
                  type="number"
                  min={0}
                  value={sample.esli.slices[activeSlice].start}
                  onChange={(e) =>
                    updateSliceField(
                      activeSlice,
                      "start",
                      parseInt(e.target.value) || 0,
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Slice {activeSlice} — length (frames)</label>
                <input
                  type="number"
                  min={0}
                  value={sample.esli.slices[activeSlice].length}
                  onChange={(e) =>
                    updateSliceField(
                      activeSlice,
                      "length",
                      Math.max(0, parseInt(e.target.value) || 0),
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Attack length (?Attack?)</label>
                <input
                  type="number"
                  min={0}
                  value={sample.esli.slices[activeSlice].attackLength}
                  onChange={(e) =>
                    updateSliceField(
                      activeSlice,
                      "attackLength",
                      Math.max(0, parseInt(e.target.value) || 0),
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Amplitude (?Amplitude?)</label>
                <input
                  type="number"
                  min={0}
                  value={sample.esli.slices[activeSlice].amplitude}
                  onChange={(e) =>
                    updateSliceField(
                      activeSlice,
                      "amplitude",
                      Math.max(0, parseInt(e.target.value) || 0),
                    )
                  }
                />
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <label>&nbsp;</label>
                <button
                  onClick={() => handlePlaySlice(activeSlice)}
                  className="ghost small"
                >
                  ▶ Play slice
                </button>
                <button
                  onClick={() => {
                    const slices = sample.esli.slices.map((s, i) =>
                      i === activeSlice
                        ? { start: 0, length: 0, attackLength: 0, amplitude: 0 }
                        : s,
                    );
                    updateEsliField("slices", slices);
                  }}
                  className="danger small"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Sliced sample steps */}
          <h3
            style={{
              margin: "16px 0 8px",
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
            }}
          >
            Sliced sample steps
          </h3>
          <div className="row" style={{ marginBottom: 8 }}>
            <button onClick={offAllSteps} className="ghost small">
              Off them all
            </button>
            <div
              className="field"
              style={{
                marginBottom: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <label style={{ marginBottom: 0 }}>Number of steps:</label>
              <input
                type="number"
                min={0}
                max={64}
                value={sample.esli.slicingNumSteps}
                onChange={(e) =>
                  updateEsliField(
                    "slicingNumSteps",
                    Math.max(0, Math.min(64, parseInt(e.target.value) || 0)),
                  )
                }
                style={{ width: 70 }}
              />
            </div>
            <div
              className="field"
              style={{
                marginBottom: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <label style={{ marginBottom: 0 }}>Beat:</label>
              <select
                value={beatLabel}
                onChange={(e) =>
                  updateEsliField(
                    "slicingBeat",
                    SLICE_BEAT_TO_NUM[e.target.value as SliceBeat] ?? 0,
                  )
                }
                style={{ width: 100 }}
              >
                {SLICE_BEATS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <span className="muted" style={{ fontSize: 11 }}>
              Click a step to cycle: Off → 0 → 1 → … → 63 → Off. Right-click to
              set Off.
            </span>
          </div>
          <div className="steps-grid">
            {Array.from({ length: MAX_SLICE_STEPS }).map((_, i) => {
              const v = sample.esli.sliceSteps[i];
              const isOff = v === -1 || v === undefined;
              return (
                <div
                  key={i}
                  className={`step-cell${isOff ? " off" : " on"}`}
                  onClick={() => {
                    let next: number;
                    if (v === -1 || v === undefined) next = 0;
                    else if (v >= 63) next = -1;
                    else next = v + 1;
                    updateStep(i, next);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    updateStep(i, -1);
                  }}
                  title={`Step ${i + 1}: ${isOff ? "Off" : `Slice ${v}`}`}
                >
                  {isOff ? "—" : v}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
