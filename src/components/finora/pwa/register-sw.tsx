"use client";

import { useEffect } from "react";

/**
 * Registers the FINORA service worker (/sw.js) and keeps it fresh.
 *
 * - On mount, forces an update check (`registration.update()`), so a changed
 *   sw.js is installed immediately instead of waiting for the next navigation.
 * - When a NEW worker takes control of the page (controllerchange), reloads
 *   exactly once. This guarantees users running a stale worker + stale cached
 *   chunks get the new build on the same visit — no manual cache clearing.
 * - Silently no-ops on unsupported or failed registrations — the app must keep
 *   working identically with or without the SW.
 */
export function RegisterSW() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let reloaded = false;
    const hadController = Boolean(navigator.serviceWorker.controller);

    const onControllerChange = () => {
      // Only reload for a real takeover (there was a previous controller) and
      // at most once per page lifetime to avoid any reload loops.
      if (hadController && !reloaded) {
        reloaded = true;
        window.location.reload();
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        // Dev servers reuse stable chunk URLs with changing content — always
        // probe for a newer worker when the app loads.
        return registration.update().catch(() => undefined);
      })
      .catch(() => {
        // Registration is best-effort; stay silent.
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
