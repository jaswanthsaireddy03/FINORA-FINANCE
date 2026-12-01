// Shared budget computation helpers (server).
import { db } from "@/lib/db";
import type { BudgetStatusInfo, CategoryBudgetInfo } from "@/lib/types";
import { monthRange, round2, safeDiv } from "@/lib/format";

export async function getBudgetStatus(userId: string, month: string): Promise<BudgetStatusInfo> {
  const budget = await db.budget.findUnique({ where: { userId_month: { userId, month } } });
  const { from, to } = monthRange(month);
  const agg = await db.transaction.aggregate({
    where: { userId, type: "EXPENSE", date: { gte: from, lte: to } },
    _sum: { amount: true },
  });
  const spent = round2(agg._sum.amount ?? 0);

  if (!budget) {
    return { month, hasBudget: false, limit: 0, spent, remaining: 0, utilization: 0, status: "none" };
  }
  const utilization = safeDiv(spent, budget.limit) * 100;
  const remaining = round2(budget.limit - spent);
  let status: BudgetStatusInfo["status"] = "ok";
  if (utilization >= 110) status = "exceeded";
  else if (utilization >= 100) status = "critical";
  else if (utilization >= 80) status = "warning";
  return { month, hasBudget: true, limit: budget.limit, spent, remaining, utilization: round2(utilization), status };
}

export async function getCategoryBudgets(userId: string, month: string): Promise<CategoryBudgetInfo[]> {
  const budget = await db.budget.findUnique({
    where: { userId_month: { userId, month } },
    include: { categoryBudgets: { include: { category: true } } },
  });
  if (!budget) return [];
  const { from, to } = monthRange(month);

  const spentAgg = await db.transaction.groupBy({
    by: ["categoryId"],
    where: { userId, type: "EXPENSE", date: { gte: from, lte: to } },
    _sum: { amount: true },
  });
  const spentMap = new Map(spentAgg.map((g) => [g.categoryId, g._sum.amount ?? 0]));

  return budget.categoryBudgets
    .map((cb) => {
      const spent = round2(spentMap.get(cb.categoryId) ?? 0);
      const utilization = safeDiv(spent, cb.limit) * 100;
      let status: CategoryBudgetInfo["status"] = "ok";
      if (utilization >= 110) status = "exceeded";
      else if (utilization >= 100) status = "critical";
      else if (utilization >= 80) status = "warning";
      return {
        categoryId: cb.categoryId,
        name: cb.category.name,
        color: cb.category.color,
        limit: cb.limit,
        spent,
        remaining: round2(cb.limit - spent),
        utilization: round2(utilization),
        status,
      };
    })
    .sort((a, b) => b.utilization - a.utilization);
}
