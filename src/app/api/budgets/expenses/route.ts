import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { buildQualifyingBudgetExpenseWhere, getUserSavingsAccountIds } from "@/lib/budget";
import { serializeTransaction } from "@/lib/serialize";
import { monthRange, round2 } from "@/lib/format";
import type { BudgetExpensesResponse, Transaction } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

// GET /api/budgets/expenses?month=YYYY-MM&search=&categoryId=&order=desc&page=1&limit=8
// Returns paginated qualifying monthly budget expense transactions.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const sp = req.nextUrl.searchParams;
  const month = sp.get("month") ?? "";
  if (!MONTH_RE.test(month)) {
    return NextResponse.json({ error: "Invalid month." }, { status: 400 });
  }

  const search = sp.get("search")?.trim() || undefined;
  const categoryId = sp.get("categoryId")?.trim() || undefined;
  const order = sp.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.get("page") || 1) || 1);
  const limit = Math.min(50, Math.max(1, Number(sp.get("limit") || 8) || 8));

  const { from, to } = monthRange(month);
  const [exists, savingsIds] = await Promise.all([
    userExists(userId),
    getUserSavingsAccountIds(userId),
  ]);
  if (!exists) return unauthorizedResponse();

  const baseWhere = buildQualifyingBudgetExpenseWhere(userId, savingsIds, { from, to });
  const extraAnd: Prisma.TransactionWhereInput[] = Array.isArray(baseWhere.AND) ? [...baseWhere.AND] : [];
  if (search) {
    extraAnd.push({
      OR: [
        { description: { contains: search, mode: "insensitive" } },
        { notes: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  const where: Prisma.TransactionWhereInput = {
    ...baseWhere,
    ...(categoryId ? { categoryId } : {}),
    AND: extraAnd,
  };

  const [total, rows, agg] = await Promise.all([
    db.transaction.count({ where }),
    db.transaction.findMany({
      where,
      include: {
        category: true,
        account: { select: { name: true } },
      },
      orderBy: [{ date: order }, { createdAt: order }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.transaction.aggregate({ where, _sum: { amount: true } }),
  ]);

  const body: BudgetExpensesResponse = {
    transactions: rows.map(serializeTransaction) as unknown as Transaction[],
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    totalSpent: round2(agg._sum.amount ?? 0),
  };
  return NextResponse.json(body);
}
