import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildTxWhere, serializeTransaction } from "@/lib/serialize";
import { dateKey, monthRange } from "@/lib/format";

export const dynamic = "force-dynamic";

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

// GET /api/export?type=all|income|expense&search=&categoryId=&from=&to=&month=
// Returns a downloadable CSV of the user's (filtered) transactions.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type");
  const month = sp.get("month");
  const from = sp.get("from");
  const to = sp.get("to");

  let fromD: Date | null = null;
  let toD: Date | null = null;
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const r = monthRange(month);
    fromD = r.from;
    toD = r.to;
  } else {
    if (from) fromD = new Date(`${from}T00:00:00.000Z`);
    if (to) toD = new Date(`${to}T23:59:59.999Z`);
  }

  const where = buildTxWhere(auth.user.id, {
    type: type === "income" ? "INCOME" : type === "expense" ? "EXPENSE" : null,
    search: sp.get("search") || null,
    categoryId: sp.get("categoryId") || null,
    from: fromD,
    to: toD,
  });

  const txs = await db.transaction.findMany({
    where,
    include: { category: true },
    orderBy: { date: "desc" },
  });

  const header = "Date,Type,Category,Description,Amount,Notes";
  const lines = txs.map((t) => {
    const s = serializeTransaction(t);
    return [
      dateKey(s.date),
      s.type === "INCOME" ? "Income" : "Expense",
      s.category.name,
      s.description,
      s.amount.toFixed(2),
      s.notes ?? "",
    ]
      .map((v) => csvEscape(String(v)))
      .join(",");
  });

  const csv = [header, ...lines].join("\n");
  const filename = `finora-transactions-${(month || dateKey(new Date())).replace(/-/g, "")}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
