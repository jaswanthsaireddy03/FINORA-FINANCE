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
 * PWA install logic, shared by the InstallButton and the mobile profile menu.
 *
 * - Reports `standalone` when the app already runs installed.
 * - Uses the native `beforeinstallprompt` flow when the browser offers it.
 * - In contexts where the event never fires (e.g. sandboxed iframes), calling
 *   `promptInstall` surfaces a manual-install hint toast instead.
 */
export function useInstallPrompt() {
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

  const promptInstall = async () => {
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

  return { canInstall, standalone, promptInstall };
}

/** Topbar install button (desktop/tablet) built on the shared hook. */
export function InstallButton({ className = "" }: { className?: string }) {
  const { standalone, promptInstall } = useInstallPrompt();

  if (standalone) return null;

  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      aria-label="Install App"
      onClick={() => void promptInstall()}
    >
      <Download size={14} />
      <span className="hidden sm:inline">Install App</span>
    </Button>
  );
}
