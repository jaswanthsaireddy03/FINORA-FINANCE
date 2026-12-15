import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { SAVINGS_ENTRY_TOKEN_PREFIX } from "@/lib/accounts";
import { computeBudgetUtilization, getUserSavingsAccountIds } from "@/lib/budget";
import { monthKey, monthRange, round2 } from "@/lib/format";
import type { BudgetHistoryItem } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET /api/budgets/history — all configured budgets with actual qualifying spending.
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, budgets, savingsIds] = await Promise.all([
    userExists(userId),
    db.budget.findMany({
      where: { userId },
      orderBy: { month: "desc" },
      take: 24,
      select: { month: true, limit: true },
    }),
    getUserSavingsAccountIds(userId),
  ]);
  if (!exists) return unauthorizedResponse();

  if (budgets.length === 0) {
    return NextResponse.json([] satisfies BudgetHistoryItem[]);
  }

  const oldestMonth = budgets[budgets.length - 1].month;
  const newestMonth = budgets[0].month;
  const from = monthRange(oldestMonth).from;
  const to = monthRange(newestMonth).to;

  const txs = await db.transaction.findMany({
    where: {
      userId,
      type: "EXPENSE",
      date: { gte: from, lte: to },
      AND: [
        {
          OR: [
            { clientToken: null },
            { NOT: { clientToken: { startsWith: SAVINGS_ENTRY_TOKEN_PREFIX } } },
          ],
        },
        ...(savingsIds.length > 0
          ? [{ OR: [{ accountId: null }, { accountId: { notIn: savingsIds } }] }]
          : []),
      ],
    },
    select: { date: true, amount: true },
  });

  const spentByMonth = new Map<string, number>();
  for (const t of txs) {
    const m = monthKey(t.date);
    spentByMonth.set(m, round2((spentByMonth.get(m) ?? 0) + t.amount));
  }

  const history: BudgetHistoryItem[] = budgets.map((b) => {
    const spent = spentByMonth.get(b.month) ?? 0;
    return {
      month: b.month,
      limit: b.limit,
      spent,
      utilization: computeBudgetUtilization(spent, b.limit),
    };
  });

  return NextResponse.json(history);
}
