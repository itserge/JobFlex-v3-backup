"use server";
// FIX OR CONFIRM YOUR EMAIL (2026-12-02; lib/emailFix) — the email ribbon's sheet. A signed-in person gives the right
// address (or the same one), a six-digit code is emailed to it (lib/signupOtp "confirm" drafts — the sign-up's own
// letter, brakes and tries; a code is a letter the person asked for, so it goes even to an address on the undeliverable
// list), and the code typed back makes it the account's address, confirmed:
//   · lib/emailProof proveEmail — the address is the account's, emailVerified set, taken from an account that only held
//     it unproven; the short sign-up's "waiting for its address" mark (lib/accountClaim) goes too — this session proved it;
//   · the companies this person owns whose billing email was the old address get the new one, and so do their Stripe
//     customers (after the response, best-effort);
//   · the new address leaves the undeliverable list (lib/mailBounce): a code from it came back, so it exists.
// Every refusal is RETURNED (a production build withholds a thrown message).
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/orgContext";
import { DISPOSABLE_EMAIL_MESSAGE, isDisposableEmail } from "@/lib/disposableEmail";
import { addressHolder, isStandInEmail, proveEmail, takeWelcomeLater } from "@/lib/emailProof";
import { quickUnclaimedKey } from "@/lib/accountClaim";
import { checkConfirmCode, confirmDraftOf, GONE, sendCode, startEmailConfirm } from "@/lib/signupOtp";
import { removeMailBounce } from "@/lib/mailBounce";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import { sendWelcomeFirstEstimate } from "@/lib/email/welcome";
import { ownerNameDue } from "@/lib/ownerName";
import { saveOwnerName } from "@/actions/phoneSetup";

type Refused = { ok: false; error: string; field?: "email" | "code" | "personName" | "companyName"; resendAt?: number; burned?: boolean };
const NAME_MISSING = "Enter your first and last name";
/** The window's other boxes (lib/emailFix askName): the owner's own name while it is due, and the company name. */
const namesSchema = z.object({ personName: z.string().trim().max(120).optional(), companyName: z.string().trim().max(120).optional() });

const EMAIL_TAKEN = "That email already belongs to another JobFlex account. Use a different one.";
const TROUBLE = "Couldn't send it. Try again in a minute.";
const emailSchema = z.string().trim().toLowerCase().min(1, "Enter your email.").max(200, "That email is too long.").email("Enter a valid email address.");

/** Step one: a code to the address typed (the account's own, or the right one). */
export async function sendEmailFixCode(raw: unknown): Promise<{ ok: true; draft: string; email: string; resendAt: number } | Refused> {
  try {
    const parsed = z.object({ email: emailSchema }).merge(namesSchema).safeParse(raw);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message || "Enter a valid email address.", field: "email" };
    const email = parsed.data.email;
    if (isDisposableEmail(email)) return { ok: false, error: DISPOSABLE_EMAIL_MESSAGE, field: "email" };
    if (isStandInEmail(email) || /@platform\.jobflex\.local$/i.test(email)) return { ok: false, error: "Enter a valid email address.", field: "email" };
    const me = await requireUser();
    if (parsed.data.personName !== undefined && (await ownerNameDue(me.id)) && parsed.data.personName.length < 2) return { ok: false, error: NAME_MISSING, field: "personName" };
    if (parsed.data.companyName !== undefined && parsed.data.companyName.length < 2) return { ok: false, error: "Enter your company name", field: "companyName" };
    const holder = await addressHolder(email);
    if (holder && holder.userId !== me.id && holder.proven) return { ok: false, error: EMAIL_TAKEN, field: "email" };
    const row = await db.user.findUnique({ where: { id: me.id }, select: { name: true } });
    const sent = await startEmailConfirm(me.id, email, row?.name ?? "");
    if (!sent.ok) return { ok: false, error: sent.error, field: "email", resendAt: sent.resendAt };
    return { ok: true, draft: sent.draft, email, resendAt: sent.resendAt };
  } catch (err) {
    console.error("[emailFix] code send failed:", err);
    return { ok: false, error: TROUBLE };
  }
}

/** "Resend code": a new code to the same address (its old one stops working), after the same brakes. */
export async function resendEmailFixCode(draft: string): Promise<{ ok: true; resendAt: number } | Refused> {
  try {
    const me = await requireUser();
    const d = await confirmDraftOf(draft, me.id);
    if (!d) return { ok: false, error: GONE, field: "code" };
    const sent = await sendCode(draft, d);
    return sent.ok ? { ok: true, resendAt: sent.resendAt } : { ok: false, error: sent.error, field: "code", resendAt: sent.resendAt };
  } catch (err) {
    console.error("[emailFix] resend failed:", err);
    return { ok: false, error: TROUBLE };
  }
}

/** Step two: the six digits — the address is the account's, confirmed. */
export async function confirmEmailFix(raw: unknown): Promise<{ ok: true; email: string; changed: boolean } | Refused> {
  try {
    const parsed = z.object({ draft: z.string().min(10).max(80), code: z.string().max(12) }).merge(namesSchema).safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Enter the 6-digit code from the email.", field: "code" };
    const me = await requireUser();
    const checked = await checkConfirmCode(parsed.data.draft, me.id, parsed.data.code);
    if (!checked.ok) return { ok: false, error: checked.error, field: "code", burned: checked.burned || checked.expired || checked.gone };
    const email = checked.email.trim().toLowerCase();
    // Somebody may have proven it on another account since the code went out.
    const holder = await addressHolder(email);
    if (holder && holder.userId !== me.id && holder.proven) return { ok: false, error: EMAIL_TAKEN, field: "email" };
    const before = await db.user.findUnique({ where: { id: me.id }, select: { email: true, name: true } });
    const old = before?.email?.trim().toLowerCase() ?? "";
    let billed: string[] = [];
    try {
      billed = await db.$transaction(async (tx) => {
        await proveEmail(tx, me.id, email);
        await tx.syncState.deleteMany({ where: { key: quickUnclaimedKey(me.id) } });
        if (!old || old === email) return [];
        const owned = await tx.organization.findMany({ where: { billingEmail: old, memberships: { some: { userId: me.id, role: "OWNER" } } }, select: { id: true } });
        if (owned.length) await tx.organization.updateMany({ where: { id: { in: owned.map((o) => o.id) } }, data: { billingEmail: email } });
        return owned.map((o) => o.id);
      });
    } catch (err) {
      if ((err as { code?: string })?.code === "P2002") return { ok: false, error: EMAIL_TAKEN, field: "email" };
      throw err;
    }
    // A code from it came back: the address exists, whatever an old report said.
    await removeMailBounce(email).catch(() => false);
    // The window's name boxes, saved the way the short form saves them (only while the name is due).
    const personName = parsed.data.personName?.trim();
    if (personName && personName.length >= 2 && (await ownerNameDue(me.id))) {
      await saveOwnerName({ personName, companyName: parsed.data.companyName?.trim() || "" }).catch(() => undefined);
    }
    // The welcome kept since the account was made (nothing of ours went to an unconfirmed address): it goes now, once.
    after(async () => {
      const w = await takeWelcomeLater(me.id).catch(() => null);
      if (!w) return;
      const greet = personName ? { name: personName, nameIsCompany: false } : {};
      await sendWelcomeFirstEstimate({ ...w, ...greet, to: email, firstChargeAt: new Date(w.firstChargeAt) }).catch((e) => console.warn("[emailFix] welcome email failed:", e));
    });
    console.info(`[emailFix] ${old === email ? "address confirmed" : "address changed and confirmed"}: …@${email.split("@")[1]} (user ${me.id})`);
    if (billed.length && isStripeEnabled()) {
      after(async () => {
        try {
          const subs = await db.subscription.findMany({ where: { organizationId: { in: billed }, provider: "STRIPE", externalCustomerId: { not: null } }, select: { externalCustomerId: true } });
          if (!subs.length) return;
          const { stripe } = await getStripeClient();
          for (const s of subs) await stripe.customers.update(s.externalCustomerId!, { email });
        } catch (err) {
          console.warn("[emailFix] Stripe customer email not updated:", err instanceof Error ? err.message : err);
        }
      });
    }
    revalidatePath("/dashboard", "layout");
    return { ok: true, email, changed: !!old && old !== email };
  } catch (err) {
    console.error("[emailFix] confirm failed:", err);
    return { ok: false, error: "Couldn't save. Try again in a minute." };
  }
}
