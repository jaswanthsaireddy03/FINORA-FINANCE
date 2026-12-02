import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeNetWorthItem } from "@/lib/serialize";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const KINDS = ["ASSET", "LIABILITY"] as const;
const CATEGORIES = ["INVESTMENT", "PROPERTY", "LOAN", "CREDIT_CARD", "OTHER"] as const;

const updateSchema = z.object({
  kind: z.enum(KINDS),
  category: z.enum(CATEGORIES),
  name: z.string().trim().min(1, "Name is required").max(80),
  amount: z.number().finite().min(0).max(999_999_999),
  notes: z.string().max(300).nullable().optional(),
});

// PUT /api/net-worth/items/[id] — edit a manual asset/liability.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const existing = await db.netWorthItem.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Item not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    const item = await db.netWorthItem.update({
      where: { id },
      data: {
        kind: d.kind,
        category: d.category,
        name: d.name,
        amount: round2(d.amount),
        notes: d.notes || null,
      },
    });

    return NextResponse.json(serializeNetWorthItem(item));
  } catch (err) {
    console.error("net worth item update error", err);
    return NextResponse.json({ error: "Could not update the item." }, { status: 500 });
  }
}

// DELETE /api/net-worth/items/[id] — remove a manual asset/liability.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const existing = await db.netWorthItem.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) return NextResponse.json({ error: "Item not found." }, { status: 404 });

  await db.netWorthItem.delete({ where: { id } });
  return NextResponse.json({ id, deleted: true });
}
