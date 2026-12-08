import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { addMonths, monthRange, round2, safeDiv, formatMonth } from "@/lib/format";
import type { MonthlySummaryResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

async function computeMonth(userId: string, month: string) {
  const { from, to } = monthRange(month);
  const txs = await db.transaction.findMany({
    where: { userId, date: { gte: from, lte: to } },
    select: { type: true, amount: true, category: { select: { name: true } } },
  });
  const income = round2(txs.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0));
  const expenses = round2(txs.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0));
  const net = round2(income - expenses);

  const catMap = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== "EXPENSE") continue;
    catMap.set(t.category.name, (catMap.get(t.category.name) ?? 0) + t.amount);
  }
  const top = [...catMap.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    income,
    expenses,
    net,
    savingsRate: round2(safeDiv(net, income) * 100),
    transactions: txs.length,
    topCategory: top ? { name: top[0], amount: round2(top[1]) } : null,
  };
}

// GET /api/monthly-summary?month=YYYY-MM — full month summary + previous month comparison.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Invalid month." }, { status: 400 });

  const [exists, cur, prev] = await Promise.all([
    userExists(userId),
    computeMonth(userId, month),
    computeMonth(userId, addMonths(month, -1)),
  ]);
  if (!exists) return unauthorizedResponse();

  const body: MonthlySummaryResponse = {
    month,
    label: formatMonth(month, true),
    ...cur,
    prev,
  };
  return NextResponse.json(body);
}
