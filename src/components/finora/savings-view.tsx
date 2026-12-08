"use client";

// SAVINGS module (primary navigation). A dedicated view with internal tabs:
//   Overview · Accounts · History · Analytics · Goals · Bills · Net Worth
//
// Desktop keeps the standard content column; mobile gets a horizontally
// scrollable chip tab bar (never overflows). Every tab is single-column on
// mobile and uses the existing FINORA design language (StatCard / SectionCard).

import { useState } from "react";
import dynamic from "next/dynamic";
import { addMonths, formatMonth, localMonthKey } from "@/lib/format";
import type { AccountTransferInfo, BankAccountInfo, Goal, NetWorthItemInfo, RecurringBillInfo, SavingsEntry } from "@/lib/types";
import { OverviewTab, type SavingsActions } from "@/components/finora/savings/overview-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFin } from "@/components/finora/shared";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight } from "lucide-react";

function TabSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-56 rounded-xl" />
    </div>
  );
}

const AccountsTab = dynamic(() => import("@/components/finora/savings/accounts-tab").then((m) => m.AccountsTab), { ssr: false, loading: TabSkeleton });
const HistoryTab = dynamic(() => import("@/components/finora/savings/history-tab").then((m) => m.HistoryTab), { ssr: false, loading: TabSkeleton });
const AnalyticsTab = dynamic(() => import("@/components/finora/savings/analytics-tab").then((m) => m.AnalyticsTab), { ssr: false, loading: TabSkeleton });
const GoalsTab = dynamic(() => import("@/components/finora/savings/goals-tab").then((m) => m.GoalsTab), { ssr: false, loading: TabSkeleton });
const BillsTab = dynamic(() => import("@/components/finora/savings/bills-tab").then((m) => m.BillsTab), { ssr: false, loading: TabSkeleton });
const NetWorthTab = dynamic(() => import("@/components/finora/savings/net-worth-tab").then((m) => m.NetWorthTab), { ssr: false, loading: TabSkeleton });

const AccountModal = dynamic(() => import("@/components/finora/account-modal").then((m) => m.AccountModal), { ssr: false });
const AccountDetailDialog = dynamic(() => import("@/components/finora/account-detail-modal").then((m) => m.AccountDetailDialog), { ssr: false });
const SavingsEntryModal = dynamic(() => import("@/components/finora/savings-entry-modal").then((m) => m.SavingsEntryModal), { ssr: false });
const TransferModal = dynamic(() => import("@/components/finora/transfer-modal").then((m) => m.TransferModal), { ssr: false });
const BillModal = dynamic(() => import("@/components/finora/bill-modal").then((m) => m.BillModal), { ssr: false });
const NetWorthItemModal = dynamic(() => import("@/components/finora/net-worth-item-modal").then((m) => m.NetWorthItemModal), { ssr: false });
const GoalModal = dynamic(() => import("@/components/finora/goal-modal").then((m) => m.GoalModal), { ssr: false });
const GoalFundModal = dynamic(() => import("@/components/finora/goal-fund-modal").then((m) => m.GoalFundModal), { ssr: false });

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "accounts", label: "Accounts" },
  { value: "history", label: "History" },
  { value: "analytics", label: "Analytics" },
  { value: "goals", label: "Goals" },
  { value: "bills", label: "Bills" },
  { value: "networth", label: "Net Worth" },
] as const;

export function SavingsView() {
  const fin = useFin();
  const [tab, setTab] = useState<string>("overview");
  const [month, setMonth] = useState(localMonthKey());
  // Set after a successful Clear All Savings Data — switches the Savings tab's
  // empty states to the "start adding your savings" copy for this session.
  const [savingsCleared, setSavingsCleared] = useState(false);

  // ── modal state (shared across tabs) ──
  const [accountModal, setAccountModal] = useState<{ open: boolean; edit: BankAccountInfo | null }>({ open: false, edit: null });
  const [entryModal, setEntryModal] = useState<{ open: boolean; edit: SavingsEntry | null; type: "DEPOSIT" | "WITHDRAWAL" }>({ open: false, edit: null, type: "DEPOSIT" });
  const [transferModal, setTransferModal] = useState<{ open: boolean; edit: AccountTransferInfo | null }>({ open: false, edit: null });
  const [billModal, setBillModal] = useState<{ open: boolean; edit: RecurringBillInfo | null }>({ open: false, edit: null });
  const [nwModal, setNwModal] = useState<{ open: boolean; edit: NetWorthItemInfo | null; defaultKind: "ASSET" | "LIABILITY" }>({ open: false, edit: null, defaultKind: "ASSET" });
  const [goalEdit, setGoalEdit] = useState<{ open: boolean; goal: Goal | null }>({ open: false, goal: null });
  const [goalFund, setGoalFund] = useState<{ open: boolean; goal: Goal | null }>({ open: false, goal: null });
  const [detailAccount, setDetailAccount] = useState<BankAccountInfo | null>(null);

  const handleTabChange = (nextTab: string) => {
    setTab(nextTab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const actions: SavingsActions = {
    openAccountModal: (account) => setAccountModal({ open: true, edit: account ?? null }),
    openEntryModal: (opts) => setEntryModal({ open: true, edit: opts?.edit ?? null, type: opts?.type ?? "DEPOSIT" }),
    openTransferModal: (transfer) => setTransferModal({ open: true, edit: transfer ?? null }),
    openBillModal: (bill) => setBillModal({ open: true, edit: bill ?? null }),
    openNetWorthModal: (item, defaultKind) => setNwModal({ open: true, edit: item ?? null, defaultKind: defaultKind ?? "ASSET" }),
    openGoalEdit: (goal) => setGoalEdit({ open: true, goal: goal ?? null }),
    openGoalFund: (goal) => setGoalFund({ open: true, goal }),
    openAccountDetail: (account) => setDetailAccount(account),
    setTab: handleTabChange,
  };

  const isCurrentMonth = month === localMonthKey();

  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={handleTabChange} className="gap-0">
        <div className="sticky top-14 lg:top-16 z-20 -mx-4 -mt-4 mb-4 space-y-2.5 border-b border-border/60 bg-background/95 px-4 py-2.5 shadow-xs backdrop-blur-md sm:-mx-6 sm:-mt-6 sm:px-6 sm:py-3">
          {/* Header row: month navigation (drives Overview + Analytics) */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
              <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
                <ChevronLeft size={15} />
              </Button>
              <p className="min-w-[7.5rem] text-center text-sm font-semibold sm:min-w-36">{formatMonth(month, true)}</p>
              <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))} disabled={isCurrentMonth}>
                <ChevronRight size={15} />
              </Button>
            </div>
            <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:items-center">
              <Button size="sm" onClick={() => setEntryModal({ open: true, edit: null, type: "DEPOSIT" })} className="w-full font-semibold sm:w-auto">
                Add Savings
              </Button>
              <Button size="sm" variant="outline" onClick={() => setTransferModal({ open: true, edit: null })} className="w-full sm:w-auto">
                Transfer
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAccountModal({ open: true, edit: null })} className="w-full sm:w-auto">
                New Account
              </Button>
            </div>
          </div>

          {/* Tabs — 2 balanced rows on mobile (4 top + 3 bottom), single row on desktop */}
          <div className="min-w-0">
            <TabsList className="grid h-auto w-full grid-cols-12 gap-1 rounded-xl bg-muted/50 p-1 sm:inline-flex sm:w-max sm:flex-nowrap">
              {TABS.map((t, i) => (
                <TabsTrigger
                  key={t.value}
                  value={t.value}
                  className={cn(
                    "h-auto min-w-0 truncate whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-3 sm:text-sm",
                    i < 4 ? "col-span-3" : "col-span-4"
                  )}
                >
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>

        <TabsContent value="overview" className="mt-0">
          <OverviewTab month={month} actions={actions} cleared={savingsCleared} />
        </TabsContent>
        <TabsContent value="accounts" className="mt-0">
          <AccountsTab actions={actions} />
        </TabsContent>
        <TabsContent value="history" className="mt-0">
          <HistoryTab actions={actions} cleared={savingsCleared} onCleared={() => setSavingsCleared(true)} />
        </TabsContent>
        <TabsContent value="analytics" className="mt-0">
          <AnalyticsTab month={month} actions={actions} />
        </TabsContent>
        <TabsContent value="goals" className="mt-0">
          <GoalsTab actions={actions} />
        </TabsContent>
        <TabsContent value="bills" className="mt-0">
          <BillsTab actions={actions} />
        </TabsContent>
        <TabsContent value="networth" className="mt-0">
          <NetWorthTab actions={actions} />
        </TabsContent>
      </Tabs>

      {/* ── Shared modals (loaded on demand) ── */}
      {accountModal.open && (
        <AccountModal open={accountModal.open} onOpenChange={(o) => setAccountModal((s) => ({ ...s, open: o }))} editAccount={accountModal.edit} currency={fin.currency} />
      )}
      {entryModal.open && (
        <SavingsEntryModal open={entryModal.open} onOpenChange={(o) => setEntryModal((s) => ({ ...s, open: o }))} editEntry={entryModal.edit} defaultType={entryModal.type} />
      )}
      {transferModal.open && (
        <TransferModal open={transferModal.open} onOpenChange={(o) => setTransferModal((s) => ({ ...s, open: o }))} editTransfer={transferModal.edit} />
      )}
      {billModal.open && (
        <BillModal open={billModal.open} onOpenChange={(o) => setBillModal((s) => ({ ...s, open: o }))} editBill={billModal.edit} />
      )}
      {nwModal.open && (
        <NetWorthItemModal open={nwModal.open} onOpenChange={(o) => setNwModal((s) => ({ ...s, open: o }))} editItem={nwModal.edit} defaultKind={nwModal.defaultKind} />
      )}
      {goalEdit.open && (
        <GoalModal open={goalEdit.open} onOpenChange={(o) => setGoalEdit((s) => ({ ...s, open: o }))} editGoal={goalEdit.goal} />
      )}
      {goalFund.open && (
        <GoalFundModal open={goalFund.open} onOpenChange={(o) => setGoalFund((s) => ({ ...s, open: o }))} goal={goalFund.goal} />
      )}
      {detailAccount && (
        <AccountDetailDialog account={detailAccount} open={!!detailAccount} onOpenChange={(o) => !o && setDetailAccount(null)} />
      )}
    </div>
  );
}
