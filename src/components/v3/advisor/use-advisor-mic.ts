"use client";

// BUSINESS ADVISOR · THE MICROPHONE (2026-11-23, stage 6; the rules are lib/advisor/voice). One tap records, the
// screen says it is recording, Stop turns the recording into text and hands the text to the page, which puts it in
// the box the owner types in. Nothing here writes anything: no sound is kept past the request that reads it, and the
// words go nowhere until the owner presses Send.
//
// It is the Advisor's own small recorder, not the AI Operator's hook (deck-voice/use-deck-speech): that one takes
// turns in a conversation — short takes, its own replies spoken back — and this is one person telling a story for up
// to two minutes. They share only the rule that one of them listens at a time (lib/micOwner).
//
// A recording ends: on Stop; on Cancel (thrown away); at two minutes; when the page goes to the background; when
// another JobFlex voice tool takes the microphone; and when the page is left (thrown away, the microphone released).

import { useCallback, useEffect, useRef, useState } from "react";
import { MIC_EVENT, micHeldBy, noteMic } from "@/lib/micOwner";
import { MIC_WORDS, MIME_ORDER, TAKE_BITS_PER_SECOND, TAKE_MAX_SECONDS, TAKE_MIN_MS, micRefusal, micTaken, type MicState, type StopWhy } from "@/lib/advisor/voice";

const ME = "The Business Advisor";
const URL_HEAR = "/api/advisor/transcribe";

export type AdvisorMic = {
  state: MicState;
  /** Whole seconds of the recording in progress. */
  seconds: number;
  /** What to tell the person, in words; null when there is nothing to say. */
  message: string | null;
  /** True when the message is a problem (shown as an error), false when it is a note. */
  trouble: boolean;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  /** After `failed`: send the same recording again. */
  retry: () => void;
  /** After `failed`: throw the recording away. */
  discard: () => void;
  /** The page took the words (Send, or the box was emptied): back to idle. */
  rest: () => void;
};

type Take = { blob: Blob; seconds: number; why: StopWhy };

/** `who`: this microphone's own name, so two of the Advisor's microphones on one page never record at once. */
export function useAdvisorMic(onHeard: (text: string) => void, who: string = ME): AdvisorMic {
  const me = useRef(who);
  const [state, setState] = useState<MicState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [trouble, setTrouble] = useState(false);

  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  }, [onHeard]);
  const stateNow = useRef<MicState>("idle");
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const tick = useRef<number | null>(null);
  const why = useRef<StopWhy | "cancel">("tap");
  const kept = useRef<Take | null>(null);
  const sending = useRef<AbortController | null>(null);
  const alive = useRef(true);
  /** Counts starts, so a microphone that arrives after a Cancel is closed again instead of used. */
  const run = useRef(0);

  const go = useCallback((next: MicState, words: string | null = null, bad = false) => {
    stateNow.current = next;
    if (!alive.current) return;
    setState(next);
    setMessage(words);
    setTrouble(bad);
  }, []);

  const release = useCallback(() => {
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    for (const t of stream.current?.getTracks() ?? []) {
      try {
        t.stop();
      } catch {
        /* already stopped */
      }
    }
    stream.current = null;
    recorder.current = null;
  }, []);

  const send = useCallback(
    async (take: Take) => {
      go("processing", MIC_WORDS.processing);
      const form = new FormData();
      const type = take.blob.type || "audio/webm";
      form.append("audio", take.blob, `advisor.${/mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm"}`);
      form.append("seconds", String(Math.max(1, Math.round(take.seconds))));
      const ctl = new AbortController();
      sending.current = ctl;
      try {
        const res = await fetch(URL_HEAR, { method: "POST", body: form, signal: ctl.signal });
        const body = (await res.json().catch(() => null)) as { text?: unknown; error?: unknown } | null;
        if (!alive.current || ctl.signal.aborted) return;
        if (res.ok) {
          kept.current = null;
          const text = typeof body?.text === "string" ? body.text.trim() : "";
          if (!text) return go("idle", MIC_WORDS.nothing, true);
          heard.current(text);
          return go("heard", take.why === "limit" ? MIC_WORDS.heardAtLimit : take.why === "hidden" ? MIC_WORDS.heardHidden : take.why === "taken" ? MIC_WORDS.heardTaken : MIC_WORDS.heard);
        }
        const said = typeof body?.error === "string" && body.error ? body.error : MIC_WORDS.failed;
        // The server could not read it just now (or was unreachable): the recording is kept, to try again.
        if (res.status >= 500) {
          kept.current = take;
          return go("failed", said, true);
        }
        // Refused for a reason a second try will not change (the lock, the day's limit, too long): say it, keep nothing.
        kept.current = null;
        return go("idle", said, true);
      } catch {
        if (!alive.current || ctl.signal.aborted) return;
        kept.current = take;
        go("failed", MIC_WORDS.failed, true);
      } finally {
        if (sending.current === ctl) sending.current = null;
      }
    },
    [go],
  );

  const finish = useCallback(
    (reason: StopWhy | "cancel") => {
      const rec = recorder.current;
      if (!rec || rec.state === "inactive") return;
      why.current = reason;
      try {
        rec.stop();
      } catch {
        release();
        go("idle");
      }
    },
    [go, release],
  );

  const start = useCallback(() => {
    const now = stateNow.current;
    if (now === "asking" || now === "recording" || now === "processing" || now === "unsupported") return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return go("unsupported", MIC_WORDS.unsupported);
    const other = micHeldBy(me.current);
    if (other) return go("idle", micTaken(other), true);
    kept.current = null;
    const mine = ++run.current;
    go("asking", MIC_WORDS.asking);
    void (async () => {
      let got: MediaStream;
      try {
        got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        if (mine !== run.current || !alive.current) return;
        const kind = micRefusal((err as { name?: unknown })?.name);
        return kind === "blocked" ? go("blocked", MIC_WORDS.blocked, true) : go("idle", kind === "noMic" ? MIC_WORDS.noMic : MIC_WORDS.startFailed, true);
      }
      // Cancelled, or the page was left, while the browser was asking: the microphone is closed again at once.
      if (mine !== run.current || !alive.current) {
        for (const t of got.getTracks()) t.stop();
        return;
      }
      stream.current = got;
      noteMic(me.current, got);
      const mimeType = MIME_ORDER.find((m) => MediaRecorder.isTypeSupported(m));
      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(got, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: TAKE_BITS_PER_SECOND });
      } catch {
        release();
        return go("unsupported", MIC_WORDS.unsupported);
      }
      recorder.current = rec;
      chunks.current = [];
      why.current = "tap";
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.current.push(e.data);
      };
      rec.onstop = () => {
        const ran = Date.now() - startedAt.current;
        const blob = new Blob(chunks.current, { type: rec.mimeType || mimeType || "audio/webm" });
        chunks.current = [];
        const reason = why.current;
        release();
        if (reason === "cancel" || !alive.current) return go("idle");
        if (ran < TAKE_MIN_MS || blob.size === 0) return go("idle", MIC_WORDS.tooShort, true);
        void send({ blob, seconds: ran / 1000, why: reason });
      };
      rec.onerror = () => finish("cancel");
      startedAt.current = Date.now();
      setSeconds(0);
      rec.start(1000);
      go("recording", MIC_WORDS.recording);
      tick.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000);
        if (alive.current) setSeconds(s);
        if (s >= TAKE_MAX_SECONDS) finish("limit");
      }, 250);
    })();
  }, [finish, go, release, send]);

  const stop = useCallback(() => finish("tap"), [finish]);

  const cancel = useCallback(() => {
    run.current++;
    if (stateNow.current === "recording") return finish("cancel");
    if (stateNow.current === "asking") go("idle");
  }, [finish, go]);

  const retry = useCallback(() => {
    if (stateNow.current === "failed" && kept.current) void send(kept.current);
  }, [send]);

  const discard = useCallback(() => {
    kept.current = null;
    go("idle");
  }, [go]);

  const rest = useCallback(() => {
    if (stateNow.current === "heard") go("idle");
  }, [go]);

  // Whether this browser can record at all is known only in the browser: said after the page has loaded.
  useEffect(() => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) go("unsupported", MIC_WORDS.unsupported);
  }, [go]);

  // Never in the background, never two at once, never after the page is left.
  useEffect(() => {
    alive.current = true;
    const hidden = () => {
      if (document.visibilityState === "hidden" && stateNow.current === "recording") finish("hidden");
    };
    const taken = (e: Event) => {
      const who = (e as CustomEvent<{ who?: string }>).detail?.who;
      if (who && who !== me.current && stateNow.current === "recording") finish("taken");
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", hidden);
    window.addEventListener(MIC_EVENT, taken);
    return () => {
      alive.current = false;
      // A microphone the browser hands over after this point belongs to a start that no longer counts.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: its latest value is the point
      run.current++;
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", hidden);
      window.removeEventListener(MIC_EVENT, taken);
      sending.current?.abort();
      kept.current = null;
      why.current = "cancel";
      try {
        if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      } catch {
        /* gone */
      }
      release();
    };
  }, [finish, release]);

  return { state, seconds, message, trouble, start, stop, cancel, retry, discard, rest };
}
