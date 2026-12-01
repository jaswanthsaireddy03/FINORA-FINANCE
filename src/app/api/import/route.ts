import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { checkBudgetNotifications } from "@/lib/seed";
import { dateKey, monthKey, round2 } from "@/lib/format";
import { CATEGORY_COLOR_PALETTE } from "@/lib/constants";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const rowSchema = z.object({
  date: z.string().regex(DATE_RE, "Date must be YYYY-MM-DD"),
  type: z.enum(["INCOME", "EXPENSE"]),
  category: z.string().trim().min(1, "Category is required").max(40),
  description: z.string().trim().min(1, "Description is required").max(120),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  notes: z.string().max(500).optional(),
  clientToken: z.string().max(80),
});

const bodySchema = z.object({
  rows: z.array(rowSchema).max(500, "Import at most 500 rows at a time"),
  confirm: z.boolean().default(false),
});

// POST /api/import — two-phase CSV import:
//   {rows, confirm: false} → validation preview with duplicate detection
//   {rows, confirm: true}  → creates missing categories + inserts valid rows
//                            (idempotent via clientToken)
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { rows, confirm } = parsed.data;

    const categories = await db.category.findMany({ where: { userId: auth.user.id } });
    const catByName = new Map<string, typeof categories[number]>();
    for (const c of categories) catByName.set(`${c.type}:${c.name.toLowerCase()}`, c);

    // Existing-transaction keys for duplicate detection.
    const existing = await db.transaction.findMany({
      where: { userId: auth.user.id },
      select: { date: true, type: true, amount: true, description: true, clientToken: true },
    });
    const existingKeys = new Set(
      existing.map((t) => `${dateKey(t.date)}|${t.type}|${t.amount.toFixed(2)}|${t.description.toLowerCase()}`)
    );
    const existingTokens = new Set(existing.map((t) => t.clientToken).filter(Boolean) as string[]);

    type PreviewRow = {
      index: number;
      row: (typeof rows)[number];
      status: "valid" | "duplicate" | "error";
      message?: string;
      categoryId?: string;
      newCategory?: boolean;
    };

    const previews: PreviewRow[] = [];
    const monthsAffected = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const category = catByName.get(`${row.type}:${row.category.toLowerCase()}`);
      const dupKey = `${row.date}|${row.type}|${row.amount.toFixed(2)}|${row.description.toLowerCase()}`;

      if (existingTokens.has(row.clientToken)) {
        previews.push({ index: i, row, status: "duplicate", message: "Already imported earlier (skipped)." });
        continue;
      }
      if (existingKeys.has(dupKey)) {
        previews.push({
          index: i,
          row,
          status: "duplicate",
          message: `Looks like an existing transaction (${row.date}, same amount & description).`,
          categoryId: category?.id,
        });
        continue;
      }
      previews.push({
        index: i,
        row,
        status: "valid",
        categoryId: category?.id,
        newCategory: !category,
        message: category ? undefined : `A new "${row.category}" category will be created.`,
      });
      monthsAffected.add(monthKey(new Date(`${row.date}T00:00:00.000Z`)));
    }

    if (!confirm) {
      return NextResponse.json({ rows: previews, categories: [] });
    }

    // ---- confirm phase: insert valid rows ----
    let inserted = 0;
    const failed: string[] = [];
    const createdCats = new Map<string, string>();

    for (const p of previews) {
      if (p.status !== "valid") continue;
      try {
        let categoryId = p.categoryId;
        if (!categoryId) {
          const cacheKey = `${p.row.type}:${p.row.category.toLowerCase()}`;
          const cached = createdCats.get(cacheKey);
          if (cached) {
            categoryId = cached;
          } else {
            const created = await db.category.create({
              data: {
                userId: auth.user.id,
                name: p.row.category,
                type: p.row.type,
                color: CATEGORY_COLOR_PALETTE[createdCats.size % CATEGORY_COLOR_PALETTE.length],
                isCustom: true,
              },
            });
            createdCats.set(cacheKey, created.id);
            categoryId = created.id;
          }
        }
        await db.transaction.create({
          data: {
            userId: auth.user.id,
            type: p.row.type,
            amount: round2(p.row.amount),
            description: p.row.description,
            notes: p.row.notes || null,
            date: new Date(`${p.row.date}T00:00:00.000Z`),
            categoryId,
            clientToken: p.row.clientToken,
          },
        });
        inserted++;
      } catch (err) {
        failed.push(`Row ${p.index + 1}: could not be imported.`);
        console.error("import row error", err);
      }
    }

    for (const m of monthsAffected) {
      await checkBudgetNotifications(auth.user, m);
    }

    return NextResponse.json({ inserted, failed: failed.length, errors: failed });
  } catch (err) {
    console.error("import error", err);
    return NextResponse.json({ error: "Import failed." }, { status: 500 });
  }
}
