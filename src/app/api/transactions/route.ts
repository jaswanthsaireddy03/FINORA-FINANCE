import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildTxWhere, serializeTransaction } from "@/lib/serialize";
import { checkBudgetNotifications } from "@/lib/seed";
import { monthKey, round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999, "Amount is too large"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  date: z.string().regex(DATE_RE, "Invalid date"),
  categoryId: z.string().min(1, "Category is required"),
  clientToken: z.string().max(80).optional(),
});

// GET /api/transactions — filtered, sorted, paginated ledger for the current user.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const filters = {
    search: sp.get("search") || undefined,
    type: sp.get("type") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    minAmount: sp.get("minAmount") ? Number(sp.get("minAmount")) : undefined,
    maxAmount: sp.get("maxAmount") ? Number(sp.get("maxAmount")) : undefined,
  };
  const sortBy = sp.get("sortBy") === "amount" ? "amount" : "date";
  const order = sp.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 10)));

  const where = buildTxWhere(auth.user.id, {
    ...filters,
    from: filters.from ? new Date(`${filters.from}T00:00:00.000Z`) : undefined,
    to: filters.to ? new Date(`${filters.to}T23:59:59.999Z`) : undefined,
  });

  const [total, rows, grouped] = await Promise.all([
    db.transaction.count({ where }),
    db.transaction.findMany({
      where,
      include: { category: true },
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
    const { type, amount, description, notes, date, categoryId, clientToken } = parsed.data;

    const category = await db.category.findFirst({
      where: { id: categoryId, userId: auth.user.id, type },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Invalid category for this transaction type." },
        { status: 400 }
      );
    }

    // Idempotency: return the existing record if this clientToken was already saved.
    if (clientToken) {
      const existing = await db.transaction.findUnique({ where: { clientToken }, include: { category: true } });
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
        clientToken: clientToken ?? null,
      },
      include: { category: true },
    });

    await checkBudgetNotifications(auth.user, monthKey(tx.date));
    return NextResponse.json(serializeTransaction(tx));
  } catch (err) {
    console.error("transaction create error", err);
    return NextResponse.json({ error: "Could not save the transaction." }, { status: 500 });
  }
}
