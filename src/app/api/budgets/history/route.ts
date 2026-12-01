import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { monthRange, round2, safeDiv } from "@/lib/format";
import type { BudgetHistoryItem } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET /api/budgets/history — all configured budgets with actual spending.
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const budgets = await db.budget.findMany({
    where: { userId: auth.user.id },
    orderBy: { month: "desc" },
    take: 24,
  });

  const history: BudgetHistoryItem[] = await Promise.all(
    budgets.map(async (b) => {
      const { from, to } = monthRange(b.month);
      const agg = await db.transaction.aggregate({
        where: { userId: auth.user.id, type: "EXPENSE", date: { gte: from, lte: to } },
        _sum: { amount: true },
      });
      const spent = round2(agg._sum.amount ?? 0);
      return {
        month: b.month,
        limit: b.limit,
        spent,
        utilization: round2(safeDiv(spent, b.limit) * 100),
      };
    })
  );

  return NextResponse.json(history);
}
