// Lightweight toast/notification hook.

import { useCallback, useState } from "react";

export type ToastLevel = "success" | "warn" | "error" | "info";
export interface Toast {
  id: number;
  level: ToastLevel;
  message: string;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback(
    (level: ToastLevel, message: string, ttlMs = 4000) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((t) => [...t, { id, level, message }]);
      if (ttlMs > 0) {
        setTimeout(() => {
          setToasts((t) => t.filter((x) => x.id !== id));
        }, ttlMs);
      }
    },
    [],
  );

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  return {
    toasts,
    push,
    dismiss,
    success: (m: string, ttl?: number) => push("success", m, ttl ?? 4000),
    warn: (m: string, ttl?: number) => push("warn", m, ttl ?? 4000),
    error: (m: string, ttl?: number) => push("error", m, ttl ?? 8000),
    info: (m: string, ttl?: number) => push("info", m, ttl ?? 4000),
  };
}
