import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { serializeBill } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;

const createSchema = z.object({
  name: z.string().trim().min(1, "Bill name is required").max(80),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  dueDate: z.string().regex(DATE_RE, "Select a due date"),
  frequency: z.enum(FREQUENCIES),
  accountId: z.string().nullable().optional(),
  reminderDaysBefore: z.number().int().min(0).max(30).optional(),
  notes: z.string().max(300).nullable().optional(),
});

// GET /api/bills — all bills, upcoming first (with overdue flags).
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, bills] = await Promise.all([
    userExists(userId),
    db.recurringBill.findMany({
      where: { userId },
      include: { account: true },
      orderBy: [{ isActive: "desc" }, { dueDate: "asc" }],
    }),
  ]);
  if (!exists) return unauthorizedResponse();

  return NextResponse.json(
    { bills: bills.map(serializeBill) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST /api/bills — record a bill / EMI to track.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.accountId) {
      const account = await db.bankAccount.findFirst({ where: { id: d.accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Linked account not found." }, { status: 404 });
    }

    const bill = await db.recurringBill.create({
      data: {
        userId: auth.user.id,
        name: d.name,
        amount: d.amount,
        dueDate: new Date(`${d.dueDate}T00:00:00.000Z`),
        frequency: d.frequency,
        accountId: d.accountId || null,
        reminderDaysBefore: d.reminderDaysBefore ?? 2,
        notes: d.notes || null,
        isActive: true,
      },
      include: { account: true },
    });

    return NextResponse.json(serializeBill(bill));
  } catch (err) {
    console.error("bill create error", err);
    return NextResponse.json({ error: "Could not create the bill." }, { status: 500 });
  }
}
