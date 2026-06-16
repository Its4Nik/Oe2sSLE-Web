// Export options modal — toggles smpl / cue chunk inclusion when exporting WAVs.

import { useState } from "react";
import { DEFAULT_EXPORT_OPTIONS, ExportOptions } from "../types";

interface Props {
  initial: ExportOptions;
  onSave: (opts: ExportOptions) => void;
  onClose: () => void;
}

export function ExportOptionsModal({ initial, onSave, onClose }: Props) {
  const [opts, setOpts] = useState<ExportOptions>({
    ...DEFAULT_EXPORT_OPTIONS,
    ...initial,
  });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 480 }}
      >
        <div className="modal-header">
          <span className="title">Export Options (WAV)</span>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(opts)}>
            Save
          </button>
        </div>
        <div className="modal-body">
          <p className="muted" style={{ marginTop: 0 }}>
            These options control which optional chunks are added to WAV files
            when exporting samples. The electribe's own{" "}
            <code className="mono">korg/esli</code> chunk is always included.
          </p>
          <div className="checkbox-row" style={{ marginBottom: 10 }}>
            <input
              type="checkbox"
              id="exp-smpl"
              checked={opts.exportSmpl}
              onChange={(e) =>
                setOpts((o) => ({ ...o, exportSmpl: e.target.checked }))
              }
            />
            <label htmlFor="exp-smpl">
              Include <code className="mono">smpl</code> chunk (start/loop/end
              points for DAWs)
            </label>
          </div>
          <div className="checkbox-row" style={{ marginBottom: 10 }}>
            <input
              type="checkbox"
              id="exp-cue"
              checked={opts.exportCue}
              onChange={(e) =>
                setOpts((o) => ({ ...o, exportCue: e.target.checked }))
              }
            />
            <label htmlFor="exp-cue">
              Include <code className="mono">cue</code> chunk (slice positions
              for DAWs)
            </label>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Note: <code className="mono">smpl</code> is only emitted if loop
            start &lt; end (i.e. the sample is looped).
            <code className="mono"> cue</code> is only emitted if at least one
            non-empty slice exists.
          </div>
        </div>
      </div>
    </div>
  );
}
