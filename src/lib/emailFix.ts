import "server-only";
// "WE CAN'T DELIVER EMAIL TO YOUR ADDRESS" (2026-12-02) — who sees the email ribbon over the dashboard, and why.
//
//   · "bounced"     — a letter to the account's address came back: it does not exist (lib/mailBounce). Nothing but a
//                     sign-in code or a password reset goes there any more, so receipts, trial and billing notices
//                     never reach the person — the ribbon says so and asks for the right address;
//   · "unconfirmed" — nobody proved the address (User.emailVerified empty): the short sign-up with a card sends no code
//                     (lib/accountClaim), and older ways in never set it. The ribbon asks for a code to confirm it.
//
// Either way "Fix email" opens the sheet (components/v3/email-ribbon): the right address, a six-digit code to it, and the
// account's address is that one, confirmed (actions/emailFix). Not drawn while "Finish setting up your company" is owed
// (that screen proves the address itself, lib/phoneSetup), for a stand-in address, or for the admin console's own login.
import { db } from "@/lib/db";
import { readMailBounce } from "@/lib/mailBounce";
import { bounceWords } from "@/lib/mailBounceShared";
import { isStandInEmail } from "@/lib/emailProof";

export interface EmailFixView {
  state: "bounced" | "unconfirmed";
  email: string;
  /** The report's code ("5.1.1") and when it came, for "bounced". */
  code: string | null;
  at: string | null;
  /** "Address does not exist" / "Email domain does not exist". */
  label: string | null;
}

export async function emailFixView(userId: string, opts: { setupOwed?: boolean } = {}): Promise<EmailFixView | null> {
  if (opts.setupOwed) return null;
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } });
  if (!user?.email || isStandInEmail(user.email) || /@platform\.jobflex\.local$/i.test(user.email)) return null;
  const bounce = await readMailBounce(user.email).catch(() => null);
  if (bounce) return { state: "bounced", email: user.email, code: bounce.code || null, at: bounce.at || null, label: bounceWords(bounce) };
  if (!user.emailVerified) return { state: "unconfirmed", email: user.email, code: null, at: null, label: null };
  return null;
}
