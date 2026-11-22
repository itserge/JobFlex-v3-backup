import "server-only";
// THE OWNER HEARS THAT THE TEXTING NUMBER WAS APPROVED (owner, 2026-11-22: "the trial will start after the Twilio will
// get approved … and we should give him a note for that"). Until now an approval was a line in the trail only.
//
// One bell row (the plan's own kind — the owner's bell alone shows it), one email to the owner, and one text from the
// company's new number to the owner's own verified mobile: the first text it sends. For a try that waited for the
// number (lib/toolPlans/billing startWaitingTries) the words say its 7 free days start today, until when, and the
// price after. The words are lib/toolPlans/shared numberApprovedWords. Never throws: an approval must not fail on a
// notice, and each part is tried by itself.
import { db } from "@/lib/db";
import { numberApprovedWords, shortDay } from "@/lib/toolPlans/shared";
import type { StartedTry } from "@/lib/toolPlans/billing";

/** lib/toolPlans/billing TRY_REMINDER_KIND, written out: that module brings Stripe with it. */
const PLAN_BELL_KIND = "PLAN_TOOL_TRY";
const TEXTING_HREF = "/dashboard/texting";
const SUBSCRIPTION_HREF = "/dashboard/subscription#tools";

function pretty(e164: string | null | undefined): string | null {
  const d = (e164 ?? "").replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : e164 || null;
}

export async function notifyNumberApproved(organizationId: string, started: readonly StartedTry[]): Promise<void> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { name: true, timezone: true, smsFromNumber: true } }).catch(() => null);
  if (!org) return;
  const tz = org.timezone || undefined;
  const words = numberApprovedWords({ number: pretty(org.smsFromNumber), started: started.map((s) => ({ label: s.label, cents: s.cents, day: shortDay(s.endsAt, tz) })) });
  const href = started.length ? SUBSCRIPTION_HREF : TEXTING_HREF;

  await db.activityEvent
    .create({ data: { organizationId, actorId: null, kind: PLAN_BELL_KIND, summary: words.line, meta: JSON.stringify({ href, numberApproved: true, tools: started.map((s) => s.tool) }) } })
    .catch((err) => console.warn(`[sms/approval] bell ${organizationId}:`, err instanceof Error ? err.message : err));

  try {
    const [{ ownerContact }, { isQaEmail }, { appBaseUrl }, { renderEmail }, { sendEmail }, { buildNumberApproved }] = await Promise.all([
      import("@/lib/cardUpdate"),
      import("@/lib/qaEmail"),
      import("@/lib/appUrl"),
      import("@/lib/email/renderEmail"),
      import("@/lib/sdk/resend"),
      import("@/lib/email/build/trial"),
    ]);
    const to = await ownerContact(organizationId);
    if (to && !isQaEmail(to.email)) {
      const base = (await appBaseUrl()).replace(/\/$/, "");
      const { subject, html } = renderEmail(
        buildNumberApproved({
          name: to.name,
          subject: words.subject,
          line: words.line,
          number: pretty(org.smsFromNumber),
          items: started.map((s) => ({ label: s.label, cents: s.cents, day: shortDay(s.endsAt, tz) })),
          href: `${base}${href}`,
        }),
      );
      await sendEmail({ mailClass: "transactional", to: to.email, subject, html, kind: "dunning", organizationId });
    }
  } catch (err) {
    console.warn(`[sms/approval] email ${organizationId}:`, err instanceof Error ? err.message : err);
  }

  try {
    // The owner's own verified mobile, from the company's new number — a team phone, so it needs no client consent.
    const owner = await db.membership.findFirst({
      where: { organizationId, role: "OWNER" },
      orderBy: { createdAt: "asc" },
      select: { user: { select: { smsPhone: true, smsVerifiedAt: true } } },
    });
    if (owner?.user.smsPhone && owner.user.smsVerifiedAt) {
      const [{ sendText }, { brand }] = await Promise.all([import("@/lib/sms/send"), import("@/lib/sms/format")]);
      await sendText({ organizationId, to: owner.user.smsPhone, body: brand(org.name, words.text), kind: "number-approved" });
    }
  } catch (err) {
    console.warn(`[sms/approval] text ${organizationId}:`, err instanceof Error ? err.message : err);
  }
}
