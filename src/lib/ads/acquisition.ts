import "server-only";
// THE FIRST AD, KEPT FOR GOOD (2026-11-17, multi-account plan part 2 — owner's brief §4: "A customer belongs to
// JobFlex as a platform user, but their original advertising acquisition source must remain permanently attributed
// to the product and campaign that first brought them to JobFlex, regardless of which JobFlex tools they
// subsequently use.").
//
// THREE THINGS KEPT APART (the brief's A / B / C):
//   A. where the company came from — Acquisition, one row, written once at signup (here);
//   B. what it uses — PageView / ActivityEvent and the tools' own rows (unchanged);
//   C. what it pays for and may open — Subscription and the plan (unchanged; never read or written here).
// Nothing in this file decides access, navigation or a plan.
//
// HOW THE ROW IS MADE (recordAcquisition, from completePendingSignup after the company exists; never throws, never
// blocks a signup):
//   1. the first ad the browser came from (`jf_ft`, read off the request when the signup was started and kept on the
//      pending record) → source "first-touch";
//   2. else the tags the signup carried (its utm_* / landing trade / tool — the last ad before signup, the only record
//      before 2026-11-17) → "signup-tags";
//   3. else "unknown". Never a guess.
// The product: the campaign's own (Meta's campaign id from the link, else the campaign's name matched to one read
// campaign — lib/ads/sync — then that campaign's product or its account's primary one), else the landing word
// (`?tool=` / `?industry=`, matched to a product's landing words), else none. The Pixel: the campaign's account's, else
// the product's account's.
//
// LATER ADS (AdInteraction): the last ad before signup when it was a different ad from the first, and any ad a
// signed-in member comes in through later (api/ad-touch). They never move the first.
// CORRECTIONS (correctAcquisition): platform admins only, one AcquisitionCorrection row per field changed, with the
// reason. Ordinary code has no other way to change an Acquisition.
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { landingWordOf, parseLandingKeys, productForLandingKey } from "@/lib/ads/shared";
import { FT_COOKIE, parseTouch, platformOf, sameAd, touchFromUrl, type Touch } from "@/lib/ads/touch";

/** The first-ad cookie on the current request, as its raw value (kept on the pending signup). Null outside a request. */
export async function firstTouchCookie(): Promise<string | null> {
  try {
    const raw = (await cookies()).get(FT_COOKIE)?.value ?? null;
    return parseTouch(raw) ? raw : null;
  } catch {
    return null;
  }
}

type Utm = Partial<Record<"utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "utm_term", string>>;

/** What a signup carries in (the pending record's own fields). */
export interface SignupCarry {
  firstTouch?: string | null;
  utm?: Utm | null;
  landingIndustry?: string | null;
  landingTool?: string | null;
  analytics?: { distinctId?: string } | null;
}

interface ProductRef { id: string; key: string; landingKeys: string[]; archived: boolean }
interface Resolved { productKey: string | null; adAccountExternalId: string | null; campaignExternalId: string | null; pixelId: string | null }

async function products(): Promise<ProductRef[]> {
  const rows = await db.adProduct.findMany({ select: { id: true, key: true, landingKeys: true, archivedAt: true } });
  return rows.map((p) => ({ id: p.id, key: p.key, landingKeys: parseLandingKeys(p.landingKeys), archived: !!p.archivedAt }));
}

/** The campaign (by Meta's id, else by its exact name when only one read campaign has it), its product and Pixel. */
async function resolve(t: { ids?: Touch["ids"]; utmCampaign?: string | null; word?: string | null }): Promise<Resolved> {
  const all = await products();
  const keyOf = (id: string | null | undefined) => (id ? all.find((p) => p.id === id)?.key ?? null : null);
  const campaignSelect = {
    externalId: true, productId: true,
    account: { select: { externalId: true, pixelId: true, products: { where: { primary: true }, select: { productId: true } } } },
  } as const;
  let camp = t.ids?.campaign ? await db.adCampaign.findFirst({ where: { externalId: t.ids.campaign }, select: campaignSelect }) : null;
  if (!camp && t.utmCampaign) {
    const named = await db.adCampaign.findMany({ where: { name: t.utmCampaign }, select: campaignSelect, take: 3 });
    if (named.length === 1) camp = named[0];
  }
  if (camp) {
    const productKey = keyOf(camp.productId) ?? keyOf(camp.account.products[0]?.productId);
    return { productKey, adAccountExternalId: camp.account.externalId, campaignExternalId: camp.externalId, pixelId: camp.account.pixelId };
  }
  const product = productForLandingKey(all, t.word);
  let pixelId: string | null = null;
  if (product) {
    const acc = await db.adAccount.findFirst({ where: { pixelId: { not: null }, products: { some: { productId: product.id, primary: true } } }, orderBy: { createdAt: "asc" }, select: { pixelId: true } });
    pixelId = acc?.pixelId ?? null;
  }
  return { productKey: product?.key ?? null, adAccountExternalId: null, campaignExternalId: t.ids?.campaign ?? null, pixelId };
}

const s = (v: string | null | undefined, n = 120) => (v && v.trim() ? v.trim().slice(0, n) : null);

/** The company's first ad, once. Never throws; returns what it wrote (or null). */
export async function recordAcquisition(organizationId: string, userId: string | null, carry: SignupCarry): Promise<{ source: string; productKey: string | null } | null> {
  try {
    if (await db.acquisition.findUnique({ where: { organizationId }, select: { id: true } })) return null;
    const ft = parseTouch(carry.firstTouch ?? null);
    const tags = carry.utm ?? {};
    const hasTags = !!(tags.utm_source || tags.utm_campaign || tags.utm_medium);
    const landingWord = landingWordOf(carry.landingTool) ?? landingWordOf(carry.landingIndustry);
    const visitorId = s(carry.analytics?.distinctId ?? null, 200);
    let row: Omit<Prisma.AcquisitionUncheckedCreateInput, "organizationId" | "userId" | "visitorId">;
    if (ft) {
      const r = await resolve({ ids: ft.ids, utmCampaign: ft.utm.utm_campaign ?? null, word: ft.word ?? landingWord });
      row = {
        source: "first-touch", ...r, adsetExternalId: ft.ids.adset ?? null, adExternalId: ft.ids.ad ?? null, platform: platformOf(ft),
        utmSource: s(ft.utm.utm_source), utmMedium: s(ft.utm.utm_medium), utmCampaign: s(ft.utm.utm_campaign), utmContent: s(ft.utm.utm_content), utmTerm: s(ft.utm.utm_term),
        fbclid: ft.fbclid, landingPath: ft.path, referrerHost: ft.ref, firstVisitAt: new Date(ft.t),
      };
    } else if (hasTags || landingWord) {
      const r = await resolve({ utmCampaign: tags.utm_campaign ?? null, word: landingWord });
      row = {
        source: hasTags ? "signup-tags" : "unknown", ...r, platform: hasTags ? platformOf({ utm: tags, clicks: [], ref: null }) : null,
        utmSource: s(tags.utm_source), utmMedium: s(tags.utm_medium), utmCampaign: s(tags.utm_campaign), utmContent: s(tags.utm_content), utmTerm: s(tags.utm_term),
      };
    } else {
      row = { source: "unknown", productKey: null };
    }
    await db.acquisition.create({ data: { ...row, organizationId, userId, visitorId } });
    // The last ad before signup, when it was another ad than the first.
    if (ft && hasTags && !sameAd(ft, { utm: tags, ids: {} })) {
      const r = await resolve({ utmCampaign: tags.utm_campaign ?? null, word: landingWord });
      await db.adInteraction.create({
        data: {
          organizationId, userId, kind: "before-signup", productKey: r.productKey, campaignExternalId: r.campaignExternalId, platform: platformOf({ utm: tags, clicks: [], ref: null }),
          utmSource: s(tags.utm_source), utmMedium: s(tags.utm_medium), utmCampaign: s(tags.utm_campaign), utmContent: s(tags.utm_content),
        },
      });
    }
    return { source: String(row.source), productKey: (row.productKey as string | null) ?? null };
  } catch (err) {
    // A second request for the same signup (unique organizationId) or a database without the table: the signup goes on.
    console.warn("[acquisition] not recorded:", err instanceof Error ? err.message.split("\n").pop()?.slice(0, 200) : err);
    return null;
  }
}

/** An ad a signed-in member came in through, kept beside (never over) the first. Same ad on the same day once. */
export async function recordAdVisit(userId: string, t: Touch): Promise<"kept" | "repeat" | "no-company"> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { activeOrgId: true } });
  const organizationId = user?.activeOrgId;
  if (!organizationId) return "no-company";
  const r = await resolve({ ids: t.ids, utmCampaign: t.utm.utm_campaign ?? null, word: t.word });
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = await db.adInteraction.findMany({ where: { organizationId, at: { gte: since } }, select: { utmSource: true, utmCampaign: true, utmContent: true, campaignExternalId: true, adExternalId: true } });
  const repeat = recent.some((x) =>
    sameAd(t, { utm: { utm_source: x.utmSource ?? undefined, utm_campaign: x.utmCampaign ?? undefined, utm_content: x.utmContent ?? undefined }, ids: { campaign: x.campaignExternalId ?? undefined, ad: x.adExternalId ?? undefined } }),
  );
  if (repeat) return "repeat";
  await db.adInteraction.create({
    data: {
      organizationId, userId, kind: "signed-in", productKey: r.productKey, campaignExternalId: r.campaignExternalId ?? t.ids.campaign ?? null, adsetExternalId: t.ids.adset ?? null, adExternalId: t.ids.ad ?? null,
      platform: platformOf(t), utmSource: s(t.utm.utm_source), utmMedium: s(t.utm.utm_medium), utmCampaign: s(t.utm.utm_campaign), utmContent: s(t.utm.utm_content), landingPath: t.path,
    },
  });
  return "kept";
}

/** A signed-in member on an ad link that redirects them before any browser code runs (the landing → /dashboard):
 *  the link's ad, from the request's own parameters, as a later ad. Never throws. */
export async function noteMemberAdVisit(userId: string, params: Record<string, string | string[] | undefined>): Promise<void> {
  try {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      const one = Array.isArray(v) ? v[0] : v;
      if (typeof one === "string") q.set(k, one);
    }
    const t = touchFromUrl(`https://www.jobflex.app/?${q.toString()}`, null, { marketing: false });
    if (t) await recordAdVisit(userId, t);
  } catch (err) {
    console.warn("[acquisition] member ad visit not kept:", err instanceof Error ? err.message.slice(0, 160) : err);
  }
}

/** The fields an admin may correct. */
export const CORRECTABLE = ["productKey", "adAccountExternalId", "campaignExternalId", "adsetExternalId", "adExternalId", "platform", "utmSource", "utmCampaign", "utmContent"] as const;
export type Correctable = (typeof CORRECTABLE)[number];

/** An admin's correction: each changed field logged with its old and new value and the reason. */
export async function correctAcquisition(organizationId: string, patch: Partial<Record<Correctable, string | null>>, byUserId: string, reason: string): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const why = reason.trim().slice(0, 500);
  if (why.length < 4) return { ok: false, error: "Say why the source is being corrected." };
  const changes = Object.entries(patch).filter(([k]) => (CORRECTABLE as readonly string[]).includes(k)) as Array<[Correctable, string | null]>;
  if (!changes.length) return { ok: false, error: "Nothing to correct." };
  if (patch.productKey && !(await db.adProduct.findUnique({ where: { key: patch.productKey }, select: { id: true } }))) return { ok: false, error: "No such product." };
  const found = await db.acquisition.findUnique({ where: { organizationId } });
  const acq = found ?? (await db.acquisition.create({ data: { organizationId, source: "unknown" } }));
  const before = acq as unknown as Record<string, string | null>;
  const real = changes.map(([k, v]) => [k, v === null ? null : String(v).trim().slice(0, 120) || null] as const).filter(([k, v]) => (before[k] ?? null) !== v);
  if (!real.length) return { ok: true, changed: 0 };
  await db.$transaction([
    db.acquisition.update({ where: { id: acq.id }, data: { ...Object.fromEntries(real), correctedAt: new Date() } }),
    db.acquisitionCorrection.createMany({ data: real.map(([field, after]) => ({ acquisitionId: acq.id, byUserId, field, before: before[field] ?? null, after, reason: why })) }),
  ]);
  return { ok: true, changed: real.length };
}

/** Companies by the product of their first ad: counted from Acquisition rows (a company is one row, so it is counted
 *  once however many tools it uses). Companies made before part 2 have no row and are left out here. */
export async function acquisitionCounts(): Promise<Array<{ productKey: string | null; source: string; companies: number }>> {
  const rows = await db.acquisition.groupBy({ by: ["productKey", "source"], _count: { _all: true } });
  return rows.map((r) => ({ productKey: r.productKey, source: r.source, companies: r._count._all }));
}
