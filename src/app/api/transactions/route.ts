import { NextRequest, NextResponse, after } from "next/server";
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

    // Parallelize all pre-insert lookups to collapse sequential DB round-trips.
    const needsBalanceCheck = Boolean(accountId && type === "EXPENSE");
    const [category, account, movements, existingByToken] = await Promise.all([
      db.category.findFirst({
        where: { id: categoryId, userId: auth.user.id, type },
        select: { id: true },
      }),
      accountId
        ? db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id } })
        : Promise.resolve(null),
      needsBalanceCheck ? loadMovements(auth.user.id) : Promise.resolve(null),
      clientToken
        ? db.transaction.findUnique({ where: { clientToken }, include: { category: true, account: true } })
        : Promise.resolve(null),
    ]);

    // Idempotency: return the existing record if this clientToken was already saved.
    if (existingByToken && existingByToken.userId === auth.user.id) {
      return NextResponse.json(serializeTransaction(existingByToken));
    }

    if (!category) {
      return NextResponse.json(
        { error: "Invalid category for this transaction type." },
        { status: 400 }
      );
    }

    // Optional bank-account link: must belong to the user and be active.
    if (accountId) {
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
    if (account && type === "EXPENSE" && movements) {
      const balances = computeBalances(movements);
      const current = balances.get(account.id)?.balance ?? 0;
      if (isSavingsAccount(account)) {
        newBalance = round2(current + amount);
      } else {
        const debitError = validateDebit(account, current, amount);
        if (debitError) return NextResponse.json({ error: debitError }, { status: 400 });
        newBalance = round2(current - amount);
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

    // Run post-save alerts & existing budget checks after flushing the HTTP response
    // so transaction saving returns immediately without changing any notification rules.
    const capturedUser = auth.user;
    const capturedAccount = account;
    const capturedNewBalance = newBalance;
    const capturedTx = tx;
    after(async () => {
      try {
        const settings = await ensureSettings(capturedUser.id);
        const tasks: Promise<unknown>[] = [];
        if (capturedAccount && type === "EXPENSE") {
          if (isSavingsAccount(capturedAccount)) {
            tasks.push(notifySavingsSpend(capturedUser.id, capturedAccount, capturedTx.amount, capturedNewBalance ?? 0, settings.currency));
          }
          if (capturedAccount.minBalance != null && (capturedNewBalance ?? 0) < capturedAccount.minBalance) {
            tasks.push(notifyLowBalance(capturedUser.id, capturedAccount, capturedNewBalance ?? 0, settings.currency, dateKey(new Date())));
          }
          if (settings.lowBalanceThreshold > 0 && (capturedNewBalance ?? 0) < settings.lowBalanceThreshold) {
            tasks.push(notifyGlobalLowBalance(capturedUser.id, capturedAccount, capturedNewBalance ?? 0, settings.currency, dateKey(new Date())));
          }
        }
        if (settings.largeExpenseThreshold > 0 && type === "EXPENSE" && capturedTx.amount >= settings.largeExpenseThreshold) {
          tasks.push(notifyLargeExpense(capturedUser.id, capturedTx.amount, capturedTx.description, settings.currency));
        }
        tasks.push(checkBudgetNotifications(capturedUser, monthKey(capturedTx.date)));
        await Promise.all(tasks);
      } catch (err) {
        console.error("transaction post-save notification error", err);
      }
    });

    return NextResponse.json(serializeTransaction(tx));
  } catch (err) {
    console.error("transaction create error", err);
    return NextResponse.json({ error: "Could not save the transaction." }, { status: 500 });
  }
}
