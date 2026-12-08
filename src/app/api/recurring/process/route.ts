import { NextResponse } from "next/server";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { processDueRecurrings } from "@/lib/recurring-helpers";
import { maybeMonthlySummaryNotification } from "@/lib/seed";

export const dynamic = "force-dynamic";

// POST /api/recurring/process — posts all due recurring transactions (idempotent),
// creates due-soon reminders and the monthly summary notification when applicable.
// Called once when the app loads with a signed-in user.
export async function POST() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  try {
    const [exists, result, summaryCreated] = await Promise.all([
      userExists(userId),
      processDueRecurrings(userId),
      maybeMonthlySummaryNotification(userId),
    ]);
    if (!exists) return unauthorizedResponse();
    return NextResponse.json({
      created: result.created,
      notified: result.notified + (summaryCreated ? 1 : 0),
    });
  } catch (err) {
    console.error("recurring process error", err);
    return NextResponse.json({ created: 0, error: "Could not process recurring transactions." }, { status: 500 });
  }
}
