import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { dateKey, formatMonth, monthKey, monthLabel, round2, safeDiv, weekdayShort } from "@/lib/format";
import type { CategoryBreakdown, Insight, ReportsResponse, ReportRangeKey } from "@/lib/types";

export const dynamic = "force-dynamic";

const RANGE_LABELS: Record<ReportRangeKey, string> = {
  thisMonth: "This Month",
  lastMonth: "Last Month",
  thisYear: "This Year",
  lastYear: "Last Year",
  all: "All Time",
  custom: "Custom Range",
};

const DAY = 86_400_000;

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY);
}

function addUTCMonths(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

// GET /api/reports?range=thisMonth&from=&to=
// Every figure is derived from the authenticated user's real transactions.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const sp = req.nextUrl.searchParams;
  const key = (sp.get("range") || "thisMonth") as ReportRangeKey;
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));

  let from: Date | null = null; // null = all time
  let to: Date = todayStart;

  if (key === "custom") {
    const f = sp.get("from");
    const t = sp.get("to");
    if (!f || !t) return NextResponse.json({ error: "Custom range requires from and to dates." }, { status: 400 });
    from = new Date(`${f}T00:00:00.000Z`);
    to = new Date(`${t}T23:59:59.999Z`);
  } else if (sp.get("from") && sp.get("to")) {
    from = new Date(`${sp.get("from")}T00:00:00.000Z`);
    to = new Date(`${sp.get("to")}T23:59:59.999Z`);
  } else {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    switch (key) {
      case "thisMonth":
        from = monthStart;
        to = todayStart;
        break;
      case "lastMonth":
        from = addUTCMonths(monthStart, -1);
        to = addDays(monthStart, -1);
        break;
      case "thisYear":
        from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
        to = todayStart;
        break;
      case "lastYear":
        from = new Date(Date.UTC(now.getUTCFullYear() - 1, 0, 1));
        to = new Date(Date.UTC(now.getUTCFullYear() - 1, 11, 31, 23, 59, 59, 999));
        break;
      case "all":
        from = null;
        to = todayStart;
        break;
    }
  }

  const prevDays = from ? Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY) + 1) : 0;
  const prevFrom = from ? addDays(from, -prevDays) : null;
  const prevTo = from ? addDays(from, -1) : null;

  // ---- load transactions + previous-period totals in parallel ----
  const [exists, txs, prevGroup] = await Promise.all([
    userExists(userId),
    db.transaction.findMany({
      where: { userId, date: { ...(from ? { gte: from } : {}), lte: to } },
      select: {
        type: true,
        amount: true,
        date: true,
        category: { select: { name: true, color: true } },
      },
    }),
    prevFrom && prevTo
      ? db.transaction.groupBy({
          by: ["type"],
          where: { userId, date: { gte: prevFrom, lte: prevTo } },
          _sum: { amount: true },
          _count: { id: true },
        })
      : Promise.resolve([]),
  ]);
  if (!exists) return unauthorizedResponse();

  const income = round2(txs.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0));
  const expenses = round2(txs.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0));
  const net = round2(income - expenses);

  const breakdown = (type: "INCOME" | "EXPENSE"): CategoryBreakdown[] => {
    const map = new Map<string, { amount: number; count: number; color: string | null }>();
    for (const t of txs) {
      if (t.type !== type) continue;
      const e = map.get(t.category.name) ?? { amount: 0, count: 0, color: t.category.color };
      e.amount += t.amount;
      e.count += 1;
      map.set(t.category.name, e);
    }
    const total = [...map.values()].reduce((s, e) => s + e.amount, 0);
    return [...map.entries()]
      .map(([name, e]) => ({
        name,
        amount: round2(e.amount),
        percentage: round2(safeDiv(e.amount, total) * 100),
        count: e.count,
        color: e.color,
      }))
      .sort((a, b) => b.amount - a.amount);
  };

  const expenseByCategory = breakdown("EXPENSE");
  const incomeBySource = breakdown("INCOME");
  const topCat = expenseByCategory[0] ?? null;

  // ---- previous equivalent period ----
  const prevIncome = round2(prevGroup.find((g) => g.type === "INCOME")?._sum.amount ?? 0);
  const prevExpenses = round2(prevGroup.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0);
  const prev = {
    income: prevIncome,
    expenses: prevExpenses,
    net: round2(prevIncome - prevExpenses),
    transactions: prevGroup.reduce((s, g) => s + g._count.id, 0),
  };

  // ---- monthly trend (range months, expanded to >= 6 points, capped at 24) ----
  const trendEnd = monthKey(to);
  let trendStart = monthKey(from ?? to);
  if (monthCount(trendStart, trendEnd) < 6) {
    trendStart = shiftMonths(trendEnd, -5);
  }
  if (monthCount(trendStart, trendEnd) > 24) {
    trendStart = shiftMonths(trendEnd, -23);
  }

  const trendMap = new Map<string, { income: number; expenses: number }>();
  for (const t of txs) {
    const mk = monthKey(t.date);
    const e = trendMap.get(mk) ?? { income: 0, expenses: 0 };
    if (t.type === "INCOME") e.income += t.amount;
    else e.expenses += t.amount;
    trendMap.set(mk, e);
  }
  const monthlyTrend: ReportsResponse["monthlyTrend"] = [];
  for (let mk = trendStart; monthCount(mk, trendEnd) >= 0; mk = nextMonthKey(mk)) {
    const e = trendMap.get(mk) ?? { income: 0, expenses: 0 };
    monthlyTrend.push({
      month: monthLabel(mk),
      income: round2(e.income),
      expenses: round2(e.expenses),
      savings: round2(e.income - e.expenses),
    });
  }

  // ---- daily / weekly spending ----
  const dailyFrom = from ?? txs.reduce<Date | null>((min, t) => (!min || t.date < min ? t.date : min), null) ?? addDays(to, -29);
  const rangeDays = Math.round((to.getTime() - dailyFrom.getTime()) / DAY) + 1;
  const useDaily = rangeDays <= 92;
  const windowStart = useDaily ? dailyFrom : new Date(Math.max(dailyFrom.getTime(), to.getTime() - 363 * DAY));
  const wStartDay = new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth(), windowStart.getUTCDate()));

  const dayMap = new Map<string, { expenses: number; income: number }>();
  for (const t of txs) {
    if (t.date < wStartDay) continue;
    const dk = dateKey(t.date);
    const e = dayMap.get(dk) ?? { expenses: 0, income: 0 };
    if (t.type === "INCOME") e.income += t.amount;
    else e.expenses += t.amount;
    dayMap.set(dk, e);
  }
  const dailySpending: ReportsResponse["dailySpending"] = [];
  if (useDaily) {
    for (let d = new Date(wStartDay); d <= to; d = addDays(d, 1)) {
      const dk = dateKey(d);
      const e = dayMap.get(dk) ?? { expenses: 0, income: 0 };
      dailySpending.push({ date: dk, label: `${weekdayShort(d)} ${d.getUTCDate()}`, expenses: round2(e.expenses), income: round2(e.income) });
    }
  } else {
    // weekly buckets starting Sunday
    let wk = new Date(wStartDay);
    wk = new Date(Date.UTC(wk.getUTCFullYear(), wk.getUTCMonth(), wk.getUTCDate() - wk.getUTCDay()));
    for (; wk <= to; wk = addDays(wk, 7)) {
      let expenses = 0;
      let income = 0;
      for (let d = new Date(wk), i = 0; i < 7 && d <= to; d = addDays(d, 1), i++) {
        const e = dayMap.get(dateKey(d));
        if (e) {
          expenses += e.expenses;
          income += e.income;
        }
      }
      dailySpending.push({
        date: dateKey(wk),
        label: `Wk ${wk.getUTCDate()} ${formatMonth(monthKey(wk))}`,
        expenses: round2(expenses),
        income: round2(income),
      });
    }
  }

  // ---- insights (only from real data; empty when there is none) ----
  const insights: Insight[] = [];
  if (topCat) {
    insights.push({
      id: "top-category",
      icon: "Trophy",
      tone: "negative",
      title: "Highest spending category",
      text: `${topCat.name} leads your expenses at ${topCat.percentage.toFixed(0)}% of total outflow.`,
    });
  }
  if (net > 0 && income > 0) {
    insights.push({
      id: "savings",
      icon: "PiggyBank",
      tone: "positive",
      title: "Total savings this period",
      text: `You saved ${net.toFixed(2)} — a savings rate of ${((net / income) * 100).toFixed(1)}%.`,
    });
  }
  if (prev.expenses > 0 && expenses > 0) {
    const delta = ((expenses - prev.expenses) / prev.expenses) * 100;
    if (Math.abs(delta) >= 5) {
      insights.push({
        id: "spending-change",
        icon: delta > 0 ? "TrendingUp" : "TrendingDown",
        tone: delta > 0 ? "negative" : "positive",
        title: delta > 0 ? "Spending increased" : "Spending decreased",
        text: `Your spending ${delta > 0 ? "rose" : "fell"} ${Math.abs(delta).toFixed(0)}% compared to the previous period.`,
      });
    }
  }
  if (expenses > 0 && txs.length > 0) {
    const days = Math.max(1, rangeDays);
    insights.push({
      id: "avg-daily",
      icon: "CalendarClock",
      tone: "neutral",
      title: "Average daily spending",
      text: `You spend about ${(expenses / days).toFixed(2)} per day on average.`,
    });
  }
  const freqCat = [...expenseByCategory].sort((a, b) => b.count - a.count)[0];
  if (freqCat && freqCat.count > 1) {
    insights.push({
      id: "freq-category",
      icon: "Repeat",
      tone: "neutral",
      title: "Most used expense category",
      text: `${freqCat.name} appears most often — ${freqCat.count} transactions this period.`,
    });
  }
  if (income > 0) {
    insights.push({
      id: "savings-rate",
      icon: "Percent",
      tone: net >= 0 ? "positive" : "negative",
      title: "Savings rate",
      text: `You keep ${((net / income) * 100).toFixed(1)}% of what you earn.`,
    });
  }

  const labelFrom = from ?? null;
  const periodLabel =
    key === "thisMonth" || key === "lastMonth"
      ? formatMonth(monthKey(to), true)
      : key === "thisYear" || key === "lastYear"
        ? String(to.getUTCFullYear())
        : labelFrom
          ? `${dateKey(labelFrom)} → ${dateKey(to)}`
          : "All Time";

  const body: ReportsResponse = {
    period: { from: from ? dateKey(from) : "", to: dateKey(to), label: `${RANGE_LABELS[key]} · ${periodLabel}`, key },
    summary: {
      income,
      expenses,
      net,
      savingsRate: round2(safeDiv(net, income) * 100),
      transactions: txs.length,
      topCategory: topCat ? { name: topCat.name, amount: topCat.amount, percentage: topCat.percentage } : null,
    },
    prevSummary: prev,
    expenseByCategory,
    incomeBySource,
    monthlyTrend,
    dailySpending,
    dailyGranularity: useDaily ? "day" : "week",
    insights,
  };
  return NextResponse.json(body);
}

// month-key helpers
function monthCount(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}
function shiftMonths(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return monthKey(d);
}
function nextMonthKey(key: string): string {
  return shiftMonths(key, 1);
}
