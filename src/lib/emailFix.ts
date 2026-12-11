import "server-only";
// CONFIRM YOUR EMAIL / "WE CAN'T DELIVER EMAIL TO YOUR ADDRESS" (2026-12-02; owner's rule the same day) — what the
// dashboard shows the signed-in person about their own address:
//
//   · mandatory — the address is not confirmed (lib/emailConfirm): the window "Finish setting up your company"
//                 (components/v3/email-ribbon EmailConfirmSheet) on every page, until a six-digit code sent to it — or
//                 to the corrected address typed in the window — is typed back (actions/emailFix). It also asks the
//                 owner's own name while it is due (lib/ownerName), with the company name, as the short form did;
//   · ribbon    — no code is owed (confirmed, or an account made before lib/emailConfirm EMAIL_CONFIRM_SINCE) but a letter to it came back (lib/mailBounce: it does not exist any more):
//                 "We can't deliver email to your address", and its button opens the same window, closable.
//
//   · phone     — the owner's mobile phone is owed (lib/phoneConfirm, owner 2026-12-10): the same mandatory window adds
//                 the step "Your mobile phone" after the email's code (askPhone), or is that step alone ("phone") once the
//                 address is confirmed (Google, an email confirmed before); a code to the phone ends it (actions/phoneConfirm).
//
// Not drawn while a sign-up by text owes its own screen (lib/phoneSetup "phone" — that screen proves the address with a
// code too), for a stand-in address or for the admin console's own login.
import { db } from "@/lib/db";
import { readMailBounce } from "@/lib/mailBounce";
import { bounceWords } from "@/lib/mailBounceShared";
import { emailUnconfirmed } from "@/lib/emailConfirm";
import { ownerNameDue } from "@/lib/ownerName";
import { phoneDue } from "@/lib/phoneConfirm";

export interface EmailFixView {
  /** "unconfirmed": nobody has typed back a code from it; "bounced": letters to it come back; "change": Settings;
   *  "phone": the address is fine and only the owner's mobile phone is owed (lib/phoneConfirm). */
  state: "bounced" | "unconfirmed" | "change" | "phone";
  email: string;
  /** The report's code ("5.1.1") and when it came, for "bounced". */
  code: string | null;
  at: string | null;
  /** "Address does not exist" / "Email domain does not exist". */
  label: string | null;
  /** The window cannot be closed: the address is not confirmed. */
  mandatory: boolean;
  /** Opened by itself when the dashboard loads (a bounced address — closable; the ribbon stays to open it again). */
  autoOpen?: boolean;
  /** "Your name" asked too (the owner's, while it is due — lib/ownerName). */
  askName?: boolean;
  /** The company name to correct beside it (the owner's), or null: no company field. */
  companyName?: string | null;
  /** The step "Your mobile phone" follows the email's code (lib/phoneConfirm phoneDue). */
  askPhone?: boolean;
}

export async function emailFixView(userId: string, opts: { setupOwed?: boolean; owner?: boolean; organizationId?: string | null } = {}): Promise<EmailFixView | null> {
  if (opts.setupOwed) return null;
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email || /@(platform\.jobflex\.local|unproven\.jobflex\.invalid)$/i.test(user.email)) return null;
  const [bounce, unconfirmed, askPhone] = await Promise.all([
    readMailBounce(user.email).catch(() => null),
    emailUnconfirmed(userId).catch(() => null),
    phoneDue(userId).catch(() => false),
  ]);
  if (!bounce && !unconfirmed && !askPhone) return null;
  const base = { email: user.email, code: bounce?.code || null, at: bounce?.at || null, label: bounce ? bounceWords(bounce) : null };
  // The address is fine and only the phone is owed: the window is that one step, and cannot be closed (owner, 2026-12-10).
  if (!unconfirmed && askPhone) return { ...base, state: "phone", mandatory: true, askPhone: true };
  // A bounced address of an account that need not confirm (made before the boundary, lib/emailConfirm, or confirmed):
  // the window opens by itself, closable, and the ribbon stays (owner, 2026-12-02).
  if (!unconfirmed) return { ...base, state: "bounced", mandatory: false, autoOpen: true };
  const askName = Boolean(opts.owner) && (await ownerNameDue(userId).catch(() => false));
  const org = askName && opts.organizationId ? await db.organization.findUnique({ where: { id: opts.organizationId }, select: { name: true } }) : null;
  return { ...base, state: bounce ? "bounced" : "unconfirmed", mandatory: true, askName, companyName: askName ? (org?.name ?? "") : null, askPhone };
}
