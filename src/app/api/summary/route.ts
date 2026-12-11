import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";
import { computeSavingsFlows, computeSavingsSpendableAdjustment, isSavingsAccount, loadMovements, type MovementRows } from "@/lib/accounts";
import { addMonths, monthRange, round2, safeDiv } from "@/lib/format";
import type { BudgetStatusInfo, MonthStats, SummaryResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

interface SummaryAggRow {
  totalIncome: number;
  totalExpenses: number;
  curIncome: number;
  curExpenses: number;
  curCount: number;
  prevIncome: number;
  prevExpenses: number;
  prevCount: number;
  todayExpenses: number;
  todayCount: number;
}

function buildMonthStats(income: number, expenses: number, count: number, month: string, rows: MovementRows): MonthStats {
  const { from, to } = monthRange(month);
  const inc = round2(income);
  const exp = round2(expenses);
  const savings = round2(inc - exp);
  // "This Month's Savings" dashboard card = total money ADDED to savings
  // accounts during the month (deposits, transfers in, savings-sourced
  // credits) — the exact same classification the Savings module uses for
  // "Added This Month". It is never the savings balance, so `savingsAdded` and
  // `savings` (income − expenses, which drives the savings rate) are
  // deliberately separate figures.
  const savingsAdded = computeSavingsFlows(rows, from, to).inflow;
  return {
    income: inc,
    expenses: exp,
    savings,
    savingsAdded,
    savingsRate: round2(safeDiv(savings, inc) * 100),
    transactions: count,
  };
}

function buildBudgetStatus(month: string, limit: number | null, spent: number): BudgetStatusInfo {
  const s = round2(spent);
  if (limit == null) {
    return { month, hasBudget: false, limit: 0, spent: s, remaining: 0, utilization: 0, status: "none" };
  }
  const utilization = safeDiv(s, limit) * 100;
  const remaining = round2(limit - s);
  let status: BudgetStatusInfo["status"] = "ok";
  if (utilization >= 110) status = "exceeded";
  else if (utilization >= 100) status = "critical";
  else if (utilization >= 80) status = "warning";
  return { month, hasBudget: true, limit, spent: s, remaining, utilization: round2(utilization), status };
}

// GET /api/summary?month=YYYY-MM&today=YYYY-MM-DD
// All figures are scoped to the authenticated user.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const month = req.nextUrl.searchParams.get("month") ?? "";
  const today = req.nextUrl.searchParams.get("today") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return NextResponse.json({ error: "Invalid month or date parameter." }, { status: 400 });
  }

  const prevMonth = addMonths(month, -1);
  const curRange = monthRange(month);
  const prevRange = monthRange(prevMonth);
  const todayFrom = new Date(`${today}T00:00:00.000Z`);
  const todayTo = new Date(`${today}T23:59:59.999Z`);

  // Execute auth check, settings, movement snapshot, budget lookup, and one
  // single PostgreSQL filtered-aggregate scan in a single parallel round-trip.
  const [exists, settings, rows, budgetRow, aggRows] = await Promise.all([
    userExists(userId),
    ensureSettings(userId),
    loadMovements(userId),
    db.budget.findUnique({ where: { userId_month: { userId, month } }, select: { limit: true } }),
    db.$queryRaw<SummaryAggRow[]>`
      SELECT
        COALESCE(SUM(amount) FILTER (WHERE type = 'INCOME'), 0)::float8 AS "totalIncome",
        COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE'), 0)::float8 AS "totalExpenses",
        COALESCE(SUM(amount) FILTER (WHERE type = 'INCOME' AND date >= ${curRange.from} AND date <= ${curRange.to}), 0)::float8 AS "curIncome",
        COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE' AND date >= ${curRange.from} AND date <= ${curRange.to}), 0)::float8 AS "curExpenses",
        COUNT(*) FILTER (WHERE date >= ${curRange.from} AND date <= ${curRange.to})::int AS "curCount",
        COALESCE(SUM(amount) FILTER (WHERE type = 'INCOME' AND date >= ${prevRange.from} AND date <= ${prevRange.to}), 0)::float8 AS "prevIncome",
        COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE' AND date >= ${prevRange.from} AND date <= ${prevRange.to}), 0)::float8 AS "prevExpenses",
        COUNT(*) FILTER (WHERE date >= ${prevRange.from} AND date <= ${prevRange.to})::int AS "prevCount",
        COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE' AND date >= ${todayFrom} AND date <= ${todayTo}), 0)::float8 AS "todayExpenses",
        COUNT(*) FILTER (WHERE date >= ${todayFrom} AND date <= ${todayTo})::int AS "todayCount"
      FROM "Transaction"
      WHERE "userId" = ${userId}
    `,
  ]);

  if (!exists) return unauthorizedResponse();

  const agg = aggRows[0] ?? {
    totalIncome: 0, totalExpenses: 0,
    curIncome: 0, curExpenses: 0, curCount: 0,
    prevIncome: 0, prevExpenses: 0, prevCount: 0,
    todayExpenses: 0, todayCount: 0,
  };

  const totalIncome = round2(agg.totalIncome);
  const totalExpenses = round2(agg.totalExpenses);

  // Savings-source rule (Income): income received directly into a savings-marked
  // account grows Total Savings but is NOT part of the spendable pool, so it is
  // excluded from the Available Balance only. Reuses `rows.txs` & `rows.accounts`
  // already loaded by loadMovements() — zero extra DB queries.
  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  const savingsSourcedIncome = round2(
    rows.txs
      .filter((t) => t.type === "INCOME" && t.accountId != null && savingsIds.has(t.accountId))
      .reduce((s, t) => round2(s + t.amount), 0)
  );

  const thisMonth = buildMonthStats(agg.curIncome, agg.curExpenses, agg.curCount, month, rows);
  const prevMonthStats = buildMonthStats(agg.prevIncome, agg.prevExpenses, agg.prevCount, prevMonth, rows);
  const spendableAdjustment = computeSavingsSpendableAdjustment(rows);

  const body: SummaryResponse = {
    openingBalance: round2(settings.openingBalance),
    totalIncome,
    totalExpenses,
    availableBalance: round2(settings.openingBalance + totalIncome - totalExpenses - savingsSourcedIncome + spendableAdjustment),
    thisMonth,
    prevMonth: prevMonthStats,
    today: {
      expenses: round2(agg.todayExpenses),
      transactions: agg.todayCount,
    },
    budget: buildBudgetStatus(month, budgetRow?.limit ?? null, agg.curExpenses),
  };
  return NextResponse.json(body);
}
