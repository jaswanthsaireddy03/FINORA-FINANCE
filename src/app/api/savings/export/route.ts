import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { savingsPresetRange, SAVINGS_PRESETS } from "@/lib/accounts";
import { dateKey } from "@/lib/format";

export const dynamic = "force-dynamic";

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

// GET /api/savings/export — downloadable CSV of the filtered savings history
// (same filters as the history table so exports match what the user sees).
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

  const range = savingsPresetRange(preset, from ?? undefined, to ?? undefined);

  const where: Prisma.SavingsTransactionWhereInput = { userId: auth.user.id };
  if (accountId) where.accountId = accountId;
  if (type === "DEPOSIT" || type === "WITHDRAWAL") where.type = type;
  if (search) where.OR = [{ description: { contains: search } }, { notes: { contains: search } }];
  if (range) where.date = { gte: range.from, lte: range.to };

  const entries = await db.savingsTransaction.findMany({
    where,
    include: { account: true, counter: true },
    orderBy: { date: "desc" },
  });

  const header = "Date,Type,Savings Account,Bank,Amount,Description,Source,Notes";
  const lines = entries.map((e) =>
    [
      dateKey(e.date),
      e.type === "DEPOSIT" ? "Deposit" : "Withdrawal",
      e.account.name,
      e.account.bankName,
      (e.type === "DEPOSIT" ? e.amount : -e.amount).toFixed(2),
      e.description,
      e.sourceType === "INTERNAL" && e.counter ? `Internal (from/to ${e.counter.name})` : "External",
      e.notes ?? "",
    ]
      .map((v) => csvEscape(String(v)))
      .join(",")
  );

  const csv = [header, ...lines].join("\n");
  const filename = `finora-savings-${(sp.get("month") || dateKey(new Date())).replace(/-/g, "")}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
