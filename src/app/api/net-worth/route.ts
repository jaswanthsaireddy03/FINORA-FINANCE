import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { serializeNetWorthItem } from "@/lib/serialize";
import { computeBalances, loadMovements } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

// GET /api/net-worth — Net Worth = Total Assets − Total Liabilities.
//   Assets  = tracked bank-account balances (incl. savings & cash)
//             + manually entered investments/other assets (must be OUTSIDE
//               tracked accounts, so nothing is double-counted).
//   Liabilities = manually entered loans / credit-card balances / other debt.
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, rows, items] = await Promise.all([
    userExists(userId),
    loadMovements(userId),
    db.netWorthItem.findMany({ where: { userId }, orderBy: [{ kind: "asc" }, { createdAt: "desc" }] }),
  ]);
  if (!exists) return unauthorizedResponse();
  const balances = computeBalances(rows);

  const accountsTotal = rows.accounts.reduce((s, a) => round2(s + (balances.get(a.id)?.balance ?? 0)), 0);

  let investments = 0;
  let otherAssets = 0;
  let loans = 0;
  let creditCards = 0;
  let otherLiabilities = 0;
  for (const it of items) {
    if (it.kind === "ASSET") {
      if (it.category === "INVESTMENT") investments = round2(investments + it.amount);
      else otherAssets = round2(otherAssets + it.amount);
    } else {
      if (it.category === "LOAN") loans = round2(loans + it.amount);
      else if (it.category === "CREDIT_CARD") creditCards = round2(creditCards + it.amount);
      else otherLiabilities = round2(otherLiabilities + it.amount);
    }
  }

  const assetsTotal = round2(accountsTotal + investments + otherAssets);
  const liabilitiesTotal = round2(loans + creditCards + otherLiabilities);

  return NextResponse.json(
    {
      assets: { accounts: accountsTotal, investments, other: otherAssets, total: assetsTotal },
      liabilities: { loans, creditCards, other: otherLiabilities, total: liabilitiesTotal },
      netWorth: round2(assetsTotal - liabilitiesTotal),
      items: items.map(serializeNetWorthItem),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
