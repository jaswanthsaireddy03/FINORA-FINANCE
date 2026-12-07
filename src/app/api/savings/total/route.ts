import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { computeBalances, isSavingsAccount, loadMovements, totalSavings } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const schema = z.object({
  // The new TOTAL savings value across all savings-marked accounts.
  amount: z
    .number({ message: "Enter the new total savings amount" })
    .finite("Enter the new total savings amount")
    .min(0, "Total savings cannot be negative")
    .max(999_999_999, "Amount is too large"),
  // Optional: which savings account absorbs the adjustment. Defaults to the
  // savings account with the largest balance.
  accountId: z.string().min(1).optional(),
});

// POST /api/savings/total — edit the Total Savings figure shown on the Savings
// Overview. Savings balances are DERIVED (opening + credits − debits), so
// "editing the total" is implemented as a correction of the target savings
// account's opening balance by exactly (new total − current total). This:
//   · sets the total to the requested value immediately and persistently,
//   · never creates or duplicates transaction/history records,
//   · keeps every other derived figure (flows, entries, analytics) untouched,
//   · and is idempotent per submission (each call computes a fresh delta).
// No other account types, transactions or totals are affected.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    const rows = await loadMovements(auth.user.id);
    const balances = computeBalances(rows);
    const savingsAccounts = rows.accounts.filter(isSavingsAccount);
    if (savingsAccounts.length === 0) {
      return NextResponse.json(
        { error: "You don't have a savings account yet. Create one first, then edit the total." },
        { status: 400 }
      );
    }

    // Resolve the target account: the requested one (must be savings-marked)
    // or, by default, the savings account holding the largest balance.
    let target = savingsAccounts.find((a) => a.id === d.accountId);
    if (d.accountId && !target) {
      return NextResponse.json({ error: "Selected account is not one of your savings accounts." }, { status: 400 });
    }
    if (!target) {
      target = [...savingsAccounts].sort(
        (a, b) => (balances.get(b.id)?.balance ?? 0) - (balances.get(a.id)?.balance ?? 0)
      )[0];
    }

    const currentTotal = totalSavings(rows, balances);
    const newTotal = round2(d.amount);
    const delta = round2(newTotal - currentTotal);

    if (delta !== 0) {
      await db.bankAccount.update({
        where: { id: target.id },
        data: { openingBalance: round2(target.openingBalance + delta) },
      });
    }

    return NextResponse.json(
      {
        previousTotalSavings: currentTotal,
        totalSavings: newTotal,
        delta,
        accountId: target.id,
        accountName: target.name,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("set total savings error", err);
    return NextResponse.json({ error: "Could not update the total savings." }, { status: 500 });
  }
}
