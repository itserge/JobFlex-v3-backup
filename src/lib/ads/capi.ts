import "server-only";
// META'S CONVERSIONS API — THE SERVER'S OWN COPY (2026-11-17, multi-account plan part 3; owner's brief §3: "Support
// Meta Conversions API … browser and server versions of the same event must use consistent event names and event IDs
// for deduplication … do not send duplicate purchases to multiple datasets").
//
// WHAT, WHEN, WHERE:
//   · CompleteRegistration (event id `cr-<org>`) and StartTrial (`st-<org>`): at the moment the browser's copy is due
//     (the dashboard layout, the same rules — lib/metaCompleteRegistration, lib/metaStartTrial), with the same id, so
//     Meta counts one;
//   · Purchase (`pu-<invoice>`): the company's FIRST paid plan invoice (api/webhooks/stripe invoice.paid), server
//     only — the browser has no moment for it. Renewals are not sent.
// Each goes ONCE per company (SyncState `capi:<event>:<org>`), to ONE Pixel — since 2026-11-18 the Pixel the company is
// bound to (SyncState `metaPixel:<orgId>`, lib/ads/visitorPixel — the same one its pages initialise and the browser
// sends to), with THAT account's key. The same rules as the browser's: a bound Pixel switched off / emptied / deleted
// in the panel → the default Pixel (logged `[metaPixel] fallback`); a company with no binding (signed up before) → its
// first ad's Pixel (Acquisition.pixelId), else the default. Sent only when that Pixel's account has server events on
// (AdAccount.capiEnabled, per account in Admin → Advertising → Meta accounts) and a key; otherwise quietly skipped.
// Never throws, never slows a page (callers use after()). The key never reaches a log (lib/ads/metaGraph).
//
// CONSENT: only with marketing consent (lib/consent — the cookie banner's rule; on by default outside the opt-in
// regions, off for a browser that sends Global Privacy Control). A person who refuses marketing later ("Essential
// only", "Do not sell or share") takes the kept copy's consent away too (withdrawCapiConsent, from api/consent), so
// the Purchase that Stripe brings is not sent either. What is sent: the owner's email hashed (SHA-256), the browser's _fbp / _fbc, IP and user agent, the
// company id hashed. The same, kept on Organization.metaSignupJson at the first event, lets the Purchase — which comes
// from Stripe, not a browser — carry it.
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { accessKeyFor } from "@/lib/ads/accounts";
import { livePixel, pixelMap } from "@/lib/ads/pixelMap";
import { orgPixel, requestPixel } from "@/lib/ads/visitorPixel";
import { isPixelId } from "@/lib/ads/pixelPick";
import { graphPost, MetaGraphError } from "@/lib/ads/metaGraph";
import { CONSENT_COOKIE, REGION_COOKIE, consentFromCookies } from "@/lib/consent";

export type CapiEventName = "CompleteRegistration" | "StartTrial" | "Purchase";

/** What a browser request knows about its visitor, read before the response (after() has no request). */
export interface CapiVisitor {
  marketing: boolean;
  fbp: string | null;
  fbc: string | null;
  ip: string | null;
  ua: string | null;
  url: string | null;
}

const sha = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");
const FBP = /^fb\.\d\.\d{10,16}\.\d{1,30}$/;
const FBC = /^fb\.\d\.\d{10,16}\.[\w-]{1,500}$/;

/** The visitor of the current request. Never throws; outside a request → no consent, nothing. */
export async function capiVisitor(path: string | null = null): Promise<CapiVisitor> {
  try {
    const jar = await cookies();
    const h = await headers();
    const consent = consentFromCookies(jar.get(CONSENT_COOKIE)?.value, jar.get(REGION_COOKIE)?.value, h.get("sec-gpc") === "1");
    const fbp = jar.get("_fbp")?.value ?? null;
    const fbc = jar.get("_fbc")?.value ?? null;
    const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || h.get("x-real-ip") || null;
    const host = h.get("host");
    return {
      marketing: consent.marketing, fbp: fbp && FBP.test(fbp) ? fbp : null, fbc: fbc && FBC.test(fbc) ? fbc : null,
      ip: ip && ip.length <= 64 ? ip : null, ua: (h.get("user-agent") ?? "").slice(0, 400) || null,
      url: host && path ? `https://${host}${path}` : null,
    };
  } catch {
    return { marketing: false, fbp: null, fbc: null, ip: null, ua: null, url: null };
  }
}

interface Stored { v: 2; marketing: boolean; fbp: string | null; fbc: string | null; ip: string | null; ua: string | null; emHash: string | null; at: string }

/** Marketing was refused in the owner's browser: what was kept for the Purchase loses its consent. Never throws. */
export async function withdrawCapiConsent(organizationId: string): Promise<void> {
  try {
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { metaSignupJson: true } });
    if (!org?.metaSignupJson) return;
    const kept = JSON.parse(org.metaSignupJson) as Stored;
    if (!kept || kept.v !== 2 || !kept.marketing) return;
    const next: Stored = { v: 2, marketing: false, fbp: null, fbc: null, ip: null, ua: null, emHash: null, at: new Date().toISOString() };
    await db.organization.update({ where: { id: organizationId }, data: { metaSignupJson: JSON.stringify(next) } });
  } catch {
    /* nothing kept, or unreadable: nothing to take back */
  }
}

/** The account (with its key) whose Pixel gets this company's server events, or why none does. */
export async function targetFor(organizationId: string): Promise<{ accountId: string; pixelId: string; key: string } | { skip: string }> {
  // The company's Pixel as its pages load it: bound (on → itself, off → the default), else its first ad's, else the default.
  let px = await orgPixel(organizationId);
  if (!px) {
    const acq = await db.acquisition.findUnique({ where: { organizationId }, select: { pixelId: true } }).catch(() => null);
    px = acq?.pixelId ? await livePixel(acq.pixelId, `company ${organizationId} (first ad)`) : (await pixelMap()).d;
  }
  return accountForPixel(px);
}

/** The account (with its key) that owns this Pixel and has it on the site (the first connected, when two share it). */
async function accountForPixel(px: string): Promise<{ accountId: string; pixelId: string; key: string } | { skip: string }> {
  const account = await db.adAccount.findFirst({ where: { pixelId: px, pixelEnabled: true }, orderBy: { createdAt: "asc" } });
  if (!account || !account.pixelId) return { skip: "no Pixel for this company" };
  if (!account.capiEnabled) return { skip: "server events are off for this account" };
  const key = accessKeyFor(account);
  if (!key) return { skip: "no access key" };
  return { accountId: account.id, pixelId: account.pixelId, key };
}

/** Once per company and event: true when this call claimed it. */
async function claim(event: CapiEventName, organizationId: string): Promise<boolean> {
  // Looked up first so an event already sent is a quiet "already", not a logged unique-key error; the create stays
  // the real guard when two requests meet.
  if (await db.syncState.findUnique({ where: { key: `capi:${event}:${organizationId}` }, select: { key: true } }).catch(() => null)) return false;
  try {
    await db.syncState.create({ data: { key: `capi:${event}:${organizationId}`, cursor: new Date().toISOString() } });
    return true;
  } catch {
    return false; // already sent (or being sent)
  }
}
async function release(event: CapiEventName, organizationId: string) {
  await db.syncState.deleteMany({ where: { key: `capi:${event}:${organizationId}` } }).catch(() => undefined);
}

async function note(accountId: string, event: string, error: string | null) {
  await db.adAccount.update({ where: { id: accountId }, data: { capiLastAt: new Date(), capiLastEvent: event, capiLastError: error } }).catch(() => undefined);
}

export interface CapiSend {
  event: CapiEventName;
  eventId: string;
  organizationId: string;
  /** The person's email (hashed before it leaves). */
  email?: string | null;
  /** From the browser's request; null for the Purchase (Stripe), which uses what was kept. */
  visitor?: CapiVisitor | null;
  custom?: Record<string, string | number | null>;
}

/** Send one event to the company's Pixel, once. Never throws. Returns what happened, for logs and checks. */
export async function sendCapiEvent(input: CapiSend): Promise<"sent" | "already" | "skipped" | "failed"> {
  try {
    const org = await db.organization.findUnique({ where: { id: input.organizationId }, select: { id: true, isInternal: true, metaSignupJson: true } });
    if (!org || org.isInternal) return "skipped";
    // What we know of the person: this request's, else what the first event kept.
    let kept: Stored | null = null;
    try { kept = org.metaSignupJson ? (JSON.parse(org.metaSignupJson) as Stored) : null; } catch { kept = null; }
    if (kept && kept.v !== 2) kept = null;
    const v = input.visitor ?? null;
    const marketing = v ? v.marketing : !!kept?.marketing;
    if (!marketing) return "skipped";
    const emHash = input.email ? sha(input.email) : kept?.emHash ?? null;
    const user = { fbp: v?.fbp ?? kept?.fbp ?? null, fbc: v?.fbc ?? kept?.fbc ?? null, ip: v?.ip ?? kept?.ip ?? null, ua: v?.ua ?? kept?.ua ?? null };
    // Keep it for the Purchase that Stripe will bring (the first time we have it).
    if (v && !kept) {
      const store: Stored = { v: 2, marketing: true, ...user, emHash, at: new Date().toISOString() };
      await db.organization.update({ where: { id: org.id }, data: { metaSignupJson: JSON.stringify(store) } }).catch(() => undefined);
    }
    const target = await targetFor(org.id);
    if ("skip" in target) return "skipped";
    if (!(await claim(input.event, org.id))) return "already";
    const userData: Record<string, unknown> = { external_id: [sha(org.id)] };
    if (emHash) userData.em = [emHash];
    if (user.fbp) userData.fbp = user.fbp;
    if (user.fbc) userData.fbc = user.fbc;
    if (user.ip) userData.client_ip_address = user.ip;
    if (user.ua) userData.client_user_agent = user.ua;
    const fromBrowser = !!v?.ua;
    const event: Record<string, unknown> = {
      event_name: input.event, event_time: Math.floor(Date.now() / 1000), event_id: input.eventId,
      action_source: fromBrowser ? "website" : "system_generated", user_data: userData,
      ...(fromBrowser && v?.url ? { event_source_url: v.url } : {}),
      ...(input.custom ? { custom_data: Object.fromEntries(Object.entries(input.custom).filter(([, x]) => x !== null && x !== undefined)) } : {}),
    };
    const form: Record<string, string> = { data: JSON.stringify([event]) };
    const testCode = process.env.META_CAPI_TEST_CODE?.trim();
    if (testCode && /^TEST\d{3,10}$/.test(testCode)) form.test_event_code = testCode;
    try {
      await graphPost(`${target.pixelId}/events`, form, target.key);
      await note(target.accountId, input.event, null);
      return "sent";
    } catch (e) {
      // Not sent: free the claim so the next due moment may try again; say why on the account.
      await release(input.event, org.id);
      await note(target.accountId, input.event, e instanceof MetaGraphError ? e.message : "Meta did not answer.");
      return "failed";
    }
  } catch (err) {
    console.warn("[capi] not sent:", err instanceof Error ? err.message.slice(0, 200) : err);
    return "failed";
  }
}

/** Stripe's invoice.paid → the company's first paid plan invoice as a Purchase. Never throws. */
export async function capiPurchaseForInvoice(invoice: { id?: string | null; amount_paid?: number | null; currency?: string | null; subscriptionId: string | null }): Promise<string> {
  try {
    const cents = invoice.amount_paid ?? 0;
    if (!invoice.id || cents <= 0 || !invoice.subscriptionId) return "skipped";
    const sub = await db.subscription.findFirst({ where: { externalSubId: invoice.subscriptionId }, select: { organizationId: true, plan: true } });
    if (!sub) return "skipped";
    return await sendCapiEvent({
      event: "Purchase", eventId: `pu-${invoice.id}`, organizationId: sub.organizationId, visitor: null,
      custom: { value: Math.round(cents) / 100, currency: (invoice.currency ?? "usd").toUpperCase(), content_name: sub.plan.toLowerCase() },
    });
  } catch {
    return "failed";
  }
}

/* A ROOF REPORT PACK, BOUGHT (2026-12-10, owner: "Результатом считается покупка репорта … когда они вводят данные,
   переходят к покупке, и осуществляют ее"): a Purchase to the buyer's Pixel. The buyer has no company, so the visitor
   (consent, Pixel, _fbp / _fbc, IP, user agent) is read at the "Buy" click and kept ON OUR SIDE by Checkout Session
   (SyncState `capi:rrv:<session>` — never in Stripe's metadata), and the Purchase goes from the server when the pack
   lands — once, from whichever door lands it (lib/roofReportShop/checkout). The browser's copy is sent from
   /roof-report/thanks (the buyer's own page is a key page with no Pixel, lib/keyPages) with the same event id — a hash
   of the session, never the session itself, which leads to the buyer's page. Same account rules as above: that
   Pixel's account with server events on and a key, else no server copy. */

const RRV = (sessionId: string) => `capi:rrv:${sessionId}`;
interface ReportVisitor { px: string; fbp: string | null; fbc: string | null; ip: string | null; ua: string | null; url: string | null }

/** The Purchase's event id for a report pack: the same in the browser and from the server. */
export const reportPurchaseEventId = (sessionId: string): string => `rr-${createHash("sha256").update(sessionId).digest("hex").slice(0, 32)}`;

/** The "Buy" request's visitor, or null without marketing consent. Read before the response. Never throws. */
export async function reportVisitor(path: string): Promise<ReportVisitor | null> {
  try {
    const v = await capiVisitor(path);
    if (!v.marketing) return null;
    const px = (await requestPixel()) ?? (await pixelMap()).d;
    return { px, fbp: v.fbp, fbc: v.fbc, ip: v.ip, ua: v.ua, url: v.url };
  } catch {
    return null;
  }
}

/** Keeps the visitor for the session's Purchase (and drops ones whose payment never came, after 2 days). Never throws. */
export async function keepReportVisitor(sessionId: string, v: ReportVisitor | null): Promise<void> {
  if (!v) return;
  try {
    const cursor = JSON.stringify(v);
    await db.syncState.upsert({ where: { key: RRV(sessionId) }, create: { key: RRV(sessionId), cursor }, update: { cursor } });
    await db.syncState.deleteMany({ where: { key: { startsWith: "capi:rrv:" }, updatedAt: { lt: new Date(Date.now() - 2 * 86_400_000) } } });
  } catch (err) {
    console.warn("[capi] report buyer not kept:", err instanceof Error ? err.message.slice(0, 200) : err);
  }
}

/** The pack's Purchase from the server, once per landed pack (the caller's guard). Never throws. */
export async function capiReportPurchase(session: { id: string; amount_total: number | null; currency: string | null; customer_email?: string | null; metadata: Record<string, string> | null }, live: boolean): Promise<string> {
  try {
    const row = await db.syncState.findUnique({ where: { key: RRV(session.id) }, select: { cursor: true } });
    if (!row) return "skipped"; // no consent at the click (or older than this rule)
    await db.syncState.deleteMany({ where: { key: RRV(session.id) } });
    const v = JSON.parse(row.cursor) as ReportVisitor;
    if (!isPixelId(v.px)) return "skipped";
    if (!live && !capiTestMoneyAllowed()) return "skipped";
    const cents = session.amount_total ?? 0;
    if (cents <= 0) return "skipped";
    const target = await accountForPixel(await livePixel(v.px, "report buyer"));
    if ("skip" in target) return "skipped";
    const userData: Record<string, unknown> = {};
    if (session.customer_email) userData.em = [sha(session.customer_email)];
    if (v.fbp && FBP.test(v.fbp)) userData.fbp = v.fbp;
    if (v.fbc && FBC.test(v.fbc)) userData.fbc = v.fbc;
    if (v.ip) userData.client_ip_address = v.ip;
    if (v.ua) userData.client_user_agent = v.ua;
    const event: Record<string, unknown> = {
      event_name: "Purchase", event_time: Math.floor(Date.now() / 1000), event_id: reportPurchaseEventId(session.id),
      action_source: "website", user_data: userData, ...(v.url ? { event_source_url: v.url } : {}),
      custom_data: { value: Math.round(cents) / 100, currency: (session.currency ?? "usd").toUpperCase(), content_name: "roof-report", content_type: "product", num_items: Number(session.metadata?.reports) || 1 },
    };
    const form: Record<string, string> = { data: JSON.stringify([event]) };
    const testCode = process.env.META_CAPI_TEST_CODE?.trim();
    if (testCode && /^TEST\d{3,10}$/.test(testCode)) form.test_event_code = testCode;
    try {
      await graphPost(`${target.pixelId}/events`, form, target.key);
      await note(target.accountId, "Purchase", null);
      return "sent";
    } catch (e) {
      await note(target.accountId, "Purchase", e instanceof MetaGraphError ? e.message : "Meta did not answer.");
      return "failed";
    }
  } catch (err) {
    console.warn("[capi] report purchase not sent:", err instanceof Error ? err.message.slice(0, 200) : err);
    return "failed";
  }
}

/** Test money (Stripe test mode) may be a Purchase only on a local stand that asks for it (META_PIXEL_STAND=1, never
 *  on Vercel) — so a test clock can check the first payment without any deployment ever counting a test invoice. */
export function capiTestMoneyAllowed(): boolean {
  return process.env.META_PIXEL_STAND === "1" && !process.env.VERCEL;
}
