"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useMe, useProcessRecurring } from "@/lib/hooks";
import { flushOutbox, offlineQueueCount } from "@/lib/api";
import { useFinoraStore } from "@/lib/store";
import type { User, UserSettings } from "@/lib/types";
import { AuthScreen } from "@/components/finora/auth-screen";
import { RegisterSW } from "@/components/finora/pwa/register-sw";
import { FinoraLogo } from "@/components/finora/logo";
import { toast } from "sonner";

const AppShell = dynamic(
  () => import("@/components/finora/app-shell").then((m) => m.AppShell),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5 bg-background">
        <FinoraLogo size={52} className="finora-pulse" />
        <p className="text-sm text-muted-foreground">Preparing your finances…</p>
      </div>
    ),
  }
);

export interface InitialAuthData {
  user: User | null;
  settings: UserSettings | null;
}

export function FinoraApp({ initialAuth }: { initialAuth?: InitialAuthData }) {
  const { data, isLoading, refetch } = useMe(initialAuth);
  const setAuth = useFinoraStore((s) => s.setAuth);
  const processRecurring = useProcessRecurring();
  const qc = useQueryClient();
  const { setTheme } = useTheme();

  const user = data?.user ?? null;
  const settings = data?.settings ?? null;

  // Sync store with session data.
  useEffect(() => {
    setAuth(user, settings);
  }, [user, settings, setAuth]);

  // Apply the account's saved theme once after sign-in (local toggles win afterwards).
  const appliedThemeFor = useRef<string | null>(null);
  useEffect(() => {
    if (user && settings?.theme && appliedThemeFor.current !== user.id) {
      appliedThemeFor.current = user.id;
      const local = typeof window !== "undefined" ? localStorage.getItem("yoca-theme") : null;
      if (!local || local === "system") setTheme(settings.theme);
    }
    if (!user) appliedThemeFor.current = null;
  }, [user, settings?.theme, setTheme]);

  // Process due recurring transactions once per session load (idempotent).
  const processedFor = useRef<string | null>(null);
  useEffect(() => {
    if (user && processedFor.current !== user.id) {
      processedFor.current = user.id;
      processRecurring.mutate(undefined, {
        onSuccess: (res) => {
          if (res.created > 0) {
            toast.success(`${res.created} recurring transaction${res.created > 1 ? "s" : ""} posted to your ledger.`);
          }
        },
      });
    }
    if (!user) processedFor.current = null;
  }, [user, processRecurring]);

  // When the signed-in account changes, drop cached finance queries from the
  // previous account so no data ever flashes between users.
  const lastUserId = useRef<string | null>(null);
  useEffect(() => {
    if (user && lastUserId.current && lastUserId.current !== user.id) {
      qc.removeQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] !== "me" });
    }
    lastUserId.current = user?.id ?? null;
  }, [user, qc]);

  // Offline outbox: flush on load and whenever connectivity returns.
  useEffect(() => {
    if (!user) return;
    void flushOutbox().then((synced) => {
      if (synced > 0) {
        toast.success(`${synced} offline transaction${synced > 1 ? "s" : ""} synced.`);
        void qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] !== "me" });
      } else if (offlineQueueCount() > 0) {
        toast.info("Offline transactions are queued and will sync when you're back online.");
      }
    });
    const onOnline = () => {
      void flushOutbox().then((synced) => {
        if (synced > 0) {
          toast.success(`${synced} offline transaction${synced > 1 ? "s" : ""} synced.`);
          void qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] !== "me" });
        }
      });
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [user, qc]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5 bg-background">
        <FinoraLogo size={52} className="finora-pulse" />
        <p className="text-sm text-muted-foreground">Preparing your finances…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthed={() => void refetch()} />;
  }

  return (
    <>
      <RegisterSW />
      <AppShell />
    </>
  );
}
