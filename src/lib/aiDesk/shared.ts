// THE AI DESK — what a company's number does with a call. Pure, browser-safe.
//
// One number per company (lib/sms/registration buys it): it answers calls the day it is
// bought, and texts once the carriers approve it. This is the calls half. The settings
// live in SyncState `aidesk:<orgId>` as JSON — no schema change, like the registration.
//
//   ANSWER   JobFlex's phone assistant takes the call (today: it takes a message and
//            writes it up — the live desk comes with the voice server)
//   FORWARD  the call rings the company's own phone; a call nobody picks up goes to
//            the assistant's voicemail

import { cleanProfile, EMPTY_PROFILE, upgradeGreeting, type DeskProfile } from "./profile";
import { cleanReview, type DeskReviewItem } from "./tradeCore";
import { cleanAnswerHours, cleanLeadCallHours, DEFAULT_ANSWER_HOURS, DEFAULT_LEAD_CALL_HOURS, type DeskAnswerHours, type LeadCallHours } from "./answerHours";
import { cleanCallBacks, DEFAULT_CALL_BACKS, type DeskCallBacks } from "./callBackShared";

export const DESK_MODES = ["ANSWER", "FORWARD"] as const;
export type DeskMode = (typeof DESK_MODES)[number];

/** OpenAI's realtime voices. */
export const VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"] as const;
export type DeskVoice = (typeof VOICES)[number];

/** Each voice in a few words, for the picker. */
export const VOICE_WORDS: Record<DeskVoice, string> = {
  marin: "warm and clear — the one we recommend",
  cedar: "calm, a little deeper",
  alloy: "even and neutral",
  ash: "soft and low",
  ballad: "gentle, unhurried",
  coral: "bright and friendly",
  echo: "steady, matter-of-fact",
  sage: "light and easy",
  shimmer: "crisp, upbeat",
  verse: "expressive",
};

/**
 * HOW THE DESK LISTENS (owner, 2026-11-21: "it listens till the end … and it's very fast reacting"). The desk ends a
 * caller's turn by MEANING, not by a stopwatch: a finished sentence is answered at once; an unfinished one — "I was
 * thinking about, um…" — is waited for. What a company picks is how long it waits on an unfinished thought:
 *   patient   up to 8 seconds — callers who think out loud, an older clientele
 *   balanced  up to 4 seconds — the one we start with
 *   quick     up to 2 seconds — short, brisk calls
 * The voice server turns it into the realtime API's turn detection (voice/call.mjs listenFor); the browser's test
 * call listens the same way (lib/aiDesk/testCall).
 */
export const DESK_LISTEN = ["patient", "balanced", "quick"] as const;
export type DeskListen = (typeof DESK_LISTEN)[number];
export const LISTEN_WORDS: Record<DeskListen, { label: string; words: string }> = {
  patient: { label: "Patient", words: "waits longest when a caller stops to think — up to 8 seconds" },
  balanced: { label: "Balanced", words: "answers a finished sentence at once, waits up to 4 seconds on an unfinished one — the one we recommend" },
  quick: { label: "Quick", words: "answers fastest — waits only 2 seconds on an unfinished thought" },
};
const LISTEN_EAGERNESS: Record<DeskListen, "low" | "medium" | "high"> = { patient: "low", balanced: "medium", quick: "high" };
/** What the voice server is sent with a call's brief. */
export const listenBrief = (listen: DeskListen): { mode: "semantic"; eagerness: "low" | "medium" | "high" } => ({ mode: "semantic", eagerness: LISTEN_EAGERNESS[listen] ?? "medium" });

/**
 * WHAT THE CALL'S NOTE-TAKER IS TOLD TO EXPECT (owner's test call, 2026-11-22: "Иди" and "Kindion." in the transcript
 * of a call spoken in English). The desk hears the caller's audio itself; a second model writes the caller's words
 * down for the Phone page, and left to guess the language it writes a short or unclear sound in whichever language it
 * resembles. So it is told the languages the company named (the profile's Languages; none named = English):
 *   one language, one we know the code of   → that code, and the words are written in that language
 *   several, or one we do not know the code of → a line naming them, no language forced
 * A caller who speaks a language the company did not name is still answered by the desk; only the written record of
 * their side suffers — which is why the Languages box says to name every language callers speak.
 * The voice server shapes it for its transcriber (voice/call.mjs transcription, build 3); the browser's test call
 * does the same (lib/aiDesk/testCall).
 */
const LANGUAGES: ReadonlyArray<{ code: string; name: string; said: readonly string[] }> = [
  { code: "en", name: "English", said: ["english", "ingles", "английский"] },
  { code: "es", name: "Spanish", said: ["spanish", "espanol", "castellano", "испанский"] },
  { code: "ru", name: "Russian", said: ["russian", "русский"] },
  { code: "uk", name: "Ukrainian", said: ["ukrainian", "украинский", "українська"] },
  { code: "pt", name: "Portuguese", said: ["portuguese", "portugues"] },
  { code: "fr", name: "French", said: ["french", "francais"] },
  { code: "de", name: "German", said: ["german", "deutsch"] },
  { code: "it", name: "Italian", said: ["italian", "italiano"] },
  { code: "pl", name: "Polish", said: ["polish", "polski"] },
  { code: "zh", name: "Chinese", said: ["chinese", "mandarin", "cantonese", "中文", "普通话", "粤语"] },
  { code: "vi", name: "Vietnamese", said: ["vietnamese", "tieng viet"] },
  { code: "ko", name: "Korean", said: ["korean", "한국어"] },
  { code: "tl", name: "Tagalog", said: ["tagalog", "filipino"] },
  { code: "ar", name: "Arabic", said: ["arabic", "العربية"] },
  { code: "hi", name: "Hindi", said: ["hindi", "हिन्दी", "हिंदी"] },
  { code: "ja", name: "Japanese", said: ["japanese", "日本語"] },
];
/** Words an owner puts beside a language that name no other language ("Spanish (Mexico)", "some Spanish"). */
const LANGUAGE_FILLER = new Set("and or y e и some a little bit of basic fluent native only also we speak spoken bilingual both language languages limited conversational mexico mexican latin american us usa brazilian brazil simplified traditional".split(" "));
/** Lower case, accents off Latin letters only ("Español" → "espanol"; "русский" and "한국어" stay whole), punctuation to spaces. */
const languageKey = (line: string): string =>
  line
    .normalize("NFD")
    .replace(/([a-zA-Z])[\u0300-\u036f]+/g, "$1")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
/** The languages one line names, in the order written, and whether the line says anything else we cannot read
 *  ("English and Hmong" → English, rest: true — a language we have no code for must not be written as English). */
export function languagesIn(line: string): { found: Array<{ code: string; name: string }>; rest: boolean } {
  let left = ` ${languageKey(line)} `;
  const hits: Array<{ at: number; code: string; name: string }> = [];
  for (const l of LANGUAGES) {
    for (const said of l.said) {
      const at = left.indexOf(` ${said} `);
      if (at < 0) continue;
      if (!hits.some((h) => h.code === l.code)) hits.push({ at, code: l.code, name: l.name });
      left = left.split(` ${said} `).join("  ");
    }
  }
  const rest = left.split(" ").some((w) => w && !LANGUAGE_FILLER.has(w));
  return { found: hits.sort((x, y) => x.at - y.at).map(({ code, name }) => ({ code, name })), rest };
}
/** What the voice server is sent with a call's brief: `languages` — the codes, when every language named is one we
 *  know the code of; `prompt` — the line for the transcriber when there is more than one language, or one without a code. */
export type TranscribeBrief = { languages: string[]; prompt: string };
export function transcribeBrief(languages: readonly string[] | null | undefined): TranscribeBrief {
  const typed = (languages ?? [])
    .map((l) => String(l ?? "").replace(/[\r\n<>"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 5);
  const lines = typed.length ? typed : ["English"];
  const read = lines.map(languagesIn);
  const whole = read.every((r) => r.found.length > 0 && !r.rest);
  const codes = whole ? [...new Set(read.flatMap((r) => r.found.map((f) => f.code)))] : [];
  if (codes.length === 1) return { languages: codes, prompt: "" };
  // The names as English says them where we know them, the owner's own words where we do not.
  const names = [...new Set(read.flatMap((r, i) => (r.found.length > 0 && !r.rest ? r.found.map((f) => f.name) : [lines[i]])))];
  const words = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
  return { languages: codes, prompt: `The caller speaks ${words}.` };
}

/**
 * Whether the company's own phone forwards to the desk's number — set at the carrier, not
 * here; the desk only needs to know, because with "all" a transfer back to that phone would
 * ring the desk again.
 *   none    customers call the desk's number directly
 *   all     every call to the company phone forwards (*72) — the desk takes messages, never transfers
 *   missed  only unanswered calls forward (*71) — transfers still reach a person
 */
export const DESK_FORWARDING = ["none", "all", "missed"] as const;
export type DeskForwarding = (typeof DESK_FORWARDING)[number];

export type DeskSettings = {
  mode: DeskMode;
  forwarding: DeskForwarding;
  /** The voice the live desk speaks with. */
  voice: DeskVoice;
  /** How long it waits on a caller's unfinished thought (DESK_LISTEN). */
  listen: DeskListen;
  /** What the owner typed or said about the company, as they said it. */
  brief: string;
  /** The desk's profile (lib/aiDesk/profile) — null until written. */
  profile: DeskProfile | null;
  profileUpdatedAt: string | null;
  /** What the desk still cannot answer — questions for the owner. */
  questions: string[];
  /** The kind of business, as the contractor typed it ("roofing, gutters") — what the desk was preset for. */
  business: string;
  /** The name callers hear, when it is not the account's own business name (owner, 2026-11-22: the account was saved
   *  as "d" and the desk said "Hello, it's D" — "should say hello smartspace closet"). "" = the account's name. */
  sayName: string;
  /** The parts of the profile the contractor should still check (lib/aiDesk/tradePresets), highlighted until they do. */
  review: DeskReviewItem[];
  /** The desk calls new leads (owner, 2026-10-31; lib/aiDesk/leadCalls): a lead with a phone that nobody reached
   *  `afterMinutes` after it came in gets one call, inside calling hours. Off until the owner turns it on. */
  leadCalls: DeskLeadCalls;
  /** The desk calls a caller back itself when they ask for it (owner, 2026-11-23; lib/aiDesk/callBack) — on until the
   *  owner turns it off; off, the desk promises no time and takes a message for the team. */
  callBacks: DeskCallBacks;
  /** Paused by the owner (2026-11-11): calls go as when the minutes are out — the company phone, else a message —
   *  and the desk calls no leads, until it is turned back on. Nothing else changes. */
  paused: boolean;
  /** When the desk answers (owner, 2026-11-22; lib/aiDesk/answerHours): any time, or only the hours picked for each
   *  day — outside them a call goes as when the desk is paused. */
  answerHours: DeskAnswerHours;
};

/** `hours`: when the automatic call may be placed (lib/aiDesk/answerHours LeadCallHours) — 9 AM–7 PM, Monday to
 *  Saturday, until the owner changes it. */
export type DeskLeadCalls = { on: boolean; afterMinutes: number; hours: LeadCallHours };
/** How long a new lead waits for a person before the desk calls it — the choices on the settings card. */
export const LEAD_CALL_DELAYS = [5, 10, 15, 30, 60] as const;
export const DEFAULT_LEAD_CALLS: DeskLeadCalls = { on: false, afterMinutes: 10, hours: DEFAULT_LEAD_CALL_HOURS };

export function cleanLeadCalls(raw: unknown): DeskLeadCalls {
  const o = raw && typeof raw === "object" ? (raw as Partial<DeskLeadCalls>) : {};
  const minutes = Number(o.afterMinutes);
  return {
    on: o.on === true,
    afterMinutes: (LEAD_CALL_DELAYS as readonly number[]).includes(minutes) ? minutes : DEFAULT_LEAD_CALLS.afterMinutes,
    hours: cleanLeadCallHours(o.hours),
  };
}

export const DEFAULT_DESK: DeskSettings = { mode: "ANSWER", forwarding: "none", voice: "marin", listen: "balanced", brief: "", profile: null, profileUpdatedAt: null, questions: [], business: "", sayName: "", review: [], leadCalls: DEFAULT_LEAD_CALLS, callBacks: DEFAULT_CALL_BACKS, paused: false, answerHours: DEFAULT_ANSWER_HOURS };

/** The zones a US/Canadian contractor picks from; any IANA zone is accepted on save. */
export const US_TIMEZONES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "America/New_York", label: "Eastern — New York, Miami, Atlanta" },
  { id: "America/Chicago", label: "Central — Chicago, Dallas, Houston" },
  { id: "America/Denver", label: "Mountain — Denver, Salt Lake City" },
  { id: "America/Phoenix", label: "Arizona — Phoenix (no daylight time)" },
  { id: "America/Los_Angeles", label: "Pacific — Seattle, Portland, Los Angeles" },
  { id: "America/Anchorage", label: "Alaska" },
  { id: "Pacific/Honolulu", label: "Hawaii" },
  { id: "America/Toronto", label: "Eastern — Toronto" },
  { id: "America/Edmonton", label: "Mountain — Calgary, Edmonton" },
  // British Columbia by name, not "Pacific" (2026-11-19): a Seattle shop picked "Pacific — Vancouver", and newer
  // time-zone data keeps BC on UTC−7 through the winter, so every time it saw ran an hour ahead of Washington's.
  { id: "America/Vancouver", label: "British Columbia — Vancouver, Victoria" },
];

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The zone's name for a card, with the time there now. */
export function timezoneWords(tz: string, at: Date = new Date()): string {
  const known = US_TIMEZONES.find((z) => z.id === tz)?.label ?? tz;
  try {
    return `${known} · ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })} there now`;
  } catch {
    return known;
  }
}

const upgraded = (p: DeskProfile): DeskProfile => {
  const greeting = upgradeGreeting(p.greeting);
  return greeting === p.greeting ? p : { ...p, greeting };
};

/** The stored JSON, read tolerantly: anything unreadable is the default. */
/** A name as typed, fit to be said and stored: one line, no markup, 60 characters. */
export const cleanSayName = (v: unknown): string => (typeof v === "string" ? v.replace(/[<>"\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "");
/** A business name nobody would answer the phone with — one or two letters, a test entry ("d", "x1"). */
export const nameLooksUnfinished = (name: string): boolean => (name || "").replace(/[^\p{L}\p{N}]+/gu, "").length < 3;

export function parseDeskSettings(json: string | null | undefined): DeskSettings {
  if (!json) return { ...DEFAULT_DESK };
  try {
    const raw = JSON.parse(json) as Partial<DeskSettings>;
    const mode = (DESK_MODES as readonly string[]).includes(String(raw.mode)) ? (raw.mode as DeskMode) : DEFAULT_DESK.mode;
    return {
      mode,
      forwarding: (DESK_FORWARDING as readonly string[]).includes(String(raw.forwarding)) ? (raw.forwarding as DeskForwarding) : DEFAULT_DESK.forwarding,
      voice: (VOICES as readonly string[]).includes(String(raw.voice)) ? (raw.voice as DeskVoice) : DEFAULT_DESK.voice,
      listen: (DESK_LISTEN as readonly string[]).includes(String(raw.listen)) ? (raw.listen as DeskListen) : DEFAULT_DESK.listen,
      brief: typeof raw.brief === "string" ? raw.brief.slice(0, 4000) : "",
      // The greeting every desk used to start with reads as the new hello (lib/aiDesk/profile upgradeGreeting).
      profile: raw.profile && typeof raw.profile === "object" ? upgraded(cleanProfile(raw.profile, EMPTY_PROFILE)) : null,
      profileUpdatedAt: typeof raw.profileUpdatedAt === "string" ? raw.profileUpdatedAt : null,
      questions: Array.isArray(raw.questions) ? raw.questions.filter((x): x is string => typeof x === "string").slice(0, 8) : [],
      business: typeof raw.business === "string" ? raw.business.replace(/\s+/g, " ").trim().slice(0, 200) : "",
      sayName: cleanSayName(raw.sayName),
      review: cleanReview(raw.review),
      leadCalls: cleanLeadCalls(raw.leadCalls),
      callBacks: cleanCallBacks(raw.callBacks),
      paused: raw.paused === true,
      answerHours: cleanAnswerHours(raw.answerHours),
    };
  } catch {
    return { ...DEFAULT_DESK };
  }
}

/**
 * Where a call to the company's number goes, in words — for the settings card.
 *   assistant  the phone assistant answers (the Phone page is on the plan)
 *   phone      it rings the company phone
 *   none       no phone to ring and no assistant on the plan
 */
export type CallsGo = "assistant" | "phone" | "none";

export function callsGo(input: { mode: DeskMode; assistantOnPlan: boolean; companyPhone: string | null }): CallsGo {
  if (input.mode === "ANSWER" && input.assistantOnPlan) return "assistant";
  if (input.companyPhone) return "phone";
  return input.assistantOnPlan ? "assistant" : "none";
}

/* ── the desk's minutes ─────────────────────────────────────────────────────
   One row a month per company (SyncState `deskuse:<orgId>:<YYYY-MM>`): the seconds the
   live desk was on calls, and the seconds the owner spent testing it from the browser.
   The plan's included minutes and the packs (step 5) are counted against the same row. */
export type DeskUse = {
  callSeconds: number;
  calls: number;
  testSeconds: number;
  tests: number;
  /** Of this month's seconds, how many were already taken off the pack balance (lib/aiDesk/minutes settle). */
  packSeconds: number;
  /** When the owner was told the desk ran out this month — once a month. */
  outNoticeAt: string | null;
};
export const EMPTY_USE: DeskUse = { callSeconds: 0, calls: 0, testSeconds: 0, tests: 0, packSeconds: 0, outNoticeAt: null };

/** `2026-10` — UTC, so the month turns at the same moment for every company. */
export const monthKey = (d: Date = new Date()): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export function parseDeskUse(json: string | null | undefined): DeskUse {
  if (!json) return { ...EMPTY_USE };
  try {
    const raw = JSON.parse(json) as Partial<DeskUse>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
    return { callSeconds: n(raw.callSeconds), calls: n(raw.calls), testSeconds: n(raw.testSeconds), tests: n(raw.tests), packSeconds: n(raw.packSeconds), outNoticeAt: typeof raw.outNoticeAt === "string" ? raw.outNoticeAt : null };
  } catch {
    return { ...EMPTY_USE };
  }
}

/* ── minutes and packs ──────────────────────────────────────────────────────
   A plan includes minutes a month (the plan editor's "AI desk minutes" limit; a plan
   row without one gets the tier's default below). Past those, calls run on packs:
   300 minutes for $29, a balance that does not expire (SyncState `deskpacks:<orgId>`).
   Out of both, the desk stops answering — calls ring the company phone or take a
   message — until a pack is added, by hand or by auto top-up. */
export const DESK_PACK = { minutes: 300, cents: 2900 } as const;

/** Included minutes a month when the plan row has no `deskMinutes` limit of its own. */
export const DESK_MINUTES_DEFAULT: Record<string, number> = { FREE: 0, STARTER: 0, PROFESSIONAL: 150, ENTERPRISE: 500 };
/** The build-your-plan company with the Phone page: the add-on's minutes. */
export const DESK_MINUTES_CUSTOM_WITH_PHONE = 60;
/** "Running low" from here down; auto top-up buys at or under TOP_UP_AT. */
export const LOW_MINUTES_SECONDS = 15 * 60;
export const TOP_UP_AT_SECONDS = 5 * 60;

export type DeskPackVia = "card-on-file" | "checkout" | "auto" | "admin";
export type DeskPackRecord = { at: string; minutes: number; cents: number; via: DeskPackVia; ref: string | null };
export type DeskPacks = {
  /** Pack seconds still unused. */
  seconds: number;
  autoTopUp: boolean;
  /** The last time auto top-up could not charge the card — tried again a day later, not sooner. */
  autoFailedAt: string | null;
  history: DeskPackRecord[];
};
export const EMPTY_PACKS: DeskPacks = { seconds: 0, autoTopUp: false, autoFailedAt: null, history: [] };

export function parseDeskPacks(json: string | null | undefined): DeskPacks {
  if (!json) return { ...EMPTY_PACKS, history: [] };
  try {
    const raw = JSON.parse(json) as Partial<DeskPacks>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
    const history = Array.isArray(raw.history)
      ? raw.history
          .filter((h): h is DeskPackRecord => !!h && typeof h === "object" && typeof (h as DeskPackRecord).at === "string")
          .map((h) => ({ at: h.at, minutes: n(h.minutes), cents: n(h.cents), via: (["card-on-file", "checkout", "auto", "admin"] as const).includes(h.via) ? h.via : "card-on-file", ref: typeof h.ref === "string" ? h.ref : null }))
          .slice(0, 24)
      : [];
    return { seconds: Math.max(0, n(raw.seconds)), autoTopUp: raw.autoTopUp === true, autoFailedAt: typeof raw.autoFailedAt === "string" ? raw.autoFailedAt : null, history };
  } catch {
    return { ...EMPTY_PACKS, history: [] };
  }
}

export type DeskBalance = {
  includedMinutes: number;
  /** This month's seconds, calls and tests. */
  usedSeconds: number;
  /** Of the included minutes, what is left. */
  includedLeftSeconds: number;
  /** Pack seconds left after this month's overage. */
  packSeconds: number;
  remainingSeconds: number;
  out: boolean;
  low: boolean;
  autoTopUp: boolean;
};

/** Pack seconds this month's use has eaten beyond the included minutes and that are not yet off the balance. */
export const unsettledPackSeconds = (includedMinutes: number, use: DeskUse): number => Math.max(0, use.callSeconds + use.testSeconds - includedMinutes * 60) - use.packSeconds;

/** Where the company stands: included minutes first, then packs. `packs.seconds` is read as already settled. */
export function deskBalance(includedMinutes: number, use: DeskUse, packs: DeskPacks): DeskBalance {
  const usedSeconds = use.callSeconds + use.testSeconds;
  const includedLeftSeconds = Math.max(0, includedMinutes * 60 - usedSeconds);
  // Overage not yet settled comes off the packs here too, so the figure never lags a settle.
  const packSeconds = Math.max(0, packs.seconds - Math.max(0, unsettledPackSeconds(includedMinutes, use)));
  const remainingSeconds = includedLeftSeconds + packSeconds;
  return { includedMinutes, usedSeconds, includedLeftSeconds, packSeconds, remainingSeconds, out: remainingSeconds <= 0, low: remainingSeconds > 0 && remainingSeconds < LOW_MINUTES_SECONDS, autoTopUp: packs.autoTopUp };
}

/** "427 min left" · "12 min left — running low" · "Out of minutes". */
export function minutesLeftWords(b: DeskBalance): string {
  if (b.out) return "Out of minutes";
  const m = Math.floor(b.remainingSeconds / 60);
  const left = m >= 1 ? `${m} min left` : "Under a minute left";
  return b.low ? `${left} — running low` : left;
}

export const dollars = (cents: number): string => (cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`);

/** Seconds as minutes for a figure: under a minute rounds up to one, otherwise to the nearest. */
export const minutesOf = (seconds: number): number => (seconds <= 0 ? 0 : Math.max(1, Math.round(seconds / 60)));

/** Seconds as a clock — "1:05", "0:42". */
export const clock = (seconds: number): string => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, Math.round(seconds)) % 60).padStart(2, "0")}`;

/* ── how a call the desk answered went, in words ──────────────────────────── */
export type DeskOutcomeWord = "booked" | "message" | "transfer" | "answered" | "failed";

export const DESK_OUTCOME_LABEL: Record<DeskOutcomeWord, string> = {
  booked: "booked a visit",
  message: "took a message",
  transfer: "handed to you",
  answered: "answered",
  failed: "couldn't take it",
};

/** From the outcome the voice server reported (lib/aiDesk/liveCall CallOutcome). */
export function deskOutcomeWord(o: { outcome: string; appointmentId: string | null; messageTaken: boolean }): DeskOutcomeWord {
  if (o.appointmentId) return "booked";
  if (o.messageTaken) return "message";
  if (o.outcome === "transfer") return "transfer";
  if (o.outcome === "failed") return "failed";
  return "answered";
}

/** `+18665550199` → `(866) 555-0199`; anything else as written. */
/**
 * The codes that turn forwarding on and off at the contractor's own carrier, with the desk's number in them
 * (2026-10-14: the owner set "forwards every call", dialed nothing that his carrier knew, and his cell kept ringing —
 * *72 is Verizon's; AT&T and T-Mobile, and the brands on their networks, use the GSM codes). `kind` "all" forwards
 * every call, "missed" only what is not picked up. Empty for a number that is not a 10-digit US one.
 */
export type ForwardCode = { carrier: string; on: string; off: string };
export function forwardingCodes(deskNumber: string, kind: "all" | "missed"): ForwardCode[] {
  const d = deskNumber.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^\d{10}$/.test(d)) return [];
  return kind === "all"
    ? [
        { carrier: "Verizon", on: `*72${d}`, off: "*73" },
        { carrier: "AT&T · T-Mobile", on: `**21*${d}#`, off: "##21#" },
      ]
    : [
        { carrier: "Verizon", on: `*71${d}`, off: "*73" },
        { carrier: "AT&T · T-Mobile", on: `**004*${d}#`, off: "##004#" },
      ];
}

export function prettyPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164.trim());
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/** What the assistant says before it takes a message ("Ridgeline Roofing Co." keeps one period). */
export const greetingFor = (companyName: string): string =>
  `Thanks for calling ${companyName.trim().replace(/\.+$/, "")}. Please leave your name, phone number, and a short description of your project after the beep.`;
