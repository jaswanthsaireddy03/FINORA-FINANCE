"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useSummary, useTransactions, useUpdateSettings } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import { clamp, daysInMonth, formatMonth, localMonthKey, localTodayKey, pad } from "@/lib/format";
import { downloadBlobExport } from "@/lib/api";
import { DeltaBadge, EmptyState, SectionCard, StatCard, useFin } from "@/components/finora/shared";
import { TransactionsTable } from "@/components/finora/transactions-table";
import { GoalsSection } from "@/components/finora/goals-section";
import { RecurringSection } from "@/components/finora/recurring-section";
import { FinancialCalendar } from "@/components/finora/financial-calendar";
import { DashboardDateFilter } from "@/components/finora/dashboard-date-filter";

const TransactionDetailsDialog = dynamic(
  () => import("@/components/finora/transaction-details-dialog").then((m) => m.TransactionDetailsDialog),
  { ssr: false }
);
const CsvImportModal = dynamic(
  () => import("@/components/finora/csv-import-modal").then((m) => m.CsvImportModal),
  { ssr: false }
);
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { Transaction, TxType } from "@/lib/types";
import {
  ArrowUpRight, CalendarRange, Check, Loader2, PiggyBank, Pencil, Plus, Receipt, Sun, Target, TrendingDown, TrendingUp,
  TriangleAlert, Upload, Download, Wallet, X,
} from "lucide-react";

export function DashboardView() {
  // Selected dashboard period — every month-scoped widget below (summary
  // cards, budget tracker, recent transactions, financial calendar) follows
  // this value. The date filter above the cards changes it.
  const [month, setMonth] = useState(localMonthKey());
  const isCurrent = month === localMonthKey();
  const today = useMemo(() => localTodayKey(), []);
  const { data: summary, isLoading } = useSummary(month, today);
  const setView = useFinoraStore((s) => s.setView);
  const openTxModal = useFinoraStore((s) => s.openTxModal);
  const fin = useFin();

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* ---- Date filter: scopes every month widget on this page ---- */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 rounded-xl border border-border/70 bg-card/50 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5 max-sm:w-full">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/12 text-primary"
            aria-hidden="true"
          >
            <CalendarRange size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">Dashboard period</p>
            <p className="truncate text-sm font-semibold">
              {formatMonth(month, true)}
              {summary && !isLoading && summary.thisMonth.transactions > 0 && (
                <span className="ml-2 hidden text-xs font-normal text-muted-foreground sm:inline">
                  {summary.thisMonth.transactions} txn{summary.thisMonth.transactions === 1 ? "" : "s"}
                </span>
              )}
              {!isCurrent && (
                <span className="ml-1.5 inline-flex items-center rounded-md border border-savings/30 bg-savings/12 px-1.5 py-px align-middle text-[0.62rem] font-medium text-savings">
                  filtered
                </span>
              )}
            </p>
          </div>
          {summary && !isLoading && summary.thisMonth.transactions > 0 && (
            <span className="shrink-0 rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[0.7rem] font-medium text-muted-foreground finora-numeric sm:hidden">
              {summary.thisMonth.transactions} txn{summary.thisMonth.transactions === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <DashboardDateFilter month={month} onChange={setMonth} />
      </div>

      {/* ---- Financial summary cards (2 per row on mobile, 4 across on xl) ---- */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatCard
          title="Available Balance"
          icon={Wallet}
          accent="cyan"
          loading={isLoading}
          value={summary ? fin.money(summary.availableBalance) : "—"}
          sub={summary ? <>Opening: {fin.money(summary.openingBalance)}</> : undefined}
          action={<OpeningBalanceEditor />}
        />
        <StatCard
          title="Total Income"
          icon={TrendingUp}
          accent="green"
          loading={isLoading}
          value={summary ? fin.money(summary.thisMonth.income) : "—"}
          sub={summary ? <>All-time: {fin.money(summary.totalIncome)}</> : undefined}
          badge={summary ? <DeltaBadge current={summary.thisMonth.income} previous={summary.prevMonth.income} /> : undefined}
        />
        <StatCard
          title="Total Expenses"
          icon={TrendingDown}
          accent="red"
          loading={isLoading}
          value={summary ? fin.money(summary.thisMonth.expenses) : "—"}
          sub={summary ? <>All-time: {fin.money(summary.totalExpenses)}</> : undefined}
          badge={summary ? <DeltaBadge current={summary.thisMonth.expenses} previous={summary.prevMonth.expenses} invert /> : undefined}
        />
        <StatCard
          title={isCurrent ? "This Month's Savings" : `${formatMonth(month)} Savings`}
          icon={PiggyBank}
          accent="amber"
          loading={isLoading}
          value={summary ? fin.money(summary.thisMonth.savingsAdded) : "—"}
          sub={summary ? (
            summary.thisMonth.income > 0
              ? <>Savings rate: {summary.thisMonth.savingsRate.toFixed(1)}%</>
              : <>Add income to compute your savings rate</>
          ) : undefined}
          badge={summary ? <DeltaBadge current={summary.thisMonth.savingsAdded} previous={summary.prevMonth.savingsAdded} /> : undefined}
        />
      </div>

      {/* ---- Budget tracker + today's spending ---- */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-3">
        <SectionCard
          icon={PiggyBank}
          title="Monthly Budget Tracker"
          description={summary ? `${formatMonth(month, true)} · budget vs actual spending` : formatMonth(month, true)}
          className="lg:col-span-2"
          actions={
            <Button size="sm" variant="outline" onClick={() => setView("budget")}>
              <Target size={14} className="mr-1.5" /> Set Budget
            </Button>
          }
        >
          <BudgetTrackerBody loading={isLoading} summary={summary} />
        </SectionCard>

        <SectionCard icon={Sun} title="Today's Spending" description={fin.date(new Date())}>
          {isLoading ? (
            <div className="h-24 rounded-xl bg-muted/40 animate-pulse" />
          ) : (
            <div className="space-y-3 sm:space-y-4">
              <div className="flex items-center justify-between gap-3 sm:block">
                <div className="min-w-0">
                  <p className="text-2xl font-bold finora-numeric text-expense sm:text-3xl">{fin.money(summary?.today.expenses ?? 0)}</p>
                  <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
                    {summary?.today.transactions ?? 0} transaction{(summary?.today.transactions ?? 0) === 1 ? "" : "s"} recorded today
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[0.7rem] font-medium text-muted-foreground finora-numeric sm:hidden">
                  {summary?.today.transactions ?? 0} txn{(summary?.today.transactions ?? 0) === 1 ? "" : "s"} today
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-xs max-sm:rounded-xl max-sm:border max-sm:border-border/60 max-sm:bg-muted/25 max-sm:p-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-expense/12 text-expense border border-expense/25">
                  <ArrowUpRight size={14} />
                </span>
                <span className="min-w-0 flex-1 text-muted-foreground leading-relaxed">
                  {summary && summary.today.expenses > 0
                    ? "Every expense you log updates this instantly."
                    : "No expenses logged yet today."}
                </span>
              </div>
              <Button size="sm" variant="outline" className="w-full" onClick={() => openTxModal({ defaultType: "EXPENSE" })}>
                <Plus size={14} className="mr-1.5" /> Add Today&apos;s Expense
              </Button>
            </div>
          )}
        </SectionCard>
      </div>

      {/* ---- Recent transactions ---- */}
      <RecentTransactions month={month} />

      {/* ---- Goals + recurring ---- */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2 items-start">
        <GoalsSection />
        <RecurringSection />
      </div>

      {/* ---- Financial calendar ---- */}
      <FinancialCalendar month={month} onMonthChange={setMonth} />
    </div>
  );
}

// ---------- Opening balance quick edit ----------

function OpeningBalanceEditor() {
  const { data: summary } = useSummary(localMonthKey(), localTodayKey());
  const updateSettings = useUpdateSettings();
  const fin = useFin();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  const openEditor = () => {
    setValue(String(summary?.openingBalance ?? 0));
    setOpen(true);
  };

  const save = async () => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      toast.error("Opening balance must be a positive number.");
      return;
    }
    try {
      await updateSettings.mutateAsync({ openingBalance: Math.round(n * 100) / 100 });
      toast.success(`Opening balance set to ${fin.money(n)} — available balance updated.`);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update opening balance.");
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <Pencil size={12} /> Quick edit opening balance
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <p className="text-xs font-semibold mb-1">Opening Balance</p>
        <p className="text-[0.68rem] text-muted-foreground mb-3">
          Your initial account balance before any FINORA transactions. Available balance = opening + income − expenses.
        </p>
        <div className="flex gap-2">
          <Input
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0.00"
            className="h-9 finora-numeric"
            aria-label="Opening balance value"
          />
          <Button size="sm" className="h-9 px-3" onClick={() => void save()} disabled={updateSettings.isPending}>
            {updateSettings.isPending ? <X size={14} /> : <Check size={14} />}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ---------- Budget tracker body ----------

function BudgetTrackerBody({ loading, summary }: { loading: boolean; summary: ReturnType<typeof useSummary>["data"] }) {
  const setView = useFinoraStore((s) => s.setView);
  const fin = useFin();
  const b = summary?.budget;

  if (loading) return <div className="h-28 rounded-xl bg-muted/40 animate-pulse" />;

  if (!b || !b.hasBudget) {
    return (
      <EmptyState
        icon={Target}
        title={b && b.spent > 0 ? "No budget set for this month" : "No budget set for this month"}
        description={`You've spent ${fin.money(b?.spent ?? 0)} this month. Set a budget limit to track utilization and get alerts at 50%, 80% and 100%.`}
        action={
          <Button size="sm" onClick={() => setView("budget")} className="font-medium">
            <Target size={14} className="mr-1.5" /> Set Monthly Budget
          </Button>
        }
      />
    );
  }

  const pct = clamp(b.utilization, 0, 100);
  const statusColor = b.status === "exceeded" ? "bg-expense" : b.status === "critical" ? "bg-expense" : b.status === "warning" ? "bg-savings" : "bg-income";
  const barColor = b.status === "ok" ? "bg-primary" : b.status === "warning" ? "bg-savings" : "bg-expense";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[1.35rem] font-bold finora-numeric sm:text-2xl">
            {fin.money(b.spent)} <span className="text-sm font-medium text-muted-foreground">of {fin.money(b.limit)}</span>
          </p>
          <p className={cn(
            "mt-1 inline-flex items-center gap-1.5 text-xs font-medium",
            b.status === "ok" ? "text-income" : b.status === "warning" ? "text-savings" : "text-expense"
          )}>
            {b.status !== "ok" && <TriangleAlert size={13} />}
            {b.status === "warning" && "Warning: 80% of your budget used"}
            {b.status === "critical" && "Critical: budget limit reached"}
            {b.status === "exceeded" && `Over budget by ${fin.money(Math.abs(b.remaining))}`}
            {b.status === "ok" && `${b.utilization.toFixed(0)}% used · ${fin.money(b.remaining)} remaining`}
          </p>
        </div>
        <span className={cn(
          "flex h-11 w-11 items-center justify-center rounded-xl border text-sm font-bold finora-numeric",
          b.status === "ok" ? "bg-income/12 text-income border-income/25" : b.status === "warning" ? "bg-savings/12 text-savings border-savings/25" : "bg-expense/12 text-expense border-expense/25"
        )}>
          {Math.min(Math.round(b.utilization), 999)}%
        </span>
      </div>

      <div className="relative">
        <Progress value={pct} className="h-3.5 bg-muted" />
        <span className={cn("absolute inset-y-0 left-0 rounded-full transition-all", statusColor, "opacity-0")} style={{ width: `${pct}%` }} aria-hidden="true" />
        <span className="absolute -top-1 h-5 w-0.5 bg-savings/70 rounded-full" style={{ left: "80%" }} aria-hidden="true" title="80% warning threshold" />
        <span className="absolute -top-1 h-5 w-0.5 bg-expense/80 rounded-full" style={{ left: "100%" }} aria-hidden="true" title="100% limit" />
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Budget", value: fin.money(b.limit), cls: "text-foreground" },
          { label: "Spent", value: fin.money(b.spent), cls: "text-expense" },
          { label: "Remaining", value: fin.money(b.remaining), cls: b.remaining >= 0 ? "text-income" : "text-expense" },
        ].map((s) => (
          <div key={s.label} className="min-w-0 rounded-lg border border-border/60 bg-muted/25 px-1.5 py-2.5 sm:px-2">
            <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">{s.label}</p>
            <p className={cn("mt-0.5 truncate text-xs font-semibold finora-numeric sm:text-sm", s.cls)}>{s.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Recent transactions ----------

function RecentTransactions({ month }: { month: string }) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TxType | "ALL">("ALL");
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const setView = useFinoraStore((s) => s.setView);
  const fin = useFin();

  // Scoped to the dashboard's selected month (inclusive on both ends).
  const from = `${month}-01`;
  const to = `${month}-${pad(daysInMonth(month))}`;
  const isCurrent = month === localMonthKey();
  const filters = useMemo(
    () => ({ search: search || undefined, type, from, to, limit: 8, sortBy: "date" as const, order: "desc" as const }),
    [search, type, from, to]
  );
  const { data, isLoading } = useTransactions(filters);

  return (
    <SectionCard
      icon={Receipt}
      title="Recent Transactions"
      description={isCurrent ? "Your latest activity — updates with every change" : `Activity recorded in ${formatMonth(month, true)}`}
      actions={
        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button size="sm" variant="outline" className="max-sm:w-full sm:border-transparent sm:bg-transparent sm:shadow-none sm:hover:bg-accent" onClick={() => setImportOpen(true)}>
            <Upload size={14} className="mr-1.5" /> Import
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="max-sm:w-full sm:border-transparent sm:bg-transparent sm:shadow-none sm:hover:bg-accent"
            disabled={exporting}
            aria-label="Export recent transactions as Excel"
            onClick={async () => {
              if (exporting) return;
              setExporting(true);
              try {
                const params = new URLSearchParams();
                params.set("scope", "recent");
                params.set("month", month);
                if (type !== "ALL") params.set("type", type.toLowerCase());
                if (search.trim()) params.set("search", search.trim());
                params.set("tzOffset", String(new Date().getTimezoneOffset()));
                await downloadBlobExport(`/api/export?${params.toString()}`, `finora-recent-transactions-${month.replace(/-/g, "")}.xlsx`);
                toast.success("Excel export downloaded.");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not generate the Excel export.");
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Download size={14} className="mr-1.5" />}
            {exporting ? "Exporting…" : "Export"}
          </Button>
          <Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => setView("transactions")}>
            View All
          </Button>
        </div>
      }
    >
      <div className="space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-2.5">
          <Input
            placeholder="Search description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 flex-1"
            aria-label="Search transactions"
          />
          <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-1.5" role="group" aria-label="Filter by type">
            {(["ALL", "INCOME", "EXPENSE"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors text-center",
                  type === t
                    ? t === "INCOME"
                      ? "border-income/50 bg-income/12 text-income"
                      : t === "EXPENSE"
                        ? "border-expense/50 bg-expense/12 text-expense"
                        : "border-primary/50 bg-primary/12 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {t === "ALL" ? "All" : t === "INCOME" ? "Income" : "Expense"}
              </button>
            ))}
          </div>
        </div>

        <TransactionsTable
          transactions={data?.transactions ?? []}
          loading={isLoading}
          onView={setViewTx}
          emptyTitle={
            search || type !== "ALL"
              ? "No matching transactions"
              : isCurrent
                ? "No transactions yet"
                : `No transactions in ${formatMonth(month)}`
          }
          emptyDescription={
            search || type !== "ALL"
              ? "Try adjusting your search or filter."
              : "Add your first income or expense to see your ledger come alive."
          }
        />

        {data && data.total > (data.transactions?.length ?? 0) && (
          <p className="text-xs text-muted-foreground text-center">
            Showing {data.transactions.length} of {data.total} matching transactions ·{" "}
            <button className="text-primary hover:underline" onClick={() => setView("transactions")}>open full ledger</button>
          </p>
        )}
      </div>

      {viewTx && <TransactionDetailsDialog transaction={viewTx} open={!!viewTx} onOpenChange={(o) => !o && setViewTx(null)} />}
      {importOpen && <CsvImportModal open={importOpen} onOpenChange={setImportOpen} />}
    </SectionCard>
  );
}
