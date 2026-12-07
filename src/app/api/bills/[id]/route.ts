import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeBill } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;

const updateSchema = z.object({
  name: z.string().trim().min(1, "Bill name is required").max(80),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  dueDate: z.string().regex(DATE_RE, "Select a due date"),
  frequency: z.enum(FREQUENCIES),
  accountId: z.string().nullable().optional(),
  reminderDaysBefore: z.number().int().min(0).max(30),
  notes: z.string().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
});

// PUT /api/bills/[id] — edit a bill.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const existing = await db.recurringBill.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Bill not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.accountId) {
      const account = await db.bankAccount.findFirst({ where: { id: d.accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Linked account not found." }, { status: 404 });
    }

    const bill = await db.recurringBill.update({
      where: { id },
      data: {
        name: d.name,
        amount: d.amount,
        dueDate: new Date(`${d.dueDate}T00:00:00.000Z`),
        frequency: d.frequency,
        accountId: d.accountId || null,
        reminderDaysBefore: d.reminderDaysBefore,
        notes: d.notes || null,
        ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
      },
      include: { account: true },
    });

    return NextResponse.json(serializeBill(bill));
  } catch (err) {
    console.error("bill update error", err);
    return NextResponse.json({ error: "Could not update the bill." }, { status: 500 });
  }
}

// DELETE /api/bills/[id] — remove a bill (tracking only; no financial history
// is destroyed because expenses, if any, live in the transaction ledger).
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const existing = await db.recurringBill.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) return NextResponse.json({ error: "Bill not found." }, { status: 404 });

  await db.recurringBill.delete({ where: { id } });
  return NextResponse.json({ id, deleted: true });
}
