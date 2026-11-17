"use server";
// ADMIN → ADVERTISING → META ACCOUNTS (2026-11-16, multi-account plan part 1). Platform admins only. The work is
// lib/ads/accounts (rows) and lib/ads/sync (Meta's figures). An access key typed here goes into the sealed column and
// is never sent back to a page.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { addAdAccount, addAdProduct, markDefaultPixel, removeAdAccount, setCampaignProduct, updateAdAccount, updateAdProduct } from "@/lib/ads/accounts";
import { checkAdPixel, readGeo, syncAdAccount, syncAllAdAccounts } from "@/lib/ads/sync";
import { correctAcquisition } from "@/lib/ads/acquisition";

type Done = { ok: true; note?: string } | { ok: false; error: string };

const PATH = "/admin/advertising/accounts";
function refresh() {
  try {
    revalidatePath(PATH);
  } catch {
    /* not cached */
  }
}

const Id = z.string().min(1).max(40);
const AccountIn = z.object({
  externalId: z.string().max(40).optional(),
  productId: z.string().max(40).optional(),
  alsoProductIds: z.array(z.string().max(40)).max(20).optional(),
  pixelId: z.string().max(40).nullable().optional(),
  tokenSource: z.enum(["env", "own"]).optional(),
  ownKey: z.string().max(700).optional(),
  syncEnabled: z.boolean().optional(),
  capiEnabled: z.boolean().optional(),
  pixelEnabled: z.boolean().optional(),
});
const ProductIn = z.object({
  key: z.string().max(40).optional(),
  name: z.string().max(80).optional(),
  color: z.string().max(10).optional(),
  landingKeys: z.string().max(600).optional(),
  archived: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

const bad = (e: z.ZodError): Done => ({ ok: false, error: e.issues[0]?.message ?? "Check the fields." });

/** Connect an account, then check it at once: who it is, its campaigns and days, its Pixel. */
export async function connectAdAccount(raw: unknown): Promise<Done> {
  await requirePlatformAdmin();
  const p = AccountIn.safeParse(raw);
  if (!p.success) return bad(p.error);
  const made = await addAdAccount(p.data);
  if (!made.ok) return made;
  const r = await syncAdAccount(made.value.id, "admin");
  await checkAdPixel(made.value.id);
  if (r.ok) await readGeo(made.value.id).catch(() => undefined);
  refresh();
  return r.ok
    ? { ok: true, note: `Connected — ${r.campaigns} campaign${r.campaigns === 1 ? "" : "s"}, ${r.days} day${r.days === 1 ? "" : "s"} of figures read.` }
    : { ok: true, note: `Saved, but the first read failed: ${r.error ?? "unknown error"}` };
}

export async function editAdAccount(id: string, raw: unknown): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such account." };
  const p = AccountIn.safeParse(raw);
  if (!p.success) return bad(p.error);
  const r = await updateAdAccount(id, p.data);
  if (!r.ok) return r;
  if (p.data.pixelId !== undefined) await checkAdPixel(id);
  refresh();
  return { ok: true };
}

/** The default Pixel — every landing without its own (lib/ads/pixelMap). */
export async function makeDefaultPixel(id: string): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such account." };
  const r = await markDefaultPixel(id);
  if (!r.ok) return r;
  refresh();
  return { ok: true, note: "This Pixel is the default now — live on the site within a few minutes." };
}

export async function deleteAdAccount(id: string): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such account." };
  const r = await removeAdAccount(id);
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

export async function readAdAccountNow(id: string): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such account." };
  const r = await syncAdAccount(id, "admin");
  await checkAdPixel(id);
  // The map's geography (part 5): once a day — Read now reads it too when it is due.
  if (r.ok) await readGeo(id).catch(() => undefined);
  refresh();
  return r.ok ? { ok: true, note: `${r.campaigns} campaign${r.campaigns === 1 ? "" : "s"}, ${r.days} day${r.days === 1 ? "" : "s"} read.` } : { ok: false, error: r.error ?? "The read failed." };
}

export async function readAllAdAccountsNow(): Promise<Done> {
  await requirePlatformAdmin();
  const all = await syncAllAdAccounts("admin");
  refresh();
  const failed = all.filter((r) => !r.ok).length;
  return { ok: true, note: all.length ? `${all.length - failed} of ${all.length} account${all.length === 1 ? "" : "s"} read${failed ? `, ${failed} failed — see each account` : ""}.` : "No account has its reads on." };
}

export async function recheckAdPixel(id: string): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such account." };
  const r = await checkAdPixel(id);
  refresh();
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? "The Pixel can't be read." };
}

export async function assignCampaignProduct(campaignId: string, productId: string | null): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(campaignId).success || (productId !== null && !Id.safeParse(productId).success)) return { ok: false, error: "Pick a product." };
  const r = await setCampaignProduct(campaignId, productId);
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

export async function createAdProduct(raw: unknown): Promise<Done> {
  await requirePlatformAdmin();
  const p = ProductIn.safeParse(raw);
  if (!p.success) return bad(p.error);
  const r = await addAdProduct(p.data);
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

export async function editAdProduct(id: string, raw: unknown): Promise<Done> {
  await requirePlatformAdmin();
  if (!Id.safeParse(id).success) return { ok: false, error: "No such product." };
  const p = ProductIn.safeParse(raw);
  if (!p.success) return bad(p.error);
  const r = await updateAdProduct(id, p.data);
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** An admin's correction of a company's first ad (lib/ads/acquisition correctAcquisition): the product it counts for,
 *  with the reason — every changed field logged with who, when, before and after. Traffic by product. */
export async function correctFirstAd(organizationId: string, productKey: string | null, reason: string): Promise<Done> {
  const admin = await requirePlatformAdmin();
  if (!Id.safeParse(organizationId).success) return { ok: false, error: "No such company." };
  if (productKey !== null && !/^[a-z0-9][a-z0-9-]{1,29}$/.test(productKey)) return { ok: false, error: "Pick a product." };
  const r = await correctAcquisition(organizationId, { productKey }, String((admin as { id?: string; email?: string }).id ?? (admin as { email?: string }).email ?? "admin"), String(reason ?? ""));
  if (!r.ok) return r;
  try {
    revalidatePath("/admin/traffic/products", "layout");
  } catch {
    /* not cached */
  }
  return { ok: true, note: r.changed ? "Corrected — the change and its reason are logged." : "Nothing changed." };
}
