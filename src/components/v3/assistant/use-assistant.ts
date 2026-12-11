"use client";
// THE ASSISTANT · THE CONVERSATION'S STATE (2026-11-04), shared by the desk panel
// and the handheld page. The conversation lives in the database (AssistantMessage),
// so it is the same on every device: read when the surface opens, replaced by
// what each answer brings back. While a request is out, the person's words show
// at once (optimistically) with "Working on it…" under them. A build that takes
// a while (slice 3) answers "On it…" first — that reply comes back at once, to be
// spoken — then runs (/api/assistant/run) while the conversation is read every
// few seconds (the sheet's trace moves), and lands as `landed` when it is done.
//
// 2026-11-22 (owner: "so slow … make it responsive as it shows on this video"): a request is told as it happens
// (/api/assistant/turn, lib/assistant/stream) — `turn` holds its look-ups as they start and end, the answer's words
// as they are written and a read-back the moment it is planned; the reply's words arrive before the conversation is
// read again (`onReply`: the voice starts then). The panel's own action stays as the way back when the route is not
// there.

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { askAssistant } from "@/actions/assistant";
// (the conversation, the week's changes and a tap's yes or no are asked for by address — ./wire, 2026-12-08: a page
//  from an older version of the app loses its server actions when a new one goes live)
import { answerTap, feedNow as feedByAddress, tasksNow, conversationTo } from "@/components/v3/assistant/wire";
import { DEFAULT_SPEECH_LANG, isSpeechLang, type AssistantFeed, type FeedAction, type FeedMessage, type SpeechLang } from "@/lib/assistant/shared";
import type { SpeedReadout, TurnSpeed } from "@/lib/assistant/words";
import { EMPTY_TURN, readLines, takeEvent, type LiveTurn, type TurnEvent } from "@/lib/assistant/stream";

/** What the ears say as they hand a spoken request on (use-deck-speech, onHandOn). */
type HandOn = { sinceVoiceMs: number | null; heardMs: number | null; ears: "meter" | "timed"; rest: boolean };

export type AssistantState = {
  feed: AssistantFeed | null;
  /** The person's words waiting for an answer (shown before the server has them). */
  pending: string | null;
  busy: boolean;
  /** Whether a request or an answer is out right now — read at the moment, not as of the last render (the ears hear
   *  between renders: a sentence heard then is queued, never sent into a refusal and lost). */
  isBusy: () => boolean;
  /** The request that is out, as it happens: its look-ups, the answer so far, a read-back just planned. Null when
   *  none is out — or when this one is not told as it goes (the way back). */
  turn: LiveTurn | null;
  /** A build is running (an estimate): its answer is on the way. */
  building: boolean;
  /** The last build's words when it landed, for the voice (a new object each time). */
  landed: { id: string; text: string } | null;
  error: string | null;
  /** The Tasks sheet: the person's changes of the last week, newest first (null until read). */
  tasks: FeedAction[] | null;
  /** Spoken answers off (a loud site); remembered on this device. */
  muted: boolean;
  setMuted: (m: boolean) => void;
  /** The language they speak to it in (Settings → AI Operator), remembered on this device so the ears have it before
   *  the conversation loads; every feed that arrives refreshes it. */
  lang: SpeechLang;
  /** The new engine is on for this person (the speed test, platform admins): the ears go through the server on every
   *  device and wait less. Remembered on this device, like the language, so the ears have it before the feed loads. */
  fast: boolean;
  /** A tap on the dial opens a live voice line for this person (./use-operator-call). Remembered on this device, like
   *  `fast`, so the first tap after the page opens already knows. */
  liveVoice: boolean;
  /** The last turn as it was timed — shown while the new engine is on. */
  speed: SpeedReadout | null;
  /** The ears are handing a request on (their timing of it), and a reply's sound started. */
  noteHandOn: (t: HandOn) => void;
  noteVoiceStart: () => void;
  load: () => void;
  /** A conversation read elsewhere on the page is the one to show now (2026-12-07: the Operator's board asks several
   *  requests at once, each through its own call, and hands what comes back to this one state). */
  takeFeed: (f: AssistantFeed) => void;
  /** The sheet opened or the microphone came on: the server gets ready for the first request (a few minutes apart). */
  warm: () => void;
  loadTasks: () => void;
  /** Sends a request; the reply's words, or null when it didn't go through. A build's first words come back at once.
   *  `spoken`: it was said aloud and the reply is read aloud — the Operator answers in a sentence.
   *  `onEvent`: each thing the turn says as it runs; `onReply`: the reply's words, the moment they exist (before the
   *  conversation is read again) — at most once, and not at all on the way back.
   *  `heard`: on the live voice line, the written version of what they said (the engine weighs it with `text`). */
  ask: (text: string, opts?: { spoken?: boolean; heard?: string | null; onEvent?: (ev: TurnEvent) => void; onReply?: (reply: string) => void }) => Promise<string | null>;
  /** Do it / Cancel on a read-back; the reply's words, or null. `pin`: the four digits a money card asks for. */
  answer: (actionId: string, yes: boolean, pin?: string) => Promise<string | null>;
  /** A new conversation ("new"), or back to a kept one (lib/assistant/threads). False when it could not be done, or
   *  while a request is out. */
  conversation: (id: string) => Promise<boolean>;
};

const FAILED = "That didn't go through. Check your connection and try again.";
const TURN_URL = "/api/assistant/turn";
const WARM_EVERY_MS = 3 * 60_000;
const LIVE_EVENTS = new Set(["step", "stepDone", "stepGone", "words", "clear", "card"]);
type Told = { ok: true; reply: string; feed: AssistantFeed; running: string | null; speed: TurnSpeed | null; repliedAt: number; trace?: string | null } | { ok: false; error: string };
/** How long a request's own times wait for its voice to start before they are told without it (typed, muted). */
const TIMES_WAIT_MS = 8000;
/** `gone`: the route is not there (the way back is safe: nothing began). `unsure`: it may have begun. */
type ToldOrNot = Told | "gone" | "unsure";
const MUTED_KEY = "jf-operator-muted";

function readMuted(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}
const MUTED_EVENT = "jf-operator-muted";
function subscribeMuted(onChange: () => void) {
  window.addEventListener(MUTED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(MUTED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const LANG_KEY = "jf-operator-lang";
const LANG_EVENT = "jf-operator-lang";
function readLang(): SpeechLang {
  try {
    const v = typeof window !== "undefined" ? window.localStorage.getItem(LANG_KEY) : null;
    return isSpeechLang(v) ? v : DEFAULT_SPEECH_LANG;
  } catch {
    return DEFAULT_SPEECH_LANG;
  }
}
function subscribeLang(onChange: () => void) {
  window.addEventListener(LANG_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(LANG_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function rememberLang(lang: SpeechLang) {
  if (readLang() === lang) return;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* no storage here */
  }
  window.dispatchEvent(new Event(LANG_EVENT));
}

const FAST_KEY = "jf-operator-fast";
const FAST_EVENT = "jf-operator-fast";
function readFast(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(FAST_KEY) === "1";
  } catch {
    return false;
  }
}
function subscribeFast(onChange: () => void) {
  window.addEventListener(FAST_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FAST_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function rememberFast(fast: boolean) {
  if (readFast() === fast) return;
  try {
    window.localStorage.setItem(FAST_KEY, fast ? "1" : "0");
  } catch {
    /* no storage here */
  }
  window.dispatchEvent(new Event(FAST_EVENT));
}

const LIVE_KEY = "jf-operator-live";
const LIVE_EVENT = "jf-operator-live";
function readLive(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(LIVE_KEY) === "1";
  } catch {
    return false;
  }
}
function subscribeLive(onChange: () => void) {
  window.addEventListener(LIVE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(LIVE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function rememberLive(live: boolean) {
  if (readLive() === live) return;
  try {
    window.localStorage.setItem(LIVE_KEY, live ? "1" : "0");
  } catch {
    /* no storage here */
  }
  window.dispatchEvent(new Event(LIVE_EVENT));
}

/** The conversation as last read on this page (owner, 2026-12-10: "when opening AI operator when I already had a
 *  session in there it takes time to load all the messages and for a moment it shows an empty conversation"): a panel
 *  opened again starts from it at once, and the reading that follows brings it up to date. Memory only — gone with
 *  the page. */
let lastFeed: AssistantFeed | null = null;

export function useAssistant(): AssistantState {
  const [feed, setFeed] = useState<AssistantFeed | null>(() => lastFeed);
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState<LiveTurn | null>(null);
  const [building, setBuilding] = useState(false);
  const [landed, setLanded] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<FeedAction[] | null>(null);
  const muted = useSyncExternalStore(subscribeMuted, readMuted, () => false);
  const lang = useSyncExternalStore(subscribeLang, readLang, () => DEFAULT_SPEECH_LANG);
  const fast = useSyncExternalStore(subscribeFast, readFast, () => false);
  const liveVoice = useSyncExternalStore(subscribeLive, readLive, () => false);
  const [speed, setSpeed] = useState<SpeedReadout | null>(null);
  /** The ears' last hand-on (and when), and when the last answer arrived — the readout's two ends. */
  const handOn = useRef<(HandOn & { at: number }) | null>(null);
  const answeredAt = useRef(0);
  /** How long after its words the last reply's sound started, when that was before the turn's own readout existed. */
  const voiceEarly = useRef<number | null>(null);
  const noteHandOn = useCallback((t: HandOn) => {
    handOn.current = { ...t, at: Date.now() };
  }, []);
  /** THE PAGE'S OWN TIMES FOR THE LAST REQUEST (2026-12-02, lib/assistant/trace): what only the page can know — how
   *  long it waited after their last word, how long the writing down took, how long the answer took to arrive and
   *  its voice to start. Told to the server once, under the request's Trace ID, when the voice starts or after a few
   *  seconds without one. Numbers only; never in the way of the conversation. */
  const timesOut = useRef<{ id: string; times: { sentMs: number | null; heardMs: number | null; answeredMs: number; voiceMs: number | null }; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const tellTimes = useCallback(() => {
    const p = timesOut.current;
    if (!p) return;
    timesOut.current = null;
    if (p.timer) clearTimeout(p.timer);
    void fetch(TURN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trace: p.id, client: p.times }), keepalive: true }).catch(() => undefined);
  }, []);
  const noteVoiceStart = useCallback(() => {
    if (!answeredAt.current) return;
    const voiceMs = Date.now() - answeredAt.current;
    answeredAt.current = 0;
    // The voice may start before the turn's own readout exists (the reply is said while the conversation is read).
    voiceEarly.current = voiceMs;
    setSpeed((s) => (s && s.voiceMs === null ? { ...s, voiceMs } : s));
    if (timesOut.current) {
      timesOut.current.times.voiceMs = voiceMs;
      tellTimes();
    }
  }, [tellTimes]);
  const loading = useRef(false);
  /** The conversation as last read (what `ask` compares against when a line dropped mid-answer). */
  const feedNow = useRef<AssistantFeed | null>(null);
  const runs = useRef(0);
  const out = useRef(false);
  const isBusy = useCallback(() => out.current, []);

  const setMuted = useCallback((m: boolean) => {
    try {
      window.localStorage.setItem(MUTED_KEY, m ? "1" : "0");
    } catch {
      /* no storage here */
    }
    window.dispatchEvent(new Event(MUTED_EVENT));
  }, []);

  /** A conversation that arrived: shown, and its language setting kept on the device. */
  const takeFeed = useCallback((f: AssistantFeed) => {
    lastFeed = f;
    feedNow.current = f;
    setFeed(f);
    rememberLang(f.lang);
    rememberFast(f.fast === true);
    rememberLive(f.liveVoice === true);
  }, []);

  const load = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    feedByAddress()
      .then((f) => {
        takeFeed(f);
        setError(null);
      })
      .catch(() => {
        // (signed out, or another person on this page next: what was shown is not kept)
        lastFeed = null;
        setError("The AI Operator couldn't load just now. Close it and open it again.");
      })
      .finally(() => {
        loading.current = false;
      });
  }, [takeFeed]);

  const warmedAt = useRef(0);
  const warm = useCallback(() => {
    if (Date.now() - warmedAt.current < WARM_EVERY_MS) return;
    warmedAt.current = Date.now();
    void fetch(TURN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ warm: true }) }).catch(() => undefined);
  }, []);

  /** One request through the route that tells it as it happens. */
  const askTold = useCallback(async (text: string, opts: { spoken?: boolean; heard?: string | null; onEvent?: (ev: TurnEvent) => void; onReply?: (reply: string) => void }): Promise<ToldOrNot> => {
    let res: Response;
    try {
      res = await fetch(TURN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, ...(opts.spoken ? { spoken: true } : {}), ...(opts.heard ? { heard: opts.heard } : {}) }) });
    } catch {
      return "unsure";
    }
    if (res.status === 404 || res.status === 405) return "gone";
    if (!res.ok || !res.body) {
      if (res.status >= 500) return "unsure";
      const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
      return { ok: false, error: typeof said?.error === "string" ? said.error : FAILED };
    }
    setTurn(EMPTY_TURN);
    let done: Told | null = null;
    let repliedAt = 0;
    await readLines(res.body, (value) => {
      const ev = value as { t?: unknown; ok?: unknown; reply?: unknown; error?: unknown; feed?: unknown; running?: unknown; speed?: unknown };
      if (ev.t === "reply" && typeof ev.reply === "string") {
        if (repliedAt) return;
        repliedAt = Date.now();
        const reply = ev.reply;
        // On the screen at once (a read-back's card is there already and says it).
        setTurn((cur) => (cur && !cur.cards.length ? { ...cur, words: reply } : cur));
        opts.onReply?.(reply);
      } else if (ev.t === "done") {
        const trace = typeof (ev as { trace?: unknown }).trace === "string" ? ((ev as { trace?: unknown }).trace as string) : null;
        done = ev.ok === true && typeof ev.reply === "string" && ev.feed ? { ok: true, reply: ev.reply, feed: ev.feed as AssistantFeed, running: typeof ev.running === "string" ? ev.running : null, speed: (ev.speed as TurnSpeed | null) ?? null, repliedAt: repliedAt || Date.now(), trace } : { ok: false, error: typeof ev.error === "string" ? ev.error : FAILED };
      } else if (typeof ev.t === "string" && LIVE_EVENTS.has(ev.t)) {
        setTurn((cur) => takeEvent(cur ?? EMPTY_TURN, ev as TurnEvent));
        opts.onEvent?.(ev as TurnEvent);
      }
    }).catch(() => undefined);
    return done ?? "unsure";
  }, []);

  const loadTasks = useCallback(() => {
    tasksNow()
      .then(setTasks)
      .catch(() => setError("Couldn't read your tasks just now."));
  }, []);

  /** A build left to run: run it, read the conversation every few seconds meanwhile, and say when it landed. */
  const runBuild = useCallback(async (id: string, before: AssistantFeed) => {
    const run = ++runs.current;
    const newest = (f: AssistantFeed | null) => f?.messages[f.messages.length - 1]?.id ?? null;
    const seen = newest(before);
    setBuilding(true);
    let done = false;
    const call = fetch("/api/assistant/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
      .then((x) => (x.ok ? (x.json() as Promise<{ ran?: boolean }>) : null))
      .catch(() => null)
      .finally(() => {
        done = true;
      });
    // The trace moves while it runs; a build run elsewhere (the minute job) is seen the same way, a few minutes at most.
    let after: AssistantFeed | null = null;
    for (let i = 0; i < 70 && run === runs.current; i++) {
      await new Promise((res) => setTimeout(res, 2500));
      after = await feedByAddress().catch(() => null);
      if (after) takeFeed(after);
      if (newest(after) !== seen) break;
      if (done) {
        const r = await call;
        if (r?.ran) {
          after = await feedByAddress().catch(() => after);
          if (after) takeFeed(after);
          break;
        }
      }
    }
    if (run !== runs.current) return;
    setBuilding(false);
    const last = after?.messages[after.messages.length - 1];
    if (last && last.direction === "OUT" && last.id !== seen) setLanded({ id: last.id, text: last.body });
  }, [takeFeed]);

  const ask = useCallback(
    async (text: string, opts?: { spoken?: boolean; heard?: string | null; onEvent?: (ev: TurnEvent) => void; onReply?: (reply: string) => void }) => {
      const t = text.trim();
      if (!t || out.current) return null;
      out.current = true;
      setBusy(true);
      setPending(t);
      setError(null);
      try {
        const asked = Date.now();
        // The ears handed this on a moment ago (a spoken turn): their timing belongs to it.
        const ears = opts?.spoken && handOn.current && asked - handOn.current.at < 4000 ? handOn.current : null;
        handOn.current = null;
        voiceEarly.current = null;
        // The request before never heard its voice start: its times go now, as they are.
        tellTimes();
        const newestOf = (f: AssistantFeed | null) => f?.messages[f.messages.length - 1]?.id ?? null;
        const before = newestOf(feedNow.current);
        let told = await askTold(t, {
          spoken: opts?.spoken,
          heard: opts?.heard,
          onEvent: opts?.onEvent,
          onReply: (reply) => {
            // The voice is timed from here: the words exist, the conversation is still being read.
            answeredAt.current = Date.now();
            opts?.onReply?.(reply);
          },
        });
        if (told === "unsure") {
          // It may have reached the server (the line dropped mid-answer): never asked twice — a change could be planned
          // twice. The conversation says whether it was answered.
          await new Promise((res) => setTimeout(res, 1500));
          const after = await feedByAddress().catch(() => null);
          const last = after?.messages[after.messages.length - 1];
          if (after && last && last.direction === "OUT" && last.id !== before) told = { ok: true, reply: last.body, feed: after, running: null, speed: null, repliedAt: Date.now() };
          else {
            if (after) takeFeed(after);
            setError(FAILED);
            return null;
          }
        }
        if (told === "gone") {
          // The route is not on this server (an older deployment answered): the panel's own action, as before.
          const r = await askAssistant({ text: t, ...(opts?.spoken ? { spoken: true } : {}) });
          told = r.ok ? { ok: true, reply: r.reply, feed: r.feed, running: r.running ?? null, speed: r.speed ?? null, repliedAt: Date.now() } : { ok: false, error: r.error };
          if (told.ok) answeredAt.current = told.speed ? Date.now() : 0;
        }
        if (!told.ok) {
          setError(told.error);
          return null;
        }
        takeFeed(told.feed);
        if (told.trace) {
          // A timed-pieces turn has no last word to count from (the ears say so): its wait is not told.
          const times = { sentMs: ears && ears.ears !== "timed" ? ears.sinceVoiceMs : null, heardMs: ears?.heardMs ?? null, answeredMs: told.repliedAt - asked, voiceMs: voiceEarly.current };
          timesOut.current = { id: told.trace, times, timer: null };
          // Its voice already started (the reply is said while the conversation is read): told at once.
          if (times.voiceMs !== null) tellTimes();
          else timesOut.current.timer = setTimeout(tellTimes, TIMES_WAIT_MS);
        }
        // Nobody times the voice of a request that is neither read out for the readout nor traced.
        if (!told.speed && !told.trace) answeredAt.current = 0;
        setSpeed(told.speed ? { sentMs: ears?.sinceVoiceMs ?? null, heardMs: ears?.heardMs ?? null, answeredMs: told.repliedAt - asked, voiceMs: voiceEarly.current, ears: ears?.ears, rest: ears?.rest, server: told.speed } : null);
        if (told.running) void runBuild(told.running, told.feed);
        return told.reply;
      } catch {
        setError(FAILED);
        return null;
      } finally {
        out.current = false;
        setTurn(null);
        setPending(null);
        setBusy(false);
      }
    },
    [askTold, runBuild, takeFeed, tellTimes],
  );

  const answer = useCallback(
    async (actionId: string, yes: boolean, pin?: string) => {
      if (out.current) return null;
      out.current = true;
      setBusy(true);
      setPending(yes ? "Do it" : "Cancel");
      setError(null);
      try {
        const r = await answerTap({ actionId, answer: yes ? "yes" : "no", ...(pin ? { pin } : {}) });
        if (r.ok) takeFeed(r.feed);
        else setError(r.error);
        return r.ok ? r.reply : null;
      } catch {
        setError(FAILED);
        return null;
      } finally {
        out.current = false;
        setPending(null);
        setBusy(false);
      }
    },
    [takeFeed],
  );

  const conversation = useCallback(
    async (id: string) => {
      if (out.current) return false;
      try {
        takeFeed(await conversationTo(id));
        setError(null);
        return true;
      } catch {
        setError("That conversation couldn't be opened. Try again.");
        return false;
      }
    },
    [takeFeed],
  );

  return { feed, pending, busy, isBusy, turn, building, landed, error, tasks, muted, setMuted, lang, fast, liveVoice, speed, noteHandOn, noteVoiceStart, load, takeFeed, warm, loadTasks, ask, answer, conversation };
}

/** A reply as it is read out: the read-back's tap prompt becomes a spoken one, a dash range "to", money in whole
 *  dollars with the tax folded in (2026-11-05: "$14,968.83 ($14,121.54 + $847.29 tax)" is said "$14,969 with tax"). */
export function forSpeech(text: string): string {
  return text
    .replace(/Enter your PIN and tap Do it, or Cancel\.?/g, "Enter your PIN on the screen, then tap Do it.")
    .replace(/Tap Do it to go ahead, or Cancel\.?/g, "Say yes to do it, or no.")
    // A link is for the eyes: it is on the screen, never read out letter by letter.
    .replace(/Open it:\s*https?:\/\/\S+/g, "The link is on your screen.")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s*\(\$[\d,]+(?:\.\d{2})?\s*\+\s*\$[\d,]+(?:\.\d{2})?\s*tax\)/g, " with tax")
    .replace(/\$(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})/g, (_m, whole: string, cents: string) => `$${Math.round(Number(whole.replace(/,/g, "")) + Number(cents) / 100).toLocaleString("en-US")}`)
    .replace(/\s*–\s*/g, " to ")
    .replace(/\s*—\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Messages with the read-back's own prompt line taken off (the card has its buttons). */
export function shownBody(m: FeedMessage): string {
  if (!m.action) return m.body;
  return m.body.replace(/\s*(Tap Do it to go ahead, or Cancel\.|Enter your PIN and tap Do it, or Cancel\.|Reply YES to do it, or NO\.|Reply YES and your PIN \(like YES 1234\), or NO\.)\s*$/, "");
}
