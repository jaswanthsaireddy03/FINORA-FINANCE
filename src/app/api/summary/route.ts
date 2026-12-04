import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";
import { getBudgetStatus } from "@/lib/budget";
import { computeSavingsFlows, isSavingsAccount, loadMovements, type MovementRows } from "@/lib/accounts";
import { addMonths, monthRange, round2, safeDiv } from "@/lib/format";
import type { MonthStats, SummaryResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

async function monthStats(userId: string, month: string, rows: MovementRows): Promise<MonthStats> {
  const { from, to } = monthRange(month);
  const [grouped, count] = await Promise.all([
    db.transaction.groupBy({
      by: ["type"],
      where: { userId, date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    db.transaction.count({ where: { userId, date: { gte: from, lte: to } } }),
  ]);
  const income = round2(grouped.find((g) => g.type === "INCOME")?._sum.amount ?? 0);
  const expenses = round2(grouped.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0);
  const savings = round2(income - expenses);
  // "This Month's Savings" dashboard card = total money ADDED to savings
  // accounts during the month (deposits, transfers in, savings-sourced
  // credits) — the exact same classification the Savings module uses for
  // "Added This Month". It is never the savings balance, so `savingsAdded` and
  // `savings` (income − expenses, which drives the savings rate) are
  // deliberately separate figures.
  const savingsAdded = computeSavingsFlows(rows, from, to).inflow;
  return {
    income,
    expenses,
    savings,
    savingsAdded,
    savingsRate: round2(safeDiv(savings, income) * 100),
    transactions: count,
  };
}

// GET /api/summary?month=YYYY-MM&today=YYYY-MM-DD
// All figures are scoped to the authenticated user.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  const month = req.nextUrl.searchParams.get("month") ?? "";
  const today = req.nextUrl.searchParams.get("today") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return NextResponse.json({ error: "Invalid month or date parameter." }, { status: 400 });
  }

  const settings = await ensureSettings(userId);
  const prevMonth = addMonths(month, -1);

  // One movement snapshot reused for both months' savings-inflow figures
  // (existing savings classification from lib/accounts.ts).
  const rows = await loadMovements(userId);

  const [groupedAll, groupedByAccount, accountsList, thisMonth, prevMonthStats, todayAgg, todayCount, budget] = await Promise.all([
    db.transaction.groupBy({ by: ["type"], where: { userId }, _sum: { amount: true } }),
    db.transaction.groupBy({
      by: ["type", "accountId"],
      where: { userId, accountId: { not: null } },
      _sum: { amount: true },
    }),
    db.bankAccount.findMany({ where: { userId }, select: { id: true, type: true, purpose: true } }),
    monthStats(userId, month, rows),
    monthStats(userId, prevMonth, rows),
    db.transaction.aggregate({
      where: { userId, type: "EXPENSE", date: { gte: new Date(`${today}T00:00:00.000Z`), lte: new Date(`${today}T23:59:59.999Z`) } },
      _sum: { amount: true },
    }),
    db.transaction.count({
      where: { userId, date: { gte: new Date(`${today}T00:00:00.000Z`), lte: new Date(`${today}T23:59:59.999Z`) } },
    }),
    getBudgetStatus(userId, month),
  ]);

  const totalIncome = round2(groupedAll.find((g) => g.type === "INCOME")?._sum.amount ?? 0);
  const totalExpenses = round2(groupedAll.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0);

  // Savings-source rule (Income): income received directly into a savings-marked
  // account grows Total Savings but is NOT part of the spendable pool, so it is
  // excluded from the Available Balance only. Total Income / Total Expenses and
  // every other figure below are unchanged.
  const savingsIds = new Set(accountsList.filter(isSavingsAccount).map((a) => a.id));
  const savingsSourcedIncome = round2(
    groupedByAccount
      .filter((g) => g.type === "INCOME" && g.accountId != null && savingsIds.has(g.accountId))
      .reduce((s, g) => round2(s + (g._sum.amount ?? 0)), 0)
  );

  const body: SummaryResponse = {
    openingBalance: round2(settings.openingBalance),
    totalIncome,
    totalExpenses,
    availableBalance: round2(settings.openingBalance + totalIncome - totalExpenses - savingsSourcedIncome),
    thisMonth,
    prevMonth: prevMonthStats,
    today: {
      expenses: round2(todayAgg._sum.amount ?? 0),
      transactions: todayCount,
    },
    budget,
  };
  return NextResponse.json(body);
}
