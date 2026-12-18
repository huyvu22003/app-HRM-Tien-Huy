"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const HISTORY_KEY = "__tienHuyAppHistory";

type StoredRoute<T> = { scope: string; depth: number; value: T };
type BrowserState<T> = Record<string, unknown> & { [HISTORY_KEY]?: StoredRoute<T> };

function storedRoute<T>(scope: string): StoredRoute<T> | null {
  if (typeof window === "undefined") return null;
  const entry = (window.history.state as BrowserState<T> | null)?.[HISTORY_KEY];
  return entry?.scope === scope ? entry : null;
}

function withRoute<T>(scope: string, value: T, depth: number): BrowserState<T> {
  const current = (window.history.state && typeof window.history.state === "object")
    ? window.history.state as Record<string, unknown>
    : {};
  return { ...current, [HISTORY_KEY]: { scope, value, depth } };
}

/** Đồng bộ màn hình nội bộ với nút Back của trình duyệt và thiết bị. */
export function useAppHistory<T>(scope: string, initialValue: T) {
  const initialRef = useRef(initialValue);
  const [value, setValue] = useState<T>(initialValue);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    const existing = storedRoute<T>(scope);
    if (existing) {
      valueRef.current = existing.value;
      setValue(existing.value);
    } else {
      window.history.replaceState(withRoute(scope, initialRef.current, 0), "");
    }
    const onPopState = (event: PopStateEvent) => {
      const entry = (event.state as BrowserState<T> | null)?.[HISTORY_KEY];
      if (entry?.scope !== scope) return;
      valueRef.current = entry.value;
      setValue(entry.value);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [scope]);

  const navigate = useCallback((next: T, options?: { replace?: boolean }) => {
    if (JSON.stringify(next) === JSON.stringify(valueRef.current)) return;
    const current = storedRoute<T>(scope);
    const depth = options?.replace ? (current?.depth ?? 0) : (current?.depth ?? 0) + 1;
    const state = withRoute(scope, next, depth);
    if (options?.replace) window.history.replaceState(state, "");
    else window.history.pushState(state, "");
    valueRef.current = next;
    setValue(next);
  }, [scope]);

  const back = useCallback((fallback: T) => {
    const current = storedRoute<T>(scope);
    if (current && current.depth > 0) {
      window.history.back();
      return;
    }
    window.history.replaceState(withRoute(scope, fallback, 0), "");
    valueRef.current = fallback;
    setValue(fallback);
  }, [scope]);

  return { value, navigate, back };
}
