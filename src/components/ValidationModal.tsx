// Validation report modal — shows errors / warnings / infos from validateAllFile().

import type { ValidationResult } from "../types";

interface Props {
  result: ValidationResult;
  onClose: () => void;
}

export function ValidationModal({ result, onClose }: Props) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 800 }}
      >
        <div className="modal-header">
          <span className={`tag ${result.ok ? "green" : "red"}`}>
            {result.ok ? "VALID" : "INVALID"}
          </span>
          <span className="title">Validation Report</span>
          <span className="muted">
            {result.errors.length} error(s) · {result.warnings.length}{" "}
            warning(s) · {result.infos.length} info
          </span>
          <span className="spacer" />
          <button onClick={onClose}>Close</button>
        </div>
        <div className="modal-body">
          <div className="validation-list">
            {result.errors.length === 0 &&
              result.warnings.length === 0 &&
              result.infos.length === 0 && (
                <div className="muted" style={{ padding: 12 }}>
                  No issues found. The file appears to be syntactically valid.
                </div>
              )}
            {[...result.errors, ...result.warnings, ...result.infos].map(
              (issue, i) => (
                <div
                  key={i}
                  className={`item ${issue.level === "error" ? "error" : issue.level === "warning" ? "warn" : "info"}`}
                >
                  <span className="level">{issue.level}</span>
                  <span>
                    {issue.scope === "sample" &&
                    issue.sampleIndex !== undefined ? (
                      <span className="mono muted">
                        [Sample #{issue.sampleIndex + 1}]{" "}
                      </span>
                    ) : (
                      <span className="mono muted">[File] </span>
                    )}
                    {issue.message}
                  </span>
                </div>
              ),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
