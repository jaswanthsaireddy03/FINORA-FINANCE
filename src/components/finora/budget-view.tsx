"use client";

// Redesigned Monthly Budget Module:
//  1. Header: title, description, touch-friendly month nav, Set/Edit Budget & Add Expense
//  2. Four Budget Overview Cards: Total Monthly Budget, Total Spent, Remaining Budget, Budget Used
//  3. Overall Budget Progress (capped visually at 100%, overspend shown clearly)
//  4. Two-column layout (desktop) / single-column stack (mobile):
//       Left:  Category-wise Budgets (Within Budget / Nearing Limit / Over Budget / Unallocated Spending)
//       Right: Spending Insights + Monthly Spending Breakdown (+ comparison table)
//  5. Budget History
//  6. Clean Budget Setup / Edit Modal with Unallocated calculation & validation
import { useMemo, useState } from "react";
import { useBudget, useBudgetHistory, useCategories } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import { addMonths, clamp, formatMonth, localMonthKey } from "@/lib/format";
import { EmptyState, SectionCard, StatCard, useFin } from "@/components/finora/shared";
import {
  BAR_CLASS,
  STATUS_CHIP,
  STATUS_LABEL,
  STATUS_TEXT,
  StatusIconOf,
  formatPct,
} from "@/components/finora/budget/budget-shared";
import { BudgetSetupModal } from "@/components/finora/budget/budget-setup-modal";
import { BudgetCategoriesSection } from "@/components/finora/budget/budget-categories-section";
import {
  BudgetHistorySection,
  BudgetInsightsSection,
  MonthlySpendingBreakdown,
} from "@/components/finora/budget/budget-insights-breakdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Percent,
  PiggyBank,
  Plus,
  Target,
  TrendingDown,
  Undo2,
  Wallet,
} from "lucide-react";

export function BudgetView() {
  const [month, setMonth] = useState(() => localMonthKey());
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupStartCopy, setSetupStartCopy] = useState(false);
  const [focusCategoryId, setFocusCategoryId] = useState<string | null>(null);

  const currentMonth = useMemo(() => localMonthKey(), []);
  const prevMonth = useMemo(() => addMonths(month, -1), [month]);

  const fin = useFin();
  const openTxModal = useFinoraStore((s) => s.openTxModal);

  const { data: budget, isLoading } = useBudget(month);
  const { data: prevBudget } = useBudget(prevMonth);
  const { data: history, isLoading: historyLoading } = useBudgetHistory();
  const { data: expenseCategories } = useCategories("EXPENSE");

  const openSetup = (opts?: { categoryId?: string | null; copyPrev?: boolean }) => {
    setFocusCategoryId(opts?.categoryId ?? null);
    setSetupStartCopy(Boolean(opts?.copyPrev));
    setSetupOpen(true);
  };

  const hasBudget = Boolean(budget?.hasBudget);
  const isOver = Boolean(hasBudget && budget && budget.remaining < 0);
  const overspentAmount = budget && budget.remaining < 0 ? Math.abs(budget.remaining) : 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* ── 1A. Page Header & Month Navigation ── */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/60 p-3.5 sm:p-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight sm:text-lg">Monthly Budget</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Plan your spending and stay within your budget.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          {/* Month selector */}
          <nav
            aria-label="Budget month"
            className="flex items-center justify-between gap-1.5 rounded-lg border border-border/70 bg-background/60 p-1 sm:justify-start"
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setMonth((m) => addMonths(m, -1))}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <span className="min-w-[8.5rem] px-2 text-center text-sm font-semibold" aria-live="polite">
              {formatMonth(month, true)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setMonth((m) => addMonths(m, 1))}
              aria-label="Next month"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            {month !== currentMonth && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => setMonth(currentMonth)}
                title="Jump to current month"
              >
                <Undo2 size={13} className="mr-1" /> Today
              </Button>
            )}
          </nav>

          {/* Primary actions */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <Button
              size="sm"
              variant="outline"
              className="h-9"
              onClick={() => openTxModal({ defaultType: "EXPENSE" })}
            >
              <Plus size={14} className="mr-1.5" /> Add Expense
            </Button>
            <Button size="sm" className="h-9" onClick={() => openSetup()}>
              {hasBudget ? (
                <>
                  <Pencil size={14} className="mr-1.5" /> Edit Budget
                </>
              ) : (
                <>
                  <Target size={14} className="mr-1.5" /> Set Budget
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* ── 1B. Four Budget Overview Cards ── */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <StatCard
          title="Total Monthly Budget"
          icon={Target}
          accent="cyan"
          loading={isLoading}
          value={hasBudget && budget ? fin.money(budget.limit) : "Not set"}
          sub={
            hasBudget && budget
              ? `${fin.money(budget.allocatedTotal)} allocated to categories`
              : formatMonth(month, true)
          }
        />
        <StatCard
          title="Total Spent"
          icon={TrendingDown}
          accent="red"
          loading={isLoading}
          value={budget ? fin.money(budget.spent) : "—"}
          sub={
            budget
              ? `${fin.money(budget.insights.dailyAverageSpending)}/day avg`
              : undefined
          }
        />
        <StatCard
          title="Remaining Budget"
          icon={Wallet}
          accent={isOver ? "red" : "green"}
          loading={isLoading}
          value={
            !hasBudget || !budget
              ? "—"
              : budget.remaining < 0
                ? `−${fin.money(overspentAmount)}`
                : `${fin.money(budget.remaining)}`
          }
          sub={
            !hasBudget || !budget
              ? "Set a monthly limit"
              : budget.remaining < 0
                ? `Overspent by ${fin.money(overspentAmount)}`
                : "Remaining this month"
          }
        />
        <StatCard
          title="Budget Used"
          icon={Percent}
          accent={
            budget?.status === "exceeded" || budget?.status === "critical"
              ? "red"
              : budget?.status === "warning"
                ? "amber"
                : "cyan"
          }
          loading={isLoading}
          value={hasBudget && budget ? formatPct(budget.utilization) : "—"}
          sub={hasBudget && budget ? STATUS_LABEL[budget.status] : "No budget configured"}
        />
      </div>

      {/* ── 1C. Overall Budget Progress (or Empty State) ── */}
      <SectionCard
        icon={PiggyBank}
        title="Overall Budget Progress"
        description={
          budget?.description
            ? `${formatMonth(month, true)} · ${budget.description}`
            : `${formatMonth(month, true)} · qualifying expense tracking`
        }
        actions={
          hasBudget && budget ? (
            <Badge variant="secondary" className={cn("rounded-full px-2.5 py-0.5 text-xs", STATUS_CHIP[budget.status])}>
              {STATUS_LABEL[budget.status]}
            </Badge>
          ) : undefined
        }
      >
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-3.5 w-full rounded-full" />
            <Skeleton className="h-4 w-48" />
          </div>
        ) : hasBudget && budget ? (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-lg font-bold finora-numeric sm:text-xl">
                {fin.money(budget.spent)}{" "}
                <span className="text-xs font-medium text-muted-foreground sm:text-sm">
                  of {fin.money(budget.limit)} monthly budget
                </span>
              </p>
              <span className={cn("text-sm font-bold finora-numeric", STATUS_TEXT[budget.status])}>
                {formatPct(budget.utilization)} used
              </span>
            </div>

            <Progress
              value={clamp(budget.utilization, 0, 100)}
              className={cn("h-3.5", BAR_CLASS[budget.status])}
              aria-label="Overall monthly budget progress"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={cn("inline-flex items-center gap-1.5 font-medium", STATUS_TEXT[budget.status])}>
                <StatusIconOf status={budget.status} size={14} />
                {budget.status === "ok" && `${fin.money(budget.remaining)} remaining · On Track`}
                {budget.status === "warning" && `Warning · ${fin.money(budget.remaining)} remaining before limit`}
                {budget.status === "critical" && "Budget Reached · 100% of monthly budget used"}
                {budget.status === "exceeded" && `Over Budget · Exceeded by ${fin.money(overspentAmount)}`}
              </span>
              <span className="text-muted-foreground">
                Unallocated budget: <span className="font-semibold text-foreground finora-numeric">{fin.money(budget.unallocatedBudget)}</span>
              </span>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={Target}
            title="No budget has been set for this month."
            description={
              budget && budget.spent > 0
                ? `You have recorded ${fin.money(budget.spent)} in qualifying expenses during ${formatMonth(month)}. Create a monthly budget or copy last month's configuration to track progress.`
                : `Set a spending limit for ${formatMonth(month, true)} to track category allocations, pacing insights, and alerts.`
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" onClick={() => openSetup()}>
                  <Target size={14} className="mr-1.5" /> Create Monthly Budget
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!prevBudget?.hasBudget}
                  title={
                    prevBudget?.hasBudget
                      ? `Copy budget setup from ${formatMonth(prevMonth)}`
                      : `No budget configured for ${formatMonth(prevMonth)}`
                  }
                  onClick={() => openSetup({ copyPrev: true })}
                >
                  <Copy size={14} className="mr-1.5" /> Copy Previous Month&apos;s Budget
                </Button>
              </div>
            }
          />
        )}
      </SectionCard>

      {/* ── 9 & 10. Two-column Desktop / Single-column Mobile ── */}
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <BudgetCategoriesSection
            month={month}
            budget={budget}
            loading={isLoading}
            onEditCategory={(catId) => openSetup({ categoryId: catId })}
            onSetupBudget={() => openSetup()}
          />
        </div>
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-5">
          <BudgetInsightsSection budget={budget} loading={isLoading} />
          <MonthlySpendingBreakdown budget={budget} loading={isLoading} />
        </div>
      </div>

      {/* ── 7. Budget History ── */}
      <BudgetHistorySection
        history={history}
        loading={historyLoading}
        selectedMonth={month}
        onSelectMonth={setMonth}
      />

      {/* ── 2. Budget Setup / Edit Modal ── */}
      {setupOpen && (
        <BudgetSetupModal
          key={`${month}-${setupStartCopy}-${focusCategoryId ?? "all"}`}
          open={setupOpen}
          onOpenChange={setSetupOpen}
          month={month}
          budget={budget}
          prevBudget={prevBudget}
          categories={expenseCategories ?? []}
          focusCategoryId={focusCategoryId}
          startWithCopy={setupStartCopy}
        />
      )}
    </div>
  );
}
