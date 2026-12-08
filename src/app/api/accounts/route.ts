import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { serializeAccount } from "@/lib/serialize";
import { ACCOUNT_TYPES, ACCOUNT_PURPOSES, computeBalances, isSavingsAccount, loadMovements, totalSavings } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1, "Account name is required").max(60),
  bankName: z.string().trim().max(60).optional(),
  type: z.enum(ACCOUNT_TYPES),
  last4: z.string().regex(/^\d{0,4}$/, "Last 4 digits only").optional().nullable(),
  openingBalance: z.number().finite().min(-999_999_999).max(999_999_999),
  purpose: z.enum(ACCOUNT_PURPOSES),
  minBalance: z.number().min(0).max(999_999_999).optional().nullable(),
  allowOverdraft: z.boolean().optional(),
});

// GET /api/accounts — all accounts with derived balances + combined totals.
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, rows] = await Promise.all([userExists(userId), loadMovements(userId)]);
  if (!exists) return unauthorizedResponse();
  const balances = computeBalances(rows);

  const accounts = rows.accounts
    .map((a) => serializeAccount(a, balances.get(a.id)))
    .sort((a, b) => Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") || a.name.localeCompare(b.name));

  const combined = rows.accounts.reduce((s, a) => round2(s + (balances.get(a.id)?.balance ?? 0)), 0);
  const savings = totalSavings(rows, balances);

  return NextResponse.json(
    {
      accounts,
      totals: {
        combined,
        savings,
        savingsAccountsCount: rows.accounts.filter(isSavingsAccount).length,
        activeCount: rows.accounts.filter((a) => a.status === "ACTIVE").length,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST /api/accounts — create a bank account. Never accepts full account
// numbers, PINs or credentials — only an optional 4-digit hint.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    // SQLite has no case-insensitive mode — compare in JS.
    const sameName = await db.bankAccount.findMany({
      where: { userId: auth.user.id },
      select: { name: true },
    });
    if (sameName.some((a) => a.name.toLowerCase() === d.name.toLowerCase())) {
      return NextResponse.json({ error: "You already have an account with this name." }, { status: 409 });
    }

    const account = await db.bankAccount.create({
      data: {
        userId: auth.user.id,
        name: d.name,
        bankName: d.bankName ?? "",
        type: d.type,
        last4: d.last4 || null,
        openingBalance: round2(d.openingBalance),
        purpose: d.purpose,
        minBalance: d.minBalance != null ? round2(d.minBalance) : null,
        allowOverdraft: d.allowOverdraft ?? false,
        status: "ACTIVE",
      },
    });

    return NextResponse.json(serializeAccount(account, { credits: 0, debits: 0, balance: round2(d.openingBalance) }));
  } catch (err) {
    console.error("account create error", err);
    return NextResponse.json({ error: "Could not create the account." }, { status: 500 });
  }
}
