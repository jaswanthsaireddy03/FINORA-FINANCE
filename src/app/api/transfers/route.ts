import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeTransfer } from "@/lib/serialize";
import { computeBalances, loadMovements, validateDebit } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  fromAccountId: z.string().min(1, "Select the source account"),
  toAccountId: z.string().min(1, "Select the destination account"),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  date: z.string().regex(DATE_RE, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
});

// GET /api/transfers?accountId=&from=&to=&limit= — transfer history.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const accountId = sp.get("accountId");
  const from = sp.get("from");
  const to = sp.get("to");
  const limit = Math.min(Number(sp.get("limit") ?? 100), 200);

  const where: { userId: string; OR?: { fromAccountId: string }[] | { toAccountId: string }[]; date?: { gte?: Date; lte?: Date } } = { userId: auth.user.id };
  if (accountId) {
    // Scoped by user first; account scoping narrows within the user's own data.
    where.OR = [{ fromAccountId: accountId }, { toAccountId: accountId }];
  }
  if (from || to) {
    where.date = {};
    if (from) where.date.gte = new Date(`${from}T00:00:00.000Z`);
    if (to) where.date.lte = new Date(`${to}T23:59:59.999Z`);
  }

  const transfers = await db.accountTransfer.findMany({
    where: where as never,
    include: { from: true, to: true },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
  });

  return NextResponse.json(
    { transfers: transfers.map(serializeTransfer) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST /api/transfers — move money between the user's own accounts.
// IMPORTANT ACCOUNTING RULE: a transfer is neither income nor expense —
// total wealth is unchanged, so no Transaction rows are created here.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.fromAccountId === d.toAccountId) {
      return NextResponse.json({ error: "Source and destination accounts must be different." }, { status: 400 });
    }

    const accounts = await db.bankAccount.findMany({ where: { userId: auth.user.id, id: { in: [d.fromAccountId, d.toAccountId] } } });
    const from = accounts.find((a) => a.id === d.fromAccountId);
    const to = accounts.find((a) => a.id === d.toAccountId);
    if (!from || !to) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    if (from.status !== "ACTIVE" || to.status !== "ACTIVE") {
      return NextResponse.json({ error: "Both accounts must be active to transfer money." }, { status: 400 });
    }

    // Sufficient-balance validation against the DERIVED balance.
    const rows = await loadMovements(auth.user.id);
    const balances = computeBalances(rows);
    const debitError = validateDebit(from, balances.get(from.id)?.balance ?? 0, d.amount);
    if (debitError) return NextResponse.json({ error: debitError }, { status: 400 });

    const transfer = await db.accountTransfer.create({
      data: {
        userId: auth.user.id,
        fromAccountId: d.fromAccountId,
        toAccountId: d.toAccountId,
        amount: round2(d.amount),
        date: new Date(`${d.date}T00:00:00.000Z`),
        description: d.description,
        notes: d.notes || null,
        status: "COMPLETED",
      },
      include: { from: true, to: true },
    });

    return NextResponse.json(serializeTransfer(transfer));
  } catch (err) {
    console.error("transfer create error", err);
    return NextResponse.json({ error: "Could not create the transfer." }, { status: 500 });
  }
}
