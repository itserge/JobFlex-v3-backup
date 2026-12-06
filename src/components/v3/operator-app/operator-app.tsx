"use client";
// THE OPERATOR'S OWN SCREEN — /operator, platform admins only until the owner opens it.
//
// STAGE (owner, 2026-12-06 — the Blueprint redesign he picked out of five formats, after the night-glass screen of
// 2026-12-03): one thing at a time, the button in the middle. He kept the Stage and asked for the request cards in
// its messages ("it has the status on it, it has the icon on it, and it shows if it's been done or not"), no mark in
// the icon's corner, no step count, the prompts gone the moment the button is held, and labels that explain
// themselves ("Live voice", "Done today · 1 of 3").
//
// What is on it:
//  · the head: back, the status in words, Messages (every request, oldest first) and the menu;
//  · three counts — Needs you · Working · Done today — each opening its own requests, one at a time;
//  · the stage: after a request is sent the screen follows it — working (its steps), then the read-back that waits
//    for a yes, or the answer with what to open and what usually follows;
//  · the deck: Type · the button (hold it and talk, let go to send; a tap is Live voice) · Live voice.
//
// Nothing here is a second Operator: the same conversation, engine, ears and voice as the sheet (../assistant) —
// read as a board (lib/assistant/board). No button stops a request half way: a request cannot be stopped, so none
// pretends to; one still waiting its turn can be taken out of the line.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  AlarmClock,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  FileText,
  FolderKanban,
  Hammer,
  HardHat,
  Keyboard,
  List,
  MessageSquareText,
  Mic,
  SlidersHorizontal,
  Square,
  Users,
  X,
} from "lucide-react";
import { useAssistant } from "@/components/v3/assistant/use-assistant";
import { APP_HREF, CLASSIC_HREF } from "@/components/v3/assistant/events";
import { BUILD_STEPS, PIN_TOOLS, SPEECH_LANGS, TOOL_LABEL, andList, isBuild, type FeedAction } from "@/lib/assistant/shared";
import { CATALOG } from "@/lib/assistant/catalog.generated";
import { TRY_SAYING, cardText, firstLine, tookWords, type BoardKind, type BoardState, type BoardTask } from "@/lib/assistant/board";
import { useOperatorBoard, type AskOpts } from "./use-operator-board";
import { useOperatorVoice, type VoicePhase } from "./use-operator-voice";
import "./operator-app.css";

/** Where the stage is. `id` names the request shown; none = the first of its list. */
type View = { at: "home" } | { at: "thread" } | { at: "needs" | "working" | "done" | "one"; id: string | null };
type Sheet = null | "type" | "change" | "menu";
type Tone = "info" | "warn" | "ok" | "bad" | "rec" | "live" | "";

const PHASE_WORD: Record<VoicePhase, string> = { off: "Ready", connecting: "Connecting", listening: "Listening", hearing: "Hearing you", writing: "Writing it down", working: "Working", speaking: "Speaking" };
/** The bars beside what is heard: a drawing of "it listens", not a level meter (the browser gives no level). */
const BARS = [8, 14, 22, 30, 18, 26, 34, 20, 12, 24, 32, 16, 28, 36, 22, 14, 26, 18, 30, 12, 20, 28, 16, 24, 10, 18, 26, 14, 22, 8];
const THREAD_PAGE = 30;

function KindIcon({ kind }: { kind: BoardKind }) {
  if (kind === "proposal") return <FileText aria-hidden />;
  if (kind === "schedule") return <CalendarDays aria-hidden />;
  if (kind === "money") return <DollarSign aria-hidden />;
  if (kind === "people") return <Users aria-hidden />;
  if (kind === "project") return <FolderKanban aria-hidden />;
  if (kind === "crew") return <HardHat aria-hidden />;
  if (kind === "build") return <Hammer aria-hidden />;
  if (kind === "reminder") return <AlarmClock aria-hidden />;
  return <MessageSquareText aria-hidden />;
}

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const sameDay = (iso: string, d: Date) => new Date(iso).toDateString() === d.toDateString();

function dayWord(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** A look-up's own name inside a sentence ("Unsigned proposals" → "unsigned proposals"; "HVAC" stays). */
const inSentence = (label: string) => (/^[A-Z][a-z']/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

/** Nothing to listen to: the answer only differs between the server's page and the browser's. */
const noSubscribe = () => () => {};

/** The names of the tools that change something (lib/assistant catalog): a step with one of them is a change being
 *  got ready, not something "checked". A name a look-up also carries ("Schedule" is both the calendar read and the
 *  booking) counts as the look-up: a step is known here only by its name. */
const LOOK_LABELS: ReadonlySet<string> = new Set(
  Object.values(CATALOG)
    .filter((c) => c.kind === "read")
    .map((c) => c.label.toLowerCase()),
);
const CHANGE_LABELS: ReadonlySet<string> = new Set(
  Object.values(CATALOG)
    .filter((c) => c.kind === "write" && !LOOK_LABELS.has(c.label.toLowerCase()))
    .map((c) => c.label.toLowerCase()),
);
const isChange = (label: string) => CHANGE_LABELS.has(label.toLowerCase());
/** The search most requests begin with: plumbing, never named on a card. */
const isFind = (label: string) => label.toLowerCase() === "find";
/** One step in the card's words. */
function stepWords(label: string, done: boolean): string {
  if (isFind(label)) return done ? "Found it" : "Finding it";
  if (isChange(label)) return done ? "Got it ready" : "Getting it ready";
  return `${done ? "Checked" : "Checking"} ${inSentence(label)}`;
}

/** A card's title: what the Operator understood. A change says it in its own read-back (a question while it waits
 *  for the yes); a look-up, in what it checked; before either exists, their own words. */
function jobTitle(t: BoardTask): string {
  const a = t.action;
  if (a) {
    const read = firstLine(cardText(a.readback), 120);
    if (t.state === "needs") return read || TOOL_LABEL[a.tool] || t.title;
    const said = read.replace(/^On it\s*[—–-]\s*/i, "").replace(/[.?!…]+$/, "");
    return said ? said.charAt(0).toUpperCase() + said.slice(1) : (TOOL_LABEL[a.tool] ?? t.title);
  }
  if (!t.steps.length) return t.title;
  const live = t.state === "working";
  const labels = t.steps.map((s) => s.label);
  // A change with no read-back yet (or one that was turned down): the change's own name, never "Checked send a proposal".
  const change = labels.find(isChange);
  if (change) return change.charAt(0).toUpperCase() + change.slice(1);
  const looked = [...new Set(labels.filter((l) => !isFind(l)))];
  if (!looked.length) return live ? "Looking it up" : "Looked it up";
  return `${live ? "Checking" : "Checked"} ${andList(looked.map(inSentence))}`;
}

/** The stamp on a card: where it stands, in the board's own word. */
function toneOf(state: BoardState): Tone {
  return state === "working" ? "info" : state === "needs" ? "warn" : state === "done" ? "ok" : state === "failed" ? "bad" : "";
}
function stampWord(t: BoardTask): string {
  if (t.state === "needs") return t.action && PIN_TOOLS.includes(t.action.tool) ? "Needs your PIN" : "Needs your OK";
  return t.chip;
}

type Step = { label: string; st: "done" | "now" | "todo" };

/** A build as its own steps (lib/assistant BUILD_STEPS): the one it is on from its progress while it runs, all of
 *  them ticked once it is back. Nothing else gets a list: what a look-up checked is already its card's title. */
function buildSteps(t: BoardTask): Step[] {
  const a = t.action;
  if (!a || !isBuild(a.tool)) return [];
  const names = BUILD_STEPS[a.tool] ?? [];
  if (t.state === "done") return names.map((label) => ({ label, st: "done" }));
  if (!t.progress) return [];
  const at = t.progress.at;
  const rows: Step[] = names.map((label, i) => ({ label, st: i < at - 1 ? "done" : i === at - 1 ? "now" : "todo" }));
  // Only begun: its first step has not been named yet.
  return at === 0 ? [{ label: t.progress.label, st: "now" }, ...rows] : rows;
}
/** What a working card says it is doing right now, under its title. */
function workingLine(t: BoardTask): string {
  if (t.state === "next") return "Goes as soon as the one before is answered.";
  if (t.progress) return t.progress.label;
  const now = t.steps.find((s) => !s.done) ?? t.steps[t.steps.length - 1];
  if (now) return stepWords(now.label, now.done);
  return t.chip === "Going out soon" ? "It goes out in a moment." : "Starting";
}

/** The request the stage follows after it was sent or answered: by its id once the conversation has it, by its
 *  words before that (it is "live", then a line of the feed). */
type Follow = { id?: string; text?: string } | null;
function followed(tasks: readonly BoardTask[], f: Follow): BoardTask | null {
  if (!f) return null;
  if (f.id) return tasks.find((t) => t.id === f.id) ?? null;
  const text = f.text?.trim();
  if (!text) return null;
  // (the conversation may keep their words a little differently from how they were sent: then, the newest thing asked)
  return tasks.find((t) => t.asked?.trim() === text) ?? tasks.find((t) => t.asked !== null) ?? null;
}

/** A value shown a moment late, so what it replaces can leave first (at once under reduced motion). */
function useSwap(value: boolean, ms = 160): { shown: boolean; leaving: boolean } {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (shown === value) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setShown(value), calm ? 0 : ms);
    return () => clearTimeout(t);
  }, [value, shown, ms]);
  return { shown, leaving: shown !== value };
}

/** Seconds since it started running. */
function useClock(running: boolean): number {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    const tick = () => setSecs(Math.floor((Date.now() - t0) / 1000));
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [running]);
  return running ? secs : 0;
}

export function OperatorApp({ talk = false }: { talk?: boolean }) {
  const state = useAssistant();
  const { board, request, drop, inLine, answer, answering } = useOperatorBoard(state);
  const { feed, error, muted, setMuted, lang, load, warm } = state;
  const waiting = feed?.awaiting ?? null;
  const waitingRef = useRef(waiting);
  const [view, setView] = useState<View>({ at: "home" });
  const [follow, setFollow] = useState<Follow>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [shownEarlier, setShownEarlier] = useState(THREAD_PAGE);
  const [toast, setToast] = useState<{ id: string; title: string; state: BoardState } | null>(null);
  const scroller = useRef<HTMLElement>(null);

  // What is said is a request like a typed one — and the stage follows it.
  const said = useCallback(
    (text: string, opts?: AskOpts) => {
      setFollow({ text });
      return request(text, opts);
    },
    [request],
  );
  const voice = useOperatorVoice({
    state,
    request: said,
    inLine,
    cancelWaiting: () => {
      const w = waitingRef.current;
      if (w) void answer(w.id, false);
    },
  });

  // Whether this browser can hear is known only once the page is awake in it: until then the button is drawn as it
  // will be for nearly everyone, so the page as the server sends it never says "No microphone here" and then takes
  // it back.
  const awake = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const canTalk = !awake || voice.canTalk;

  useEffect(() => {
    waitingRef.current = waiting;
  });
  useEffect(() => {
    load();
    warm();
  }, [load, warm]);

  // The dial button on another page, tapped (`?talk=1`): the screen comes up listening, once — as the Operator
  // before it did. It waits for the ears to be known, and the address is the screen's own again afterwards, so a
  // refresh never starts the microphone a second time.
  const wantTalk = useRef(talk);
  const openVoice = useRef(voice.open);
  useEffect(() => {
    openVoice.current = voice.open;
  });
  useEffect(() => {
    if (!wantTalk.current || !voice.canTalk) return;
    const t = setTimeout(() => {
      wantTalk.current = false;
      openVoice.current();
      window.history.replaceState(null, "", APP_HREF);
    }, 150);
    return () => clearTimeout(t);
  }, [voice.canTalk]);

  // The three lists the counts stand for. Working: the one that is out first, then the line in the order it goes.
  const needs = useMemo(() => board.tasks.filter((t) => t.state === "needs"), [board]);
  const working = useMemo(() => board.tasks.filter((t) => t.state === "working" || t.state === "next").reverse(), [board]);
  const done = useMemo(() => {
    const now = new Date();
    return board.tasks.filter((t) => t.state === "done" && sameDay(t.at, now));
  }, [board]);
  const lists = { needs, working, done };

  // Where the stage is: on the request it follows, wherever that now stands; else where they went themselves.
  const lead = followed(board.tasks, follow);
  const eff: View = lead ? { at: lead.state === "working" || lead.state === "next" ? "working" : lead.state === "needs" ? "needs" : done.some((t) => t.id === lead.id) ? "done" : "one", id: lead.id } : view;
  const list = eff.at === "needs" || eff.at === "working" || eff.at === "done" ? lists[eff.at] : [];
  const at = eff.at === "home" || eff.at === "thread" ? -1 : Math.max(0, list.findIndex((t) => t.id === eff.id));
  const one = eff.at === "one" ? (board.tasks.find((t) => t.id === eff.id) ?? null) : (list[at] ?? null);
  // What stands on home: the one being worked on, else the one that waits for them, else the newest.
  const front = working[0] ?? needs[0] ?? board.tasks[0] ?? null;

  const go = (v: View) => {
    setFollow(null);
    setView(v);
    scroller.current?.scrollTo({ top: 0 });
  };
  /** A card's own page of the stage. */
  const openTask = (t: BoardTask) => go({ at: t.state === "working" || t.state === "next" ? "working" : t.state === "needs" ? "needs" : done.some((d) => d.id === t.id) ? "done" : "one", id: t.id });

  // A result that arrives while they look elsewhere says so: another request is on the stage, or a sheet is over it.
  const seen = useRef<Set<string> | null>(null);
  const inFront = eff.at === "home" ? (front?.id ?? null) : eff.at === "thread" ? null : (one?.id ?? null);
  const covered = sheet !== null;
  useEffect(() => {
    const landed = board.tasks.filter((t) => t.state === "done" || t.state === "failed" || t.state === "needs");
    const key = (t: BoardTask) => `${t.id}:${t.state}`;
    if (seen.current === null) {
      // The conversation as it was when the screen opened is not news.
      if (feed) seen.current = new Set(landed.map(key));
      return;
    }
    const fresh = landed.find((t) => !seen.current?.has(key(t)));
    for (const t of landed) seen.current.add(key(t));
    if (!fresh || eff.at === "thread" || (fresh.id === inFront && !covered)) return;
    const on = setTimeout(() => setToast({ id: fresh.id, title: jobTitle(fresh), state: fresh.state }), 0);
    return () => clearTimeout(on);
  }, [board, feed, covered, inFront, eff.at]);
  useEffect(() => {
    if (!toast) return;
    // Once it is the one in front of them the note is over, and never comes back for that result.
    const off = setTimeout(() => setToast(null), toast.id === inFront && !covered ? 0 : 7000);
    return () => clearTimeout(off);
  }, [toast, inFront, covered]);

  // Messages open at the newest, which is at the bottom.
  useEffect(() => {
    const el = scroller.current;
    if (eff.at === "thread" && el) el.scrollTop = el.scrollHeight;
  }, [eff.at]);

  const say = (text: string) => {
    setSheet(null);
    setFollow({ text });
    scroller.current?.scrollTo({ top: 0 });
    void request(text).then((reply) => voice.sayReply(reply));
  };
  const onAnswer = async (id: string, yes: boolean, pin?: string) => {
    const t = board.tasks.find((x) => x.action?.id === id);
    if (t) setFollow({ id: t.id });
    const reply = await answer(id, yes, pin);
    voice.sayReply(reply, yes ? "Do it" : "Cancel");
  };

  // ── the button: hold it and talk, let go to send, slide off to cancel; a tap is Live voice ──
  const dial = useRef<HTMLButtonElement>(null);
  const downAt = useRef<{ x: number; y: number; t: number; held: boolean } | null>(null);
  const onDialDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    try {
      dial.current?.setPointerCapture(e.pointerId);
    } catch {
      /* fine */
    }
    if (!voice.canTalk) return;
    downAt.current = { x: e.clientX, y: e.clientY, t: Date.now(), held: voice.live ? false : voice.holdStart() };
  };
  const onDialMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = downAt.current;
    if (!d?.held || Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 60) return;
    downAt.current = null;
    voice.holdCancel();
  };
  const onDialUp = () => {
    const d = downAt.current;
    downAt.current = null;
    if (!d) return;
    if (!d.held) {
      // A conversation is on (the touch ends it), or there is nothing to hold here (the touch opens the voice line).
      voice.toggle();
    } else if (Date.now() - d.t < 350) {
      // A tap, not a hold: Live voice.
      voice.holdCancel();
      voice.toggle();
    } else voice.holdSend();
  };
  // The keyboard and a screen reader have no "hold": a click no pointer made (Enter, Space, a reader's tap) is the tap.
  const onDialClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (e.detail === 0) voice.toggle();
  };

  const talking = voice.holding || voice.phase !== "off";
  const swap = useSwap(talking);
  const [moved, setMoved] = useState(false);
  if (talking && !moved) setMoved(true);
  const secs = useClock(talking);
  const hears = voice.phase === "listening" || voice.phase === "hearing" || voice.holding;
  const caption =
    voice.phase === "connecting"
      ? "Connecting the live voice…"
      : voice.phase === "writing"
        ? "Writing that down…"
        : voice.phase === "working"
          ? "On it…"
          : voice.words || (voice.phase === "speaking" ? "…" : voice.holding ? "Listening. Say what you need, then let go." : voice.onLine ? "Live voice. Just talk. You can talk over it." : "Listening. Just talk.");
  const recStamp = voice.live ? `Live voice${voice.onLine ? ` · ${mmss(voice.seconds)}` : ""}` : `Rec · ${mmss(secs)}`;

  const status: { tone: Tone; words: string } = talking
    ? { tone: voice.live ? "live" : "rec", words: voice.holding ? "Listening" : PHASE_WORD[voice.phase] }
    : working.length
      ? { tone: "info", words: `Working on ${working.length} ${working.length === 1 ? "request" : "requests"}` }
      : needs.length
        ? { tone: "warn", words: `${needs.length} ${needs.length === 1 ? "needs" : "need"} your OK` }
        : { tone: "ok", words: feed ? "Ready" : "Reading your day…" };
  const problem = voice.error ?? error;
  const root = eff.at === "home";
  const usage = feed?.usage ?? null;

  // ── a request on the stage: their words, the card opened, the answer and what follows ──
  const stage = (t: BoardTask) => {
    const a = t.action;
    const first = t.opens[0] ?? null;
    const rest = t.opens.slice(1);
    const busy = t.state === "working" || t.state === "next";
    const steps = buildSteps(t);
    return (
      <>
        <div className="opx-xc">
          <Ask t={t} />
        </div>
        <Job t={t} lead={t.state === "needs"} live={busy && !steps.length}>
          {t.state === "needs" && a ? (
            <NeedBody t={t} a={a} busy={answering !== null} onAnswer={onAnswer} onChange={() => setSheet("change")} />
          ) : t.state === "next" ? (
            <div className="opx-cb">
              <div className="opx-nx">
                <button type="button" className="opx-btn sm" onClick={() => drop(t.id)} data-opx-drop>
                  Take it out of the line
                </button>
              </div>
            </div>
          ) : steps.length ? (
            <>
              <ol className="opx-steps" data-opx-steps>
                {steps.map((s, i) => (
                  <li key={`${s.label}:${i}`} className={s.st}>
                    <Mark st={s.st} />
                    <span>{s.label}</span>
                    {s.st === "now" ? <span className="opx-meta">now</span> : null}
                    {s.st === "now" && t.progress ? <Meter at={t.progress.at} of={t.progress.of} /> : null}
                  </li>
                ))}
              </ol>
              {busy && a && isBuild(a.tool) ? <p className="opx-note wf">You can close JobFlex. It keeps going, and your linked phone gets a text when it&apos;s ready.</p> : null}
            </>
          ) : null}
        </Job>
        {t.state !== "needs" && t.text ? (
          <div className="opx-xc">
            <p className="opx-bub theirs" data-opx-answer>
              {t.text}
            </p>
            {t.next.length || first ? (
              <div className="opx-after">
                {t.next.map((n) => (
                  <button key={n.label} type="button" className="opx-btn sm" onClick={() => say(n.say)} data-opx-next>
                    {n.label}
                  </button>
                ))}
                {first ? (
                  <a className="opx-tbtn" href={first.href} target="_blank" rel="noopener noreferrer" data-opx-open-record={first.kind}>
                    {first.label}
                    <ArrowUpRight aria-hidden />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {rest.length ? (
          <section data-opx-section="opens">
            <div className="opx-sh">
              <h2>Also in this answer</h2>
            </div>
            <div className="opx-frame">
              {rest.map((o) => (
                <a key={o.href} className="opx-set tap" href={o.href} target="_blank" rel="noopener noreferrer" data-opx-open-record={o.kind}>
                  <span className="opx-g">
                    <span className="opx-st">{o.name || o.label}</span>
                    {o.name ? <span className="opx-ss">{o.label}</span> : null}
                  </span>
                  <ArrowUpRight aria-hidden />
                </a>
              ))}
            </div>
          </section>
        ) : null}
      </>
    );
  };

  const pager = (what: string, key: "needs" | "working" | "done") =>
    list.length > 1 ? (
      <div className="opx-pager" data-opx-pager>
        <p>
          {what} · {at + 1} of {list.length}
        </p>
        <div>
          <button type="button" className="opx-ib" aria-label="The one before" disabled={at === 0} onClick={() => go({ at: key, id: list[at - 1].id })}>
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" className="opx-ib" aria-label="The next one" disabled={at === list.length - 1} onClick={() => go({ at: key, id: list[at + 1].id })}>
            <ChevronRight aria-hidden />
          </button>
        </div>
      </div>
    ) : null;

  // The live words, wherever the stage is while they talk.
  const hearing = (
    <div className="opx-say live" data-opx-hearing>
      <div>
        <span className="opx-stamp" data-tone={voice.live ? "live" : "rec"}>
          {recStamp}
        </span>
      </div>
      <p className="opx-heard" data-opx-caption aria-live="polite">
        {caption}
        {hears ? <i className="opx-caret" aria-hidden /> : null}
      </p>
    </div>
  );

  const thread = board.tasks.slice(0, shownEarlier).reverse();

  return (
    <div className="jf-opx" data-opx-phase={voice.phase} data-opx-view={eff.at} data-opx-held={voice.holding ? "" : undefined}>
      <div className={`opx-phone${moved ? " is-moved" : ""}${swap.leaving ? " is-leaving" : ""}`}>
        <header className="opx-hd">
          {root ? (
            <a className="opx-ib" href="/dashboard" aria-label="Back to JobFlex">
              <X aria-hidden />
            </a>
          ) : (
            <button type="button" className="opx-ib" aria-label="Back to the Operator" onClick={() => go({ at: "home" })} data-opx-home>
              <ArrowLeft aria-hidden />
            </button>
          )}
          <div className="opx-g">
            <p className="opx-ttl">AI Operator</p>
            <p className="opx-sub" data-opx-status>
              <i className="opx-sq" data-tone={status.tone} aria-hidden />
              {status.words}
            </p>
          </div>
          <button type="button" className="opx-ib" aria-label="Messages" aria-pressed={eff.at === "thread"} onClick={() => go(eff.at === "thread" ? { at: "home" } : { at: "thread" })} data-opx-open="thread">
            <List aria-hidden />
          </button>
          <button type="button" className="opx-ib" aria-label="Menu" onClick={() => setSheet("menu")} data-opx-open="menu">
            <SlidersHorizontal aria-hidden />
          </button>
        </header>

        <div className="opx-fbar" role="group" aria-label="What is waiting">
          {(
            [
              ["needs", "Needs you", needs.length],
              ["working", "Working", working.length],
              ["done", "Done today", done.length],
            ] as const
          ).map(([key, label, n]) => (
            <button key={key} type="button" aria-pressed={eff.at === key} onClick={() => go(eff.at === key ? { at: "home" } : { at: key, id: null })} data-opx-seg={key}>
              {label} <b data-hot={key === "needs" && n > 0 ? "" : undefined}>{n}</b>
            </button>
          ))}
        </div>

        <main className="opx-body" data-view={eff.at} ref={scroller}>
          {problem ? (
            <p className="opx-problem" role="alert" data-opx-problem>
              <span>{problem}</span>
              {voice.error ? (
                <button type="button" className="opx-ib plain" aria-label="Dismiss" onClick={voice.clearError}>
                  <X aria-hidden />
                </button>
              ) : null}
            </p>
          ) : null}

          {eff.at === "home" ? (
            <>
              {swap.shown ? (
                hearing
              ) : (
                <div className="opx-say rest">
                  <h1 className="opx-big">Just say the word.</h1>
                  <p className="opx-a">{canTalk ? "Hold the button and talk. A look-up is answered at once. A change is read back first and waits for your OK." : "Type what you need. A look-up is answered at once. A change is read back first and waits for your OK."}</p>
                </div>
              )}
              <section data-opx-section="today">
                <div className="opx-sh">
                  <h2>{!front || sameDay(front.at, new Date()) ? "Today" : "Last time"}</h2>
                  {board.tasks.length ? (
                    <button type="button" className="opx-tbtn" onClick={() => go({ at: "thread" })} data-opx-all>
                      {board.tasks.length === 1 ? "1 message" : `All ${board.tasks.length} messages`}
                      <ChevronRight aria-hidden />
                    </button>
                  ) : null}
                </div>
                {front ? (
                  <Job t={front} onOpen={openTask} onSay={say} onDrop={drop} />
                ) : (
                  <p className="opx-frame opx-empty" data-opx-empty>
                    {feed ? "Nothing yet. Ask for something and it shows here: what it is, where it stands, and when it is done." : "Reading your conversation…"}
                  </p>
                )}
              </section>
              {swap.shown ? (
                <div className="opx-lvl" data-on={hears ? "" : undefined} aria-hidden>
                  {BARS.map((h, i) => (
                    <i key={i} style={{ height: h }} />
                  ))}
                </div>
              ) : (
                <section className="opx-try" data-opx-section="try">
                  <div className="opx-sh">
                    <h2>Things to say</h2>
                  </div>
                  <div className="opx-frame">
                    {TRY_SAYING.slice(0, 3).map((s) => (
                      <button key={s} type="button" className="opx-set tap" onClick={() => say(s)}>
                        <span className="opx-g opx-st">{s}</span>
                        <ChevronRight aria-hidden />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : null}

          {eff.at !== "home" && eff.at !== "thread" && talking ? hearing : null}

          {eff.at === "needs" ? (
            one ? (
              <>
                {pager("Needs you", "needs")}
                {stage(one)}
              </>
            ) : (
              <p className="opx-frame opx-empty" data-opx-empty>
                Nothing waits for your OK. When you ask for a change (a send, a booking, a text), it stops here first.
              </p>
            )
          ) : null}

          {eff.at === "working" ? (
            one ? (
              <>
                {pager("Working", "working")}
                {stage(one)}
              </>
            ) : (
              <p className="opx-frame opx-empty" data-opx-empty>
                Nothing is being worked on. Ask for something and you can follow it here, step by step.
              </p>
            )
          ) : null}

          {eff.at === "done" ? (
            one ? (
              <>
                {pager("Done today", "done")}
                {stage(one)}
              </>
            ) : (
              <p className="opx-frame opx-empty" data-opx-empty>
                Nothing has come back today yet. Every answer is kept here, with what to open.
              </p>
            )
          ) : null}

          {eff.at === "one" ? (
            one ? (
              stage(one)
            ) : (
              <p className="opx-frame opx-empty" data-opx-empty>
                That request is no longer in the conversation.
              </p>
            )
          ) : null}

          {eff.at === "thread" ? (
            board.tasks.length ? (
              <div className="opx-thread" data-opx-thread>
                {board.tasks.length > shownEarlier ? (
                  <button type="button" className="opx-tbtn opx-earlier" onClick={() => setShownEarlier((n) => n + THREAD_PAGE)}>
                    Earlier messages
                  </button>
                ) : null}
                {thread.map((t, i) => (
                  <div className="opx-msg" key={t.id}>
                    {i === 0 || dayWord(thread[i - 1].at) !== dayWord(t.at) ? <p className="opx-day">{dayWord(t.at)}</p> : null}
                    <Ask t={t} />
                    <Job t={t} onOpen={openTask} onSay={say} onDrop={drop} />
                    {t.state !== "needs" && t.state !== "working" && t.line ? <p className="opx-bub theirs">{t.line}</p> : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="opx-frame opx-empty" data-opx-empty>
                {feed ? "No messages yet. Everything you ask, and what came of it, is kept here." : "Reading your conversation…"}
              </p>
            )
          ) : null}
        </main>

        {toast && (covered || toast.id !== inFront) ? (
          <button
            type="button"
            className="opx-notice"
            data-tone={toneOf(toast.state)}
            data-opx-toast
            onClick={() => {
              const t = board.tasks.find((x) => x.id === toast.id);
              setSheet(null);
              setToast(null);
              if (t) openTask(t);
            }}
          >
            <span>
              <b>{toast.state === "needs" ? "Needs your OK" : toast.state === "failed" ? "Didn't go" : "New result from your operator"}</b>
              <small>{toast.title}</small>
            </span>
            <em>
              Open
              <ChevronRight aria-hidden />
            </em>
          </button>
        ) : null}

        <footer className="opx-deck" data-opx-deck>
          {voice.holding ? (
            <Hint label="Cancel" onClick={voice.holdCancel} name="cancel">
              <X aria-hidden />
            </Hint>
          ) : voice.live ? (
            <Hint label="End" onClick={voice.end} name="end">
              <X aria-hidden />
            </Hint>
          ) : (
            <Hint label="Type" onClick={() => setSheet("type")} name="type">
              <Keyboard aria-hidden />
            </Hint>
          )}
          <div className="opx-mid">
            <button
              ref={dial}
              type="button"
              className="opx-dial"
              data-mode={voice.holding ? "held" : voice.live ? "live" : "rest"}
              aria-label={voice.holding ? "Let go to send" : voice.live ? "End the live conversation" : "Hold to talk. A tap starts live voice."}
              aria-pressed={voice.live}
              disabled={!canTalk}
              onPointerDown={onDialDown}
              onPointerMove={onDialMove}
              onPointerUp={onDialUp}
              onPointerCancel={onDialUp}
              onClick={onDialClick}
              onContextMenu={(e) => e.preventDefault()}
              data-opx-mic
            >
              {voice.live ? <Square className="fill" aria-hidden /> : <Mic aria-hidden />}
            </button>
            <span>{!canTalk ? "No microphone here" : voice.holding ? "Let go to send" : voice.live ? "Tap to end" : "Hold to talk"}</span>
          </div>
          {voice.holding ? (
            <Hint label="Send" onClick={voice.holdSend} name="send" tone="rec">
              <ArrowUp aria-hidden />
            </Hint>
          ) : (
            <Hint label="Live voice" onClick={voice.toggle} pressed={voice.live} disabled={!canTalk} name="live">
              <AudioLines aria-hidden />
            </Hint>
          )}
        </footer>

        {sheet === "type" || sheet === "change" ? <TypeSheet change={sheet === "change"} lang={lang} onClose={() => setSheet(null)} onSend={say} /> : null}
        {sheet === "menu" ? <MenuSheet muted={muted} setMuted={setMuted} lang={lang} usage={usage} onClose={() => setSheet(null)} /> : null}
      </div>
    </div>
  );
}

// ── atoms ────────────────────────────────────────────────────────────────────

/** Done or not, at a glance: a tick, the live square, or still empty. */
function Mark({ st }: { st: "done" | "now" | "todo" }) {
  return (
    <i className={`opx-mk ${st}`} aria-hidden>
      {st === "done" ? (
        <svg viewBox="0 0 12 12">
          <path d="M2.5 6.3 5 8.8l4.5-5.3" />
        </svg>
      ) : null}
    </i>
  );
}

function Meter({ at, of }: { at: number; of: number }) {
  return (
    <div className="opx-meter" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={of} aria-valuenow={at}>
      <i style={{ width: `${Math.round((at / of) * 100)}%` }} />
    </div>
  );
}

function Hint({ label, onClick, children, pressed, disabled, tone, name }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean; disabled?: boolean; tone?: "rec"; name: string }) {
  return (
    <button type="button" className="opx-hint" aria-pressed={pressed} disabled={disabled} onClick={onClick} data-opx-hint={name}>
      <span className="opx-ib" data-tone={tone}>
        {children}
      </span>
      {label}
    </button>
  );
}

/** Their own words, with the time above them (what the Operator said unasked has none). */
function Ask({ t }: { t: BoardTask }) {
  return (
    <>
      <p className="opx-who">{clockOf(t.at)}</p>
      {t.asked ? <p className="opx-bub mine">{t.asked}</p> : null}
    </>
  );
}

// ── a request as a card: what it is, where it stands, done or not ───────────────

function Job({ t, lead = false, live, children, onOpen, onSay, onDrop }: { t: BoardTask; lead?: boolean; live?: boolean; children?: ReactNode; onOpen?: (t: BoardTask) => void; onSay?: (text: string) => void; onDrop?: (id: string) => void }) {
  // Opened on the stage it carries its own body; closed (home, Messages) it offers the way in.
  const closed = onOpen !== undefined;
  const retry = t.state === "failed" ? (t.next[0] ?? null) : null;
  const title = jobTitle(t);
  // How it is going, under the title: on a closed card, and on an open one that has no steps of its own to show.
  const running = (live ?? closed) && (t.state === "working" || t.state === "next");
  const line = running ? workingLine(t) : "";
  return (
    <article className={`opx-frame opx-job${lead ? " key" : ""}`} data-state={t.state} data-kind={t.kind} data-opx-task={t.id}>
      <div className="opx-jh">
        <span className="opx-jk">
          <KindIcon kind={t.kind} />
        </span>
        <div className="opx-g">
          <h3 className="opx-jt">{title}</h3>
          <div className="opx-jr">
            <span className="opx-jl">
              <span className="opx-stamp" data-tone={toneOf(t.state)}>
                {stampWord(t)}
              </span>
              {t.ms !== null && t.state !== "working" ? <span className="opx-meta">Took {tookWords(t.ms)}</span> : null}
            </span>
            {!closed ? null : t.state === "next" && onDrop ? (
              <button type="button" className="opx-ib plain" aria-label={`Take "${t.title}" out of the line`} onClick={() => onDrop(t.id)} data-opx-drop>
                <X aria-hidden />
              </button>
            ) : retry && onSay ? (
              <button type="button" className="opx-tbtn" onClick={() => onSay(retry.say)} data-opx-next>
                {retry.label}
              </button>
            ) : (
              <button type="button" className="opx-tbtn" onClick={() => onOpen?.(t)} data-opx-go>
                {t.state === "working" ? "See it" : t.state === "needs" ? "Review" : "Open it"}
                <ChevronRight aria-hidden />
              </button>
            )}
          </div>
          {running ? (
            <>
              {t.state === "working" ? (
                <div className={`opx-meter${t.progress ? "" : " run"}`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={t.progress?.of ?? 100} aria-valuenow={t.progress ? t.progress.at : undefined}>
                  <i style={t.progress ? { width: `${Math.round((t.progress.at / t.progress.of) * 100)}%` } : undefined} />
                </div>
              ) : null}
              {line !== title ? (
                <p className="opx-js" data-opx-line>
                  {line}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      {children}
    </article>
  );
}

/** A change read back and waiting for a yes: what it will do, in full, the PIN for money, and its three buttons. */
function NeedBody({ t, a, busy, onAnswer, onChange }: { t: BoardTask; a: FeedAction; busy: boolean; onAnswer: (id: string, yes: boolean, pin?: string) => Promise<void>; onChange: () => void }) {
  const [pin, setPin] = useState("");
  const needPin = PIN_TOOLS.includes(a.tool);
  const more = t.text && t.line && t.text !== t.line ? t.text.slice(t.line.length).trim() : "";
  return (
    <div className="opx-cb" data-opx-need={a.id}>
      {more ? <p className="opx-a">{more}</p> : null}
      {a.facts.length ? (
        <dl className="opx-facts">
          {a.facts.slice(0, 6).map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {needPin ? (
        <label className="opx-pin">
          <span className="opx-pin-b">
            <input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" aria-label="Your 4-digit PIN" value={pin} disabled={busy} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} data-opx-pin />
            {[0, 1, 2, 3].map((i) => (
              <i key={i} className={i < pin.length ? "on" : i === pin.length ? "at" : ""} aria-hidden />
            ))}
          </span>
          <span className="opx-note">Your 4-digit PIN</span>
        </label>
      ) : null}
      <div className="opx-acts">
        <button type="button" className="opx-btn pri sm" disabled={busy || (needPin && pin.length !== 4)} onClick={() => void onAnswer(a.id, true, needPin ? pin : undefined)} data-opx-do>
          Do it
        </button>
        <button type="button" className="opx-btn sm" disabled={busy} onClick={onChange} data-opx-change>
          Change
        </button>
        <button type="button" className="opx-btn sm" disabled={busy} onClick={() => void onAnswer(a.id, false)} data-opx-cancel>
          Cancel
        </button>
      </div>
      <p className="opx-note">Nothing happens until you say so. It waits here for 30 minutes.</p>
    </div>
  );
}

// ── sheets (hand-rolled, as everywhere in JobFlex) ───────────────────────────

function SheetFrame({ title, onClose, children, name }: { title: string; onClose: () => void; children: ReactNode; name: string }) {
  const box = useRef<HTMLElement>(null);
  // Once, when the sheet opens: the screen behind it redraws as a request moves on, and that must never take the
  // caret out of the box being typed in (so the newest onClose is read from a ref, not listed below).
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key !== "Tab" || !box.current) return;
      // The sheet keeps the focus while it is open.
      const stops = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], textarea, input")];
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    if (box.current && !box.current.contains(document.activeElement)) box.current.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus();
    };
  }, []);
  return (
    <>
      <div className="opx-scrim" onClick={onClose} aria-hidden />
      <section ref={box} className="opx-bs" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-opx-sheet={name}>
        <div className="opx-bs-h">
          <h2>{title}</h2>
          <button type="button" className="opx-ib hair" aria-label="Close" onClick={onClose} data-opx-close>
            <X aria-hidden />
          </button>
        </div>
        <div className="opx-bs-b">{children}</div>
      </section>
    </>
  );
}

function TypeSheet({ change, lang, onClose, onSend }: { change: boolean; lang: string; onClose: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  const go = () => {
    const t = text.trim();
    if (t) onSend(t);
  };
  return (
    <SheetFrame name="type" title={change ? "What should change?" : "Type a request"} onClose={onClose}>
      <label className="opx-field">
        <span>{change ? "Say what should be different" : "Your request"}</span>
        <textarea
          ref={box}
          rows={3}
          value={text}
          maxLength={1200}
          enterKeyHint="send"
          placeholder={change ? "Send it by email only…" : "Send the Smith proposal…"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              go();
            }
          }}
          data-opx-box
        />
      </label>
      <p className="opx-note">
        A look-up is answered at once. A change is read back first and waits for your OK.
        {lang !== "en-US" ? ` You speak ${SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"} to it.` : ""}
      </p>
      <div className="opx-acts two">
        <button type="button" className="opx-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="opx-btn pri" disabled={!text.trim()} onClick={go} data-opx-send>
          Send
        </button>
      </div>
    </SheetFrame>
  );
}

function MenuSheet({ muted, setMuted, lang, usage, onClose }: { muted: boolean; setMuted: (m: boolean) => void; lang: string; usage: { used: number; limit: number | null } | null; onClose: () => void }) {
  return (
    <SheetFrame name="menu" title="AI Operator" onClose={onClose}>
      <div className="opx-frame">
        <div className="opx-set">
          <div className="opx-g">
            <p className="opx-st">Spoken answers</p>
            <p className="opx-ss">{muted ? "Off: answers show on the screen only." : "On: answers are read out while you talk."}</p>
          </div>
          <button type="button" className="opx-sw" role="switch" aria-checked={!muted} aria-label="Spoken answers" onClick={() => setMuted(!muted)} data-opx-mute>
            <i />
          </button>
        </div>
        <a className="opx-set tap" href="/dashboard/settings" target="_blank" rel="noopener noreferrer">
          <span className="opx-g">
            <span className="opx-st">You speak {SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"}</span>
            <span className="opx-ss">Language, voice, PIN and alerts: Settings → AI Operator</span>
          </span>
          <ArrowUpRight aria-hidden />
        </a>
        <a className="opx-set tap" href={CLASSIC_HREF} data-opx-classic>
          <span className="opx-g">
            <span className="opx-st">The Operator before</span>
            <span className="opx-ss">The screen everyone else still has, while this one is tested.</span>
          </span>
          <ChevronRight aria-hidden />
        </a>
        <a className="opx-set tap" href="/dashboard">
          <span className="opx-g opx-st">Back to JobFlex</span>
          <ChevronRight aria-hidden />
        </a>
      </div>
      {usage ? (
        <div className="opx-frame">
          <div className="opx-set">
            <div className="opx-g">
              <p className="opx-st">{usage.limit === null ? `${usage.used} requests this cycle.` : `${usage.used} of ${usage.limit} requests used this cycle.`}</p>
              {usage.limit ? <Meter at={Math.min(usage.used, usage.limit)} of={usage.limit} /> : null}
            </div>
          </div>
        </div>
      ) : null}
      <p className="opx-note">This screen is being tested by JobFlex admins.</p>
    </SheetFrame>
  );
}
