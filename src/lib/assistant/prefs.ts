import "server-only";
// WHAT THE AI OPERATOR SENDS WITHOUT BEING ASKED (2026-11-05, batch 3): each
// person's own switches — the morning briefing and its time, the alert when a
// client opens a proposal, the alert when a new lead comes in. Off until they
// turn them on in Settings → AI Operator. Since 2026-11-06 also the language they
// speak to it in (English unless they pick another). Kept as JSON in SyncState under the
// person, like the PIN (lib/assistant/pin): no schema change, and it works for
// someone who never linked a phone (they get it in the app only).
import { db } from "@/lib/db";
import { DEFAULT_SPEECH_LANG, isSpeechLang, type SpeechLang } from "@/lib/assistant/shared";
import { MY_WORDS_MAX, tidyWords, type OperatorEngine, type OperatorVoice } from "@/lib/assistant/words";
import type { OperatorRoute, OperatorTools } from "@/lib/assistant/route";
import { VOICES, type DeskVoice } from "@/lib/aiDesk/shared";

export interface AssistantPrefs {
  /** projects: the Overview's projects paragraph in it (part 2, 2026-11-09) — on unless they turn it off. */
  briefing: { on: boolean; time: string; projects: boolean };
  /** promises: the reminder when a promise to a client is due or late (Smart CRM part 4) — on unless turned off. */
  alerts: { proposalOpened: boolean; newLead: boolean; promises: boolean };
  /** The language they speak to the Operator in: the ears listen for it. */
  lang: SpeechLang;
  /** The speed test (2026-11-13): the new ears and brain, or the ones before; null = the person's default
   *  (lib/assistant/words engineFor — platform admins only for now). */
  engine: OperatorEngine | null;
  /** Their own words — names, brands, streets — given to the new ears so an accent doesn't lose them. */
  words: string[];
  /** A live conversation on the realtime voice line, or the way before; null = the default for their engine
   *  (lib/assistant/words liveVoiceFor). */
  voice: OperatorVoice | null;
  /** The short way to an answer (2026-12-02, lib/assistant/route) or every request the long way; null = the default
   *  for their engine (routeFor). */
  route: OperatorRoute | null;
  /** Only the tools a request needs (2026-12-02, lib/assistant/route fitGroups) or every tool; null = the default
   *  (toolsFor: off until switched on). */
  tools: OperatorTools | null;
  /** The voice it speaks to this person in (2026-12-07, the owner: "make nice voice" — picked by ear on the
   *  Operator's own screen); null = the shop's desk voice, as before. */
  say: DeskVoice | null;
}

export const DEFAULT_PREFS: AssistantPrefs = { briefing: { on: false, time: "06:30", projects: true }, alerts: { proposalOpened: false, newLead: false, promises: true }, lang: DEFAULT_SPEECH_LANG, engine: null, words: [], voice: null, route: null, tools: null, say: null };

const PREFIX = "assistant:prefs:";
const keyOf = (organizationId: string, userId: string) => `${PREFIX}${organizationId}:${userId}`;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Tolerant: anything missing or odd falls back to the default. */
export function parsePrefs(raw: string | null | undefined): AssistantPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<{ briefing: Partial<AssistantPrefs["briefing"]>; alerts: Partial<AssistantPrefs["alerts"]>; lang: unknown; engine: unknown; words: unknown; voice: unknown; route: unknown; tools: unknown; say: unknown }>;
    const time = typeof v.briefing?.time === "string" && TIME_RE.test(v.briefing.time) ? v.briefing.time : DEFAULT_PREFS.briefing.time;
    return {
      briefing: { on: v.briefing?.on === true, time, projects: v.briefing?.projects !== false },
      alerts: { proposalOpened: v.alerts?.proposalOpened === true, newLead: v.alerts?.newLead === true, promises: v.alerts?.promises !== false },
      lang: isSpeechLang(v.lang) ? v.lang : DEFAULT_SPEECH_LANG,
      engine: v.engine === "new" || v.engine === "classic" ? v.engine : null,
      words: Array.isArray(v.words) ? tidyWords(v.words, MY_WORDS_MAX) : [],
      voice: v.voice === "live" || v.voice === "classic" ? v.voice : null,
      route: v.route === "short" || v.route === "all" ? v.route : null,
      tools: v.tools === "fit" || v.tools === "all" ? v.tools : null,
      say: typeof v.say === "string" && (VOICES as readonly string[]).includes(v.say) ? (v.say as DeskVoice) : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function readPrefs(organizationId: string, userId: string): Promise<AssistantPrefs> {
  const row = await db.syncState.findUnique({ where: { key: keyOf(organizationId, userId) }, select: { cursor: true } }).catch(() => null);
  return parsePrefs(row?.cursor);
}

export async function writePrefs(organizationId: string, userId: string, prefs: AssistantPrefs): Promise<void> {
  const key = keyOf(organizationId, userId);
  const cursor = JSON.stringify(parsePrefs(JSON.stringify(prefs)));
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
}

/** Everyone who set anything, with their switches — the minute job and the alert hooks read it. */
export async function allPrefs(organizationId?: string): Promise<{ organizationId: string; userId: string; prefs: AssistantPrefs }[]> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: organizationId ? `${PREFIX}${organizationId}:` : PREFIX } }, select: { key: true, cursor: true } });
  const out: { organizationId: string; userId: string; prefs: AssistantPrefs }[] = [];
  for (const r of rows) {
    const [org, user] = r.key.slice(PREFIX.length).split(":");
    if (org && user) out.push({ organizationId: org, userId: user, prefs: parsePrefs(r.cursor) });
  }
  return out;
}
