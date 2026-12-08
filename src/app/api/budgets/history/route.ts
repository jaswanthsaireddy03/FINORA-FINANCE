import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { monthRange, round2, safeDiv } from "@/lib/format";
import type { BudgetHistoryItem } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET /api/budgets/history — all configured budgets with actual spending.
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, budgets] = await Promise.all([
    userExists(userId),
    db.budget.findMany({
      where: { userId },
      orderBy: { month: "desc" },
      take: 24,
      select: { month: true, limit: true },
    }),
  ]);
  if (!exists) return unauthorizedResponse();

  if (budgets.length === 0) {
    return NextResponse.json([] satisfies BudgetHistoryItem[]);
  }

  // Single SQL aggregation across the full span of configured budget months
  // instead of N+1 sequential/parallel aggregate queries.
  const oldestMonth = budgets[budgets.length - 1].month;
  const newestMonth = budgets[0].month;
  const from = monthRange(oldestMonth).from;
  const to = monthRange(newestMonth).to;

  const monthlyTotals = await db.$queryRaw<{ month: string; spent: number }[]>`
    SELECT
      to_char(date AT TIME ZONE 'UTC', 'YYYY-MM') AS "month",
      COALESCE(SUM(amount), 0)::float8 AS "spent"
    FROM "Transaction"
    WHERE "userId" = ${userId}
      AND type = 'EXPENSE'
      AND date >= ${from}
      AND date <= ${to}
    GROUP BY 1
  `;

  const spentByMonth = new Map(monthlyTotals.map((r) => [r.month, round2(r.spent)]));

  const history: BudgetHistoryItem[] = budgets.map((b) => {
    const spent = spentByMonth.get(b.month) ?? 0;
    return {
      month: b.month,
      limit: b.limit,
      spent,
      utilization: round2(safeDiv(spent, b.limit) * 100),
    };
  });

  return NextResponse.json(history);
}
