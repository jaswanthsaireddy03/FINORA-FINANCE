// UI store: current view, transaction modal, theme sync. Server data lives in TanStack Query hooks.
import { create } from "zustand";
import type { Transaction, User, UserSettings } from "@/lib/types";

export type View = "dashboard" | "transactions" | "reports" | "budget" | "settings";

export const VIEW_META: Record<View, { title: string; subtitle: string }> = {
  dashboard: { title: "Dashboard", subtitle: "Your complete financial overview" },
  transactions: { title: "Transactions", subtitle: "Your money ledger" },
  reports: { title: "Reports & Analytics", subtitle: "Understand your money patterns" },
  budget: { title: "Monthly Budget", subtitle: "Plan and track your spending limits" },
  settings: { title: "Settings", subtitle: "Profile, preferences and data" },
};

interface TxModalState {
  open: boolean;
  editTx: Transaction | null;
  defaultType: "INCOME" | "EXPENSE";
}

interface YocaState {
  user: User | null;
  settings: UserSettings | null;
  view: View;
  txModal: TxModalState;
  sidebarOpen: boolean;
  setAuth: (user: User | null, settings: UserSettings | null) => void;
  setView: (view: View) => void;
  openTxModal: (opts?: { editTx?: Transaction; defaultType?: "INCOME" | "EXPENSE" }) => void;
  closeTxModal: () => void;
  setSidebarOpen: (open: boolean) => void;
}

export const useYocaStore = create<YocaState>((set) => ({
  user: null,
  settings: null,
  view: "dashboard",
  txModal: { open: false, editTx: null, defaultType: "EXPENSE" },
  sidebarOpen: false,
  setAuth: (user, settings) => set({ user, settings }),
  setView: (view) => set({ view, sidebarOpen: false }),
  openTxModal: (opts) =>
    set({
      txModal: {
        open: true,
        editTx: opts?.editTx ?? null,
        defaultType: opts?.defaultType ?? (opts?.editTx ? opts.editTx.type : "EXPENSE"),
      },
      sidebarOpen: false,
    }),
  closeTxModal: () => set((s) => ({ txModal: { ...s.txModal, open: false } })),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
}));
