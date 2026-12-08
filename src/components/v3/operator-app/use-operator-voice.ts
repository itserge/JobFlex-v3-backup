"use client";
// THE OPERATOR'S OWN SCREEN · ITS VOICE (2026-12-03; held, 2026-12-06). The same ears and the same voice as the
// Operator sheet (../assistant/operator-sheet): nothing about hearing or speaking is new.
//  · HOLD TO TALK, and nothing else: the ears are on for as long as the button is held — let go to send, slide off or
//    Cancel to drop it. What is being said fills the bubble as it is said (`words`; deck-voice/hold-captions where the
//    server does the hearing).
//  · No live conversation here for now (owner, 2026-12-06: "for now remove the live voice feature"). The sheet and the
//    panel keep theirs (../assistant/use-operator-call).
//  · What is heard is a request like a typed one: it goes through the board's line (./use-operator-board), so a
//    sentence said while another is being answered waits its turn and is never dropped.
//  · "One sec." the moment a look-up starts, the answer said the moment its words exist — unless the button is held
//    again by then: the microphone is theirs, the answer stays on the screen.

import { useCallback, useEffect, useRef, useState } from "react";
import { useDeckSpeech } from "@/components/v3/deck-voice/use-deck-speech";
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
  /** The button is held: the ears are on until it is let go. */
  holding: boolean;
  /** The button, pressed: listening for as long as it is held. False when it can't. */
  holdStart: () => boolean;
  /** Let go: what was heard goes as a request. */
  holdSend: () => void;
  /** Slid off the button, or Cancel: nothing is sent. */
  holdCancel: () => void;
  /** Pressed and let go at once: nothing was said, so the screen says how it works. */
  tapped: (hushed: boolean) => void;
}

const HOW = "Hold the button while you talk, then let go.";
/** Between the finger lifting and the recording being written down there is a moment with nothing on: the bubble
 *  stays through it. */
const SETTLE_MS = 600;
/** A hint on how it works goes by itself; what went wrong stays until it is dismissed or the button is held again. */
const HINT_MS = 5000;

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

  /** One spoken request: "One sec." when a look-up starts, the answer said the moment its words exist. */
  const talkTurn = useCallback(
    async (said: string) => {
      const quiet = () => mutedRef.current || holdingRef.current;
      let acked = false;
      let told = false;
      const tell = (words: string) => {
        told = true;
        if (!quiet()) speakRef.current(forSpeech(words));
      };
      const reply = await request(said, {
        spoken: true,
        onEvent: (ev) => {
          if (acked || quiet() || !wantsAck(ev, langRef.current)) return;
          acked = true;
          const ack = nextAck();
          speakRef.current(ack.text, { more: true, clip: ack.clip });
        },
        onReply: tell,
      });
      if (told) return;
      if (reply) tell(reply);
      else if (!holdingRef.current) resumeRef.current();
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
      setNote({ text: message.replace(/\btap the (dial|mic)( and talk)? again\b/g, "hold the button again"), bad: true });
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
  // A touch cuts a reply short, then the ears are on until it is let go.
  const holdStart = () => {
    setNote(null);
    if (speech.speaking) speech.hush();
    if (listening || speech.mode === "none") return false;
    warm();
    if (!mutedRef.current) prepareAcks();
    setHeard("");
    setSettling(false);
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
  const tapped = (hushed: boolean) => {
    if (!hushed) setNote({ text: HOW, bad: false });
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
  });

  // The page is going: nothing keeps listening or talking behind it.
  useEffect(
    () => () => {
      endRef.current();
    },
    [],
  );

  const phase: VoicePhase = holding || listening ? "listening" : writing || settling ? "writing" : speech.speaking ? "speaking" : "off";
  return { canTalk: speech.mode !== "none", phase, words: heard, note, clearNote: () => setNote(null), holding, holdStart, holdSend, holdCancel, tapped };
}
