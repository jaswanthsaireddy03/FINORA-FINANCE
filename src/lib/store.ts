// UI store: current view, transaction modal, theme sync. Server data lives in TanStack Query hooks.
import { create } from "zustand";
import type { Transaction, User, UserSettings } from "@/lib/types";

export type View = "dashboard" | "transactions" | "reports" | "budget" | "savings" | "settings";

export const VIEW_META: Record<View, { title: string; subtitle: string }> = {
  dashboard: { title: "Dashboard", subtitle: "Your complete financial overview" },
  transactions: { title: "Transactions", subtitle: "Your money ledger" },
  reports: { title: "Reports & Analytics", subtitle: "Understand your money patterns" },
  budget: { title: "Monthly Budget", subtitle: "Plan and track your spending limits" },
  savings: { title: "Savings", subtitle: "Accounts, savings, transfers and goals" },
  settings: { title: "Settings", subtitle: "Profile, preferences and data" },
};

interface TxModalState {
  open: boolean;
  editTx: Transaction | null;
  defaultType: "INCOME" | "EXPENSE";
  prefill?: { amount?: number; description?: string };
}

interface FinoraState {
  user: User | null;
  settings: UserSettings | null;
  view: View;
  txModal: TxModalState;
  txModalEverOpened: boolean;
  sidebarOpen: boolean;
  setAuth: (user: User | null, settings: UserSettings | null) => void;
  setView: (view: View) => void;
  openTxModal: (opts?: { editTx?: Transaction; defaultType?: "INCOME" | "EXPENSE"; prefill?: { amount?: number; description?: string } }) => void;
  closeTxModal: () => void;
  setSidebarOpen: (open: boolean) => void;
}

export const useFinoraStore = create<FinoraState>((set) => ({
  user: null,
  settings: null,
  view: "dashboard",
  txModal: { open: false, editTx: null, defaultType: "EXPENSE" },
  txModalEverOpened: false,
  sidebarOpen: false,
  setAuth: (user, settings) => set({ user, settings }),
  setView: (view) => set({ view, sidebarOpen: false }),
  openTxModal: (opts) =>
    set({
      txModalEverOpened: true,
      txModal: {
        open: true,
        editTx: opts?.editTx ?? null,
        defaultType: opts?.defaultType ?? (opts?.editTx ? opts.editTx.type : "EXPENSE"),
        prefill: opts?.prefill,
      },
      sidebarOpen: false,
    }),
  closeTxModal: () => set((s) => ({ txModal: { ...s.txModal, open: false, prefill: undefined } })),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
}));
