import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { CATEGORY_COLOR_PALETTE } from "@/lib/constants";

const updateSchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

// PUT: rename / recolor a category (always owned by the requesting user).
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const category = await db.category.findFirst({ where: { id, userId: auth.user.id } });
    if (!category) return NextResponse.json({ error: "Category not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const data = parsed.data;
    if (data.color && !CATEGORY_COLOR_PALETTE.includes(data.color.toUpperCase())) {
      return NextResponse.json({ error: "Pick a color from the palette" }, { status: 400 });
    }
    if (data.name) {
      const dup = await db.category.findFirst({
        where: { userId: auth.user.id, type: category.type, name: data.name, NOT: { id } },
      });
      if (dup) return NextResponse.json({ error: `Category "${data.name}" already exists.` }, { status: 409 });
    }
    const updated = await db.category.update({
      where: { id },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.color ? { color: data.color.toUpperCase() } : {}),
      },
    });
    return NextResponse.json({
      id: updated.id, name: updated.name, type: updated.type, color: updated.color, isCustom: updated.isCustom,
    });
  } catch (err) {
    console.error("category update error", err);
    return NextResponse.json({ error: "Could not update the category." }, { status: 500 });
  }
}

// DELETE: removes the category; its transactions and recurrings are reassigned
// to the matching "Other" fallback category (created if missing) so no data is lost.
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const category = await db.category.findFirst({ where: { id, userId: auth.user.id } });
    if (!category) return NextResponse.json({ error: "Category not found." }, { status: 404 });

    const fallbackName = category.type === "INCOME" ? "Other Income" : "Other Expenses";
    let fallback = await db.category.findFirst({
      where: { userId: auth.user.id, type: category.type, name: fallbackName },
    });
    if (!fallback || fallback.id === category.id) {
      if (fallback?.id === category.id) {
        // deleting the fallback itself → use a generic name instead
        return NextResponse.json(
          { error: "This category is a fallback for others. Rename it instead of deleting." },
          { status: 400 }
        );
      }
      fallback = await db.category.create({
        data: {
          userId: auth.user.id,
          name: fallbackName,
          type: category.type,
          color: "#64748b",
          isCustom: false,
        },
      });
    }

    const txs = await db.transaction.updateMany({
      where: { categoryId: category.id },
      data: { categoryId: fallback.id },
    });
    await db.recurring.updateMany({ where: { categoryId: category.id }, data: { categoryId: fallback.id } });
    await db.categoryBudget.deleteMany({ where: { categoryId: category.id } });
    await db.category.delete({ where: { id: category.id } });

    return NextResponse.json({ ok: true, reassigned: txs.count });
  } catch (err) {
    console.error("category delete error", err);
    return NextResponse.json({ error: "Could not delete the category." }, { status: 500 });
  }
}
