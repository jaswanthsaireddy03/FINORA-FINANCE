// Smart financial alert generation (Module 6). Every creator is idempotent via
// a dedupe `key` (or intentionally key-less for one-off event notices).
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import type { BankAccount, Goal, RecurringBill } from "@prisma/client";

async function notify(
  userId: string,
  key: string | null,
  type: string,
  title: string,
  message: string
) {
  if (key) {
    await db.notification.upsert({ where: { key }, update: {}, create: { userId, key, type, title, message } });
  } else {
    await db.notification.create({ data: { userId, type, title, message } });
  }
}

/** Expense recorded directly from a savings account (post-save notice). */
export function notifySavingsSpend(userId: string, account: BankAccount, amount: number, remaining: number, currency: string) {
  return notify(
    userId,
    null,
    "SAVINGS",
    "Spending from savings",
    `You spent ${formatMoney(amount, currency)} directly from ${account.name}. Remaining savings-account balance: ${formatMoney(remaining, currency)}.`
  );
}

/** Account balance fell below its configured minimum after a save. */
export function notifyLowBalance(userId: string, account: BankAccount, newBalance: number, currency: string, dateKeyStr: string) {
  return notify(
    userId,
    `lowbal-${account.id}-${dateKeyStr}`,
    "LOW_BALANCE",
    `Low balance: ${account.name}`,
    `${account.name} is at ${formatMoney(newBalance, currency)}, below its minimum of ${formatMoney(account.minBalance ?? 0, currency)}.`
  );
}

/** Global low-balance threshold crossed (user-configured). */
export function notifyGlobalLowBalance(userId: string, account: BankAccount, newBalance: number, currency: string, dateKeyStr: string) {
  return notify(
    userId,
    `globallowbal-${account.id}-${dateKeyStr}`,
    "LOW_BALANCE",
    `Low balance: ${account.name}`,
    `${account.name} is at ${formatMoney(newBalance, currency)}, below your alert threshold.`
  );
}

/** Large expense alert (user-configured threshold). */
export function notifyLargeExpense(userId: string, amount: number, description: string, currency: string) {
  return notify(
    userId,
    null,
    "LARGE_EXPENSE",
    "Large expense recorded",
    `${formatMoney(amount, currency)} for "${description}" crossed your large-expense alert threshold.`
  );
}

/** Savings goal milestone (25 / 50 / 75 / 100%). */
export function notifyGoalMilestone(userId: string, goal: Goal, pct: number, currency: string) {
  const label = pct >= 100 ? "Goal reached!" : `Goal ${pct}% funded`;
  return notify(
    userId,
    `goal-${goal.id}-${pct}`,
    "GOAL",
    `${goal.name}: ${label}`,
    pct >= 100
      ? `You fully funded "${goal.name}" (${formatMoney(goal.savedAmount, currency)} of ${formatMoney(goal.targetAmount, currency)}). Time to celebrate!`
      : `"${goal.name}" is now ${pct}% funded — ${formatMoney(Math.max(0, goal.targetAmount - goal.savedAmount), currency)} to go.`
  );
}

/** Bill/EMI reminder — fires reminderDaysBefore days ahead (and when overdue). */
export function notifyBillDue(userId: string, bill: Pick<RecurringBill, "id" | "name" | "amount" | "dueDate">, daysLeft: number, currency: string) {
  const due = bill.dueDate.toISOString().slice(0, 10);
  return notify(
    userId,
    `bill-${bill.id}-${due}`,
    "BILL",
    `Bill due: ${bill.name}`,
    daysLeft < 0
      ? `${bill.name} (${formatMoney(bill.amount, currency)}) was due ${Math.abs(daysLeft)} day(s) ago and is still unpaid.`
      : `${bill.name} (${formatMoney(bill.amount, currency)}) is due ${daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}.`
  );
}

/** Significant savings decrease alert (monthly comparison). */
export function notifySavingsDrop(userId: string, month: string, pctDrop: number, amountDrop: number, currency: string) {
  return notify(
    userId,
    `savdrop-${userId}-${month}`,
    "SAVINGS",
    "Savings decreased significantly",
    `Your total savings fell by ${pctDrop.toFixed(0)}% (${formatMoney(Math.abs(amountDrop), currency)}) since the start of ${month}.`
  );
}
