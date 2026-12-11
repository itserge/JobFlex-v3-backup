// THE JOBFLEX ASSISTANT · THE PURE PART (2026-11-04). What every channel
// shares and the checks pin (qa/tests/logic/assistant.check.ts): the short
// replies answered without the model, the life of a proposed change, the
// undo window, dates on the company's clock, money words, and what the panel
// reads. No database, no model — safe on the client too.
import { zonedInstant, zonedParts } from "@/lib/booking";
import { CATALOG } from "@/lib/assistant/catalog.generated";
import { cleanCards, type MiniCard } from "@/lib/assistant/cards";
import type { ThreadRow } from "@/lib/assistant/threadsShared";

export type AssistantChannel = "app" | "sms" | "voice";

/** A proposed change's life: read back and waiting → approved and waiting out
 *  the undo window → claimed → done or failed; or called off / never answered. */
export type ActionStatus = "AWAITING" | "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "CANCELED" | "EXPIRED";

/** How long a read-back waits for its YES. */
export const APPROVAL_TTL_MS = 30 * 60_000;
/** A RUNNING action older than this was lost mid-way (a crashed request): it is
 *  marked FAILED and never retried — a send must not go out twice. */
export const RUNNING_STALE_MS = 5 * 60_000;

/** The undo window. In the app the person tapped "Do it" on the full read-back,
 *  so it runs at once; a one-word YES by text or by voice waits two minutes. */
export function undoWindowMs(channel: AssistantChannel): number {
  return channel === "app" ? 0 : 2 * 60_000;
}

export type QuickReply =
  /** `pin`: four digits with the yes ("YES 1234", 2026-11-05); `bare`: the digits alone, which are a PIN only when a
   *  read-back waits for one — otherwise "2200" answers a question about square feet and is the model's. */
  | { kind: "yes"; pin?: string; bare?: boolean; said?: true }
  /** `said` (2026-12-08): a yes or a no of several words, as people say one aloud ("Yes, send it.", "no, cancel
   *  that") — an answer only when a read-back waits for one; with nothing waiting it is conversation, and the model's. */
  | { kind: "no"; said?: true }
  | { kind: "undo" }
  | { kind: "stop" }
  | { kind: "help" }
  | { kind: "digit"; n: number };

const YES = /^(y|yes|yeah|yep|yup|ok|okay|sure|confirm|confirmed|do it|go|go ahead|send it|send|approve|approved|correct|right|si|sí|да)$/;
const NO = /^(n|no|nope|nah|cancel|don'?t|do not|never ?mind|no thanks|нет)$/;
// A YES SAID ALOUD IS RARELY ONE WORD (2026-12-08, the owner: "It asking me say yes or no. I'm saying yes, and it's
// not sending it"): "Yes, send it.", "Yeah, go ahead", "OK do it" matched nothing above, went to the model, and the
// model answered "tap Do it or reply YES" — asking again for the yes it had just been given. Several yes-words in a
// row are one yes; the same for a no. A sentence with anything else in it ("yes but make it Friday", "ok send it to
// dana@…") is still a request, and the model's. Marked `said`: it answers a read-back that is waiting, and is plain
// conversation when none is ("sounds good" after an answer is not a yes to nothing).
const YES_PART = "y|yes|yeah|yep|yup|ok|okay|sure|alright|all right|confirm|confirmed|do it|do that|go|go ahead|go for it|send it|send|approve|approved|correct|right|that'?s right|that'?s correct|sounds good|looks good|perfect|si|sí|да|давай|ага";
const NO_PART = "n|no|nope|nah|cancel|cancel it|cancel that|don'?t|do not|don'?t do it|don'?t send it|never ?mind|no thanks|нет|не надо";
const YES_SAID = new RegExp(`^(?:(?:${YES_PART})(?: |$))+$`);
const NO_SAID = new RegExp(`^(?:(?:${NO_PART})(?: |$))+$`);
/** Words that carry nothing in a spoken answer. */
const FILLER = /\b(please|pls|plz|thanks|thank you|thx|now|and|just|then|well|so|uh|um|hey)\b/g;

/** A reply short enough to be answered without the model: YES / NO to a
 *  read-back, UNDO, STOP / HELP (texting's keywords), or a single choice digit.
 *  "yes please" and "ok thanks" are a yes; "no, make it Friday" is not a bare
 *  no — it is a new request, and the model's. Anything longer is the model's. */
const WORD_DIGITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, first: 1, second: 2, third: 3 };

export function quickReply(raw: string): QuickReply | null {
  const t = raw
    .trim()
    .toLowerCase()
    .replace(/[.!,]+/g, " ")
    .replace(/\b(please|pls|plz|thanks|thank you|thx|now)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t || (t.includes("?") && t !== "?")) return null;
  const one = t.length > 24 ? null : quickOne(t);
  if (one) return one;
  // A few yes-words, or no-words, in a row — a little longer than one of them may be.
  if (t.length > 40) return null;
  const said = t.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (said && YES_SAID.test(said)) return { kind: "yes", said: true };
  if (said && NO_SAID.test(said)) return { kind: "no", said: true };
  return null;
}

/** The one-word answers and the keywords, as they always were. */
function quickOne(t: string): QuickReply | null {
  const yp = /^(?:(y|yes|yeah|yep|yup|ok|okay|do it|send it|approve|confirm)\s+)?(?:pin\s*)?(\d{4})$/.exec(t);
  if (yp) return { kind: "yes", pin: yp[2], bare: !yp[1] };
  if (YES.test(t)) return { kind: "yes" };
  if (NO.test(t)) return { kind: "no" };
  if (/^(undo|stop it|wait|hold on|don'?t send)$/.test(t)) return { kind: "undo" };
  if (/^(stop|stopall|unsubscribe|end|quit)$/.test(t)) return { kind: "stop" };
  if (/^(help|info|\?)$/.test(t)) return { kind: "help" };
  const d = /^(?:do |run )?(?:#|no\.? ?|number )?([1-9])$/.exec(t);
  if (d) return { kind: "digit", n: Number(d[1]) };
  // Said, not typed (2026-11-09, the numbered replies by voice): "one", "number two", "the first one", "do the second one".
  const w = /^(?:do |run )?(?:number |the )?(one|two|three|four|five|six|seven|eight|nine|first|second|third)(?: one)?$/.exec(t);
  if (w) return { kind: "digit", n: WORD_DIGITS[w[1]] };
  return null;
}

/** May this status move to that one? The executor and the approvals ask it. */
export function canMove(from: ActionStatus, to: ActionStatus): boolean {
  switch (from) {
    case "AWAITING":
      return to === "QUEUED" || to === "CANCELED" || to === "EXPIRED";
    case "QUEUED":
      return to === "RUNNING" || to === "CANCELED";
    case "RUNNING":
      return to === "DONE" || to === "FAILED";
    default:
      return false;
  }
}

/** Is a read-back still waiting for its answer at `now`? */
export function stillAwaiting(a: { status: string; createdAt: Date | string }, now = Date.now()): boolean {
  return a.status === "AWAITING" && now - new Date(a.createdAt).getTime() < APPROVAL_TTL_MS;
}

// ── dates on the company's clock ─────────────────────────────────────────────

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** "2026-11-06" → [the instant that day starts, the instant the next starts) in `tz`. */
export function dayRange(day: string, tz: string): { from: Date; to: Date } | null {
  const m = DAY_RE.exec(day);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const from = zonedInstant(y, mo, d, 0, 0, tz);
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  const to = zonedInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, tz);
  return { from, to };
}

/** "2026-11-06" + "09:30" on the company's clock → the instant. */
export function wallInstant(day: string, time: string, tz: string): Date | null {
  const m = DAY_RE.exec(day);
  const t = TIME_RE.exec(time);
  if (!m || !t) return null;
  return zonedInstant(+m[1], +m[2], +m[3], +t[1], +t[2], tz);
}

/** The company's calendar day of an instant: "2026-11-06". */
export function dayOf(d: Date, tz: string): string {
  const p = zonedParts(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** The company's wall-clock time of an instant: "09:30". */
export function timeOf(d: Date, tz: string): string {
  const p = zonedParts(d, tz);
  return `${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`;
}

/** "Thu, Nov 6" */
export function dayWords(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(d);
}

/** "9:00 AM" */
export function clockWords(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
}

/** "Thu, Nov 6, 9:00 AM–2:00 PM" (one day) or both ends in full. */
export function spanWords(from: Date, to: Date, tz: string): string {
  if (dayOf(from, tz) === dayOf(to, tz)) return `${dayWords(from, tz)}, ${clockWords(from, tz)}–${clockWords(to, tz)}`;
  return `${dayWords(from, tz)}, ${clockWords(from, tz)} – ${dayWords(to, tz)}, ${clockWords(to, tz)}`;
}

/** The line every prompt starts from: "Tuesday, November 4, 2026, 3:45 PM". */
export function nowWords(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(now);
}

// ── money and lists ──────────────────────────────────────────────────────────

/** $16,164 — whole dollars when there are no cents. */
export function money(amount: number, currency = "USD"): string {
  const whole = Math.abs(amount - Math.round(amount)) < 0.005;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(amount);
  } catch {
    return `$${amount.toFixed(whole ? 0 : 2)}`;
  }
}

/** "Mike", "Mike and Ana", "Mike, Ana and Joe" */
export function andList(names: string[]): string {
  const n = names.filter(Boolean);
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** What a read-back ends with, by channel. */
export function confirmPrompt(channel: AssistantChannel, pin = false): string {
  if (pin) return channel === "app" ? "Enter your PIN and tap Do it, or Cancel." : "Reply YES and your PIN (like YES 1234), or NO.";
  return channel === "app" ? "Tap Do it to go ahead, or Cancel." : "Reply YES to do it, or NO.";
}

// What each tool is on a card — its label, whether it is a build, a money change (the PIN), a reminder set for later —
// is read from the catalog the tools' own cards generate (lib/assistant/catalog.generated, 2026-11-06), never a
// hand-kept list here.
const TOOL_NAMES = Object.keys(CATALOG);

/** The changes that move money (2026-11-05): read back and waiting for the yes AND the person's PIN (lib/assistant/pin). */
export const PIN_TOOLS: readonly string[] = TOOL_NAMES.filter((n) => CATALOG[n].pin);
export function needsPin(tool: string): boolean {
  return PIN_TOOLS.includes(tool);
}
/** The changes that send something to somebody (a proposal, a text, a reminder): done, their card says "Sent"
 *  (2026-12-08, the owner: "just confirm it's been sent"). */
export const SEND_TOOLS: readonly string[] = TOOL_NAMES.filter((n) => CATALOG[n].effect === "message");

/** The changes that run at their own time with no yes (a reminder to oneself): queued means set, not working. */
export const SCHEDULED_TOOLS: readonly string[] = TOOL_NAMES.filter((n) => CATALOG[n].scheduled);

/** The builds (drafts made without a yes): queued means it is being priced; done means ready. */
export const BUILD_TOOLS: readonly string[] = TOOL_NAMES.filter((n) => CATALOG[n].build);
export function isBuild(tool: string): boolean {
  return BUILD_TOOLS.includes(tool);
}

/** The short name a card or a list shows for a tool. */
export const TOOL_LABEL: Record<string, string> = Object.fromEntries(TOOL_NAMES.map((n) => [n, CATALOG[n].label]));

// ── the morning briefing and the alerts (2026-11-05) ────────────────────────

/** The times Settings offers for the briefing, on the company's clock. */
export const BRIEFING_TIMES: readonly string[] = ["05:00", "05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"];

/** "06:30" → "6:30 AM". */
export function clock12(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Due once the company clock has passed its time today and it hasn't gone today (`sentDay`, YYYY-MM-DD). */
export function briefingDue(time: string, now: Date, tz: string, sentDay: string | null): boolean {
  if (!/^\d{2}:\d{2}$/.test(time)) return false;
  if (sentDay === dayOf(now, tz)) return false;
  return timeOf(now, tz) >= time;
}

/** No alert texts late at night: 9 PM to 7 AM on the company's clock (the line still lands in the Operator). */
export function quietHours(now: Date, tz: string): boolean {
  const h = Number(timeOf(now, tz).slice(0, 2));
  return h >= 21 || h < 7;
}

// ── what the panel reads ─────────────────────────────────────────────────────

export interface FeedAction {
  id: string;
  tool: string;
  status: ActionStatus;
  readback: string;
  result: string | null;
  createdAt: string;
  /** What the Operator understood, from the stored arguments (factsOf) — the spec sheet on a phone (2026-11-05). */
  facts: Fact[];
  /** A running build's last step (BUILD_STEPS), else null. */
  progress: string | null;
  /** The record it made or sent, when there is one: a proposal's page. */
  link: string | null;
  /** The records its arguments and its result name (2026-12-03, the Operator's own screen: every card offers to open
   *  what it is about) — read off the stored change, newest first. */
  records?: WorkItem[];
  /** A call or a message set for a time (lib/assistant/later): when it goes, ISO. Absent for one that goes at once. */
  dueAt?: string;
}

/** Approved and waiting for its own time (a call or a message set for later) — the board says "Set", not "Going out". */
export function isSetForLater(a: Pick<FeedAction, "status" | "dueAt">): boolean {
  return a.status === "QUEUED" && Boolean(a.dueAt);
}

// ── the sheet: what was understood, and how far a build is (2026-11-05, batch 4) ──

export interface Fact {
  k: string;
  v: string;
}

/** A build's steps in order, as the trace names them (the tools' cards); a running build reports the one it is on. */
const ROOF_ICE_WORDS: Record<string, string> = { none: "no ice & water shield", eaves: "ice & water at the eaves", eaves_valleys: "ice & water at the eaves and valleys", full: "ice & water on the whole roof" };
const ROOF_GUTTER_WORDS: Record<string, string> = { none: "gutters left alone", reset: "gutters taken off and put back", replace: "new gutters" };

/** A roof's said options in plain words ("15% waste", "ice & water on the whole roof", "4 sheets of plywood") — read
 *  off build_roof's arguments: the card's facts, the read-back and the result all say them the one way. */
export function roofOptionWords(a: Record<string, unknown>): string[] {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const count = (v: number, one: string) => `${v} ${one}${v === 1 ? "" : "s"}`;
  const out: string[] = [];
  const waste = num(a.wastePct);
  if (waste != null) out.push(`${waste}% waste`);
  if (typeof a.iceWater === "string" && ROOF_ICE_WORDS[a.iceWater]) out.push(ROOF_ICE_WORDS[a.iceWater]);
  if (typeof a.underlayment === "string" && a.underlayment.trim()) out.push(`${a.underlayment.trim().replace(/\s*underlayment$/i, "")} underlayment`);
  const ply = num(a.plywoodSheets);
  if (ply != null) out.push(ply > 0 ? `${count(ply, "sheet")} of plywood` : "no plywood replacement");
  if (typeof a.gutters === "string" && ROOF_GUTTER_WORDS[a.gutters]) out.push(ROOF_GUTTER_WORDS[a.gutters]);
  if (typeof a.fascia === "boolean") out.push(a.fascia ? "new fascia" : "no fascia work");
  if (typeof a.dripEdge === "boolean") out.push(a.dripEdge ? "drip edge" : "no drip edge");
  const chimneys = num(a.chimneys);
  if (chimneys != null) out.push(chimneys > 0 ? `${count(chimneys, "chimney")} flashed` : "no chimney flashing");
  const skylights = num(a.skylights);
  if (skylights != null) out.push(skylights > 0 ? `${count(skylights, "skylight")} flashed` : "no skylight flashing");
  const permit = num(a.permit);
  if (permit != null) out.push(permit > 0 ? `a $${permit.toLocaleString("en-US")} permit` : "no permit line");
  for (const e of Array.isArray(a.extras) ? (a.extras as Array<Record<string, unknown>>) : []) {
    const qty = num(e?.qty);
    const each = num(e?.unitPrice);
    if (typeof e?.name === "string" && e.name.trim() && qty != null && each != null) out.push(`${e.name.trim()} ($${Math.round(qty * each).toLocaleString("en-US")})`);
  }
  return out;
}

export const BUILD_STEPS: Record<string, readonly string[]> = Object.fromEntries(TOOL_NAMES.filter((n) => CATALOG[n].steps).map((n) => [n, CATALOG[n].steps as readonly string[]]));

/** Where a running build is: the index of its step, −1 before the first. */
export function stepIndex(tool: string, progress: string | null): number {
  const steps = BUILD_STEPS[tool];
  if (!steps || !progress) return -1;
  return steps.findIndex((s) => s.toLowerCase() === progress.toLowerCase());
}

const HVAC_JOB_FACT: Record<string, string> = {
  "replace-system": "Full system",
  "replace-outdoor": "Outside unit only",
  "replace-furnace": "Furnace",
  "add-ac": "Add cooling",
  "heat-pump-conversion": "Switch to a heat pump",
  ductless: "Ductless zone",
  "water-heater": "Water heater",
};
const LAWN_FACT: Record<string, string> = {
  mow: "mowing",
  fert: "fertilizer",
  aerate: "aeration",
  overseed: "overseeding",
  dethatch: "dethatching",
  springCleanup: "spring cleanup",
  fallCleanup: "fall cleanup",
  mulch: "mulch",
  bedWeeding: "bed weeding",
  shrubs: "shrubs",
  hedges: "hedges",
  irrigationStart: "sprinkler start-up",
  irrigationBlowout: "sprinkler blowout",
  gutters: "gutters",
  snow: "snow",
};

/** What the Operator understood, from a change's stored arguments: the code's words, never the model's. */
export function factsOf(tool: string, args: unknown): Fact[] {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const out: Fact[] = [];
  if (tool === "build_deck") {
    const w = n(a.widthFt);
    const d = n(a.depthFt);
    if (w && d) out.push({ k: "Deck", v: `${w} × ${d} ft · ${Math.round(w * d)} sq ft` });
    const h = n(a.heightFt);
    if (h) out.push({ k: "Height", v: `${h} ft${h * 12 > 30 ? " · rail required" : ""}` });
    const cover = s(a.cover);
    if (cover && cover !== "none") out.push({ k: "Cover", v: cover === "roof" ? "Roof" : cover === "pergola" ? "Pergola" : "Gazebo" });
    const boards = s(a.boards);
    if (boards) out.push({ k: "Boards", v: boards });
    const rail = s(a.rail);
    if (rail) out.push({ k: "Rail", v: rail });
    if (a.stairs === true) out.push({ k: "Stairs", v: "Yes" });
    const more = s(a.more);
    if (more) out.push({ k: "Also", v: more });
  } else if (tool === "change_deck") {
    const c = s(a.change);
    if (c) out.push({ k: "Change", v: c });
    // What the Deck Studio made of it, in its own words (the change as it was understood — lib/assistant/deckChange).
    const did = s(a.did);
    if (did) out.push({ k: "Deck Studio", v: did });
  } else if (tool === "build_fence") {
    const where = s(a.siteAddress) ?? s(a.address);
    if (where) out.push({ k: "Where", v: where });
    const off = n(a.rearOffsetFt);
    out.push({ k: "Rear", v: a.rearOnLotLine === true ? "On the rear lot line" : `${off ?? 20} ft out from the house` });
    out.push({ k: "Sides", v: "Along the lot lines to the house" });
    const gates = Array.isArray(a.gates) ? (a.gates as Array<{ where?: unknown; widthFt?: unknown }>) : [];
    out.push({ k: "Gates", v: gates.length ? gates.map((g) => `${typeof g.widthFt === "number" ? g.widthFt : 4} ft on the ${typeof g.where === "string" ? g.where : "right"}`).join(", ") : "None" });
    const h = n(a.heightFt) ?? 6;
    out.push({ k: "Fence", v: `${h} ft ${s(a.type) ?? "cedar privacy"}` });
    if (a.removeExisting === true) out.push({ k: "Also", v: "Take out the old fence" });
  } else if (tool === "build_roof") {
    const where = s(a.address);
    if (where) out.push({ k: "Where", v: where });
    out.push({ k: "Roof", v: s(a.material) ?? "Architectural shingles" });
    const existing = s(a.existing);
    if (existing) out.push({ k: "Now", v: existing });
    const sq = n(a.homeSqft);
    const st = n(a.storeys);
    out.push({ k: "House", v: sq ? `${Math.round(sq).toLocaleString("en-US")} sq ft${st ? ` · ${st} floor${st === 1 ? "" : "s"}` : ""}` : "Measured from the air" });
    const layers = n(a.tearOffLayers);
    if (layers != null) out.push({ k: "Tear-off", v: layers === 0 ? "None · roof over" : `${layers} layer${layers === 1 ? "" : "s"}` });
    const options = roofOptionWords(a);
    if (options.length) out.push({ k: "Also", v: options.join(" · ") });
  } else if (tool === "build_hvac") {
    const where = s(a.address);
    if (where) out.push({ k: "Where", v: where });
    const sq = n(a.sqft);
    const st = n(a.storeys);
    const yr = n(a.yearBuilt);
    out.push({ k: "House", v: sq ? [`${Math.round(sq).toLocaleString("en-US")} sq ft`, st ? `${st} floor${st === 1 ? "" : "s"}` : "", yr ? `built ${yr}` : ""].filter(Boolean).join(" · ") : "From the county record" });
    const job = s(a.job);
    if (job) out.push({ k: "Job", v: HVAC_JOB_FACT[job] ?? job });
    const kind = s(a.outdoorKind);
    if (kind) out.push({ k: "Outdoor", v: kind === "heat-pump" ? "Heat pump" : "Air conditioner" });
    const tier = s(a.tier);
    out.push({ k: "Tier", v: tier ? tier[0].toUpperCase() + tier.slice(1) : "Better" });
  } else if (tool === "build_lawn") {
    const where = s(a.address);
    if (where) out.push({ k: "Where", v: where });
    const lawn = n(a.lawnSqft);
    out.push({ k: "Lawn", v: lawn ? `${Math.round(lawn).toLocaleString("en-US")} sq ft · as said` : "From the aerial photo" });
    out.push({ k: "Mowing", v: a.frequency === "biweekly" ? "Every other week" : "Weekly" });
    const services = Array.isArray(a.services) ? (a.services as unknown[]).filter((x): x is string => typeof x === "string") : [];
    out.push({ k: "Season", v: services.length ? services.map((x) => LAWN_FACT[x] ?? x).join(", ") : "The usual set" });
  } else if (tool === "build_estimate" || tool === "change_estimate") {
    const t = s(a.projectType);
    if (t) out.push({ k: "Job", v: t });
    const d = s(a.description) ?? "";
    // A change: as the model asked it (`change`), or as the build's payload carries it ("Change: …" at the end of the brief).
    const change = /Change:\s*([^\n]+)\s*$/.exec(d)?.[1]?.trim() ?? s(a.change);
    if (change) out.push({ k: "Change", v: change });
    else if (d) out.push({ k: "Details", v: d.length > 140 ? `${d.slice(0, 137)}…` : d });
    const addr = s(a.address);
    if (addr) out.push({ k: "Where", v: addr });
  }
  return out;
}

// ── the records in this conversation (2026-11-06, spec §4) ───────────────────
// What "him", "it", "that job" mean: the clients, leads, proposals, jobs, visits and crew the last turns touched —
// read off the tools' own results (find's lists, a build's proposal, a booked visit) and kept an hour or three under
// the person (lib/assistant/workset). The prompt lists them with their ids, so the model passes the right id without
// finding again. Pure here: the reading of a result and the prompt's lines; the keeping is the server's.

export type WorkKind = "client" | "lead" | "proposal" | "job" | "visit" | "worker" | "project";
export interface WorkItem {
  kind: WorkKind;
  id: string;
  /** The name or title; "" when only the id was seen (the server fills it when it lists them). */
  label: string;
  /** ISO time it was last touched. */
  at: string;
}

const LIST_KIND: Record<string, WorkKind> = { clients: "client", leads: "lead", proposals: "proposal", jobs: "job", visits: "visit", workers: "worker", projects: "project" };
const ID_KIND: Record<string, WorkKind> = { clientId: "client", leadId: "lead", proposalId: "proposal", jobId: "job", visitId: "visit", workerId: "worker", projectId: "project" };

/** The records a tool's result (or a change's arguments or result) names, newest first by position. */
export function workItemsFrom(data: unknown, at: string): WorkItem[] {
  const out: WorkItem[] = [];
  const seen = new Set<string>();
  const push = (kind: WorkKind, id: unknown, label: unknown) => {
    if (typeof id !== "string" || !id || id.length > 64) return;
    const key = `${kind}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ kind, id, label: typeof label === "string" ? label.trim().slice(0, 80) : "", at });
  };
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 3) return;
    if (Array.isArray(v)) {
      for (const x of v.slice(0, 20)) walk(x, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    for (const [k, val] of Object.entries(o)) {
      const listKind = LIST_KIND[k];
      if (listKind && Array.isArray(val)) {
        for (const row of val.slice(0, 10)) {
          const r = row as Record<string, unknown>;
          if (r && typeof r === "object") push(listKind, r.id, r.name ?? r.title ?? r.label);
        }
        continue;
      }
      const idKind = ID_KIND[k];
      if (idKind) push(idKind, val, o.name ?? o.title ?? o.clientName ?? "");
      else if (k === "workerIds" && Array.isArray(val)) for (const id of val.slice(0, 12)) push("worker", id, "");
      else if (val && typeof val === "object") walk(val, depth + 1);
    }
  };
  walk(data, 0);
  return out;
}

/** The newest first, each record once, at most `keep`. */
export function mergeWorkItems(older: readonly WorkItem[], newer: readonly WorkItem[], keep = 12): WorkItem[] {
  const out: WorkItem[] = [];
  const seen = new Set<string>();
  for (const it of [...newer, ...older]) {
    const key = `${it.kind}:${it.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it.label || !older.find((o) => o.kind === it.kind && o.id === it.id && o.label) ? it : { ...it, label: older.find((o) => o.kind === it.kind && o.id === it.id)!.label });
    if (out.length >= keep) break;
  }
  return out;
}

const KIND_WORD: Record<WorkKind, string> = { client: "client", lead: "lead", proposal: "proposal", job: "job", visit: "visit", worker: "crew member", project: "project" };
const KIND_ID: Record<WorkKind, string> = { client: "clientId", lead: "leadId", proposal: "proposalId", job: "jobId", visit: "visitId", worker: "workerId", project: "projectId" };

/** The prompt's lines for the records in this conversation, newest first; "" when there are none. */
export function worksetPrompt(items: readonly WorkItem[]): string {
  const rows = items.filter((it) => it.label).slice(0, 12);
  if (!rows.length) return "";
  return [
    'RECORDS IN THIS CONVERSATION (newest first) — "him", "her", "it", "that one", "the same" mean these unless they say otherwise; use the id as given, no need to find again:',
    ...rows.map((it) => `- ${KIND_WORD[it.kind]} "${it.label}" · ${KIND_ID[it.kind]}=${it.id}`),
  ].join("\n");
}

export interface FeedMessage {
  id: string;
  direction: "IN" | "OUT";
  body: string;
  createdAt: string;
  action: FeedAction | null;
  /** A reply's own notes (2026-12-03, kept with it — MessageMeta): the records its look-ups named, the tools that
   *  ran for it and how long the turn took. Absent on what was kept before, and on the person's own words. */
  records?: WorkItem[];
  tools?: string[];
  ms?: number | null;
  /** The request this reply answers — its message's id (2026-12-07: several requests may be out at once, and their
   *  answers come back in any order). Absent on what was kept before, and on what the Operator said on its own. */
  re?: string;
  /** The change this reply is about, when the reply does not carry it as its card: the answer to a tap on Do it or
   *  Cancel (2026-12-07 — several read-backs may wait at once, and the tap was on one of them). */
  about?: string;
  /** What its look-ups returned, as the small cards the Operator's own screen shows under the answer (2026-12-08,
   *  lib/assistant/cards). Absent on what was kept before. */
  cards?: MiniCard[];
}

// ── a reply's notes (2026-12-03) ─────────────────────────────────────────────
// The Operator's own screen shows each answer as a card that offers to open what it is about. The engine already
// reads the records a tool's result names (workItemsFrom) — for "him" and "it" next time — and until now kept them
// only there. A reply is now kept with them, with the tools that ran and the turn's time: names and ids the person
// was just shown, nothing else. Pure here: the packing and the reading.

export interface MessageMeta {
  records: WorkItem[];
  tools: string[];
  ms: number | null;
  /** The message this one answers (2026-12-07), when it is known. */
  re: string | null;
  /** The change it is about, where that is not its card (the answer to a tap on one read-back of several). */
  about: string | null;
  /** Its look-ups' cards (2026-12-08). */
  cards: MiniCard[];
}

const WORK_KINDS: readonly WorkKind[] = ["client", "lead", "proposal", "job", "visit", "worker", "project"];

/** A reply's notes as they are kept: null when there is nothing to keep. */
export function packMeta(meta: { records?: readonly WorkItem[]; tools?: readonly string[]; ms?: number | null; re?: string | null; about?: string | null; cards?: readonly MiniCard[] }): string | null {
  const records = (meta.records ?? []).slice(0, 8).map((r) => ({ kind: r.kind, id: r.id, label: r.label.slice(0, 80) }));
  const tools = [...new Set(meta.tools ?? [])].slice(0, 12);
  const ms = typeof meta.ms === "number" && Number.isFinite(meta.ms) && meta.ms >= 0 ? Math.round(meta.ms) : null;
  const re = typeof meta.re === "string" && meta.re && meta.re.length <= 64 ? meta.re : null;
  const about = typeof meta.about === "string" && meta.about && meta.about.length <= 64 ? meta.about : null;
  const cards = cleanCards(meta.cards ?? []);
  if (!records.length && !tools.length && ms === null && !re && !about && !cards.length) return null;
  return JSON.stringify({ records, tools, ms, ...(re ? { re } : {}), ...(about ? { about } : {}), ...(cards.length ? { cards } : {}) });
}

/** The message a kept reply answers, read off its notes without the rest (the engine's own history, 2026-12-07). */
export function reOf(raw: string | null | undefined): string | null {
  if (!raw || !raw.includes('"re"')) return null;
  try {
    const v = (JSON.parse(raw) as { re?: unknown }).re;
    return typeof v === "string" && v && v.length <= 64 ? v : null;
  } catch {
    return null;
  }
}

/** The notes kept with a reply, read back; anything not of the shape is left out (never thrown on). */
export function metaOf(raw: string | null | undefined, at: string): MessageMeta | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { records?: unknown; tools?: unknown; ms?: unknown; re?: unknown; about?: unknown; cards?: unknown };
    const records: WorkItem[] = [];
    if (Array.isArray(v.records)) {
      for (const r of v.records.slice(0, 8)) {
        const o = r as { kind?: unknown; id?: unknown; label?: unknown };
        if (!o || typeof o !== "object" || typeof o.id !== "string" || !o.id || o.id.length > 64) continue;
        if (typeof o.kind !== "string" || !WORK_KINDS.includes(o.kind as WorkKind)) continue;
        records.push({ kind: o.kind as WorkKind, id: o.id, label: typeof o.label === "string" ? o.label.slice(0, 80) : "", at });
      }
    }
    const tools = Array.isArray(v.tools) ? v.tools.filter((t): t is string => typeof t === "string" && t.length <= 40).slice(0, 12) : [];
    const ms = typeof v.ms === "number" && Number.isFinite(v.ms) && v.ms >= 0 ? Math.round(v.ms) : null;
    const re = typeof v.re === "string" && v.re && v.re.length <= 64 ? v.re : null;
    const about = typeof v.about === "string" && v.about && v.about.length <= 64 ? v.about : null;
    return { records, tools, ms, re, about, cards: cleanCards(v.cards) };
  } catch {
    return null;
  }
}

/** The languages the Operator can be spoken to in (2026-11-06). The browser's recogniser needs one named before it
 *  listens, so it is a setting (Settings → AI Operator), English unless the person picks another — never the phone's
 *  own language: the owner's Russian phone heard English addresses as Russian. The codes are what the Web Speech API
 *  takes; Whisper gets the first two letters. */
export const SPEECH_LANGS = [
  { code: "en-US", label: "English" },
  { code: "es-US", label: "Español" },
  { code: "ru-RU", label: "Русский" },
  { code: "uk-UA", label: "Українська" },
  { code: "pt-BR", label: "Português" },
  { code: "vi-VN", label: "Tiếng Việt" },
  { code: "zh-CN", label: "中文" },
  { code: "ko-KR", label: "한국어" },
] as const;
export type SpeechLang = (typeof SPEECH_LANGS)[number]["code"];
export const DEFAULT_SPEECH_LANG: SpeechLang = "en-US";
export const isSpeechLang = (v: unknown): v is SpeechLang => typeof v === "string" && SPEECH_LANGS.some((l) => l.code === v);

export interface AssistantFeed {
  messages: FeedMessage[];
  /** The read-back waiting for an answer, if any (also inside `messages`). */
  awaiting: FeedAction | null;
  /** EVERY read-back still waiting, the newest first (2026-12-07). One, as ever — unless requests were asked side by
   *  side on the Operator's board (lib/assistant/many), where each keeps its own until it is answered. */
  waiting?: FeedAction[];
  /** When the server read this (ms): of two conversations that arrive out of order, the later read is the one kept. */
  at?: number;
  /** This cycle's commands: used / the plan's number (null = unlimited). */
  usage: { used: number; limit: number | null };
  /** The language the person speaks to it in (Settings → AI Operator): what the ears listen for. */
  lang: SpeechLang;
  /** The new engine is on for this person (lib/assistant/speed): the page listens through the server's ears on
   *  every device, waits less after they stop, and shows how long each turn took. */
  fast?: boolean;
  /** A live conversation runs on the realtime voice line for this person (lib/assistant/liveCall): the tap on the
   *  dial opens it, and the way before is what it falls back to. */
  liveVoice?: boolean;
  /** The voice this person picked for it on the Operator's own screen (lib/assistant/prefs `say`); null = the
   *  shop's desk voice. */
  say?: string | null;
  /** The conversations kept (lib/assistant/threadsShared), the open one first; none before the first "New
   *  conversation" — the one stream, as before. */
  conversations?: ThreadRow[];
}

/** A text message in the plain GSM alphabet (2026-11-05): one ×, — or curly quote turns a whole text into UCS-2,
 *  70 characters a segment instead of 160 — a build's reply (the deck's facts) would cost three times over. */
export function smsPlain(text: string): string {
  return text
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/\s*[\u2014\u2013]\s*/g, " - ")
    .replace(/\u00D7/g, "x")
    .replace(/\s*\u00B7\s*/g, ", ")
    .replace(/\u2026/g, "...")
    .replace(/[\u2022\u25AA]/g, "-")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/\u2192/g, "->");
}
