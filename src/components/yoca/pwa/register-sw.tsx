"use client";

import { useEffect } from "react";

/**
 * Registers the YOCA service worker (/sw.js).
 * Silently no-ops on unsupported or failed registrations — the app must keep
 * working identically with or without the SW.
 */
export function RegisterSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Registration is best-effort; stay silent.
      });
    }
  }, []);

  return null;
}
