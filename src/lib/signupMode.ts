/* THE SIGN-UP HAS ONE MODE (owner, 2026-11-15): passwordless — name and email or a phone, a six-digit code (or
   Google), then the plan (lib/signupOtp). The password sign-up, the Admin → Trials switch that chose it and the
   `?flow=` / `jf_signup_flow` cookie that overrode it in one browser are gone; an old cookie is read by nothing.
   Pure: the draft's cookie below and the labels the reports still read. */

/* The passwordless sign-up's draft (lib/signupOtp), named by this cookie as
   well as by `?d=` in the address. Written from the browser — a cookie set by
   a server action refreshes the route, and that refresh put the address back
   the way it was before `?d=` was added. A day, like the draft. */
export const OTP_DRAFT_COOKIE = "jf_otp_draft";
export const OTP_DRAFT_MAX_AGE_S = 24 * 60 * 60;
export function rememberOtpDraft(token: string | null): void {
  try {
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = token
      ? `${OTP_DRAFT_COOKIE}=${encodeURIComponent(token)}; path=/; max-age=${OTP_DRAFT_MAX_AGE_S}; samesite=lax${secure}`
      : `${OTP_DRAFT_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
  } catch {
    /* cookies blocked: the address bar still names the draft */
  }
}

/** The sign-up a completed account came through, as the reports split it:
 *  the owner's three settings while they existed (Admin → Trials, until 2026-11-15; every sign-up since reads
 *  "passwordless"). Carried on the pending signup,
 *  then on the server's completion events (jf_signup_completed, Meta's
 *  CompleteRegistration / StartTrial / Purchase as `signup_mode`). */
export type SignupModeLabel = "3-step" | "2-step" | "passwordless";
export const SIGNUP_MODE_LABELS: readonly SignupModeLabel[] = ["3-step", "2-step", "passwordless"];
