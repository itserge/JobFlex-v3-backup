import "server-only";
// TRACKING CHECKS (2026-11-17, multi-account plan part 6 — owner's brief §15 "Tracking Diagnostics: Pixel activity,
// event validation, attribution diagnostics, and synchronization errors"). One read of everything the advertising
// setup depends on, and a list of what needs a look, in words:
//   · each account — Meta answering, the last read, failed reads in the last day, its Pixel receiving events, its
//     server events (on / off / last error), its geography read;
//   · each product — an account and a Pixel of its own, or not yet;
//   · the last 30 days of sign-ups — how their first ad is known (first ad / signup tags / unknown), the ones from Meta
//     whose link carried no Meta ids (the ads' URL parameters to update), campaign names no read campaign has;
//   · the server events sent in the last 30 days, by event, against the sign-ups whose Pixel has them on.
import { db } from "@/lib/db";
import { compCountedFrom, signupsBetween } from "@/lib/compPlan/stats";
import { statsHiddenIds } from "@/lib/statsHidden";
import { deploymentAccountId } from "@/lib/ads/accounts";

export interface Check { level: "ok" | "warn" | "bad"; text: string; fix?: string }
export interface AccountHealth {
  id: string; externalId: string; name: string; product: string | null; syncEnabled: boolean;
  status: string; statusDetail: string | null; lastSyncAt: string | null; lastError: string | null; failedLastDay: number;
  pixelId: string | null; pixelStatus: string; pixelLastFiredAt: string | null; pixelDetail: string | null;
  capiEnabled: boolean; capiLastAt: string | null; capiLastEvent: string | null; capiLastError: string | null;
  geoReadAt: string | null; geoError: string | null;
  log: Array<{ at: string; trigger: string; ok: boolean; error: string | null }>;
}
export interface Diagnostics {
  checks: Check[];
  accounts: AccountHealth[];
  attribution: { days: number; signups: number; bySource: Record<string, number>; metaWithoutIds: number; unmatched: Array<{ name: string; signups: number }> };
  events: { days: number; sent: Record<string, number>; eligibleSignups: number };
  ready: boolean;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export async function diagnostics(): Promise<Diagnostics> {
  const empty: Diagnostics = { checks: [], accounts: [], attribution: { days: 30, signups: 0, bySource: {}, metaWithoutIds: 0, unmatched: [] }, events: { days: 30, sent: {}, eligibleSignups: 0 }, ready: false };
  let accounts;
  try {
    accounts = await db.adAccount.findMany({
      orderBy: { createdAt: "asc" },
      include: { products: { where: { primary: true }, include: { product: { select: { name: true } } } }, syncLogs: { orderBy: { startedAt: "desc" }, take: 6 } },
    });
  } catch {
    return empty;
  }
  const since = new Date(Date.now() - 30 * 86_400_000);
  const dayAgo = new Date(Date.now() - 86_400_000);
  const [products, failed, marks, campaigns, hidden, capiMarks] = await Promise.all([
    db.adProduct.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { accounts: { where: { primary: true }, select: { account: { select: { pixelId: true } } } } } }),
    db.adSyncLog.groupBy({ by: ["accountId"], where: { ok: false, startedAt: { gte: dayAgo }, NOT: { error: { startsWith: "Another read" } } }, _count: { _all: true } }),
    db.syncState.findMany({ where: { key: { startsWith: "adgeo:" } } }),
    db.adCampaign.findMany({ select: { name: true } }),
    statsHiddenIds(),
    db.syncState.findMany({ where: { key: { startsWith: "capi:" }, updatedAt: { gte: since } }, select: { key: true } }),
  ]);
  const failedBy = new Map(failed.map((f) => [f.accountId, f._count._all]));
  const geoBy = new Map(marks.map((m) => { try { return [m.key.slice(6), JSON.parse(m.cursor) as { at?: string; error?: string }] as const; } catch { return [m.key.slice(6), {}] as const; } }));
  const dep = deploymentAccountId();

  const health: AccountHealth[] = accounts.map((a) => ({
    id: a.id, externalId: a.externalId, name: a.name, product: a.products[0]?.product.name ?? null, syncEnabled: a.syncEnabled,
    status: a.status, statusDetail: a.statusDetail, lastSyncAt: iso(a.lastSyncAt), lastError: a.lastError, failedLastDay: failedBy.get(a.id) ?? 0,
    pixelId: a.pixelId, pixelStatus: a.pixelStatus, pixelLastFiredAt: iso(a.pixelLastFiredAt), pixelDetail: a.pixelDetail,
    capiEnabled: a.capiEnabled, capiLastAt: iso(a.capiLastAt), capiLastEvent: a.capiLastEvent, capiLastError: a.capiLastError,
    geoReadAt: geoBy.get(a.id)?.at ?? null, geoError: geoBy.get(a.id)?.error ?? null,
    log: a.syncLogs.map((l) => ({ at: l.startedAt.toISOString(), trigger: l.trigger, ok: l.ok, error: l.error })),
  }));

  const checks: Check[] = [];
  const label = (a: AccountHealth) => `${a.name || `act_${a.externalId}`}${a.product ? ` (${a.product})` : ""}`;
  for (const a of health) {
    if (!a.syncEnabled) { checks.push({ level: "warn", text: `${label(a)}: reads are paused — its figures stop at the last read.`, fix: "Meta accounts → Resume reads" }); continue; }
    if (a.status === "RECONNECT") checks.push({ level: "bad", text: `${label(a)}: Meta says its access key expired or was revoked.`, fix: "Meta accounts → Edit → paste a new key" });
    else if (a.status === "NO_ACCESS") checks.push({ level: "bad", text: `${label(a)}: the key can't read this ad account.`, fix: "Meta Business settings → give the system user access to the ad account" });
    else if (a.status === "ERROR" || a.status === "NEW") checks.push({ level: a.status === "NEW" ? "warn" : "bad", text: `${label(a)}: ${a.status === "NEW" ? "not read yet" : `the last read failed${a.lastError ? ` — ${a.lastError}` : ""}`}.`, fix: "Meta accounts → Read now" });
    else if (!a.lastSyncAt || Date.now() - Date.parse(a.lastSyncAt) > 3 * 3_600_000) checks.push({ level: "warn", text: `${label(a)}: last read over 3 hours ago (the hourly job may be failing).`, fix: "Meta accounts → Read now; Vercel → Logs [ads]" });
    if (a.failedLastDay >= 3) checks.push({ level: "warn", text: `${label(a)}: ${a.failedLastDay} reads failed in the last day.`, fix: "Meta accounts → Read log" });
    if (!a.pixelId) checks.push({ level: "warn", text: `${label(a)}: no Pixel set — its product's visitors get the Deck Pixel.`, fix: "Meta accounts → Edit → Pixel / dataset ID" });
    else if (a.pixelStatus === "ERROR") checks.push({ level: "bad", text: `${label(a)}: Pixel ${a.pixelId} can't be read${a.pixelDetail ? ` — ${a.pixelDetail}` : ""}.`, fix: "Share the Pixel with the system user, or check the number" });
    else if (a.pixelStatus === "QUIET") checks.push({ level: "warn", text: `${label(a)}: Pixel ${a.pixelId} has had no events for over 2 days.`, fix: "Check its ads send people to jobflex.app with the product's landing link" });
    if (a.capiEnabled && a.capiLastError) checks.push({ level: "bad", text: `${label(a)}: the last server event (${a.capiLastEvent}) was refused — ${a.capiLastError}.`, fix: "Meta Events Manager → the dataset's diagnostics" });
    if (!a.capiEnabled && a.pixelId) checks.push({ level: "ok", text: `${label(a)}: server events are off${a.externalId === dep ? " (as before — turn on when ready)" : ""}.` });
    if (a.pixelId && !accounts.find((x) => x.id === a.id)?.pixelEnabled) checks.push({ level: "warn", text: `${label(a)}: its Pixel is switched off on the site — its landings use the default Pixel.`, fix: "Meta accounts → Switch the Pixel on on the site" });
    if (a.geoError) checks.push({ level: "warn", text: `${label(a)}: the map's geography didn't read — ${a.geoError}.` });
  }
  for (const p of products) {
    if (!p.accounts.length) checks.push({ level: "ok", text: `${p.name}: no Meta account of its own yet — its sign-ups still count on its Traffic page.` });
  }
  const pixels = new Map<string, number>();
  for (const a of health) if (a.pixelId) pixels.set(a.pixelId, (pixels.get(a.pixelId) ?? 0) + 1);
  for (const [px, n] of pixels) if (n > 1) checks.push({ level: "ok", text: `Pixel ${px} is shared by ${n} accounts — the first ad's campaign still tells their sign-ups apart.` });

  // The last 30 days' sign-ups.
  const orgs = await db.organization.findMany({
    // (a complimentary company is no sign-up until it buys a plan — lib/compPlan/stats)
    where: { isInternal: false, ...signupsBetween(hidden, await compCountedFrom(), since) },
    select: { id: true, utmCampaign: true, acquisition: { select: { source: true, platform: true, campaignExternalId: true, utmCampaign: true, pixelId: true, productKey: true } } },
  });
  const bySource: Record<string, number> = {};
  let metaWithoutIds = 0;
  const names = new Set(campaigns.map((c) => c.name));
  const unmatchedCount = new Map<string, number>();
  const capiPixels = new Set(accounts.filter((a) => a.capiEnabled && a.pixelId).map((a) => a.pixelId as string));
  const depPixel = accounts.find((a) => a.externalId === dep)?.pixelId ?? null;
  let eligible = 0;
  for (const o of orgs) {
    const a = o.acquisition;
    const source = a ? a.source : "before-tracking";
    bySource[source] = (bySource[source] ?? 0) + 1;
    const platform = a?.platform ?? "";
    if (a && /^(facebook|instagram|messenger|audience-network)$/.test(platform) && !a.campaignExternalId) metaWithoutIds++;
    const name = a ? a.utmCampaign : o.utmCampaign;
    if (name && !names.has(name)) unmatchedCount.set(name, (unmatchedCount.get(name) ?? 0) + 1);
    const px = a?.pixelId ?? depPixel;
    if (px && capiPixels.has(px)) eligible++;
  }
  const sent: Record<string, number> = {};
  for (const m of capiMarks) { const ev = m.key.split(":")[1] ?? "?"; sent[ev] = (sent[ev] ?? 0) + 1; }
  const signups = orgs.length;
  const unknown = (bySource.unknown ?? 0);
  if (signups >= 5 && unknown / signups > 0.3) checks.push({ level: "warn", text: `${Math.round((unknown / signups) * 100)}% of the last 30 days' sign-ups came with no ad JobFlex can name.`, fix: "Make sure every ad links to jobflex.app with Traffic → Links for your ads" });
  if (metaWithoutIds) checks.push({ level: "warn", text: `${metaWithoutIds} sign-up${metaWithoutIds === 1 ? "" : "s"} from Meta ads came without Meta's campaign ids in the link — matched by campaign name only.`, fix: "Paste the new URL parameters from Traffic → Links for your ads → Meta into each ad" });
  const unmatched = [...unmatchedCount.entries()].map(([name, n]) => ({ name, signups: n })).sort((x, y) => y.signups - x.signups);
  if (unmatched.length) checks.push({ level: "warn", text: `${unmatched.length} campaign name${unmatched.length === 1 ? "" : "s"} on recent sign-ups match no campaign JobFlex reads (another ad account, or a renamed campaign).`, fix: "Connect that ad account in Meta accounts, or correct those companies' source" });

  if (eligible && !(sent.CompleteRegistration ?? 0)) checks.push({ level: "warn", text: `${eligible} sign-up${eligible === 1 ? "" : "s"} went to Pixels with server events on, but no server CompleteRegistration was sent in 30 days.`, fix: "Check the visitors gave marketing consent; Vercel → Logs [capi]" });
  if (!checks.some((c) => c.level !== "ok")) checks.unshift({ level: "ok", text: "Nothing needs a look." });
  checks.sort((x, y) => ({ bad: 0, warn: 1, ok: 2 })[x.level] - ({ bad: 0, warn: 1, ok: 2 })[y.level]);

  return { checks, accounts: health, attribution: { days: 30, signups, bySource, metaWithoutIds, unmatched: unmatched.slice(0, 15) }, events: { days: 30, sent, eligibleSignups: eligible }, ready: true };
}
