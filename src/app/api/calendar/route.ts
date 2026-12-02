import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dateKey, monthRange, round2 } from "@/lib/format";
import type { CalendarResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

// GET /api/calendar?month=YYYY-MM — per-day activity (income, expenses,
// savings deposits/withdrawals, transfers, bills) + upcoming recurring and
// bill markers. Clicking a day shows everything that happened on it.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Invalid month." }, { status: 400 });
  const { from, to } = monthRange(month);

  const [txs, recurrings, savingsTxs, transfers, bills] = await Promise.all([
    db.transaction.findMany({
      where: { userId: auth.user.id, date: { gte: from, lte: to } },
      select: { date: true, type: true, amount: true },
    }),
    db.recurring.findMany({ where: { userId: auth.user.id, isActive: true } }),
    db.savingsTransaction.findMany({
      where: { userId: auth.user.id, date: { gte: from, lte: to } },
      select: { date: true, type: true, amount: true },
    }),
    db.accountTransfer.findMany({
      where: { userId: auth.user.id, date: { gte: from, lte: to } },
      select: { date: true, amount: true, status: true },
    }),
    db.recurringBill.findMany({ where: { userId: auth.user.id, isActive: true } }),
  ]);

  const days: Record<number, CalendarResponse["days"][number]> = {};
  const day = (d: Date) => {
    const n = d.getUTCDate();
    return (days[n] ??= { income: 0, expenses: 0, savingsIn: 0, savingsOut: 0, transfers: 0, bills: 0, count: 0 });
  };

  for (const t of txs) {
    const d = day(t.date);
    if (t.type === "INCOME") d.income = round2(d.income + t.amount);
    else d.expenses = round2(d.expenses + t.amount);
    d.count++;
  }
  for (const s of savingsTxs) {
    const d = day(s.date);
    if (s.type === "DEPOSIT") d.savingsIn = round2(d.savingsIn + s.amount);
    else d.savingsOut = round2(d.savingsOut + s.amount);
    d.count++;
  }
  for (const t of transfers) {
    if (t.status !== "COMPLETED") continue;
    const d = day(t.date);
    d.transfers++;
    d.count++;
  }

  // Bill markers: every due date of an active bill that falls in the month.
  const billMarkers: CalendarResponse["bills"] = [];
  for (const b of bills) {
    // Walk forward from the due date; a MONTHLY bill can hit multiple times
    // only via advancing, but within a single month each bill hits at most once.
    let cursor = new Date(b.dueDate);
    let guard = 0;
    while (cursor <= to && guard < 60) {
      if (cursor >= from) {
        const d = day(cursor);
        d.bills++;
        d.count++;
        billMarkers.push({ date: dateKey(cursor), description: b.name, amount: b.amount });
        break; // one marker per bill per month view
      }
      cursor = advance(cursor, b.frequency);
      guard++;
    }
    // Overdue bills whose due date is BEFORE this month: show at their due
    // date only if it falls in this month (handled above); otherwise skipped.
  }

  // Recurring payment markers within the month (based on nextRunDate cadence).
  const recurring: CalendarResponse["recurring"] = [];
  for (const r of recurrings) {
    let cursor = r.nextRunDate;
    let guard = 0;
    while (cursor <= to && guard < 60) {
      if (cursor >= from) {
        recurring.push({
          date: dateKey(cursor),
          description: r.description,
          amount: r.amount,
          type: r.type as "INCOME" | "EXPENSE",
        });
      }
      cursor = advance(cursor, r.frequency);
      guard++;
    }
  }

  const body: CalendarResponse = { month, days, recurring, bills: billMarkers };
  return NextResponse.json(body);
}

function advance(date: Date, frequency: string): Date {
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
