"use client";

// App shell: two dedicated presentations sharing one component tree.
//
//   Desktop (≥1024px) — fixed left sidebar + sticky topbar. UNCHANGED from the
//     original design: same widths, spacing, UserBlock, ThemeToggle, footer.
//
//   Mobile/Tablet (<1024px) — native-app layout:
//     · compact sticky header: FINORA logo · notifications · profile menu
//     · fixed bottom tab bar (Dashboard · Transactions · [＋ FAB] · Analytics ·
//       Budget) with a teal active indicator and safe-area padding
//     · secondary actions (Profile, Settings, theme, Sign out) live in
//       the header's profile dropdown instead of the old slide-out sheet.
//
// All views and data flow are identical on both presentations — the same
// components, hooks and stores render inside <main>.

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useFinoraStore, VIEW_META, type View } from "@/lib/store";
import { useUpdateSettings, fetchMe } from "@/lib/hooks";
import { FinoraLogo } from "@/components/finora/logo";
import { useFin } from "@/components/finora/shared";
import { NotificationsBell } from "@/components/finora/notifications-panel";
import { DashboardView } from "@/components/finora/dashboard-view";
import { Skeleton } from "@/components/ui/skeleton";

function ViewSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

const TransactionsView = dynamic(
  () => import("@/components/finora/transactions-view").then((m) => m.TransactionsView),
  { ssr: false, loading: ViewSkeleton }
);
const ReportsView = dynamic(
  () => import("@/components/finora/reports-view").then((m) => m.ReportsView),
  { ssr: false, loading: ViewSkeleton }
);
const BudgetView = dynamic(
  () => import("@/components/finora/budget-view").then((m) => m.BudgetView),
  { ssr: false, loading: ViewSkeleton }
);
const SavingsView = dynamic(
  () => import("@/components/finora/savings-view").then((m) => m.SavingsView),
  { ssr: false, loading: ViewSkeleton }
);
const SettingsView = dynamic(
  () => import("@/components/finora/settings-view").then((m) => m.SettingsView),
  { ssr: false, loading: ViewSkeleton }
);
const TransactionModal = dynamic(
  () => import("@/components/finora/transaction-modal").then((m) => m.TransactionModal),
  { ssr: false }
);

const VIEW_LOADERS: Partial<Record<View, () => Promise<unknown>>> = {
  transactions: () => import("@/components/finora/transactions-view"),
  reports: () => import("@/components/finora/reports-view"),
  budget: () => import("@/components/finora/budget-view"),
  savings: () => import("@/components/finora/savings-view"),
  settings: () => import("@/components/finora/settings-view"),
};

function preloadView(v: View) {
  void VIEW_LOADERS[v]?.();
}
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BarChart3, Coins, LayoutDashboard, LogOut, Moon, PiggyBank, Plus, Receipt, Settings as SettingsIcon,
  Sun, User2, Wallet,
} from "lucide-react";

const NAV: { id: View; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", shortLabel: "Dashboard", icon: LayoutDashboard },
  { id: "transactions", label: "Transactions", shortLabel: "Txns", icon: Receipt },
  { id: "savings", label: "Savings", shortLabel: "Savings", icon: Coins },
  { id: "reports", label: "Reports & Analytics", shortLabel: "Analytics", icon: BarChart3 },
  { id: "budget", label: "Monthly Budget", shortLabel: "Budget", icon: PiggyBank },
];

const VIEW_ICONS: Record<View, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  transactions: Receipt,
  savings: Coins,
  reports: BarChart3,
  budget: PiggyBank,
  settings: SettingsIcon,
};

function initials(name: string): string {
  return name.split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

/** Shared sign-out flow used by both the sidebar user block and the mobile profile menu. */
function useSignOut() {
  const qc = useQueryClient();
  return async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
      useFinoraStore.getState().setAuth(null, null);
      useFinoraStore.setState({ view: "dashboard" });
      // Deterministically refresh the session (returns null after logout) so the
      // app switches to the auth screen, then drop all cached finance data so
      // the next user starts completely fresh. staleTime: 0 forces a real request.
      await qc.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 0 });
      qc.removeQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] !== "me" });
      toast.success("Signed out. See you soon!");
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  };
}

function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const updateSettings = useUpdateSettings();
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    updateSettings.mutate({ theme: next }); // persist preference on the account
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle dark mode"
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors w-full",
        className
      )}
    >
      {theme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
      {theme === "dark" ? "Dark Mode" : "Light Mode"}
    </button>
  );
}

function UserBlock({ onNavigate }: { onNavigate?: (v: View) => void }) {
  const user = useFinoraStore((s) => s.user);
  const setView = useFinoraStore((s) => s.setView);
  const signOut = useSignOut();
  const fin = useFin();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-3 rounded-xl border border-sidebar-border bg-card/40 px-3 py-2.5 w-full text-left hover:border-primary/40 transition-colors">
          <Avatar className="h-9 w-9 rounded-lg border border-sidebar-border">
            {user?.avatarUrl ? <AvatarImage src={user.avatarUrl} alt={user.name} /> : null}
            <AvatarFallback className="rounded-lg bg-primary/15 text-primary font-semibold text-sm">
              {user ? initials(user.name) : "?"}
            </AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium truncate text-sidebar-foreground">{user?.name}</span>
            <span className="block text-[0.7rem] text-muted-foreground truncate">{user?.email}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuLabel className="text-xs">
          {fin.currency} · member since {user ? new Date(user.createdAt).getFullYear() : ""}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => { setView("settings"); onNavigate?.("settings"); }}>
          <User2 size={14} /> Profile
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => { setView("settings"); onNavigate?.("settings"); }}>
          <SettingsIcon size={14} /> Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOut()} className="text-destructive focus:text-destructive">
          <LogOut size={14} /> Sign Out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: (v: View) => void }) {
  const view = useFinoraStore((s) => s.view);
  const setView = useFinoraStore((s) => s.setView);
  const go = (v: View) => {
    setView(v);
    onNavigate?.(v);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5 border-b border-sidebar-border">
        <FinoraLogo size={34} />
      </div>
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              onMouseEnter={() => preloadView(item.id)}
              onFocus={() => preloadView(item.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all w-full text-left",
                active
                  ? "bg-primary/12 text-primary border border-primary/25"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground border border-transparent"
              )}
            >
              <item.icon size={17} />
              <span className="truncate">{item.label}</span>
              {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border px-3 py-3 space-y-1">
        <ThemeToggle />
        <button
          type="button"
          onClick={() => go("settings")}
          onMouseEnter={() => preloadView("settings")}
          onFocus={() => preloadView("settings")}
          className={cn(
            "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm w-full text-left transition-colors",
            view === "settings"
              ? "text-primary bg-primary/10 border border-primary/25"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground border border-transparent"
          )}
        >
          <SettingsIcon size={16} /> Settings
        </button>
        <div className="pt-2"><UserBlock onNavigate={onNavigate} /></div>
      </div>
    </div>
  );
}

// ---------- mobile pieces ----------

/** Header avatar dropdown: the mobile home for Profile, Settings, theme and Sign out. */
function MobileProfileMenu() {
  const [open, setOpen] = useState(false);
  const user = useFinoraStore((s) => s.user);
  const setView = useFinoraStore((s) => s.setView);
  const { theme, setTheme } = useTheme();
  const updateSettings = useUpdateSettings();
  const signOut = useSignOut();
  const fin = useFin();

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    updateSettings.mutate({ theme: next });
    setOpen(false);
  };

  const goSettings = () => {
    setOpen(false);
    setView("settings");
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Account menu"
        aria-expanded={open}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/70 transition-colors hover:border-primary/40 active:scale-95"
      >
        <Avatar className="h-7.5 w-7.5">
          {user?.avatarUrl ? <AvatarImage src={user.avatarUrl} alt={user.name} /> : null}
          <AvatarFallback className="bg-primary/15 text-primary font-semibold text-xs">
            {user ? initials(user.name) : "?"}
          </AvatarFallback>
        </Avatar>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex w-full flex-col gap-0 overflow-hidden p-0 border-border bg-card shadow-2xl">
          <DialogTitle className="sr-only">Account menu</DialogTitle>
          <DialogDescription className="sr-only">
            Profile, settings, appearance, and sign out options.
          </DialogDescription>

          <div className="flex items-center gap-3 border-b border-border/80 px-5 pt-5 pb-4 pr-12">
            <Avatar className="h-11 w-11 rounded-xl border border-border">
              {user?.avatarUrl ? <AvatarImage src={user.avatarUrl} alt={user.name} /> : null}
              <AvatarFallback className="rounded-xl bg-primary/15 text-primary font-semibold text-sm">
                {user ? initials(user.name) : "?"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{user?.name}</p>
              <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
              <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                {fin.currency} · member since {user ? new Date(user.createdAt).getFullYear() : ""}
              </p>
            </div>
          </div>

          <div className="space-y-1 p-3 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={goSettings}
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium transition-colors hover:bg-muted/60 active:bg-muted"
            >
              <User2 size={17} className="text-primary" /> Profile
            </button>
            <button
              type="button"
              onClick={goSettings}
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium transition-colors hover:bg-muted/60 active:bg-muted"
            >
              <SettingsIcon size={17} className="text-primary" /> Settings
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium transition-colors hover:bg-muted/60 active:bg-muted"
            >
              {theme === "dark" ? <Sun size={17} className="text-savings" /> : <Moon size={17} className="text-primary" />}
              {theme === "dark" ? "Light Mode" : "Dark Mode"}
            </button>
            <div className="my-1.5 border-t border-border/60" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 active:bg-destructive/15"
            >
              <LogOut size={17} /> Sign Out
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One bottom-bar tab: icon over a short label, teal active state + top indicator. */
function BottomTab({
  item, active, onSelect,
}: {
  item: (typeof NAV)[number];
  active: boolean;
  onSelect: (v: View) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      onTouchStart={() => preloadView(item.id)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-full min-w-0 flex-col items-center justify-center gap-1 outline-none transition-colors",
        active ? "text-primary" : "text-muted-foreground/85 active:text-foreground"
      )}
    >
      {active && (
        <span className="absolute top-0 h-[3px] w-8 rounded-b-full bg-primary" aria-hidden="true" />
      )}
      <item.icon size={20} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
      <span className="max-w-full truncate px-0.5 text-[0.62rem] font-medium leading-none">{item.shortLabel}</span>
    </button>
  );
}

// ---------- shell ----------

export function AppShell() {
  const view = useFinoraStore((s) => s.view);
  const setView = useFinoraStore((s) => s.setView);
  const openTxModal = useFinoraStore((s) => s.openTxModal);
  const txModalOpen = useFinoraStore((s) => s.txModal.open);
  const txModalEverOpened = useFinoraStore((s) => s.txModalEverOpened);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true
  );
  const fin = useFin();
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const meta = VIEW_META[view];

  // Clear any orphaned body pointer-events lock left behind by a modal/menu
  // when switching views on mobile WebView.
  useEffect(() => {
    const hasOpenOverlay = document.querySelector('[data-state="open"][role="dialog"], [data-state="open"][role="menu"]');
    if (!hasOpenOverlay && document.body.style.pointerEvents === "none") {
      document.body.style.pointerEvents = "";
    }
  }, [view]);

  const ViewComponent = useMemo(
    () => ({
      dashboard: DashboardView,
      transactions: TransactionsView,
      savings: SavingsView,
      reports: ReportsView,
      budget: BudgetView,
      settings: SettingsView,
    })[view],
    [view]
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:w-64 lg:flex-col bg-sidebar border-r border-sidebar-border">
        <SidebarContent />
      </aside>

      <div className="lg:pl-64 flex min-h-screen min-w-0 flex-col">
        {/* Mobile header — logo, notifications, profile menu */}
        <header className="lg:hidden sticky top-0 z-30 flex h-14 items-center gap-2.5 border-b border-border bg-background/90 px-4 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setView("dashboard")}
            aria-label="FINORA home"
            className="shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <FinoraLogo size={27} />
          </button>
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="truncate text-sm font-semibold leading-tight">{meta.title}</p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {!isDesktop && <NotificationsBell variant="mobile" />}
            <MobileProfileMenu />
          </div>
        </header>

        {/* Desktop topbar */}
        <header className="hidden lg:flex sticky top-0 z-30 h-16 items-center gap-3 border-b border-border bg-background/85 backdrop-blur-md px-6">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold truncate leading-tight">{meta.title}</h1>
            <p className="text-xs text-muted-foreground truncate">
              {fin.date(today)} · {meta.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {isDesktop && <NotificationsBell variant="desktop" />}
            <Button onClick={() => openTxModal()} className="font-semibold shadow-lg shadow-primary/20" aria-label="Add transaction">
              <span>Add Transaction</span>
            </Button>
          </div>
        </header>

        {/* Main content — bottom padding clears the fixed mobile tab bar + FAB
         * (and the safe-area inset) so nothing is ever hidden behind it. */}
        <main className="flex-1 min-w-0 overflow-x-clip px-4 py-4 sm:px-6 sm:py-6 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-8 w-full max-w-[1600px] mx-auto">
          <div key={view} className="finora-fade-up min-w-0">
            <ViewComponent />
          </div>
        </main>

        {/* Footer (desktop; bottom nav replaces it on mobile) */}
        <footer className="hidden lg:block mt-auto border-t border-border/70 py-4 px-6">
          <div className="max-w-[1600px] mx-auto flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <Wallet size={13} className="text-primary" /> FINORA — Your Money. Your Future.
            </span>
            <span>Track. Save. Manage. Grow. · All data is private to your account.</span>
          </div>
        </footer>
      </div>

      {/* Mobile bottom navigation: 5 tabs + a raised center Add FAB
          (Dashboard · Txns · [＋] · Savings · Analytics · Budget) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border/70 bg-background/95 backdrop-blur-xl supports-[backdrop-filter]:bg-background/85"
        aria-label="Primary navigation"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-6 items-center px-0.5">
          {NAV.slice(0, 2).map((item) => (
            <BottomTab key={item.id} item={item} active={view === item.id} onSelect={setView} />
          ))}
          {/* Center: Add Transaction FAB */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => openTxModal()}
              aria-label="Add transaction"
              className="flex h-[52px] w-[52px] -translate-y-4 items-center justify-center rounded-2xl border border-primary/40 bg-primary text-primary-foreground shadow-lg shadow-primary/35 transition-transform active:scale-95"
            >
              <Plus size={23} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </div>
          {NAV.slice(2).map((item) => (
            <BottomTab key={item.id} item={item} active={view === item.id} onSelect={setView} />
          ))}
        </div>
      </nav>

      {/* Global modals */}
      {(txModalOpen || txModalEverOpened) && <TransactionModal />}
    </div>
  );
}

export function viewIcon(view: View) {
  return VIEW_ICONS[view];
}
