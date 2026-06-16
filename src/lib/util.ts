// Misc utility functions used across the UI.

import type { E2sSample } from "../types";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 1) return `${(seconds * 1000).toFixed(1)} ms`;
  if (seconds < 60) return `${seconds.toFixed(2)} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}m ${s.toFixed(1)}s`;
}

export function sampleDurationSeconds(sample: E2sSample): number {
  const frames = sample.data.length / Math.max(1, sample.fmt.blockAlign);
  return frames / Math.max(1, sample.fmt.samplesPerSec);
}

// Trigger a browser download of a binary blob.
export function downloadBlob(
  data: Uint8Array | Blob,
  filename: string,
  mime = "application/octet-stream",
) {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([data.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Read a File object into a Uint8Array.
export function readFileBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

// Sanitize an arbitrary string into a valid OSC name (16-char ASCII, with the
// electribe's limited character set).
export function sanitizeOscName(name: string): string {
  let out = "";
  for (let i = 0; i < name.length && out.length < 16; i++) {
    const code = name.charCodeAt(i);
    // Allow space + printable ASCII 32..126
    if (code >= 32 && code <= 126) out += name[i];
  }
  return out;
}

// Convert a Uint8Array to a hex string (for diagnostics).
export function toHex(bytes: Uint8Array, max = 64): string {
  let out = "";
  for (let i = 0; i < Math.min(max, bytes.length); i++) {
    out += bytes[i].toString(16).padStart(2, "0");
    if (i < Math.min(max, bytes.length) - 1) out += " ";
  }
  if (bytes.length > max) out += ` … (${bytes.length} bytes total)`;
  return out;
}

// Generate a short, sortable id.
let _id = 0;
export function nextId(): string {
  _id++;
  return `id-${Date.now().toString(36)}-${_id.toString(36)}`;
}
