import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { isPaletteColor } from "@/lib/constants";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40),
  type: z.enum(["INCOME", "EXPENSE"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).refine(isPaletteColor, "Pick a color from the palette"),
});

export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const type = req.nextUrl.searchParams.get("type");
  const [exists, categories] = await Promise.all([
    userExists(userId),
    db.category.findMany({
      where: {
        userId,
        ...(type === "INCOME" || type === "EXPENSE" ? { type } : {}),
      },
      select: { id: true, name: true, type: true, color: true, isCustom: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
  ]);
  if (!exists) return unauthorizedResponse();
  return NextResponse.json(categories);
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
