// THE SIGN-UP'S CHANGES, DATED (owner, 2026-12-07) — pure, one list.
//
// Admin → Trial watch draws each of these as a vertical line on its chart and as a row in its feed, so the sign-ups
// before a change can be compared with the ones after it. TO ADD ONE: append an entry — nothing else reads a date.
//
//   at      the moment the change went LIVE: the "ready" time of the first production deployment (Vercel) that holds
//           the commit. Not the commit's own time — a commit waits for its push and its build (the password form's
//           removal waited a day).   vercel api "/v6/deployments?projectId=…&target=production&since=…&until=…"
//           → the first READY one whose commit has `hash` as an ancestor (git merge-base --is-ancestor).
//   commit  the commit's own time, from git (git log -1 --date=iso-strict --format=%cd <hash>).
//   hash    the commit on origin/main.
//
// Never write a date from memory: both come from git and Vercel.

export type SignupMark = {
  /** Live on production (ISO, UTC). */
  at: string;
  /** The commit's time (ISO, as git has it). */
  commit: string;
  hash: string;
  /** Four words at most: the line's label. */
  title: string;
  /** One sentence: what a person signing up met differently from that moment. */
  what: string;
};

export const SIGNUP_MARKS: readonly SignupMark[] = [
  { at: "2026-11-12T00:36:46Z", commit: "2026-11-11T16:17:38-08:00", hash: "f67ba5e9", title: "$1 card check", what: "Back from Stripe the saved card is asked for a $1 hold; a card the bank refuses makes no account." },
  { at: "2026-11-12T23:03:38Z", commit: "2026-11-12T14:37:36-08:00", hash: "558b6474", title: "Plan builder", what: "The plan builder (a size and its tools) on the landing, /pricing and the sign-up's plan step." },
  { at: "2026-11-13T03:23:05Z", commit: "2026-11-12T17:47:10-08:00", hash: "813d145a", title: "Sign-up by SMS", what: "Step 1 takes an email or a US mobile; a sign-up by text gives its email to Stripe and proves it by a code in the app." },
  { at: "2026-11-15T20:37:06Z", commit: "2026-11-15T12:19:42-08:00", hash: "517b321b", title: "Deck hero, new", what: "Deck landing: the new headline and line, the blue trial button, the bare film." },
  { at: "2026-11-17T00:17:43Z", commit: "2026-11-16T16:02:32-08:00", hash: "5279cf6a", title: "Deck hero, old again", what: "Deck landing: the hero went back to the previous one." },
  { at: "2026-11-17T00:17:43Z", commit: "2026-11-15T15:40:24-08:00", hash: "7759d398", title: "No password form", what: "The sign-up form with a password is gone: /auth/register is always an email code, an SMS code or Google." },
  { at: "2026-11-18T01:51:15Z", commit: "2026-11-17T17:28:08-08:00", hash: "667c928b", title: "Deck hero, new again", what: "Deck landing: the new hero returned and stayed." },
  { at: "2026-11-19T16:24:44Z", commit: "2026-11-18T16:34:09-08:00", hash: "027358d5", title: "Company name on step 1", what: "Step 1 asks the company name instead of the person's; \"Your name\" is asked in the app at the first open." },
  { at: "2026-11-19T21:24:19Z", commit: "2026-11-19T12:41:08-08:00", hash: "359143d1", title: "Complimentary plan", what: "/thanksgiving: the Complimentary plan — free for two years, no card." },
  { at: "2026-11-22T01:59:34Z", commit: "2026-11-21T16:38:54-08:00", hash: "05a66ac4", title: "Phone sheet: whole form", what: "On a phone the sign-up sheet shows the Company name box at rest — the whole form, as on a desk." },
  { at: "2026-11-30T22:43:41Z", commit: "2026-11-30T12:40:21-08:00", hash: "9522be7b", title: "Cookie strip: every country", what: "The cookie strip opens for every visitor, the US included; the Meta Pixel runs only after \"Accept all\"." },
  { at: "2026-12-02T03:16:35Z", commit: "2026-12-01T19:05:26-08:00", hash: "ce0643c8", title: "Cookie strip above the button", what: "On a landing the cookie strip stands above the trial button instead of over the header." },
  { at: "2026-12-02T23:14:52Z", commit: "2026-12-02T14:44:57-08:00", hash: "37840fe1", title: "Addresses that do not exist", what: "An address whose letter came back gets only codes and resets; its owner is told in the app and can fix it." },
  { at: "2026-12-03T02:46:54Z", commit: "2026-12-02T16:13:04-08:00", hash: "fab70c91", title: "Email confirmed after Stripe", what: "After Stripe the app's first screen asks for a code sent to the email — \"Finish setting up your company\", which cannot be closed." },
  { at: "2026-12-03T02:46:54Z", commit: "2026-12-02T18:39:21-08:00", hash: "8f16494c", title: "Cookie strip: EU only again", what: "The cookie strip is back to EU / EEA / UK / Switzerland; everywhere else the Pixel runs at once." },
  { at: "2026-12-04T20:59:34Z", commit: "2026-12-04T12:07:56-08:00", hash: "29676c2e", title: "Instagram / Facebook browser", what: "On an iPhone inside Instagram or Facebook the landing's film no longer resizes on scroll and the sign-up sheet stays above the keyboard." },
];

/** Oldest first. */
export function signupMarks(): SignupMark[] {
  return [...SIGNUP_MARKS].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The marks that went live in [from, to), oldest first. */
export function signupMarksBetween(from: string | Date, to: string | Date): SignupMark[] {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  return signupMarks().filter((m) => {
    const t = Date.parse(m.at);
    return t >= a && t < b;
  });
}
