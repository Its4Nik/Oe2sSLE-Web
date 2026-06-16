// Exchange-sample modal — pick which sample to swap with.

import { E2sSample } from "../types";

interface Props {
  samples: E2sSample[];
  selectedIndex: number;
  onPick: (otherIndex: number) => void;
  onClose: () => void;
}

export function ExchangeSampleModal({
  samples,
  selectedIndex,
  onPick,
  onClose,
}: Props) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560 }}
      >
        <div className="modal-header">
          <span className="title">Exchange sample</span>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
        </div>
        <div className="modal-body">
          <p className="muted" style={{ marginTop: 0 }}>
            Pick another sample to swap with sample #{selectedIndex + 1} ("
            {samples[selectedIndex]?.esli.oscName || "<unnamed>"}"). Both
            samples' OSC numbers will be exchanged.
          </p>
          <div
            style={{
              maxHeight: 360,
              overflow: "auto",
              border: "1px solid var(--border-0)",
              borderRadius: 4,
            }}
          >
            {samples.map((s, i) => (
              <button
                type="button"
                key={`${s.sourceAddress}-IDX-${Number(i)}`}
                disabled={i === selectedIndex}
                onClick={() => onPick(i)}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  background:
                    i === selectedIndex ? "var(--accent-bg)" : "transparent",
                  border: "none",
                  borderBottom: "1px solid var(--border-0)",
                  borderRadius: 0,
                  padding: "8px 12px",
                  cursor: i === selectedIndex ? "not-allowed" : "pointer",
                  color: "var(--text-0)",
                  fontFamily: "var(--mono)",
                  fontSize: 12,
                }}
              >
                <span className="muted">#{i + 1}</span> · OSC{" "}
                {s.esli.osc0Index + 1} · {s.esli.oscName || "<unnamed>"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
