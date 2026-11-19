// The complimentary plan's welcome letter (lib/compPlan; build/compPlan). Sent after the response from
// actions/signupCheckout createAccountFromPending — it must never throw into the sign-up.
import { appBaseUrl } from "@/lib/appUrl";
import { COMP_PROPOSALS_MONTH } from "@/lib/compPlan/shared";
import { sendEmail } from "@/lib/sdk/resend";
import { storedTrialOffer } from "@/lib/trialOffer";
import { buildCompWelcome } from "./build/compPlan";
import { renderEmail } from "./renderEmail";

export async function sendCompWelcome(i: { to: string; name: string; nameIsCompany?: boolean; endsAt: Date }) {
  const base = (await appBaseUrl()).replace(/\/$/, "");
  const doc = buildCompWelcome({
    name: i.name,
    nameIsCompany: i.nameIsCompany,
    endsAt: i.endsAt,
    proposals: COMP_PROPOSALS_MONTH,
    href: `${base}/dashboard/manual-blueprint`,
    trialDays: storedTrialOffer().days,
  });
  const { subject, html } = renderEmail(doc);
  return sendEmail({ mailClass: "marketing", to: i.to, subject, html, kind: "welcome" });
}
