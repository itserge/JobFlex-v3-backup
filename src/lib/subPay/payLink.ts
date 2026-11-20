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

/** The https addresses printed in a text (a PDF's words, a plain letter); 200 at most. */
export function linksInText(text: string | null | undefined): LinkSeen[] {
  const found = (text ?? "").match(/https:\/\/[^\s<>"'`)\]}]+/gi) ?? [];
  return found.slice(0, 200).map((u) => ({ url: u.replace(/[.,;:!?]+$/, "") }));
}

const NOT_A_PAY_PAGE = /(^|[/._-])(privacy|terms|legal|security|unsubscribe|preferences|help|support|learn|about|sign-?up|log-?in|sign-?in|careers|blog|pricing|features|download|contact|community|resources|press|trust|status)([/._?-]|$)/i;
const STATIC_FILE = /\.(png|jpe?g|gif|svg|ico|css|js|woff2?|webp)(\?|$)/i;

function scoreOf(link: PayLink, words: string): number {
  const u = new URL(link.url);
  const path = `${u.pathname}${u.search}`;
  if (STATIC_FILE.test(u.pathname) || NOT_A_PAY_PAGE.test(u.pathname)) return -1;
  // A site's front door is not an invoice's pay page.
  if ((u.pathname === "/" || u.pathname === "") && !u.search && !u.hash) return -1;
  let n = 0;
  if (/\bpay\b|\bpay (now|invoice|online|this|bill)|review (and|&) pay|view (and|&) pay|make a payment/i.test(words)) n += 6;
  else if (/\b(view|review|open|see)\b/i.test(words) && /\b(invoice|bill|statement)\b/i.test(words)) n += 3;
  if (/pay|invoice|checkout|portal|commerce|\/i\/|\/p\/|\/inv|billing/i.test(path)) n += 3;
  if (/^(connect|invoice|invoices|pay|checkout|buy|clienthub|app)\./i.test(u.hostname)) n += 2;
  if (/[A-Za-z0-9_-]{16,}/.test(path)) n += 1;
  return n;
}

/** Of the links a sub's invoice carries (its email's, its PDF's), the one that pays it: on a payment site JobFlex
 *  knows, never a site's front door or its help and legal pages, the one whose words and address say "pay" loudest —
 *  the first of equals. Null when none is clearly it: better no button than a wrong one under a card. */
export function payLinkOf(seen: ReadonlyArray<LinkSeen>): PayLink | null {
  let best: { link: PayLink; score: number } | null = null;
  const tried = new Set<string>();
  for (const s of seen) {
    const link = describePayLink(s.url);
    if (!link || !link.known || tried.has(link.url)) continue;
    tried.add(link.url);
    const score = scoreOf(link, s.words ?? "");
    if (score >= 3 && (!best || score > best.score)) best = { link, score };
  }
  return best?.link ?? null;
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

/** The pay box's lines for a link. */
export function payLinkWords(sub: string, link: PayLink): { tag: string; words: string; button: string } {
  if (link.known) {
    return {
      tag: link.site ?? "their page",
      words: `Their invoice has its own Pay button. It opens ${link.host} (${link.site}) — you type your card there and the money goes straight to ${sub}. Come back here and mark it paid.`,
      button: `Open their ${link.site} pay page`,
    };
  }
  return {
    tag: "check the address",
    words: `This link opens ${link.host} — not a payment site JobFlex knows. Check that it is really ${sub}'s before you type a card there.`,
    button: `Open ${link.host}`,
  };
}
