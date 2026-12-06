"use client";
// THE OPERATOR'S OWN SCREEN · ITS VOICE (2026-12-03; the button held, 2026-12-06). The same ears and the same voice
// as the Operator sheet (../assistant/operator-sheet): nothing about hearing or speaking is new.
//  · The button held (the Stage screen, owner 2026-12-06): the ears are on for as long as it is held — let go to
//    send, slide off or Cancel to drop it. The sheet's own way ("hold").
//  · A tap, or Live voice, opens a conversation: on the live voice line for whoever has it on
//    (../assistant/use-operator-call — the voice hears the person itself and can be talked over), otherwise the ears
//    of before (deck-voice, "live": it listens, answers in a sentence, listens again). A tap again, "stop", or End
//    closes it.
//  · What is heard is a request like a typed one: it goes through the board's line (./use-operator-board), so a
//    sentence said while another is being answered waits its turn and is never dropped.
//  · "One sec." the moment a look-up starts, the answer said the moment its words exist, a build's result said when
//    it lands — as on the sheet.
// The sheet keeps its own copy of this glue while it is the Operator everyone has; this screen is to replace it, and
// then this file is the one that stays.

import { useCallback, useEffect, useRef, useState } from "react";
import { unlockVoice, useDeckSpeech } from "@/components/v3/deck-voice/use-deck-speech";
import { wantsAck } from "@/lib/assistant/stream";
import { nextAck, prepareAcks } from "@/components/v3/assistant/ack";
import { forSpeech, type AssistantState } from "@/components/v3/assistant/use-assistant";
import { useOperatorCall } from "@/components/v3/assistant/use-operator-call";
import type { AskOpts } from "./use-operator-board";

export type VoicePhase = "off" | "connecting" | "listening" | "hearing" | "writing" | "working" | "speaking";

export interface OperatorVoice {
  /** This browser can hear (its own ears, or the voice line). */
  canTalk: boolean;
  /** A conversation is on, until it is ended. */
  live: boolean;
  phase: VoicePhase;
  /** What is being heard, or what the voice is saying, as it goes. */
  words: string;
  /** The voice line is open (its clock runs). */
  onLine: boolean;
  seconds: number;
  error: string | null;
  clearError: () => void;
  /** The button or Live voice, tapped: a conversation on, or off. */
  toggle: () => void;
  /** The button is held: the ears are on until it is let go. */
  holding: boolean;
  /** The button, pressed: listening for as long as it is held. False when there is nothing to hold — a conversation
   *  is on, or this browser has no ears of its own (the voice line only): the touch is then a tap. */
  holdStart: () => boolean;
  /** Let go: what was heard goes as a request. */
  holdSend: () => void;
  /** Slid off the button, or Cancel: nothing is sent. */
  holdCancel: () => void;
  /** A conversation on, if none is: the screen opened by the dial button of another page comes up listening. */
  open: () => void;
  end: () => void;
  /** A reply to say after a typed request or a tap, when a conversation is on. */
  sayReply: (reply: string | null, tapped?: "Do it" | "Cancel") => void;
}

export function useOperatorVoice({
  state,
  request,
  inLine,
  cancelWaiting,
}: {
  state: AssistantState;
  request: (text: string, opts?: AskOpts) => Promise<string | null>;
  inLine: () => number;
  /** "Change that", said aloud: the open read-back is called off. */
  cancelWaiting: () => void;
}): OperatorVoice {
  const { muted, lang, fast, liveVoice, busy, landed, warm, isBusy, noteHandOn, noteVoiceStart } = state;
  const [heard, setHeard] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const holdingRef = useRef(false);
  const mutedRef = useRef(muted);
  const langRef = useRef(lang);
  const speakRef = useRef<(t: string, opts?: { more?: boolean; clip?: string | null }) => void>(() => {});
  const hushRef = useRef<() => void>(() => {});
  const resumeRef = useRef<() => void>(() => {});
  const endRef = useRef<() => void>(() => {});
  const cancelWaitingRef = useRef(cancelWaiting);
  const speakingRef = useRef(false);
  const liveRef = useRef(false);
  const onLineRef = useRef(false);
  const tellRef = useRef<(news: string) => void>(() => {});
  /** The line could not be opened a moment ago: this visit talks the way before, without trying it at every tap. */
  const lineOff = useRef(false);

  /** One spoken request: "One sec." when a look-up starts, the answer said the moment its words exist. One said
   *  after it in a live conversation overtakes it: that answer stays on the screen and is not read out. */
  const talkTurn = useCallback(
    async (said: string) => {
      let acked = false;
      let spoke = false;
      const reply = await request(said, {
        spoken: true,
        onEvent: (ev) => {
          if (acked || mutedRef.current || !wantsAck(ev, langRef.current)) return;
          acked = true;
          const ack = nextAck();
          speakRef.current(ack.text, { more: true, clip: ack.clip });
        },
        onReply: (words) => {
          if (mutedRef.current || (inLine() > 0 && liveRef.current)) return;
          spoke = true;
          speakRef.current(forSpeech(words));
        },
      });
      const more = inLine() > 0;
      if (spoke) return;
      if (reply && !mutedRef.current && !(more && liveRef.current)) speakRef.current(forSpeech(reply));
      else if (!more) resumeRef.current();
    },
    [request, inLine],
  );
  const talkTurnRef = useRef(talkTurn);

  // The ears' way of listening never changes in the middle of a conversation: the switch is taken up only while the
  // microphone is off.
  const [earsFast, setEarsFast] = useState(fast);
  const speech = useDeckSpeech({
    lang,
    onFinal: (alternatives) => {
      const said = alternatives[0]?.trim();
      if (!said) return;
      // "Stop" ends the conversation (and cuts a reply short); "wait" only cuts the reply short.
      if (/^(stop|that's all|that is all|bye|goodbye)\b/i.test(said)) {
        endRef.current();
        return;
      }
      if (/^(wait|hold on|quiet|enough)\b/i.test(said)) {
        hushRef.current();
        return;
      }
      if (/^(change that|cancel that|never mind|scratch that)\b/i.test(said)) {
        hushRef.current();
        cancelWaitingRef.current();
        return;
      }
      setHeard("");
      void talkTurnRef.current(said);
    },
    onInterim: (words) => {
      setHeard(words);
      if (speakingRef.current && /\b(stop|wait)\b/i.test(words)) hushRef.current();
    },
    onNothing: () => setError("Didn't catch that. Hold the button while you talk, then let go."),
    onError: (message) => setError(message),
    speakUrl: "/api/assistant/speak",
    transcribeUrl: "/api/assistant/transcribe",
    streamSpeech: true,
    appleServerEars: true,
    serverEarsAlways: earsFast,
    quick: earsFast,
    onHandOn: noteHandOn,
    onVoiceStart: noteVoiceStart,
  });
  if (fast !== earsFast && speech.mic === "off" && speech.hearing === "off" && !speech.speaking) setEarsFast(fast);
  const listening = speech.mic === "listening" || speech.mic === "recording";
  const writing = speech.mic === "sending" || speech.writing;

  // (The line's own messages name the sheet's dial; this screen has a microphone — first real try, 2026-12-03.)
  const call = useOperatorCall({ ask: request, isBusy, onError: (m) => setError(m.replace(/\bthe dial\b/g, "the microphone")), onHandOn: noteHandOn, onVoiceStart: noteVoiceStart });
  const onLine = call.phase !== "off";
  const canTalk = speech.mode !== "none" || (liveVoice && call.supported);
  const live = speech.hearing === "live" || onLine;

  const getReady = () => {
    warm();
    if (!mutedRef.current) prepareAcks();
  };
  const start = () => {
    setError(null);
    if (onLineRef.current) return;
    if (liveVoice && call.supported && !lineOff.current) {
      warm();
      // Inside the tap, so the way before can still speak on a phone if the line does not open.
      unlockVoice();
      void call.start().then((how) => {
        if (how !== "fallback") return;
        lineOff.current = true;
        if (speech.mode === "none") return;
        getReady();
        speech.start("live");
      });
      return;
    }
    if (speech.mode === "none") return;
    getReady();
    speech.start("live");
  };
  // Ended: the ears off first, then the voice (so cutting the reply short doesn't start them again).
  const end = () => {
    holdingRef.current = false;
    setHolding(false);
    call.end();
    speech.cancel();
    speech.hush();
    setHeard("");
  };
  // The button held (the sheet's own way): a touch cuts a reply short, then the ears are on until it is let go.
  const holdStart = () => {
    setError(null);
    if (speech.speaking) speech.hush();
    if (live || listening || speech.mode === "none") return false;
    getReady();
    holdingRef.current = true;
    setHolding(true);
    speech.start("hold");
    return true;
  };
  const holdSend = () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    setHolding(false);
    speech.stop();
  };
  const holdCancel = () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    setHolding(false);
    setHeard("");
    speech.cancel();
  };
  const toggle = () => {
    if (!canTalk) {
      setError("This browser has no microphone to use here. Type your request instead.");
      return;
    }
    if (live || listening) end();
    else start();
  };
  const open = () => {
    if (canTalk && !live && !listening) start();
  };
  const sayReply = (reply: string | null, tapped?: "Do it" | "Cancel") => {
    if (!reply) return;
    if (onLineRef.current) tellRef.current(tapped ? `They tapped ${tapped} on the screen. ${forSpeech(reply)}` : forSpeech(reply));
    else if (!mutedRef.current && liveRef.current) speakRef.current(forSpeech(reply));
  };

  // What the ears' handlers read, kept current after every render (never during one).
  useEffect(() => {
    mutedRef.current = muted;
    langRef.current = lang;
    speakRef.current = speech.say;
    hushRef.current = speech.hush;
    resumeRef.current = speech.resume;
    endRef.current = end;
    cancelWaitingRef.current = cancelWaiting;
    speakingRef.current = speech.speaking;
    liveRef.current = live;
    onLineRef.current = onLine;
    tellRef.current = call.tell;
    talkTurnRef.current = talkTurn;
  });

  // A build landed: said, on the line or in the voice of before.
  useEffect(() => {
    if (!landed) return;
    if (onLineRef.current) tellRef.current(forSpeech(landed.text));
    else if (!mutedRef.current && liveRef.current) speakRef.current(forSpeech(landed.text));
  }, [landed]);

  // The page is going: nothing keeps listening or talking behind it.
  useEffect(
    () => () => {
      endRef.current();
    },
    [],
  );

  const phase: VoicePhase =
    call.phase === "starting"
      ? "connecting"
      : speech.speaking || call.speaking
        ? "speaking"
        : onLine
          ? call.userSpeaking
            ? "hearing"
            : busy
              ? "working"
              : "listening"
          : listening
            ? speech.voiced || heard
              ? "hearing"
              : "listening"
            : writing
              ? "writing"
              : live
                ? busy
                  ? "working"
                  : "listening"
                : "off";
  const words = onLine ? (call.userSpeaking || (call.heard && !call.speaking) ? call.heard : call.speaking ? call.said : "") : heard;

  return { canTalk, live, phase, words, onLine, seconds: call.seconds, error, clearError: () => setError(null), toggle, holding, holdStart, holdSend, holdCancel, open, end, sayReply };
}
