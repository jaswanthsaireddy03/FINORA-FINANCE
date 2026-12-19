// Shared recurring-transaction helpers (NOT a route file — route files may only export handlers).
import { db } from "@/lib/db";
import { round2 } from "@/lib/format";
import type { Recurring, RecurringType } from "@/lib/types";
import type { BankAccount, Category, Prisma } from "@prisma/client";

type RecurringWithRelations = Prisma.RecurringGetPayload<{ include: { category: true } }> & {
  category: Category | null;
  account?: Pick<BankAccount, "name"> | null;
  toAccount?: Pick<BankAccount, "name"> | null;
};

export function serializeRecurring(r: RecurringWithRelations): Recurring {
  return {
    id: r.id,
    type: r.type as RecurringType,
    amount: r.amount,
    description: r.description,
    notes: r.notes,
    categoryId: r.categoryId,
    category: r.category
      ? {
          id: r.category.id,
          name: r.category.name,
          type: r.category.type as "INCOME" | "EXPENSE",
          color: r.category.color,
          isCustom: r.category.isCustom,
        }
      : null,
    accountId: r.accountId,
    accountName: r.account?.name ?? null,
    toAccountId: r.toAccountId,
    toAccountName: r.toAccount?.name ?? null,
    frequency: r.frequency as Recurring["frequency"],
    startDate: r.startDate.toISOString(),
    nextRunDate: r.nextRunDate.toISOString(),
    lastRunDate: r.lastRunDate?.toISOString() ?? null,
    isActive: r.isActive,
  };
}

export function advanceFrequency(date: Date, frequency: string): Date {
  const d = new Date(date);
  switch (frequency) {
    case "DAILY":
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case "WEEKLY":
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case "MONTHLY":
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case "YEARLY":
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
  }
  return d;
}

/**
 * Posts every due occurrence (nextRunDate <= today) for the user's active
 * recurrings. The [recurringId, date] unique constraint guarantees no duplicates
 * even if this runs many times per day.
 */
export async function processDueRecurrings(userId: string): Promise<{ created: number; notified: number }> {
  const now = new Date();
  const endOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
  const soonEnd = new Date(endOfToday.getTime() + 3 * 86_400_000);

  const [due, upcoming] = await Promise.all([
    db.recurring.findMany({
      where: { userId, isActive: true, nextRunDate: { lte: endOfToday } },
      include: {
        account: { select: { name: true, status: true } },
        toAccount: { select: { name: true, status: true } },
      },
    }),
    db.recurring.findMany({
      where: { userId, isActive: true, nextRunDate: { gt: endOfToday, lte: soonEnd } },
      include: {
        account: { select: { name: true } },
        toAccount: { select: { name: true } },
      },
    }),
  ]);

  let created = 0;
  let notified = 0;
  for (const r of due) {
    let next = new Date(Date.UTC(r.nextRunDate.getUTCFullYear(), r.nextRunDate.getUTCMonth(), r.nextRunDate.getUTCDate()));
    let iterations = 0;
    let lastPosted: Date | null = null;

    while (next <= endOfToday && iterations < 500) {
      const dateStr = next.toISOString().slice(0, 10);

      if (r.type === "TRANSFER") {
        if (!r.accountId || !r.toAccountId || r.accountId === r.toAccountId) {
          next = advanceFrequency(next, r.frequency);
          iterations++;
          continue;
        }
        const exists = await db.accountTransfer.findFirst({ where: { recurringId: r.id, date: next } });
        if (!exists) {
          if (r.account?.status !== "ACTIVE" || r.toAccount?.status !== "ACTIVE") {
            await db.notification.upsert({
              where: { key: `recurring-skipped-${r.id}-${dateStr}` },
              update: {},
              create: {
                userId,
                key: `recurring-skipped-${r.id}-${dateStr}`,
                type: "RECURRING",
                title: "Recurring transfer skipped",
                message: `${r.description} (${r.account?.name ?? "Source"} -> ${r.toAccount?.name ?? "Destination"}) was skipped because an account is inactive.`,
              },
            });
            notified++;
          } else {
            await db.accountTransfer.create({
              data: {
                userId,
                fromAccountId: r.accountId,
                toAccountId: r.toAccountId,
                amount: round2(r.amount),
                date: next,
                description: r.description,
                notes: r.notes,
                status: "COMPLETED",
                recurringId: r.id,
              },
            });
            created++;
            notified++;
            lastPosted = next;
            await db.notification.upsert({
              where: { key: `recurring-posted-${r.id}-${dateStr}` },
              update: {},
              create: {
                userId,
                key: `recurring-posted-${r.id}-${dateStr}`,
                type: "RECURRING",
                title: "Recurring transfer posted",
                message: `${r.description} (${r.account.name} -> ${r.toAccount.name}) — ${round2(r.amount).toFixed(2)} (${r.frequency.toLowerCase()}).`,
              },
            });
          }
        } else {
          lastPosted = next;
        }
      } else if (r.categoryId) {
        const exists = await db.transaction.findFirst({ where: { recurringId: r.id, date: next } });
        if (!exists) {
          await db.transaction.create({
            data: {
              userId,
              type: r.type,
              amount: r.amount,
              description: r.description,
              notes: r.notes,
              date: next,
              categoryId: r.categoryId,
              accountId: r.accountId ?? null,
              recurringId: r.id,
            },
          });
          created++;
          notified++;
          lastPosted = next;
          await db.notification.upsert({
            where: { key: `recurring-posted-${r.id}-${dateStr}` },
            update: {},
            create: {
              userId,
              key: `recurring-posted-${r.id}-${dateStr}`,
              type: "RECURRING",
              title: "Recurring transaction posted",
              message: `${r.description}${r.account ? ` (${r.account.name})` : ""} — ${r.type === "INCOME" ? "+" : "-"}${r.amount.toFixed(2)} (${r.frequency.toLowerCase()}).`,
            },
          });
        } else {
          lastPosted = next;
        }
      }

      next = advanceFrequency(next, r.frequency);
      iterations++;
    }

    if (next > r.nextRunDate) {
      await db.recurring.update({
        where: { id: r.id },
        data: { nextRunDate: next, ...(lastPosted ? { lastRunDate: lastPosted } : {}) },
      });
    }
  }

  // Upcoming-due reminders (next 3 days) — only insert keys that don't already exist.
  if (upcoming.length > 0) {
    const candidates = upcoming.map((r) => {
      const dueKey = r.nextRunDate.toISOString().slice(0, 10);
      return { r, dueKey, key: `recurring-due-${r.id}-${dueKey}` };
    });
    const existing = await db.notification.findMany({
      where: { key: { in: candidates.map((c) => c.key) } },
      select: { key: true },
    });
    const existingSet = new Set(existing.map((e) => e.key));
    const toCreate = candidates
      .filter((c) => !existingSet.has(c.key))
      .map((c) => {
        const isTransfer = c.r.type === "TRANSFER";
        const accountSuffix = isTransfer
          ? ` (${c.r.account?.name ?? "Source"} -> ${c.r.toAccount?.name ?? "Destination"})`
          : c.r.account
            ? ` (${c.r.account.name})`
            : "";
        const amtLabel = isTransfer
          ? c.r.amount.toFixed(2)
          : `${c.r.type === "INCOME" ? "+" : "-"}${c.r.amount.toFixed(2)}`;
        return {
          userId,
          key: c.key,
          type: "RECURRING",
          title: isTransfer ? "Recurring transfer due soon" : "Recurring transaction due soon",
          message: `${c.r.description}${accountSuffix} (${amtLabel}) is due on ${c.dueKey}.`,
        };
      });
    if (toCreate.length > 0) {
      await db.notification.createMany({ data: toCreate, skipDuplicates: true });
      notified += toCreate.length;
    }
  }

  return { created, notified };
}
