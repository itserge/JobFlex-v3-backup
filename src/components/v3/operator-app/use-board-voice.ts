"use client";
// THE OPERATOR'S BOARD · ITS VOICE (2026-12-07). The same ears and the same voice as every Operator screen
// (deck-voice/use-deck-speech): nothing about hearing or speaking is new. What this screen does with them:
//  · TAP TO SPEAK (the design's own words): a tap and the ears are on; they end by themselves a moment after the
//    person stops talking, and what was heard goes as a request. A second tap sends it at once.
//    FAST (2026-12-07, the owner after his first five spoken requests here: "it is very slow not instant"): the
//    microphone starts coming on with the touch itself, not when the finger lifts; a tap listens the ears' `snap` way
//    (use-deck-speech SNAP_*) — written down while the pause still runs, sent the moment the words are back and sound
//    finished, a sentence that stops mid-way waited for with the microphone on; the words show while they are said;
//    and the page tells the server its own times for each request (the wait after the last word, the writing down,
//    the voice), so the next "slow" can be read from numbers.
//  · HOLD works too — the ears are on for as long as the button is held, the words fill the screen as they are said,
//    let go to send, slide off to drop it (the conversation screen's way, kept: ./use-operator-voice).
//  · What is heard is a request like a typed one, and goes out beside the ones still being answered
//    (./use-operator-many). "Add another task anytime."
//  · Answers are said one after another, never over each other: several may come back close together. Nothing is
//    said while the person is talking; a tap while it speaks quiets it.
//  · A CONVERSATION (2026-12-07, the owner: "would talk to me while it's doing something, asking for anything
//    else"): when what it just said leaves the next word to them — it asked, or invited an answer — the microphone
//    opens by itself for a few seconds and closes quietly if nobody speaks; while a build is still being made and
//    the answer asked nothing, it asks whether there is anything else, and listens. Only for somebody who has been
//    talking to it, never after a read-back (that yes is given with a tap or a new request, not by the room), and
//    not again once it listened and heard nobody. The rules are lib/assistant/board afterSaid; this follows them.

import { useCallback, useEffect, useRef, useState } from "react";
import { unlockVoice, useDeckSpeech } from "@/components/v3/deck-voice/use-deck-speech";
import { wantsAck } from "@/lib/assistant/stream";
import { clipOf, nextAck, prepareAcks, prepareClips } from "@/components/v3/assistant/ack";
import { INSTANT_SAID } from "@/lib/assistant/quickAsks";
import { forSpeech, type AssistantState } from "@/components/v3/assistant/use-assistant";
import { ELSE_EVERY_MS, ELSE_LINES, FOLLOW_IDLE_MS, VOICE_ACTIVE_MS, afterSaid, spokenResult } from "@/lib/assistant/board";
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
  /** The microphone opened by itself, after the Operator asked something. */
  followUp: boolean;
  /** Hear a voice (the menu's picker): said even with spoken answers off, and never followed up on. */
  preview: (words: string) => void;
}

/** What the Operator's own code answers a hello or a bare "make a proposal" with, as it is said: made ahead. */
const SAID_AHEAD = INSTANT_SAID.map((t) => forSpeech(t));
/** Said now: with its sound made ahead when there is one. */
const withClip = (t: string) => {
  const clip = clipOf(t);
  return clip ? { clip } : undefined;
};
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
  watch,
}: {
  state: AssistantState;
  request: (text: string, opts?: ManyAsk) => Promise<string | null>;
  /** "Cancel that", said aloud: the read-back is called off when exactly one waits. False when it couldn't tell which. */
  cancelOnly: () => boolean;
  /** The board this moment: the builds still being made, and the changes waiting for a yes. */
  watch: () => { building: number; needs: number };
}): BoardVoice {
  const { muted, lang, fast, warm } = state;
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
  /** The ears' own times for the request they are handing on, and the reply whose voice has not started yet. */
  const handOn = useRef<{ sinceVoiceMs: number | null; heardMs: number | null; ears: "meter" | "timed"; at: number; cutMs: number | null; pieces: number | null; liveMs: number | null; liveFail: number | null; liveErr: string | null; liveCfg: string | null; liveSeen: number | null; liveAuto: number | null } | null>(null);
  const voiceMark = useRef<{ repliedAt: number; voiceAt: number; madeMs: number | null } | null>(null);
  // ── a conversation (the head of the file) ──
  const watchRef = useRef(watch);
  /** When they last asked for something out loud. */
  const spokeAt = useRef(0);
  /** The last thing handed to the voice (an answer, a build that landed, "anything else?") — not a "One sec.". */
  const lastSaid = useRef<string | null>(null);
  /** The changes that were waiting for a yes before it. */
  const needsSeen = useRef(0);
  const askedElseAt = useRef(0);
  const elseTurn = useRef(0);
  /** The microphone is on because the page opened it; and the last time it did, nobody spoke. */
  const follow = useRef(false);
  const quietBefore = useRef(false);
  const [followUp, setFollowUp] = useState(false);
  const beginRef = useRef<(mode: "tap" | "hold", opts?: { idleMs?: number }) => void>(() => {});
  const canFollow = useRef(false);

  /** Said now, or after what is being said; never while they talk or with the voice off. */
  const tell = useCallback((words: string) => {
    if (mutedRef.current || busyRef.current) return;
    const t = forSpeech(words);
    if (!t) return;
    lastSaid.current = t;
    if (bridgeOn.current && !line.current.length) {
      bridgeOn.current = false;
      sayRef.current(t, withClip(t));
      return;
    }
    if (speakingRef.current || line.current.length) {
      line.current.push(t);
      if (line.current.length > SAY_LINE) line.current.shift();
      return;
    }
    speakingRef.current = true;
    sayRef.current(t, withClip(t));
  }, []);

  /** A voice tried by ear: whatever was sounding stops, and these words are said in the voice now kept. */
  const preview = useCallback((words: string) => {
    line.current = [];
    lastSaid.current = null;
    hushRef.current();
    speakingRef.current = true;
    sayRef.current(words);
  }, []);

  /** One spoken request: "One sec." when a look-up starts, the answer said when its words exist. */
  const talkTurn = useCallback(
    async (said: string) => {
      let acked = false;
      let told = false;
      // They are talking to it: it may follow up by voice; what waits for a yes now is not this request's.
      spokeAt.current = Date.now();
      quietBefore.current = false;
      follow.current = false;
      needsSeen.current = watchRef.current().needs;
      // The ears handed this on a moment ago: their times are this request's.
      const ears = handOn.current && Date.now() - handOn.current.at < 1500 ? handOn.current : null;
      handOn.current = null;
      const mark: { repliedAt: number; voiceAt: number; madeMs: number | null } = { repliedAt: 0, voiceAt: 0, madeMs: null };
      const reply = await requestRef.current(said, {
        spoken: true,
        // (a timed piece has no last word to count from: its wait is not told)
        // (and where the time went on the phone itself: the recorder handing its last piece over, the pieces this
        // request was written down in, the first part of the answer's sound being made)
        times: () => ({ sentMs: ears && ears.ears !== "timed" ? ears.sinceVoiceMs : null, heardMs: ears?.heardMs ?? null, voiceMs: mark.voiceAt && mark.repliedAt ? Math.max(0, mark.voiceAt - mark.repliedAt) : null, cutMs: ears?.cutMs ?? null, pieces: ears?.pieces ?? null, madeMs: mark.madeMs, liveMs: ears?.liveMs ?? null, liveFail: ears?.liveFail ?? null, liveErr: ears?.liveErr ?? null, liveCfg: ears?.liveCfg ?? null, liveSeen: ears?.liveSeen ?? null, liveAuto: ears?.liveAuto ?? null }),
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
          mark.repliedAt = Date.now();
          voiceMark.current = mark;
          // (a build that ran inside its own request answers with its whole result: said, it is the price and what
          //  was done — lib/assistant/board spokenResult; everything else is said as it is)
          tell(spokenResult(words));
        },
      });
      if (!told && reply) tell(spokenResult(reply));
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
      // A microphone the page opened by itself closes without a word.
      if (follow.current) return;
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
    // An iPhone holds a streamed answer back about two seconds before it sounds: there it is asked for in parts.
    partSpeech: true,
    appleServerEars: true,
    serverEarsAlways: earsFast,
    quick: earsFast,
    snap: true,
    holdWords: true,
    // Live listening (2026-12-08, the owner's pick): the microphone is also streamed to OpenAI's live transcription
    // while they speak, so the words are there at the pause; anything it cannot do, the way before does.
    liveEarsUrl: "/api/assistant/hear",
    onHandOn: (t) => {
      handOn.current = { sinceVoiceMs: t.sinceVoiceMs, heardMs: t.heardMs, ears: t.ears, at: Date.now(), cutMs: t.cutMs ?? null, pieces: t.pieces ?? null, liveMs: t.liveMs ?? null, liveFail: t.liveFail ?? null, liveErr: t.liveSaid?.err ?? null, liveCfg: t.liveSaid?.cfg ?? null, liveSeen: t.liveSaid ? t.liveSaid.seen + (t.liveSaid.early ? 128 : 0) : null, liveAuto: t.liveSaid?.auto ?? null };
    },
    onVoiceMade: (ms) => {
      const m = voiceMark.current;
      if (m && m.madeMs === null) m.madeMs = ms;
    },
    onVoiceStart: () => {
      const m = voiceMark.current;
      voiceMark.current = null;
      if (m && !m.voiceAt) m.voiceAt = Date.now();
    },
  });
  if (fast !== earsFast && speech.mic === "off" && speech.hearing === "off" && !speech.speaking) setEarsFast(fast);

  const micOn = speech.mic === "listening" || speech.mic === "recording";
  const listening = speech.hearing !== "off" || micOn;
  const writing = !listening && (speech.mic === "sending" || speech.writing);
  /** The button has been down long enough to be a hold (the ears begin as one with every touch — see press). */
  const [holding, setHolding] = useState(false);
  const how = !listening ? null : holding ? "hold" : "tap";

  /** How a tap listens: live for one request where the server writes it down (the ears' `snap`); where the browser
   *  hears for itself its own recogniser ends the sentence. */
  const tapWay = () => (speech.mode === "record" ? "live" : "once");
  const begin = (mode: "tap" | "hold", opts?: { idleMs?: number }) => {
    setNote(null);
    line.current = [];
    if (speech.speaking) speech.hush();
    if (speech.mode === "none") return;
    warm();
    if (!mutedRef.current) {
      prepareAcks();
      prepareClips(SAID_AHEAD);
      prepareClips(ELSE_LINES);
    }
    setHeard("");
    speech.start(mode === "hold" ? "hold" : tapWay(), opts);
  };
  const cancel = () => {
    setHeard("");
    setHolding(false);
    speech.cancel();
  };

  // ── the button ──
  const down = useRef<{ at: number; timer: ReturnType<typeof setTimeout> | null; held: boolean; began: boolean; hushed: boolean; was: boolean } | null>(null);
  const press = () => {
    if (speech.mode === "none") return;
    // Inside the touch itself: an iPhone lets a page make sound only from there.
    unlockVoice();
    // Their own touch: whatever the page opened by itself is theirs now.
    follow.current = false;
    quietBefore.current = false;
    const hushed = speech.speaking;
    if (hushed) {
      line.current = [];
      speech.hush();
    }
    const d: NonNullable<typeof down.current> = { at: Date.now(), timer: null, held: false, began: false, hushed, was: listening };
    // (unless the ears are already on after a tap — then this press ends them)
    if (!d.was) {
      // THE MICROPHONE STARTS COMING ON WITH THE TOUCH (a phone takes a moment to open it, and people talk at once):
      // a tap and a hold both need it, so it is not left until the finger lifts. It begins as a hold; a quick lift
      // makes it a tap's listening (release). On a voice that was talking the touch only quiets it — unless it stays.
      if (!hushed) {
        begin("hold");
        d.began = true;
      }
      d.timer = setTimeout(() => {
        if (down.current !== d) return;
        d.held = true;
        setHolding(true);
        if (!d.began) begin("hold");
      }, TAP_MS);
    }
    down.current = d;
  };
  const release = () => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    setHolding(false);
    if (d.held) {
      // Let go: what was heard goes.
      speech.stop();
      return;
    }
    // A tap. On ears that are on: send now. On a voice that was talking: only quiet it. Otherwise: listen, hands free
    // (the ears that began with the touch go on as a tap's).
    if (d.was) speech.stop();
    else if (d.began) speech.start(tapWay());
    else if (!d.hushed) begin("tap");
  };
  const slideOff = () => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    if (d.held || d.began) cancel();
  };
  const tap = () => {
    if (speech.mode === "none") return;
    unlockVoice();
    follow.current = false;
    quietBefore.current = false;
    if (listening) speech.stop();
    else if (speech.speaking) {
      line.current = [];
      speech.hush();
    } else begin("tap");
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
    watchRef.current = watch;
    beginRef.current = begin;
    // Where the server writes it down (an iPhone; the faster ears anywhere): the browser's own recogniser ends a
    // silence with a complaint, so it is left to a tap.
    canFollow.current = speech.mode === "record";
  });
  // One answer ended: the next one waiting is said.
  useEffect(() => {
    speakingRef.current = speaking;
    if (speaking) return;
    bridgeOn.current = false;
    const next = line.current.shift();
    if (next === undefined) {
      // Everything has been said. Does it leave the next word to them? (lib/assistant/board afterSaid)
      const said = lastSaid.current;
      lastSaid.current = null;
      if (!said || mutedRef.current || busyRef.current || !canFollow.current) return;
      if (typeof document !== "undefined" && (document.visibilityState !== "visible" || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? ""))) return;
      const now = Date.now();
      const w = watchRef.current();
      const what = afterSaid({ said, building: w.building, needsBefore: needsSeen.current, needsNow: w.needs, voiceActive: spokeAt.current > 0 && now - spokeAt.current < VOICE_ACTIVE_MS, quietBefore: quietBefore.current, askedElseAgoMs: askedElseAt.current ? now - askedElseAt.current : null });
      needsSeen.current = w.needs;
      if (what === "ask-else") {
        askedElseAt.current = now;
        const ask = ELSE_LINES[elseTurn.current++ % ELSE_LINES.length];
        lastSaid.current = ask;
        speakingRef.current = true;
        sayRef.current(ask, withClip(ask));
      } else if (what === "listen") {
        follow.current = true;
        setFollowUp(true);
        beginRef.current("tap", { idleMs: FOLLOW_IDLE_MS });
      }
      return;
    }
    if (mutedRef.current || busyRef.current) {
      line.current = [];
      return;
    }
    speakingRef.current = true;
    sayRef.current(next, withClip(next));
  }, [speaking]);
  // The microphone it opened closed again: with nothing said, it is not opened a second time until they speak.
  useEffect(() => {
    if (listening || !follow.current) {
      if (!listening) setFollowUp(false);
      return;
    }
    follow.current = false;
    quietBefore.current = true;
    setFollowUp(false);
  }, [listening]);

  // The page is going: nothing keeps listening or talking behind it.
  useEffect(
    () => () => {
      endRef.current();
    },
    [],
  );

  const phase: BoardVoicePhase = listening ? "listening" : writing ? "writing" : speaking ? "speaking" : "off";
  return { canTalk: speech.mode !== "none", phase, how, voiced: speech.voiced, words: heard, note, clearNote: () => setNote(null), press, release, slideOff, tap, cancel, tell, followUp, preview };
}
