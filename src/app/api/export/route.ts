import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildTxWhere } from "@/lib/serialize";
import { ensureSettings } from "@/lib/seed";
import { buildTransactionsExcel, type ExcelTransactionRow, type ExportScope } from "@/lib/excel-export";
import { dateKey, formatDate, formatMonth, monthRange, round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

function parseNum(v: string | null): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// GET /api/export?scope=recent|ledger&type=all|income|expense&search=&categoryId=&accountId=&from=&to=&month=&minAmount=&maxAmount=&sortBy=&order=&tzOffset=
// Returns a formatted Excel (.xlsx) workbook of the user's (filtered) transactions.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const sp = req.nextUrl.searchParams;
    const scope: ExportScope = sp.get("scope") === "recent" ? "recent" : "ledger";
    const typeParam = sp.get("type")?.toLowerCase() ?? "all";
    const txType = typeParam === "income" ? "INCOME" : typeParam === "expense" ? "EXPENSE" : null;
    const search = sp.get("search")?.trim() || null;
    const categoryId = sp.get("categoryId")?.trim() || null;
    const accountId = sp.get("accountId")?.trim() || null;
    const month = sp.get("month")?.trim() || null;
    const fromParam = sp.get("from")?.trim() || null;
    const toParam = sp.get("to")?.trim() || null;
    const minAmount = parseNum(sp.get("minAmount"));
    const maxAmount = parseNum(sp.get("maxAmount"));
    const sortBy = sp.get("sortBy") === "amount" ? "amount" : "date";
    const order = sp.get("order") === "asc" ? "asc" : "desc";
    const tzOffsetMinutes = parseNum(sp.get("tzOffset")) ?? 0;

    let fromD: Date | null = null;
    let toD: Date | null = null;
    if (month && MONTH_RE.test(month)) {
      const r = monthRange(month);
      fromD = r.from;
      toD = r.to;
    } else {
      if (fromParam && DATE_RE.test(fromParam)) fromD = new Date(`${fromParam}T00:00:00.000Z`);
      if (toParam && DATE_RE.test(toParam)) toD = new Date(`${toParam}T23:59:59.999Z`);
    }

    const where = buildTxWhere(auth.user.id, {
      type: txType,
      search,
      categoryId,
      accountId,
      from: fromD,
      to: toD,
      minAmount,
      maxAmount,
    });

    const [settings, txs, categoryRow, accountRow] = await Promise.all([
      ensureSettings(auth.user.id),
      db.transaction.findMany({
        where,
        include: {
          category: { select: { name: true } },
          account: { select: { name: true } },
        },
        orderBy: [{ [sortBy]: order }, { createdAt: order }],
      }),
      categoryId ? db.category.findFirst({ where: { id: categoryId, userId: auth.user.id }, select: { name: true } }) : null,
      accountId ? db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id }, select: { name: true } }) : null,
    ]);

    // Compute ledger opening/closing/running balances.
    // Opening & closing ledger balances apply when no subset filter (type, category, account, search, amount) narrows out ledger history.
    const hasSubsetFilters = Boolean(txType || categoryId || accountId || search || minAmount != null || maxAmount != null);
    let openingBalance: number | null = null;
    let closingBalance: number | null = null;
    const runningById = new Map<string, number>();

    if (scope === "ledger") {
      if (!hasSubsetFilters) {
        let priorNet = 0;
        if (fromD) {
          const priorGrouped = await db.transaction.groupBy({
            by: ["type"],
            where: { userId: auth.user.id, date: { lt: fromD } },
            _sum: { amount: true },
          });
          const priorInc = priorGrouped.find((g) => g.type === "INCOME")?._sum.amount ?? 0;
          const priorExp = priorGrouped.find((g) => g.type === "EXPENSE")?._sum.amount ?? 0;
          priorNet = round2(priorInc - priorExp);
        }
        openingBalance = round2(settings.openingBalance + priorNet);
      }

      // Compute chronological running balance (oldest -> newest) so each row reflects its true balance at that moment.
      const chronological = [...txs].sort((a, b) => {
        const dt = a.date.getTime() - b.date.getTime();
        if (dt !== 0) return dt;
        const ct = a.createdAt.getTime() - b.createdAt.getTime();
        if (ct !== 0) return ct;
        return a.id.localeCompare(b.id);
      });

      let running = openingBalance ?? 0;
      for (const t of chronological) {
        running = round2(running + (t.type === "INCOME" ? t.amount : -t.amount));
        runningById.set(t.id, running);
      }

      if (openingBalance != null) {
        closingBalance = chronological.length > 0 ? running : openingBalance;
      }
    }

    let dateRangeLabel = "All Dates";
    if (month && MONTH_RE.test(month)) {
      dateRangeLabel = formatMonth(month, true);
    } else if (fromD && toD) {
      dateRangeLabel = `${formatDate(fromD, settings.dateFormat)} – ${formatDate(toD, settings.dateFormat)}`;
    } else if (fromD) {
      dateRangeLabel = `From ${formatDate(fromD, settings.dateFormat)}`;
    } else if (toD) {
      dateRangeLabel = `Up to ${formatDate(toD, settings.dateFormat)}`;
    }

    const filterParts: string[] = [
      `Type: ${txType === "INCOME" ? "Income" : txType === "EXPENSE" ? "Expense" : "All"}`,
      `Category: ${categoryRow ? categoryRow.name : "All Categories"}`,
      ...(accountRow ? [`Account: ${accountRow.name}`] : []),
      ...(search ? [`Search: "${search}"`] : []),
      ...(minAmount != null || maxAmount != null
        ? [`Amount: ${minAmount != null ? minAmount : "0"} – ${maxAmount != null ? maxAmount : "Any"}`]
        : []),
      `Sort: ${sortBy === "amount" ? "Amount" : "Date"} (${order === "asc" ? "Ascending" : "Descending"})`,
    ];

    const rows: ExcelTransactionRow[] = txs.map((t) => ({
      id: t.id,
      date: t.date,
      createdAt: t.createdAt,
      description: t.description,
      categoryName: t.category.name,
      type: t.type as "INCOME" | "EXPENSE",
      accountName: t.account?.name ?? null,
      source: t.recurringId ? "Recurring" : "Manual",
      status: "Completed",
      amount: round2(t.amount),
      runningBalance: scope === "ledger" ? runningById.get(t.id) : undefined,
      notes: t.notes,
    }));

    const buffer = await buildTransactionsExcel({
      scope,
      userName: auth.user.name,
      currency: settings.currency,
      dateFormat: settings.dateFormat,
      tzOffsetMinutes,
      dateRangeLabel,
      filtersSummary: filterParts.join("  ·  "),
      openingBalance,
      closingBalance,
      transactions: rows,
    });

    const stamp = (month || dateKey(new Date())).replace(/-/g, "");
    const prefix = scope === "recent" ? "finora-recent-transactions" : "finora-transaction-ledger";
    const filename = `${prefix}-${stamp}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("excel export error", err);
    return NextResponse.json({ error: "Could not generate the Excel export." }, { status: 500 });
  }
}
