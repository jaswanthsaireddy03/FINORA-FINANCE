// Shared budget computation helpers (server).
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isSavingsAccount, SAVINGS_ENTRY_TOKEN_PREFIX } from "@/lib/accounts";
import type {
  BudgetInsights,
  BudgetResponse,
  BudgetStatusInfo,
  CategoryBudgetInfo,
  UnallocatedCategorySpending,
} from "@/lib/types";
import { daysInMonth, localTodayKey, monthRange, round2, safeDiv } from "@/lib/format";

export function computeBudgetStatus(spent: number, limit: number): CategoryBudgetInfo["status"] {
  if (limit <= 0) return "ok";
  const s = round2(spent);
  const l = round2(limit);
  if (s > l) return "exceeded";
  if (s === l) return "critical";
  const utilization = safeDiv(s, l) * 100;
  if (utilization >= 80) return "warning";
  return "ok";
}

export function computeBudgetUtilization(spent: number, limit: number): number {
  if (limit <= 0) return 0;
  return round2(safeDiv(spent, limit) * 100);
}

/** Returns IDs of all savings-marked bank accounts for a user. */
export async function getUserSavingsAccountIds(userId: string): Promise<string[]> {
  const accounts = await db.bankAccount.findMany({
    where: { userId },
    select: { id: true, type: true, purpose: true },
  });
  return accounts.filter(isSavingsAccount).map((a) => a.id);
}

/** Prisma `where` clause for qualifying ordinary monthly budget expenses:
 *  - Only EXPENSE transactions (income excluded)
 *  - Excludes linked savings-entry rows (`savings-entry:*`)
 *  - Excludes savings-sourced expenses (which credit savings under FINORA rules)
 *  - Scoped by Transaction.date (`from..to`) when a range is provided */
export function buildQualifyingBudgetExpenseWhere(
  userId: string,
  savingsAccountIds: string[],
  range?: { from: Date; to: Date }
): Prisma.TransactionWhereInput {
  const andFilters: Prisma.TransactionWhereInput[] = [
    {
      OR: [
        { clientToken: null },
        { NOT: { clientToken: { startsWith: SAVINGS_ENTRY_TOKEN_PREFIX } } },
      ],
    },
  ];
  if (savingsAccountIds.length > 0) {
    andFilters.push({
      OR: [{ accountId: null }, { accountId: { notIn: savingsAccountIds } }],
    });
  }
  return {
    userId,
    type: "EXPENSE",
    ...(range ? { date: { gte: range.from, lte: range.to } } : {}),
    AND: andFilters,
  };
}

/** Computes qualifying monthly budget spending for a calendar month. */
export async function getQualifyingBudgetSpent(userId: string, month: string): Promise<number> {
  const { from, to } = monthRange(month);
  const savingsIds = await getUserSavingsAccountIds(userId);
  const agg = await db.transaction.aggregate({
    where: buildQualifyingBudgetExpenseWhere(userId, savingsIds, { from, to }),
    _sum: { amount: true },
  });
  return round2(agg._sum.amount ?? 0);
}

function buildInsights(params: {
  month: string;
  todayKey: string;
  hasBudget: boolean;
  remaining: number;
  totalSpent: number;
  unallocatedSpent: number;
  categoryBudgets: CategoryBudgetInfo[];
  allSpentCategories: { categoryId: string; name: string; color: string | null; amount: number }[];
}): BudgetInsights {
  const {
    month,
    todayKey,
    hasBudget,
    remaining,
    totalSpent,
    unallocatedSpent,
    categoryBudgets,
    allSpentCategories,
  } = params;

  const totalDays = daysInMonth(month);
  const currentMonth = todayKey.slice(0, 7);
  const isCurrentMonth = month === currentMonth;
  const isPastMonth = month < currentMonth;
  const isFutureMonth = month > currentMonth;

  const todayDay = Math.min(Math.max(Number(todayKey.slice(8, 10)) || 1, 1), totalDays);
  const elapsedDays = isPastMonth ? totalDays : isFutureMonth ? 0 : todayDay;
  const remainingDays = isPastMonth ? 0 : isFutureMonth ? totalDays : Math.max(0, totalDays - elapsedDays);

  const sortedSpending = [...allSpentCategories].sort((a, b) => b.amount - a.amount);
  const highest = sortedSpending[0] ?? null;

  const lowestRemaining =
    categoryBudgets.length > 0
      ? [...categoryBudgets].sort((a, b) => a.remaining - b.remaining)[0]
      : null;

  const approachingCategories = categoryBudgets
    .filter((c) => c.status === "warning")
    .map((c) => ({
      categoryId: c.categoryId,
      name: c.name,
      color: c.color,
      utilization: c.utilization,
      remaining: c.remaining,
    }));

  const exceededCategories = categoryBudgets
    .filter((c) => c.status === "exceeded")
    .map((c) => ({
      categoryId: c.categoryId,
      name: c.name,
      color: c.color,
      utilization: c.utilization,
      overspent: round2(c.spent - c.limit),
    }));

  const dailyAverageSpending = elapsedDays > 0 ? round2(totalSpent / elapsedDays) : 0;

  let suggestedDailyAllowance: number | null = null;
  if (hasBudget && remaining > 0) {
    if (remainingDays > 0) {
      suggestedDailyAllowance = round2(remaining / remainingDays);
    } else if (isCurrentMonth) {
      // Final day of the current month: remaining budget applies to today.
      suggestedDailyAllowance = round2(remaining);
    }
  }

  return {
    highestSpendingCategory: highest,
    lowestRemainingCategory: lowestRemaining
      ? {
          categoryId: lowestRemaining.categoryId,
          name: lowestRemaining.name,
          color: lowestRemaining.color,
          remaining: lowestRemaining.remaining,
          limit: lowestRemaining.limit,
        }
      : null,
    approachingCategories,
    exceededCategories,
    unallocatedSpent,
    elapsedDays,
    remainingDays,
    totalDays,
    isCurrentMonth,
    isPastMonth,
    isFutureMonth,
    dailyAverageSpending,
    suggestedDailyAllowance,
  };
}

/**
 * Fetches budget status, configured category allocations, unallocated spending
 * categories, and spending insights for `month` in one parallel DB round-trip.
 */
export async function getBudgetBundle(
  userId: string,
  month: string,
  todayParam?: string
): Promise<BudgetResponse> {
  const { from, to } = monthRange(month);
  const todayKey =
    todayParam && /^\d{4}-\d{2}-\d{2}$/.test(todayParam) ? todayParam : localTodayKey();

  const [budget, savingsIds, expenseCategories] = await Promise.all([
    db.budget.findUnique({
      where: { userId_month: { userId, month } },
      include: {
        categoryBudgets: {
          include: { category: { select: { name: true, color: true } } },
        },
      },
    }),
    getUserSavingsAccountIds(userId),
    db.category.findMany({
      where: { userId, type: "EXPENSE" },
      select: { id: true, name: true, color: true },
    }),
  ]);

  const spentAgg = await db.transaction.groupBy({
    by: ["categoryId"],
    where: buildQualifyingBudgetExpenseWhere(userId, savingsIds, { from, to }),
    _sum: { amount: true },
  });

  const spentMap = new Map(spentAgg.map((g) => [g.categoryId, round2(g._sum.amount ?? 0)]));
  const totalSpent = round2(spentAgg.reduce((s, g) => s + (g._sum.amount ?? 0), 0));
  const categoryById = new Map(expenseCategories.map((c) => [c.id, c]));

  const configuredIds = new Set((budget?.categoryBudgets ?? []).map((cb) => cb.categoryId));

  const categoryBudgets: CategoryBudgetInfo[] = (budget?.categoryBudgets ?? [])
    .map((cb) => {
      const spent = round2(spentMap.get(cb.categoryId) ?? 0);
      const limit = round2(cb.limit);
      const utilization = computeBudgetUtilization(spent, limit);
      const remaining = round2(limit - spent);
      return {
        categoryId: cb.categoryId,
        name: cb.category.name,
        color: cb.category.color,
        limit,
        spent,
        remaining,
        utilization,
        status: computeBudgetStatus(spent, limit),
      };
    })
    .sort((a, b) => b.utilization - a.utilization || b.spent - a.spent);

  const unallocatedCategories: UnallocatedCategorySpending[] = spentAgg
    .filter((g) => !configuredIds.has(g.categoryId) && (g._sum.amount ?? 0) > 0)
    .map((g) => {
      const cat = categoryById.get(g.categoryId);
      const spent = round2(g._sum.amount ?? 0);
      return {
        categoryId: g.categoryId,
        name: cat?.name ?? "Uncategorized",
        color: cat?.color ?? null,
        spent,
        shareOfSpent: totalSpent > 0 ? round2(safeDiv(spent, totalSpent) * 100) : 0,
      };
    })
    .sort((a, b) => b.spent - a.spent);

  const unallocatedSpent = round2(unallocatedCategories.reduce((s, c) => s + c.spent, 0));
  const allocatedTotal = round2(categoryBudgets.reduce((s, c) => s + c.limit, 0));

  const allSpentCategories = spentAgg
    .filter((g) => (g._sum.amount ?? 0) > 0)
    .map((g) => {
      const cat = categoryById.get(g.categoryId);
      const cb = budget?.categoryBudgets.find((item) => item.categoryId === g.categoryId);
      return {
        categoryId: g.categoryId,
        name: cb?.category.name ?? cat?.name ?? "Uncategorized",
        color: cb?.category.color ?? cat?.color ?? null,
        amount: round2(g._sum.amount ?? 0),
      };
    });

  if (!budget) {
    return {
      month,
      hasBudget: false,
      limit: 0,
      description: null,
      spent: totalSpent,
      remaining: 0,
      utilization: 0,
      status: "none",
      allocatedTotal: 0,
      unallocatedBudget: 0,
      unallocatedSpent,
      categoryBudgets: [],
      unallocatedCategories,
      insights: buildInsights({
        month,
        todayKey,
        hasBudget: false,
        remaining: 0,
        totalSpent,
        unallocatedSpent,
        categoryBudgets: [],
        allSpentCategories,
      }),
    };
  }

  const limit = round2(budget.limit);
  const utilization = computeBudgetUtilization(totalSpent, limit);
  const remaining = round2(limit - totalSpent);
  const status = computeBudgetStatus(totalSpent, limit);
  const unallocatedBudget = round2(limit - allocatedTotal);

  return {
    month,
    hasBudget: true,
    limit,
    description: budget.description ?? null,
    spent: totalSpent,
    remaining,
    utilization,
    status,
    allocatedTotal,
    unallocatedBudget,
    unallocatedSpent,
    categoryBudgets,
    unallocatedCategories,
    insights: buildInsights({
      month,
      todayKey,
      hasBudget: true,
      remaining,
      totalSpent,
      unallocatedSpent,
      categoryBudgets,
      allSpentCategories,
    }),
  };
}

export async function getBudgetStatus(userId: string, month: string): Promise<BudgetStatusInfo> {
  const [budget, spent] = await Promise.all([
    db.budget.findUnique({ where: { userId_month: { userId, month } } }),
    getQualifyingBudgetSpent(userId, month),
  ]);

  if (!budget) {
    return { month, hasBudget: false, limit: 0, spent, remaining: 0, utilization: 0, status: "none" };
  }
  const limit = round2(budget.limit);
  const utilization = computeBudgetUtilization(spent, limit);
  const remaining = round2(limit - spent);
  return {
    month,
    hasBudget: true,
    limit,
    spent,
    remaining,
    utilization,
    status: computeBudgetStatus(spent, limit),
  };
}

export async function getCategoryBudgets(userId: string, month: string): Promise<CategoryBudgetInfo[]> {
  const res = await getBudgetBundle(userId, month);
  return res.categoryBudgets;
}
