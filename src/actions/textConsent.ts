"use server";
// The "Text me" button on /t/<token> (lib/sms/askConsent): the person's own yes to texts from the company. No session —
// the token is the link the company emailed them, and it can only say yes for the one number it was made for.
import { sayYesToTexts, type ConsentAskView } from "@/lib/sms/askConsent";

export async function textConsentYes(token: unknown): Promise<{ ok: true; view: ConsentAskView } | { ok: false; error: string }> {
  return sayYesToTexts(String(token ?? ""));
}
