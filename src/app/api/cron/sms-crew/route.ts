import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { runCrewTexts } from "@/lib/sms/crew";
import { runClientReminders } from "@/lib/sms/clients";
import { runTimedTextRules } from "@/lib/sms/rulesEngine";
import { refreshPendingRegistrations, releaseTrialNumbers } from "@/lib/sms/registration";

export const runtime = "nodejs";
export const maxDuration = 60;

// THE HOURLY TEXT TICK (2026-09-24): office texts held through the quiet
// hours go out once their window ends (folded into one), and every
// company's opted-in crew gets tomorrow's list at 6 PM and today's at 7 AM,
// company time. Fail-closed cron auth like the other cron routes.
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const r = await runCrewTexts(now);
  const clientReminders = await runClientReminders(now);
  // The company's own timed texts (2026-09-29): hours before a visit or a crew
  // day, days with no answer on a proposal.
  const ownTexts = await runTimedTextRules(now).catch(() => 0);
  // Companies' own numbers waiting on Twilio (2026-10-02): an approval puts
  // the number on the company within the hour, with nobody opening Settings.
  const registrations = await refreshPendingRegistrations().catch(() => 0);
  // A number got in the free days by a company that never paid goes back to Twilio a week after its plan lapsed
  // (2026-11-22): a trial shop gets its number at once, and each number is a monthly cost.
  const trialNumbers = await releaseTrialNumbers(now).catch((err) => {
    console.warn("[cron/sms-crew] trial numbers failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  return NextResponse.json({ ok: true, ...r, clientReminders, ownTexts, registrations, trialNumbers });
}
