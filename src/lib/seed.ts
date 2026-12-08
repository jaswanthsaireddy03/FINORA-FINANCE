// Server-side helpers: default category seeding + notification generation.
import type { User } from "@prisma/client";
import { db } from "@/lib/db";
import { DEFAULT_CATEGORIES } from "@/lib/constants";
import { monthKey, monthRange, formatMoney } from "@/lib/format";

export async function seedDefaultCategories(userId: string) {
  await db.category.createMany({
    data: DEFAULT_CATEGORIES.map((c) => ({
      userId,
      name: c.name,
      type: c.type,
      color: c.color,
      isCustom: false,
    })),
  });
}

export async function ensureSettings(userId: string) {
  const existing = await db.userSettings.findUnique({ where: { userId } });
  if (!existing) {
    return db.userSettings.create({ data: { userId } });
  }
  return existing;
}

async function createNotificationIfAbsent(
  userId: string,
  key: string,
  type: string,
  title: string,
  message: string
) {
  await db.notification.upsert({
    where: { key },
    update: {},
    create: { userId, key, type, title, message },
  });
}

/** Budget threshold notifications (50 / 80 / 100 / overspend) for a given month. */
export async function checkBudgetNotifications(user: User, month: string) {
  const budget = await db.budget.findUnique({ where: { userId_month: { userId: user.id, month } } });
  if (!budget) return;
  const { from, to } = monthRange(month);
  const agg = await db.transaction.aggregate({
    where: { userId: user.id, type: "EXPENSE", date: { gte: from, lte: to } },
    _sum: { amount: true },
  });
  const spent = agg._sum.amount ?? 0;
  const utilization = budget.limit > 0 ? (spent / budget.limit) * 100 : 0;
  const settings = await ensureSettings(user.id);
  const cur = settings.currency;
  const fmt = (n: number) => formatMoney(n, cur, { decimals: 0 });

  if (utilization >= 50) {
    await createNotificationIfAbsent(
      user.id,
      `budget-50-${user.id}-${month}`,
      "BUDGET",
      "Budget halfway mark",
      `You have used ${utilization.toFixed(0)}% of your ${month} budget (${fmt(spent)} of ${fmt(budget.limit)}).`
    );
  }
  if (utilization >= 80) {
    await createNotificationIfAbsent(
      user.id,
      `budget-80-${user.id}-${month}`,
      "BUDGET",
      "Budget warning: 80% used",
      `You've spent ${fmt(spent)} of your ${fmt(budget.limit)} monthly budget (${utilization.toFixed(0)}%). Time to slow down.`
    );
  }
  if (utilization >= 100 && utilization < 110) {
    await createNotificationIfAbsent(
      user.id,
      `budget-100-${user.id}-${month}`,
      "OVERSPEND",
      "Budget limit reached",
      `Your ${month} budget of ${fmt(budget.limit)} is fully used. Further spending goes over budget.`
    );
  }
  if (utilization >= 110) {
    await createNotificationIfAbsent(
      user.id,
      `budget-over-${user.id}-${month}`,
      "OVERSPEND",
      "Over budget!",
      `You are ${fmt(spent - budget.limit)} over your ${month} budget (${utilization.toFixed(0)}% utilization).`
    );
  }
}

/** Previous-month summary notification, created once when a new month starts. */
export async function maybeMonthlySummaryNotification(userId: string): Promise<boolean> {
  const today = new Date();
  const thisMonth = monthKey(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
  const [y, m] = thisMonth.split("-").map(Number);
  const prev = monthKey(new Date(Date.UTC(y, m - 2, 1)));
  const summaryKey = `monthly-summary-${userId}-${prev}`;

  // Fast exit: if the previous-month summary was already recorded, skip all scans.
  const already = await db.notification.findUnique({ where: { key: summaryKey }, select: { id: true } });
  if (already) return false;

  const { from, to } = monthRange(prev);
  const [grouped, count, settings] = await Promise.all([
    db.transaction.groupBy({
      by: ["type"],
      where: { userId, date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    db.transaction.count({ where: { userId, date: { gte: from, lte: to } } }),
    ensureSettings(userId),
  ]);
  if (count === 0) return false;
  const income = grouped.find((g) => g.type === "INCOME")?._sum.amount ?? 0;
  const expenses = grouped.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0;
  const net = income - expenses;
  const fmt = (n: number) => formatMoney(n, settings.currency, { decimals: 0 });
  await createNotificationIfAbsent(
    userId,
    summaryKey,
    "SUMMARY",
    `Monthly summary: ${prev}`,
    `Income ${fmt(income)} · Expenses ${fmt(expenses)} · ${net >= 0 ? "Saved" : "Net"} ${fmt(net)} across ${count} transactions.`
  );
  return true;
}
