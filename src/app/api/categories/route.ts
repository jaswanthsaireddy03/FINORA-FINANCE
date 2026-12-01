import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { CATEGORY_COLOR_PALETTE } from "@/lib/constants";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40),
  type: z.enum(["INCOME", "EXPENSE"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).refine((c) => CATEGORY_COLOR_PALETTE.includes(c.toUpperCase()), "Pick a color from the palette"),
});

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const type = req.nextUrl.searchParams.get("type");
  const categories = await db.category.findMany({
    where: {
      userId: auth.user.id,
      ...(type === "INCOME" || type === "EXPENSE" ? { type } : {}),
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  return NextResponse.json(
    categories.map((c) => ({ id: c.id, name: c.name, type: c.type, color: c.color, isCustom: c.isCustom }))
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { name, type, color } = parsed.data;
    const existing = await db.category.findFirst({ where: { userId: auth.user.id, type, name } });
    if (existing) {
      return NextResponse.json({ error: `Category "${name}" already exists.` }, { status: 409 });
    }
    const category = await db.category.create({
      data: { userId: auth.user.id, name, type, color: color.toUpperCase(), isCustom: true },
    });
    return NextResponse.json({
      id: category.id, name: category.name, type: category.type, color: category.color, isCustom: category.isCustom,
    });
  } catch (err) {
    console.error("category create error", err);
    return NextResponse.json({ error: "Could not create the category." }, { status: 500 });
  }
}
