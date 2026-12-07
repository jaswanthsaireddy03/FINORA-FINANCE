"use client";

// Reports & Analytics: period-filtered charts, sortable category breakdown,
// generated insights and an exportable monthly summary. All data comes from
// /api/reports and /api/monthly-summary via the hooks in lib/hooks.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useMonthlySummary, useReports, type ReportRangeInput } from "@/lib/hooks";
import { downloadFile } from "@/lib/api";
import {
  addMonths, computeReportRange, formatDate, formatMonth, getCurrencySymbol, localMonthKey,
  type RangeKey,
} from "@/lib/format";
import { CategoryBadge, EmptyState, SectionCard, StatCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { CategoryBreakdown, Insight } from "@/lib/types";
import {
  ArrowDown, ArrowDownUp, ArrowLeftRight, ArrowUp, BarChart3, CalendarClock, CalendarDays, CalendarRange,
  ChevronLeft, ChevronRight, Download, FileText, Loader2, Percent, PiggyBank, PieChart as PieChartIcon, Receipt, Repeat,
  Sparkles, Tags, TrendingDown, TrendingUp, Trophy, Wallet, type LucideIcon,
} from "lucide-react";

// ---------- constants ----------

const PALETTE = [
  "#22d3ee", "#2dd4bf", "#34d399", "#fbbf24", "#fb7185", "#f97316", "#a78bfa", "#84cc16",
  "#e879f9", "#94a3b8", "#eab308", "#ec4899",
];
const INCOME_HEX = "#34d399";
const EXPENSE_HEX = "#fb7185";
const SAVINGS_HEX = "#fbbf24";
const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11 } as const;
const GRID_STROKE = "var(--border)";
const CURSOR_FILL = { fill: "rgba(148, 163, 184, 0.10)" } as const;

const RANGE_PILLS: { key: RangeKey; label: string }[] = [
  { key: "thisMonth", label: "This Month" },
  { key: "lastMonth", label: "Last Month" },
  { key: "thisYear", label: "This Year" },
  { key: "lastYear", label: "Last Year" },
  { key: "all", label: "All Time" },
  { key: "custom", label: "Custom" },
];

const INSIGHT_ICONS: Record<string, LucideIcon> = {
  Trophy, PiggyBank, TrendingUp, TrendingDown, CalendarClock, Repeat, Percent,
};
const INSIGHT_TONES: Record<Insight["tone"], { box: string; title: string }> = {
  positive: { box: "bg-income/12 text-income border-income/25", title: "text-income" },
  negative: { box: "bg-expense/12 text-expense border-expense/25", title: "text-expense" },
  neutral: { box: "bg-primary/12 text-primary border-primary/25", title: "text-primary" },
};

type SortKey = "name" | "count" | "amount" | "percentage";
type SortState = { key: SortKey; dir: "asc" | "desc" };

function compareRows(a: CategoryBreakdown, b: CategoryBreakdown, key: SortKey): number {
  if (key === "name") return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  return a[key] - b[key];
}

// ---------- chart building blocks ----------

function ChartSkeleton({ className = "h-56 min-[400px]:h-64 sm:h-72" }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-muted/40", className)} aria-hidden="true" />;
}

interface TipEntry {
  name?: string | number;
  value?: string | number;
  color?: string;
  payload?: { percentage?: number };
}

function MoneyTooltip({ active, payload, label, money }: {
  active?: boolean;
  payload?: TipEntry[];
  label?: string | number;
  money: (n: number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur-sm">
      {label != null && label !== "" && <p className="mb-1.5 font-semibold text-foreground">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, i) => {
          const value = typeof entry.value === "number" ? entry.value : Number(entry.value) || 0;
          return (
            <div key={i} className="flex items-center justify-between gap-5">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color ?? "#94a3b8" }} aria-hidden="true" />
                {entry.name}
              </span>
              <span className="finora-numeric font-semibold text-foreground">{money(value)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PieTooltip({ active, payload, money }: {
  active?: boolean;
  payload?: TipEntry[];
  money: (n: number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  const amount = typeof entry.value === "number" ? entry.value : Number(entry.value) || 0;
  const percentage = entry.payload?.percentage;
  return (
    <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur-sm">
      <p className="font-semibold text-foreground">{entry.name}</p>
      <p className="mt-0.5 text-muted-foreground">
        <span className="finora-numeric font-semibold text-foreground">{money(amount)}</span>
        {percentage != null && <> · {percentage.toFixed(1)}% of total</>}
      </p>
    </div>
  );
}

function LegendRows({ rows, colors, money }: {
  rows: CategoryBreakdown[];
  colors: (name: string) => string;
  money: (n: number, opts?: { compact?: boolean; decimals?: number }) => string;
}) {
  return (
    <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1">
      {rows.map((c) => (
        <li key={c.name} className="flex items-center gap-2.5 text-xs">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors(c.name) }} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-foreground/90">{c.name}</span>
          <span className="finora-numeric shrink-0 font-medium text-foreground/90">{money(c.amount, { compact: true })}</span>
          <span className="finora-numeric w-12 shrink-0 text-right text-muted-foreground">{c.percentage.toFixed(1)}%</span>
        </li>
      ))}
    </ul>
  );
}

function legendText(value: string) {
  return <span className="text-muted-foreground">{value}</span>;
}

// ---------- main view ----------

export function ReportsView() {
  const fin = useFin();
  const [rangeKey, setRangeKey] = useState<RangeKey>("thisMonth");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [appliedCustom, setAppliedCustom] = useState<{ from: string; to: string } | null>(null);
  const [sort, setSort] = useState<SortState>({ key: "amount", dir: "desc" });

  const computed = useMemo(
    () => computeReportRange(rangeKey, appliedCustom?.from, appliedCustom?.to),
    [rangeKey, appliedCustom]
  );
  const rangeInput = useMemo<ReportRangeInput>(
    () => ({ key: rangeKey, from: computed.from, to: computed.to }),
    [rangeKey, computed]
  );
  const { data, isLoading } = useReports(rangeInput);

  const period = data?.period;
  const summary = data?.summary;
  const prev = data?.prevSummary;
  const money: (n: number, opts?: { compact?: boolean; decimals?: number }) => string = fin.money;
  const compactMoney = (v: number) => fin.money(v, { compact: true, decimals: 0 });

  const expenseByCategory = useMemo(() => data?.expenseByCategory ?? [], [data]);
  const incomeBySource = useMemo(() => data?.incomeBySource ?? [], [data]);
  const monthlyTrend = useMemo(
    // API already returns short month labels ("Dec 26") in `month`.
    () => (data?.monthlyTrend ?? []).map((d) => ({ ...d, label: d.month })),
    [data]
  );
  const dailySpending = useMemo(() => data?.dailySpending ?? [], [data]);
  const dailyGranularity = data?.dailyGranularity ?? "day";
  const insights = useMemo(() => data?.insights ?? [], [data]);

  // Stable per-category colors (independent of table sorting).
  const expenseColorOf = useMemo(() => {
    const map = new Map<string, string>();
    expenseByCategory.forEach((c, i) => map.set(c.name, c.color ?? PALETTE[i % PALETTE.length]));
    return map;
  }, [expenseByCategory]);
  const incomeColorOf = useMemo(() => {
    const map = new Map<string, string>();
    incomeBySource.forEach((c, i) => map.set(c.name, c.color ?? PALETTE[i % PALETTE.length]));
    return map;
  }, [incomeBySource]);
  const expenseColor = (name: string) => expenseColorOf.get(name) ?? "#94a3b8";
  const incomeColor = (name: string) => incomeColorOf.get(name) ?? "#94a3b8";

  const topCategories = useMemo(() => expenseByCategory.slice(0, 8), [expenseByCategory]);
  const sortedCategories = useMemo(() => {
    const rows = [...expenseByCategory];
    rows.sort((a, b) => {
      const cmp = compareRows(a, b, sort.key);
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [expenseByCategory, sort]);

  const dailyEmpty = dailySpending.length === 0 || dailySpending.every((d) => d.income === 0 && d.expenses === 0);
  const trendEmpty = monthlyTrend.length === 0;
  const singleMonthTrend = monthlyTrend.length === 1;

  const activeLabel = period?.label ?? RANGE_PILLS.find((p) => p.key === rangeKey)?.label ?? "—";
  const rangeFrom = period?.from ?? computed.from;
  const rangeTo = period?.to ?? computed.to;
  const rangeDates = rangeFrom
    ? `${formatDate(rangeFrom)} – ${formatDate(rangeTo)}`
    : `through ${formatDate(rangeTo)}`;

  const customReady = customFrom !== "" && customTo !== "" && customFrom <= customTo;
  const applyCustom = () => {
    if (!customFrom || !customTo || customFrom > customTo) return;
    setAppliedCustom({ from: customFrom, to: customTo });
    toast.success(`Custom range applied: ${formatDate(customFrom)} – ${formatDate(customTo)}.`);
  };

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key
      ? { key, dir: s.dir === "desc" ? "asc" : "desc" }
      : { key, dir: key === "name" ? "asc" : "desc" }));

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* ---- Period filter bar ---- */}
      <section
        aria-label="Report period filter"
        className="rounded-xl border border-border/70 bg-card/60 p-3.5 backdrop-blur-sm sm:p-4 lg:sticky lg:top-[4.5rem] lg:z-20"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            {/* Below md: single-row snap scroller (finora-hscroll). The `!` variants
                neutralize the unlayered .finora-hscroll at md+ so desktop keeps its
                exact wrapping, non-scrolling layout. */}
            <div
              className="finora-hscroll max-md:-mx-1 max-md:px-1 max-md:py-0.5 md:flex md:flex-wrap! md:overflow-visible! gap-1.5"
              role="group"
              aria-label="Report period"
            >
              {RANGE_PILLS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setRangeKey(p.key)}
                  aria-pressed={rangeKey === p.key}
                  className={cn(
                    "whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                    rangeKey === p.key
                      ? "border-primary/50 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground hover:border-primary/30 hover:text-foreground"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <CalendarRange size={13} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="font-semibold text-foreground">{activeLabel}</span>
              </span>
              <span>{rangeDates}</span>
              {data && (
                <Badge variant="secondary" className="rounded-full bg-primary/12 text-primary border-primary/25 font-medium">
                  {data.summary.transactions} transactions
                </Badge>
              )}
            </div>
          </div>
          {rangeKey === "custom" && (
            <div className="flex flex-wrap items-end gap-2.5 border-t border-border/60 pt-3">
              <div>
                <label htmlFor="report-from" className="mb-1 block text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                  From
                </label>
                <Input
                  id="report-from"
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 w-full sm:w-40 finora-numeric"
                  aria-label="Custom range start date"
                />
              </div>
              <div>
                <label htmlFor="report-to" className="mb-1 block text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                  To
                </label>
                <Input
                  id="report-to"
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 w-full sm:w-40 finora-numeric"
                  aria-label="Custom range end date"
                />
              </div>
              <Button size="sm" className="h-9" disabled={!customReady} onClick={applyCustom}>
                Apply
              </Button>
              {customFrom && customTo && customFrom > customTo && (
                <p className="text-xs text-expense">Start date must be on or before the end date.</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ---- Summary cards ---- */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatCard
          title="Period Income"
          icon={TrendingUp}
          accent="green"
          loading={isLoading}
          value={summary ? fin.money(summary.income) : "—"}
          sub={summary && prev ? <PrevDelta current={summary.income} previous={prev.income} money={money} /> : undefined}
        />
        <StatCard
          title="Period Expenses"
          icon={TrendingDown}
          accent="red"
          loading={isLoading}
          value={summary ? fin.money(summary.expenses) : "—"}
          sub={summary && prev ? <PrevDelta current={summary.expenses} previous={prev.expenses} money={money} invert /> : undefined}
        />
        <StatCard
          title="Net Cashflow"
          icon={ArrowLeftRight}
          accent={summary && summary.net < 0 ? "red" : "cyan"}
          loading={isLoading}
          value={summary ? fin.money(summary.net) : "—"}
          sub={summary ? (
            <>
              <span className={summary.net >= 0 ? "font-medium text-income" : "font-medium text-expense"}>
                {summary.net >= 0 ? "▲ Surplus" : "▼ Deficit"}
              </span>
              <span>· Savings rate {summary.savingsRate.toFixed(1)}%</span>
            </>
          ) : undefined}
        />
        <StatCard
          title="Top Expense Category"
          icon={Trophy}
          accent="amber"
          loading={isLoading}
          value={summary?.topCategory?.name ?? "—"}
          sub={summary?.topCategory ? (
            <>{fin.money(summary.topCategory.amount)} · {summary.topCategory.percentage.toFixed(1)}% of expenses</>
          ) : "No expenses in this period"}
        />
      </div>

      {/* ---- Breakdown + comparison ---- */}
      <div className="grid grid-cols-1 gap-4 items-start lg:grid-cols-2">
        <SectionCard
          icon={PieChartIcon}
          title="Expense Breakdown by Category"
          description="Where your money went in this period"
          className="lg:col-span-1"
        >
          {isLoading ? (
            <ChartSkeleton />
          ) : expenseByCategory.length === 0 ? (
            <EmptyState
              icon={PieChartIcon}
              title="No expenses in this period"
              description="Log an expense or widen the range to see the breakdown."
            />
          ) : (
            <>
              <div className="h-56 min-[400px]:h-64 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip content={<PieTooltip money={money} />} />
                    <Pie
                      data={expenseByCategory}
                      dataKey="amount"
                      nameKey="name"
                      innerRadius="58%"
                      outerRadius="86%"
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={1}
                    >
                      {expenseByCategory.map((c) => <Cell key={c.name} fill={expenseColor(c.name)} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <LegendRows rows={expenseByCategory} colors={expenseColor} money={money} />
            </>
          )}
        </SectionCard>

        <SectionCard
          icon={BarChart3}
          title="Income vs Expenses Comparison"
          description="Monthly totals across the selected period"
          className="lg:col-span-1"
        >
          {isLoading ? (
            <ChartSkeleton />
          ) : trendEmpty ? (
            <EmptyState
              icon={BarChart3}
              title="No months to compare"
              description="Nothing recorded in this period — the comparison builds as you add transactions."
            />
          ) : (
            <div className="space-y-2.5">
              <div className="h-56 min-[400px]:h-64 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyTrend} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                    <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                    <Tooltip content={<MoneyTooltip money={money} />} cursor={CURSOR_FILL} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                    <Bar dataKey="income" name="Income" fill={INCOME_HEX} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="expenses" name="Expenses" fill={EXPENSE_HEX} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[0.68rem] text-muted-foreground">
                Range: {activeLabel} · {rangeDates} — grouped by month.
              </p>
            </div>
          )}
        </SectionCard>
      </div>

      {/* ---- Trends row ---- */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard icon={TrendingUp} title="Monthly Income Trend" description="Income per month across the period">
          {isLoading ? (
            <ChartSkeleton />
          ) : trendEmpty ? (
            <EmptyState title="No income history yet" description="Add income transactions to see how your earnings move over time." />
          ) : (
            <div className="h-56 min-[400px]:h-64 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                  <Tooltip content={<MoneyTooltip money={money} />} />
                  <Line
                    type="monotone"
                    dataKey="income"
                    name="Income"
                    stroke={INCOME_HEX}
                    strokeWidth={2.5}
                    dot={singleMonthTrend}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard icon={TrendingDown} title="Monthly Expense Trend" description="Spending per month across the period">
          {isLoading ? (
            <ChartSkeleton />
          ) : trendEmpty ? (
            <EmptyState title="No expense history yet" description="Add expense transactions to see how your spending moves over time." />
          ) : (
            <div className="h-56 min-[400px]:h-64 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                  <Tooltip content={<MoneyTooltip money={money} />} />
                  <Line
                    type="monotone"
                    dataKey="expenses"
                    name="Expenses"
                    stroke={EXPENSE_HEX}
                    strokeWidth={2.5}
                    dot={singleMonthTrend}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard icon={PiggyBank} title="Savings Trend" description="Income minus expenses per month">
          {isLoading ? (
            <ChartSkeleton />
          ) : trendEmpty ? (
            <EmptyState title="No savings history yet" description="Savings appear once you record income and expenses in the same months." />
          ) : (
            <div className="h-56 min-[400px]:h-64 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="finoraSavingsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={SAVINGS_HEX} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={SAVINGS_HEX} stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                  <Tooltip content={<MoneyTooltip money={money} />} />
                  <Area
                    type="monotone"
                    dataKey="savings"
                    name="Savings"
                    stroke={SAVINGS_HEX}
                    strokeWidth={2.5}
                    fill="url(#finoraSavingsFill)"
                    dot={singleMonthTrend}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>
      </div>

      {/* ---- Daily spending analysis ---- */}
      <SectionCard
        icon={CalendarClock}
        title="Daily Spending Analysis"
        description={dailyGranularity === "week" ? "Income and expenses aggregated by week" : "Income and expenses by day"}
      >
        {isLoading ? (
          <ChartSkeleton className="h-64 sm:h-80" />
        ) : dailyEmpty ? (
          <EmptyState
            icon={CalendarClock}
            title="No activity in this period"
            description="Log income or expenses to see the rhythm of your spending."
          />
        ) : (
          <div className="h-64 sm:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailySpending} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} interval="preserveStartEnd" />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                <Tooltip content={<MoneyTooltip money={money} />} cursor={CURSOR_FILL} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                <Bar dataKey="expenses" name="Expenses" fill={EXPENSE_HEX} radius={[3, 3, 0, 0]} maxBarSize={18} />
                <Bar dataKey="income" name="Income" fill={INCOME_HEX} radius={[3, 3, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </SectionCard>

      {/* ---- Category-wise analysis + income sources ---- */}
      <div className="grid grid-cols-1 gap-4 items-start lg:grid-cols-2">
        <SectionCard icon={Tags} title="Category-wise Expense Analysis" description="Top 8 expense categories by amount">
          {isLoading ? (
            <ChartSkeleton className="h-64 sm:h-80" />
          ) : topCategories.length === 0 ? (
            <EmptyState
              icon={Tags}
              title="No expense categories yet"
              description="Categorised spending shows up here as soon as you log expenses."
            />
          ) : (
            <div className="h-64 sm:h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topCategories} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} horizontal={false} />
                  <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={compactMoney} />
                  <YAxis type="category" dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} width={104} />
                  <Tooltip content={<MoneyTooltip money={money} />} cursor={CURSOR_FILL} />
                  <Bar dataKey="amount" name="Spent" radius={[0, 4, 4, 0]} maxBarSize={16}>
                    {topCategories.map((c) => <Cell key={c.name} fill={expenseColor(c.name)} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard icon={Wallet} title="Income Source Breakdown" description="Where your money came from in this period">
          {isLoading ? (
            <ChartSkeleton />
          ) : incomeBySource.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No income in this period"
              description="Record income to see which sources contribute the most."
            />
          ) : (
            <>
              <div className="h-56 min-[400px]:h-64 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip content={<PieTooltip money={money} />} />
                    <Pie
                      data={incomeBySource}
                      dataKey="amount"
                      nameKey="name"
                      innerRadius="58%"
                      outerRadius="86%"
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={1}
                    >
                      {incomeBySource.map((c) => <Cell key={c.name} fill={incomeColor(c.name)} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <LegendRows rows={incomeBySource} colors={incomeColor} money={money} />
            </>
          )}
        </SectionCard>
      </div>

      {/* ---- Detailed category breakdown ---- */}
      <SectionCard
        icon={Receipt}
        title="Detailed Category Breakdown"
        description="Every expense category with counts, totals and share of outflow — click a column to sort"
      >
        {isLoading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-4 px-3">
                <Skeleton className="h-6 w-32 rounded-full" />
                <Skeleton className="h-4 w-10" />
                <Skeleton className="ml-auto h-4 w-24" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        ) : expenseByCategory.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No expense categories to break down"
            description="Record a few expenses and this ledger fills in automatically."
          />
        ) : (
          <>
            {/* Phones: compact sort controls (table headers are md+ only). */}
            <div
              className="md:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 mb-3"
              role="group"
              aria-label="Sort categories"
            >
              {([["name", "Name"], ["count", "Count"], ["amount", "Amount"], ["percentage", "%"]] as const).map(([key, label]) => {
                const active = sort.key === key;
                const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowDownUp;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleSort(key)}
                    aria-pressed={active}
                    className={cn(
                      "flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "border-primary/50 bg-primary/12 text-primary"
                        : "border-border text-muted-foreground"
                    )}
                  >
                    {label}
                    <Icon size={12} className={active ? "text-primary" : "opacity-40"} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            {/* Phones: category cards instead of the wide table. */}
            <div className="md:hidden space-y-2">
              {sortedCategories.map((c) => (
                <div key={c.name} className="rounded-xl border border-border/70 bg-card/60 p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <CategoryBadge category={{ name: c.name, type: "EXPENSE", color: c.color }} />
                    <span className="finora-numeric shrink-0 text-sm font-semibold">{fin.money(c.amount)}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-3 text-[0.7rem] text-muted-foreground">
                    <span><span className="finora-numeric font-medium text-foreground">{c.count}</span> transactions</span>
                    <span className="finora-numeric font-medium">{c.percentage.toFixed(1)}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${Math.min(c.percentage, 100)}%`, backgroundColor: expenseColor(c.name) }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {/* Tablet/desktop: the original sortable table, unchanged. */}
            <div className="hidden md:block overflow-x-auto rounded-lg border border-border/60">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>
                      <SortHeader label="Category" sortKey="name" sort={sort} onSort={toggleSort} />
                    </TableHead>
                    <TableHead className="text-center">
                      <SortHeader label="Transactions" sortKey="count" sort={sort} onSort={toggleSort} />
                    </TableHead>
                    <TableHead className="text-right">
                      <SortHeader label="Total Spent" sortKey="amount" sort={sort} onSort={toggleSort} />
                    </TableHead>
                    <TableHead className="text-right">
                      <SortHeader label="% of Outflow" sortKey="percentage" sort={sort} onSort={toggleSort} />
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedCategories.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell><CategoryBadge category={{ name: c.name, type: "EXPENSE", color: c.color }} /></TableCell>
                      <TableCell className="text-center">
                        <span className="finora-numeric text-xs text-muted-foreground">{c.count}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="finora-numeric text-sm font-semibold">{fin.money(c.amount)}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          <span className="finora-numeric w-12 text-xs text-muted-foreground">{c.percentage.toFixed(1)}%</span>
                          <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-muted sm:block" aria-hidden="true">
                            <span
                              className="block h-full rounded-full"
                              style={{ width: `${Math.min(c.percentage, 100)}%`, backgroundColor: expenseColor(c.name) }}
                            />
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </SectionCard>

      {/* ---- Financial insights ---- */}
      <SectionCard icon={Sparkles} title="Financial Insights" description="Automatically generated observations about your money">
        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
          </div>
        ) : insights.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="Not enough data yet"
            description="Insights appear once you record a few transactions."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {insights.map((ins) => {
              const Icon = INSIGHT_ICONS[ins.icon] ?? Sparkles;
              const tone = INSIGHT_TONES[ins.tone];
              return (
                <div key={ins.id} className="rounded-xl border border-border/60 bg-card/60 p-4">
                  <div className="flex items-start gap-3">
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border", tone.box)}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className={cn("text-sm font-semibold", tone.title)}>{ins.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{ins.text}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* ---- Monthly summary ---- */}
      <MonthlySummarySection />
    </div>
  );
}

// ---------- helper components ----------

function PrevDelta({ current, previous, invert = false, money }: {
  current: number;
  previous: number;
  invert?: boolean;
  money: (n: number) => string;
}) {
  if (previous === 0 && current === 0) return <span>no change vs previous period</span>;
  if (previous === 0) return <span className="font-medium text-primary">new vs previous period</span>;
  const diff = current - previous;
  if (diff === 0) return <span>flat vs previous period</span>;
  const up = diff > 0;
  const good = invert ? !up : up;
  const pct = Math.abs((diff / previous) * 100);
  return (
    <span className={cn("font-medium", good ? "text-income" : "text-expense")}>
      {up ? "▲" : "▼"} {money(Math.abs(diff))} ({pct >= 999 ? "999+" : pct.toFixed(0)}%) vs previous period
    </span>
  );
}

function SortHeader({ label, sortKey, sort, onSort }: {
  label: string;
  sortKey: SortKey;
  sort: SortState;
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowDownUp;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label}${active ? `, currently ${sort.dir === "asc" ? "ascending" : "descending"}` : ""}`}
      className={cn(
        "inline-flex items-center gap-1 text-[0.7rem] uppercase tracking-wider transition-colors hover:text-foreground",
        active && "text-foreground"
      )}
    >
      {label}
      <Icon size={12} className={active ? "text-primary" : "opacity-40"} aria-hidden="true" />
    </button>
  );
}

function MomDelta({ current, previous, goodWhenUp = true, format }: {
  current: number;
  previous: number;
  goodWhenUp?: boolean;
  format: (n: number) => string;
}) {
  if (previous === 0 && current === 0) return <span className="text-muted-foreground">no activity to compare</span>;
  const diff = current - previous;
  if (diff === 0) return <span className="text-muted-foreground">same as last month</span>;
  const up = diff > 0;
  const good = goodWhenUp ? up : !up;
  return (
    <span className={cn("font-medium", good ? "text-income" : "text-expense")}>
      {up ? "▲" : "▼"} {format(Math.abs(diff))} vs last month
    </span>
  );
}

function StatTile({ label, value, valueClass, children }: {
  label: string;
  value: string;
  valueClass?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/25 p-3.5">
      <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("mt-1 truncate text-lg font-bold finora-numeric", valueClass)} title={value}>{value}</p>
      <div className="mt-1.5 text-[0.65rem] text-muted-foreground">{children}</div>
    </div>
  );
}

// ---------- monthly summary with exports ----------

function MonthlySummarySection() {
  const fin = useFin();
  const [month, setMonth] = useState<string>(() => localMonthKey());
  const [pdfBusy, setPdfBusy] = useState(false);
  const { data: ms, isLoading } = useMonthlySummary(month);
  const money = fin.money;
  const monthLabelLong = ms?.label ?? formatMonth(month, true);

  const downloadCsv = () => {
    downloadFile(`/api/export?month=${month}`, `finora-summary-${month}.csv`);
    toast.success(`CSV for ${monthLabelLong} downloaded.`);
  };

  const downloadPdf = async () => {
    if (!ms || ms.transactions === 0) return;
    try {
      setPdfBusy(true);
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      // Standard PDF fonts cannot render the rupee sign — print bare numbers + a currency note.
      const symbol = getCurrencySymbol(fin.currency);
      const moneyPlain = (n: number) => fin.money(n).replace(symbol, "").trim();
      const signedMoney = (n: number) => `${n >= 0 ? "+" : "-"}${moneyPlain(Math.abs(n))}`;

      doc.setFillColor(34, 211, 238);
      doc.rect(0, 0, 210, 4, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.setTextColor(15, 23, 42);
      doc.text("FINORA — Monthly Financial Summary", 105, 28, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(12);
      doc.setTextColor(100, 116, 139);
      doc.text(monthLabelLong, 105, 37, { align: "center" });
      doc.setDrawColor(203, 213, 225);
      doc.line(20, 45, 190, 45);

      const rows: [string, string][] = [
        ["Total Income", moneyPlain(ms.income)],
        ["Total Expenses", moneyPlain(ms.expenses)],
        ["Net Savings", moneyPlain(ms.net)],
        ["Savings Rate", `${ms.savingsRate.toFixed(1)}%`],
        ["Top Expense Category", ms.topCategory ? `${ms.topCategory.name} — ${moneyPlain(ms.topCategory.amount)}` : "None"],
        ["Transactions Recorded", String(ms.transactions)],
      ];
      let y = 60;
      doc.setFontSize(12);
      for (const [label, value] of rows) {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(label, 20, y);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(value, 190, y, { align: "right" });
        y += 11;
        doc.setDrawColor(241, 245, 249);
        doc.line(20, y - 6.5, 190, y - 6.5);
      }

      y += 6;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text("Compared to previous month", 20, y);
      y += 7;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      const comps: [string, string][] = [
        ["Income", signedMoney(ms.income - ms.prev.income)],
        ["Expenses", signedMoney(ms.expenses - ms.prev.expenses)],
        ["Net savings", signedMoney(ms.net - ms.prev.net)],
        ["Transactions", `${ms.transactions - ms.prev.transactions >= 0 ? "+" : "-"}${Math.abs(ms.transactions - ms.prev.transactions)}`],
      ];
      for (const [label, value] of comps) {
        doc.text(`${label}: ${value}`, 20, y);
        y += 6;
      }

      doc.setFontSize(9);
      doc.setTextColor(148, 163, 184);
      doc.text("FINORA — Your Money. Your Control.", 105, 288, { align: "center" });
      doc.text(`All amounts in ${fin.currency}. Generated ${new Date().toLocaleDateString()}.`, 105, 293, { align: "center" });

      doc.save(`finora-summary-${month}.pdf`);
      toast.success(`PDF for ${monthLabelLong} downloaded.`);
    } catch {
      toast.error("Could not generate the PDF. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };

  const hasData = !!ms && ms.transactions > 0;

  return (
    <SectionCard
      icon={CalendarDays}
      title="Monthly Summary"
      description="Any month, compared with the previous one — export as CSV or PDF"
    >
      {isLoading ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-8 w-48" />
            <div className="flex gap-2">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-8 w-32" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setMonth(addMonths(month, -1))}
                aria-label="Previous month"
              >
                <ChevronLeft size={15} />
              </Button>
              <span className="min-w-[9.5rem] text-center text-sm font-semibold">{monthLabelLong}</span>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setMonth(addMonths(month, 1))}
                aria-label="Next month"
              >
                <ChevronRight size={15} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="ml-1"
                onClick={() => setMonth(localMonthKey())}
                disabled={month === localMonthKey()}
              >
                Today
              </Button>
            </div>
            {hasData && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={downloadCsv}>
                  <Download size={14} className="mr-1.5" /> Download CSV
                </Button>
                <Button size="sm" onClick={() => void downloadPdf()} disabled={pdfBusy}>
                  {pdfBusy ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <FileText size={14} className="mr-1.5" />}
                  Download PDF
                </Button>
              </div>
            )}
          </div>

          {!ms || ms.transactions === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title={`Nothing recorded in ${monthLabelLong}`}
              description="No income or expenses were logged in this month. Jump to another month with the arrows, or add a transaction."
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <StatTile label="Income" value={fin.money(ms.income)} valueClass="text-income">
                <MomDelta current={ms.income} previous={ms.prev.income} format={money} />
              </StatTile>
              <StatTile label="Expenses" value={fin.money(ms.expenses)} valueClass="text-expense">
                <MomDelta current={ms.expenses} previous={ms.prev.expenses} format={money} goodWhenUp={false} />
              </StatTile>
              <StatTile label="Net Savings" value={fin.money(ms.net)} valueClass={ms.net >= 0 ? "text-income" : "text-expense"}>
                <MomDelta current={ms.net} previous={ms.prev.net} format={money} />
              </StatTile>
              <StatTile label="Savings Rate" value={`${ms.savingsRate.toFixed(1)}%`} valueClass="text-savings">
                <MomDelta current={ms.savingsRate} previous={ms.prev.savingsRate} format={(n) => `${n.toFixed(1)} pts`} />
              </StatTile>
              <StatTile label="Top Expense Category" value={ms.topCategory?.name ?? "—"}>
                <p>
                  {ms.topCategory ? fin.money(ms.topCategory.amount) : "no expenses"}
                  <span className="block">prev: {ms.prev.topCategory?.name ?? "—"}</span>
                </p>
              </StatTile>
              <StatTile label="Transactions" value={String(ms.transactions)}>
                <MomDelta current={ms.transactions} previous={ms.prev.transactions} format={(n) => `${n}`} />
              </StatTile>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
