// Import options modal — controls WAV import defaults (OSC cat, loop type, +12dB, force-mono, etc.).

import { useState } from "react";
import {
  DEFAULT_IMPORT_OPTIONS,
  ImportOptions,
  OSC_CATEGORIES,
} from "../types";

interface Props {
  initial: ImportOptions;
  onSave: (opts: ImportOptions) => void;
  onClose: () => void;
}

export function ImportOptionsModal({ initial, onSave, onClose }: Props) {
  const [opts, setOpts] = useState<ImportOptions>({
    ...DEFAULT_IMPORT_OPTIONS,
    ...initial,
  });

  function set<K extends keyof ImportOptions>(key: K, value: ImportOptions[K]) {
    setOpts((o) => ({ ...o, [key]: value }));
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560 }}
      >
        <div className="modal-header">
          <span className="title">Import Options</span>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(opts)}>
            Save
          </button>
        </div>
        <div className="modal-body">
          <p className="muted" style={{ marginTop: 0 }}>
            These defaults apply when importing WAV files or other .all
            libraries. If a WAV already contains the relevant metadata (e.g.
            smpl loop chunk, cue points), that metadata is used unless you check
            the matching "Force" box.
          </p>

          <div className="field-row">
            <div className="field">
              <label>Default OSC Category</label>
              <select
                value={opts.oscCat}
                onChange={(e) => set("oscCat", e.target.value as any)}
              >
                {OSC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Default loop type</label>
              <select
                value={opts.loopType}
                onChange={(e) =>
                  set("loopType", parseInt(e.target.value) as 0 | 1)
                }
              >
                <option value={0}>One-shot (no loop)</option>
                <option value={1}>Loop entire sample</option>
              </select>
            </div>
            <div className="field">
              <label>Default +12 dB play level</label>
              <select
                value={opts.plus12dB ? 1 : 0}
                onChange={(e) => set("plus12dB", e.target.value === "1")}
              >
                <option value={0}>Normal (lower volume)</option>
                <option value={1}>+12 dB (full volume)</option>
              </select>
            </div>
            <div className="field">
              <label>Import from OSC #</label>
              <input
                type="number"
                min={1}
                max={1019}
                value={opts.smpNumFrom}
                onChange={(e) =>
                  set(
                    "smpNumFrom",
                    Math.max(1, Math.min(1019, parseInt(e.target.value) || 19)),
                  )
                }
              />
            </div>
          </div>

          <h3
            style={{
              margin: "16px 0 6px",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
            }}
          >
            Force to reset
          </h3>
          <div className="row" style={{ gap: 14, marginBottom: 10 }}>
            <div className="checkbox-row">
              <input
                type="checkbox"
                checked={opts.forceOscCat}
                onChange={(e) => set("forceOscCat", e.target.checked)}
              />
              <label>Force OSC category</label>
            </div>
            <div className="checkbox-row">
              <input
                type="checkbox"
                checked={opts.forceLoopType}
                onChange={(e) => set("forceLoopType", e.target.checked)}
              />
              <label>Force loop type</label>
            </div>
            <div className="checkbox-row">
              <input
                type="checkbox"
                checked={opts.forcePlus12dB}
                onChange={(e) => set("forcePlus12dB", e.target.checked)}
              />
              <label>Force +12 dB level</label>
            </div>
          </div>

          <h3
            style={{
              margin: "16px 0 6px",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
            }}
          >
            Stereo → Mono conversion
          </h3>
          <div className="row" style={{ gap: 14, marginBottom: 10 }}>
            <div className="checkbox-row">
              <input
                type="checkbox"
                checked={opts.forceMono}
                onChange={(e) => set("forceMono", e.target.checked)}
              />
              <label>Force mono (convert stereo samples)</label>
            </div>
          </div>
          <div className="field">
            <label>
              Mix: -1 (full Left) · 0 (center) · +1 (full Right) — current:{" "}
              {opts.monoMix.toFixed(2)}
            </label>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={opts.monoMix}
              onChange={(e) => set("monoMix", parseFloat(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
