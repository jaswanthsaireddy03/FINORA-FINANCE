"use client";

// Savings Growth Analytics (Module 1.D): daily contributions, monthly growth
// with end-of-month balance, yearly growth, account-wise distribution and
// deposits-vs-withdrawals — all from real records via /api/savings/summary.
import { useMemo } from "react";
import { useSavingsSummary } from "@/lib/hooks";
import { EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatMonth } from "@/lib/format";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";
import { BarChart3, Coins, PieChart as PieIcon, TrendingUp } from "lucide-react";

const DEPOSIT_HEX = "#34d399";
const WITHDRAWAL_HEX = "#fb7185";
const BALANCE_HEX = "#fbbf24";
const PIE_COLORS = ["#fbbf24", "#22d3ee", "#34d399", "#8b5cf6", "#f472b6", "#0ea5e9", "#f97316", "#94a3b8"];
const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11 } as const;
const GRID_STROKE = "var(--border)";
const CURSOR_FILL = { fill: "rgba(148, 163, 184, 0.10)" } as const;

export function AnalyticsTab({ month, actions }: { month: string; actions: SavingsActions }) {
  const fin = useFin();
  const { data, isLoading } = useSavingsSummary(month);

  const compactMoney = (v: number) => fin.money(v, { compact: true, decimals: 0 });
  const legendText = (value: string) => <span className="text-muted-foreground">{value}</span>;

  const daily = useMemo(() => data?.daily ?? [], [data]);
  const monthly = useMemo(() => data?.monthly ?? [], [data]);
  const yearly = useMemo(() => data?.yearly ?? [], [data]);
  const byAccount = useMemo(() => (data?.byAccount ?? []).filter((a) => a.balance > 0 || a.deposits > 0), [data]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Daily savings contributions (selected month) */}
        <SectionCard
          icon={BarChart3}
          title="Daily Savings Contributions"
          description={`Deposits & withdrawals per day · ${formatMonth(month, true)}`}
          className="xl:col-span-2"
        >
          <ChartBox height={230} loading={isLoading} empty={daily.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={18} />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                <Tooltip content={<MoneyTooltip money={fin.money} />} cursor={CURSOR_FILL} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                <Bar dataKey="deposits" name="Deposits" fill={DEPOSIT_HEX} radius={[3, 3, 0, 0]} maxBarSize={14} />
                <Bar dataKey="withdrawals" name="Withdrawals" fill={WITHDRAWAL_HEX} radius={[3, 3, 0, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </SectionCard>

        {/* Monthly growth (bars + end-of-month balance line) */}
        <SectionCard
          icon={TrendingUp}
          title="Monthly Savings Growth"
          description="Last 12 months · deposits, withdrawals and end-of-month savings"
        >
          <ChartBox height={250} loading={isLoading} empty={monthly.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                <Tooltip content={<MoneyTooltip money={fin.money} />} cursor={CURSOR_FILL} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                <Bar dataKey="deposits" name="Deposits" fill={DEPOSIT_HEX} radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="withdrawals" name="Withdrawals" fill={WITHDRAWAL_HEX} radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Line type="monotone" dataKey="endBalance" name="Savings balance" stroke={BALANCE_HEX} strokeWidth={2} dot={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </SectionCard>

        <div className="space-y-5">
          {/* Yearly growth */}
          <SectionCard
            icon={Coins}
            title="Yearly Savings Growth"
            description="Deposits vs withdrawals per year"
          >
            <ChartBox height={250} loading={isLoading} empty={yearly.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={yearly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="year" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                  <Tooltip content={<MoneyTooltip money={fin.money} />} cursor={CURSOR_FILL} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                  <Bar dataKey="deposits" name="Deposits" fill={DEPOSIT_HEX} radius={[4, 4, 0, 0]} maxBarSize={34} />
                  <Bar dataKey="withdrawals" name="Withdrawals" fill={WITHDRAWAL_HEX} radius={[4, 4, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </ChartBox>
          </SectionCard>
        </div>

        {/* Account-wise distribution */}
        <SectionCard
          icon={PieIcon}
          title="Account-wise Savings Distribution"
          description="Where your savings sit right now"
          className="xl:col-span-1"
        >
          <ChartBox height={230} loading={isLoading} empty={byAccount.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip content={<PieTooltip money={fin.money} />} />
                <Pie
                  data={byAccount}
                  dataKey="balance"
                  nameKey="name"
                  innerRadius="55%"
                  outerRadius="84%"
                  paddingAngle={2}
                  stroke="var(--card)"
                  strokeWidth={1}
                >
                  {byAccount.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 8 }} formatter={legendText} />
              </PieChart>
            </ResponsiveContainer>
          </ChartBox>
          {byAccount.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {byAccount.map((a, i) => (
                <div key={a.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} aria-hidden="true" />
                    <span className="truncate">{a.name}</span>
                  </span>
                  <span className="shrink-0 font-semibold finora-numeric">{fin.money(a.balance, { compact: true })}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        {/* Deposits vs withdrawals (monthly totals) */}
        <SectionCard
          icon={BarChart3}
          title="Deposits vs Withdrawals"
          description="Net savings flow per month (last 12 months)"
        >
          <ChartBox height={230} loading={isLoading} empty={monthly.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={56} tickFormatter={compactMoney} />
                <Tooltip content={<MoneyTooltip money={fin.money} />} cursor={CURSOR_FILL} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={legendText} />
                <Bar dataKey="net" name="Net growth" fill={BALANCE_HEX} radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </SectionCard>
      </div>

      {isLoading === false && (data?.totalSavings ?? 0) === 0 && (
        <EmptyState
          icon={Coins}
          title="No savings data to chart yet"
          description="Create a savings account and record deposits — every chart here is computed from your real records."
          action={
            <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => actions.setTab("accounts")}>
              Go to Accounts →
            </button>
          }
        />
      )}
    </div>
  );
}

function ChartBox({ children, height, loading, empty }: { children: React.ReactNode; height: number; loading: boolean; empty: boolean }) {
  if (loading) return <Skeleton style={{ height }} className="w-full rounded-xl" />;
  if (empty) return <EmptyState title="Nothing to show yet" description="Data appears once you record savings activity." className="py-8" />;
  return <div style={{ height }} className="w-full">{children}</div>;
}

function MoneyTooltip({ active, payload, label, money }: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string | number;
  money: (n: number, opts?: { compact?: boolean }) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 font-medium text-foreground">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center justify-between gap-4 text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
            {p.name}
          </span>
          <span className="font-semibold text-foreground finora-numeric">{money(Number(p.value ?? 0))}</span>
        </p>
      ))}
    </div>
  );
}

function PieTooltip({ active, payload, money }: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string }>;
  money: (n: number, opts?: { compact?: boolean }) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0];
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">{p.name}</p>
      <p className="mt-0.5 text-muted-foreground">
        Balance: <span className="font-semibold text-foreground finora-numeric">{money(Number(p.value ?? 0))}</span>
      </p>
    </div>
  );
}
