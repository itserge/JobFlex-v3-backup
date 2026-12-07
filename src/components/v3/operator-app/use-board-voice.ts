"use client";
// THE OPERATOR'S BOARD · ITS VOICE (2026-12-07). The same ears and the same voice as every Operator screen
// (deck-voice/use-deck-speech): nothing about hearing or speaking is new. What this screen does with them:
//  · TAP TO SPEAK (the design's own words): a tap and the ears are on; they end by themselves a moment after the
//    person stops talking, and what was heard goes as a request. A second tap sends it at once.
//  · HOLD works too — the ears are on for as long as the button is held, the words fill the screen as they are said,
//    let go to send, slide off to drop it (the conversation screen's way, kept: ./use-operator-voice).
//  · What is heard is a request like a typed one, and goes out beside the ones still being answered
//    (./use-operator-many). "Add another task anytime."
//  · Answers are said one after another, never over each other: several may come back close together. Nothing is
//    said while the person is talking; a tap while it speaks quiets it.

import { useCallback, useEffect, useRef, useState } from "react";
import { unlockVoice, useDeckSpeech } from "@/components/v3/deck-voice/use-deck-speech";
import { wantsAck } from "@/lib/assistant/stream";
import { nextAck, prepareAcks } from "@/components/v3/assistant/ack";
import { forSpeech, type AssistantState } from "@/components/v3/assistant/use-assistant";
import type { ManyAsk } from "./use-operator-many";

export type BoardVoicePhase = "off" | "listening" | "writing" | "speaking";

export interface BoardVoiceNote {
  text: string;
  bad: boolean;
}

export interface BoardVoice {
  /** This browser can hear. */
  canTalk: boolean;
  phase: BoardVoicePhase;
  /** How it listens right now: after a tap (it ends by itself) or held. */
  how: "tap" | "hold" | null;
  /** A voice is being heard this moment (where a level can be read). */
  voiced: boolean;
  /** What is being heard, as it goes (held; or wherever the browser writes it down itself). */
  words: string;
  note: BoardVoiceNote | null;
  clearNote: () => void;
  /** The button: pressed, let go, slid off. A quick press is a tap; a long one is hold-to-talk. */
  press: () => void;
  release: () => void;
  slideOff: () => void;
  /** The keyboard's and a screen reader's press: a tap. */
  tap: () => void;
  /** Stop listening and send nothing. */
  cancel: () => void;
  /** Say something aloud, in its turn (a build that landed). */
  tell: (words: string) => void;
}

/** A press shorter than this is a tap. */
const TAP_MS = 240;
/** A hint goes by itself; what went wrong stays until it is dismissed or the button is pressed again. */
const HINT_MS = 5000;
/** Answers waiting to be said: more than this and the oldest are only shown. */
const SAY_LINE = 3;

export function useBoardVoice({
  state,
  request,
  cancelOnly,
}: {
  state: AssistantState;
  request: (text: string, opts?: ManyAsk) => Promise<string | null>;
  /** "Cancel that", said aloud: the read-back is called off when exactly one waits. False when it couldn't tell which. */
  cancelOnly: () => boolean;
}): BoardVoice {
  const { muted, lang, fast, warm, noteHandOn, noteVoiceStart } = state;
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState<BoardVoiceNote | null>(null);
  const mutedRef = useRef(muted);
  const langRef = useRef(lang);
  const busyRef = useRef(false);
  const sayRef = useRef<(t: string, opts?: { more?: boolean; clip?: string | null }) => void>(() => {});
  const hushRef = useRef<() => void>(() => {});
  const endRef = useRef<() => void>(() => {});
  const cancelOnlyRef = useRef(cancelOnly);
  const requestRef = useRef(request);
  /** Answers waiting for the one being said to end. */
  const line = useRef<string[]>([]);
  const speakingRef = useRef(false);
  /** A "One sec." of this screen is sounding: the answer it stands for is handed straight to the voice, which says
   *  it the moment those words end. */
  const bridgeOn = useRef(false);

  /** Said now, or after what is being said; never while they talk or with the voice off. */
  const tell = useCallback((words: string) => {
    if (mutedRef.current || busyRef.current) return;
    const t = forSpeech(words);
    if (!t) return;
    if (bridgeOn.current && !line.current.length) {
      bridgeOn.current = false;
      sayRef.current(t);
      return;
    }
    if (speakingRef.current || line.current.length) {
      line.current.push(t);
      if (line.current.length > SAY_LINE) line.current.shift();
      return;
    }
    speakingRef.current = true;
    sayRef.current(t);
  }, []);

  /** One spoken request: "One sec." when a look-up starts, the answer said when its words exist. */
  const talkTurn = useCallback(
    async (said: string) => {
      let acked = false;
      let told = false;
      const reply = await requestRef.current(said, {
        spoken: true,
        onEvent: (ev) => {
          // Only into silence: another answer may be being said.
          if (acked || mutedRef.current || busyRef.current || speakingRef.current || line.current.length || !wantsAck(ev, langRef.current)) return;
          acked = true;
          const ack = nextAck();
          speakingRef.current = true;
          bridgeOn.current = true;
          sayRef.current(ack.text, { more: true, clip: ack.clip });
        },
        onReply: (words) => {
          told = true;
          tell(words);
        },
      });
      if (!told && reply) tell(reply);
    },
    [tell],
  );

  // The ears' way of listening never changes while they listen: the switch is taken up only while the microphone is off.
  const [earsFast, setEarsFast] = useState(fast);
  const speech = useDeckSpeech({
    lang,
    onFinal: (alternatives) => {
      setHeard("");
      const said = alternatives[0]?.trim();
      if (!said) return;
      // A word to the voice rather than a request — and only when it is all that was said.
      const all = said.toLowerCase().replace(/[.!,]+/g, "").trim();
      if (/^(stop|wait|hold on|quiet|enough|that's all|that is all)$/.test(all)) {
        line.current = [];
        hushRef.current();
        return;
      }
      if (/^(cancel that|never mind|nevermind|scratch that)$/.test(all)) {
        line.current = [];
        hushRef.current();
        if (!cancelOnlyRef.current()) setNote({ text: "More than one thing is waiting. Tap the one to cancel.", bad: false });
        return;
      }
      void talkTurn(said);
    },
    onInterim: (words) => {
      if (words) setHeard(words);
    },
    onNothing: () => {
      setHeard("");
      setNote({ text: "Didn't catch that. Tap the microphone and talk.", bad: false });
    },
    onError: (message) => {
      setHeard("");
      // (the ears' messages name the dial of the screens before this one)
      setNote({ text: message.replace(/\btap the (dial|mic)( and talk)? again\b/g, "tap the microphone again"), bad: true });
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

  const micOn = speech.mic === "listening" || speech.mic === "recording";
  const listening = speech.hearing !== "off" || micOn;
  const writing = !listening && (speech.mic === "sending" || speech.writing);
  const how = !listening ? null : speech.hearing === "hold" ? "hold" : "tap";

  const begin = (mode: "once" | "hold") => {
    setNote(null);
    line.current = [];
    if (speech.speaking) speech.hush();
    if (speech.mode === "none") return;
    warm();
    if (!mutedRef.current) prepareAcks();
    setHeard("");
    speech.start(mode);
  };
  const cancel = () => {
    setHeard("");
    speech.cancel();
  };

  // ── the button ──
  const down = useRef<{ at: number; timer: ReturnType<typeof setTimeout> | null; held: boolean; hushed: boolean; was: boolean } | null>(null);
  const press = () => {
    if (speech.mode === "none") return;
    // Inside the touch itself: an iPhone lets a page make sound only from there.
    unlockVoice();
    const hushed = speech.speaking;
    if (hushed) {
      line.current = [];
      speech.hush();
    }
    const d: NonNullable<typeof down.current> = { at: Date.now(), timer: null, held: false, hushed, was: listening };
    // Still down after a moment: hold-to-talk (unless the ears are already on after a tap — then this press ends them).
    if (!d.was) {
      d.timer = setTimeout(() => {
        if (down.current !== d) return;
        d.held = true;
        begin("hold");
      }, TAP_MS);
    }
    down.current = d;
  };
  const release = () => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    if (d.held) {
      // Let go: what was heard goes.
      speech.stop();
      return;
    }
    // A tap. On ears that are on: send now. On a voice that was talking: only quiet it. Otherwise: listen.
    if (d.was) speech.stop();
    else if (!d.hushed) begin("once");
  };
  const slideOff = () => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    if (d.held) cancel();
  };
  const tap = () => {
    if (speech.mode === "none") return;
    unlockVoice();
    if (listening) speech.stop();
    else if (speech.speaking) {
      line.current = [];
      speech.hush();
    } else begin("once");
  };

  useEffect(() => {
    if (!note || note.bad) return;
    const t = setTimeout(() => setNote(null), HINT_MS);
    return () => clearTimeout(t);
  }, [note]);

  // What the handlers read, kept current after every render (never during one).
  const speaking = speech.speaking;
  useEffect(() => {
    mutedRef.current = muted;
    langRef.current = lang;
    busyRef.current = listening;
    sayRef.current = speech.say;
    hushRef.current = speech.hush;
    endRef.current = () => {
      speech.cancel();
      speech.hush();
    };
    cancelOnlyRef.current = cancelOnly;
    requestRef.current = request;
  });
  // One answer ended: the next one waiting is said.
  useEffect(() => {
    speakingRef.current = speaking;
    if (speaking) return;
    bridgeOn.current = false;
    const next = line.current.shift();
    if (next === undefined) return;
    if (mutedRef.current || busyRef.current) {
      line.current = [];
      return;
    }
    speakingRef.current = true;
    sayRef.current(next);
  }, [speaking]);

  // The page is going: nothing keeps listening or talking behind it.
  useEffect(
    () => () => {
      endRef.current();
    },
    [],
  );

  const phase: BoardVoicePhase = listening ? "listening" : writing ? "writing" : speaking ? "speaking" : "off";
  return { canTalk: speech.mode !== "none", phase, how, voiced: speech.voiced, words: heard, note, clearNote: () => setNote(null), press, release, slideOff, tap, cancel, tell };
}
