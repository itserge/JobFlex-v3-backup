"use client";
// THE OPERATOR'S OWN SCREEN · ITS VOICE (2026-12-03; held, 2026-12-06; TAPPED, 2026-12-08). The same ears and the
// same voice as the Operator sheet (../assistant/operator-sheet): nothing about hearing or speaking is new.
//  · TAP TO TALK, TAP TO SEND (owner, 2026-12-08: "it's not supposed to be hold, but it's supposed to be tap. So tap
//    it works and tap to end"): a tap turns the ears on, the next tap sends what was said; Cancel drops it. What is
//    being said fills the bubble as it is said (`words`; deck-voice/hold-captions where the server does the hearing).
//    The ears listen the held way (they never end on a pause), so a tap that is never followed by another has its own
//    end: nothing heard in TAP_IDLE_MS, or TAP_MAX_MS in all — and then nothing is sent (only a tap sends).
//  · EVERY ANSWER IS SPOKEN AS WELL AS SHOWN (same day: "respond to me not just in text, but also with the voice"),
//    a typed request's too (`ask`), unless the voice is switched off — the switch in the screen's corner.
//  · No live conversation here for now (owner, 2026-12-06: "for now remove the live voice feature"). The sheet and the
//    panel keep theirs (../assistant/use-operator-call).
//  · What is heard is a request like a typed one: it goes through the board's line (./use-operator-board), so a
//    sentence said while another is being answered waits its turn and is never dropped.
//  · "One sec." the moment a spoken request's look-up starts, the answer said the moment its words exist — unless they
//    are talking again by then: the microphone is theirs, the answer stays on the screen.

import { useCallback, useEffect, useRef, useState } from "react";
import { unlockVoice, useDeckSpeech } from "@/components/v3/deck-voice/use-deck-speech";
import { wantsAck } from "@/lib/assistant/stream";
import { nextAck, prepareAcks } from "@/components/v3/assistant/ack";
import { forSpeech, type AssistantState } from "@/components/v3/assistant/use-assistant";
import type { AskOpts } from "./use-operator-board";

export type VoicePhase = "off" | "listening" | "writing" | "speaking";

/** What the screen says about talking: a hint on how (`bad` false), or that something went wrong. */
export interface VoiceNote {
  text: string;
  bad: boolean;
}

export interface OperatorVoice {
  /** This browser can hear. */
  canTalk: boolean;
  phase: VoicePhase;
  /** What is being heard, as it goes. */
  words: string;
  note: VoiceNote | null;
  clearNote: () => void;
  /** The button was tapped: the ears are on until it is tapped again (or Cancel). */
  on: boolean;
  /** The first tap: listening until the next one. False when it can't. */
  start: () => boolean;
  /** The second tap: what was heard goes as a request. */
  send: () => void;
  /** Cancel: nothing is sent. */
  cancel: () => void;
  /** A typed request: its answer is spoken too, unless the voice is off. */
  ask: (text: string) => void;
  /** A reply that came some other way (a tap on Do it / Cancel): said too, unless the voice is off. */
  tell: (reply: string) => void;
  /** Stop talking now (the voice switched off). */
  hush: () => void;
}

const HOW = "Tap the button, talk, then tap it again.";
/** Between the finger lifting and the recording being written down there is a moment with nothing on: the bubble
 *  stays through it. */
const SETTLE_MS = 600;
/** A hint on how it works goes by itself; what went wrong stays until it is dismissed or the button is held again. */
const HINT_MS = 5000;
/** A tap with nothing said after it: the ears go off. */
const TAP_IDLE_MS = 15_000;
/** The longest a tap listens (under the ears' own 45 s for a held recording, which would send): then off, unsent. */
const TAP_MAX_MS = 40_000;

export function useOperatorVoice({
  state,
  request,
  cancelWaiting,
}: {
  state: AssistantState;
  request: (text: string, opts?: AskOpts) => Promise<string | null>;
  /** "Cancel that", said aloud: the open read-back is called off. */
  cancelWaiting: () => void;
}): OperatorVoice {
  const { muted, lang, fast, warm, noteHandOn, noteVoiceStart } = state;
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState<VoiceNote | null>(null);
  const [holding, setHolding] = useState(false);
  const [settling, setSettling] = useState(false);
  const holdingRef = useRef(false);
  const mutedRef = useRef(muted);
  const langRef = useRef(lang);
  const speakRef = useRef<(t: string, opts?: { more?: boolean; clip?: string | null }) => void>(() => {});
  const hushRef = useRef<() => void>(() => {});
  const resumeRef = useRef<() => void>(() => {});
  const endRef = useRef<() => void>(() => {});
  const cancelWaitingRef = useRef(cancelWaiting);
  /** The screen is still there: a reply that lands after it closed is not spoken. */
  const alive = useRef(true);
  /** What a tap's own end reads when it comes. */
  const tapRef = useRef({ heard: "", voiced: false, cancel: () => {} });

  /** One request: its answer said the moment its words exist ("One sec." first when it was spoken and a look-up
   *  starts). A typed one is `spoken` to the engine while the voice is on — its answer is read out, so it is kept to
   *  a sentence or two (the cards under it carry the detail, lib/assistant/cards); with the voice off, as typed. */
  const talkTurn = useCallback(
    async (said: string, typed = false) => {
      const quiet = () => !alive.current || mutedRef.current || holdingRef.current;
      let acked = false;
      let told = false;
      const tell = (words: string) => {
        told = true;
        if (!quiet()) speakRef.current(forSpeech(words));
      };
      const reply = await request(said, {
        spoken: !typed || !mutedRef.current,
        onEvent: (ev) => {
          if (typed || acked || quiet() || !wantsAck(ev, langRef.current)) return;
          acked = true;
          const ack = nextAck();
          speakRef.current(ack.text, { more: true, clip: ack.clip });
        },
        onReply: tell,
      });
      if (told) return;
      if (reply) tell(reply);
      else if (alive.current && !holdingRef.current) resumeRef.current();
    },
    [request],
  );
  const talkTurnRef = useRef(talkTurn);

  const letGo = () => {
    holdingRef.current = false;
    setHolding(false);
  };
  /** Recordings let go and still being written down: the button may be held again meanwhile, and what comes back for
   *  the one before must not let go of this one. */
  const sent = useRef(0);
  const landed = () => {
    if (sent.current > 0) sent.current -= 1;
    // Nothing was let go: it ended under the finger (too long a hold, the microphone refused).
    else letGo();
    setSettling(false);
    setHeard("");
  };

  // The ears' way of listening never changes while they listen: the switch is taken up only while the microphone is off.
  const [earsFast, setEarsFast] = useState(fast);
  const speech = useDeckSpeech({
    lang,
    onFinal: (alternatives) => {
      landed();
      const said = alternatives[0]?.trim();
      if (!said) return;
      // A word to the voice rather than a request — and only when it is all that was said: "stop" quiets the reply,
      // "stop the reminders for Smith" is a request.
      const all = said.toLowerCase().replace(/[.!,]+/g, "").trim();
      if (/^(stop|wait|hold on|quiet|enough|that's all|that is all)$/.test(all)) {
        hushRef.current();
        return;
      }
      if (/^(cancel that|never mind|nevermind|scratch that)$/.test(all)) {
        hushRef.current();
        cancelWaitingRef.current();
        return;
      }
      void talkTurnRef.current(said);
    },
    onInterim: (words) => {
      if (words) setHeard(words);
    },
    onNothing: () => {
      landed();
      setNote({ text: `Didn't catch that. ${HOW}`, bad: false });
    },
    onError: (message) => {
      landed();
      // (the ears' messages name the dial and the mic of the screens before this one)
      setNote({ text: message.replace(/\btap the (dial|mic)( and talk)? again\b/g, "tap the button again"), bad: true });
    },
    speakUrl: "/api/assistant/speak",
    transcribeUrl: "/api/assistant/transcribe",
    streamSpeech: true,
    appleServerEars: true,
    serverEarsAlways: earsFast,
    quick: earsFast,
    holdWords: true,
    onHandOn: noteHandOn,
    onVoiceStart: noteVoiceStart,
  });
  if (fast !== earsFast && speech.mic === "off" && speech.hearing === "off" && !speech.speaking) setEarsFast(fast);
  const listening = speech.mic === "listening" || speech.mic === "recording";
  const writing = speech.mic === "sending" || speech.writing;

  const end = () => {
    letGo();
    setSettling(false);
    speech.cancel();
    speech.hush();
    setHeard("");
  };
  // A tap cuts a reply short, then the ears are on until the next tap.
  const holdStart = () => {
    setNote(null);
    if (speech.speaking) speech.hush();
    if (listening || speech.mode === "none") return false;
    warm();
    if (!mutedRef.current) prepareAcks();
    setHeard("");
    setSettling(false);
    // The browser's own ears never report an empty send (deck-voice: off() runs before flush, which then sees no
    // hold), and starting again ends the session before — so in that mode nothing sent earlier can still land under
    // this tap: the count starts over. (Not when recording: a take already let go may still be being written down.)
    if (speech.mode === "native") sent.current = 0;
    holdingRef.current = true;
    setHolding(true);
    speech.start("hold");
    return true;
  };
  const holdSend = () => {
    if (!holdingRef.current) return;
    letGo();
    sent.current += 1;
    setSettling(true);
    speech.stop();
  };
  const holdCancel = () => {
    if (!holdingRef.current) return;
    letGo();
    setHeard("");
    speech.cancel();
  };

  useEffect(() => {
    if (!settling) return;
    const t = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(t);
  }, [settling]);

  useEffect(() => {
    if (!note || note.bad) return;
    const t = setTimeout(() => setNote(null), HINT_MS);
    return () => clearTimeout(t);
  }, [note]);

  // A tap's own end (see the head): nothing said, or too long — the ears go off and nothing is sent.
  useEffect(() => {
    if (!holding) return;
    const off = (text: string) => {
      if (!holdingRef.current) return;
      tapRef.current.cancel();
      setNote({ text, bad: false });
    };
    const idle = setTimeout(() => {
      if (!tapRef.current.heard && !tapRef.current.voiced) off(`Didn't catch that. ${HOW}`);
    }, TAP_IDLE_MS);
    const max = setTimeout(() => off("Stopped listening — nothing was sent. Tap the button and talk again."), TAP_MAX_MS);
    return () => {
      clearTimeout(idle);
      clearTimeout(max);
    };
  }, [holding]);

  // What the ears' handlers read, kept current after every render (never during one).
  useEffect(() => {
    mutedRef.current = muted;
    langRef.current = lang;
    speakRef.current = speech.say;
    hushRef.current = speech.hush;
    resumeRef.current = speech.resume;
    endRef.current = end;
    cancelWaitingRef.current = cancelWaiting;
    talkTurnRef.current = talkTurn;
    tapRef.current = { heard, voiced: speech.voiced, cancel: holdCancel };
  });

  // The page is going: nothing keeps listening or talking behind it — a reply still on its way included. (Set again on
  // mount: React's development double mount runs the clean-up once in between.)
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      endRef.current();
    };
  }, []);

  const phase: VoicePhase = holding || listening ? "listening" : writing || settling ? "writing" : speech.speaking ? "speaking" : "off";
  return {
    canTalk: speech.mode !== "none",
    phase,
    words: heard,
    note,
    clearNote: () => setNote(null),
    on: holding,
    start: holdStart,
    send: holdSend,
    cancel: holdCancel,
    ask: (text) => {
      // (from the Send tap itself: a reply that comes seconds later may then play, on an iPhone too)
      if (!mutedRef.current) unlockVoice();
      void talkTurn(text, true);
    },
    tell: (reply) => {
      if (!alive.current || mutedRef.current || holdingRef.current || !reply) return;
      speakRef.current(forSpeech(reply));
    },
    hush: () => speech.hush(),
  };
}
