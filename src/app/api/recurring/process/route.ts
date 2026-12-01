import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { processDueRecurrings } from "@/lib/recurring-helpers";
import { maybeMonthlySummaryNotification } from "@/lib/seed";

export const dynamic = "force-dynamic";

// POST /api/recurring/process — posts all due recurring transactions (idempotent),
// creates due-soon reminders and the monthly summary notification when applicable.
// Called once when the app loads with a signed-in user.
export async function POST() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const result = await processDueRecurrings(auth.user.id);
    await maybeMonthlySummaryNotification(auth.user.id);
    return NextResponse.json(result);
  } catch (err) {
    console.error("recurring process error", err);
    return NextResponse.json({ created: 0, error: "Could not process recurring transactions." }, { status: 500 });
  }
}
