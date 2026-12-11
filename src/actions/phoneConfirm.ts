"use server";
// YOUR MOBILE PHONE, CONFIRMED BY A CODE (owner, 2026-12-10; who owes it: lib/phoneConfirm, what it unlocks: lib/phoneGate).
// The window "Finish setting up your company" (components/v3/email-ribbon) and Settings → Account ("Change phone") ask
// here. A six-digit code goes to the number through Twilio Verify — the sign-up by text's own service (lib/sms/verify) —
// by a text, or by a call that reads it out for a number that takes no texts; "Send again" after 30 s. The code typed
// back makes the number the account's, confirmed (SyncState `phoneConfirmed:<userId>` + User.phone).
//
// The brakes are the sign-up texts' own (lib/signupOtp: per number, per network and the platform's day,
// SIGNUP_SMS_PER_DAY), plus one per person. Every refusal is RETURNED with the box it is about (a production build
// withholds a thrown message). The window's writes (User, SyncState) are on lib/phoneGate's list, so they go while the
// rest of the app waits for them.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/orgContext";
import { DAY, HOUR, clientIp, rateLimitShared, retryInWords } from "@/lib/rateLimit";
import { textsPerDay } from "@/lib/signupOtp";
import { checkVerifyCode, sendVerifyCode, type VerifySend } from "@/lib/sms/verify";
import { confirmedPhoneOf, markPhoneConfirmed, readPhoneDraft, savePhoneDraft } from "@/lib/phoneConfirm";
import { PHONE_CODE_MS, PHONE_MAX_TRIES, PHONE_RESEND_MS, parsePhone, phoneTail, showPhone } from "@/lib/phoneConfirmShared";

export type PhoneField = "number" | "code";
export type PhoneRefused = {
  ok: false;
  error: string;
  field?: PhoneField;
  /** Twilio could not text it (60205, a landline): the window offers "Call me with the code" at once. */
  noTexts?: boolean;
  /** The code is spent or gone: a new one is needed. */
  burned?: boolean;
  resendAt?: number;
};
export type PhoneSent = { ok: true; phone: string; shown: string; channel: "sms" | "call"; resendAt: number };

/** The sign-up texts' own brakes (lib/signupOtp, 2026-11-12) — the same counters, so a number or a network cannot take
 *  twice the texts by asking in two places. */
const TEXTS_PER_NUMBER_HOUR = 5;
const TEXTS_PER_NUMBER_DAY = 10;
const TEXTS_PER_NETWORK_HOUR = 10;
const TEXTS_PER_NETWORK_DAY = 30;
/** Per person, beside the number's and the network's brakes: nobody walks a list of numbers through our texts. */
const PER_PERSON_HOUR = 6;
const PER_PERSON_DAY = 12;
const TROUBLE = "Couldn't send the code. Try again in a minute.";

/** Twilio's refusal, in words a person can act on. */
function refusal(sent: Extract<VerifySend, { ok: false }>, channel: "sms" | "call"): PhoneRefused {
  if (sent.notConfigured) return { ok: false, error: "Phone codes aren't switched on here yet. Try again later." };
  if (sent.code === 60205)
    return { ok: false, field: "number", noTexts: true, error: "That number can't get texts — it looks like a landline. Use your mobile, or get the code by a call." };
  if (sent.code === 60203) return { ok: false, field: "number", error: "Too many codes for this number. Wait ten minutes and try again." };
  if (sent.code === 60200 || sent.code === 21211 || sent.code === 21614 || sent.code === 60033)
    return { ok: false, field: "number", error: "That isn't a valid mobile number. Check it." };
  if (sent.code === 60410 || sent.code === 60605 || sent.code === 60220)
    return { ok: false, field: "number", error: `We can't ${channel === "call" ? "call" : "text"} that number. Use another mobile.` };
  return { ok: false, field: "number", error: channel === "call" ? "Couldn't call that number. Check it and try again." : "Couldn't text that number. Check it and try again." };
}

const sendSchema = z.object({
  country: z.string().trim().max(4).default("US"),
  number: z.string().trim().max(40),
  channel: z.enum(["sms", "call"]).default("sms"),
});

/** A code to the number typed: by a text, or by a call. "Send again" uses the same call with the same number. */
export async function sendPhoneCode(raw: unknown): Promise<PhoneSent | PhoneRefused> {
  try {
    const parsed = sendSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Enter your mobile number", field: "number" };
    const number = parsePhone(parsed.data.country, parsed.data.number);
    if (!number.ok) return { ok: false, error: number.error, field: "number" };
    const phone = number.e164;
    const channel = parsed.data.channel;
    const me = await requireUser();
    const confirmed = await confirmedPhoneOf(me.id);
    if (confirmed?.phone === phone) return { ok: false, error: "That's already your confirmed number.", field: "number" };

    const now = Date.now();
    const draft = await readPhoneDraft(me.id);
    if (draft && draft.phone === phone && now - draft.sentAt < PHONE_RESEND_MS) {
      const resendAt = draft.sentAt + PHONE_RESEND_MS;
      return { ok: false, error: `Wait ${Math.ceil((resendAt - now) / 1000)} s before asking again.`, field: "code", resendAt };
    }
    const ip = await clientIp();
    const brakes: Array<[string, number, number, string]> = [
      [`phone-confirm:${me.id}`, PER_PERSON_HOUR, HOUR, "Too many codes asked for"],
      [`phone-confirm-day:${me.id}`, PER_PERSON_DAY, DAY, "Too many codes asked for today"],
      [`otp-sms:${phone}`, TEXTS_PER_NUMBER_HOUR, HOUR, "Too many codes for this number"],
      [`otp-sms-day:${phone}`, TEXTS_PER_NUMBER_DAY, DAY, "Too many codes for this number today"],
      [`otp-sms-ip:${ip}`, TEXTS_PER_NETWORK_HOUR, HOUR, "Too many codes from this network"],
      [`otp-sms-ip-day:${ip}`, TEXTS_PER_NETWORK_DAY, DAY, "Too many codes from this network today"],
    ];
    for (const [key, max, win, words] of brakes) {
      const v = await rateLimitShared(key, max, win);
      if (!v.ok) return { ok: false, error: `${words}. Try again in ${retryInWords(v.retryAfterMs)}.`, field: "number" };
    }
    if (!(await rateLimitShared("otp-sms-all-day", textsPerDay(), DAY)).ok) {
      console.warn(`[phoneConfirm] the day's ${textsPerDay()} texts are spent — phone codes paused`);
      return { ok: false, error: "Phone codes are paused for today. Try again tomorrow, or write to support@jobflex.app." };
    }
    const sent = await sendVerifyCode(phone, channel);
    if (!sent.ok) {
      console.warn(`[phoneConfirm] ${channel} to ${phoneTail(phone)} refused: ${sent.error}`);
      return refusal(sent, channel);
    }
    // Twilio keeps the code it sent while it is alive and sends the same one again; a new number starts afresh.
    const live = draft && draft.phone === phone && now < draft.exp && draft.tries < PHONE_MAX_TRIES ? draft : null;
    await savePhoneDraft(me.id, { phone, channel, sentAt: now, exp: live ? live.exp : now + PHONE_CODE_MS, tries: live ? live.tries : 0 });
    console.info(`[phoneConfirm] code ${channel === "call" ? "called" : "texted"} to ${phoneTail(phone)} (user ${me.id})`);
    return { ok: true, phone, shown: showPhone(phone), channel, resendAt: now + PHONE_RESEND_MS };
  } catch (err) {
    console.error("[phoneConfirm] send failed:", err);
    return { ok: false, error: TROUBLE };
  }
}

/** The six digits: the number is the account's, confirmed. */
export async function checkPhoneCode(raw: unknown): Promise<{ ok: true; phone: string; shown: string } | PhoneRefused> {
  try {
    const parsed = z.object({ code: z.string().max(12) }).safeParse(raw);
    const code = parsed.success ? parsed.data.code.replace(/\D/g, "") : "";
    if (code.length !== 6) return { ok: false, error: "Enter the 6-digit code.", field: "code" };
    const me = await requireUser();
    const draft = await readPhoneDraft(me.id);
    if (!draft) return { ok: false, error: "Send a code to your phone first.", field: "code", burned: true };
    const now = Date.now();
    if (now >= draft.exp) return { ok: false, error: "That code expired. Send a new one.", field: "code", burned: true };
    if (draft.tries >= PHONE_MAX_TRIES) return { ok: false, error: "Too many wrong codes. Send a new one.", field: "code", burned: true };
    const checked = await checkVerifyCode(draft.phone, code);
    if (!checked.ok) {
      if (checked.expired) {
        await savePhoneDraft(me.id, { ...draft, exp: now });
        return { ok: false, error: "That code expired. Send a new one.", field: "code", burned: true };
      }
      console.warn(`[phoneConfirm] check for ${phoneTail(draft.phone)} failed: ${checked.error}`);
      return { ok: false, error: "Couldn't check the code. Try again in a minute.", field: "code" };
    }
    if (!checked.approved) {
      const tries = draft.tries + 1;
      await savePhoneDraft(me.id, { ...draft, tries });
      const left = PHONE_MAX_TRIES - tries;
      return left > 0
        ? { ok: false, error: `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`, field: "code" }
        : { ok: false, error: "That code isn't right, and it's used up. Send a new one.", field: "code", burned: true };
    }
    await markPhoneConfirmed(me.id, draft.phone, draft.channel);
    console.info(`[phoneConfirm] phone ${phoneTail(draft.phone)} confirmed by ${draft.channel} (user ${me.id})`);
    revalidatePath("/dashboard", "layout");
    return { ok: true, phone: draft.phone, shown: showPhone(draft.phone) };
  } catch (err) {
    console.error("[phoneConfirm] check failed:", err);
    return { ok: false, error: "Couldn't save. Try again in a minute." };
  }
}
