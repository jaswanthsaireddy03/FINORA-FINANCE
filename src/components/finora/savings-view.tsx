"use client";

// SAVINGS module (primary navigation). A dedicated view with internal tabs:
//   Overview · Accounts · History · Analytics · Goals · Bills · Net Worth
//
// Desktop keeps the standard content column; mobile gets a horizontally
// scrollable chip tab bar (never overflows). Every tab is single-column on
// mobile and uses the existing FINORA design language (StatCard / SectionCard).

import { useState } from "react";
import { addMonths, formatMonth, localMonthKey } from "@/lib/format";
import type { AccountTransferInfo, BankAccountInfo, Goal, NetWorthItemInfo, RecurringBillInfo, SavingsEntry } from "@/lib/types";
import { AccountModal } from "@/components/finora/account-modal";
import { AccountDetailDialog } from "@/components/finora/account-detail-modal";
import { SavingsEntryModal } from "@/components/finora/savings-entry-modal";
import { TransferModal } from "@/components/finora/transfer-modal";
import { BillModal } from "@/components/finora/bill-modal";
import { NetWorthItemModal } from "@/components/finora/net-worth-item-modal";
import { GoalFundModal } from "@/components/finora/goal-fund-modal";
import { GoalModal } from "@/components/finora/goal-modal";
import { OverviewTab, type SavingsActions } from "@/components/finora/savings/overview-tab";
import { AccountsTab } from "@/components/finora/savings/accounts-tab";
import { HistoryTab } from "@/components/finora/savings/history-tab";
import { AnalyticsTab } from "@/components/finora/savings/analytics-tab";
import { GoalsTab } from "@/components/finora/savings/goals-tab";
import { BillsTab } from "@/components/finora/savings/bills-tab";
import { NetWorthTab } from "@/components/finora/savings/net-worth-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useFin } from "@/components/finora/shared";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight } from "lucide-react";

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

  const actions: SavingsActions = {
    openAccountModal: (account) => setAccountModal({ open: true, edit: account ?? null }),
    openEntryModal: (opts) => setEntryModal({ open: true, edit: opts?.edit ?? null, type: opts?.type ?? "DEPOSIT" }),
    openTransferModal: (transfer) => setTransferModal({ open: true, edit: transfer ?? null }),
    openBillModal: (bill) => setBillModal({ open: true, edit: bill ?? null }),
    openNetWorthModal: (item, defaultKind) => setNwModal({ open: true, edit: item ?? null, defaultKind: defaultKind ?? "ASSET" }),
    openGoalEdit: (goal) => setGoalEdit({ open: true, goal: goal ?? null }),
    openGoalFund: (goal) => setGoalFund({ open: true, goal }),
    openAccountDetail: (account) => setDetailAccount(account),
    setTab,
  };

  const isCurrentMonth = month === localMonthKey();

  return (
    <div className="space-y-5">
      {/* Header row: month navigation (drives Overview + Analytics) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft size={15} />
          </Button>
          <p className="min-w-[7.5rem] text-center text-sm font-semibold sm:min-w-36">{formatMonth(month, true)}</p>
          <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))} disabled={isCurrentMonth}>
            <ChevronRight size={15} />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setEntryModal({ open: true, edit: null, type: "DEPOSIT" })} className="font-semibold">
            Add Savings
          </Button>
          <Button size="sm" variant="outline" onClick={() => setTransferModal({ open: true, edit: null })}>
            Transfer
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAccountModal({ open: true, edit: null })}>
            New Account
          </Button>
        </div>
      </div>

      {/* Tabs — scrollable chip bar on mobile, centered row on desktop */}
      <Tabs value={tab} onValueChange={setTab}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList className={cn("h-auto w-max gap-0.5 rounded-xl bg-muted/50 p-1 max-md:w-full max-md:grid max-md:grid-cols-4")}>
            {TABS.map((t) => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm sm:text-sm"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab month={month} actions={actions} cleared={savingsCleared} />
        </TabsContent>
        <TabsContent value="accounts" className="mt-4">
          <AccountsTab actions={actions} />
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <HistoryTab actions={actions} cleared={savingsCleared} onCleared={() => setSavingsCleared(true)} />
        </TabsContent>
        <TabsContent value="analytics" className="mt-4">
          <AnalyticsTab month={month} actions={actions} />
        </TabsContent>
        <TabsContent value="goals" className="mt-4">
          <GoalsTab actions={actions} />
        </TabsContent>
        <TabsContent value="bills" className="mt-4">
          <BillsTab actions={actions} />
        </TabsContent>
        <TabsContent value="networth" className="mt-4">
          <NetWorthTab actions={actions} />
        </TabsContent>
      </Tabs>

      {/* ── Shared modals ── */}
      <AccountModal open={accountModal.open} onOpenChange={(o) => setAccountModal((s) => ({ ...s, open: o }))} editAccount={accountModal.edit} currency={fin.currency} />
      <SavingsEntryModal open={entryModal.open} onOpenChange={(o) => setEntryModal((s) => ({ ...s, open: o }))} editEntry={entryModal.edit} defaultType={entryModal.type} />
      <TransferModal open={transferModal.open} onOpenChange={(o) => setTransferModal((s) => ({ ...s, open: o }))} editTransfer={transferModal.edit} />
      <BillModal open={billModal.open} onOpenChange={(o) => setBillModal((s) => ({ ...s, open: o }))} editBill={billModal.edit} />
      <NetWorthItemModal open={nwModal.open} onOpenChange={(o) => setNwModal((s) => ({ ...s, open: o }))} editItem={nwModal.edit} defaultKind={nwModal.defaultKind} />
      <GoalModal open={goalEdit.open} onOpenChange={(o) => setGoalEdit((s) => ({ ...s, open: o }))} editGoal={goalEdit.goal} />
      <GoalFundModal open={goalFund.open} onOpenChange={(o) => setGoalFund((s) => ({ ...s, open: o }))} goal={goalFund.goal} />
      <AccountDetailDialog account={detailAccount} open={!!detailAccount} onOpenChange={(o) => !o && setDetailAccount(null)} />
    </div>
  );
}
