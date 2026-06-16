// Generic undo/redo history hook with optional edit coalescing.
//
// Usage:
//   const hist = useHistory<E2sSampleAll | null>(null);
//   hist.commit(next, { coalesce: `rename:${idx}` });  // pushes history
//   hist.commit((prev) => updater(prev));              // functional form
//   hist.undo(); hist.redo();
//   hist.reset(newInitial);                            // wipes history (used on file load)
//
// Coalescing: if two consecutive commits share the same coalesceKey, only the
// most recent state is kept — useful for spinner drags / waveform drags so a
// single logical edit produces a single undo step.

import { useCallback, useMemo, useRef, useState } from "react";

export interface Snapshot<T> {
  state: T | null;
  coalesceKey?: string;
}

export interface HistoryState<T> {
  past: Snapshot<T>[];
  present: Snapshot<T> | null;
  future: Snapshot<T>[];
}

export interface HistoryApi<T> {
  state: T | null;
  present: Snapshot<T> | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Replace current state and push previous state to history. */
  commit: (
    next: T | null | ((prev: T | null) => T | null),
    opts?: { coalesce?: string; replace?: boolean },
  ) => void;
  /** Move one step backward in history. */
  undo: () => void;
  /** Move one step forward in history. */
  redo: () => void;
  /** Replace all history with a new initial state (e.g. when loading a new file). */
  reset: (initial: T | null) => void;
  /** Drop past + future, keep present. Useful after "save" if you want a clean baseline. */
  clearHistory: () => void;
  /** Total entries in past + future (for UI badges). */
  depth: { past: number; future: number };
}

const DEFAULT_LIMIT = 200;

export function useHistory<T>(
  initial: T | null = null,
  maxEntries = DEFAULT_LIMIT,
): HistoryApi<T> {
  const [history, setHistory] = useState<HistoryState<T>>({
    past: [],
    present: initial === null ? null : { state: initial },
    future: [],
  });

  // Keep a ref so commit/undo/redo can read the latest state without re-binding.
  const ref = useRef(history);
  ref.current = history;

  const commit = useCallback<HistoryApi<T>["commit"]>(
    (next, opts) => {
      setHistory((h) => {
        const value =
          typeof next === "function"
            ? (next as (p: T | null) => T | null)(h.present?.state ?? null)
            : next;

        // No-op if value is identical to current state (covers returning null when prev was null).
        if (h.present && Object.is(value, h.present.state)) return h;
        if (!h.present && value === null) return h;

        // Coalesce: if same key as last commit, replace present.state only.
        if (opts?.coalesce && h.present?.coalesceKey === opts.coalesce) {
          return {
            ...h,
            present: { state: value, coalesceKey: opts.coalesce },
          };
        }

        // Replace: substitute present without pushing to past (used for very first
        // commit on a freshly loaded file when we don't want an "empty" undo step).
        if (opts?.replace && h.present) {
          return {
            ...h,
            present: { state: value, coalesceKey: opts.coalesce },
          };
        }

        const past = [...h.past, h.present as Snapshot<T>].slice(-maxEntries);
        return {
          past,
          present: { state: value, coalesceKey: opts?.coalesce },
          future: [],
        };
      });
    },
    [maxEntries],
  );

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present as Snapshot<T>, ...h.future].slice(0, maxEntries),
      };
    });
  }, [maxEntries]);

  const redo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      return {
        past: [...h.past, h.present as Snapshot<T>].slice(-maxEntries),
        present: next,
        future: h.future.slice(1),
      };
    });
  }, [maxEntries]);

  const reset = useCallback<HistoryApi<T>["reset"]>((initialValue) => {
    setHistory({
      past: [],
      present: initialValue === null ? null : { state: initialValue },
      future: [],
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory((h) => ({ past: [], present: h.present, future: [] }));
  }, []);

  const api = useMemo<HistoryApi<T>>(
    () => ({
      state: history.present?.state ?? null,
      present: history.present,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      commit,
      undo,
      redo,
      reset,
      clearHistory,
      depth: { past: history.past.length, future: history.future.length },
    }),
    [history, commit, undo, redo, reset, clearHistory],
  );

  return api;
}
