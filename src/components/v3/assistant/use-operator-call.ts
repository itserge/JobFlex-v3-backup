"use client";
// THE OPERATOR ON A LIVE VOICE LINE — THE PAGE'S SIDE (2026-11-22; lib/assistant/liveCall has the why and the words).
// One conversation: the microphone and a speaker joined to OpenAI's realtime API over WebRTC with a key made for it
// (/api/assistant/live), the events of the line on its data channel. The voice hears the person itself and speaks
// itself; when it wants something from JobFlex it calls its one tool, and that request goes through `ask` — the
// same engine, the same conversation on the screen, the same read-back and yes as a typed or a held request.
//
// start() answers "live", or "fallback" when this person's conversations are not on the voice line or the line
// could not be opened — the sheet then talks the way it did before, so a tap on the dial always gets a conversation —
// or "failed" when there is nothing to fall back to (the microphone is refused).
import { useCallback, useEffect, useRef, useState } from "react";
import { heardAs, heardForRequest, LIVE_HANG_UP, LIVE_NOTE_WAIT_MS, LIVE_TOOL, liveGreet, liveNews, liveNote, liveSay, liveToolOutput, liveToolResult, modeAfter, needsNote, readLiveEvent, type LiveMode, type LiveStart } from "@/lib/assistant/liveCall";
import { noteMic } from "@/lib/micOwner";
import { forSpeech } from "./use-assistant";

export type CallPhase = "off" | "starting" | "live";
export type CallStart = "live" | "fallback" | "failed";

type Conn = {
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  mic: MediaStream | null;
  audio: HTMLAudioElement;
  startedAt: number;
  live: boolean;
  ended: boolean;
  /** A turn of the voice's is being spoken or written (asked for a moment ago, or begun): the next ones wait here,
   *  in order — a tool's answer, news from the app, the reply to what the person said meanwhile. */
  responseOpen: boolean;
  responseAt: number;
  queue: Array<{ event: Record<string, unknown>; jobflex: boolean }>;
  /** The turn in progress is JobFlex's answer being said (liveSay, news) — not the voice's own words. */
  sayingJobflex: boolean;
  /** The person's turn that has just ended and is not answered yet: it waits a moment for its written version. */
  turn: { itemId: string; answered: boolean; timer: number } | null;
  /** Turns whose written version the voice has been given. */
  noted: Set<string>;
  /** What the person said since the voice last asked JobFlex for something, as written down — it goes to JobFlex
   *  with the next request (the engine weighs the two versions of a number). */
  written: string[];
  /** Round-hundred streets ("300th") the voice has been told to ask about on this line: once each. */
  roundAsked: Set<number>;
  /** The ways of listening (lib/assistant/liveCall liveListen) and the one that is on; null = a line opened the plain way. */
  listen: Record<LiveMode, Record<string, unknown>> | null;
  mode: LiveMode;
  /** A change has just been read back: the next thing they say is a yes, a no or a correction. */
  expectYes: boolean;
  /** The goodbye is being said: the line closes when it has been. */
  closing: boolean;
  /** Requests JobFlex is working on for the voice. */
  working: number;
  /** When anyone last made a sound — the line closes itself after a long quiet. */
  lastSound: number;
  /** THE LINE'S OWN CLOCK (2026-12-03, lib/assistant/trace): when the line last noticed the person had stopped
   *  speaking, when that turn's written version landed, and when JobFlex's answer was last handed to the voice to
   *  say (0: said already, or none) — so a spoken request's wait is measured on the live line as it is the way before. */
  stoppedAt: number;
  writtenAt: number;
  answerAt: number;
  timers: number[];
};

export interface OperatorCall {
  phase: CallPhase;
  /** The line can be opened in this browser at all. */
  supported: boolean;
  /** The person's words as the line writes them down (their current turn), and the voice's last words. */
  heard: string;
  said: string;
  userSpeaking: boolean;
  speaking: boolean;
  seconds: number;
  start: () => Promise<CallStart>;
  end: () => void;
  /** News from the app for the voice to tell (a build landed, a button tapped). Nothing when the line is not open. */
  tell: (news: string) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const LIVE_URL = "/api/assistant/live";

function closeConn(c: Conn) {
  for (const t of c.timers) window.clearTimeout(t);
  c.timers = [];
  if (c.turn) window.clearTimeout(c.turn.timer);
  c.queue = [];
  try {
    c.dc?.close();
  } catch {
    /* closed */
  }
  try {
    c.pc?.close();
  } catch {
    /* closed */
  }
  for (const t of c.mic?.getTracks() ?? []) t.stop();
  try {
    c.audio.pause();
    c.audio.srcObject = null;
  } catch {
    /* gone */
  }
}

const send = (c: Conn, obj: unknown) => {
  if (!c.ended && c.dc && c.dc.readyState === "open") c.dc.send(JSON.stringify(obj));
};
/** A turn of the voice's — now, or after the one in progress (never into it). `jobflex`: the turn says JobFlex's
 *  own words (an answer, news), so numbers in it are not the voice asking for a detail. */
const respond = (c: Conn, event: Record<string, unknown> = { type: "response.create" }, jobflex = false) => {
  if (c.responseOpen) {
    c.queue.push({ event, jobflex });
    return;
  }
  c.responseOpen = true;
  c.responseAt = Date.now();
  c.sayingJobflex = jobflex;
  send(c, event);
};
/** The voice's turn is over (or never began): the next one waiting goes. */
const turnOver = (c: Conn) => {
  c.responseOpen = false;
  c.sayingJobflex = false;
  const next = c.queue.shift();
  if (next) respond(c, next.event, next.jobflex);
};
/** The written version of a turn goes to the voice as a note — with the question to ask about a round-hundred
 *  street the first time one comes up. */
const giveNote = (c: Conn, itemId: string, transcript: string) => {
  const { round } = heardAs(transcript);
  send(c, liveNote(transcript, !c.roundAsked.has(round)));
  if (round) c.roundAsked.add(round);
  c.noted.add(itemId);
};
/** The person's turn `itemId` is answered. While a detail is being given it has waited for its written version, and
 *  that goes to the voice first (`transcript` null = it did not come in time; empty = nothing was said — a cough, a
 *  door: not answered). Any other turn is answered at once, and its note follows when it lands. */
const answerTurn = (c: Conn, itemId: string, transcript: string | null) => {
  const turn = c.turn;
  if (!turn || turn.itemId !== itemId || turn.answered) return;
  turn.answered = true;
  window.clearTimeout(turn.timer);
  if (transcript !== null && !transcript.trim()) return;
  if (transcript && needsNote(transcript, c.mode)) giveNote(c, itemId, transcript);
  c.expectYes = false;
  respond(c);
};

export function useOperatorCall(opts: {
  ask: (text: string, o?: { spoken?: boolean; heard?: string | null }) => Promise<string | null>;
  isBusy: () => boolean;
  onError: (message: string) => void;
  /** A conversation that was open is over — ended here, by the voice's goodbye, a long quiet or its time limit. */
  onEnd?: () => void;
  /** The line is handing a request on to JobFlex: how long since it noticed they stopped speaking, and how long the
   *  written version took (null: it had not landed). The same hand-on the ears before give (use-assistant noteHandOn). */
  onHandOn?: (t: { sinceVoiceMs: number | null; heardMs: number | null; ears: "meter" | "timed"; rest: boolean }) => void;
  /** JobFlex's answer has started to sound on the line (use-assistant noteVoiceStart). */
  onVoiceStart?: () => void;
}): OperatorCall {
  const [phase, setPhase] = useState<CallPhase>("off");
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [supported] = useState(() => typeof window !== "undefined" && typeof RTCPeerConnection === "function" && Boolean(navigator.mediaDevices?.getUserMedia));
  const conn = useRef<Conn | null>(null);
  const tick = useRef<number | null>(null);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  const hangUp = useCallback((c: Conn) => {
    if (c.ended) return;
    c.ended = true;
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    const secs = c.live ? Math.max(1, Math.round((Date.now() - c.startedAt) / 1000)) : 0;
    closeConn(c);
    if (conn.current === c) conn.current = null;
    setPhase("off");
    setHeard("");
    setSaid("");
    setUserSpeaking(false);
    setSpeaking(false);
    setSeconds(0);
    if (secs) void fetch(LIVE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ended: secs }), keepalive: true }).catch(() => undefined);
    if (c.live) optsRef.current.onEnd?.();
  }, []);

  /** A request from the voice: through the engine, and its answer back for the voice to say. */
  const runTool = useCallback(async (c: Conn, callId: string, request: string) => {
    c.working++;
    let reply: string | null = null;
    try {
      const text = request.trim().slice(0, 1200);
      if (text) {
        // One request at a time: said while the last one is still being answered, it goes right after.
        for (let i = 0; i < 400 && optsRef.current.isBusy() && !c.ended; i++) await sleep(200);
        if (c.ended) return;
        // What they said, as written down, goes with it: two listeners that mishear numbers differently.
        const heard = heardForRequest(c.written);
        c.written = [];
        // Timed for the request's trace: from the line noticing they stopped to this moment (the voice's own
        // thinking, and any wait for the written version), and how long that version took when it came first.
        const since = c.stoppedAt ? Date.now() - c.stoppedAt : null;
        optsRef.current.onHandOn?.({ sinceVoiceMs: since !== null && since < 120_000 ? since : null, heardMs: c.stoppedAt && c.writtenAt >= c.stoppedAt ? c.writtenAt - c.stoppedAt : null, ears: "meter", rest: false });
        reply = await optsRef.current.ask(text, { spoken: true, heard });
      }
    } catch {
      reply = null;
    } finally {
      c.working--;
    }
    if (c.ended) return;
    c.lastSound = Date.now();
    const output = liveToolOutput(reply === null ? null : forSpeech(reply));
    send(c, liveToolResult(callId, "error" in output ? output : { say: output.say, ...(output.then ? { then: output.then } : {}) }));
    c.expectYes = !("error" in output) && output.waits === "yes";
    // Said in JobFlex's own words, all of them (liveSay) — a read-back is never shortened to "say yes or no".
    c.answerAt = Date.now();
    respond(c, liveSay(output), true);
  }, []);

  const onEvent = useCallback(
    (c: Conn, raw: unknown) => {
      const ev = readLiveEvent(raw);
      if (!ev || c.ended) return;
      if (ev.kind === "tool") {
        if (ev.name === LIVE_HANG_UP) {
          c.closing = true;
          // The goodbye plays out, then the line closes (sooner if the voice says it has finished).
          c.timers.push(window.setTimeout(() => hangUp(c), 4000));
        } else if (ev.name === LIVE_TOOL) void runTool(c, ev.callId, typeof ev.args.request === "string" ? ev.args.request : "");
        else {
          send(c, liveToolResult(ev.callId, { error: "No such tool." }));
          respond(c);
        }
        return;
      }
      if (ev.kind === "turn-over") {
        // Their turn ended: it is answered when its written version is in, or after a moment without it.
        if (c.turn && !c.turn.answered) window.clearTimeout(c.turn.timer);
        const itemId = ev.itemId;
        c.turn = { itemId, answered: false, timer: window.setTimeout(() => answerTurn(c, itemId, null), LIVE_NOTE_WAIT_MS) };
        // Only while a detail is being given is the written version worth the wait.
        if (c.mode !== "detail") answerTurn(c, itemId, null);
      } else if (ev.kind === "heard") {
        setHeard((h) => (ev.final ? ev.text : h + ev.text));
        if (!ev.final) return;
        c.writtenAt = Date.now();
        if (ev.text) c.written = [...c.written, ev.text].slice(-6);
        if (c.turn && c.turn.itemId === ev.itemId && !c.turn.answered) answerTurn(c, ev.itemId, ev.text);
        // Written down after the voice began its answer: it still gets the note, for what it says or asks next.
        else if (ev.text && !c.noted.has(ev.itemId) && needsNote(ev.text, c.mode)) giveNote(c, ev.itemId, ev.text);
      } else if (ev.kind === "said") {
        setSaid((s) => (ev.final ? ev.text : s + ev.text));
        if (!ev.final || !ev.text) return;
        // How the line listens next follows what the voice has just said.
        const next = modeAfter(ev.text, c.mode, c.expectYes, !c.sayingJobflex);
        if (next !== c.mode) {
          c.mode = next;
          if (c.listen) send(c, c.listen[next]);
        }
      } else if (ev.kind === "user-speaking") {
        c.lastSound = Date.now();
        if (!ev.on) c.stoppedAt = Date.now();
        setUserSpeaking(ev.on);
        if (ev.on) setHeard("");
      } else if (ev.kind === "voice") {
        c.lastSound = Date.now();
        // The first sound after JobFlex's answer was handed over is that answer starting (told once).
        if (ev.on && c.answerAt) {
          c.answerAt = 0;
          optsRef.current.onVoiceStart?.();
        }
        setSpeaking(ev.on);
        if (!ev.on && c.closing) c.timers.push(window.setTimeout(() => hangUp(c), 300));
      } else if (ev.kind === "response") {
        if (ev.on) {
          c.responseOpen = true;
          c.responseAt = Date.now();
          setSaid("");
        } else turnOver(c);
      } else if (ev.kind === "error") {
        // Asked for a turn while the line had one of its own going: asked for again when that one is over.
        if (/active response/i.test(ev.message) || ev.code === "conversation_already_has_active_response") c.queue.unshift({ event: { type: "response.create" }, jobflex: false });
        else {
          console.warn(`[operator] live voice: ${ev.message}`);
          // A turn that was refused never ends by itself: the next one waiting goes.
          if (c.responseOpen && Date.now() - c.responseAt < 1500) turnOver(c);
        }
      }
    },
    [hangUp, runTool],
  );

  const start = useCallback(async (): Promise<CallStart> => {
    if (conn.current) return "live";
    if (!supported) return "fallback";
    setPhase("starting");
    // Made inside the tap that started this, so a phone lets it play.
    const audio = new Audio();
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    const c: Conn = { pc: null, dc: null, mic: null, audio, startedAt: Date.now(), live: false, ended: false, responseOpen: false, responseAt: 0, queue: [], sayingJobflex: false, turn: null, noted: new Set(), written: [], roundAsked: new Set(), listen: null, mode: "usual", expectYes: false, closing: false, working: 0, lastSound: Date.now(), stoppedAt: 0, writtenAt: 0, answerAt: 0, timers: [] };
    conn.current = c;
    const giveUp = (how: CallStart, message?: string): CallStart => {
      hangUp(c);
      if (message) optsRef.current.onError(message);
      return how;
    };
    // The key and the microphone are asked for together: the line opens a moment sooner.
    const keyed = fetch(LIVE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(async (r) => (await r.json().catch(() => null)) as LiveStart | null)
      .catch(() => null);
    try {
      c.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      void keyed;
      return giveUp("failed", "The microphone is off for this site. Allow it in the browser's settings, then tap the dial again.");
    }
    noteMic("The AI Operator's live call", c.mic); // one microphone at a time (lib/micOwner): announced, nothing more
    if (c.ended) return "failed";
    const r = await keyed;
    if (c.ended) return "failed";
    if (!r) return giveUp("fallback");
    if (!r.ok) return r.fallback ? giveUp("fallback") : giveUp("failed", r.error);
    c.listen = r.listen;
    try {
      const pc = new RTCPeerConnection();
      c.pc = pc;
      pc.ontrack = (e) => {
        audio.srcObject = e.streams[0];
        void audio.play().catch(() => undefined);
      };
      for (const t of c.mic.getTracks()) pc.addTrack(t, c.mic);
      const dc = pc.createDataChannel("oai-events");
      c.dc = dc;
      dc.onopen = () => {
        if (c.ended) return;
        c.live = true;
        c.startedAt = Date.now();
        c.lastSound = Date.now();
        setPhase("live");
        tick.current = window.setInterval(() => {
          setSeconds(Math.round((Date.now() - c.startedAt) / 1000));
          // A turn of the voice's that never said it was over does not hold the next ones for ever.
          if (c.responseOpen && c.queue.length && Date.now() - c.responseAt > 25_000) turnOver(c);
          // Nobody has said anything for a long while, and nothing is being worked on: the line closes itself.
          if (!c.working && !optsRef.current.isBusy() && Date.now() - c.lastSound > r.idleSeconds * 1000) hangUp(c);
        }, 1000);
        // The Operator speaks first: the line is live.
        respond(c, liveGreet(r.hello));
        c.timers.push(
          window.setTimeout(() => {
            c.closing = true;
            respond(c, { type: "response.create", response: { instructions: "This conversation has reached its time limit: say so in one short sentence — they can tap the dial to start a new one — and stop." } });
            c.timers.push(window.setTimeout(() => hangUp(c), 8000));
          }, r.maxSeconds * 1000),
        );
      };
      dc.onmessage = (e) => onEvent(c, e.data);
      dc.onclose = () => hangUp(c);
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") hangUp(c);
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const res = await fetch(r.callsUrl, { method: "POST", body: offer.sdp, headers: { Authorization: `Bearer ${r.key}`, "Content-Type": "application/sdp" } });
      if (!res.ok) throw new Error(`realtime ${res.status}`);
      if (c.ended) return "failed";
      await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
      // The channel never opened (a network that blocks it): the way before, rather than a silent dial.
      c.timers.push(
        window.setTimeout(() => {
          if (!c.live && !c.ended) {
            hangUp(c);
            optsRef.current.onError("The live voice line didn't connect. Tap the dial to try again.");
          }
        }, 12_000),
      );
      return "live";
    } catch (err) {
      console.warn(`[operator] live voice did not open: ${err instanceof Error ? err.message : String(err)}`);
      return giveUp("fallback");
    }
  }, [supported, hangUp, onEvent]);

  const end = useCallback(() => {
    const c = conn.current;
    if (c) hangUp(c);
  }, [hangUp]);

  const tell = useCallback((news: string) => {
    const c = conn.current;
    if (!c || !c.live || c.ended || !news.trim()) return;
    const [item, turn] = liveNews(news);
    send(c, item);
    respond(c, turn, true);
  }, []);

  // The sheet went away mid-conversation: the line closes, and its minutes are still noted.
  useEffect(
    () => () => {
      const c = conn.current;
      if (c) hangUp(c);
    },
    [hangUp],
  );

  return { phase, supported, heard, said, userSpeaking, speaking, seconds, start, end, tell };
}
