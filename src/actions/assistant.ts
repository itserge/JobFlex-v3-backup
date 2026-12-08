"use server";
// THE ASSISTANT PANEL'S ACTIONS (2026-11-04): ask, answer a read-back, read the
// conversation. Each resolves the signed-in person itself (lib/assistant/actor
// → requireOrg) — the page gate of every tool is asked again inside the engine,
// per tool, so a crafted call is never wider than the person's own buttons.
import { z } from "zod";
import { actorForSession } from "@/lib/assistant/actor";
import { approve, callOff, handleTurn, readFeed } from "@/lib/assistant/engine";
import { SPEECH_LANGS, packMeta, type AssistantFeed, type FeedAction, type SpeechLang } from "@/lib/assistant/shared";
import type { AssistantPrefs } from "@/lib/assistant/prefs";
import type { OperatorEngine, TurnSpeed } from "@/lib/assistant/words";
import { span, traceFacts, withTrace } from "@/lib/assistant/trace";
import { db } from "@/lib/db";

/** `running`: a build left to run after the reply (a minute's AI estimate) — the panel runs it next (/api/assistant/run). */
export type AskResult = { ok: true; reply: string; feed: AssistantFeed; running?: string | null; speed?: TurnSpeed | null } | { ok: false; error: string };

const askInput = z.object({ text: z.string().trim().min(1).max(1200), spoken: z.boolean().optional() });
// `many` (2026-12-07): answered on the Operator's board, where other read-backs may wait beside this one (lib/assistant/many).
const answerInput = z.object({ actionId: z.string().min(1).max(64), answer: z.enum(["yes", "no"]), pin: z.string().regex(/^\d{4}$/).optional(), many: z.boolean().optional() });

export async function askAssistant(raw: unknown): Promise<AskResult> {
  const parsed = askInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Say or type what you need." };
  // Timed like the route that tells a turn as it happens (lib/assistant/trace): the sign-in, the turn, the read back.
  return withTrace<AskResult>("action", async () => {
    const actor = await span("auth", actorForSession());
    const turn = await handleTurn({ actor, text: parsed.data.text, spoken: parsed.data.spoken });
    // How long it took, for the readout — only while this person is on the new engine (lib/assistant/speed).
    return { ok: true, reply: turn.reply, feed: await span("feed", readFeed(actor)), running: turn.running ?? null, speed: turn.speed?.engine === "new" ? turn.speed : null };
  });
}

/** "Do it" / "Cancel" on a read-back in the panel. The answer is kept in the
 *  conversation as if typed, so the log reads the same on every channel; the
 *  read-back card itself carries the action (its stamp turns Done / Cancelled),
 *  so these two lines are plain ones. */
export async function answerAssistant(raw: unknown): Promise<AskResult> {
  const parsed = answerInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That answer couldn't be read." };
  // Timed too (lib/assistant/trace): a tap on Do it is a request like any other, and what it runs is its `tool` stage.
  return withTrace<AskResult>("answer", async () => {
    const actor = await span("auth", actorForSession());
    traceFacts({ organizationId: actor.organizationId, userId: actor.userId, channel: actor.channel, kind: "quick" });
    const { actionId, answer, pin } = parsed.data;
    const keep = (direction: "IN" | "OUT", body: string, meta: string | null = null) =>
      db.assistantMessage.create({ data: { organizationId: actor.organizationId, userId: actor.userId, channel: actor.channel, direction, body, ...(meta ? { metaJson: meta } : {}) }, select: { id: true } });
    // The PIN itself is never kept in the conversation.
    const [tap, many] = await span("start", Promise.all([keep("IN", answer === "yes" ? (pin ? "Do it (with PIN)" : "Do it") : "Cancel"), parsed.data.many ? import("@/lib/assistant/open").then((m) => m.operatorAppFor(actor.userId)) : false]));
    const stopped = answer === "yes" ? 0 : await span("tool:cancel", callOff(actor, actionId));
    const reply = answer === "yes" ? await span("tool:approve", approve(actor, actionId, new Date(), pin ?? null, { many })) : stopped > 1 ? "OK — I won't do any of it." : stopped ? "OK — I won't do it." : "That's no longer waiting.";
    // The reply names the tap it answers and the change it was on (shared MessageMeta `re`, `about`): other requests
    // may be answered around it, and other read-backs may wait beside that one.
    await span("keep", keep("OUT", reply, packMeta({ re: tap.id, about: actionId })));
    return { ok: true, reply, feed: await span("feed", readFeed(actor)) };
  });
}

export async function loadAssistantFeed(): Promise<AssistantFeed> {
  const actor = await actorForSession();
  return readFeed(actor);
}

/** The Tasks sheet (2026-11-05): the person's own changes of the last week, newest first. */
export async function loadAssistantTasks(): Promise<FeedAction[]> {
  const actor = await actorForSession();
  const { readTasks } = await import("@/lib/assistant/engine");
  return readTasks(actor);
}

// ── Settings → Assistant: the phone that texts it (2026-11-04) ───────────────

export interface AssistantPhoneView {
  /** Why this person has no Assistant (the field crew), or null. */
  closed: string | null;
  /** The Assistant's number, E.164 and as it reads; null until it is set up. */
  number: string | null;
  numberWords: string | null;
  link: { phone: string; phoneWords: string; active: boolean; linkedAt: string | null } | null;
  contactUrl: string | null;
  usage: { used: number; limit: number | null };
  /** Platform admins only: whether the Assistant is open to every account yet (lib/assistant/open). */
  preview: { openToAll: boolean } | null;
  /** The 4-digit PIN that money (invoices, financing links) asks for with the yes (lib/assistant/pin): set or not. */
  pin: { set: boolean };
  /** The morning briefing and the alerts this person turned on (lib/assistant/prefs). */
  prefs: AssistantPrefs;
  /** Platform admins only, while it is tested (2026-11-13): which engine they talk to, and their own words for the ears. */
  speed: { engine: OperatorEngine; words: string[]; liveVoice: boolean; shortWay: boolean; fewTools: boolean } | null;
}

/** Should this person see the Assistant's rows: it is open to them, and their role has it. Never throws. */
export async function assistantVisible(): Promise<boolean> {
  return (await assistantDoor()).visible;
}

/** The rows' and the dial button's one question per page load: do they have the Operator (`visible`), and is
 *  theirs the new screen (`app` — /operator, lib/assistant/open operatorAppFor: platform admins until the owner
 *  opens it)? A phone's row and dial go to whichever is theirs (owner, 2026-12-03). Never throws. */
export async function assistantDoor(): Promise<{ visible: boolean; app: boolean }> {
  try {
    const actor = await actorForSession();
    const [{ OPERATOR_PAUSED, refusal }, { operatorAppFor }] = await Promise.all([import("@/lib/assistant/actor"), import("@/lib/assistant/open")]);
    // On the Free plan the row stays (owner, 2026-11-09): the panel opens and says the Operator is paused. On the
    // new plans without the Operator tool it is gone (OPERATOR_NOT_ON_PLAN — no locks, owner 2026-11-10).
    const [why, app] = await Promise.all([refusal(actor, "today", false), operatorAppFor(actor.userId)]);
    const visible = why === null || why === OPERATOR_PAUSED;
    return { visible, app: visible && app };
  } catch {
    return { visible: false, app: false };
  }
}

/** Open the Assistant to every account (true), or back to platform admins only (false). */
export async function setAssistantOpen(raw: unknown): Promise<AssistantPhoneView> {
  const on = z.boolean().parse(raw);
  const { requirePlatformAdmin } = await import("@/lib/orgContext");
  await requirePlatformAdmin();
  const { setAssistantOpenToAll } = await import("@/lib/assistant/open");
  await setAssistantOpenToAll(on);
  return loadAssistantPhone();
}

export async function loadAssistantPhone(): Promise<AssistantPhoneView> {
  const actor = await actorForSession();
  const { refusal } = await import("@/lib/assistant/actor");
  const { assistantNumber, linkOf, phoneWords } = await import("@/lib/assistant/phone");
  const closed = await refusal(actor, "today", false);
  const number = await assistantNumber();
  const link = closed ? null : await linkOf(actor.organizationId, actor.userId);
  const feed = closed ? null : await readFeed(actor);
  const { assistantOpenToAll } = await import("@/lib/assistant/open");
  const admin = await db.user.findUnique({ where: { id: actor.userId }, select: { isPlatformAdmin: true } });
  const preview = admin?.isPlatformAdmin ? { openToAll: await assistantOpenToAll() } : null;
  const { hasPin } = await import("@/lib/assistant/pin");
  const { readPrefs, DEFAULT_PREFS } = await import("@/lib/assistant/prefs");
  return {
    closed,
    number,
    numberWords: number ? phoneWords(number) : null,
    link: link ? { ...link, phoneWords: phoneWords(link.phone) } : null,
    contactUrl: number ? "/api/assistant/contact" : null,
    usage: feed?.usage ?? { used: 0, limit: null },
    preview,
    pin: { set: closed ? false : await hasPin(actor.organizationId, actor.userId) },
    prefs: closed ? DEFAULT_PREFS : await readPrefs(actor.organizationId, actor.userId),
    speed: admin?.isPlatformAdmin && !closed ? await speedView(actor.organizationId, actor.userId) : null,
  };
}

async function speedView(organizationId: string, userId: string): Promise<{ engine: OperatorEngine; words: string[]; liveVoice: boolean; shortWay: boolean; fewTools: boolean }> {
  const { readPrefs } = await import("@/lib/assistant/prefs");
  const { engineFor, liveVoiceFor } = await import("@/lib/assistant/words");
  const { routeFor, toolsFor } = await import("@/lib/assistant/route");
  const prefs = await readPrefs(organizationId, userId);
  const engine = engineFor(true, prefs.engine);
  return { engine, words: prefs.words, liveVoice: liveVoiceFor(engine, prefs.voice), shortWay: routeFor(engine, prefs.route) === "short", fewTools: toolsFor(engine, prefs.tools) === "fit" };
}

/** The speed test (2026-11-13, owner: "understand me better and speak back faster"): the new ears and brain or the
 *  ones before, and the person's own words the new ears are given. Platform admins only while it is tested. */
export async function setAssistantSpeed(raw: unknown): Promise<AssistantPhoneView> {
  // `voice` (2026-11-22): the live voice line on or off; a page that does not send it keeps what was set.
  // `route` (2026-12-02): the short way to an answer on or off (lib/assistant/route); the same.
  // `tools` (2026-12-02): only the tools a request needs, or every tool; the same.
  const input = z.object({ engine: z.enum(["new", "classic"]), words: z.string().max(4000), voice: z.enum(["live", "classic"]).optional(), route: z.enum(["short", "all"]).optional(), tools: z.enum(["fit", "all"]).optional() }).parse(raw);
  const { requirePlatformAdmin } = await import("@/lib/orgContext");
  await requirePlatformAdmin();
  const actor = await actorForSession();
  const { readPrefs, writePrefs } = await import("@/lib/assistant/prefs");
  const { parseMyWords } = await import("@/lib/assistant/words");
  const { forgetOperatorSpeed } = await import("@/lib/assistant/speed");
  const before = await readPrefs(actor.organizationId, actor.userId);
  await writePrefs(actor.organizationId, actor.userId, { ...before, engine: input.engine, words: parseMyWords(input.words), voice: input.voice ?? before.voice, route: input.route ?? before.route, tools: input.tools ?? before.tools });
  forgetOperatorSpeed(actor.organizationId, actor.userId);
  return loadAssistantPhone();
}

/** The morning briefing and the alerts: the person's own switches (2026-11-05). Turning the briefing on after its time
 *  has passed today starts it tomorrow. */
export async function setAssistantPrefs(raw: unknown): Promise<AssistantPhoneView> {
  const { BRIEFING_TIMES, dayOf, timeOf } = await import("@/lib/assistant/shared");
  const input = z
    .object({
      briefing: z.object({ on: z.boolean(), time: z.string().refine((t) => BRIEFING_TIMES.includes(t), "Pick a time from the list."), projects: z.boolean().optional() }),
      alerts: z.object({ proposalOpened: z.boolean(), newLead: z.boolean(), promises: z.boolean().optional() }),
      // The language they speak to it in (2026-11-06); a page that doesn't know the setting yet keeps what was set.
      lang: z.enum(SPEECH_LANGS.map((l) => l.code) as [SpeechLang, ...SpeechLang[]]).optional(),
    })
    .parse(raw);
  const actor = await actorForSession();
  const { requireOperator } = await import("@/lib/assistant/actor");
  await requireOperator(actor);
  const { readPrefs, writePrefs } = await import("@/lib/assistant/prefs");
  const before = await readPrefs(actor.organizationId, actor.userId);
  // A page that doesn't know the projects switch yet (part 2) keeps what was set.
  await writePrefs(actor.organizationId, actor.userId, {
    ...input,
    briefing: { ...input.briefing, projects: input.briefing.projects ?? before.briefing.projects },
    // …and one that doesn't know the promise reminders yet (Smart CRM part 4) keeps those.
    alerts: { ...input.alerts, promises: input.alerts.promises ?? before.alerts.promises },
    lang: input.lang ?? before.lang,
    // The speed test's switch and words have their own action (setAssistantSpeed): this form keeps them.
    engine: before.engine,
    words: before.words,
    voice: before.voice,
    route: before.route,
    tools: before.tools,
    // …and the voice picked on the Operator's own screen (setOperatorSay).
    say: before.say,
  });
  if (input.briefing.on && (!before.briefing.on || before.briefing.time !== input.briefing.time)) {
    const now = new Date();
    if (timeOf(now, actor.timezone) >= input.briefing.time) {
      const { markBriefed } = await import("@/lib/assistant/briefing");
      await markBriefed(actor.organizationId, actor.userId, dayOf(now, actor.timezone));
    }
  }
  return loadAssistantPhone();
}

/** The voice the Operator speaks to this person in (2026-12-07, the owner: "make nice voice"): picked by ear on the
 *  Operator's own screen, one of the desk's voices; null goes back to the shop's desk voice. Their own setting. */
export async function setOperatorSay(raw: unknown): Promise<{ say: string | null }> {
  const { VOICES } = await import("@/lib/aiDesk/shared");
  const input = z.object({ say: z.enum(VOICES).nullable() }).parse(raw);
  const actor = await actorForSession();
  const { requireOperator } = await import("@/lib/assistant/actor");
  await requireOperator(actor);
  const { readPrefs, writePrefs } = await import("@/lib/assistant/prefs");
  const before = await readPrefs(actor.organizationId, actor.userId);
  await writePrefs(actor.organizationId, actor.userId, { ...before, say: input.say });
  return { say: input.say };
}

/** Set (or change) the 4-digit PIN that money actions ask for with the yes (2026-11-05). */
export async function setAssistantPin(raw: unknown): Promise<{ ok: true; view: AssistantPhoneView } | { ok: false; error: string }> {
  const parsed = z.object({ pin: z.string().trim() }).safeParse(raw);
  const pin = parsed.success ? parsed.data.pin : "";
  const { PIN_RE, weakPin, setPin } = await import("@/lib/assistant/pin");
  if (!PIN_RE.test(pin)) return { ok: false, error: "A PIN is four digits." };
  if (weakPin(pin)) return { ok: false, error: "Too easy to guess — not one digit four times, and not a run like 1234." };
  const actor = await actorForSession();
  const { operatorClosed } = await import("@/lib/assistant/actor");
  const closed = await operatorClosed(actor);
  if (closed) return { ok: false, error: closed };
  await setPin(actor.organizationId, actor.userId, pin);
  return { ok: true, view: await loadAssistantPhone() };
}

export async function clearAssistantPin(): Promise<AssistantPhoneView> {
  const actor = await actorForSession();
  const { clearPin } = await import("@/lib/assistant/pin");
  await clearPin(actor.organizationId, actor.userId);
  return loadAssistantPhone();
}

/** A fresh six-digit code to text from the phone being linked. */
export async function startAssistantLink(): Promise<{ ok: true; code: string; expiresAt: string } | { ok: false; error: string }> {
  const actor = await actorForSession();
  const { refusal } = await import("@/lib/assistant/actor");
  const { assistantNumber, startLink } = await import("@/lib/assistant/phone");
  const closed = await refusal(actor, "today", false);
  if (closed) return { ok: false, error: closed };
  if (!(await assistantNumber())) return { ok: false, error: "Texting the AI Operator isn't set up yet." };
  return startLink(actor.organizationId, actor.userId);
}

/** Pause (false) or turn back on (true) texting from the linked phone. */
export async function setAssistantPhoneOn(raw: unknown): Promise<AssistantPhoneView> {
  const on = z.boolean().parse(raw);
  const actor = await actorForSession();
  if (on) {
    const { requireOperator } = await import("@/lib/assistant/actor");
    await requireOperator(actor);
  }
  const { setMyPhoneActive } = await import("@/lib/assistant/phone");
  await setMyPhoneActive(actor.organizationId, actor.userId, on);
  return loadAssistantPhone();
}

export async function unlinkAssistantPhone(): Promise<AssistantPhoneView> {
  const actor = await actorForSession();
  const { unlinkMine } = await import("@/lib/assistant/phone");
  await unlinkMine(actor.organizationId, actor.userId);
  return loadAssistantPhone();
}
