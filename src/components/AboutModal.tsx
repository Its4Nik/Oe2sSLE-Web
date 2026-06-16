// About / Help modal — describes the format, links to upstream, lists features.

interface Props {
  onClose: () => void;
}

export function AboutModal({ onClose }: Props) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 760 }}
      >
        <div className="modal-header">
          <span className="title">About Oe2sSLE Web</span>
          <span className="spacer" />
          <button onClick={onClose}>Close</button>
        </div>
        <div className="modal-body" style={{ fontSize: 13 }}>
          <p>
            A browser-based port of{" "}
            <a
              href="https://github.com/JonathanTaquet/Oe2sSLE"
              target="_blank"
              rel="noreferrer"
            >
              Jonathan Taquet's Oe2sSLE
            </a>{" "}
            — an editor for the KORG Electribe Sampler{" "}
            <code className="mono">e2sSample.all</code> sample library format.
            All processing happens locally in your browser; nothing is uploaded
            to a server.
          </p>

          <h3
            style={{
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
              marginBottom: 6,
            }}
          >
            Supported operations
          </h3>
          <ul style={{ marginTop: 0, paddingLeft: 20 }}>
            <li>
              Upload / download <code className="mono">.all</code> files with
              full round-trip fidelity.
            </li>
            <li>
              Validate file syntax: header magic, RIFF structure, esli size, fmt
              checks, point consistency, duplicates.
            </li>
            <li>
              Edit per-sample: OSC number, name (16-char ASCII), category,
              one-shot, +12 dB, tune, frequency, play volume.
            </li>
            <li>
              Edit per-sample start / loop / end points by dragging on the
              waveform.
            </li>
            <li>
              Edit up to 64 slices with start / length / attack / amplitude.
            </li>
            <li>
              Edit 64-step slice sequence (Off / 0–63) with click-to-cycle.
            </li>
            <li>Trim sample (delete data outside Start–End).</li>
            <li>Stereo → mono conversion with adjustable L/R mix.</li>
            <li>
              Import WAV (8/16/24-bit PCM) with optional smpl/cue → loop/slices
              mapping.
            </li>
            <li>
              Import another <code className="mono">.all</code> library (samples
              are appended).
            </li>
            <li>
              Export individual samples or all samples as WAV (with optional
              smpl/cue chunks).
            </li>
            <li>
              Playback: full sample, loop-aware (start → end → loop), or single
              slice.
            </li>
            <li>
              Reorder: exchange, swap up/down by 1/10/100, move to next free
              slot.
            </li>
            <li>
              Statistics: total memory used vs electribe limit, sample count,
              mono/stereo split.
            </li>
            <li>Search/filter by name, OSC number, or category.</li>
          </ul>

          <h3
            style={{
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
              marginBottom: 6,
              marginTop: 16,
            }}
          >
            Extra features (beyond upstream)
          </h3>
          <ul style={{ marginTop: 0, paddingLeft: 20 }}>
            <li>Live validator with categorized error/warning/info report.</li>
            <li>
              Dark, modern UI with waveform visualization and slice preview
              overlay.
            </li>
            <li>
              Drag-and-drop .all / WAV files anywhere on the upload screen.
            </li>
            <li>
              Keyboard-free slice step editing (click to cycle, right-click for
              Off).
            </li>
            <li>
              Per-sample parse-error recovery — broken samples don't kill the
              whole library.
            </li>
            <li>One-click "New empty library" to author from scratch.</li>
            <li>
              Memory usage indicator with red warning when electribe limit is
              exceeded.
            </li>
            <li>
              Full undo / redo history with edit coalescing for spinner / drag
              operations.
            </li>
            <li>
              16+ keyboard shortcuts for power-user editing without touching the
              mouse.
            </li>
            <li>
              Sticky first column + sticky header in the sample grid for
              navigating large libraries.
            </li>
            <li>
              Per-sample "Duplicate" action (Ctrl+D) for quickly creating
              variations.
            </li>
          </ul>

          <h3
            style={{
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
              marginBottom: 6,
              marginTop: 16,
            }}
          >
            Keyboard shortcuts
          </h3>
          <table
            style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}
          >
            <tbody>
              {(
                [
                  [["Ctrl/Cmd", "Z"], "Undo"],
                  [["Ctrl/Cmd", "Y"], "Redo (or Ctrl/Cmd+Shift+Z)"],
                  [
                    ["Ctrl/Cmd", "S"],
                    "Save .all file (overrides browser save)",
                  ],
                  [["Ctrl/Cmd", "O"], "Open .all file picker"],
                  [["Ctrl/Cmd", "F"], "Focus the search box"],
                  [
                    ["Ctrl/Cmd", "E"],
                    "Edit selected sample (open editor modal)",
                  ],
                  [["Ctrl/Cmd", "D"], "Duplicate selected sample"],
                  [["Ctrl/Cmd", "Enter"], "Run validation"],
                  [["↑", "↓"], "Move selection up / down"],
                  [["Ctrl/Cmd", "↑"], "Swap selected sample up by 1"],
                  [["Ctrl/Cmd", "↓"], "Swap selected sample down by 1"],
                  [["Ctrl/Cmd", "Shift", "↑"], "Swap selected sample up by 10"],
                  [
                    ["Ctrl/Cmd", "Shift", "↓"],
                    "Swap selected sample down by 10",
                  ],
                  [
                    ["Ctrl/Cmd", "Alt", "↑"],
                    "Move selected sample to previous free OSC slot",
                  ],
                  [
                    ["Ctrl/Cmd", "Alt", "↓"],
                    "Move selected sample to next free OSC slot",
                  ],
                  [["Space"], "Play / stop selected sample"],
                  [["Enter"], "Edit selected sample (same as Ctrl+E)"],
                  [["Delete"], "Delete selected sample"],
                  [["?"], "Open this About / Help modal"],
                  [["Esc"], "Close modal · clear selection"],
                ] as [string[], string][]
              ).map(([keys, desc], i) => (
                <tr
                  key={i}
                  style={{ borderBottom: "1px solid var(--border-0)" }}
                >
                  <td style={{ padding: "5px 8px", width: "45%" }}>
                    {keys.map((k, j) => (
                      <span key={j}>
                        {j > 0 && (
                          <span
                            style={{ color: "var(--text-2)", margin: "0 2px" }}
                          >
                            +
                          </span>
                        )}
                        <kbd className="kbd">{k}</kbd>
                      </span>
                    ))}
                  </td>
                  <td style={{ padding: "5px 8px", color: "var(--text-1)" }}>
                    {desc}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 11, marginTop: 8 }}>
            Tip: shortcuts are disabled while typing in a text field, except for
            Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+S, and Esc, which always work.
          </p>

          <h3
            style={{
              fontSize: 12,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-2)",
              marginBottom: 6,
              marginTop: 16,
            }}
          >
            Tech stack
          </h3>
          <p style={{ marginTop: 0 }}>
            Built with{" "}
            <a href="https://bun.sh" target="_blank" rel="noreferrer">
              Bun
            </a>
            , Vite, React and TypeScript. Audio playback via the Web Audio API.
            Binary parsing via hand-written{" "}
            <code className="mono">DataView</code> readers.
          </p>

          <p className="muted" style={{ fontSize: 11, marginTop: 16 }}>
            This is an independent port. The original Oe2sSLE is licensed GPLv3
            — please respect its terms if you redistribute this code.
          </p>
        </div>
      </div>
    </div>
  );
}
