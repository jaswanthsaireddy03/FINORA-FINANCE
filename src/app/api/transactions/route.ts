import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { buildTxWhere, serializeTransaction } from "@/lib/serialize";
import { checkBudgetNotifications } from "@/lib/seed";
import { computeBalances, isSavingsAccount, loadMovements, validateDebit } from "@/lib/accounts";
import { notifyGlobalLowBalance, notifyLargeExpense, notifyLowBalance, notifySavingsSpend } from "@/lib/alerts";
import { ensureSettings } from "@/lib/seed";
import { dateKey, monthKey, round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999, "Amount is too large"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  date: z.string().regex(DATE_RE, "Invalid date"),
  categoryId: z.string().min(1, "Category is required"),
  accountId: z.string().nullable().optional(), // optional bank account the money flows through
  clientToken: z.string().max(80).optional(),
});

// GET /api/transactions — filtered, sorted, paginated ledger for the current user.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const sp = req.nextUrl.searchParams;
  const rawFrom = sp.get("from")?.trim() || undefined;
  const rawTo = sp.get("to")?.trim() || undefined;
  const fromDate = rawFrom && DATE_RE.test(rawFrom) ? new Date(`${rawFrom}T00:00:00.000Z`) : undefined;
  const toDate = rawTo && DATE_RE.test(rawTo) ? new Date(`${rawTo}T23:59:59.999Z`) : undefined;

  const filters = {
    search: sp.get("search") || undefined,
    type: sp.get("type") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    minAmount: sp.get("minAmount") ? Number(sp.get("minAmount")) : undefined,
    maxAmount: sp.get("maxAmount") ? Number(sp.get("maxAmount")) : undefined,
  };
  const sortBy = sp.get("sortBy") === "amount" ? "amount" : "date";
  const order = sp.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 10)));

  const where = buildTxWhere(userId, {
    ...filters,
    from: fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : undefined,
    to: toDate && !Number.isNaN(toDate.getTime()) ? toDate : undefined,
  });

  const [exists, total, rows, grouped] = await Promise.all([
    userExists(userId),
    db.transaction.count({ where }),
    db.transaction.findMany({
      where,
      include: {
        category: true,
        account: { select: { name: true } },
      },
      orderBy: { [sortBy]: order },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.transaction.groupBy({
      by: ["type"],
      where,
      _sum: { amount: true },
    }),
  ]);
  if (!exists) return unauthorizedResponse();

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

// POST /api/transactions — create; idempotent when clientToken is provided
// (offline sync retries never duplicate records).
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { type, amount, description, notes, date, categoryId, accountId, clientToken } = parsed.data;

    const category = await db.category.findFirst({
      where: { id: categoryId, userId: auth.user.id, type },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Invalid category for this transaction type." },
        { status: 400 }
      );
    }

    // Optional bank-account link: must belong to the user and be active.
    let account: Awaited<ReturnType<typeof db.bankAccount.findFirst>> = null;
    if (accountId) {
      account = await db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      if (account.status !== "ACTIVE") {
        return NextResponse.json({ error: `The account ${account.name} is inactive.` }, { status: 400 });
      }
    }

    // Module 3 accounting: an expense paid from an account debits it. The
    // overdraft rule blocks negative balances unless explicitly enabled.
    // (The pre-save WARNING UI is client-side; this is the hard guarantee.)
    // SAVINGS-SOURCE RULE: a savings-marked source account is CREDITED by the
    // expense instead (savings grows), so the debit rule never applies to it.
    let newBalance: number | null = null;
    if (account && type === "EXPENSE") {
      const rows = await loadMovements(auth.user.id);
      const balances = computeBalances(rows);
      const current = balances.get(account.id)?.balance ?? 0;
      if (isSavingsAccount(account)) {
        newBalance = round2(current + amount);
      } else {
        const debitError = validateDebit(account, current, amount);
        if (debitError) return NextResponse.json({ error: debitError }, { status: 400 });
        newBalance = round2(current - amount);
      }
    }

    // Idempotency: return the existing record if this clientToken was already saved.
    if (clientToken) {
      const existing = await db.transaction.findUnique({ where: { clientToken }, include: { category: true, account: true } });
      if (existing && existing.userId === auth.user.id) {
        return NextResponse.json(serializeTransaction(existing));
      }
    }

    const tx = await db.transaction.create({
      data: {
        userId: auth.user.id,
        type,
        amount: round2(amount),
        description,
        notes: notes || null,
        date: new Date(`${date}T00:00:00.000Z`),
        categoryId,
        accountId: accountId || null,
        clientToken: clientToken ?? null,
      },
      include: { category: true, account: true },
    });

    // Smart alerts (Module 6), computed from the real post-save state.
    try {
      const settings = await ensureSettings(auth.user.id);
      const tasks: Promise<unknown>[] = [];
      if (account && type === "EXPENSE") {
        if (isSavingsAccount(account)) {
          tasks.push(notifySavingsSpend(auth.user.id, account, tx.amount, newBalance ?? 0, settings.currency));
        }
        if (account.minBalance != null && (newBalance ?? 0) < account.minBalance) {
          tasks.push(notifyLowBalance(auth.user.id, account, newBalance ?? 0, settings.currency, dateKey(new Date())));
        }
        if (settings.lowBalanceThreshold > 0 && (newBalance ?? 0) < settings.lowBalanceThreshold) {
          tasks.push(notifyGlobalLowBalance(auth.user.id, account, newBalance ?? 0, settings.currency, dateKey(new Date())));
        }
      }
      if (settings.largeExpenseThreshold > 0 && type === "EXPENSE" && tx.amount >= settings.largeExpenseThreshold) {
        tasks.push(notifyLargeExpense(auth.user.id, tx.amount, tx.description, settings.currency));
      }
      if (tasks.length > 0) await Promise.all(tasks);
    } catch (err) {
      console.error("transaction alert generation error", err);
    }

    await checkBudgetNotifications(auth.user, monthKey(tx.date));
    return NextResponse.json(serializeTransaction(tx));
  } catch (err) {
    console.error("transaction create error", err);
    return NextResponse.json({ error: "Could not save the transaction." }, { status: 500 });
  }
}
