// WHO A LETTER IS FROM, AND WHERE ITS ANSWER GOES (owner, 2026-11-22) — pure, one place.
//
// THE RULE. A person outside the team sees two JobFlex addresses: no-reply@ in the From of everything the app sends by
// itself, and support@ everywhere a person is meant to write. Never admin@, never a team member's own address, never
// the mailbox the app signs in as (app@).
//   · JobFlex's own letters (codes, receipts, trial and billing notices, welcome, digests, outreach …):
//     From "JobFlex <no-reply@jobflex.app>", Reply-To support@, the help line at the foot (withHelpLine);
//   · a company's letters to its clients, crew and subs that leave through us: the same address under the COMPANY's
//     name, Reply-To the company — no help line (the reply is not ours);
//   · a person of the team to a customer (an answer on a ticket, a letter from the admin console):
//     From "JobFlex Support <support@jobflex.app>", Reply-To the ticket's own address, else support@.
//
// THE SWITCH. The no-reply address is the one variable NO_REPLY_EMAIL; not set (or not an address), the mailbox the app
// has always sent from, app@jobflex.app. EMAIL_FROM / FROM_EMAIL are no longer read. Gmail keeps a From only when the
// address is a confirmed "Send mail as" of the box it signs in as (SMTP_USER); any other it replaces with the box's
// own, keeping the display name. What comes back to no-reply@ is read by /api/cron/support-mail (lib/supportMail).
//
// Not "server-only": lib/sdk/resend and scripts read it.

type Env = Record<string, string | undefined>;

/** The one address a person is given to write to. */
export const SUPPORT_EMAIL = "support@jobflex.app";
/** The address the owner set up for automatic letters — what NO_REPLY_EMAIL is set to on production. */
export const NO_REPLY_DEFAULT = "no-reply@jobflex.app";
/** Without NO_REPLY_EMAIL: the mailbox the app has always sent from. */
const MAILBOX = "app@jobflex.app";
const OUR_DOMAIN = "jobflex.app";

const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** The address in "Name <a@b>" or "a@b", lower case; "" when there is none. */
export function addressIn(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  const v = (s.match(/<([^<>]+)>\s*$/)?.[1] ?? s).trim().toLowerCase();
  return ADDRESS.test(v) ? v : "";
}

/** The address automatic letters leave from. */
export function noReplyAddress(env: Env = process.env): string {
  return addressIn(env.NO_REPLY_EMAIL) || MAILBOX;
}

/** A display name that cannot break the header: one line, and quoted when it holds anything but plain words. */
function displayName(name: string, fallback: string): string {
  const v = name.replace(/["<>\\\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 70).trim() || fallback;
  return /^[\p{L}\p{N} &'_+-]+$/u.test(v) ? v : `"${v}"`;
}

/** An automatic letter of JobFlex's. */
export function jobflexFrom(name = "JobFlex", env: Env = process.env): string {
  return `${displayName(name, "JobFlex")} <${noReplyAddress(env)}>`;
}

/** A person of the team to a customer: a ticket's answer, a letter written in the admin console. */
export function supportFrom(): string {
  return `JobFlex Support <${SUPPORT_EMAIL}>`;
}

/** A company's letter that leaves through us: the company's own name on our address. */
export function companyFrom(company: string | null | undefined, env: Env = process.env): string {
  return `${displayName(company ?? "", "Your contractor")} <${noReplyAddress(env)}>`;
}

/** A company's campaign: "Acme Roofing via JobFlex". */
export function campaignSender(company: string, env: Env = process.env): string {
  const name = company.replace(/["<>\\\r\n]/g, " ").trim().slice(0, 55).trim() || "Your contractor";
  return `${displayName(`${name} via JobFlex`, "JobFlex")} <${noReplyAddress(env)}>`;
}

/** Is this one of the addresses JobFlex itself sends from or reads (any of them, whatever is switched on)? */
export function isOurAddress(address: string | null | undefined, env: Env = process.env): boolean {
  const a = addressIn(address);
  return !!a && [noReplyAddress(env), NO_REPLY_DEFAULT, SUPPORT_EMAIL, MAILBOX, addressIn(env.IMAP_USER), addressIn(env.SMTP_USER)].includes(a);
}

/** Someone of the team: any address on our domain. */
export const isTeamDomain = (address: string | null | undefined): boolean => addressIn(address).endsWith(`@${OUR_DOMAIN}`);

/** Which of our two public addresses a letter was written to, if either. Support wins when both are named. */
export function doorOf(addresses: readonly string[], env: Env = process.env): "support" | "no-reply" | null {
  const all = addresses.map(addressIn);
  if (all.includes(SUPPORT_EMAIL)) return "support";
  const auto = noReplyAddress(env);
  return all.includes(NO_REPLY_DEFAULT) || (auto !== MAILBOX && all.includes(auto)) ? "no-reply" : null;
}

/** Words written to a customer by a machine (the support AI): any other address on our domain reads support@. */
export const onlySupportAddress = (text: string): string => text.replace(/\b[a-z0-9._+-]+@jobflex\.app\b/gi, SUPPORT_EMAIL);

// ── One letter ──────────────────────────────────────────────────────────────

/** A letter's From and Reply-To as they go out, and whether it carries the help line: only a letter of JobFlex's own
 *  whose answer reaches support. */
export function resolveSender(opts: { from?: string; replyTo?: string }, env: Env = process.env): { from: string; replyTo: string; help: boolean } {
  const from = opts.from?.trim() || jobflexFrom("JobFlex", env);
  const replyTo = opts.replyTo?.trim() || SUPPORT_EMAIL;
  const own = /^"?JobFlex( Team)?"?\s*</.test(from) && addressIn(from) === noReplyAddress(env);
  return { from, replyTo, help: own && addressIn(replyTo) === SUPPORT_EMAIL };
}

export const HELP_LINE = `Need help? Reply to this email or write to ${SUPPORT_EMAIL}`;
/** The one note a writer to no-reply@ gets (lib/support/emailTicket). */
export const ACK_WORDS = `We've passed your message to JobFlex support — we'll reply from ${SUPPORT_EMAIL}.`;
/** Where renderEmail's letters take the line (an HTML comment in their footer). */
export const HELP_SLOT = "<!--jf-help-->";

const MONO = "'JetBrains Mono','SF Mono',ui-monospace,Consolas,monospace";
const helpWords = `Need help? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}" style="color:#555555;text-decoration:underline;">${SUPPORT_EMAIL}</a>`;
const inFooter = `<div style="margin-top:9px;font-family:${MONO};font-size:11px;line-height:1.6;letter-spacing:.04em;color:#555555;">${helpWords}</div>`;
const onItsOwn = `<p style="max-width:560px;margin:24px auto 0;padding:12px 20px 20px;border-top:1px solid #e5e5e5;font:12px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#6a6a6a;">${helpWords}</p>`;

/** The help line put into a letter: in the footer of the house layout, else at its foot; in the text twin too. A
 *  letter that already says it is left as it is. */
export function withHelpLine(letter: { html: string; text?: string }): { html: string; text?: string } {
  let { html, text } = letter;
  if (!html.includes("Need help? Reply to this email")) {
    if (html.includes(HELP_SLOT)) html = html.replace(HELP_SLOT, () => inFooter);
    else if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, (m) => `${onItsOwn}\n${m}`);
    else html = `${html}\n${onItsOwn}`;
  }
  if (text && !text.includes(HELP_LINE)) text = `${text.trimEnd()}\n\n${HELP_LINE}`;
  return text === undefined ? { html } : { html, text };
}
