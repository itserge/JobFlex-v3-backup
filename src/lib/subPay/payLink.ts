// THE SUB'S OWN "PAY NOW" LINK — the pure rules (2026-11-20 — owner: "subcontractor will send me an invoice, for
// example, from QuickBooks, with the button Pay Now. Can I just put my card info and pay it? Just right from JobFlex
// from their invoice?"). A sub's invoice often carries its own way to pay it: the "Review and pay" button of a
// QuickBooks email, a Stripe or Square invoice's link, a PayPal request. The card is typed on THAT page — no app can
// type a card into QuickBooks for someone, and those pages refuse to be shown inside another site — so JobFlex keeps
// the link on the invoice and the pay box opens it in one click; back here one tap marks the invoice paid.
//
// WHERE THE LINK COMES FROM. Found by JobFlex in the invoice's email (the button's own address, with its words) or in
// its PDF (a link on the page, or an address printed on it) — but ONLY on a payment site JobFlex knows (PAY_SITES):
// an invoice is a stranger's document, and a link out of it leads to a page where a card is typed. Or pasted by the
// office (right-click the button in their email → Copy link address): any https address, said plainly when it is not
// a site JobFlex knows. The database half is ./payLinkServer.

/** The payment and invoicing sites a link is trusted to be found on, by the end of the host's name. */
export const PAY_SITES: ReadonlyArray<{ name: string; hosts: readonly string[] }> = [
  { name: "QuickBooks", hosts: ["intuit.com", "quickbooks.com"] },
  { name: "Stripe", hosts: ["stripe.com"] },
  { name: "Square", hosts: ["squareup.com", "square.link", "square.site"] },
  { name: "PayPal", hosts: ["paypal.com", "paypal.me", "py.pl"] },
  { name: "Venmo", hosts: ["venmo.com"] },
  { name: "Cash App", hosts: ["cash.app"] },
  { name: "Melio", hosts: ["melio.com", "meliopayments.com"] },
  { name: "BILL", hosts: ["bill.com"] },
  { name: "FreshBooks", hosts: ["freshbooks.com"] },
  { name: "Wave", hosts: ["waveapps.com"] },
  { name: "Xero", hosts: ["xero.com"] },
  { name: "Zoho", hosts: ["zoho.com", "zohosecurepay.com"] },
  { name: "Jobber", hosts: ["getjobber.com", "jobber.com"] },
  { name: "Housecall Pro", hosts: ["housecallpro.com"] },
  { name: "Joist", hosts: ["joist.com", "joistapp.com"] },
  { name: "Invoice2go", hosts: ["invoice2go.com", "2go.com"] },
  { name: "Invoice Simple", hosts: ["invoicesimple.com"] },
  { name: "ServiceTitan", hosts: ["servicetitan.com"] },
  { name: "Buildertrend", hosts: ["buildertrend.net", "buildertrend.com"] },
  { name: "Clover", hosts: ["clover.com"] },
  { name: "JobFlex", hosts: ["jobflex.app"] },
];

/** The payment site a host belongs to ("connect.intuit.com" → QuickBooks); null for a site JobFlex does not know. */
export function paySiteOf(host: string): string | null {
  const h = host.toLowerCase().replace(/\.$/, "");
  for (const s of PAY_SITES) if (s.hosts.some((d) => h === d || h.endsWith(`.${d}`))) return s.name;
  return null;
}

export type PayLink = { url: string; host: string; site: string | null; known: boolean };
/** A link JobFlex found. `pays`: its own words said so ("Review and pay", "Pay now", "Pay online: …"). Without them
 *  it is the invoice's page — a QuickBooks "View invoice" opens the same page whether the sub takes cards there or
 *  not — and the pay box says "if it has a Pay button" instead of promising one. */
export type FoundPayLink = PayLink & { pays: boolean };

const ENTITIES: Record<string, string> = { "&amp;": "&", "&#38;": "&", "&#x26;": "&", "&quot;": '"', "&#34;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
const unescapeHtml = (s: string) => s.replace(/&(amp|quot|lt|gt|#38|#x26|#34|#39);/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);

/** A link wrapped by a mail filter, unwrapped: Outlook's Safe Links, Google's redirect, Proofpoint's urldefense v3. */
function unwrapped(u: URL): string {
  const host = u.hostname.toLowerCase();
  if (host.endsWith("safelinks.protection.outlook.com")) return u.searchParams.get("url") ?? u.toString();
  if ((host === "www.google.com" || host === "google.com") && u.pathname === "/url") return u.searchParams.get("q") ?? u.searchParams.get("url") ?? u.toString();
  if (host === "urldefense.com" || host.endsWith(".urldefense.com")) {
    const m = /\/v3\/__(.+?)__;/.exec(u.pathname + u.search);
    if (m) return m[1];
  }
  return u.toString();
}

/** An address fit to keep and open for a payment: https only, a named host (no number, no localhost), nobody's
 *  password in it, 2,000 characters at most; a mail filter's wrapper taken off. Null otherwise. */
export function cleanPayUrl(raw: string | null | undefined): string | null {
  let s = unescapeHtml((raw ?? "").trim());
  for (let i = 0; i < 2; i++) {
    if (!s || s.length > 4000 || !/^https:\/\//i.test(s)) return null;
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    const inner = unwrapped(u);
    if (inner === u.toString()) {
      const host = u.hostname.toLowerCase();
      if (u.username || u.password) return null;
      if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || host === "localhost" || host.endsWith(".local")) return null;
      const out = u.toString();
      return out.length <= 2000 ? out : null;
    }
    s = inner;
  }
  return null;
}

/** A link as the pay box shows it: its host, the payment site it is on, whether JobFlex knows that site. */
export function describePayLink(raw: string | null | undefined): PayLink | null {
  const url = cleanPayUrl(raw);
  if (!url) return null;
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const site = paySiteOf(host);
  return { url, host, site, known: site !== null };
}

export type LinkSeen = { url: string; words?: string };

/** The links of an email's HTML, each with the words (or the picture's caption) it wears; 300 at most. */
export function linksInHtml(html: string | null | undefined): LinkSeen[] {
  const out: LinkSeen[] = [];
  if (!html) return out;
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 300) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    const url = href ? (href[1] ?? href[2] ?? href[3] ?? "") : "";
    if (!url) continue;
    const label = /\b(?:title|aria-label)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]);
    const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[2]);
    const inner = m[2].replace(/<[^>]+>/g, " ");
    const words = unescapeHtml([inner, alt?.[1] ?? alt?.[2] ?? "", label?.[1] ?? label?.[2] ?? ""].join(" ")).replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    out.push({ url: unescapeHtml(url), words });
  }
  return out;
}

/** The https addresses printed in a text (a PDF's words, a letter's plain part), each with the words right before it
 *  on its line — forty characters: "Pay online: https://…", "Review and pay <https://…>"; 200 at most. */
export function linksInText(text: string | null | undefined): LinkSeen[] {
  const out: LinkSeen[] = [];
  const t = text ?? "";
  const re = /https:\/\/[^\s<>"'`)\]}]+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) && out.length < 200) {
    const before = t.slice(Math.max(0, m.index - 40), m.index);
    const words = before.slice(before.lastIndexOf("\n") + 1).replace(/[<(\[]+\s*$/, "").replace(/\s+/g, " ").trim();
    out.push({ url: m[0].replace(/[.,;:!?]+$/, ""), ...(words ? { words } : {}) });
  }
  return out;
}

const NOT_A_PAY_PAGE = /(^|[/._-])(privacy|terms|legal|security|unsubscribe|preferences|help|support|learn|about|sign-?up|log-?in|sign-?in|careers|blog|pricing|features|download|contact|community|resources|press|trust|status)([/._?-]|$)/i;
const STATIC_FILE = /\.(png|jpe?g|gif|svg|ico|css|js|woff2?|webp)(\?|$)/i;
/** Words that promise a payment on the other side of a link. */
const SAYS_PAY = /\bpay\b|\bmake a payment\b/i;

function scoreOf(link: PayLink, words: string): { score: number; pays: boolean } {
  const u = new URL(link.url);
  const path = `${u.pathname}${u.search}`;
  if (STATIC_FILE.test(u.pathname) || NOT_A_PAY_PAGE.test(u.pathname)) return { score: -1, pays: false };
  // A site's front door is not an invoice's pay page.
  if ((u.pathname === "/" || u.pathname === "") && !u.search && !u.hash) return { score: -1, pays: false };
  const pays = SAYS_PAY.test(words);
  let n = 0;
  if (pays) n += 6;
  else if (/\b(view|review|open|see)\b/i.test(words) && /\b(invoice|bill|statement)\b/i.test(words)) n += 3;
  if (/pay|invoice|checkout|portal|commerce|\/i\/|\/p\/|\/inv|billing/i.test(path)) n += 3;
  if (/^(connect|invoice|invoices|pay|checkout|buy|clienthub|app)\./i.test(u.hostname)) n += 2;
  if (/[A-Za-z0-9_-]{16,}/.test(path)) n += 1;
  return { score: n, pays };
}

/** Of the links a sub's invoice carries (its email's, its PDF's), the one that pays it: on a payment site JobFlex
 *  knows, never a site's front door or its help and legal pages, the one whose words and address say "pay" loudest —
 *  the first of equals. Null when none is clearly it: better no button than a wrong one under a card. `pays` says
 *  whether the link's own words promised a payment (FoundPayLink). */
export function payLinkOf(seen: ReadonlyArray<LinkSeen>): FoundPayLink | null {
  let best: { link: FoundPayLink; score: number } | null = null;
  const at = new Map<string, number>();
  for (const s of seen) {
    const link = describePayLink(s.url);
    if (!link || !link.known) continue;
    const { score, pays } = scoreOf(link, s.words ?? "");
    // The same address seen twice (the button, and the address printed under it): its loudest words count.
    if ((at.get(link.url) ?? -Infinity) >= score) continue;
    at.set(link.url, score);
    if (score >= 3 && (!best || score > best.score || best.link.url === link.url)) best = { link: { ...link, pays }, score };
  }
  return best?.link ?? null;
}

/** A letter that reads as an invoice: its subject says so, or its words state an amount due. Guards the "no file,
 *  but a pay link" rule — a thank-you note whose signature carries "Pay online" is not an invoice. */
export function readsAsInvoice(subject: string | null | undefined, words: string | null | undefined): boolean {
  return /\b(invoice|payment request|request for payment)\b/i.test(subject ?? "") || amountDueIn(words) !== null;
}

/** The amount a letter states as due: "Balance due $1,234.00", "Amount due: $500" — else the one dollar figure with
 *  cents the whole letter names; null when it names none, or several (a person then reads it). */
export function amountDueIn(text: string | null | undefined): number | null {
  const t = text ?? "";
  const num = (s: string) => Number(s.replace(/,/g, ""));
  const due = /(?:amount|balance|total)\s+due[^$\d]{0,40}\$\s?(\d[\d,]*(?:\.\d{1,2})?)/i.exec(t);
  if (due && num(due[1]) > 0) return Math.round(num(due[1]) * 100) / 100;
  const all = [...new Set((t.match(/\$\s?\d[\d,]*\.\d{2}\b/g) ?? []).map((x) => num(x.replace(/^\$\s?/, ""))))].filter((n) => n > 0);
  return all.length === 1 ? all[0] : null;
}

/** The pay box's lines for a link. `pays: false` — a link JobFlex found whose words did not promise a payment (a
 *  "View invoice", an address printed on a PDF): the invoice's page, with "if it has a Pay button". JobFlex knows the
 *  SITE, never who is paid on that page — a forged invoice can carry a real QuickBooks link — so the words promise
 *  nothing about where the money lands and ask for the one check that settles it: the name on the page. */
export function payLinkWords(sub: string, link: PayLink & { pays?: boolean }): { tag: string; words: string; button: string } {
  if (link.known && link.pays === false) {
    return {
      tag: link.site ?? "their page",
      words: `Their invoice is online at ${link.host} (${link.site}). If it has a Pay button, you type your card there and pay ${sub} directly. Check that the page names them before you pay, then come back here and mark it paid.`,
      button: `Open their ${link.site} invoice page`,
    };
  }
  if (link.known) {
    return {
      tag: link.site ?? "their page",
      words: `Their invoice has its own Pay button. It opens ${link.host} (${link.site}) — you type your card there and pay ${sub} directly. Check that the page names them before you pay, then come back here and mark it paid.`,
      button: `Open their ${link.site} pay page`,
    };
  }
  return {
    tag: "check the address",
    words: `This link opens ${link.host} — not a payment site JobFlex knows. Check that it is really ${sub}'s before you type a card there.`,
    button: `Open ${link.host}`,
  };
}

/** The invoice list's mark for a link: "has a Pay button (QuickBooks)" — or "online at QuickBooks" when its words
 *  did not promise one. */
export function payLinkMark(link: PayLink & { pays?: boolean }): string {
  if (link.known && link.pays === false) return `online at ${link.site}`;
  return `has a Pay button${link.site ? ` (${link.site})` : ""}`;
}
