import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildTxWhere, serializeTransaction } from "@/lib/serialize";
import { isSavingsAccount } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/savings/transactions — the Savings tab's "Recent Savings
// Transactions" data source. A READ-ONLY view over the existing Transaction
// table: it returns only transactions whose source account is savings-marked
// (type SAVINGS or purpose SAVINGS/EMERGENCY — exactly the accounts the
// savings-source calculation rules use), i.e. Expense and Income transactions
// recorded with Savings selected as the source. It never creates, renames or
// duplicates records and the main /api/transactions endpoint is untouched.
//
// Supported filters: search (description), from/to date window, accountId
// (must itself be one of the user's savings accounts), pagination and sort
// (newest first by default). Regular salary/groceries/shopping transactions
// without a savings source are excluded by construction.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  const sp = req.nextUrl.searchParams;
  const search = sp.get("search") || undefined;
  const from = sp.get("from") || undefined;
  const to = sp.get("to") || undefined;
  const accountId = sp.get("accountId") || undefined;
  const sortBy = sp.get("sortBy") === "amount" ? "amount" : "date";
  const order = sp.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 10)));

  // Savings classification comes from the SAME rule the balance calculations
  // use (lib/accounts.isSavingsAccount), so this list can never disagree with
  // the savings-source accounting.
  const accounts = await db.bankAccount.findMany({
    where: { userId },
    select: { id: true, type: true, purpose: true, name: true },
  });
  const savingsIds = accounts.filter(isSavingsAccount).map((a) => a.id);

  // Optional per-account filter: only honoured when it is one of the user's
  // savings accounts; anything else falls back to all savings accounts.
  const effectiveAccountIds =
    accountId && savingsIds.includes(accountId) ? [accountId] : savingsIds;

  const where = buildTxWhere(userId, {
    search,
    from: from && DATE_RE.test(from) ? new Date(`${from}T00:00:00.000Z`) : undefined,
    to: to && DATE_RE.test(to) ? new Date(`${to}T23:59:59.999Z`) : undefined,
  });
  // The savings-source classifier: only transactions linked to a savings
  // account. `{ in: [] }` matches nothing, so users without savings accounts
  // simply get an empty list.
  where.accountId = { in: effectiveAccountIds };

  const [total, rows, grouped] = await Promise.all([
    db.transaction.count({ where }),
    db.transaction.findMany({
      where,
      include: { category: true, account: true },
      // Newest first: date (or amount) with createdAt breaking same-day ties.
      orderBy: [{ [sortBy]: order }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.transaction.groupBy({ by: ["type"], where, _sum: { amount: true } }),
  ]);

  const income = round2(grouped.find((g) => g.type === "INCOME")?._sum.amount ?? 0);
  const expense = round2(grouped.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0);

  return NextResponse.json({
    transactions: rows.map(serializeTransaction),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    totals: { income, expense, net: round2(income - expense) },
  });
}
