import "server-only";
// A SUBCONTRACTOR'S EMAIL — the looking (2026-11-18; what is found is weighed in ./email).
//
//   1. THEIR OWN WEBSITE — the home page, then up to three of its own pages that say contact / estimate / about
//      (and /contact, /contact-us when the home page links none). Read like a browser would, nothing more.
//   2. THE WEB (only when asked for the deep look, and the AI is on) — the model searches for the business's public
//      contact email and names the page it is printed on. Its answer is NOT taken on its word: the address is kept
//      only when it is at the contractor's own domain, or when that page is opened here and the address is on it.
//      A wrong address would send a stranger the project's details.
//   3. Kept for a month (SyncState "subEmail:<site or place>"), a miss for a week — the same sub is not looked up on
//      every search.
//
// OPENING A STRANGER'S URL FROM THE SERVER is done narrowly: http/https on the usual ports only; the name is
// resolved first and refused when it is a private, loopback, link-local or cloud-metadata address — again on every
// redirect; six seconds and 700 KB a page; text only. (In development one host can be let through for the stand's
// fake site: SUB_EMAIL_ALLOW_HOST.)
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { db } from "@/lib/db";
import { getOpenAI, isOpenAIEnabled, resolveOpenAIModel } from "@/lib/sdk/openai";
import { contactLinks, emailsIn, emailScore, pickEmail, siteDomain, siteUrl, type FoundEmail } from "./email";

const PAGE_BYTES = 700_000;
const PAGE_MS = 6_000;
const SCRIPT_BYTES = 3_000_000;
const SCRIPT_MS = 8_000;
const MAX_REDIRECTS = 4;

function privateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
function privateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return privateV4(ip);
  if (kind !== 6) return true;
  const v = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return privateV4(mapped[1]);
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff") || v.startsWith("::ffff:") || v.startsWith("64:ff9b:");
}

const devAllowed = (u: URL) => process.env.NODE_ENV !== "production" && !!process.env.SUB_EMAIL_ALLOW_HOST && u.host === process.env.SUB_EMAIL_ALLOW_HOST.trim();

/** May the server open this address at all? */
async function openable(u: URL): Promise<boolean> {
  if (devAllowed(u)) return true;
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return !privateAddress(host);
  try {
    // Three seconds: a name that will not resolve is not waited on.
    const all = await Promise.race([lookup(host, { all: true, verbatim: true }), new Promise<never>((_, no) => setTimeout(() => no(new Error("dns-timeout")), 3_000))]);
    return all.length > 0 && all.every((a) => !privateAddress(a.address));
  } catch {
    return false;
  }
}

/** One page's text, or null — never throws. Redirects are followed by hand so each hop is checked.
 *  `script` (2026-11-28, the AI desk reading a site drawn by JavaScript — lib/aiDesk/website appScripts): the site's
 *  own script file instead of a page — a JavaScript type is accepted, up to 3 MB, eight seconds. Same address checks. */
export async function pageText(url: string, opts?: { script?: boolean }): Promise<{ url: string; html: string } | null> {
  const bytes = opts?.script ? SCRIPT_BYTES : PAGE_BYTES;
  const types = opts?.script ? /javascript|ecmascript|text\/plain/i : /text\/html|application\/xhtml|text\/plain/i;
  let at: URL;
  try {
    at = new URL(url);
  } catch {
    return null;
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!(await openable(at))) return null;
    let res: Response;
    try {
      res = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(opts?.script ? SCRIPT_MS : PAGE_MS), cache: "no-store", headers: { "User-Agent": "Mozilla/5.0 (compatible; contact-page-reader/1.0)", Accept: opts?.script ? "application/javascript,text/javascript;q=0.9,*/*;q=0.5" : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en-US,en;q=0.8" } });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const to = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!to) return null;
      try {
        at = new URL(to, at);
      } catch {
        return null;
      }
      continue;
    }
    if (!res.ok || !types.test(res.headers.get("content-type") ?? (opts?.script ? "text/javascript" : "text/html"))) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    // Read to the ceiling and stop: a page that never ends is not waited for.
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let got = 0;
    try {
      while (got < bytes) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.byteLength;
      }
    } catch {
      /* what was read is used */
    } finally {
      await reader.cancel().catch(() => {});
    }
    return { url: at.toString(), html: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8").slice(0, bytes) };
  }
  return null;
}

/** The address printed on the contractor's own website, and the page it is on. */
export async function emailFromSite(website: string | null | undefined): Promise<FoundEmail> {
  const none: FoundEmail = { email: null, from: null, source: null };
  const start = siteUrl(website);
  if (!start) return none;
  const home = await pageText(start);
  if (!home) return none;
  const site = siteDomain(home.url);
  const onHome = pickEmail(emailsIn(home.html), site);
  if (onHome && emailScore(onHome, site) >= 50) return { email: onHome, from: "website", source: home.url };
  // The pages that usually print it; the two usual addresses when the home page links none.
  const linked = contactLinks(home.html, home.url);
  const guesses = linked.length ? linked : ["/contact", "/contact-us"].map((p) => new URL(p, home.url).toString());
  let best = onHome ? { email: onHome, source: home.url } : null;
  for (const url of guesses.slice(0, 3)) {
    const page = await pageText(url);
    if (!page) continue;
    const pick = pickEmail(emailsIn(page.html), site);
    if (!pick) continue;
    if (emailScore(pick, site) >= 50) return { email: pick, from: "website", source: page.url };
    if (!best || emailScore(pick, site) > emailScore(best.email, site)) best = { email: pick, source: page.url };
  }
  return best ? { email: best.email, from: "website", source: best.source } : none;
}

const WEB_SYSTEM =
  "You find the public contact email of a local construction contractor. Search the web. Answer ONLY with an address that is printed on a public page you found — the contractor's own website, their Facebook business page, the Better Business Bureau, a trade directory. Never build an address from a pattern, never guess, never give a marketplace's or a directory's own address. Reply with JSON only: {\"email\": \"name@site.com\", \"source\": \"https://the page it is printed on\"} — or {\"email\": null, \"source\": null} when you did not find one printed.";

/** The model's search, checked: kept only at the contractor's own domain, or when the named page really prints it. */
export async function emailFromWeb(input: { name: string; city: string | null; website: string | null }): Promise<FoundEmail> {
  const none: FoundEmail = { email: null, from: null, source: null };
  if (!isOpenAIEnabled() || !input.name.trim()) return none;
  try {
    const client = getOpenAI();
    const model = await resolveOpenAIModel();
    const ask = `The contractor: ${input.name.trim()}${input.city ? `, ${input.city}` : ""}.${input.website ? ` Their website: ${input.website}.` : ""} What is their public contact email?`;
    const tool = (type: "web_search" | "web_search_preview") => ({ type, search_context_size: "low" as const, user_location: { type: "approximate" as const, country: "US" } });
    let res;
    try {
      res = await client.responses.create({ model, tools: [tool("web_search")], instructions: WEB_SYSTEM, input: ask, max_output_tokens: 1200 });
    } catch (err) {
      if (!/web_search/.test(err instanceof Error ? err.message : "")) throw err;
      res = await client.responses.create({ model, tools: [tool("web_search_preview")], instructions: WEB_SYSTEM, input: ask, max_output_tokens: 1200 });
    }
    const text = (res.output_text ?? "").trim();
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a < 0 || b <= a) return none;
    const j = JSON.parse(text.slice(a, b + 1)) as { email?: unknown; source?: unknown };
    const email = typeof j.email === "string" ? (emailsIn(j.email)[0] ?? null) : null;
    const source = typeof j.source === "string" && /^https?:\/\//i.test(j.source) ? j.source : null;
    if (!email) return none;
    const site = siteDomain(input.website);
    if (emailScore(email, site) === 0) return none;
    // At their own domain: theirs. Anywhere else: only when the page the model named is opened here and prints it.
    if (site && emailScore(email, site) >= 50) return { email, from: "web", source: source ?? input.website };
    if (!source) return none;
    const page = await pageText(source);
    if (!page || !emailsIn(page.html).includes(email)) return none;
    return { email, from: "web", source: page.url };
  } catch (err) {
    console.warn("[sub-email] the web look failed:", err instanceof Error ? err.message : err);
    return none;
  }
}

// ── kept ─────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const keyFor = (input: { website: string | null; placeId: string | null; name: string; city: string | null }) => {
  const site = siteDomain(input.website);
  const id = site ?? (input.placeId ? `place:${input.placeId}` : `name:${`${input.name}|${input.city ?? ""}`.toLowerCase().replace(/[^a-z0-9|]+/g, "-").slice(0, 80)}`);
  return `subEmail:${id}`;
};

export type EmailAsk = { name: string; website: string | null; city: string | null; placeId: string | null };

/** One sub's email: what is kept, else their site, else — `deep` — the web. */
export async function findSubEmail(input: EmailAsk, opts: { deep: boolean }): Promise<FoundEmail> {
  const key = keyFor(input);
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true, updatedAt: true } }).catch(() => null);
  if (row) {
    try {
      const kept = JSON.parse(row.cursor) as FoundEmail & { deep?: boolean };
      const age = Date.now() - row.updatedAt.getTime();
      if (kept.email && age < 30 * DAY) return { email: kept.email, from: kept.from, source: kept.source };
      // A miss is believed for a week — unless this is the deep look and the miss was a shallow one.
      if (!kept.email && age < 7 * DAY && (!opts.deep || kept.deep)) return { email: null, from: null, source: null };
    } catch {
      /* looked up again */
    }
  }
  let found = await emailFromSite(input.website);
  if (!found.email && opts.deep) found = await emailFromWeb(input);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify({ ...found, deep: opts.deep }) }, update: { cursor: JSON.stringify({ ...found, deep: opts.deep }) } }).catch(() => null);
  return found;
}
