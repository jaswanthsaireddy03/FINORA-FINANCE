import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeBill } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const paySchema = z.object({
  /** When true, an EXPENSE transaction is recorded through the linked (or
   *  chosen) account so the payment actually debits it. */
  recordExpense: z.boolean().optional(),
  accountId: z.string().nullable().optional(),
  categoryId: z.string().optional(),
});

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

// POST /api/bills/[id]/pay — mark a bill paid: records lastPaidAt, advances
// the next due date by its frequency, and (optionally) records a real EXPENSE
// transaction so account balances and analytics reflect the payment.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const bill = await db.recurringBill.findFirst({ where: { id, userId: auth.user.id }, include: { account: true } });
    if (!bill) return NextResponse.json({ error: "Bill not found." }, { status: 404 });

    const parsed = paySchema.safeParse(await req.json().catch(() => ({})));
    const d = parsed.success ? parsed.data : {};
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

    // Optional real expense: validated against the account's derived balance
    // (the savings-account spending warning rules apply there too).
    let txId: string | null = null;
    if (d.recordExpense) {
      const accountId = d.accountId || bill.accountId;
      if (!accountId) {
        return NextResponse.json({ error: "Select an account to record the payment expense." }, { status: 400 });
      }
      const account = await db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      if (account.status !== "ACTIVE") {
        return NextResponse.json({ error: "The linked account is inactive — reactivate it or pick another." }, { status: 400 });
      }

      // Debit validation against the derived balance (overdraft rule).
      const { loadMovements, computeBalances, validateDebit } = await import("@/lib/accounts");
      const rows = await loadMovements(auth.user.id);
      const balances = computeBalances(rows);
      const debitError = validateDebit(account, balances.get(account.id)?.balance ?? 0, bill.amount);
      if (debitError) return NextResponse.json({ error: `Payment blocked — ${debitError}` }, { status: 400 });

      let categoryId = d.categoryId;
      if (!categoryId) {
        // Fall back to an existing "Bills" style expense category, else the
        // first expense category the user has.
        const fallback = await db.category.findFirst({
          where: { userId: auth.user.id, type: "EXPENSE", OR: [{ name: "Bills" }, { name: "Electricity" }, { name: "Subscriptions" }] },
        });
        categoryId = fallback?.id ?? (await db.category.findFirst({ where: { userId: auth.user.id, type: "EXPENSE" } }))?.id;
      }
      if (!categoryId) {
        return NextResponse.json({ error: "No expense category available — create a category first." }, { status: 400 });
      }

      const tx = await db.transaction.create({
        data: {
          userId: auth.user.id,
          type: "EXPENSE",
          amount: bill.amount,
          description: `${bill.name} (bill payment)`,
          date: today,
          categoryId,
          accountId,
        },
      });
      txId = tx.id;
    }

    const paid = await db.recurringBill.update({
      where: { id },
      data: {
        lastPaidAt: today,
        dueDate: advance(bill.dueDate > today ? bill.dueDate : today, bill.frequency),
      },
      include: { account: true },
    });

    return NextResponse.json({ ...serializeBill(paid), expenseRecorded: txId ? true : false, expenseId: txId });
  } catch (err) {
    console.error("bill pay error", err);
    return NextResponse.json({ error: "Could not mark the bill as paid." }, { status: 500 });
  }
}
