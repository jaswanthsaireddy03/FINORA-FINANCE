"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useYocaStore, VIEW_META, type View } from "@/lib/store";
import { useUpdateSettings, fetchMe } from "@/lib/hooks";
import { localTodayKey } from "@/lib/format";
import { YocaLogo } from "@/components/yoca/logo";
import { useFin } from "@/components/yoca/shared";
import { NotificationsBell } from "@/components/yoca/notifications-panel";
import { TransactionModal } from "@/components/yoca/transaction-modal";
import { InstallButton } from "@/components/yoca/pwa/install-button";
import { DashboardView } from "@/components/yoca/dashboard-view";
import { TransactionsView } from "@/components/yoca/transactions-view";
import { ReportsView } from "@/components/yoca/reports-view";
import { BudgetView } from "@/components/yoca/budget-view";
import { SettingsView } from "@/components/yoca/settings-view";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  BarChart3, Bell, LayoutDashboard, LogOut, Menu, Moon, PiggyBank, Plus, Receipt, Settings as SettingsIcon,
  Sun, User2, Wallet,
} from "lucide-react";

const NAV: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "transactions", label: "Transactions", icon: Receipt },
  { id: "reports", label: "Reports & Analytics", icon: BarChart3 },
  { id: "budget", label: "Monthly Budget", icon: PiggyBank },
];

const VIEW_ICONS: Record<View, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  transactions: Receipt,
  reports: BarChart3,
  budget: PiggyBank,
  settings: SettingsIcon,
};

function initials(name: string): string {
  return name.split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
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
  const user = useYocaStore((s) => s.user);
  const setView = useYocaStore((s) => s.setView);
  const qc = useQueryClient();
  const fin = useFin();

  const signOut = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
      useYocaStore.getState().setAuth(null, null);
      useYocaStore.setState({ view: "dashboard" });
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
  const view = useYocaStore((s) => s.view);
  const setView = useYocaStore((s) => s.setView);
  const go = (v: View) => {
    setView(v);
    onNavigate?.(v);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5 border-b border-sidebar-border">
        <YocaLogo size={34} />
      </div>
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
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

export function AppShell() {
  const view = useYocaStore((s) => s.view);
  const setView = useYocaStore((s) => s.setView);
  const openTxModal = useYocaStore((s) => s.openTxModal);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const fin = useFin();
  const today = useMemo(() => new Date(), []);

  const meta = VIEW_META[view];

  const ViewComponent = useMemo(
    () => ({
      dashboard: DashboardView,
      transactions: TransactionsView,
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

      <div className="lg:pl-64 flex min-h-screen flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 backdrop-blur-md px-4 sm:px-6">
          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
                <Menu size={20} />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0 bg-sidebar border-sidebar-border">
              <SheetHeader className="sr-only"><SheetTitle>Navigation</SheetTitle></SheetHeader>
              <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
            </SheetContent>
          </Sheet>

          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-semibold truncate leading-tight">{meta.title}</h1>
            <p className="hidden sm:block text-xs text-muted-foreground truncate">
              {fin.date(today)} · <span className="hidden md:inline">{meta.subtitle}</span>
              <span className="md:hidden">{meta.subtitle.split(" ").slice(0, 3).join(" ")}</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <InstallButton className="hidden sm:flex" />
            <NotificationsBell />
            <Button onClick={() => openTxModal()} className="font-semibold shadow-lg shadow-primary/20" aria-label="Add transaction">
              <Plus size={16} className="sm:hidden" />
              <span className="hidden sm:inline">Add Transaction</span>
            </Button>
          </div>
        </header>

        {/* Main content */}
        <main className="flex-1 px-4 sm:px-6 py-6 pb-24 lg:pb-8 w-full max-w-[1600px] mx-auto">
          <div key={view} className="yoca-fade-up">
            <ViewComponent />
          </div>
        </main>

        {/* Footer (desktop; bottom nav replaces it on mobile) */}
        <footer className="hidden lg:block mt-auto border-t border-border/70 py-4 px-6">
          <div className="max-w-[1600px] mx-auto flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <Wallet size={13} className="text-primary" /> YOCA — Your Money. Your Control.
            </span>
            <span>All data is private to your account.</span>
          </div>
        </footer>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-background/92 backdrop-blur-md"
        aria-label="Mobile navigation"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-5 h-16">
          {NAV.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[0.65rem] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <item.icon size={19} />
                <span className="truncate max-w-full px-1">{item.label.split(" ")[0]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[0.65rem] font-medium text-muted-foreground"
          >
            <Menu size={19} />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Global modals */}
      <TransactionModal />
    </div>
  );
}

export function viewIcon(view: View) {
  return VIEW_ICONS[view];
}
