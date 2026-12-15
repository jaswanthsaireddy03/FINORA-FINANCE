"use client";

// Right-column Budget Insights, Monthly Spending Breakdown (responsive chart +
// list fallback + comparison table), and clickable Budget History.
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMonth, monthLabel, round2, safeDiv } from "@/lib/format";
import type { BudgetHistoryItem, BudgetResponse } from "@/lib/types";
import { EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { formatPct } from "@/components/finora/budget/budget-shared";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  History,
  Lightbulb,
  OctagonAlert,
  PieChart as PieChartIcon,
  TriangleAlert,
} from "lucide-react";

const CHART_PALETTE = [
  "#22d3ee", "#2dd4bf", "#34d399", "#fbbf24", "#fb7185",
  "#f97316", "#a78bfa", "#84cc16", "#e879f9", "#94a3b8",
];

function SpendingTip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; payload?: { share?: number } }[];
}) {
  const fin = useFin();
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  return (
    <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl">
      <p className="font-semibold text-foreground">{entry.name}</p>
      <p className="mt-0.5 text-muted-foreground">
        <span className="font-semibold text-foreground finora-numeric">{fin.money(Number(entry.value ?? 0))}</span>
        {entry.payload?.share != null && <> · {formatPct(entry.payload.share)}</>}
      </p>
    </div>
  );
}

function HistoryTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; fill?: string }[];
  label?: string;
}) {
  const fin = useFin();
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl">
      {label && <p className="font-semibold">{label}</p>}
      <div className="mt-1.5 space-y-1">
        {payload.map((item) => (
          <div key={item.name} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.fill ?? "#22d3ee" }} />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="ml-auto font-semibold finora-numeric">{fin.money(Number(item.value ?? 0))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Budget Insights Section (Section 5) ----------

export function BudgetInsightsSection({
  budget,
  loading,
}: {
  budget: BudgetResponse | undefined;
  loading: boolean;
}) {
  const fin = useFin();
  const [expanded, setExpanded] = useState(true);
  const insights = budget?.insights;

  return (
    <SectionCard
      icon={Lightbulb}
      title="Spending Insights"
      description={budget ? `Pacing and risk signals for ${formatMonth(budget.month)}` : "Pacing and risk signals"}
      actions={
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground lg:hidden"
          aria-expanded={expanded}
        >
          {expanded ? "Hide" : "Show"}
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
      }
    >
      {loading || !insights || !budget ? (
        <div className="space-y-2.5">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : (
        <div className={cn("space-y-2.5", !expanded && "hidden lg:block")}>
          {/* Overspend / Daily allowance banner */}
          {budget.hasBudget && budget.remaining < 0 ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-expense/30 bg-expense/10 p-3 text-xs">
              <OctagonAlert size={16} className="mt-0.5 shrink-0 text-expense" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold text-expense">
                  You have exceeded your monthly budget by {fin.money(Math.abs(budget.remaining))}.
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  Daily average so far: <span className="font-semibold text-foreground finora-numeric">{fin.money(insights.dailyAverageSpending)}</span>/day
                  {insights.elapsedDays > 0 && ` across ${insights.elapsedDays} elapsed day${insights.elapsedDays === 1 ? "" : "s"}`}.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0 rounded-xl border border-border/60 bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                  <CalendarClock size={11} aria-hidden="true" /> Daily Average
                </p>
                <p className="mt-1 truncate text-sm font-bold finora-numeric">
                  {fin.money(insights.dailyAverageSpending)}
                </p>
                <p className="mt-0.5 truncate text-[0.65rem] text-muted-foreground">
                  {insights.elapsedDays > 0
                    ? `Across ${insights.elapsedDays} day${insights.elapsedDays === 1 ? "" : "s"}`
                    : "Month has not started"}
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-border/60 bg-muted/20 p-3">
                <p className="text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                  Daily Allowance
                </p>
                <p className="mt-1 truncate text-sm font-bold text-primary finora-numeric">
                  {insights.suggestedDailyAllowance != null ? fin.money(insights.suggestedDailyAllowance) : "—"}
                </p>
                <p className="mt-0.5 truncate text-[0.65rem] text-muted-foreground">
                  {!budget.hasBudget
                    ? "Set a budget to see"
                    : insights.isPastMonth
                      ? "Month ended"
                      : insights.remainingDays === 0
                        ? "Final day of month"
                        : `${insights.remainingDays} day${insights.remainingDays === 1 ? "" : "s"} left`}
                </p>
              </div>
            </div>
          )}

          {/* Key category signals */}
          <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card/50 text-xs">
            <InsightRow
              label="Highest spending category"
              value={
                insights.highestSpendingCategory
                  ? `${insights.highestSpendingCategory.name} (${fin.money(insights.highestSpendingCategory.amount)})`
                  : "No expenses yet"
              }
            />
            <InsightRow
              label="Lowest remaining category"
              value={
                insights.lowestRemainingCategory
                  ? insights.lowestRemainingCategory.remaining < 0
                    ? `${insights.lowestRemainingCategory.name} (over by ${fin.money(Math.abs(insights.lowestRemainingCategory.remaining))})`
                    : `${insights.lowestRemainingCategory.name} (${fin.money(insights.lowestRemainingCategory.remaining)} left)`
                  : "No category limits set"
              }
              tone={
                insights.lowestRemainingCategory && insights.lowestRemainingCategory.remaining < 0
                  ? "expense"
                  : undefined
              }
            />
            <InsightRow
              label="Approaching limit (80–99%)"
              value={
                insights.approachingCategories.length > 0
                  ? insights.approachingCategories.map((c) => `${c.name} (${formatPct(c.utilization)})`).join(", ")
                  : "None"
              }
              tone={insights.approachingCategories.length > 0 ? "warning" : undefined}
            />
            <InsightRow
              label="Exceeding limit (>100%)"
              value={
                insights.exceededCategories.length > 0
                  ? insights.exceededCategories.map((c) => `${c.name} (+${fin.money(c.overspent)})`).join(", ")
                  : "None"
              }
              tone={insights.exceededCategories.length > 0 ? "expense" : undefined}
            />
            <InsightRow
              label="Total unallocated spending"
              value={fin.money(insights.unallocatedSpent)}
              tone={insights.unallocatedSpent > 0 ? "primary" : undefined}
            />
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function InsightRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warning" | "expense" | "primary";
}) {
  const valueClass =
    tone === "expense"
      ? "text-expense"
      : tone === "warning"
        ? "text-savings"
        : tone === "primary"
          ? "text-primary"
          : "text-foreground";

  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2.5">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("text-right font-semibold finora-numeric", valueClass)}>{value}</span>
    </div>
  );
}

// ---------- Monthly Spending Breakdown Section (Section 6) ----------

export function MonthlySpendingBreakdown({
  budget,
  loading,
}: {
  budget: BudgetResponse | undefined;
  loading: boolean;
}) {
  const fin = useFin();

  const slices = useMemo(() => {
    if (!budget) return [];
    const total = budget.spent;
    const all = [
      ...budget.categoryBudgets
        .filter((c) => c.spent > 0)
        .map((c) => ({ name: c.name, value: c.spent, color: c.color })),
      ...budget.unallocatedCategories.map((u) => ({ name: u.name, value: u.spent, color: u.color })),
    ].sort((a, b) => b.value - a.value);

    return all.map((item, idx) => ({
      name: item.name,
      value: item.value,
      color: item.color ?? CHART_PALETTE[idx % CHART_PALETTE.length],
      share: total > 0 ? round2(safeDiv(item.value, total) * 100) : 0,
    }));
  }, [budget]);

  return (
    <SectionCard
      icon={PieChartIcon}
      title="Monthly Spending Breakdown"
      description={budget ? `Actual spending by category · ${formatMonth(budget.month)}` : "Category breakdown"}
    >
      {loading || !budget ? (
        <div className="space-y-3">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-4">
          {slices.length === 0 ? (
            <EmptyState
              icon={PieChartIcon}
              title="No expenses recorded this month"
              description="Category spending breakdown will appear once qualifying expenses are logged."
              className="py-6"
            />
          ) : (
            <>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={slices}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {slices.map((s) => (
                        <Cell key={s.name} fill={s.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<SpendingTip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Clean legend / mobile-friendly table list */}
              <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {slices.map((s) => (
                  <li key={s.name} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-muted/30">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                    <span className="shrink-0 font-semibold finora-numeric">{fin.money(s.value)}</span>
                    <span className="w-12 shrink-0 text-right text-muted-foreground finora-numeric">
                      {formatPct(s.share)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* Current Month Comparison Table */}
          <div className="overflow-hidden rounded-xl border border-border/60">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-8 text-[0.7rem] uppercase tracking-wider">Metric</TableHead>
                  <TableHead className="h-8 text-right text-[0.7rem] uppercase tracking-wider">Current Month</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                <TableRow>
                  <TableCell className="text-muted-foreground">Total Budget</TableCell>
                  <TableCell className="text-right font-semibold finora-numeric">
                    {budget.hasBudget ? fin.money(budget.limit) : "Not set"}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="text-muted-foreground">Total Spent</TableCell>
                  <TableCell className="text-right font-semibold text-expense finora-numeric">
                    {fin.money(budget.spent)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="text-muted-foreground">
                    {budget.hasBudget && budget.remaining < 0 ? "Overspent" : "Remaining"}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-semibold finora-numeric",
                      !budget.hasBudget
                        ? "text-muted-foreground"
                        : budget.remaining < 0
                          ? "text-expense"
                          : "text-income"
                    )}
                  >
                    {budget.hasBudget
                      ? budget.remaining < 0
                        ? fin.money(Math.abs(budget.remaining))
                        : fin.money(budget.remaining)
                      : "—"}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="text-muted-foreground">Allocation Used</TableCell>
                  <TableCell className="text-right font-semibold finora-numeric">
                    {budget.hasBudget ? formatPct(budget.utilization) : "—"}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

// ---------- Budget History Section (Section 7) ----------

function historyBadgeClass(u: number): string {
  if (u > 100) return "bg-expense/12 text-expense border-expense/25";
  if (u >= 80) return "bg-savings/12 text-savings border-savings/25";
  return "bg-income/12 text-income border-income/25";
}

export function BudgetHistorySection({
  history,
  loading,
  selectedMonth,
  onSelectMonth,
}: {
  history: BudgetHistoryItem[] | undefined;
  loading: boolean;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
}) {
  const fin = useFin();
  const sortedDesc = useMemo(() => [...(history ?? [])].sort((a, b) => b.month.localeCompare(a.month)), [history]);
  const chartData = useMemo(
    () =>
      [...(history ?? [])]
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-12)
        .map((item) => ({ label: monthLabel(item.month), limit: item.limit, spent: item.spent })),
    [history]
  );

  return (
    <SectionCard
      icon={History}
      title="Budget History"
      description="Configured monthly limits vs qualifying spending — click any month to view"
    >
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : !history || history.length === 0 ? (
        <EmptyState
          icon={History}
          title="No budget history yet"
          description="Save a monthly budget to track limit vs actual spending across months."
          className="py-8"
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="space-y-2 md:hidden">
              {sortedDesc.map((item) => (
                <button
                  key={item.month}
                  type="button"
                  onClick={() => onSelectMonth(item.month)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors",
                    item.month === selectedMonth
                      ? "border-primary/45 bg-primary/8"
                      : "border-border/70 bg-card/60 hover:bg-muted/30"
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{formatMonth(item.month)}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Limit <span className="font-medium text-foreground finora-numeric">{fin.money(item.limit)}</span>
                      {" · "}
                      Spent <span className="font-medium text-expense finora-numeric">{fin.money(item.spent)}</span>
                    </p>
                  </div>
                  <Badge variant="secondary" className={cn("shrink-0 rounded-full", historyBadgeClass(item.utilization))}>
                    {formatPct(item.utilization)}
                  </Badge>
                </button>
              ))}
            </div>

            <div className="hidden overflow-hidden rounded-xl border border-border/60 md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Budget</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead className="text-right">Used</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedDesc.map((item) => (
                    <TableRow
                      key={item.month}
                      onClick={() => onSelectMonth(item.month)}
                      className={cn("cursor-pointer", item.month === selectedMonth && "bg-primary/8")}
                    >
                      <TableCell className="font-medium">{formatMonth(item.month)}</TableCell>
                      <TableCell className="text-right finora-numeric">{fin.money(item.limit)}</TableCell>
                      <TableCell className="text-right text-expense finora-numeric">{fin.money(item.spent)}</TableCell>
                      <TableCell className="text-right">
                        <Badge variant="secondary" className={cn("rounded-full", historyBadgeClass(item.utilization))}>
                          {formatPct(item.utilization)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <p className="mb-2 text-xs font-medium text-muted-foreground">Budget vs Actual Spending</p>
            <div className="h-56 w-full sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  />
                  <YAxis
                    width={68}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickFormatter={(v: number) => fin.money(v, { compact: true, decimals: 0 })}
                  />
                  <Tooltip content={<HistoryTip />} cursor={{ fill: "rgba(148, 163, 184, 0.08)" }} />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    formatter={(value: string) => <span className="text-xs text-muted-foreground">{value}</span>}
                  />
                  <Bar dataKey="limit" name="Budget" fill="#22d3ee" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="spent" name="Spent" fill="#fb7185" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
