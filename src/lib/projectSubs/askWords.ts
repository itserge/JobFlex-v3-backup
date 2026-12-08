// THE SMART ASK (2026-11-19 — owner: "make smart messaging like pre-filled, and use the contractor's company who they
// are and what they need, the quote, and also text and email … So make it smart"). The words a sub reads with a
// price request, written from what JobFlex already knows: the company and what it is (a home builder, a remodeling
// company, a general contractor) and where, the person asking, the job (a new home or a remodel, and where), the
// trade it needs in plain words ("a roofer"), when the work starts, the plans going with it and the reply-by day.
//
// The office changes any word. Each sub's own greeting ("Hi Mike,") goes on top, and each sub's own link at the end
// of the text. Pure: the request sheet writes it as the person picks, and the server writes the same words when
// nobody typed any (the Operator's ask, the money advisor's).

import { cityZipOf } from "@/lib/subFinder/shared";

export type AskFrom = {
  /** The company's name. */
  company: string;
  /** The person sending it — their name on the letter. */
  person: string | null;
  /** The company's phone, under the name. */
  phone: string | null;
  /** The company's own trades (Organization.tradeTypesJson, lib/tradeTypes words). */
  trades: string[];
  /** The company's address — its city says where it is. */
  address: string | null;
};

export type AskJob = {
  /** REMODEL | NEW_BUILD (lib/projectKind). */
  kind: string;
  name: string;
  number: number | null;
  /** The job site (lib/subFinder projectSiteAddress: the lot, the client's address, the company's). */
  address: string | null;
};

export type AskWork = {
  /** The trade, a lib/tradeTypes word (or the company's own), when known. */
  trade: string | null;
  /** The stage's name, when the request is for a stage. */
  stage: string | null;
  /** ISO days. */
  startsAt: string | null;
  dueBy: string | null;
  /** Building plans going with it, and the other files and drawings. */
  plans: number;
  files: number;
};

/** A text is 320 letters at most (lib/sms/format SMS_MAX); the greeting and the link take their share. */
export const TEXT_MAX = 320;

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
};
/** "Tue, Nov 25". */
export const askDay = (iso: string | null | undefined): string | null => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? day(iso, { weekday: "short", month: "short", day: "numeric" }) : null);

/** "Seattle, WA" from an address; null when no city reads off it. An address kept on two lines ("88 Pine St" over
 *  "Seattle, WA 98122") is read as one with a comma between, or the street would run into the city. */
export function placeOf(address: string | null | undefined): string | null {
  const oneLine = (address ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(", ");
  if (!oneLine) return null;
  const { city, state } = cityZipOf(oneLine);
  if (city && state) return `${city}, ${state}`;
  // No ZIP: "12618 NE 100th St, Kirkland, WA" (the state on its own at the end) or "5 Main St, Redmond".
  const parts = oneLine.split(",").map((x) => x.trim()).filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  const before = parts[parts.length - 2] ?? "";
  if (parts.length >= 3 && /^[A-Z]{2}$/.test(last) && before && !/\d/.test(before)) return `${before}, ${last}`;
  if (parts.length >= 2 && !/\d/.test(last) && !/^[A-Z]{2}$/.test(last)) return last;
  return null;
}

const firstWord = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/)[0] || null;
/** "Selections and materials" → "selections and materials"; "HVAC rough-in" stays. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

// The person a stage's work asks for, by the words in the stage's name — more exact than its trade ("Cabinets and
// countertops" is a cabinet installer, not "Kitchen & Bath").
const STAGE_NOUN: ReadonlyArray<[RegExp, string]> = [
  [/\bframing|\bframe\b|trusses/i, "a framing crew"],
  [/excavat|grading|site ?work|site prep/i, "an excavation contractor"],
  [/foundation|footing/i, "a foundation contractor"],
  [/cabinet/i, "a cabinet installer"],
  [/countertop/i, "a countertop fabricator"],
  [/gutter/i, "a gutter installer"],
  [/septic/i, "a septic installer"],
  [/solar/i, "a solar installer"],
  [/garage door/i, "a garage door installer"],
  [/mason|brick|stone veneer/i, "a mason"],
  [/stucco/i, "a stucco contractor"],
  [/drywall|sheetrock/i, "a drywall contractor"],
  [/insulat/i, "an insulation contractor"],
  [/paint/i, "a painter"],
  [/roof|shingle/i, "a roofer"],
  [/plumb/i, "a plumber"],
  [/electric/i, "an electrician"],
  [/hvac|furnace|heat pump|duct/i, "an HVAC contractor"],
  [/siding/i, "a siding installer"],
  [/window/i, "a window installer"],
  [/landscap/i, "a landscaper"],
  [/\bdemo(lition)?\b/i, "a demolition crew"],
  [/concrete|slab|flatwork|driveway/i, "a concrete contractor"],
  [/fenc/i, "a fence installer"],
  [/\bdeck/i, "a deck builder"],
  [/floor/i, "a flooring installer"],
  [/\btile/i, "a tile setter"],
  [/clean/i, "a cleaning crew"],
];

const TRADE_NOUN: Record<string, string> = {
  Flooring: "a flooring installer",
  Tile: "a tile setter",
  Countertops: "a countertop fabricator",
  Plumbing: "a plumber",
  Electrical: "an electrician",
  Carpentry: "a carpenter",
  Painting: "a painter",
  Roofing: "a roofer",
  Fencing: "a fence installer",
  Decking: "a deck builder",
  Siding: "a siding installer",
  "Kitchen & Bath": "a kitchen and bath installer",
  HVAC: "an HVAC contractor",
  Landscaping: "a landscaper",
  Concrete: "a concrete contractor",
  Demolition: "a demolition crew",
  Drywall: "a drywall contractor",
  Insulation: "an insulation contractor",
  Windows: "a window installer",
  "General Contractor": "a general contractor",
};

/** "a roofer" — the person the work asks for, or null when neither the stage nor the trade says. */
export function tradeNoun(trade: string | null | undefined, stage: string | null | undefined): string | null {
  const st = stage?.trim();
  if (st) {
    const hit = STAGE_NOUN.find(([re]) => re.test(st));
    if (hit) return hit[1];
  }
  const t = trade?.trim();
  if (!t || t === "Other") return null;
  if (TRADE_NOUN[t]) return TRADE_NOUN[t];
  return `${/^[aeiou]/i.test(t) ? "an" : "a"} ${t.toLowerCase()} contractor`;
}

/** What the request asks for: "a roofer"; with no trade to name, "a subcontractor for the selections and materials". */
export function needOf(work: Pick<AskWork, "trade" | "stage">): { words: string; named: boolean } {
  const noun = tradeNoun(work.trade, work.stage);
  if (noun) return { words: noun, named: true };
  const st = work.stage?.trim();
  return { words: st ? `a subcontractor for the ${lowerFirst(st)}` : "a subcontractor", named: false };
}

/** What the company is, said to a sub: "a general contractor", "a home builder", "a roofing company". */
export function whoWeAre(trades: readonly string[], kind: string): string {
  const own = trades.map((t) => t.trim()).filter((t) => t && t !== "Other");
  if (own.includes("General Contractor")) return "a general contractor";
  if (kind === "NEW_BUILD") return "a home builder";
  if (own.includes("Kitchen & Bath")) return "a kitchen and bath remodeler";
  if (own.length === 1) return `${/^[aeiou]/i.test(own[0]) ? "an" : "a"} ${own[0].toLowerCase()} company`;
  return "a remodeling company";
}

/** "Hollywood Hills, #1006" — the number once, not twice when the name carries it. */
export function jobLabel(job: Pick<AskJob, "name" | "number">): string {
  const name = job.name.trim() || "the project";
  return job.number && !name.includes(String(job.number)) ? `${name}, #${job.number}` : name;
}

function filesLine(plans: number, files: number): string {
  const more = (n: number) => `${n} more ${n === 1 ? "file" : "files"}`;
  if (plans > 0 && files > 0) return `The building plans are attached, with ${more(files)}.`;
  if (plans > 0) return `The building plans are attached${plans > 1 ? ` (${plans} files)` : ""}.`;
  if (files > 0) return files === 1 ? "A file is attached." : `${files} files are attached.`;
  return "";
}

/** The letter: who we are, what we need and where, when, the plans, the ask, and the name under it. The greeting is
 *  each sub's own and goes on top when it is sent; the request (the work, the details, the link) follows it. */
export function askLetter(from: AskFrom, job: AskJob, work: AskWork): string {
  const company = from.company.trim() || "Our company";
  const person = from.person?.trim() || null;
  const home = placeOf(from.address);
  const site = placeOf(job.address);
  const who = whoWeAre(from.trades, job.kind);
  const need = needOf(work).words;
  const intro = `This is ${person ? `${person} with ${company}` : company} — we're ${who}${home ? ` in ${home}` : ""}.`;
  const what = `${job.kind === "NEW_BUILD" ? "We're building a new home" : "We have a remodel"}${site ? ` in ${site}` : ""} (${jobLabel(job)}) and we're looking for ${need}.`;
  const start = askDay(work.startsAt);
  const when = start ? ` We'd like the work to start around ${start}.` : "";
  const due = askDay(work.dueBy);
  const opens = work.plans > 0 ? "the plans and " : work.files > 0 ? "the files and " : "";
  const ask = `Could you take a look and send us your price${due ? ` by ${due}` : ""}? The work is listed below, and your link opens ${opens}a box for your price.`;
  const files = filesLine(work.plans, work.files);
  const sign = [person, [company, from.phone?.trim() || null].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
  return [intro, what + when, [files, ask].filter(Boolean).join(" "), `Thank you,\n${sign}`].join("\n\n");
}

/** The text, between each sub's greeting and their link: short, the company in it, what and where, the day. */
export function askTextBody(from: AskFrom, job: AskJob, work: AskWork): string {
  const company = from.company.trim() || "Our company";
  const first = firstWord(from.person);
  const home = placeOf(from.address);
  const site = placeOf(job.address);
  const who = whoWeAre(from.trades, job.kind);
  const need = needOf(work);
  const due = askDay(work.dueBy);
  const intro = `this is ${first ? `${first} with ${company}` : company}, ${who}${home ? ` in ${home}` : ""}.`;
  const what = `We're looking for ${need.words} ${need.named ? "for" : "on"} ${job.kind === "NEW_BUILD" ? "a new home" : "a remodel"}${site ? ` in ${site}` : ""}`;
  const tail = work.plans > 0 ? "The plans and a price box:" : "Details and a price box:";
  return `${intro} ${what} — could you quote it${due ? ` by ${due}` : ""}? ${tail}`;
}

// A name that reads as a business, not a person: a company word or a digit in it.
const BUSINESS = /\b(llc|l\.l\.c|inc|co|corp|company|construction|contracting|contractors?|builders?|building|homes?|services?|group|bros|brothers|solutions|enterprises?|designs?|pros?|team|works|supply|roofing|plumbing|electric|electrical|heating|cooling|hvac|flooring|floors|tile|glass|drywall|painting|painters|concrete|landscaping|fence|fencing|decks?|siding|insulation|masonry|excavation|demolition|cabinets?|countertops?|windows?|doors?|gutters?|remodel(ing)?|restoration|mechanical|systems|industries|partners|associates)\b|&|\d/i;

/** "Hi Mike," for a person (their contact's first name, or theirs when the name is a person's); "Hello Ridge Tile,"
 *  for a business. */
export function greetingFor(c: { name: string; contactName?: string | null }): string {
  const contact = c.contactName?.trim();
  if (contact && !BUSINESS.test(contact)) return `Hi ${firstWord(contact)},`;
  const name = c.name.trim().replace(/\s+/g, " ");
  const words = name.split(" ");
  if (words.length >= 2 && words.length <= 3 && !BUSINESS.test(name) && words.every((w) => /^[A-Za-z][A-Za-z'.-]*$/.test(w))) return `Hi ${words[0]},`;
  return `Hello ${name || "there"},`;
}

/** The whole text one sub gets: the company first when the words leave it out (the carriers want the business named),
 *  then their greeting, the words cut at a word to fit, and their link — never cut. The reminder the day before the
 *  reply-by day says so first: "Reminder: Hi Mike, …", or "Reminder from QA Co: Hi Mike, …" when the words leave the
 *  company out. */
export function askTextFor(company: string, greeting: string, body: string, link: string, opts: { reminder?: boolean } = {}): string {
  const name = company.replace(/\s+/g, " ").trim();
  const words = body.replace(/\s+/g, " ").trim();
  const named = !name || words.toLowerCase().includes(name.toLowerCase());
  const lead = opts.reminder ? (named ? `Reminder: ${greeting}` : `Reminder from ${name}: ${greeting}`) : named ? greeting : `${name}: ${greeting}`;
  const room = TEXT_MAX - lead.length - link.length - 2;
  let mid = words;
  if (mid.length > room) {
    const cut = mid.lastIndexOf(" ", Math.max(0, room - 1));
    mid = `${mid.slice(0, cut > room / 2 ? cut : Math.max(0, room - 1)).trimEnd()}…`;
  }
  return [lead, mid, link].filter(Boolean).join(" ");
}

/** How many letters the words between the greeting and the link may take, for the counter under the box (a typical
 *  greeting and link: "Hi Michael," and a 60-letter link). */
export const TEXT_BODY_ROOM = TEXT_MAX - "Hi Michael,".length - 60 - 2;

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The letter as an email's paragraphs: everything literal, a blank line a new paragraph. */
export function letterHtml(letter: string): string {
  return letter
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${escHtml(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** The email a sub gets with the office's letter: their greeting, the letter, then the request itself under a rule
 *  (`requestHtml`: the work, the details, the files, the reply-by day and the button — lib/projectSubs/server). A
 *  `note` (the reminder's line) goes in bold between the greeting and the letter. */
export function letterEmailHtml(greeting: string, letter: string, requestNo: string, requestHtml: string, note: string | null = null): string {
  const lead = note?.trim() ? `<p style="margin:0 0 14px"><b>${escHtml(note.trim())}</b></p>` : "";
  return `<p style="margin:0 0 14px">${escHtml(greeting)}</p>${lead}${letterHtml(letter)}<hr style="border:0;border-top:1px solid #d9d9d9;margin:20px 0 14px"><p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#666">The request · ${escHtml(requestNo)}</p>${requestHtml}`;
}

/** The reminder's line over the letter, the day before the reply-by day: "A reminder — we'd like your price by Tue,
 *  Nov 25. Here is our request again." */
export function reminderNote(dueIso: string | null | undefined): string {
  const due = askDay(dueIso);
  return `A reminder — we'd like your price ${due ? `by ${due}` : "soon"}. Here is our request again.`;
}

// ── what the office sent, kept (2026-11-19 — owner: "yes" to Resend and the reminders going with the same words) ──

/** The letter, the text and the ways (Email, Text) a request went out with — kept so **Resend** and the reminder the
 *  day before the reply-by day go with the same words, the same ways (lib/projectSubs/server, SyncState
 *  `subask:<company>:<request>`; no schema change). The greeting is not in it: each sub's own goes on top when sent. */
export type SavedAsk = { letter: string; textBody: string; channels: { email: boolean; text: boolean } };

/** The start of a company's kept words' SyncState keys — `subask:<company>:<request>`; the purge of a deleted company
 *  (api/cron/purge-deleted-orgs) clears them with it. */
export const savedAskPrefix = (organizationId: string): string => `subask:${organizationId}:`;

export function savedAskJson(s: SavedAsk): string {
  return JSON.stringify({ v: 1, letter: s.letter, textBody: s.textBody, channels: { email: s.channels.email !== false, text: s.channels.text !== false } });
}

/** Null when nothing usable is kept. A way missing reads as on, and both off (never sent so) as both on. */
export function parseSavedAsk(raw: string | null | undefined): SavedAsk | null {
  if (!raw) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  const ch = r.channels && typeof r.channels === "object" ? (r.channels as Record<string, unknown>) : {};
  let channels = { email: ch.email !== false, text: ch.text !== false };
  if (!channels.email && !channels.text) channels = { email: true, text: true };
  return { letter: typeof r.letter === "string" ? r.letter : "", textBody: typeof r.textBody === "string" ? r.textBody : "", channels };
}

/** The office's line when **Resend** reached nobody, with why — in the words the request window uses ("no yes to
 *  texts yet"). `out` is what was tried: "sent", "none" (not tried) or "failed", and the text's held reason. */
export function resendNote(
  name: string,
  has: { email: boolean; phone: boolean; noTexts: boolean },
  ways: { email: boolean; text: boolean },
  out: { email: string; text: string; textWhy: string | null },
): string {
  if (out.email === "failed") return `The email to ${name} did not go out — try again in a minute, or copy the link.`;
  if (!has.email && !has.phone) return `${name} has no phone or email on file — copy the link.`;
  const noEmail = !ways.email ? "this request goes by text only" : !has.email ? "no email on file" : null;
  const noText = !ways.text ? "this request goes by email only" : !has.phone ? "no mobile on file" : has.noTexts ? "marked No texts" : (HELD_TEXT[out.textWhy ?? ""] ?? "the text did not go out");
  return `Nothing went to ${name} (${[noEmail, noText].filter(Boolean).join(" · ")}) — copy the link.`;
}

/** Why lib/sms/send held a text back, in the office's words. */
const HELD_TEXT: Record<string, string> = {
  "no-consent": "no yes to texts yet",
  duplicate: "the same text went to them a few minutes ago",
  "no-number": "your company has no texting number yet",
  "opted-out": "they texted STOP",
  trial: "the free trial without a card sends no texts",
  "plan-ended": "the plan has ended, so texts are paused",
  "not-on-plan": "texting is not on your plan",
  allowance: "this month's texts are used up",
};
