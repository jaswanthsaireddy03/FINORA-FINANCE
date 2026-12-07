import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeNetWorthItem } from "@/lib/serialize";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const KINDS = ["ASSET", "LIABILITY"] as const;
const CATEGORIES = ["INVESTMENT", "PROPERTY", "LOAN", "CREDIT_CARD", "OTHER"] as const;

const createSchema = z.object({
  kind: z.enum(KINDS),
  category: z.enum(CATEGORIES),
  name: z.string().trim().min(1, "Name is required").max(80),
  amount: z.number().finite().min(0).max(999_999_999),
  notes: z.string().max(300).nullable().optional(),
});

// POST /api/net-worth/items — add a manual asset/liability.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    const item = await db.netWorthItem.create({
      data: {
        userId: auth.user.id,
        kind: d.kind,
        category: d.category,
        name: d.name,
        amount: round2(d.amount),
        notes: d.notes || null,
      },
    });

    return NextResponse.json(serializeNetWorthItem(item));
  } catch (err) {
    console.error("net worth item create error", err);
    return NextResponse.json({ error: "Could not add the item." }, { status: 500 });
  }
}
