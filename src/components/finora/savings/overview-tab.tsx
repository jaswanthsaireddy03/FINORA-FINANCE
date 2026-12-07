"use client";

// Savings Overview (Module 1.A): summary cards computed from real records,
// quick actions, spending insights (Module 7.C) and recent savings entries.
import { useMemo, useState } from "react";
import { useInsights, useSavingsEntries, useSavingsSummary } from "@/lib/hooks";
import { DeltaBadge, EmptyState, SectionCard, StatCard, useFin } from "@/components/finora/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatMonth } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BankAccountInfo, Goal, NetWorthItemInfo, RecurringBillInfo, SavingsEntry, AccountTransferInfo } from "@/lib/types";
import { useGoals, useNetWorth } from "@/lib/hooks";
import { TotalSavingsEditDialog } from "@/components/finora/savings/total-savings-edit-dialog";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, Coins, Landmark, Lightbulb, Pencil, PiggyBank, Plus, Target, TrendingUp, Wallet,
} from "lucide-react";

export interface SavingsActions {
  openAccountModal: (account?: BankAccountInfo | null) => void;
  openEntryModal: (opts?: { edit?: SavingsEntry | null; type?: "DEPOSIT" | "WITHDRAWAL" }) => void;
  openTransferModal: (transfer?: AccountTransferInfo | null) => void;
  openBillModal: (bill?: RecurringBillInfo | null) => void;
  openNetWorthModal: (item?: NetWorthItemInfo | null, defaultKind?: "ASSET" | "LIABILITY") => void;
  openGoalEdit: (goal?: Goal | null) => void;
  openGoalFund: (goal: Goal) => void;
  openAccountDetail: (account: BankAccountInfo) => void;
  setTab: (t: string) => void;
}

export function OverviewTab({ month, actions, cleared }: { month: string; actions: SavingsActions; cleared?: boolean }) {
  const fin = useFin();
  const [totalEditOpen, setTotalEditOpen] = useState(false);
  const { data: summary, isLoading } = useSavingsSummary(month);
  const { data: insightsData, isLoading: insightsLoading } = useInsights();
  const { data: recent } = useSavingsEntries({ preset: "thisMonth", sortBy: "date", order: "desc", page: 1, limit: 5 });
  const { data: goalsData } = useGoals();
  const { data: netWorthData } = useNetWorth();

  const entries = useMemo(() => recent?.entries ?? [], [recent]);
  const goals = useMemo(() => goalsData ?? [], [goalsData]);
  const insights = insightsData?.insights ?? [];

  return (
    <div className="space-y-5">
      {/* ── Summary cards (Module 1.A) ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 sm:gap-4">
        <StatCard
          title="Total Savings"
          icon={PiggyBank}
          accent="amber"
          loading={isLoading}
          value={fin.money(summary?.totalSavings ?? 0, { compact: true })}
          sub={`across ${summary?.savingsAccountsCount ?? 0} account${(summary?.savingsAccountsCount ?? 0) === 1 ? "" : "s"}`}
          className="lg:col-span-2"
          action={
            <Button
              variant="outline"
              size="sm"
              className="w-full font-semibold"
              onClick={() => setTotalEditOpen(true)}
              aria-label="Edit total savings"
            >
              <Pencil size={14} className="mr-1.5 shrink-0" />
              {/* Half-width card on mobile can't fit the full label — swap to a
                  short one below sm, keep the explicit label everywhere else. */}
              <span className="hidden sm:inline">Edit Total Savings</span>
              <span className="sm:hidden">Edit Total</span>
            </Button>
          }
        />
        <StatCard
          title="Added This Month"
          icon={ArrowDownLeft}
          accent="green"
          loading={isLoading}
          value={fin.money(summary?.addedThisMonth ?? 0, { compact: true })}
          badge={<DeltaBadge current={summary?.addedThisMonth ?? 0} previous={summary?.prevMonth?.added ?? 0} />}
        />
        <StatCard
          title="Withdrawals This Month"
          icon={ArrowUpRight}
          accent="red"
          loading={isLoading}
          value={fin.money(summary?.withdrawalsThisMonth ?? 0, { compact: true })}
          badge={<DeltaBadge current={summary?.withdrawalsThisMonth ?? 0} previous={summary?.prevMonth?.withdrawals ?? 0} invert />}
        />
        <StatCard
          title="Net Growth This Month"
          icon={TrendingUp}
          accent={(summary?.netGrowthThisMonth ?? 0) >= 0 ? "cyan" : "red"}
          loading={isLoading}
          value={fin.money(summary?.netGrowthThisMonth ?? 0, { compact: true })}
          sub={`from ${fin.money(summary?.monthStartSavings ?? 0, { compact: true })} at month start`}
        />
      </div>

      {/* Savings drop alert */}
      {summary && summary.monthStartSavings > 0 && summary.totalSavings < summary.monthStartSavings && (
        (() => {
          const drop = summary.monthStartSavings - summary.totalSavings;
          const pct = (drop / summary.monthStartSavings) * 100;
          if (pct < 5) return null;
          return (
            <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/8 p-4">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-destructive" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-destructive">Savings decreased {pct.toFixed(0)}% this month</p>
                <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                  Your total savings fell by {fin.money(drop)} — from {fin.money(summary.monthStartSavings)} to {fin.money(summary.totalSavings)}. Check the Analytics tab to see where the withdrawals went.
                </p>
              </div>
            </div>
          );
        })()
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* ── Recent savings entries ── */}
        <SectionCard
          icon={Coins}
          title="Recent Savings Entries"
          description={`Deposits & withdrawals · ${formatMonth(month, true)}`}
          actions={<Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => actions.setTab("history")}>View All</Button>}
        >
          {entries.length === 0 ? (
            cleared ? (
              <EmptyState
                icon={PiggyBank}
                title="No savings transactions found"
                description="Start adding your savings."
                action={<Button size="sm" onClick={() => actions.openEntryModal({ type: "DEPOSIT" })}><Plus size={14} className="mr-1.5" /> Add Savings</Button>}
              />
            ) : (
              <EmptyState
                icon={PiggyBank}
                title="No savings yet this month"
                description="Record your first deposit — money from any tracked account counts as an internal transfer."
                action={<Button size="sm" onClick={() => actions.openEntryModal({ type: "DEPOSIT" })}><Plus size={14} className="mr-1.5" /> Add Savings</Button>}
              />
            )
          ) : (
            <div className="divide-y divide-border/60">
              {entries.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => actions.openEntryModal({ edit: e })}
                  className="flex w-full min-w-0 items-center gap-3 rounded-lg px-1 py-2.5 text-left transition-colors hover:bg-muted/40"
                >
                  <span className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    e.type === "DEPOSIT" ? "bg-savings/12 text-savings" : "bg-expense/12 text-expense"
                  )}>
                    {e.type === "DEPOSIT" ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{e.description}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {e.account.name} · {e.sourceType === "INTERNAL" && e.counterName ? `from ${e.counterName}` : "external"}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-sm font-semibold finora-numeric", e.type === "DEPOSIT" ? "text-income" : "text-expense")}>
                    {e.type === "DEPOSIT" ? "+" : "−"}{fin.money(e.amount)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </SectionCard>

        {/* ── Goals snapshot ── */}
        <SectionCard
          icon={Target}
          title="Savings Goals"
          description="Allocated savings, tracked separately from balances"
          actions={<Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => actions.setTab("goals")}>Manage</Button>}
        >
          {goals.length === 0 ? (
            <EmptyState
              icon={Target}
              title="No goals yet"
              description="Create a goal — Emergency Fund, Bike, Vacation — and allocate savings toward it."
              action={<Button size="sm" onClick={() => actions.openGoalEdit(null)}><Plus size={14} className="mr-1.5" /> New Goal</Button>}
            />
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-1 sm:gap-3">
              {goals.map((g) => {
                const pct = Math.min(100, g.progress ?? 0);
                const remaining = Math.max(0, g.targetAmount - g.savedAmount);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => actions.openGoalFund(g)}
                    className="flex w-full min-w-0 flex-col justify-between rounded-xl border border-border/70 bg-card/60 p-3 text-left transition-colors hover:bg-muted/40 sm:p-3.5"
                  >
                    <div className="w-full min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-semibold sm:text-sm">{g.name}</span>
                        <span className="hidden shrink-0 text-xs font-semibold text-savings finora-numeric sm:inline">
                          {fin.money(g.savedAmount, { decimals: 0 })} / {fin.money(g.targetAmount, { decimals: 0 })}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[0.68rem] text-muted-foreground finora-numeric sm:hidden">
                        {fin.money(g.savedAmount, { compact: true, decimals: 0 })} / {fin.money(g.targetAmount, { compact: true, decimals: 0 })}
                      </p>
                      <p className="mt-0.5 hidden truncate text-[0.68rem] text-muted-foreground sm:block">
                        {g.accountName ? `Linked: ${g.accountName}` : "No linked account"}
                        {g.targetDate ? ` · by ${fin.date(g.targetDate)}` : ""}
                      </p>
                    </div>
                    <div className="mt-2.5 w-full">
                      <Progress value={pct} className="h-2 sm:h-1.5" />
                      <div className="mt-1.5 flex items-center justify-between gap-1 text-[0.62rem] text-muted-foreground sm:text-[0.65rem]">
                        <span className="shrink-0 font-semibold text-savings">
                          {pct}%<span className="hidden sm:inline"> funded</span>
                        </span>
                        <span className="truncate finora-numeric">
                          <span className="sm:hidden">{fin.money(remaining, { compact: true, decimals: 0 })} left</span>
                          <span className="hidden sm:inline">{fin.money(remaining, { decimals: 0 })} to go</span>
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </SectionCard>
      </div>

      {/* ── Edit total savings dialog ── */}
      <TotalSavingsEditDialog
        open={totalEditOpen}
        onOpenChange={setTotalEditOpen}
        currentTotal={summary?.totalSavings ?? 0}
        onAddAccount={() => actions.openAccountModal(null)}
      />

      {/* ── Net worth teaser (Module 7.A) ── */}
      {netWorthData && (
        <SectionCard
          icon={Landmark}
          title="Net Worth Snapshot"
          description="Assets minus liabilities, with bank savings counted once"
          actions={<Button size="sm" variant="outline" onClick={() => actions.setTab("networth")}>Details</Button>}
          className="max-lg:hidden"
        >
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-income/25 bg-income/8 p-3.5">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Assets</p>
              <p className="mt-1 text-base font-bold finora-numeric text-income">{fin.money(netWorthData.assets.total, { compact: true })}</p>
            </div>
            <div className="rounded-xl border border-expense/25 bg-expense/8 p-3.5">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Liabilities</p>
              <p className="mt-1 text-base font-bold finora-numeric text-expense">{fin.money(netWorthData.liabilities.total, { compact: true })}</p>
            </div>
            <div className="rounded-xl border border-primary/25 bg-primary/8 p-3.5">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Net Worth</p>
              <p className="mt-1 text-base font-bold finora-numeric text-primary">{fin.money(netWorthData.netWorth, { compact: true })}</p>
            </div>
          </div>
        </SectionCard>
      )}

      {/* ── Spending insights (Module 7.C) ── */}
      <SectionCard
        icon={Lightbulb}
        title="Spending Insights"
        description="Generated from your actual records"
        actions={<Button size="sm" variant="outline" onClick={() => actions.setTab("analytics")}>Analytics</Button>}
      >
        {insightsLoading ? (
          <div className="space-y-2.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}</div>
        ) : insights.length === 0 ? (
          <EmptyState
            icon={Lightbulb}
            title="Not enough data yet"
            description="Record a few transactions, savings entries and accounts — insights appear automatically."
          />
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {insights.map((i) => (
              <div
                key={i.id}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3.5",
                  i.tone === "positive" ? "border-income/25 bg-income/8"
                    : i.tone === "negative" ? "border-expense/25 bg-expense/8"
                      : "border-border/70 bg-muted/20"
                )}
              >
                <span className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                  i.tone === "positive" ? "bg-income/15 text-income" : i.tone === "negative" ? "bg-expense/15 text-expense" : "bg-primary/12 text-primary"
                )}>
                  <InsightIcon name={i.icon} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-snug">{i.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{i.text}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function InsightIcon({ name }: { name: string }) {
  switch (name) {
    case "PiggyBank": return <PiggyBank size={15} />;
    case "TrendingDown": return <ArrowUpRight size={15} />;
    case "Landmark": return <Landmark size={15} />;
    case "AlertTriangle": return <AlertTriangle size={15} />;
    case "Receipt": return <Wallet size={15} />;
    default: return <Coins size={15} />;
  }
}
