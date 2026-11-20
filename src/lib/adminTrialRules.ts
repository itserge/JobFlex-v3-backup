// AN ADMIN GIVES A TRIAL (owner, 2026-11-20) — the rule and the words, pure and client-safe. The reads and the writes
// are lib/adminTrial; the window is components/v3/admin-users/admin-give-trial.
//
// From Admin → Users & subscriptions, on the account's card, "Give trial" opens one of two modes, by what the account
// is now:
//   · EXTEND — the account is on a trial: a Stripe subscription in `trialing` (its trial_end moves, the first charge
//     with it — lib/trialExtensionServer moveTrialEnd, the same move an approved request makes), or an admin trial
//     already running (its end moves). +3 / +7 / +14 days, or a date.
//   · START — no trial and no paid plan: the Free plan, a trial that ended without paying, a cancelled subscription, or
//     no card ever. A plan (Classic, or one of the new Base + Tools sizes with its tools) for 3 / 7 / 14 / 30 days or
//     to a date, WITHOUT A CARD: an admin grant with an end date (lib/planGrant, flagged `trial`) and no Stripe
//     subscription. On the end date the account goes back to where it was (the Free plan), with the trial's letters.
// A paying subscriber (active, past due) gets neither: "Already a paying subscriber". A complimentary plan (a grant
// that is not a trial) is edited in the subscription editor, not here.
//
// LIMITS: platform admins only; at most ADMIN_TRIAL_MAX_DAYS added per give; giving again is allowed, and the window
// says how many times and how many days were given before. One press, one change (lib/adminTrial: the window's key).

export const ADMIN_TRIAL_MAX_DAYS = 60;
export const EXTEND_PRESETS = [3, 7, 14] as const;
export const START_PRESETS = [3, 7, 14, 30] as const;
export const ADMIN_TRIAL_REASON_MAX = 300;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A set date is read at its day, so a date 60 days out counts as 60 whatever the hour. */
const SLACK_MS = 60 * 60 * 1000;

export type AdminTrialMode = "extend" | "start";
/** What an extension moves: a Stripe trial, an admin trial (a grant), or a trial with no Stripe subscription. */
export type AdminTrialTarget = "stripe" | "admin" | "local";

/** Days from `from` to `until`, whole and rounded the way people count them. */
export function daysBetween(from: Date | number, until: Date | number): number {
  return Math.round((+until - +from) / DAY_MS);
}

/** Null when the new end is allowed; otherwise the sentence the window and the server both say. */
export function adminTrialEndProblem(from: Date | number, until: Date | number, now: Date | number = Date.now()): string | null {
  if (!Number.isFinite(+until)) return "Pick a date.";
  if (+until <= +now) return "The new end is in the past.";
  if (+until <= +from) return "The new end has to be after the current one.";
  if (+until - +from > ADMIN_TRIAL_MAX_DAYS * DAY_MS + SLACK_MS) return `At most ${ADMIN_TRIAL_MAX_DAYS} days at a time.`;
  return null;
}

const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
export const trialDay = (d: Date | string | number) => DATE.format(new Date(d));

/** The window's sentence before Confirm (and the toast after). */
export function adminTrialSummary(i: {
  mode: AdminTrialMode;
  company: string;
  planName: string;
  until: Date | string;
  target?: AdminTrialTarget | null;
  /** A card is on file (a Stripe trial's first charge happens by itself). */
  card?: boolean | null;
}): string {
  const day = trialDay(i.until);
  const who = i.company.trim() || "The company";
  if (i.mode === "start") return `${who} gets ${i.planName} until ${day}. No card on file — access ends on that date unless they subscribe.`;
  if (i.target === "admin") return `The admin trial for ${who} now ends ${day}. No card on file — access ends on that date unless they subscribe.`;
  if (i.target === "local") return `Trial for ${who} now ends ${day}. There is no Stripe subscription — only the date here moves.`;
  return i.card === false
    ? `Trial for ${who} now ends ${day}. No card on file — access ends on that date unless they add one.`
    : `Trial for ${who} now ends ${day}. First charge moves to that date.`;
}

/** The table's tag on an account whose admin trial is running. */
export function adminTrialTag(endsAt: Date | string): string {
  return `Admin trial · ends ${trialDay(endsAt)}`;
}

/** An activity row of the journal (PLAN_CHANGE with meta.mode `admin-trial-*`). */
export const ADMIN_TRIAL_META_MODES = ["admin-trial-start", "admin-trial-extend"] as const;
