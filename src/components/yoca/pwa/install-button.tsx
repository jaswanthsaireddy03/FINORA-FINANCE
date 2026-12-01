"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Chrome's non-standard beforeinstallprompt event shape. */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type StandaloneNavigator = Navigator & { standalone?: boolean };

const FALLBACK_HINT =
  "To install YOCA, use your browser menu → 'Install app' / 'Add to Home screen'.";

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (window.navigator as StandaloneNavigator).standalone;
  return (
    window.matchMedia("(display-mode: standalone)").matches || standalone === true
  );
}

/**
 * PWA install button.
 *
 * - Hidden when the app already runs standalone (installed).
 * - Uses the native `beforeinstallprompt` flow when the browser offers it.
 * - In contexts where the event never fires (e.g. sandboxed iframes), the same
 *   button is rendered and clicking it surfaces a manual-install hint toast.
 */
export function InstallButton({ className = "" }: { className?: string }) {
  const [canInstall, setCanInstall] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    setStandalone(isRunningStandalone());

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      setCanInstall(true);
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
      setCanInstall(false);
      toast.success("YOCA installed — find it on your home screen.");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (standalone) return null;

  const handleInstallClick = async () => {
    const deferredPrompt = deferredPromptRef.current;
    if (deferredPrompt && canInstall) {
      try {
        await deferredPrompt.prompt();
      } catch {
        toast.info(FALLBACK_HINT);
      } finally {
        deferredPromptRef.current = null;
        setCanInstall(false);
      }
      return;
    }
    // beforeinstallprompt never fired (sandboxed iframe / unsupported browser).
    toast.info(FALLBACK_HINT);
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      aria-label="Install App"
      onClick={handleInstallClick}
    >
      <Download size={14} />
      <span className="hidden sm:inline">Install App</span>
    </Button>
  );
}
