// Shared budget computation helpers (server).
import { db } from "@/lib/db";
import type { BudgetResponse, BudgetStatusInfo, CategoryBudgetInfo } from "@/lib/types";
import { monthRange, round2, safeDiv } from "@/lib/format";

function computeStatus(utilization: number): CategoryBudgetInfo["status"] {
  if (utilization >= 110) return "exceeded";
  if (utilization >= 100) return "critical";
  if (utilization >= 80) return "warning";
  return "ok";
}

/**
 * Fetches budget status AND per-category breakdown in a single parallel DB
 * round-trip (2 queries total instead of 4 sequential/duplicate queries).
 */
export async function getBudgetBundle(userId: string, month: string): Promise<BudgetResponse> {
  const { from, to } = monthRange(month);

  const [budget, spentAgg] = await Promise.all([
    db.budget.findUnique({
      where: { userId_month: { userId, month } },
      include: {
        categoryBudgets: {
          include: { category: { select: { name: true, color: true } } },
        },
      },
    }),
    db.transaction.groupBy({
      by: ["categoryId"],
      where: { userId, type: "EXPENSE", date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
  ]);

  const spentMap = new Map(spentAgg.map((g) => [g.categoryId, g._sum.amount ?? 0]));
  const totalSpent = round2(spentAgg.reduce((s, g) => s + (g._sum.amount ?? 0), 0));

  if (!budget) {
    return {
      month,
      hasBudget: false,
      limit: 0,
      spent: totalSpent,
      remaining: 0,
      utilization: 0,
      status: "none",
      categoryBudgets: [],
    };
  }

  const utilization = safeDiv(totalSpent, budget.limit) * 100;
  const remaining = round2(budget.limit - totalSpent);

  const categoryBudgets = budget.categoryBudgets
    .map((cb) => {
      const spent = round2(spentMap.get(cb.categoryId) ?? 0);
      const catUtil = safeDiv(spent, cb.limit) * 100;
      return {
        categoryId: cb.categoryId,
        name: cb.category.name,
        color: cb.category.color,
        limit: cb.limit,
        spent,
        remaining: round2(cb.limit - spent),
        utilization: round2(catUtil),
        status: computeStatus(catUtil),
      };
    })
    .sort((a, b) => b.utilization - a.utilization);

  return {
    month,
    hasBudget: true,
    limit: budget.limit,
    spent: totalSpent,
    remaining,
    utilization: round2(utilization),
    status: computeStatus(utilization),
    categoryBudgets,
  };
}

export async function getBudgetStatus(userId: string, month: string): Promise<BudgetStatusInfo> {
  const [budget, agg] = await Promise.all([
    db.budget.findUnique({ where: { userId_month: { userId, month } } }),
    db.transaction.aggregate({
      where: { userId, type: "EXPENSE", date: { gte: monthRange(month).from, lte: monthRange(month).to } },
      _sum: { amount: true },
    }),
  ]);
  const spent = round2(agg._sum.amount ?? 0);

  if (!budget) {
    return { month, hasBudget: false, limit: 0, spent, remaining: 0, utilization: 0, status: "none" };
  }
  const utilization = safeDiv(spent, budget.limit) * 100;
  const remaining = round2(budget.limit - spent);
  return {
    month,
    hasBudget: true,
    limit: budget.limit,
    spent,
    remaining,
    utilization: round2(utilization),
    status: computeStatus(utilization),
  };
}

export async function getCategoryBudgets(userId: string, month: string): Promise<CategoryBudgetInfo[]> {
  const res = await getBudgetBundle(userId, month);
  return res.categoryBudgets;
}
