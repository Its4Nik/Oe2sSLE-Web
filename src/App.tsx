import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_EXPORT_OPTIONS,
  DEFAULT_IMPORT_OPTIONS,
  E2sSample,
  E2sSampleAll,
  ExportOptions,
  ImportOptions,
  NUM_TO_OSC_CATEGORY,
  OSC_CATEGORIES,
  OSC_CATEGORY_TO_NUM,
  OSCCategory,
  ValidationResult,
  WAV_DATA_MAX_SIZE,
} from "./types";
import {
  parseAllFile,
  serializeAllFile,
  serializeSampleAsWav,
  serializeSample,
} from "./lib/es2Format";
import { validateAllFile } from "./lib/validator";
import { findFreeOscNumber, importWavFile } from "./lib/wavImport";
import { decodePcm16, playFullSample, PlaybackHandle } from "./lib/audio";
import {
  downloadBlob,
  formatBytes,
  formatDuration,
  readFileBytes,
  sampleDurationSeconds,
  sanitizeOscName,
} from "./lib/util";
import { useToasts } from "./lib/useToasts";
import { useHistory } from "./lib/useHistory";
import { SampleEditorModal } from "./components/SampleEditorModal";
import { ValidationModal } from "./components/ValidationModal";
import { ImportOptionsModal } from "./components/ImportOptionsModal";
import { ExportOptionsModal } from "./components/ExportOptionsModal";
import { StereoToMonoModal } from "./components/StereoToMonoModal";
import { AboutModal } from "./components/AboutModal";
import { ExchangeSampleModal } from "./components/ExchangeSampleModal";

type ModalState =
  | { kind: "none" }
  | { kind: "editor"; sampleIndex: number }
  | { kind: "validation"; result: ValidationResult }
  | { kind: "importOptions" }
  | { kind: "exportOptions" }
  | { kind: "stereoToMono"; sampleIndex: number }
  | { kind: "exchange"; sampleIndex: number }
  | { kind: "about" };

// ── Helpers ────────────────────────────────────────────────────────────────
function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    el.isContentEditable
  );
}

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey);

export default function App() {
  const toasts = useToasts();
  // History-backed library state. Every mutation goes through `commitLib`.
  const libHist = useHistory<E2sSampleAll | null>(null);
  const lib = libHist.state;
  const [originalFileName, setOriginalFileName] =
    useState<string>("e2sSample.all");
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<number>(-1);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalState>({ kind: "none" });
  const [importOpts, setImportOpts] = useState<ImportOptions>({
    ...DEFAULT_IMPORT_OPTIONS,
  });
  const [exportOpts, setExportOpts] = useState<ExportOptions>({
    ...DEFAULT_EXPORT_OPTIONS,
  });
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number>(-1);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wavInputRef = useRef<HTMLInputElement>(null);
  const allImportInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // ── History-aware setter ──────────────────────────────────────────────
  // All lib mutations must go through this so undo/redo stays consistent.
  const commitLib = useCallback(
    (
      next:
        | E2sSampleAll
        | null
        | ((prev: E2sSampleAll | null) => E2sSampleAll | null),
      opts?: { coalesce?: string; replace?: boolean },
    ) => {
      libHist.commit(next, opts);
      setDirty(true);
    },
    [libHist],
  );

  // When user undoes/redoes, mark dirty unless we're back at the initial state.
  useEffect(() => {
    if (libHist.depth.past > 0 || libHist.depth.future > 0) setDirty(true);
  }, [libHist.depth.past, libHist.depth.future]);

  // ── File loading ──────────────────────────────────────────────────────
  async function loadAllFile(file: File) {
    try {
      const bytes = await readFileBytes(file);
      const parsed = parseAllFile(bytes);
      libHist.reset(parsed);
      setOriginalFileName(file.name || "e2sSample.all");
      setDirty(false);
      setSelected(-1);
      const result = validateAllFile(bytes);
      setValidation(result);
      toasts.success(
        `Loaded ${parsed.samples.length} sample(s) from ${file.name}`,
      );
      if (parsed.loadErrors > 0) {
        toasts.error(
          `${parsed.loadErrors} sample(s) failed to parse — see validation report.`,
        );
      }
      if (result.errors.length > 0) {
        toasts.warn(
          `${result.errors.length} validation error(s) detected — click "Validate" for details.`,
        );
      }
    } catch (e) {
      toasts.error(
        `Failed to load file: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // Expose a debug hook on window so the UI can be driven from devtools / tests.
  useEffect(() => {
    (window as any).oe2ssleLoadFile = loadAllFile;
    (window as any).oe2ssleLoadBytes = async (
      bytes: Uint8Array,
      name: string,
    ) => {
      const file = new File([bytes.slice().buffer as ArrayBuffer], name, {
        type: "application/octet-stream",
      });
      await loadAllFile(file);
    };
    return () => {
      delete (window as any).oe2ssleLoadFile;
      delete (window as any).oe2ssleLoadBytes;
    };
  });

  async function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) await loadAllFile(file);
    e.target.value = "";
  }

  // ── Drag & drop ───────────────────────────────────────────────────────
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadAllFile(file);
  }

  // ── Actions ───────────────────────────────────────────────────────────
  function newLibrary() {
    if (
      dirty &&
      !confirm("Discard unsaved changes and create a new empty library?")
    )
      return;
    libHist.reset({ samples: [], loadErrors: 0 });
    setOriginalFileName("e2sSample.all");
    setDirty(false);
    setSelected(-1);
    setValidation(null);
    toasts.info("Created new empty library.");
  }

  function downloadAll() {
    if (!lib) return;
    try {
      const bytes = serializeAllFile(lib);
      downloadBlob(
        bytes,
        originalFileName || "e2sSample.all",
        "application/octet-stream",
      );
      setDirty(false);
      toasts.success(
        `Downloaded ${originalFileName} (${formatBytes(bytes.length)})`,
      );
    } catch (e) {
      toasts.error(
        `Failed to serialize: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  function runValidation() {
    if (!lib) return;
    try {
      const bytes = serializeAllFile(lib);
      const result = validateAllFile(bytes);
      setValidation(result);
      setModal({ kind: "validation", result });
    } catch (e) {
      toasts.error(
        `Cannot validate: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // ── Sample mutation helpers ──────────────────────────────────────────
  function updateSample(idx: number, updated: E2sSample, coalesceKey?: string) {
    commitLib(
      (prev) => {
        if (!prev) return prev;
        const samples = prev.samples.slice();
        samples[idx] = updated;
        return { ...prev, samples };
      },
      coalesceKey ? { coalesce: `${coalesceKey}:${idx}` } : undefined,
    );
  }

  function deleteSample(idx: number) {
    if (!lib) return;
    if (
      !confirm(
        `Delete sample #${idx + 1} ("${lib.samples[idx].esli.oscName || "<unnamed>"}")? You can undo with Ctrl+Z.`,
      )
    )
      return;
    commitLib((prev) => {
      if (!prev) return prev;
      const samples = prev.samples.slice();
      samples.splice(idx, 1);
      return { ...prev, samples };
    });
    if (selected === idx) setSelected(-1);
    else if (selected > idx) setSelected(selected - 1);
    toasts.info("Sample deleted.");
  }

  function duplicateSample(idx: number) {
    if (!lib) return;
    const src = lib.samples[idx];
    if (!src) return;
    const usedOscNumbers = new Set(lib.samples.map((s) => s.esli.osc0Index));
    const freeOsc = findFreeOscNumber(usedOscNumbers, src.esli.osc0Index + 2);
    // Deep-copy sample (data is Uint8Array, esli.raw is Uint8Array, etc.)
    const copy: E2sSample = {
      ...src,
      fmt: {
        ...src.fmt,
        otherFieldsRaw: src.fmt.otherFieldsRaw
          ? src.fmt.otherFieldsRaw.slice()
          : null,
      },
      data: src.data.slice(),
      esli: {
        ...src.esli,
        raw: src.esli.raw.slice(),
        slices: src.esli.slices.map((s) => ({ ...s })),
        sliceSteps: src.esli.sliceSteps.slice(),
        osc0Index: freeOsc - 1,
        osc0Index1: freeOsc - 1,
        oscName: sanitizeOscName(
          (src.esli.oscName || "copy").slice(0, 14) + "_c",
        ),
      },
      smpl: src.smpl ? src.smpl.slice() : null,
      cue: src.cue ? src.cue.slice() : null,
      extraChunks: src.extraChunks.map((c) => ({
        id: c.id,
        data: c.data.slice(),
      })),
      sourceAddress: 0,
      parseError: null,
    };
    commitLib((prev) => {
      if (!prev) return prev;
      const samples = prev.samples.slice();
      samples.splice(idx + 1, 0, copy);
      return { ...prev, samples };
    });
    setSelected(idx + 1);
    toasts.success(`Duplicated → OSC #${freeOsc}`);
  }

  function clearAll() {
    if (!lib) return;
    if (
      !confirm("Remove ALL samples from the library? You can undo with Ctrl+Z.")
    )
      return;
    commitLib(() => ({ samples: [], loadErrors: 0 }));
    setSelected(-1);
    toasts.info("Library cleared.");
  }

  // ── WAV import ────────────────────────────────────────────────────────
  async function onWavInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!lib) return;
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;

    const usedOscNumbers = new Set(lib.samples.map((s) => s.esli.osc0Index));
    const newSamples: E2sSample[] = [];
    let nextOsc = importOpts.smpNumFrom;
    const allWarnings: string[] = [];

    for (const file of files) {
      try {
        const bytes = await readFileBytes(file);
        const baseName = file.name
          .replace(/\.wav$/i, "")
          .replace(/\.wave$/i, "");
        const result = importWavFile(bytes, baseName, importOpts);
        const oscNum = findFreeOscNumber(usedOscNumbers, nextOsc);
        result.sample.esli.osc0Index = oscNum - 1;
        result.sample.esli.osc0Index1 = oscNum - 1;
        usedOscNumbers.add(oscNum - 1);
        nextOsc = oscNum + 1;
        newSamples.push(result.sample);
        if (result.warnings.length)
          allWarnings.push(`${file.name}: ${result.warnings.join("; ")}`);
      } catch (err) {
        toasts.error(
          `Failed to import ${file.name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    if (newSamples.length) {
      commitLib((prev) =>
        prev ? { ...prev, samples: [...prev.samples, ...newSamples] } : prev,
      );
      toasts.success(`Imported ${newSamples.length} WAV file(s).`);
      allWarnings.forEach((w) => toasts.warn(w, 6000));
    }
  }

  // ── .all library import ───────────────────────────────────────────────
  async function onAllImportChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!lib) return;
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const bytes = await readFileBytes(file);
      const other = parseAllFile(bytes);
      const usedOscNumbers = new Set(lib.samples.map((s) => s.esli.osc0Index));
      let nextOsc = importOpts.smpNumFrom;
      const appended: E2sSample[] = [];
      for (const s of other.samples) {
        if (s.parseError) continue;
        const oscNum = findFreeOscNumbers(usedOscNumbers, nextOsc);
        s.esli.osc0Index = oscNum - 1;
        s.esli.osc0Index1 = oscNum - 1;
        usedOscNumbers.add(oscNum - 1);
        nextOsc = oscNum + 1;
        appended.push(s);
      }
      if (appended.length) {
        commitLib((prev) =>
          prev ? { ...prev, samples: [...prev.samples, ...appended] } : prev,
        );
        toasts.success(
          `Imported ${appended.length} sample(s) from ${file.name}.`,
        );
      }
      if (other.loadErrors > 0) {
        toasts.warn(
          `${other.loadErrors} sample(s) in ${file.name} failed to parse and were skipped.`,
        );
      }
    } catch (err) {
      toasts.error(
        `Failed to import library: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  function findFreeOscNumbers(used: Set<number>, from: number): number {
    return findFreeOscNumber(used, from);
  }

  // ── Export ────────────────────────────────────────────────────────────
  function exportSample(idx: number) {
    if (!lib) return;
    const s = lib.samples[idx];
    const wav = serializeSampleAsWav(s, exportOpts);
    const name = (s.esli.oscName || `sample_${idx + 1}`).replace(
      /[^a-zA-Z0-9_\-]/g,
      "_",
    );
    downloadBlob(wav, `${name}.wav`, "audio/wav");
    toasts.success(`Exported ${name}.wav`);
  }

  function exportAllAsWav() {
    if (!lib || lib.samples.length === 0) return;
    if (
      lib.samples.length > 5 &&
      !confirm(
        `This will trigger ${lib.samples.length} separate downloads. Continue?`,
      )
    ) {
      return;
    }
    lib.samples.forEach((_s, idx) => {
      setTimeout(() => exportSample(idx), idx * 250);
    });
  }

  // ── Move / swap ───────────────────────────────────────────────────────
  function swapSamples(i: number, j: number) {
    if (
      !lib ||
      i < 0 ||
      j < 0 ||
      i >= lib.samples.length ||
      j >= lib.samples.length
    )
      return;
    commitLib((prev) => {
      if (!prev) return prev;
      const samples = prev.samples.slice();
      const oscI = samples[i].esli.osc0Index;
      const oscJ = samples[j].esli.osc0Index;
      samples[i] = {
        ...samples[i],
        esli: { ...samples[i].esli, osc0Index: oscJ, osc0Index1: oscJ },
      };
      samples[j] = {
        ...samples[j],
        esli: { ...samples[j].esli, osc0Index: oscI, osc0Index1: oscI },
      };
      [samples[i], samples[j]] = [samples[j], samples[i]];
      return { ...prev, samples };
    });
  }

  function swapBy(delta: number, count: number) {
    if (selected < 0 || !lib) return;
    let idx = selected;
    for (let i = 0; i < count; i++) {
      const target = idx + delta;
      if (target < 0 || target >= lib.samples.length) break;
      swapSamples(idx, target);
      idx = target;
    }
    setSelected(idx);
  }

  function moveToFreeSlot(delta: number) {
    if (selected < 0 || !lib) return;
    const usedOsc = new Set(
      lib.samples.map((s, i) => (i === selected ? -1 : s.esli.osc0Index)),
    );
    const cur = lib.samples[selected].esli.osc0Index;
    let target = cur + delta;
    while (target >= 0 && target < 1020) {
      if (!usedOsc.has(target)) {
        commitLib((prev) => {
          if (!prev) return prev;
          const samples = prev.samples.slice();
          samples[selected] = {
            ...samples[selected],
            esli: {
              ...samples[selected].esli,
              osc0Index: target,
              osc0Index1: target,
            },
          };
          return { ...prev, samples };
        });
        return;
      }
      target += delta;
    }
    toasts.warn("No free slot in that direction.");
  }

  // ── OSC number editing ────────────────────────────────────────────────
  function setOscNumber(idx: number, newOsc1Based: number, coalesce = false) {
    if (!lib) return;
    const newOsc0 = newOsc1Based - 1;
    if (newOsc0 < 0 || newOsc0 >= 1020) return;
    const samples = lib.samples.slice();
    const cur = samples[idx].esli.osc0Index;
    if (newOsc0 === cur) return;
    const collideIdx = samples.findIndex(
      (s, i) => i !== idx && s.esli.osc0Index === newOsc0,
    );
    if (collideIdx >= 0) {
      samples[idx] = {
        ...samples[idx],
        esli: { ...samples[idx].esli, osc0Index: newOsc0, osc0Index1: newOsc0 },
      };
      samples[collideIdx] = {
        ...samples[collideIdx],
        esli: { ...samples[collideIdx].esli, osc0Index: cur, osc0Index1: cur },
      };
    } else {
      samples[idx] = {
        ...samples[idx],
        esli: { ...samples[idx].esli, osc0Index: newOsc0, osc0Index1: newOsc0 },
      };
    }
    commitLib(
      () => ({ ...lib, samples }),
      coalesce ? { coalesce: `oscnum:${idx}` } : undefined,
    );
  }

  // ── Trim ──────────────────────────────────────────────────────────────
  function trimSample(idx: number) {
    if (!lib) return;
    const s = lib.samples[idx];
    const blockAlign = Math.max(1, s.fmt.blockAlign);
    const startFrame = Math.floor(s.esli.oscStartPointAddress / blockAlign);
    const endFrame = Math.floor(
      (s.esli.oscStartPointAddress + s.esli.oscEndPointOffset) / blockAlign,
    );
    const smplLen = Math.max(0, endFrame - startFrame + 1);
    const byteOffset = startFrame * blockAlign;
    const byteLen = smplLen * blockAlign;
    const newData = s.data.slice(byteOffset, byteOffset + byteLen);
    const updated: E2sSample = {
      ...s,
      data: newData,
      esli: {
        ...s.esli,
        oscStartPointAddress: Math.max(
          0,
          s.esli.oscStartPointAddress - byteOffset,
        ),
        oscLoopStartPointOffset: Math.min(
          s.esli.oscLoopStartPointOffset,
          byteLen - blockAlign,
        ),
        oscEndPointOffset: Math.min(
          s.esli.oscEndPointOffset,
          byteLen - blockAlign,
        ),
        wavDataSize: newData.length,
        slices: s.esli.slices.map((sl) => {
          const newLength = Math.max(
            0,
            Math.min(sl.length, sl.length + sl.start),
          );
          const newStart = Math.max(0, sl.start);
          if (newStart > smplLen - 1)
            return { start: 0, length: 0, attackLength: 0, amplitude: 0 };
          return {
            ...sl,
            start: newStart,
            length: Math.min(newLength, smplLen - newStart),
          };
        }),
      },
    };
    updateSample(idx, updated);
    toasts.success("Sample trimmed.");
  }

  // ── Playback ──────────────────────────────────────────────────────────
  function stopPlayback() {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setPlayingIdx(-1);
  }
  function togglePlay(idx: number) {
    if (!lib) return;
    if (playingIdx === idx) {
      stopPlayback();
      return;
    }
    stopPlayback();
    playbackRef.current = playFullSample(lib.samples[idx], () =>
      setPlayingIdx(-1),
    );
    setPlayingIdx(idx);
  }
  useEffect(() => () => stopPlayback(), []);

  // ── Undo / redo handlers (also reset selection if its row disappeared) ─
  function handleUndo() {
    if (!libHist.canUndo) return;
    libHist.undo();
    setDirty(true);
    toasts.info("Undo", 1500);
  }
  function handleRedo() {
    if (!libHist.canRedo) return;
    libHist.redo();
    setDirty(true);
    toasts.info("Redo", 1500);
  }

  // ── Filtering ─────────────────────────────────────────────────────────
  const filteredIndices = useMemo(() => {
    if (!lib) return [];
    const q = search.trim().toLowerCase();
    if (!q) return lib.samples.map((_, i) => i);
    return lib.samples
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => {
        const cat = NUM_TO_OSC_CATEGORY[s.esli.oscCategory] ?? "";
        return (
          s.esli.oscName.toLowerCase().includes(q) ||
          String(s.esli.osc0Index + 1).includes(q) ||
          cat.toLowerCase().includes(q)
        );
      })
      .map(({ i }) => i);
  }, [lib, search]);

  // ── Statistics ────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    if (!lib)
      return {
        count: 0,
        totalSize: 0,
        mono: 0,
        stereo: 0,
        totalDuration: 0,
        overLimit: false,
      };
    let totalSize = 0;
    let mono = 0;
    let stereo = 0;
    let totalDuration = 0;
    for (const s of lib.samples) {
      totalSize += s.data.length;
      if (s.fmt.channels >= 2) stereo++;
      else mono++;
      totalDuration += sampleDurationSeconds(s);
    }
    return {
      count: lib.samples.length,
      totalSize,
      mono,
      stereo,
      totalDuration,
      overLimit: totalSize > WAV_DATA_MAX_SIZE,
    };
  }, [lib]);

  // ── Keyboard shortcuts ───────────────────────────────────────────────
  const handlersRef = useRef({
    handleUndo,
    handleRedo,
    downloadAll,
    runValidation,
    newLibrary,
    deleteSample,
    duplicateSample,
    togglePlay,
    stopPlayback,
    swapBy,
    moveToFreeSlot,
    setSelected,
    setModal,
    fileInputRef,
    searchRef,
    lib,
    selected,
    modal,
    playingIdx,
  });
  handlersRef.current = {
    handleUndo,
    handleRedo,
    downloadAll,
    runValidation,
    newLibrary,
    deleteSample,
    duplicateSample,
    togglePlay,
    stopPlayback,
    swapBy,
    moveToFreeSlot,
    setSelected,
    setModal,
    fileInputRef,
    searchRef,
    lib,
    selected,
    modal,
    playingIdx,
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const h = handlersRef.current;
      const typing = isTextInput(e.target);
      const modalOpen = h.modal.kind !== "none";

      // Escape works everywhere — closes modal or clears selection.
      if (e.key === "Escape") {
        if (modalOpen) {
          h.setModal({ kind: "none" });
          e.preventDefault();
        } else if (h.selected >= 0) {
          h.setSelected(-1);
          e.preventDefault();
        }
        return;
      }

      // Ctrl/Cmd+S — save (prevent browser save dialog) — works even when typing.
      if (mod(e) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        h.downloadAll();
        return;
      }

      // Ctrl/Cmd+Z / Y — undo/redo — works even when typing (so you can undo
      // text field content). Coalescing keeps text input sensible.
      if (mod(e) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        h.handleUndo();
        return;
      }
      if (
        mod(e) &&
        (e.key.toLowerCase() === "y" ||
          (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        h.handleRedo();
        return;
      }

      // When a modal is open OR focus is in a text input, ignore the rest.
      if (modalOpen || typing) return;

      // Ctrl/Cmd+O — open file
      if (mod(e) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        h.fileInputRef.current?.click();
        return;
      }
      // Ctrl/Cmd+F — focus search
      if (mod(e) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        h.searchRef.current?.focus();
        h.searchRef.current?.select();
        return;
      }
      // Ctrl/Cmd+E — edit selected
      if (mod(e) && e.key.toLowerCase() === "e") {
        e.preventDefault();
        if (h.selected >= 0 && h.lib)
          h.setModal({ kind: "editor", sampleIndex: h.selected });
        return;
      }
      // Ctrl/Cmd+D — duplicate selected
      if (mod(e) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (h.selected >= 0 && h.lib) h.duplicateSample(h.selected);
        return;
      }
      // ? — show about/help
      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        h.setModal({ kind: "about" });
        return;
      }
      // Ctrl/Cmd+Enter — validate
      if (mod(e) && e.key === "Enter") {
        e.preventDefault();
        h.runValidation();
        return;
      }

      // No selection needed for these
      if (e.key === " " || e.code === "Space") {
        if (h.selected >= 0 && h.lib) {
          e.preventDefault();
          h.togglePlay(h.selected);
        }
        return;
      }

      // Selection-based shortcuts
      if (h.selected < 0 || !h.lib) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(h.lib.samples.length - 1, h.selected + 1);
        h.setSelected(next);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(0, h.selected - 1);
        h.setSelected(next);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        h.setModal({ kind: "editor", sampleIndex: h.selected });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        h.deleteSample(h.selected);
        return;
      }
      // Ctrl/Cmd+Arrow = swap
      if (mod(e) && e.key === "ArrowUp") {
        e.preventDefault();
        e.shiftKey ? h.swapBy(-1, 10) : h.swapBy(-1, 1);
        return;
      }
      if (mod(e) && e.key === "ArrowDown") {
        e.preventDefault();
        e.shiftKey ? h.swapBy(1, 10) : h.swapBy(1, 1);
        return;
      }
      // Ctrl/Cmd+Shift+ArrowUp/Down = move to free slot
      if (mod(e) && e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        h.moveToFreeSlot(-1);
        return;
      }
      if (mod(e) && e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        h.moveToFreeSlot(1);
        return;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.relatedTarget === null) setDragActive(false);
      }}
      onDrop={onDrop}
    >
      {/* Top bar */}
      <div className="topbar">
        <div className="brand">
          <div className="logo">e2</div>
          <div>
            <div className="title">Oe2sSLE Web</div>
            <div className="subtitle">
              Electribe Sampler e2sSample.all Editor
            </div>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".all"
          onChange={handleFileInput}
          style={{ display: "none" }}
        />
        <input
          ref={wavInputRef}
          type="file"
          accept=".wav,.wave"
          multiple
          onChange={onWavInputChange}
          style={{ display: "none" }}
        />
        <input
          ref={allImportInputRef}
          type="file"
          accept=".all"
          onChange={onAllImportChange}
          style={{ display: "none" }}
        />

        <div className="actions">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="ghost"
            title="Open .all file (Ctrl+O)"
          >
            📂 Open…
          </button>
          <button
            onClick={newLibrary}
            className="ghost"
            title="New empty library"
          >
            ✚ New
          </button>
          <button
            onClick={() => wavInputRef.current?.click()}
            disabled={!lib}
            className="ghost"
            title="Import WAV file(s) as new samples"
          >
            ⤍ Import WAV…
          </button>
          <button
            onClick={() => allImportInputRef.current?.click()}
            disabled={!lib}
            className="ghost"
            title="Append samples from another .all library"
          >
            ⤴ Import .all…
          </button>
          <button
            onClick={() => setModal({ kind: "importOptions" })}
            className="ghost"
          >
            ⚙ Import opts
          </button>
          <button
            onClick={() => setModal({ kind: "exportOptions" })}
            className="ghost"
          >
            ⚙ Export opts
          </button>
          <button
            onClick={exportAllAsWav}
            disabled={!lib || lib.samples.length === 0}
            className="ghost"
          >
            ⤏ Export all WAV
          </button>
          <span className="divider" />
          {/* Undo / Redo */}
          <div className="undo-bar">
            <button
              onClick={handleUndo}
              disabled={!libHist.canUndo}
              className="ghost small"
              title="Undo (Ctrl+Z)"
            >
              ⤺ Undo
            </button>
            <button
              onClick={handleRedo}
              disabled={!libHist.canRedo}
              className="ghost small"
              title="Redo (Ctrl+Y)"
            >
              ⤻ Redo
            </button>
            {(libHist.depth.past > 0 || libHist.depth.future > 0) && (
              <span className="muted" style={{ fontSize: 11 }}>
                {libHist.depth.past}/{libHist.depth.future}
              </span>
            )}
          </div>
          <span className="divider" />
          <button
            onClick={runValidation}
            disabled={!lib}
            className="ghost"
            title="Validate (Ctrl+Enter)"
          >
            ✓ Validate
          </button>
          <button
            onClick={downloadAll}
            disabled={!lib}
            className="primary"
            title="Save .all (Ctrl+S)"
          >
            ⤓ Save .all
          </button>
          <button
            onClick={() => setModal({ kind: "about" })}
            className="ghost"
            title="About / Keyboard shortcuts (?)"
          >
            ?
          </button>
        </div>
      </div>

      {/* Body */}
      {!lib ? (
        <div className="empty-state">
          <div>
            <div className="icon">🎶</div>
            <div className="title">Open an e2sSample.all file to begin</div>
            <div className="desc">
              Drop your <code className="mono">.all</code> file anywhere on this
              window, or click the button below. All processing happens locally
              in your browser — nothing is uploaded to a server.
            </div>
            <div className="row" style={{ justifyContent: "center", gap: 10 }}>
              <button
                className="primary"
                onClick={() => fileInputRef.current?.click()}
              >
                📂 Choose .all file…
              </button>
              <button onClick={newLibrary}>✚ Start with empty library</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="workspace">
          {/* Sidebar */}
          <div className="sidebar">
            <div>
              <h3>Library</h3>
              <div className="stat-grid">
                <div className="stat">
                  <div className="label">File</div>
                  <div
                    className="value"
                    style={{ fontSize: 12 }}
                    title={originalFileName}
                  >
                    {originalFileName.length > 18
                      ? originalFileName.slice(0, 16) + "…"
                      : originalFileName}
                  </div>
                </div>
                <div className="stat">
                  <div className="label">Samples</div>
                  <div className="value">{stats.count}</div>
                </div>
                <div className="stat">
                  <div className="label">Mono / Stereo</div>
                  <div className="value" style={{ fontSize: 13 }}>
                    {stats.mono} / {stats.stereo}
                  </div>
                </div>
                <div className="stat">
                  <div className="label">Total length</div>
                  <div className="value" style={{ fontSize: 13 }}>
                    {formatDuration(stats.totalDuration)}
                  </div>
                </div>
                <div className="stat" style={{ gridColumn: "span 2" }}>
                  <div className="label">Memory used / limit</div>
                  <div
                    className={`value ${stats.overLimit ? "error" : "ok"}`}
                    style={{ fontSize: 13 }}
                  >
                    {formatBytes(stats.totalSize)} /{" "}
                    {formatBytes(WAV_DATA_MAX_SIZE)}
                  </div>
                </div>
              </div>
              {stats.overLimit && (
                <div
                  className="tag red"
                  style={{ marginTop: 6, display: "inline-flex" }}
                >
                  Exceeds Electribe memory limit!
                </div>
              )}
              {dirty && (
                <div
                  className="tag amber"
                  style={{ marginTop: 6, display: "inline-flex" }}
                >
                  ● Unsaved changes
                </div>
              )}
            </div>

            <div>
              <h3>Selected sample</h3>
              {selected < 0 || !lib.samples[selected] ? (
                <div className="muted" style={{ fontSize: 12 }}>
                  Click a row in the table to select it.
                </div>
              ) : (
                <SampleSidebarDetails
                  sample={lib.samples[selected]}
                  onEdit={() =>
                    setModal({ kind: "editor", sampleIndex: selected })
                  }
                  onDelete={() => deleteSample(selected)}
                  onExport={() => exportSample(selected)}
                  onPlay={() => togglePlay(selected)}
                  onDuplicate={() => duplicateSample(selected)}
                  isPlaying={playingIdx === selected}
                />
              )}
            </div>

            <div>
              <h3>Move / swap selected</h3>
              <div className="row" style={{ gap: 4 }}>
                <button
                  className="ghost small"
                  onClick={() => swapBy(-1, 1)}
                  disabled={selected < 0}
                  title="Swap up (Ctrl+↑)"
                >
                  ↑
                </button>
                <button
                  className="ghost small"
                  onClick={() => swapBy(-1, 10)}
                  disabled={selected < 0}
                  title="Swap up by 10 (Ctrl+Shift+↑)"
                >
                  ↑10
                </button>
                <button
                  className="ghost small"
                  onClick={() => swapBy(-1, 100)}
                  disabled={selected < 0}
                  title="Swap up by 100"
                >
                  ↑100
                </button>
                <button
                  className="ghost small"
                  onClick={() => moveToFreeSlot(-1)}
                  disabled={selected < 0}
                  title="Move to previous free slot (Ctrl+Alt+↑)"
                >
                  ▲ free
                </button>
              </div>
              <div className="row" style={{ gap: 4, marginTop: 4 }}>
                <button
                  className="ghost small"
                  onClick={() => swapBy(1, 1)}
                  disabled={selected < 0}
                  title="Swap down (Ctrl+↓)"
                >
                  ↓
                </button>
                <button
                  className="ghost small"
                  onClick={() => swapBy(1, 10)}
                  disabled={selected < 0}
                  title="Swap down by 10 (Ctrl+Shift+↓)"
                >
                  ↓10
                </button>
                <button
                  className="ghost small"
                  onClick={() => swapBy(1, 100)}
                  disabled={selected < 0}
                  title="Swap down by 100"
                >
                  ↓100
                </button>
                <button
                  className="ghost small"
                  onClick={() => moveToFreeSlot(1)}
                  disabled={selected < 0}
                  title="Move to next free slot (Ctrl+Alt+↓)"
                >
                  ▼ free
                </button>
              </div>
              <div className="row" style={{ gap: 4, marginTop: 4 }}>
                <button
                  className="ghost small"
                  onClick={() =>
                    setModal({ kind: "exchange", sampleIndex: selected })
                  }
                  disabled={selected < 0}
                >
                  ⇄ Exchange…
                </button>
                <button
                  className="ghost small"
                  onClick={() => duplicateSample(selected)}
                  disabled={selected < 0}
                  title="Duplicate (Ctrl+D)"
                >
                  ⎘ Duplicate
                </button>
                <button className="danger small" onClick={clearAll}>
                  🗑 Clear all
                </button>
              </div>
            </div>

            <div>
              <h3>Validation</h3>
              {validation ? (
                <div className="row" style={{ gap: 6 }}>
                  <span className={`tag ${validation.ok ? "green" : "red"}`}>
                    {validation.ok ? "VALID" : "INVALID"}
                  </span>
                  <span className="muted" style={{ fontSize: 11 }}>
                    {validation.errors.length}E / {validation.warnings.length}W
                    / {validation.infos.length}I
                  </span>
                  <button
                    className="ghost small"
                    onClick={() =>
                      setModal({ kind: "validation", result: validation })
                    }
                  >
                    Details
                  </button>
                </div>
              ) : (
                <div className="muted" style={{ fontSize: 12 }}>
                  Not validated yet — click Validate to run checks.
                </div>
              )}
            </div>

            <div className="shortcuts-hint">
              <h3>Shortcuts</h3>
              <div className="muted" style={{ fontSize: 11, lineHeight: 1.6 }}>
                <div>
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">Z</kbd> /{" "}
                  <kbd className="kbd">Y</kbd> undo/redo
                </div>
                <div>
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">S</kbd>{" "}
                  save · <kbd className="kbd">Ctrl</kbd>+
                  <kbd className="kbd">O</kbd> open
                </div>
                <div>
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">F</kbd>{" "}
                  search · <kbd className="kbd">Ctrl</kbd>+
                  <kbd className="kbd">E</kbd> edit
                </div>
                <div>
                  <kbd className="kbd">↑</kbd>
                  <kbd className="kbd">↓</kbd> navigate ·{" "}
                  <kbd className="kbd">Space</kbd> play
                </div>
                <div>
                  <kbd className="kbd">Del</kbd> delete ·{" "}
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">D</kbd>{" "}
                  duplicate
                </div>
                <div>
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">↑↓</kbd>{" "}
                  swap · <kbd className="kbd">?</kbd> help
                </div>
              </div>
            </div>
          </div>

          {/* Main panel */}
          <div className="main">
            <div className="toolbar">
              <input
                ref={searchRef}
                className="search"
                type="search"
                placeholder="Search by name, OSC number or category…  (Ctrl+F)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <span className="muted" style={{ fontSize: 12 }}>
                {filteredIndices.length} of {lib.samples.length} shown
              </span>
              <span className="spacer" />
              <button
                onClick={stopPlayback}
                disabled={playingIdx < 0}
                className="ghost small"
              >
                ■ Stop playback
              </button>
            </div>

            <div className="table-wrap" id="sample-table-wrap">
              <table className="samples">
                <thead>
                  <tr>
                    <th
                      className="sticky-col center"
                      style={{ width: 40 }}
                    ></th>
                    <th className="sticky-col-2 center" style={{ width: 60 }}>
                      #Num
                    </th>
                    <th>Name</th>
                    <th style={{ width: 130 }}>Cat.</th>
                    <th className="center" style={{ width: 60 }}>
                      1-shot
                    </th>
                    <th className="center" style={{ width: 60 }}>
                      +12dB
                    </th>
                    <th className="center" style={{ width: 60 }}>
                      Tune
                    </th>
                    <th className="center" style={{ width: 90 }}>
                      Freq (Hz)
                    </th>
                    <th className="center" style={{ width: 80 }}>
                      Time (s)
                    </th>
                    <th className="center" style={{ width: 60 }}>
                      Stereo
                    </th>
                    <th className="center" style={{ width: 90 }}>
                      Data size
                    </th>
                    <th style={{ width: 220, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIndices.map((i) => {
                    const s = lib.samples[i];
                    const isSelected = selected === i;
                    const hasError = !!s.parseError;
                    return (
                      <tr
                        key={i}
                        className={`${isSelected ? "selected" : ""} ${hasError ? "error" : ""}`}
                        onClick={() => setSelected(i)}
                      >
                        <td className="sticky-col center">
                          <input
                            type="radio"
                            checked={isSelected}
                            onChange={() => setSelected(i)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                        <td className="sticky-col-2 num">
                          <input
                            type="number"
                            min={1}
                            max={1020}
                            value={s.esli.osc0Index + 1}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setOscNumber(
                                i,
                                parseInt(e.target.value) || 1,
                                true,
                              )
                            }
                            style={{ width: 50, textAlign: "right" }}
                          />
                        </td>
                        <td className="name">
                          <input
                            type="text"
                            maxLength={16}
                            value={s.esli.oscName}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const clean = sanitizeOscName(e.target.value);
                              updateSample(
                                i,
                                { ...s, esli: { ...s.esli, oscName: clean } },
                                "rename",
                              );
                            }}
                          />
                          {hasError && (
                            <span
                              className="tag red"
                              style={{ marginLeft: 6, fontSize: 10 }}
                            >
                              PARSE ERROR
                            </span>
                          )}
                        </td>
                        <td className="cat">
                          <select
                            value={
                              NUM_TO_OSC_CATEGORY[s.esli.oscCategory] ?? "User"
                            }
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const cat = e.target.value as OSCCategory;
                              updateSample(i, {
                                ...s,
                                esli: {
                                  ...s.esli,
                                  oscCategory: OSC_CATEGORY_TO_NUM[cat],
                                },
                              });
                            }}
                          >
                            {OSC_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="center">
                          <input
                            type="checkbox"
                            checked={s.esli.oscOneShot}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const v = e.target.checked;
                              const updated = {
                                ...s,
                                esli: { ...s.esli, oscOneShot: v },
                              };
                              if (v)
                                updated.esli.oscLoopStartPointOffset =
                                  updated.esli.oscEndPointOffset;
                              updateSample(i, updated, "oneshot");
                            }}
                          />
                        </td>
                        <td className="center">
                          <input
                            type="checkbox"
                            checked={s.esli.playLevel12dB}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateSample(
                                i,
                                {
                                  ...s,
                                  esli: {
                                    ...s.esli,
                                    playLevel12dB: e.target.checked,
                                  },
                                },
                                "plus12",
                              )
                            }
                          />
                        </td>
                        <td className="center">
                          <input
                            type="number"
                            min={-127}
                            max={127}
                            value={s.esli.sampleTune}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateSample(
                                i,
                                {
                                  ...s,
                                  esli: {
                                    ...s.esli,
                                    sampleTune: Math.max(
                                      -127,
                                      Math.min(
                                        127,
                                        parseInt(e.target.value) || 0,
                                      ),
                                    ),
                                  },
                                },
                                "tune",
                              )
                            }
                            style={{ width: 50, textAlign: "right" }}
                          />
                        </td>
                        <td className="center mono">{s.fmt.samplesPerSec}</td>
                        <td className="center mono">
                          {formatDuration(sampleDurationSeconds(s))}
                        </td>
                        <td className="center">
                          <input
                            type="checkbox"
                            checked={s.esli.useChan1}
                            disabled={!s.esli.useChan1}
                            title={
                              s.esli.useChan1
                                ? "Stereo — click to convert to mono"
                                : "Mono"
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              if (s.esli.useChan1) {
                                setSelected(i);
                                setModal({
                                  kind: "stereoToMono",
                                  sampleIndex: i,
                                });
                              }
                            }}
                            onChange={() => {}}
                          />
                        </td>
                        <td className="center mono">
                          {formatBytes(s.data.length)}
                        </td>
                        <td
                          className="actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            className="ghost small"
                            onClick={() => togglePlay(i)}
                            title={
                              playingIdx === i
                                ? "Stop (Space)"
                                : "Play full (Space)"
                            }
                          >
                            {playingIdx === i ? "■" : "▶"}
                          </button>
                          <button
                            className="ghost small"
                            onClick={() => duplicateSample(i)}
                            title="Duplicate (Ctrl+D)"
                          >
                            ⎘
                          </button>
                          <button
                            className="ghost small"
                            onClick={() =>
                              setModal({ kind: "editor", sampleIndex: i })
                            }
                            title="Edit loop/slices (Ctrl+E)"
                          >
                            ✎
                          </button>
                          <button
                            className="ghost small"
                            onClick={() => exportSample(i)}
                            title="Export as WAV"
                          >
                            ⤏
                          </button>
                          <button
                            className="danger small"
                            onClick={() => deleteSample(i)}
                            title="Delete (Del)"
                          >
                            🗑
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredIndices.length === 0 && (
                    <tr>
                      <td
                        colSpan={12}
                        className="muted"
                        style={{ textAlign: "center", padding: 30 }}
                      >
                        {lib.samples.length === 0
                          ? "Library is empty. Use 'Import WAV…' to add samples."
                          : "No samples match your search."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Status bar */}
      <div className="statusbar">
        <div
          className={`indicator ${validation ? (validation.ok ? "ok" : "error") : ""}`}
        ></div>
        <span>
          {lib
            ? validation
              ? validation.ok
                ? "File is valid."
                : `${validation.errors.length} validation error(s).`
              : "Not validated."
            : "No file loaded."}
        </span>
        <span className="divider" />
        <span>{lib ? `${stats.count} sample(s)` : "—"}</span>
        <span className="divider" />
        <span>
          {lib
            ? `${formatBytes(stats.totalSize)} / ${formatBytes(WAV_DATA_MAX_SIZE)}`
            : "—"}
        </span>
        <span className="divider" />
        <span className="muted">
          {libHist.canUndo || libHist.canRedo
            ? `History: ${libHist.depth.past}↑ ${libHist.depth.future}↓`
            : "No history"}
        </span>
        <span style={{ marginLeft: "auto" }} className="muted">
          {dirty ? "● Unsaved changes" : "All changes saved"}
        </span>
      </div>

      {/* Modals */}
      {modal.kind === "editor" && lib && lib.samples[modal.sampleIndex] && (
        <SampleEditorModal
          sample={lib.samples[modal.sampleIndex]}
          sampleIndex={modal.sampleIndex}
          onChange={(updated) => updateSample(modal.sampleIndex, updated)}
          onClose={() => setModal({ kind: "none" })}
          onTrim={() => trimSample(modal.sampleIndex)}
        />
      )}
      {modal.kind === "validation" && (
        <ValidationModal
          result={modal.result}
          onClose={() => setModal({ kind: "none" })}
        />
      )}
      {modal.kind === "importOptions" && (
        <ImportOptionsModal
          initial={importOpts}
          onSave={(opts) => {
            setImportOpts(opts);
            setModal({ kind: "none" });
            toasts.success("Import options saved.");
          }}
          onClose={() => setModal({ kind: "none" })}
        />
      )}
      {modal.kind === "exportOptions" && (
        <ExportOptionsModal
          initial={exportOpts}
          onSave={(opts) => {
            setExportOpts(opts);
            setModal({ kind: "none" });
            toasts.success("Export options saved.");
          }}
          onClose={() => setModal({ kind: "none" })}
        />
      )}
      {modal.kind === "stereoToMono" && lib && (
        <StereoToMonoModal
          sample={lib.samples[modal.sampleIndex]}
          onApply={(updated) => {
            updateSample(modal.sampleIndex, updated);
            setModal({ kind: "none" });
            toasts.success("Converted stereo → mono.");
          }}
          onClose={() => setModal({ kind: "none" })}
        />
      )}
      {modal.kind === "exchange" && lib && (
        <ExchangeSampleModal
          samples={lib.samples}
          selectedIndex={modal.sampleIndex}
          onPick={(other) => {
            swapSamples(modal.sampleIndex, other);
            setModal({ kind: "none" });
            toasts.success("Samples exchanged.");
          }}
          onClose={() => setModal({ kind: "none" })}
        />
      )}
      {modal.kind === "about" && (
        <AboutModal onClose={() => setModal({ kind: "none" })} />
      )}

      {/* Toasts */}
      <div className="toast-container">
        {toasts.toasts.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.level}`}
            onClick={() => toasts.dismiss(t.id)}
          >
            {t.message}
          </div>
        ))}
      </div>

      {/* Drag overlay */}
      {dragActive && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(56,189,248,0.15)",
            border: "4px dashed var(--accent)",
            display: "grid",
            placeItems: "center",
            zIndex: 300,
            pointerEvents: "none",
            fontSize: 24,
            fontWeight: 600,
            color: "var(--accent)",
          }}
        >
          Drop your .all file to open it
        </div>
      )}
    </div>
  );
}

// ── Sidebar: selected sample details ─────────────────────────────────────
function SampleSidebarDetails({
  sample,
  onEdit,
  onDelete,
  onExport,
  onPlay,
  onDuplicate,
  isPlaying,
}: {
  sample: E2sSample;
  onEdit: () => void;
  onDelete: () => void;
  onExport: () => void;
  onPlay: () => void;
  onDuplicate: () => void;
  isPlaying: boolean;
}) {
  const s = sample;
  return (
    <div style={{ fontSize: 12 }}>
      <div className="stat" style={{ marginBottom: 6 }}>
        <div className="label">OSC # / Name</div>
        <div className="value" style={{ fontSize: 12 }}>
          {s.esli.osc0Index + 1} · {s.esli.oscName || "<unnamed>"}
        </div>
      </div>
      <div className="muted mono" style={{ marginBottom: 6 }}>
        {s.fmt.samplesPerSec} Hz · {s.fmt.channels === 2 ? "Stereo" : "Mono"} ·
        16-bit
        <br />
        {formatBytes(s.data.length)} ·{" "}
        {formatDuration(sampleDurationSeconds(s))}
        <br />
        Cat: {NUM_TO_OSC_CATEGORY[s.esli.oscCategory] ?? "?"} · Tune:{" "}
        {s.esli.sampleTune} · {s.esli.oscOneShot ? "One-shot" : "Looped"}
        {s.esli.useChan1 ? " · Stereo" : " · Mono"}
        {s.esli.playLevel12dB ? " · +12dB" : ""}
      </div>
      <div className="row" style={{ gap: 4 }}>
        <button className="ghost small" onClick={onPlay}>
          {isPlaying ? "■ Stop" : "▶ Play"}
        </button>
        <button className="primary small" onClick={onEdit}>
          ✎ Edit…
        </button>
        <button
          className="ghost small"
          onClick={onDuplicate}
          title="Duplicate (Ctrl+D)"
        >
          ⎘
        </button>
        <button className="ghost small" onClick={onExport}>
          ⤏ WAV
        </button>
        <button className="danger small" onClick={onDelete}>
          🗑
        </button>
      </div>
      <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>
        Start: <span className="mono">{s.esli.oscStartPointAddress}</span> ·
        Loop: <span className="mono">{s.esli.oscLoopStartPointOffset}</span> ·
        End: <span className="mono">{s.esli.oscEndPointOffset}</span>
      </div>
      <div className="muted" style={{ marginTop: 4, fontSize: 11 }}>
        Slices:{" "}
        <span className="mono">
          {s.esli.slices.filter((x) => x.length > 0).length}/{64}
        </span>
        {" · "}Steps: <span className="mono">{s.esli.slicingNumSteps}</span>
      </div>
    </div>
  );
}
