import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeSavingsEntry } from "@/lib/serialize";
import { computeBalances, ensureSavingsCategoryId, linkedSavingsTxType, loadMovements, savingsPresetRange, syncLinkedSavingsTransaction, TX_OPTS, validateDebit, SAVINGS_PRESETS } from "@/lib/accounts";
import { notifyLowBalance } from "@/lib/alerts";
import { ensureSettings } from "@/lib/seed";
import { round2, dateKey } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  accountId: z.string().min(1, "Select a savings account"),
  type: z.enum(["DEPOSIT", "WITHDRAWAL"]),
  amount: z
    .number()
    .positive("Amount must be greater than zero")
    .refine((v) => Number.isFinite(v) && v <= 999_999_999, "Amount is too large"),
  date: z.string().regex(DATE_RE, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  counterAccountId: z.string().nullable().optional(), // INTERNAL source/destination when set
});

// GET /api/savings/entries — paginated, filterable, sortable savings history.
// Supports presets (today/thisWeek/thisMonth/lastMonth/thisYear/all), custom
// ranges, account + type filters, search, sort and page/pageable/limit.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const search = sp.get("search");
  const accountId = sp.get("accountId");
  const type = sp.get("type");
  const preset = (sp.get("preset") ?? "thisMonth") as (typeof SAVINGS_PRESETS)[number];
  const from = sp.get("from");
  const to = sp.get("to");
  const sortBy = sp.get("sortBy") === "amount" ? "amount" : "date";
  const order = sp.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
  const limit = Math.min(100, Math.max(5, Number(sp.get("limit") ?? 10) || 10));

  const range = savingsPresetRange(preset, from ?? undefined, to ?? undefined);

  const where: Prisma.SavingsTransactionWhereInput = { userId: auth.user.id };
  if (accountId) where.accountId = accountId;
  if (type === "DEPOSIT" || type === "WITHDRAWAL") where.type = type;
  if (search) {
    where.OR = [
      { description: { contains: search } },
      { notes: { contains: search } },
    ];
  }
  if (range) {
    where.date = { gte: range.from, lte: range.to };
  }

  const [rows, total, totalsAgg] = await Promise.all([
    db.savingsTransaction.findMany({
      where,
      include: { account: true, counter: true },
      orderBy: [{ [sortBy]: order }, { createdAt: order }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.savingsTransaction.count({ where }),
    db.savingsTransaction.groupBy({
      by: ["type"],
      where,
      _sum: { amount: true },
    }),
  ]);

  const deposits = round2(totalsAgg.find((g) => g.type === "DEPOSIT")?._sum.amount ?? 0);
  const withdrawals = round2(totalsAgg.find((g) => g.type === "WITHDRAWAL")?._sum.amount ?? 0);

  return NextResponse.json(
    {
      entries: rows.map(serializeSavingsEntry),
      total,
      page,
      pageCount: Math.max(1, Math.ceil(total / limit)),
      totals: { deposits, withdrawals, net: round2(deposits - withdrawals) },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST /api/savings/entries — record a savings deposit or withdrawal.
//  · DEPOSIT credits the savings account. With a counterAccountId it is an
//    INTERNAL transfer (the counter account is debited — never income); without
//    one it is external money entering the tracked system.
//  · WITHDRAWAL debits the savings account (optionally crediting a counter
//    account when money moves to another tracked account).
// Multiple entries per day/month are fully supported.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.counterAccountId && d.counterAccountId === d.accountId) {
      return NextResponse.json({ error: "The source and savings account must be different." }, { status: 400 });
    }

    const ids = d.counterAccountId ? [d.accountId, d.counterAccountId] : [d.accountId];
    const accounts = await db.bankAccount.findMany({ where: { userId: auth.user.id, id: { in: ids } } });
    const account = accounts.find((a) => a.id === d.accountId);
    const counter = d.counterAccountId ? accounts.find((a) => a.id === d.counterAccountId) : undefined;
    if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    if (d.counterAccountId && !counter) return NextResponse.json({ error: "Counter account not found." }, { status: 404 });
    if (account.status !== "ACTIVE" || counter?.status === "INACTIVE") {
      return NextResponse.json({ error: "Both accounts must be active." }, { status: 400 });
    }

    // Debit validation against derived balances.
    const rows = await loadMovements(auth.user.id);
    const balances = computeBalances(rows);
    if (d.type === "WITHDRAWAL") {
      const err = validateDebit(account, balances.get(account.id)?.balance ?? 0, d.amount);
      if (err) return NextResponse.json({ error: `Withdrawal blocked — ${err}` }, { status: 400 });
    } else if (counter) {
      const err = validateDebit(counter, balances.get(counter.id)?.balance ?? 0, d.amount);
      if (err) return NextResponse.json({ error: `Deposit blocked — ${err}` }, { status: 400 });
    }

    const linkedTxType = linkedSavingsTxType(d.type, d.counterAccountId);
    const categoryId = linkedTxType
      ? await ensureSavingsCategoryId(auth.user.id, linkedTxType)
      : undefined;

    const entry = await db.$transaction(async (tx) => {
      const created = await tx.savingsTransaction.create({
        data: {
          userId: auth.user.id,
          accountId: d.accountId,
          type: d.type,
          amount: round2(d.amount),
          date: new Date(`${d.date}T00:00:00.000Z`),
          description: d.description,
          notes: d.notes || null,
          sourceType: d.counterAccountId ? "INTERNAL" : "EXTERNAL",
          counterAccountId: d.counterAccountId ?? null,
        },
        include: { account: true, counter: true },
      });

      await syncLinkedSavingsTransaction(tx, {
        userId: auth.user.id,
        entry: created,
        accountName: created.account.name,
        counterName: created.counter?.name ?? null,
        categoryId,
        isCreate: true,
      });

      return created;
    }, TX_OPTS);

    // Minimum-balance alert after a withdrawal.
    if (d.type === "WITHDRAWAL" && account.minBalance != null) {
      const newBalance = round2((balances.get(account.id)?.balance ?? 0) - d.amount);
      if (newBalance < account.minBalance) {
        const settings = await ensureSettings(auth.user.id);
        await notifyLowBalance(auth.user.id, account, newBalance, settings.currency, dateKey(new Date()));
      }
    }

    return NextResponse.json(serializeSavingsEntry(entry));
  } catch (err) {
    console.error("savings entry create error", err);
    return NextResponse.json({ error: "Could not save the savings entry." }, { status: 500 });
  }
}
