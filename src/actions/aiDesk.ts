"use server";
// THE AI DESK — Settings → AI desk (2026-10-13). Managers only.
//
//   presetDeskProfile   the kind of business ("roofing, gutters") → everything callers ask that trade, from the
//                       company's details, with the sensitive parts marked to check (lib/aiDesk/tradePresets);
//                       a business no preset knows is written by the model in the same shape
//   composeDeskProfile  what the owner typed or said → the desk's profile, the questions
//                       it still has, and three sample answers (lib/aiDesk/profile)
//   saveDeskProfile     the profile as edited on the page
//   setDeskMode         who answers: the desk, or the company phone first
//   setDeskAnswerHours  when it answers: any time, or only the hours picked for each day (lib/aiDesk/answerHours)
//   setDeskCallBacks    whether the desk calls a caller back itself when they ask ("call me back in five minutes" —
//                       lib/aiDesk/callBack); off, it promises no time and takes a message for the team
//   askDesk             "try it" — what the desk would say to a caller's question
//   setDeskVoice        the voice the live desk speaks with; previewDeskVoice says the greeting in it
//   startDeskTest       "test it here": a one-session key for the browser to call the desk over
//                       WebRTC (lib/aiDesk/testCall); deskTestTool runs its tools — open times for
//                       real, booking/messages/transfers only in words; endDeskTest counts the minutes
import { modelOnTheDay } from "@/lib/sdk/openaiModels";
import { makeSpeech } from "@/lib/sdk/speech";
import { speechCents } from "@/lib/sdk/speechShared";
import { requestIsPlatformAdmin } from "@/lib/sdk/modelSwitch";
import { createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/orgContext";
import { appBaseUrl } from "@/lib/appUrl";
import { IntegrationDisabledError } from "@/lib/sdk/base";
import { enforceRateLimit, HOUR } from "@/lib/rateLimit";
import { friendlyAIError, getOpenAI, isOpenAIEnabled, resolveOpenAIModel, samplingOptions } from "@/lib/sdk/openai";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { notePaidCall } from "@/lib/trialMeter";
import { readDeskSettings, saveDeskSettings } from "@/lib/aiDesk/numbers";
import { appScripts, cleanWebsiteRead, headFacts, pageWords, scriptWords, siteName, sitePages, WEBSITE_PREVIEW_MS, WEBSITE_SYSTEM, websitePreviewRows, websitePrompt, type WebsitePreview } from "@/lib/aiDesk/website";
import { siteUrl } from "@/lib/subFinder/email";
import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { cleanLeadCalls, clock, DESK_FORWARDING, DESK_LISTEN, DESK_MODES, DESK_PACK, dollars, LISTEN_WORDS, listenBrief, minutesLeftWords, minutesOf, cleanSayName, nameLooksUnfinished, transcribeBrief, validTimezone, VOICES, type DeskBalance, type DeskForwarding, type DeskLeadCalls, type DeskListen, type DeskMode, type DeskPackRecord, type DeskVoice } from "@/lib/aiDesk/shared";
import { leadCallReadiness } from "@/lib/aiDesk/leadCalls";
import { answerHoursWords, checkAnswerHours, checkLeadCallHours, leadCallHoursWords, type DeskAnswerHours } from "@/lib/aiDesk/answerHours";
import { deskBalanceFor, readDeskPacks, setAutoTopUp, settleDeskUse } from "@/lib/aiDesk/minutes";
import { chargePackOnFile, finishPackCheckout, startPackPurchase, type PackStep } from "@/lib/aiDesk/packs";
import { ASK_FORMAT, cleanCompose, cleanProfile, COMPOSE_SYSTEM, composePrompt, deskInstructions, EMPTY_PROFILE, gapQuestions, helloFor, profileFromFacts, renameProfile, spokenName, withFinancingAnswer, type CompanyFacts, type DeskFaq, type DeskProfile } from "@/lib/aiDesk/profile";
import { deskFinancingAnswer } from "@/lib/financing/desk";
import { companyFacts } from "@/lib/aiDesk/facts";
import { currentForwardCheck, deskNumberFor, noteForwardCheck, startForwardTest } from "@/lib/aiDesk/forwardTest";
import type { ForwardCheck } from "@/lib/aiDesk/forwardCheck";
import { cleanPack, matchBusiness, PACK_SYSTEM, packPrompt, presetProfile, pruneReview, reviewAfterCompose, type DeskReviewItem, type TradePack } from "@/lib/aiDesk/tradePresets";
import { checkTime, openTimes } from "@/lib/aiDesk/liveCall";
import { saveSettings as saveBookingSettings, settingsOf as bookingSettingsOf } from "@/lib/bookingBook";
import type { BookingService, DayHours } from "@/lib/booking";
import { DEFAULT_VOICE_MODEL, realtimeCallsUrl, TEST_NOTE, TEST_TOOL_NAMES, testSession, timeIdWords, type RealtimeApi } from "@/lib/aiDesk/testCall";
import { noteDeskUse } from "@/lib/aiDesk/usage";
import { DEFAULT_TIMEZONE } from "@/lib/usTimezone";
import { zoneName, type OldClockVisit } from "@/lib/companyClock";
import { chooseCompanyClock, settleOldClockVisits, visitsOnOldClock } from "@/lib/companyClockServer";

const SETTINGS_PATH = "/dashboard/settings";

export type DeskActionResult<T = object> = ({ ok: true; note?: string } & T) | { ok: false; error: string };

/** The model's reply as an object: plain JSON, or the first {...} in a chatty one. */
function replyObject(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(text.slice(a, b + 1));
      } catch {
        return {};
      }
    }
    return {};
  }
}

async function askJson(system: string, user: string, temperature: number): Promise<unknown> {
  const client = getOpenAI();
  const model = await resolveOpenAIModel();
  const completion = await client.chat.completions.create({
    model,
    ...(await samplingOptions(temperature)),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_object" },
  });
  return replyObject(completion.choices[0]?.message?.content ?? "{}");
}

const uniq = (xs: string[]) => Array.from(new Set(xs.map((x) => x.trim()).filter(Boolean)));

/** The company's site, opened and read: its description, and its name and kind of business when the pages state them. */
async function readSite(organizationId: string, actorId: string, facts: CompanyFacts, websiteRaw?: string): Promise<DeskActionResult<{ text: string; name: string; kind: string; site: string; pages: number }>> {
  if (!isOpenAIEnabled()) return { ok: false, error: "Reading your website needs the AI service, which is not set up on this workspace." };
  const typed = (websiteRaw ?? "").trim().slice(0, 200);
  const start = siteUrl(typed || facts.website);
  if (!start) return { ok: false, error: typed ? "That doesn't look like a website address — try yourcompany.com. (A Facebook or Yelp page can't be read.)" : "Type your website's address — yourcompany.com." };
  try {
    await enforceRateLimit(`aidesk-site:${organizationId}`, 12, HOUR, "website reads");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many tries. Wait a little." };
  }
  const { pageText } = await import("@/lib/subFinder/emailServer");
  const home = await pageText(start);
  if (!home) return { ok: false, error: `${siteName(start)} didn't open from here — check the address, or describe your business in the box instead.` };
  const more = (await Promise.all(sitePages(home.html, home.url, 3).map((u) => pageText(u)))).filter((x): x is { url: string; html: string } => !!x);
  const read = [home, ...more].map((x) => ({ url: x.url, text: pageWords(x.html) })).filter((x) => x.text.length > 80);
  // A SITE DRAWN BY JAVASCRIPT (2026-11-28, owner on epoxyfoxflooring.com): its pages come back empty. What the head
  // gives search engines is read for every site; the site's own script file only when the pages had (almost) no words.
  const head = headFacts(home.html);
  const thin = read.reduce((n, p) => n + p.text.length, 0) < 400;
  let drawn = "";
  if (thin) {
    for (const src of appScripts(home.html, home.url, 2)) {
      const js = await pageText(src, { script: true });
      drawn = [drawn, js ? scriptWords(js.html) : ""].filter(Boolean).join("\n");
      if (drawn.length > 4000) break;
    }
  }
  const pages = [
    ...(head.length > 40 ? [{ url: `${home.url} (what the site tells search engines)`, text: head }] : []),
    ...read,
    ...(drawn.length > 80 ? [{ url: `${home.url} (the words its pages show, from the site's script)`, text: drawn }] : []),
  ];
  if (!read.length && !drawn && head.length <= 40) return { ok: false, error: `${siteName(start)} opened, but there were no words on it to read — describe your business in the box instead.` };
  try {
    const { text, name, kind } = cleanWebsiteRead(await askJson(WEBSITE_SYSTEM, websitePrompt(facts.name, pages), 0.2));
    if (!text) return { ok: false, error: `${siteName(start)} doesn't say much about the business — describe it in the box instead.` };
    void notePaidCall("openai", "desk-website", { orgId: organizationId }).catch(() => null);
    // The pages of the site itself (a JavaScript-drawn one is one page); the head and the script are not pages.
    const count = Math.max(read.length, 1);
    await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.SETTINGS, summary: `Read ${siteName(home.url)} for the AI desk's description (${count} page${count === 1 ? "" : "s"}${drawn ? ", drawn by JavaScript" : ""})` });
    return { ok: true, text, name, kind, site: siteName(home.url), pages: count };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "reading your website") };
  }
}

/**
 * The owner's words about the company → the desk's profile. With nothing said, the
 * profile is the facts on file (no model call) and the questions are what is missing.
 */
export async function composeDeskProfile(briefRaw: string, businessRaw?: string): Promise<DeskActionResult<{ profile: DeskProfile; questions: string[]; samples: DeskFaq[]; review: DeskReviewItem[]; business: string }>> {
  const { organizationId, user } = await requireManager();
  const brief = (briefRaw ?? "").replace(/\r/g, "").trim().slice(0, 4000);
  const facts = await companyFacts(organizationId);
  if (!facts) return { ok: false, error: "Not found." };
  const read = await readDeskSettings(organizationId);
  // The kind of business on the screen is not the one the desk was preset for (owner, 2026-11-22: "when i change …
  // different company set up and nature looks like its not getting and following new set up" — a desk moved from
  // flooring to closets kept answering from the flooring write-up): the words start from a fresh preset for it.
  const business = cleanBusiness(businessRaw);
  const fresh = business.length >= 2 && !sameKind(business, read.business) ? await buildPreset(organizationId, business, facts) : null;
  const current = fresh ? { ...read, business, profile: fresh.preset.profile, review: fresh.preset.review } : read;
  // The preset (or the instructions as last saved) is where the owner's words start — not a blank page.
  const base = current.profile ?? profileFromFacts(facts);
  let profile = base;
  let questions: string[] = [];
  let samples: DeskFaq[] = [];
  if (brief) {
    if (!isOpenAIEnabled()) return { ok: false, error: "Writing the desk's instructions needs the AI service, which is not set up on this workspace." };
    try {
      await enforceRateLimit(`aidesk-compose:${organizationId}`, 30, HOUR, "desk rewrites");
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Too many rewrites." };
    }
    try {
      const composed = cleanCompose(await askJson(COMPOSE_SYSTEM, composePrompt(brief, facts, current.profile ?? undefined), 0.3), base);
      profile = composed.profile;
      questions = composed.questions;
      samples = composed.samples;
    } catch (err) {
      return { ok: false, error: friendlyAIError(err, "writing the desk's instructions") };
    }
  }
  // What the model changed in a sensitive part is marked for the owner, like the preset's own marks.
  const review = brief ? reviewAfterCompose(base, profile, current.review) : pruneReview(current.review, profile);
  questions = uniq([...questions, ...gapQuestions(profile, new Set(review.map((r) => r.key)))]).slice(0, 6);
  await saveDeskSettings(organizationId, { ...current, brief, profile, review, profileUpdatedAt: new Date().toISOString(), questions });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: brief ? "Wrote the AI desk's instructions from the company description" : "Started the AI desk's instructions from what JobFlex has on file" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, profile, questions, samples, review, business: current.business, note: questions.length ? `Written. The desk still has ${questions.length} question${questions.length === 1 ? "" : "s"} for you below.` : "Written — the desk has what it needs." };
}

/**
 * The kind of business → the desk's profile, preset for the trade with the company's details, and the parts the
 * owner should check. Words no preset knows ("pool resurfacing") are written by the model in the same shape; without
 * the AI service they still get the company's details and the generic parts.
 */
export async function presetDeskProfile(businessRaw: string): Promise<DeskActionResult<{ profile: DeskProfile; review: DeskReviewItem[]; questions: string[]; business: string; trades: string[] }>> {
  const { organizationId, user } = await requireManager();
  const business = cleanBusiness(businessRaw);
  if (business.length < 2) return { ok: false, error: "Type what kind of business you are — roofing, remodeling, tile…" };
  const facts = await companyFacts(organizationId);
  if (!facts) return { ok: false, error: "Not found." };
  const { preset, typed } = await buildPreset(organizationId, business, facts);
  const { review, trades } = preset;
  const current = await readDeskSettings(organizationId);
  // A new preset for the same kind of business never throws away what the owner described: the write-up stays. For
  // another kind of business (2026-11-22) it goes — a closet company must not answer from a flooring company's words.
  const sameBusiness = !current.business || sameKind(business, current.business);
  const profile = { ...preset.profile, knowledge: sameBusiness ? (current.profile?.knowledge ?? "") : "" };
  const questions = gapQuestions(profile, new Set(review.map((r) => r.key)));
  await saveDeskSettings(organizationId, { ...current, business, profile, review, questions, profileUpdatedAt: new Date().toISOString() });
  const named = trades.length ? trades.join(", ") : business;
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Preset the AI desk for ${named}` });
  revalidatePath(SETTINGS_PATH);
  const missed = typed.length ? ` No preset for ${typed.join(", ")} yet — check the services.` : "";
  const fresh = sameBusiness || !current.profile?.knowledge ? "" : ` Started fresh: what the desk knew about ${current.business.toLowerCase()} is gone.`;
  return { ok: true, profile, review, questions, business, trades, note: `Preset for ${named.toLowerCase()}. ${review.length} part${review.length === 1 ? "" : "s"} to check — highlighted below.${fresh}${missed}` };
}

const cleanBusiness = (raw: unknown): string => (typeof raw === "string" ? raw : "").replace(/\s+/g, " ").trim().slice(0, 200);
/** Two descriptions of a business are the same kind when they name the same trades (the presets they match) and the same other words. */
function sameKind(a: string, b: string): boolean {
  const key = (t: string) => {
    const m = matchBusiness(t);
    return [...m.packs.map((p) => p.key), ...m.unknown.map((u) => u.toLowerCase())].sort().join("|");
  };
  return key(a) === key(b);
}

/** The preset for a kind of business from the company's details; words no preset knows are written by the model in the same shape. */
async function buildPreset(organizationId: string, business: string, facts: CompanyFacts): Promise<{ preset: ReturnType<typeof presetProfile>; typed: string[] }> {
  const { packs, unknown } = matchBusiness(business);
  const written: TradePack[] = [];
  const typed: string[] = [];
  if (unknown.length && isOpenAIEnabled()) {
    try {
      await enforceRateLimit(`aidesk-preset:${organizationId}`, 30, HOUR, "desk presets");
      const made = await Promise.all(unknown.slice(0, 3).map((u) => askJson(PACK_SYSTEM, packPrompt(u, facts), 0.3).then((raw) => cleanPack(raw, u)).catch(() => null)));
      unknown.slice(0, 3).forEach((u, i) => (made[i] ? written.push(made[i]!) : typed.push(u)));
    } catch {
      typed.push(...unknown);
    }
  } else typed.push(...unknown);
  return { preset: presetProfile([...packs, ...written], facts, typed), typed };
}

/**
 * THE NAME CALLERS HEAR (owner, 2026-11-22: the account was saved as "d" and the desk said "Hello, it's D" — "when i
 * name comany name should say hello smartspace closet"). Kept with the desk, not on the account: invoices and the
 * rest of JobFlex keep the account's name. The hello and the first line about the company follow it at once; a hello
 * the owner wrote keeps their words (lib/aiDesk/profile renameGreeting).
 */
export async function setDeskName(nameRaw: string): Promise<DeskActionResult<{ name: string; sayName: string; profile: DeskProfile | null; helloFollows: boolean }>> {
  const { organizationId, user } = await requireManager();
  const facts = await companyFacts(organizationId);
  if (!facts) return { ok: false, error: "Not found." };
  const typed = cleanSayName(nameRaw);
  // The account's own name typed back: the desk has no name of its own.
  const sayName = typed && typed.toLowerCase() !== facts.accountName.trim().toLowerCase() ? typed : "";
  const name = sayName || facts.accountName;
  if (nameLooksUnfinished(name)) return { ok: false, error: "Type the name callers should hear — \"Smart Space Closet\"." };
  const current = await readDeskSettings(organizationId);
  // anyName: a ready hello follows whatever name it still carries — the account may have been renamed since the desk
  // was set up, and then the name of a minute ago (facts.name) is not the one in the hello (owner, 2026-11-22: the
  // name saved, "Callers now hear SmartSpace" on the screen, and the hello still "Hello, it's d").
  const profile = current.profile ? renameProfile(current.profile, facts.name, name, { anyName: true }) : null;
  await saveDeskSettings(organizationId, { ...current, sayName, profile, profileUpdatedAt: profile ? new Date().toISOString() : current.profileUpdatedAt });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Set the name the AI desk answers with to ${name}` });
  revalidatePath(SETTINGS_PATH);
  // Said only when it is so: a hello in the owner's own words that does not say the name stays theirs, and the card
  // offers the standard one beside it.
  const said = spokenName(name).replace(/\.+$/, "").toLowerCase();
  const follows = !profile || profile.greeting.toLowerCase().includes(said);
  return { ok: true, name, sayName, profile, helloFollows: follows, note: follows ? `Callers now hear "${spokenName(name)}".` : `The name is saved, but your hello is in your own words and doesn't say it. Press "Use the standard hello" above.` };
}

/* ── "READ MY WEBSITE" — ONE PATH, WITH A PREVIEW (2026-11-26) ───────────────────────────────────────────────────────
 * The AI desk audit of 2026-11-24: "one company-knowledge path with preview + Apply"; the owner: "do it". There were
 * two website buttons. "Read my website" (2026-11-21) only filled the description box. "Set up my desk from my
 * website" (owner, 2026-11-22: "when applying link of the web side let option to read from web side and pre fill smart
 * ai desk whats needed") read the site, preset the desk for its kind of business, wrote it up and SAVED — on the
 * company's calls that minute, with nothing shown first and a question asked only when a desk was already written.
 *
 * Now one button. previewDeskFromWebsite does all of that work and saves nothing: the draft waits beside the company
 * (SyncState `deskweb:<org>`, two hours) and the screen shows what the desk says now against what it would say.
 * applyDeskWebsite puts exactly that draft on the calls — never words sent back by the browser — onto the settings as
 * they are at that moment (a voice or an hours change made meanwhile stays). discardDeskWebsite drops it. The site's
 * own description comes back with the preview, for "only add it to my box".
 */

type WebsiteDraft = { at: string; site: string; pages: number; sayName: string; name: string; business: string; brief: string; profile: DeskProfile; review: DeskReviewItem[]; questions: string[]; samples: DeskFaq[] };
const websiteDraftKey = (organizationId: string) => `deskweb:${organizationId}`;

async function readWebsiteDraft(organizationId: string, now = new Date()): Promise<WebsiteDraft | null> {
  const row = await db.syncState.findUnique({ where: { key: websiteDraftKey(organizationId) }, select: { cursor: true } }).catch(() => null);
  if (!row) return null;
  try {
    const d = JSON.parse(row.cursor) as WebsiteDraft;
    const at = Date.parse(d.at);
    if (!d.profile || !Number.isFinite(at) || now.getTime() - at > WEBSITE_PREVIEW_MS) return null;
    return d;
  } catch {
    return null;
  }
}

/** The site, read and written up for the desk — shown, not saved. */
export async function previewDeskFromWebsite(websiteRaw?: string): Promise<DeskActionResult<{ preview: WebsitePreview; text: string }>> {
  const { organizationId, user } = await requireManager();
  const onFile = await companyFacts(organizationId);
  if (!onFile) return { ok: false, error: "Not found." };
  const site = await readSite(organizationId, user.id, onFile, websiteRaw);
  if (!site.ok) return site;
  const read = await readDeskSettings(organizationId);
  // The site's name for the company is used when the desk has none of its own and the account's is not a name to
  // answer the phone with, or is another name altogether.
  const same = (a: string, b: string) => spokenName(a).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === spokenName(b).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const sayName = read.sayName || (site.name && !nameLooksUnfinished(site.name) && !same(site.name, onFile.accountName) ? site.name : "");
  const facts: CompanyFacts = { ...onFile, name: sayName || onFile.accountName };
  const business = cleanBusiness(site.kind) || read.business || facts.trades.join(", ");
  if (business.length < 2) return { ok: false, error: `${site.site} doesn't say what kind of business this is — type it under "What kind of business are you?" and press Preset the desk.` };
  const { preset } = await buildPreset(organizationId, business, facts);
  const brief = site.text.slice(0, 4000);
  let profile = preset.profile;
  let questions: string[] = [];
  let samples: DeskFaq[] = [];
  try {
    await enforceRateLimit(`aidesk-compose:${organizationId}`, 30, HOUR, "desk rewrites");
    const composed = cleanCompose(await askJson(COMPOSE_SYSTEM, composePrompt(brief, facts, preset.profile), 0.3), preset.profile);
    profile = composed.profile;
    questions = composed.questions;
    samples = composed.samples;
  } catch (err) {
    return { ok: false, error: err instanceof Error && /Too many/.test(err.message) ? err.message : friendlyAIError(err, "writing the desk's instructions") };
  }
  // The hello is ours for this name, whatever the model made of it: a site never dictates how the phone is answered.
  profile = { ...profile, greeting: helloFor(facts) };
  const review = reviewAfterCompose(preset.profile, profile, preset.review);
  questions = uniq([...questions, ...gapQuestions(profile, new Set(review.map((r) => r.key)))]).slice(0, 6);
  const draft: WebsiteDraft = { at: new Date().toISOString(), site: site.site, pages: site.pages, sayName, name: facts.name, business, brief, profile, review, questions, samples };
  const key = websiteDraftKey(organizationId);
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(draft) }, update: { cursor: JSON.stringify(draft) } });
  const preview: WebsitePreview = {
    site: site.site,
    pages: site.pages,
    rows: websitePreviewRows({ name: onFile.name, business: read.profile ? read.business : "", profile: read.profile }, { name: facts.name, business, profile }),
    toCheck: review.length,
    replaces: Boolean(read.profile),
  };
  return { ok: true, preview, text: site.text };
}

/** "Apply to the desk": the draft the owner was shown goes on the calls. */
export async function applyDeskWebsite(): Promise<DeskActionResult<{ profile: DeskProfile; review: DeskReviewItem[]; questions: string[]; samples: DeskFaq[]; business: string; brief: string; name: string; sayName: string; site: string; pages: number }>> {
  const { organizationId, user } = await requireManager();
  const draft = await readWebsiteDraft(organizationId);
  if (!draft) return { ok: false, error: "That preview is no longer here — read your website again." };
  const read = await readDeskSettings(organizationId);
  const { sayName, business, brief, profile, review, questions, samples } = draft;
  await saveDeskSettings(organizationId, { ...read, sayName, business, brief, profile, review, questions, profileUpdatedAt: new Date().toISOString() });
  await db.syncState.deleteMany({ where: { key: websiteDraftKey(organizationId) } }).catch(() => null);
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Set the AI desk up from ${draft.site} (${business})` });
  revalidatePath(SETTINGS_PATH);
  const named = spokenName(draft.name);
  return { ok: true, profile, review, questions, samples, business, brief, name: draft.name, sayName, site: draft.site, pages: draft.pages, note: `Applied from ${draft.site}: the desk answers as ${named} (${business.toLowerCase()}) and is on your calls now. ${review.length ? `${review.length} part${review.length === 1 ? " is" : "s are"} highlighted below to look over when you have a minute.` : "Nothing left to check."}` };
}

/** "Discard": the draft is dropped; the desk is as it was. */
export async function discardDeskWebsite(): Promise<DeskActionResult> {
  const { organizationId } = await requireManager();
  await db.syncState.deleteMany({ where: { key: websiteDraftKey(organizationId) } }).catch(() => null);
  return { ok: true };
}

/**
 * The profile as edited on the page. `stillToCheck` = the marked parts the owner has not looked at yet (their keys);
 * the page can only clear marks, never add one. Left out, the marks stay as they were.
 */
export async function saveDeskProfile(raw: unknown, stillToCheck?: unknown, briefRaw?: unknown): Promise<DeskActionResult<{ questions: string[]; review: DeskReviewItem[] }>> {
  const { organizationId, user } = await requireManager();
  const read = await readDeskSettings(organizationId);
  // The description typed under "Describe your business" is kept with the instructions (2026-11-11) — it used to be
  // saved only by Write it professionally, so leaving the page lost it.
  const current = typeof briefRaw === "string" ? { ...read, brief: briefRaw.replace(/\r/g, "").trim().slice(0, 4000) } : read;
  const profile = cleanProfile(raw, current.profile ?? EMPTY_PROFILE);
  if (!profile.greeting.trim()) return { ok: false, error: "The desk needs a greeting." };
  const keep = Array.isArray(stillToCheck) ? new Set(stillToCheck.filter((k): k is string => typeof k === "string")) : null;
  const review = pruneReview(keep ? current.review.filter((r) => keep.has(r.key)) : current.review, profile);
  const questions = gapQuestions(profile, new Set(review.map((r) => r.key)));
  await saveDeskSettings(organizationId, { ...current, profile, review, profileUpdatedAt: new Date().toISOString(), questions });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: review.length ? `Edited the AI desk's instructions (${review.length} still to check)` : "Checked and saved the AI desk's instructions" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, questions, review, note: review.length ? `Saved. ${review.length} part${review.length === 1 ? "" : "s"} still to check.` : "Saved — everything checked." };
}

/**
 * Pause the desk, or turn it back on (owner, 2026-11-11 — there was no off switch). Paused, calls go the way they do
 * when the minutes are out (lib/aiDesk/calls): the company phone, else a message; the desk calls no leads.
 */
export async function setDeskPaused(pausedRaw: boolean): Promise<DeskActionResult<{ paused: boolean }>> {
  const { organizationId, user } = await requireManager();
  const paused = pausedRaw === true;
  const current = await readDeskSettings(organizationId);
  if (current.paused !== paused) await saveDeskSettings(organizationId, { ...current, paused });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: paused ? "Paused the AI desk" : "Turned the AI desk back on" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  return { ok: true, paused, note: paused ? "Paused. Calls ring your phone or take a message until you turn the desk back on." : "The desk is back on." };
}

/** Who answers: the desk every call, or the company phone first. */
export async function setDeskMode(mode: DeskMode): Promise<DeskActionResult> {
  const { organizationId, user } = await requireManager();
  if (!(DESK_MODES as readonly string[]).includes(mode)) return { ok: false, error: "Unknown setting." };
  const current = await readDeskSettings(organizationId);
  await saveDeskSettings(organizationId, { ...current, mode });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: mode === "ANSWER" ? "The AI desk answers every call" : "Calls ring the company phone first; the AI desk takes what is missed" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, note: mode === "ANSWER" ? "The desk answers every call." : "Your phone rings first. The desk takes the calls nobody picks up." };
}

/**
 * When the desk answers (owner, 2026-11-22: "can't find where to set in the AI desk time to call to AI desk from what
 * time to what time or 24 hours any time"): any time, or only the hours picked for each day, on the company's clock.
 * Outside them a call goes as when the desk is paused (lib/aiDesk/calls): the company phone, else a message.
 */
export async function setDeskAnswerHours(raw: unknown): Promise<DeskActionResult<{ answerHours: DeskAnswerHours }>> {
  const { organizationId, user } = await requireManager();
  const checked = checkAnswerHours(raw);
  if (!checked.ok) return checked;
  const answerHours = checked.hours;
  const current = await readDeskSettings(organizationId);
  await saveDeskSettings(organizationId, { ...current, answerHours });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: answerHours.limited ? `The AI desk answers only in these hours: ${answerHoursWords(answerHours)}` : "The AI desk answers at any time (24 hours)" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  return { ok: true, answerHours, note: answerHours.limited ? "Saved. The desk answers only in these hours." : "Saved. The desk answers any time, day and night." };
}

/** "Try it": what the desk would say to this question, from its instructions as saved. */
export async function askDesk(questionRaw: string): Promise<DeskActionResult<{ answer: string }>> {
  const { organizationId } = await requireManager();
  const question = (questionRaw ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (question.length < 2) return { ok: false, error: "Ask something a caller would." };
  if (!isOpenAIEnabled()) return { ok: false, error: "Trying the desk needs the AI service, which is not set up on this workspace." };
  try {
    await enforceRateLimit(`aidesk-ask:${organizationId}`, 60, HOUR, "desk questions");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many questions." };
  }
  const [facts, settings] = await Promise.all([companyFacts(organizationId), readDeskSettings(organizationId)]);
  if (!facts) return { ok: false, error: "Not found." };
  // An approved Wisetack company says yes to financing (lib/financing/desk).
  const profile = withFinancingAnswer(settings.profile ?? profileFromFacts(facts), await deskFinancingAnswer(organizationId));
  try {
    const o = await askJson(`${deskInstructions(profile, facts, settings.mode, settings.forwarding)}\n\n${ASK_FORMAT}`, `A caller says: «${question}»`, 0.4);
    const answer = o && typeof o === "object" && typeof (o as { answer?: unknown }).answer === "string" ? (o as { answer: string }).answer.trim().slice(0, 500) : "";
    if (!answer) return { ok: false, error: "The desk gave no answer — try again." };
    return { ok: true, answer };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "asking the desk") };
  }
}

/* ── the voice ─────────────────────────────────────────────────────────────── */

export async function setDeskVoice(voice: DeskVoice): Promise<DeskActionResult> {
  const { organizationId, user } = await requireManager();
  if (!(VOICES as readonly string[]).includes(voice)) return { ok: false, error: "Unknown voice." };
  const current = await readDeskSettings(organizationId);
  await saveDeskSettings(organizationId, { ...current, voice });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `The AI desk speaks with the ${voice} voice` });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, note: `The desk speaks with ${voice}.` };
}

/** The greeting said in a voice — an MP3 (base64) for the page to play. */
/** How long the desk waits on a caller's unfinished thought (lib/aiDesk/shared DESK_LISTEN). */
export async function setDeskListen(listen: DeskListen): Promise<DeskActionResult> {
  const { organizationId, user } = await requireManager();
  if (!(DESK_LISTEN as readonly string[]).includes(listen)) return { ok: false, error: "Unknown choice." };
  const current = await readDeskSettings(organizationId);
  if (current.listen === listen) return { ok: true };
  await saveDeskSettings(organizationId, { ...current, listen });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Set how the AI desk listens to "${LISTEN_WORDS[listen].label}"` });
  revalidatePath(SETTINGS_PATH);
  return { ok: true };
}

/** The greeting in a voice, to choose one. `type`: the sound's kind (2026-12-09: the new voice answers a WAV —
 *  lib/sdk/speech; the old one an mp3). */
export async function previewDeskVoice(voice: DeskVoice): Promise<DeskActionResult<{ audio: string; type: string }>> {
  const { organizationId } = await requireManager();
  if (!(VOICES as readonly string[]).includes(voice)) return { ok: false, error: "Unknown voice." };
  if (!isOpenAIEnabled()) return { ok: false, error: "Hearing the voices needs the AI service, which is not set up on this workspace." };
  try {
    await enforceRateLimit(`aidesk-hear:${organizationId}`, 40, HOUR, "voice previews");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many previews." };
  }
  const [facts, settings] = await Promise.all([companyFacts(organizationId), readDeskSettings(organizationId)]);
  if (!facts) return { ok: false, error: "Not found." };
  const greeting = (settings.profile ?? profileFromFacts(facts)).greeting.trim().slice(0, 300) || helloFor(facts);
  try {
    // (gpt-4o-mini-tts stops on 2027-01-06: lib/sdk/speech makes it — the new voice for platform admins first)
    const out = await makeSpeech({ text: greeting, voice, how: "A warm, confident front-desk person answering the company phone — natural, unhurried, a smile in the voice.", admin: await requestIsPlatformAdmin().catch(() => false) });
    const audio = Buffer.from(out.audio).toString("base64");
    if (!audio) return { ok: false, error: "No audio came back — try again." };
    void notePaidCall("openai", "tts-preview", { orgId: organizationId, cents: speechCents(out.way, greeting) }).catch(() => null);
    return { ok: true, audio, type: out.type };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "playing the voice") };
  }
}

/* ── test it here ───────────────────────────────────────────────────────────── */

/** `greeting`: the hello the browser has the desk say first, word for word (lib/aiDesk/testCall greetFirst). */
export type DeskTestStart = { key: string; expiresAt: number; callsUrl: string; model: string; maxSeconds: number; greeting: string };

const openAIBase = () => (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
const realtimeApi = (): RealtimeApi => (process.env.REALTIME_API === "beta" ? "beta" : "ga");
/** The same variable the voice server reads on Fly — set it in both places to change the model. */
// (from 2027-01-20 the model OpenAI names in its place — as the phone server does, voice/models.mjs)
const voiceModel = () => modelOnTheDay(process.env.VOICE_MODEL?.trim() || DEFAULT_VOICE_MODEL, new Date());

/** A one-session key for the browser to call the desk over WebRTC, with the desk's instructions and voice on it. */
export async function startDeskTest(): Promise<DeskActionResult<DeskTestStart>> {
  const { organizationId, user } = await requireManager();
  if (!isOpenAIEnabled()) return { ok: false, error: "Testing the desk needs the AI service, which is not set up on this workspace." };
  try {
    await enforceRateLimit(`aidesk-test:${organizationId}`, 20, HOUR, "test calls");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many test calls." };
  }
  const [facts, settings, balance] = await Promise.all([companyFacts(organizationId), readDeskSettings(organizationId), deskBalanceFor(organizationId)]);
  if (!facts) return { ok: false, error: "Not found." };
  // A test costs minutes like a call: none left, no test.
  if (balance.out) return { ok: false, error: `The desk is out of minutes — add ${DESK_PACK.minutes} minutes below, then test it.` };
  // An approved Wisetack company says yes to financing (lib/financing/desk).
  const profile = withFinancingAnswer(settings.profile ?? profileFromFacts(facts), await deskFinancingAnswer(organizationId));
  const nowWords = new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: facts.timezone });
  const instructions = [deskInstructions(profile, facts, settings.mode, settings.forwarding), "", `THIS CALL: it is ${nowWords} (${facts.timezone}). ${TEST_NOTE}`, "Offer only times that open_times or check_time returns, and book only with book_visit."].join("\n");
  const api = realtimeApi();
  const model = voiceModel();
  const url = `${openAIBase()}/realtime/${api === "beta" ? "sessions" : "client_secrets"}`;
  // The test listens the way the phone desk does (the company's choice) and its note-taker is told the company's
  // languages; an API that will not take that is asked again with the pause rule and no language, as the test ran
  // before — the test still happens.
  const transcribe = transcribeBrief(profile.languages);
  const mint = (eagerness: "low" | "medium" | "high" | null, plain = false) => {
    const session = testSession({ instructions, voice: settings.voice, model, api, eagerness, transcribe: plain ? null : transcribe });
    return fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json", "OpenAI-Safety-Identifier": createHash("sha256").update(organizationId).digest("hex").slice(0, 40) },
      body: JSON.stringify(api === "beta" ? session : { expires_after: { anchor: "created_at", seconds: 600 }, session }),
    });
  };
  try {
    let res = await mint(api === "beta" ? null : listenBrief(settings.listen).eagerness);
    if (!res.ok && res.status === 400) {
      console.warn("[aiDesk] the test's session was refused, asking again as it ran before:", (await res.text()).slice(0, 300));
      res = await mint(null, true);
    }
    if (!res.ok) {
      console.error("[aiDesk] test key refused", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: "The call could not be set up right now. Try again in a minute." };
    }
    const j = (await res.json()) as { value?: string; expires_at?: number; client_secret?: { value?: string; expires_at?: number } };
    const key = j.value ?? j.client_secret?.value;
    if (!key) return { ok: false, error: "The call could not be set up right now." };
    await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: "Called the AI desk from the browser to test it" });
    return { ok: true, key, expiresAt: j.expires_at ?? j.client_secret?.expires_at ?? 0, callsUrl: realtimeCallsUrl(api, model), model, maxSeconds: Math.max(60, Math.min(300, balance.remainingSeconds)), greeting: profile.greeting };
  } catch (err) {
    return { ok: false, error: friendlyAIError(err, "setting up the test call") };
  }
}

/** What goes back to the model, and the line the panel shows for it. */
export type DeskTestToolResult = { output: unknown; line: string | null };

/** A tool the desk called on a test: the calendar's real open times; everything else only in words. */
export async function deskTestTool(name: string, args: Record<string, unknown>): Promise<DeskActionResult<DeskTestToolResult>> {
  const { organizationId } = await requireManager();
  const a = args && typeof args === "object" ? args : {};
  const str = (k: string, max = 200) => (typeof a[k] === "string" ? (a[k] as string).trim().slice(0, max) : "");
  if (!(TEST_TOOL_NAMES as readonly string[]).includes(name)) return { ok: true, output: { error: `unknown tool ${name}` }, line: null };
  switch (name) {
    case "open_times": {
      const days = typeof a.days === "number" && Number.isFinite(a.days) ? a.days : 7;
      const r = await openTimes(organizationId, str("service") || null, days);
      return { ok: true, output: r.ok ? { times: r.times, note: r.note } : { error: r.error }, line: r.ok ? `The desk looked up open times — ${r.times.length} to offer.` : `The desk looked up open times — ${r.error}` };
    }
    case "check_time": {
      const r = await checkTime(organizationId, { service: str("service") || null, day: str("day", 80) || null, time: str("time", 40) || null, part: str("part", 20) || null });
      if (!r.ok) return { ok: true, output: { error: r.error }, line: `The desk checked a time the caller asked for — ${r.error}` };
      return {
        ok: true,
        output: { asked: r.asked, open: r.open, ...(r.time ? { time: r.time } : {}), ...(r.nearest.length ? { nearest: r.nearest } : {}), note: r.note, say: r.say },
        line: r.open ? `The desk checked ${r.asked} — open.` : `The desk checked ${r.asked} — not open; ${r.nearest.length} nearby to offer.`,
      };
    }
    case "book_visit": {
      const facts = await companyFacts(organizationId);
      const when = timeIdWords(str("time_id", 120), facts?.timezone ?? "America/New_York");
      if (!when) return { ok: true, output: { error: "Pick one of the open times first." }, line: null };
      const who = str("name", 80) || "the caller";
      return { ok: true, output: { booked: true, when, test: "This is a test call: nothing was saved. Confirm the visit to the caller as you would." }, line: `The desk would book ${who} for ${when} — a test, nothing saved.` };
    }
    case "take_message": {
      const who = str("name", 80) || "the caller";
      const about = str("about", 200);
      return { ok: true, output: { taken: true, test: "This is a test call: nothing was saved." }, line: `The desk would take a message from ${who}${about ? `: ${about}` : ""} — a test, nothing saved.` };
    }
    case "transfer_call":
      return { ok: true, output: { transferring: true, say: "Tell the caller you are putting them through now, briefly.", test: "This is a test call: no phone rings." }, line: "The desk would ring your phone now — a test, nothing rang." };
    default:
      return { ok: true, output: { ending: true, say: "Say goodbye briefly." }, line: null };
  }
}

/** The test is over: its seconds join the month's minutes. */
export async function endDeskTest(secondsRaw: number): Promise<DeskActionResult<{ minutes: number }>> {
  const { organizationId } = await requireManager();
  const seconds = Math.max(0, Math.min(3600, Math.round(Number(secondsRaw) || 0)));
  const use = await noteDeskUse(organizationId, { testSeconds: seconds, tests: 1 });
  const balance = await settleDeskUse(organizationId);
  void notePaidCall("openai", "realtime-minute", { units: Math.max(1, Math.ceil(seconds / 60)), orgId: organizationId }).catch(() => null);
  revalidatePath(SETTINGS_PATH);
  return { ok: true, minutes: minutesOf(use.callSeconds + use.testSeconds), note: `Test call · ${clock(seconds)} — counted in this month's minutes${balance ? ` · ${minutesLeftWords(balance).toLowerCase()}` : ""}.` };
}

/* ── the numbers, the forwarding, the clock, the calendar (the setup's steps 1 and 3) ── */

/** How the company's own phone reaches the desk — set at the carrier; the desk only needs to know. */
export async function setDeskForwarding(forwarding: DeskForwarding): Promise<DeskActionResult> {
  const { organizationId, user } = await requireManager();
  if (!(DESK_FORWARDING as readonly string[]).includes(forwarding)) return { ok: false, error: "Unknown setting." };
  const current = await readDeskSettings(organizationId);
  // A phone that forwards every call cannot ring first: it would forward straight back to the desk.
  const mode: DeskMode = forwarding === "all" ? "ANSWER" : current.mode;
  await saveDeskSettings(organizationId, { ...current, forwarding, mode });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: forwarding === "none" ? "The company phone does not forward to the AI desk" : forwarding === "all" ? "The company phone forwards every call to the AI desk" : "The company phone forwards missed calls to the AI desk" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  return { ok: true, note: forwarding === "all" ? "Noted: the desk takes messages instead of transferring, since a transfer would ring itself." : "Saved." };
}

/* ── does the business phone really forward? (2026-10-14) ───────────────────── */

/**
 * The forwarding test: JobFlex calls the business phone from the desk's number. Forwarding on, the call comes straight
 * back to the desk and the check says it works; forwarding off, the phone rings (lib/aiDesk/forwardTest). The page
 * then polls readDeskForwarding.
 */
export async function testDeskForwarding(): Promise<DeskActionResult<{ check: ForwardCheck }>> {
  const { organizationId, user } = await requireManager();
  try {
    await enforceRateLimit(`aidesk-fwdtest:${organizationId}`, 8, HOUR, "forwarding tests");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Too many tests — try again later." };
  }
  const base = (process.env.TWILIO_APP_URL ?? (await appBaseUrl())).replace(/\/$/, "");
  const r = await startForwardTest(organizationId, base);
  if (!r.ok) return r;
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: "Tested the AI desk's call forwarding" });
  return { ok: true, check: r.check };
}

/** Where the forwarding check stands (the page polls it while the test call runs). */
export async function readDeskForwarding(): Promise<{ check: ForwardCheck | null }> {
  const { organizationId } = await requireManager();
  return { check: await currentForwardCheck(organizationId) };
}

/** The owner checked it themselves: they called the business phone and the desk answered — or their phone rang. */
export async function confirmDeskForwarding(works: boolean): Promise<DeskActionResult<{ check: ForwardCheck }>> {
  const { organizationId, user } = await requireManager();
  const [desk, org, deskNumber] = await Promise.all([readDeskSettings(organizationId), db.organization.findUnique({ where: { id: organizationId }, select: { phone: true } }), deskNumberFor(organizationId)]);
  const phone = toE164(org?.phone ?? "");
  if (desk.forwarding === "none" || !phone || !deskNumber) return { ok: false, error: "Pick how your number forwards, and add your business phone, first." };
  const check = await noteForwardCheck(organizationId, desk.forwarding, phone, deskNumber, works ? "works" : "rang", "manual");
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: works ? "Confirmed the business phone forwards to the AI desk" : "Noted the business phone does not forward to the AI desk yet" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, check, note: works ? "Noted — forwarding works." : "Noted — dial your carrier's code, then test again." };
}

/** The number customers call the company on — the one the desk rings or hands calls to (Organization.phone). */
export async function setBusinessPhone(raw: string): Promise<DeskActionResult<{ phone: string | null }>> {
  const { organizationId, user } = await requireManager();
  const typed = (raw ?? "").trim().slice(0, 40);
  if (typed && !toE164(typed)) return { ok: false, error: "That is not a phone number — digits with the area code, like (425) 555-0100." };
  await db.organization.update({ where: { id: organizationId }, data: { phone: typed || null } });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: typed ? `The company phone for the AI desk is ${typed}` : "The company phone was removed from the AI desk" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  return { ok: true, phone: typed || null, note: "Saved." };
}

/**
 * The company's time zone — the clock the desk tells callers and books by. A person's pick is kept as theirs
 * (lib/companyClockServer): the address never moves it again, and nobody is asked about it a second time.
 * `onOldClock`: the visits still ahead that were booked on the zone before — their callers were told that clock's
 * reading, so the calendar now shows them hours off until they are moved (moveClockVisits).
 */
export async function setCompanyTimezone(tz: string): Promise<DeskActionResult<{ timezone: string; onOldClock: OldClockVisit[] }>> {
  const { organizationId, user } = await requireManager();
  const timezone = (tz ?? "").trim().slice(0, 80);
  if (!timezone || !validTimezone(timezone)) return { ok: false, error: "Pick a time zone from the list." };
  const before = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  const previous = before?.timezone || DEFAULT_TIMEZONE;
  await db.organization.update({ where: { id: organizationId }, data: { timezone } });
  await chooseCompanyClock(organizationId, timezone, user.id, previous);
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: previous !== timezone ? `The company's clock is now ${zoneName(timezone)} (it was ${zoneName(previous)})` : `The company's clock stays on ${zoneName(timezone)}` });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard/phone");
  const old = previous !== timezone ? await visitsOnOldClock(organizationId).catch(() => null) : null;
  return { ok: true, timezone, onOldClock: old?.visits ?? [], note: "Saved." };
}

/** "Keep it": the zone the company has is the right one, said by a person — the question is not asked again. */
export async function keepCompanyClock(): Promise<DeskActionResult<{ timezone: string }>> {
  const { organizationId, user } = await requireManager();
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  const timezone = org?.timezone || DEFAULT_TIMEZONE;
  await chooseCompanyClock(organizationId, timezone, user.id, null);
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `The company's clock stays on ${zoneName(timezone)}` });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard/phone");
  return { ok: true, timezone, note: "Kept." };
}

/** The visits booked on the old clock go to the reading their callers were told, on the new one — or, `move` false,
 *  stay where they are. Either way the answer is kept, and they are not listed again. */
export async function moveClockVisits(move: boolean): Promise<DeskActionResult<{ moved: number }>> {
  const { organizationId, user } = await requireManager();
  const moved = await settleOldClockVisits(organizationId, move === true);
  if (moved) await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `${moved} booked visit${moved === 1 ? "" : "s"} moved to the time the customer was told, on the company's new clock` });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard/phone");
  return { ok: true, moved, note: moved ? `Moved ${moved} visit${moved === 1 ? "" : "s"}.` : "Nothing to move." };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const VISIT_MINUTES = [15, 30, 45, 60, 90, 120, 180, 240] as const;

/**
 * The hours the desk books in and the visits it offers (2026-11-11), saved into the same booking settings the
 * calendar and the desk read (lib/booking). They used to be changed only on the Online booking page, which is early
 * access — so customers could not change them at all. A visit kept from before keeps its questions and kind.
 */
export async function saveDeskBooking(raw: unknown): Promise<DeskActionResult<{ hours: Array<DayHours | null>; enabled: boolean }>> {
  const { organizationId, user } = await requireManager();
  const r = (raw && typeof raw === "object" ? raw : {}) as { enabled?: unknown; hours?: unknown; visits?: unknown };
  if (!Array.isArray(r.hours) || r.hours.length !== 7) return { ok: false, error: "Check the hours, then save again." };
  const hours: Array<DayHours | null> = [];
  for (const h of r.hours as unknown[]) {
    if (h === null) {
      hours.push(null);
      continue;
    }
    const o = h as { open?: unknown; close?: unknown };
    const open = String(o?.open ?? ""), close = String(o?.close ?? "");
    if (!HHMM.test(open) || !HHMM.test(close)) return { ok: false, error: "Each open day needs a start and an end time." };
    if (open >= close) return { ok: false, error: "Each open day has to end after it starts." };
    hours.push({ open, close });
  }
  const visitsIn = Array.isArray(r.visits) ? (r.visits as unknown[]) : [];
  if (!visitsIn.length) return { ok: false, error: "Keep at least one visit the desk can book." };
  if (visitsIn.length > 12) return { ok: false, error: "Up to 12 visits." };
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { tradeTypesJson: true, bookingSettingsJson: true } });
  if (!org) return { ok: false, error: "No company." };
  const cur = bookingSettingsOf(org);
  const byKey = new Map(cur.services.map((x) => [x.key, x]));
  const used = new Set<string>();
  const services: BookingService[] = [];
  for (const v of visitsIn) {
    const o = (v && typeof v === "object" ? v : {}) as { key?: unknown; label?: unknown; minutes?: unknown; priceText?: unknown };
    const label = String(o.label ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (label.length < 2) return { ok: false, error: "Every visit needs a name." };
    const minutes = Number(o.minutes);
    if (!(VISIT_MINUTES as readonly number[]).includes(minutes)) return { ok: false, error: `Pick how long "${label}" takes.` };
    const priceText = String(o.priceText ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "We'll confirm";
    const old = typeof o.key === "string" ? byKey.get(o.key) : undefined;
    if (old && !used.has(old.key)) {
      used.add(old.key);
      services.push({ ...old, label, minutes, priceText });
      continue;
    }
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 36) || "visit";
    let key = base;
    for (let n = 2; used.has(key) || byKey.has(key); n++) key = `${base}-${n}`;
    used.add(key);
    services.push({ key, label, kind: /estimat|inspect|quote|consult|measure/i.test(label) ? "estimate" : "other", minutes, priceText, trade: cur.services[0]?.trade ?? "General" });
  }
  const enabled = r.enabled !== false;
  await saveBookingSettings(organizationId, { ...cur, enabled, hours, services });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: enabled ? "Changed the hours and visits the AI desk books" : "Turned off booking — the AI desk takes messages" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  revalidatePath("/dashboard/calendar");
  return { ok: true, hours, enabled, note: enabled ? "Saved. The desk books from these hours and visits." : "Saved. Booking is off — the desk takes messages." };
}

/** The next open times the desk would offer a caller right now — the calendar's, in the company's zone. */
export async function previewDeskTimes(): Promise<DeskActionResult<{ enabled: boolean; times: Array<{ id: string; label: string }>; note: string | null }>> {
  const { organizationId } = await requireManager();
  const r = await openTimes(organizationId, null, 7);
  if (!r.ok) return { ok: true, enabled: !/does not book visits by phone/.test(r.error), times: [], note: r.error };
  return { ok: true, enabled: true, times: r.times.map((t) => ({ id: t.id, label: t.label })), note: r.note };
}

/* ── minutes and packs ───────────────────────────────────────────────────── */

const NO_BILLING = "Billing is not set up on this workspace, so packs can't be bought here.";
const PACK_FAILED = "The purchase could not go through. Try again in a minute.";

async function packBuyer() {
  const ctx = await requireManager();
  return { organizationId: ctx.organizationId, userId: ctx.user.id, email: ctx.user.email ?? null };
}

/** "Add 300 minutes": a card to confirm, or Stripe Checkout. */
export async function startDeskPack(): Promise<PackStep> {
  const buyer = await packBuyer();
  try {
    return await startPackPurchase(buyer, await appBaseUrl());
  } catch (err) {
    console.warn("[aiDesk] pack purchase could not start:", err);
    return { kind: "no-billing", reason: err instanceof IntegrationDisabledError ? NO_BILLING : PACK_FAILED };
  }
}

/** "Charge $29 to Visa •4242" confirmed. */
export async function chargeDeskPack(): Promise<PackStep> {
  const buyer = await packBuyer();
  try {
    const step = await chargePackOnFile(buyer, await appBaseUrl());
    if (step.kind === "added") {
      revalidatePath(SETTINGS_PATH);
      revalidatePath("/dashboard/phone");
    }
    return step;
  } catch (err) {
    console.warn("[aiDesk] pack charge failed:", err);
    return { kind: "no-billing", reason: err instanceof IntegrationDisabledError ? NO_BILLING : PACK_FAILED };
  }
}

/** Back from Stripe Checkout (`?pane=desk&pack_paid=1&session_id=…`). */
export async function finishDeskPackCheckout(sessionId: string): Promise<{ status: "added" | "pending" | "invalid" | "failed"; balance?: DeskBalance; history?: DeskPackRecord[] }> {
  const { organizationId } = await requireManager();
  try {
    const r = await finishPackCheckout(organizationId, String(sessionId ?? ""));
    if (r.status !== "added") return { status: r.status };
    revalidatePath(SETTINGS_PATH);
    revalidatePath("/dashboard/phone");
    const [balance, packs] = await Promise.all([deskBalanceFor(organizationId), readDeskPacks(organizationId)]);
    return { status: "added", balance, history: packs.history };
  } catch (err) {
    console.warn("[aiDesk] pack checkout return failed:", err);
    return { status: "failed" };
  }
}

/** When the desk runs out, buy a pack with the card on file without asking. */
export async function setDeskAutoTopUp(on: boolean): Promise<DeskActionResult<{ autoTopUp: boolean }>> {
  const { organizationId, user } = await requireManager();
  const packs = await setAutoTopUp(organizationId, on === true);
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: packs.autoTopUp ? `Auto top-up on: ${DESK_PACK.minutes} AI desk minutes (${dollars(DESK_PACK.cents)}) when the desk runs out` : "Auto top-up off for the AI desk" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, autoTopUp: packs.autoTopUp, note: packs.autoTopUp ? "Auto top-up is on." : "Auto top-up is off." };
}

/**
 * "Call new leads" (owner, 2026-10-31; lib/aiDesk/leadCalls): on or off, and how long a new lead waits for a person
 * before the desk calls it. Turning it on asks the same things a call needs — a live desk with its number, the
 * business written, minutes — so it is never "on" for a desk that cannot dial. `hoursRaw` (owner, 2026-11-22): the
 * hours and days the automatic call keeps to, inside 8 AM–8 PM; left out, they stay as they are.
 */
export async function setDeskLeadCalls(onRaw: boolean, afterMinutesRaw: number, hoursRaw?: unknown): Promise<DeskActionResult<{ leadCalls: DeskLeadCalls }>> {
  const { organizationId, user } = await requireManager();
  const current = await readDeskSettings(organizationId);
  let hours = current.leadCalls.hours;
  if (hoursRaw !== undefined) {
    const checked = checkLeadCallHours(hoursRaw);
    if (!checked.ok) return checked;
    hours = checked.hours;
  }
  const leadCalls = cleanLeadCalls({ on: onRaw === true, afterMinutes: afterMinutesRaw, hours });
  if (leadCalls.on) {
    const ready = await leadCallReadiness(organizationId);
    if (!ready.ok) return { ok: false, error: ready.why };
  }
  await saveDeskSettings(organizationId, { ...current, leadCalls });
  const w = leadCallHoursWords(leadCalls.hours);
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: leadCalls.on ? `The AI desk calls new leads nobody reached within ${leadCalls.afterMinutes} minutes (${w.hours}, ${w.days})` : "The AI desk no longer calls new leads by itself" });
  revalidatePath(SETTINGS_PATH);
  return { ok: true, leadCalls, note: leadCalls.on ? `On. A new lead nobody reached in ${leadCalls.afterMinutes} minutes gets one call from the desk, ${w.hours}, ${w.days}.` : hoursRaw !== undefined ? `Saved: ${w.hours}, ${w.days}. The switch is off, so the desk calls a lead only when someone presses the button on its page.` : "Off. The desk calls a lead only when someone presses the button on its page." };
}

/** Call backs by the desk itself (owner, 2026-11-23): on, a caller who asks "call me back in five minutes" is called
 *  by the desk at that time; off, the desk names no time and takes a message for the team. */
export async function setDeskCallBacks(onRaw: boolean): Promise<DeskActionResult<{ on: boolean }>> {
  const { organizationId, user } = await requireManager();
  const current = await readDeskSettings(organizationId);
  const on = onRaw === true;
  await saveDeskSettings(organizationId, { ...current, callBacks: { on } });
  await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: on ? "The AI desk calls a caller back itself when they ask for a call back" : "The AI desk no longer calls callers back itself — it takes a message for the team" });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/dashboard/phone");
  return { ok: true, on, note: on ? "On. When a caller asks to be called back at a time, the desk calls them then — between 8 AM and 8 PM." : "Off. The desk promises no time: it takes the message and says your team will call back." };
}
