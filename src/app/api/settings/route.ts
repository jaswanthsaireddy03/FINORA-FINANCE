import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { CURRENCIES, DATE_FORMATS, DASHBOARD_PERIODS } from "@/lib/constants";
import { publicUser, requireUser } from "@/lib/auth";
import { ensureSettings, checkBudgetNotifications } from "@/lib/seed";
import { monthKey } from "@/lib/format";

const schema = z.object({
  currency: z.string().refine((c) => c in CURRENCIES, "Unsupported currency").optional(),
  dateFormat: z.string().refine((f) => DATE_FORMATS.some((d) => d.value === f), "Unsupported date format").optional(),
  firstDayOfWeek: z.number().int().min(0).max(6).optional(),
  defaultPeriod: z.string().refine((p) => DASHBOARD_PERIODS.some((d) => d.value === p), "Unsupported period").optional(),
  theme: z.enum(["dark", "light"]).optional(),
  openingBalance: z.number().min(0).max(1_000_000_000).optional(),
  // Smart-alert thresholds (Module 6): 0 disables each alert.
  lowBalanceThreshold: z.number().min(0).max(999_999_999).optional(),
  largeExpenseThreshold: z.number().min(0).max(999_999_999).optional(),
  savingsDropPercent: z.number().min(1).max(100).optional(),
});

const toClient = (s: { currency: string; dateFormat: string; firstDayOfWeek: number; defaultPeriod: string; theme: string; openingBalance: number; lowBalanceThreshold: number; largeExpenseThreshold: number; savingsDropPercent: number }) => ({
  currency: s.currency,
  dateFormat: s.dateFormat,
  firstDayOfWeek: s.firstDayOfWeek,
  defaultPeriod: s.defaultPeriod,
  theme: s.theme,
  openingBalance: s.openingBalance,
  lowBalanceThreshold: s.lowBalanceThreshold,
  largeExpenseThreshold: s.largeExpenseThreshold,
  savingsDropPercent: s.savingsDropPercent,
});

export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const settings = await ensureSettings(auth.user.id);
  return NextResponse.json({ user: publicUser(auth.user), settings: toClient(settings) });
}

export async function PUT(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const settings = await db.userSettings.update({
      where: { userId: auth.user.id },
      data: parsed.data,
    });
    // Opening balance changes can affect budget insight notifications for the current month.
    await checkBudgetNotifications(auth.user, monthKey(new Date()));
    const user = await db.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    return NextResponse.json({ user: publicUser(user), settings: toClient(settings) });
  } catch (err) {
    console.error("settings error", err);
    return NextResponse.json({ error: "Could not save settings." }, { status: 500 });
  }
}
