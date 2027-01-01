"use client";
import { useEffect, useState } from "react";
export const CHECKIN_CLIENT_VERSION = "2027-01-01-face-sync-1";

/** Detect old, long-lived tabs without clearing login or the bound device. */
export function useCheckinVersion() {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    let disposed = false;
    let pending = false;
    const controller = new AbortController();
    async function check() {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const response = await fetch(`/checkin-version.json?t=${Date.now()}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!disposed && typeof data.version === "string" && data.version !== CHECKIN_CLIENT_VERSION) setOutdated(true);
      } catch { /* Network failure is not evidence of an outdated app. */ }
      finally { pending = false; }
    }
    void check();
    const onResume = () => { void check(); };
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    const timer = setInterval(onResume, 60000);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, []);
  return outdated;
}

export function reloadCheckinPage() {
  const url = new URL(window.location.href);
  url.searchParams.set("checkin-update", String(Date.now()));
  window.location.replace(url.href);
}
