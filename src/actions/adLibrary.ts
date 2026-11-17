"use server";
// ADMIN → ADVERTISING → AD LIBRARY (2026-11-17). Platform admins only. The work is lib/adLibrary/server; this file
// checks who is asking and what was sent. Nothing here creates or changes a budget, a campaign or an ad set: a run
// adds one new ad to an ad set the admin picked (started or paused, as they chose), and a status change starts or
// pauses one ad.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { AD_SIZES, CTA_TYPES, type AdRun, type AdTemplate, type AdWords } from "@/lib/adLibrary/shared";
import {
  adSetsFor, advanceRun, editAd, forgetFileIndex, readMetaAds, refreshStaleMeta, saveUpload, setMetaAdStatus, startRun, templateFor, type AdSetChoice,
} from "@/lib/adLibrary/server";

type Done = { ok: true; note?: string } | { ok: false; error: string };
const PATH = "/admin/advertising/library";
function refresh() {
  try {
    revalidatePath(PATH);
  } catch {
    /* not cached */
  }
}
const who = (u: { email?: string | null; name?: string | null }) => (u.name || u.email || "admin").slice(0, 80);

const Id = z.string().min(1).max(40);
const MetaId = z.string().regex(/^\d{3,30}$/);
const Words = z.object({ primary: z.string().max(2000), headline: z.string().max(255), description: z.string().max(255).optional() });
const Size = z.enum(AD_SIZES as unknown as [string, ...string[]]);

/** Read Meta's ads again: one account, or every account. */
export async function readLibraryMetaNow(accountId?: string): Promise<Done> {
  await requirePlatformAdmin();
  if (accountId) {
    const r = await readMetaAds(Id.parse(accountId));
    refresh();
    return r.ok ? { ok: true, note: `Read ${r.ads} ad${r.ads === 1 ? "" : "s"} from Meta.` } : { ok: false, error: r.error ?? "Meta did not answer." };
  }
  await refreshStaleMeta(0);
  forgetFileIndex();
  refresh();
  return { ok: true, note: "Read every account's ads from Meta." };
}

export async function libraryAdSets(accountId: string, productKey: string | null): Promise<{ ok: true; adsets: AdSetChoice[] } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const p = z.object({ accountId: Id, productKey: z.string().max(40).nullable() }).safeParse({ accountId, productKey });
  if (!p.success) return { ok: false, error: "Pick an account." };
  const r = await adSetsFor(p.data.accountId, p.data.productKey);
  return r.ok ? { ok: true, adsets: r.value.adsets } : { ok: false, error: r.error };
}

export async function libraryTemplate(accountId: string, adsetId: string, productKey: string | null): Promise<{ ok: true; template: AdTemplate; from: string; fromName: string | null } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const p = z.object({ accountId: Id, adsetId: MetaId, productKey: z.string().max(40).nullable() }).safeParse({ accountId, adsetId, productKey });
  if (!p.success) return { ok: false, error: "Pick an ad set." };
  const r = await templateFor(p.data.accountId, p.data.adsetId, p.data.productKey);
  return r.ok ? { ok: true, ...r.value } : { ok: false, error: r.error };
}

const RunIn = z.object({
  adId: Id,
  accountId: Id,
  adsetId: MetaId,
  adsetName: z.string().max(400),
  campaignName: z.string().max(400),
  sizes: z.array(Size).min(1).max(4),
  words: Words,
  link: z.string().max(1500),
  cta: z.string().regex(/^[A-Z_]{3,40}$/),
  urlTags: z.string().max(1500).nullable(),
  pageId: z.string().max(30),
  igUserId: z.string().max(30).nullable(),
  leadFormId: z.string().max(30).nullable(),
  startNow: z.boolean(),
  dynamic: z.boolean(),
});

export async function runLibraryAd(input: z.input<typeof RunIn>): Promise<{ ok: true; run: AdRun } | { ok: false; error: string }> {
  const admin = await requirePlatformAdmin();
  const p = RunIn.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Something in the form is missing." };
  const r = await startRun({ ...p.data, sizes: p.data.sizes as (typeof AD_SIZES)[number][] }, who(admin));
  refresh();
  return r.ok ? { ok: true, run: r.value } : { ok: false, error: r.error };
}

export async function advanceLibraryRun(runId: string): Promise<{ ok: true; run: AdRun } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const p = z.string().regex(/^[a-f0-9]{16}$/).safeParse(runId);
  if (!p.success) return { ok: false, error: "That launch is gone." };
  const r = await advanceRun(p.data);
  if (r.ok && (r.value.step === "done" || r.value.step === "failed")) refresh();
  return r.ok ? { ok: true, run: r.value } : { ok: false, error: r.error };
}

export async function setLibraryAdStatus(accountId: string, metaAdId: string, status: "ACTIVE" | "PAUSED"): Promise<Done> {
  await requirePlatformAdmin();
  const p = z.object({ accountId: Id, metaAdId: MetaId, status: z.enum(["ACTIVE", "PAUSED"]) }).safeParse({ accountId, metaAdId, status });
  if (!p.success) return { ok: false, error: "That is not a Meta ad." };
  const r = await setMetaAdStatus(p.data.accountId, p.data.metaAdId, p.data.status);
  refresh();
  return r.ok ? { ok: true, note: r.note } : { ok: false, error: r.error };
}

const EditIn = z.object({
  words: Words.optional(),
  product: z.string().max(40).nullable().optional(),
  hidden: z.boolean().optional(),
  title: z.string().max(160).optional(),
  cta: z.enum(CTA_TYPES as unknown as [string, ...string[]]).nullable().optional(),
});

export async function editLibraryAd(id: string, change: z.input<typeof EditIn>): Promise<Done> {
  const admin = await requirePlatformAdmin();
  const p = z.object({ id: Id, change: EditIn }).safeParse({ id, change });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Nothing to change." };
  const r = await editAd(p.data.id, p.data.change as Parameters<typeof editAd>[1], who(admin));
  refresh();
  return r.ok ? { ok: true, note: p.data.change.hidden === true ? "Hidden from the library." : p.data.change.hidden === false ? "Back in the library." : "Saved." } : { ok: false, error: r.error };
}

const UploadIn = z.object({
  id: z.string().regex(/^up-[a-z0-9]{6,16}$/),
  title: z.string().max(160),
  product: z.string().max(40).nullable(),
  audience: z.enum(["contractors", "homeowners"]),
  story: z.string().max(600),
  words: Words,
  seconds: z.number().min(0).max(36_000),
  files: z.record(Size, z.object({ video: z.string().max(600), poster: z.string().max(600).nullable() })),
});

export async function saveLibraryUpload(input: z.input<typeof UploadIn>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const admin = await requirePlatformAdmin();
  const p = UploadIn.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Something in the form is missing." };
  const r = await saveUpload(p.data as Parameters<typeof saveUpload>[0], who(admin));
  forgetFileIndex();
  refresh();
  return r.ok ? { ok: true, id: r.value.id } : { ok: false, error: r.error };
}

/** The words for an ad, written by the AI from its name, what it shows and who it is for. */
export async function writeLibraryWords(input: { title: string; story: string; productName: string | null; audience: "contractors" | "homeowners" }): Promise<{ ok: true; words: AdWords } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const p = z.object({ title: z.string().trim().min(2).max(160), story: z.string().max(600), productName: z.string().max(80).nullable(), audience: z.enum(["contractors", "homeowners"]) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Give the ad a name first." };
  const { getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions, friendlyAIError } = await import("@/lib/sdk/openai");
  if (!isOpenAIEnabled()) return { ok: false, error: "AI writing is not set up here (OPENAI_API_KEY). Type the words instead." };
  const who2 = p.data.audience === "homeowners" ? "homeowners planning a project" : "contractors (owners of small and mid-size trade companies in the US)";
  const system = [
    "You write Facebook and Instagram ad text for JobFlex, software that runs a contractor's office: estimates, proposals, scheduling, crews, payments, an AI phone desk.",
    `The ad speaks to ${who2}. Plain, concrete words a busy tradesperson reads in two seconds. No hype words (revolutionary, game-changer, unlock), no emoji, no hashtags, no exclamation marks, no made-up numbers or claims.`,
    "Return JSON: {\"primary\": the text above the video, 1–2 short sentences, under 200 characters, saying what the viewer will see the app do; \"headline\": under 40 characters; \"description\": under 30 characters or empty}.",
  ].join(" ");
  const user = `The ad film's name: ${p.data.title}\n${p.data.productName ? `The JobFlex tool it sells: ${p.data.productName}\n` : ""}${p.data.story ? `What it shows: ${p.data.story}\n` : ""}`;
  try {
    const res = await getOpenAI().chat.completions.create({ model: await resolveOpenAIModel(), ...(await samplingOptions(0.6)), response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] });
    const j = JSON.parse(res.choices[0]?.message?.content ?? "{}") as { primary?: unknown; headline?: unknown; description?: unknown };
    const primary = typeof j.primary === "string" ? j.primary.trim().slice(0, 600) : "";
    const headline = typeof j.headline === "string" ? j.headline.trim().slice(0, 80) : "";
    const description = typeof j.description === "string" ? j.description.trim().slice(0, 80) : "";
    if (!primary || !headline) return { ok: false, error: "The AI did not write usable words — try again or type them." };
    return { ok: true, words: { primary, headline, ...(description ? { description } : {}) } };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "adLibrary.words") };
  }
}
