// IS THIS ACCOUNT'S ADDRESS CONFIRMED? (owner, 2026-12-02) — one answer for the dashboard's window and for the senders.
//
// The sign-up does not change: the company name and an email, straight on to Stripe, no code before the money. The
// address is confirmed AFTER, in the app: until a six-digit code sent to it is typed back ("Finish setting up your
// company", components/v3/email-ribbon EmailConfirmSheet → actions/emailFix), the address is unconfirmed and
//   · the window is shown on every dashboard page and cannot be closed (Sign out still works);
//   · letters go to it as to any other (owner's correction, 2026-12-02: trial, payment and receipt letters must reach
//     people who have not opened the app since); only once a letter to it comes back (lib/mailBounce) does nothing but a
//     code or a password reset go there.
//
// CONFIRMED = User.emailVerified is set — by a code (sign-up, sign-in, the window), Google, or an emailed link that was
// opened: a team invite or a crew invite (actions/team acceptInvite, actions/workers acceptWorkerInvite set it since
// 2026-12-02; for the ones accepted before, the accepted invite itself counts). The admin console's own login and a
// released stand-in (…@unproven.jobflex.invalid — it gets nothing at all) are not asked.
//
// No "server-only" import: stays importable from scripts and checks.

async function database() {
  return (await import("@/lib/db")).db;
}

const NOT_ASKED = /@(platform\.jobflex\.local|unproven\.jobflex\.invalid)$/i;

/** THE BOUNDARY (owner, 2026-12-02): every account created before this moment — the roll-out of the code window — counts
 *  as confirmed, paying, trialing, past due or not; the mandatory window is only for sign-ups after it. Prod data is not
 *  changed: the rule is this date. Kept in CLAUDE.md beside the rule; move it to the real deploy time if it differs. */
export const EMAIL_CONFIRM_SINCE = new Date("2026-12-03T01:00:00Z");
/** Made after the boundary: the window applies to this account. */
export const confirmAsked = (createdAt: Date | string | null | undefined): boolean => !!createdAt && new Date(createdAt).getTime() >= EMAIL_CONFIRM_SINCE.getTime();

/** Of these addresses (lower case), the ones that are an account's address not yet confirmed. */
export async function unconfirmedAmong(addresses: readonly string[]): Promise<Set<string>> {
  const emails = [...new Set(addresses.map((a) => a.trim().toLowerCase()).filter((a) => a.includes("@") && !NOT_ASKED.test(a)))];
  const out = new Set<string>();
  if (!emails.length) return out;
  const db = await database();
  const users = await db.user.findMany({
    where: { email: { in: emails }, emailVerified: null },
    select: { id: true, email: true, hashedPassword: true, workerProfile: { select: { id: true } } },
  });
  if (!users.length) return out;
  const invited = await db.invite.findMany({ where: { email: { in: users.map((u) => u.email) }, acceptedAt: { not: null } }, select: { email: true } });
  const viaInvite = new Set(invited.map((i) => i.email.toLowerCase()));
  for (const u of users) {
    const e = u.email.toLowerCase();
    // A crew member who set a password through the emailed invite link proved the inbox.
    if (viaInvite.has(e) || (u.workerProfile && u.hashedPassword)) continue;
    out.add(e);
  }
  return out;
}

/** This person's address still needs its code: an account made after EMAIL_CONFIRM_SINCE, not confirmed. */
export async function emailUnconfirmed(userId: string): Promise<{ email: string } | null> {
  const db = await database();
  const u = await db.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true, createdAt: true } });
  if (!u?.email || u.emailVerified || NOT_ASKED.test(u.email) || !confirmAsked(u.createdAt)) return null;
  return (await unconfirmedAmong([u.email])).size ? { email: u.email } : null;
}
