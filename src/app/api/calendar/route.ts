import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dateKey, monthRange, round2 } from "@/lib/format";
import type { CalendarResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

// GET /api/calendar?month=YYYY-MM — per-day totals + upcoming recurring markers.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Invalid month." }, { status: 400 });
  const { from, to } = monthRange(month);

  const [txs, recurrings] = await Promise.all([
    db.transaction.findMany({
      where: { userId: auth.user.id, date: { gte: from, lte: to } },
      select: { date: true, type: true, amount: true },
    }),
    db.recurring.findMany({ where: { userId: auth.user.id, isActive: true } }),
  ]);

  const days: Record<number, { income: number; expenses: number; count: number }> = {};
  for (const t of txs) {
    const day = t.date.getUTCDate();
    const d = (days[day] ??= { income: 0, expenses: 0, count: 0 });
    if (t.type === "INCOME") d.income = round2(d.income + t.amount);
    else d.expenses = round2(d.expenses + t.amount);
    d.count++;
  }

  // Recurring payment markers within the month (based on nextRunDate cadence).
  const recurring: CalendarResponse["recurring"] = [];
  for (const r of recurrings) {
    let cursor = r.nextRunDate;
    // walk forward from nextRunDate within the month (also catch multiple monthly hits)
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

  const body: CalendarResponse = { month, days, recurring };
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
