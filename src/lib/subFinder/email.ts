// A SUBCONTRACTOR'S EMAIL, READ OFF THEIR OWN WEBSITE (2026-11-18 — owner, with a request sheet where both found subs
// read "no email — you text them the link": "the finder is getting the contractors with their phone numbers, but
// there is no emails … each contractor who advertises himself on Google or a website, they have their email … add
// it."). Pure: finding the addresses in a page, choosing the one to write to, the pages worth a second look.
//
// Why there was none: Google's listings and the state's contractor register carry a phone and a website and NO
// email — it is not a field they have. The email is on the contractor's own site: a "mailto:" link, an address in
// the footer, the contact page. So the site is read (lib/subFinder/emailServer) and what is found is weighed here:
//   · an address at the site's own domain beats a free-mail one, which beats one at some other domain;
//   · "info@", "office@", "estimates@" beat a person's name, which beats "careers@" or "billing@";
//   · never the web host's, the site builder's, a tracker's, "noreply", or a picture's file name that only looks
//     like an address ("logo@2x.png").
// Nothing is guessed: an address is kept only when it is printed on a page.

const ADDRESS = /[a-z0-9][a-z0-9._%+-]{0,62}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi;

/** The site builders, hosts, trackers and placeholders whose addresses sit in a page's code and are nobody's. */
const NOT_THEIRS = /(^|\.)(wix\.com|wixpress\.com|squarespace\.com|godaddy\.com|secureserver\.net|weebly\.com|wordpress\.(com|org)|sentry\.io|sentry-next\.wixpress\.com|example\.(com|org|net)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|mysite\.com|website\.com|company\.com|test\.com|sample\.com|schema\.org|w3\.org|google\.com|googlemail\.com|gstatic\.com|facebook\.com|instagram\.com|twitter\.com|cloudflare\.com|jsdelivr\.net|bootstrapcdn\.com|fontawesome\.com|shopify\.com|duda\.co|webflow\.io|hubspot\.com|mailchimp\.com|typekit\.net)$/i;
const NOBODY = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|webmaster|hostmaster|privacy|dmca|legal|unsubscribe|bounce|null|example|test|user|name|email|your-?name|your-?email|you|john\.?doe|jane\.?doe|firstname|username)$/i;
const FILE_END = /\.(png|jpe?g|gif|webp|svg|avif|ico|css|js|map|woff2?|ttf|eot|pdf|mp4|webm|json|xml)$/i;
const FREE_MAIL = /^(gmail\.com|yahoo\.com|ymail\.com|outlook\.com|hotmail\.com|live\.com|msn\.com|aol\.com|icloud\.com|me\.com|comcast\.net|protonmail\.com|proton\.me|att\.net|sbcglobal\.net|verizon\.net|frontier\.com|centurylink\.net|q\.com|msn\.com)$/i;
const FRONT_DESK = /^(info|office|contact|contactus|hello|estimates?|estimating|quotes?|bids?|sales|service|admin|team|mail|inquir(y|ies)|customerservice|support|scheduling|dispatch)$/i;
const BACK_ROOM = /^(careers?|jobs|hr|hiring|billing|accounting|accounts?(payable|receivable)?|ap|ar|invoices?|payroll|press|media|marketing|web|it|dev|security)$/i;

/** "www.Smith-Roofing.com" → "smith-roofing.com": the part an address would share with the site. Two labels, three
 *  for the country ones ("co.uk"). */
export function siteDomain(hostOrUrl: string | null | undefined): string | null {
  let host = (hostOrUrl ?? "").trim().toLowerCase();
  if (!host) return null;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) host = new URL(host).hostname;
    else if (host.includes("/")) host = new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  // A bare address has no domain an email could share.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  const tail = parts.slice(-2).join(".");
  return /^(co|com|net|org|gov|edu|ac)\.[a-z]{2}$/.test(tail) && parts.length >= 3 ? parts.slice(-3).join(".") : tail;
}

function entities(s: string): string {
  return s
    .replace(/&#(\d{2,5});/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]{2,4});/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ");
}

/** Cloudflare's "email protection": the address as hex, each byte XOR the first. */
function cfDecode(hex: string): string | null {
  if (!/^[0-9a-f]{6,}$/i.test(hex) || hex.length % 2) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return /@/.test(out) ? out : null;
}

const clean = (raw: string): string | null => {
  let e = raw.trim().toLowerCase().replace(/^mailto:/, "");
  try {
    e = decodeURIComponent(e);
  } catch {
    /* as it is */
  }
  e = e.split("?")[0].replace(/^[\s"'<>(\[]+|[\s"'<>)\].,;:!]+$/g, "");
  // A sentence's full stop, or "u003e"-style leftovers of escaped markup, glued to the start.
  e = e.replace(/^(u003e|u003c|x3e|x3c|%20)+/i, "");
  if (e.length > 100 || !/^[^@\s]+@[^@\s]+\.[a-z]{2,24}$/.test(e)) return null;
  return e;
};

/** Every address printed in a page's code: mail links, Cloudflare-protected ones, plain text, "name [at] site [dot]
 *  com". In the order found, each once. */
export function emailsIn(html: string): string[] {
  const found: string[] = [];
  const add = (raw: string | null | undefined) => {
    const e = raw ? clean(raw) : null;
    if (e && !found.includes(e)) found.push(e);
  };
  const page = entities(html.slice(0, 900_000));
  for (const m of page.matchAll(/mailto:([^"'\s<>]+)/gi)) add(m[1]);
  for (const m of page.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) add(cfDecode(m[1]));
  for (const m of page.matchAll(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi)) add(cfDecode(m[1]));
  // Words only, so an address split across tags is not glued to a neighbour's text.
  const words = page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  for (const m of words.matchAll(ADDRESS)) add(m[0]);
  for (const m of words.matchAll(/([a-z0-9][a-z0-9._%+-]{0,40})\s*(?:\[at\]|\(at\)|\{at\}|\sat\s)\s*([a-z0-9-]{1,40}(?:\s*(?:\[dot\]|\(dot\)|\{dot\}|\sdot\s|\.)\s*[a-z0-9-]{1,40}){1,3})/gi)) {
    add(`${m[1]}@${m[2].replace(/\s*(?:\[dot\]|\(dot\)|\{dot\}|\sdot\s)\s*/gi, ".").replace(/\s+/g, "")}`);
  }
  return found;
}

/** How good an address is for asking a price, 0 = not theirs at all. */
export function emailScore(email: string, site: string | null): number {
  const [local, domain] = email.toLowerCase().split("@");
  if (!local || !domain) return 0;
  if (FILE_END.test(domain) || FILE_END.test(email) || /^\d+x$/.test(domain.split(".")[0])) return 0;
  if (NOT_THEIRS.test(domain) || NOBODY.test(local) || local.length > 40) return 0;
  // A hash or a tracker's id, not a mailbox.
  if (/^[0-9a-f]{16,}$/.test(local) || /\d{6,}/.test(local)) return 0;
  const mine = site ? domain === site || domain.endsWith(`.${site}`) : false;
  let score = mine ? 60 : FREE_MAIL.test(domain) ? 40 : site ? 12 : 30;
  if (FRONT_DESK.test(local)) score += 20;
  else if (BACK_ROOM.test(local)) score -= 25;
  else score += 8;
  return Math.max(1, score);
}

/** The one to write to, or null. `site`: the contractor's own domain, when it is known. A free-mail address is
 *  theirs only when the page has no more than a few (a directory page lists dozens of strangers). */
export function pickEmail(candidates: readonly string[], site: string | null): string | null {
  const scored = candidates.map((e) => ({ e, s: emailScore(e, site) })).filter((x) => x.s > 0);
  if (!scored.length) return null;
  const own = scored.filter((x) => x.s >= 50);
  const pool = own.length ? own : scored.length <= 4 ? scored : [];
  // With the site known, an address at some OTHER company's domain is somebody else's (a supplier, the web designer).
  const fit = pool.filter((x) => !site || x.s >= 30);
  return fit.sort((a, b) => b.s - a.s)[0]?.e ?? null;
}

/** The site's own pages most likely to print the address: contact, about, a quote or estimate page. Up to three,
 *  on the same site only. */
export function contactLinks(html: string, pageUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const out: Array<{ url: string; rank: number }> = [];
  for (const m of html.slice(0, 900_000).matchAll(/<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
    const text = `${m[1]} ${m[2].replace(/<[^>]+>/g, " ")}`.toLowerCase();
    const rank = /contact|get[\s-]?in[\s-]?touch|reach[\s-]?us/.test(text) ? 0 : /estimate|quote|bid/.test(text) ? 1 : /about|our[\s-]?team|company/.test(text) ? 2 : -1;
    if (rank < 0 || /^(mailto:|tel:|sms:|javascript:)/i.test(m[1])) continue;
    try {
      const u = new URL(m[1], base);
      if (!/^https?:$/.test(u.protocol) || siteDomain(u.hostname) !== siteDomain(base.hostname)) continue;
      u.hash = "";
      const url = u.toString();
      if (url !== base.toString() && !out.some((x) => x.url === url) && !FILE_END.test(u.pathname)) out.push({ url, rank });
    } catch {
      /* not a link */
    }
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 3).map((x) => x.url);
}

/** A website as typed ("smithroofing.com", "http://…") as a URL to open, or null. */
export function siteUrl(website: string | null | undefined): string | null {
  const w = (website ?? "").trim();
  if (!w || /\s/.test(w)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(w) ? w : `https://${w}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    // A listing on somebody else's site is not the contractor's own website.
    if (/(^|\.)(facebook\.com|instagram\.com|yelp\.com|google\.com|linkedin\.com|nextdoor\.com|houzz\.com|angi\.com|homeadvisor\.com|thumbtack\.com|bbb\.org|yellowpages\.com)$/i.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export type FoundEmail = { email: string | null; from: "website" | "web" | null; source: string | null };
