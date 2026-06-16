// Stereo → Mono conversion modal — for the per-sample "stereo" checkbox action.

import { useState } from "react";
import { E2sSample } from "../types";
import { stereoToMonoBytes } from "../lib/wavImport";

interface Props {
  sample: E2sSample;
  onApply: (updated: E2sSample) => void;
  onClose: () => void;
}

export function StereoToMonoModal({ sample, onApply, onClose }: Props) {
  const [mix, setMix] = useState(0);

  function apply() {
    const fmt = sample.fmt;
    if (fmt.channels < 2) {
      onClose();
      return;
    }
    const monoData = stereoToMonoBytes(sample.data, fmt.channels, mix);
    const newFmt = {
      ...fmt,
      channels: 1,
      blockAlign: fmt.blockAlign / fmt.channels,
      avgBytesPerSec: fmt.samplesPerSec * (fmt.blockAlign / fmt.channels),
    };
    const updated: E2sSample = {
      ...sample,
      fmt: newFmt,
      data: monoData,
      esli: {
        ...sample.esli,
        useChan1: false,
        wavDataSize: monoData.length,
        oscStartPointAddress: Math.floor(
          sample.esli.oscStartPointAddress / fmt.channels,
        ),
        oscLoopStartPointOffset: Math.floor(
          sample.esli.oscLoopStartPointOffset / fmt.channels,
        ),
        oscEndPointOffset: Math.floor(
          sample.esli.oscEndPointOffset / fmt.channels,
        ),
        slices: sample.esli.slices.map((s) => ({
          ...s,
          start: Math.floor(s.start / fmt.channels),
          length: Math.floor(s.length / fmt.channels),
        })),
      },
    };
    onApply(updated);
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 460 }}
      >
        <div className="modal-header">
          <span className="title">Stereo → Mono</span>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={apply}>
            Convert
          </button>
        </div>
        <div className="modal-body">
          <p className="muted" style={{ marginTop: 0 }}>
            Pick the L/R mix and confirm. You can undo this with Ctrl/Cmd+Z.
          </p>
          <div className="field">
            <label>
              Mix: -1 (full Left) · 0 (center) · +1 (full Right) — current:{" "}
              {mix.toFixed(2)}
            </label>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={mix}
              onChange={(e) => setMix(parseFloat(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
