"use client";
// THE OPERATOR'S OWN SCREEN — /operator, platform admins only until the owner opens it.
//
// A CONVERSATION (owner, 2026-12-06, after a day with the Stage: "when you come in, there's gonna be empty screen, and
// like hold to talk"). What he asked for, and what is on it:
//  · it opens EMPTY: no counts, no headline, no prompts — the button. What was said before this visit is under
//    Messages; only what still waits for their OK, or is still being worked on, is already on the screen;
//  · the button held: a small message on the right fills with the words as they are said; let go, it is sent;
//  · under it the CARD of what the Operator is doing (its icon, what it is, where it stands), and under the card the
//    Operator's own words — "place the card above the message, so it looks like it's working on something". A plain
//    answer that looked nothing up has no card: only the message;
//  · at the foot ONE TEXT FIELD and one button (owner, 2026-12-09: "type a question from the bottom text field … only
//    text field … but send button there"): the button is the microphone while the field is empty (tap to talk, tap
//    again to send) and Send once something is typed. It is part of the screen, never over it: big at the newest
//    line, small while they scroll up to read. Messages is a square in the head. No live voice for now ("for now
//    remove the live voice feature").
//
// ON A DESK IT ALSO SLIDES OUT (owner, 2026-12-08: "the way I want the AI operator appear on laptop is slide out like
// the AI helper, but on mobile it will be screen appearing on the website"): the same screen, given `panel`, is the
// panel that the sidebar row and the corner plate open (../assistant/assistant-panel) — the page they are on stays
// beside it, a record it offers opens THAT page there and the panel stays open, ✕ and Esc close it. It stands over the
// page — "not supposed to squish the job flex" (2026-12-09), nothing under it moves — AGAINST THE RIGHT EDGE, top to
// bottom ("move the ai operator on the right side and it will be connected fully to the sides", the same day). Each
// opening is a visit: it opens empty, as the page does. A phone keeps the full screen (/operator).
//
// THE CONVERSATION, 2026-12-08 (the owner, after his first evening with it on a laptop): empty, it says in a line what
// the button is for ("Tap and ask"); the button is TAP to talk and TAP to send, not held; every answer is spoken as
// well as shown, a typed one's too, unless the speaker in the corner is off; and what an answer is about comes as
// small square cards under its words (lib/assistant/cards), each the way to its page — no "Open proposal ↗" links
// and no suggested next requests under it.
//
// A MESSENGER, 2026-12-09 (the owner): the bubbles point at their side ("like messages have … on the card make the
// same"); the card of what is being done folds away once it is done ("it should animation it disappears"); a Do it
// or a Cancel is a message of its own at the bottom, and what it did is told under it — the read-back above settles
// ("create new message instead of working with existing card from the top"; lib/assistant/board `split`); and what
// comes in, listening and sending move smoothly.
//
// Nothing here is a second Operator: the same conversation, engine, ears and voice as the sheet (../assistant) —
// read as a board (lib/assistant/board). No button stops a request half way: a request cannot be stopped, so none
// pretends to; one still waiting its turn can be taken out of the line.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import {
  AlarmClock,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Bell,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  Clock,
  DollarSign,
  FileText,
  FolderKanban,
  Hammer,
  Handshake,
  HardHat,
  ListChecks,
  MessageSquareText,
  MessagesSquare,
  Mic,
  Plus,
  Receipt,
  SlidersHorizontal,
  User,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAssistant } from "@/components/v3/assistant/use-assistant";
import { CLASSIC_HREF } from "@/components/v3/assistant/events";
import { BUILD_STEPS, PIN_TOOLS, SPEECH_LANGS, TOOL_LABEL, andList, isBuild, type FeedAction } from "@/lib/assistant/shared";
import { CATALOG } from "@/lib/assistant/catalog.generated";
import { cardText, firstLine, type BoardKind, type BoardTask } from "@/lib/assistant/board";
import { CARD_WORD, cardKey, type CardKind, type MiniCard } from "@/lib/assistant/cards";
import { useOperatorBoard, type AskOpts } from "./use-operator-board";
import { useOperatorVoice } from "./use-operator-voice";
import { unlockVoice } from "@/components/v3/deck-voice/use-deck-speech";
import { micLevel } from "@/lib/micLevel";
import { THREADS_KEPT, type ThreadRow } from "@/lib/assistant/threadsShared";
import "./operator-app.css";

type Sheet = null | "menu";

/** The screen as the desk's panel (../assistant/assistant-panel): how it closes, where a record it offers opens (the
 *  page beside it), and a question handed to it to start with (`at` tells one hand-over from the next). */
export type OperatorPanel = {
  close: () => void;
  go: (href: string) => void;
  prefill: { text: string; at: number } | null;
};

/** A link's own click, kept for a new tab (⌘/Ctrl/Shift/the middle button); otherwise the panel takes it. */
const ownClick = (e: ReactMouseEvent<HTMLAnchorElement>) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
type Tone = "info" | "warn" | "ok" | "bad" | "";

const HISTORY_PAGE = 30;
/** How often the wave reads the microphone's level. */
const LEVEL_EVERY_MS = 40;
/** The conversation keeps to its newest line unless they scrolled this far up from it. */
const NEAR_END = 80;
/** Scrolled up further than this, the field at the foot folds to one line; back at the newest line, it opens again. */
const LOW_AT = 96;
/** The tallest the field grows with what is typed in it, before it scrolls inside (px). */
const FIELD_MAX = 168;
/** A card that is over shows where it ended up for this long, then folds away in FOLD_MS. */
const DONE_HOLD_MS = 900;
const FOLD_MS = 320;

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

/** A card's title: what the Operator is doing. A change by its own read-back, or by its name where that read-back is
 *  the message right under the card; a look-up by what it checked. Never their own words, which stand above it. */
function jobTitle(t: BoardTask): string {
  const a = t.action;
  if (a) {
    const name = TOOL_LABEL[a.tool] ?? t.title;
    const read = firstLine(cardText(a.readback), 120);
    if (!read || (t.text ?? "").startsWith(read.replace(/…$/, ""))) return name;
    const said = read.replace(/^On it\s*[—–-]\s*/i, "").replace(/[.?!…]+$/, "");
    return said ? said.charAt(0).toUpperCase() + said.slice(1) : name;
  }
  const live = t.state === "working";
  if (!t.steps.length) return live ? "Working on it" : t.state === "next" ? "Waiting its turn" : t.title;
  const labels = t.steps.map((s) => s.label);
  // A change with no read-back yet (or one that was turned down): the change's own name, never "Checked send a proposal".
  const change = labels.find(isChange);
  if (change) return change.charAt(0).toUpperCase() + change.slice(1);
  const looked = [...new Set(labels.filter((l) => !isFind(l)))];
  if (!looked.length) return live ? "Looking it up" : "Looked it up";
  return `${live ? "Checking" : "Checked"} ${andList(looked.map(inSentence))}`;
}

/** The stamp on a card: where it stands, and the state's colour. */
function stampOf(t: BoardTask): { word: string; tone: Tone } {
  if (t.state === "needs") {
    // A yes (or a no) is on its way.
    if (!t.waiting) return { word: "On it", tone: "info" };
    return { word: t.action && PIN_TOOLS.includes(t.action.tool) ? "Needs your PIN" : "Needs your OK", tone: "warn" };
  }
  if (t.state === "working") return { word: t.chip, tone: "info" };
  if (t.state === "done") return { word: t.action ? t.chip : "Done", tone: "ok" };
  if (t.state === "failed") return { word: t.chip, tone: "bad" };
  return { word: t.chip, tone: "" };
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
export function OperatorApp({ panel }: { panel?: OperatorPanel } = {}) {
  const state = useAssistant();
  const { board, request, drop, answer, answering } = useOperatorBoard(state);
  const { feed, error, muted, setMuted, lang, load, warm } = state;
  const waiting = feed?.awaiting ?? null;
  /** Messages: everything asked, this visit and before it. */
  const [all, setAll] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  // A question handed to the panel to start with (a project card's ask chip, the Advisor's note): in the field at the
  // foot, for them to send — never sent by itself.
  /** What is typed in the field at the foot, and what it is for: a request, or what should change on a read-back. */
  const [draft, setDraft] = useState("");
  const [hint, setHint] = useState<"ask" | "change">("ask");
  // ("What should change?" only while a read-back still waits for it)
  const shownHint = waiting ? hint : "ask";
  const field = useRef<HTMLTextAreaElement>(null);
  const [handed, setHanded] = useState<{ text: string; at: number } | null>(null);
  const pre = panel?.prefill ?? null;
  if (pre && pre.at !== handed?.at) {
    setHanded(pre);
    setDraft(pre.text);
    setSheet(null);
  }
  const [shownEarlier, setShownEarlier] = useState(HISTORY_PAGE);
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);
  /** Scrolled up to read: the field is one line. */
  const [low, setLow] = useState(false);
  const [focused, setFocused] = useState(false);
  /** Their newest request, when it was said to the button (its bubble turns into theirs where it stands). */
  const [said, setSaid] = useState<string | null>(null);
  /** The next request was typed (the field, Try again): the voice's own requests are the said ones. */
  const typedNext = useRef(false);

  useEffect(() => {
    load();
    warm();
  }, [load, warm]);

  // ── THE CONVERSATION OPEN NOW, whole (owner, 2026-12-10: the last five conversations are kept — lib/assistant/
  // threads — and the Operator opens on the one open, never on an empty screen while it loads). Its newest page;
  // "Earlier messages" goes back a page. What was there when it opened is drawn still — only what comes now moves. ──
  const turns = board.tasks.slice(0, shownEarlier).reverse();
  const earlier = board.tasks.length > shownEarlier;
  const [atOpen, setAtOpen] = useState<ReadonlySet<string> | null>(null);
  if (feed && !atOpen) setAtOpen(new Set(board.tasks.map((t) => t.id)));

  /** To the newest line of this visit's conversation. */
  const toEnd = () => {
    stick.current = true;
    setAll(false);
    setLow(false);
  };
  const ask = (text: string, opts?: AskOpts) => {
    toEnd();
    setSaid(typedNext.current ? null : text.trim());
    typedNext.current = false;
    return request(text, opts);
  };
  // A typed request: answered on the screen and out loud, as a spoken one is (unless the voice is off).
  const say = (text: string) => {
    setSheet(null);
    typedNext.current = true;
    voice.ask(text);
  };
  /** The field's words go as a request (Enter, or the button once something is typed). */
  const sendDraft = () => {
    const t = draft.trim();
    if (!t) return;
    setDraft("");
    setHint("ask");
    say(t);
  };
  /** A read-back's Change: the field takes what should be different, for them to send. */
  const toChange = () => {
    if (voice.on) return;
    setHint("change");
    setLow(false);
    field.current?.focus();
  };
  const onAnswer = (id: string, yes: boolean, pin?: string) => {
    stick.current = true;
    // (from the tap itself: a reply that comes seconds later may then play, on an iPhone too)
    if (!muted) unlockVoice();
    void answer(id, yes, pin).then((r) => {
      if (r) voice.tell(r);
    });
  };

  const voice = useOperatorVoice({
    state,
    request: ask,
    cancelWaiting: () => {
      if (waiting) void answer(waiting.id, false);
    },
  });
  const talking = voice.phase === "listening" || voice.phase === "writing";

  // Whether this browser can hear is known only once the page is awake in it: until then the button is drawn as it
  // will be for nearly everyone, so the page as the server sends it never says "No microphone here" and then takes
  // it back.
  const awake = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const canTalk = !awake || voice.canTalk;

  // The conversation keeps to its newest line as it grows, unless they scrolled up to read.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = gap < NEAR_END;
    // (owner, 2026-12-09: "when scrolling up it animates shrink in height and when I go fully down it opens the bigger
    //  text field")
    if (gap > LOW_AT) setLow(true);
    else if (gap <= 2) setLow(false);
  };
  // While the field opens or folds (and while an answer grows), the newest line stays in view.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [all]);
  // The field grows with what is typed in it, up to FIELD_MAX.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    // (an inline height only for words taller than the field: otherwise its CSS sizes — open, and one line — apply)
    el.style.height = "";
    if (el.scrollHeight > el.clientHeight) el.style.height = `${Math.min(el.scrollHeight, FIELD_MAX)}px`;
  }, [draft, voice.on]);
  // A question handed to the panel lands in the field with the caret, for them to send — never sent by itself.
  useEffect(() => {
    if (handed) field.current?.focus();
  }, [handed]);

  // ── the button: tap it and talk, tap it again to send (owner, 2026-12-08: "not supposed to be hold … tap") ──
  const onDial = () => {
    if (!voice.canTalk) return;
    if (voice.on) voice.send();
    else if (voice.start()) toEnd();
  };
  /** The corner's voice switch: off, the answers stay on the screen only, and what is being said stops now. */
  const toggleVoice = () => {
    const off = !muted;
    setMuted(off);
    if (off) voice.hush();
    else unlockVoice();
  };

  // The panel takes the focus as it slides out, so Esc and the keyboard work in it at once.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel && root.current && !root.current.contains(document.activeElement)) root.current.focus();
    // (once, as it opens)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** A JobFlex page it offers: in the panel, the page beside it goes there and the panel stays. */
  const go = panel
    ? (href: string) => (e: ReactMouseEvent<HTMLAnchorElement>) => {
        if (ownClick(e)) return;
        e.preventDefault();
        panel.go(href);
      }
    : undefined;

  const note = voice.note ?? (error ? { text: error, bad: true } : null);
  const turn = (t: BoardTask, fresh = false) => <Turn t={t} busy={answering !== null} onAnswer={onAnswer} onChange={toChange} onDrop={drop} onSay={say} go={go} said={fresh} />;

  // ── the conversations kept (owner, 2026-12-10: "the last five conversations are saved") ──
  /** A request out, a yes on its way or the microphone on: the conversation stays where it is until it is over. */
  const holding = state.busy || answering !== null || voice.on || board.tasks.some((t) => t.state === "working" || t.state === "next");
  const oldest = board.tasks[board.tasks.length - 1]?.asked ?? null;
  const convs: ThreadRow[] = feed?.conversations?.length ? feed.conversations : feed ? [{ id: "", title: oldest ?? "This conversation", at: new Date().toISOString(), current: true }] : [];
  /** To a conversation (or a new one): its words come in, drawn still, and the screen is at its newest line. */
  const toConversation = async (id: string) => {
    if (holding) return;
    if (id && !(await state.conversation(id))) return;
    setShownEarlier(HISTORY_PAGE);
    setAtOpen(null);
    setDraft("");
    setHint("ask");
    toEnd();
  };
  const wave = useRef<HTMLSpanElement>(null);
  useMicLevel(voice.on, wave);

  return (
    <>
    <div
      ref={root}
      className={panel ? "jf-opx opx-panel" : "jf-opx"}
      data-nest={panel ? "" : undefined}
      role={panel ? "dialog" : undefined}
      aria-modal={panel ? false : undefined}
      aria-label={panel ? "AI Operator" : undefined}
      tabIndex={panel ? -1 : undefined}
      onKeyDown={
        panel
          ? (e) => {
              // (a sheet that is open closes itself on Esc; a held button lets go of what it was recording)
              if (e.key !== "Escape" || sheet) return;
              e.stopPropagation();
              if (voice.on) voice.cancel();
              // (what is typed is not thrown away with the panel: the first Esc clears the field)
              else if (e.target === field.current && draft) setDraft("");
              else if (draft) field.current?.focus();
              else panel.close();
            }
          : undefined
      }
      data-opx-phase={voice.phase}
      data-opx-view={all ? "all" : "now"}
      data-opx-on={voice.on ? "" : undefined}
      data-opx-panel={panel ? "" : undefined}
    >
      <div className="opx-phone">
        <header className="opx-hd">
          {all ? (
            <button type="button" className="opx-ib" aria-label="Back to the Operator" onClick={toEnd} data-opx-back>
              <ArrowLeft aria-hidden />
            </button>
          ) : panel ? null : (
            <a className="opx-ib" href="/dashboard" aria-label="Back to JobFlex">
              <X aria-hidden />
            </a>
          )}
          <h1 className="opx-ttl">{all ? "Conversations" : "AI Operator"}</h1>
          {all ? null : (
            <button
              type="button"
              className="opx-ib"
              aria-label="Conversations"
              title="Conversations"
              onClick={() => {
                stick.current = false;
                setAll(true);
              }}
              data-opx-messages
            >
              <MessagesSquare aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="opx-ib"
            role="switch"
            aria-checked={!muted}
            aria-label="Spoken answers"
            title={muted ? "Voice is off — answers show here only" : "Voice is on — answers are spoken too"}
            onClick={toggleVoice}
            data-opx-mute
          >
            {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
          </button>
          {/* (not on the Conversations list: its name needs the room — the menu is one tap back) */}
          {all ? null : (
            <button type="button" className="opx-ib" aria-label="Menu" onClick={() => setSheet("menu")} data-opx-open="menu">
              <SlidersHorizontal aria-hidden />
            </button>
          )}
          {panel ? (
            <button type="button" className="opx-ib" aria-label="Close the AI Operator" title="Close" onClick={panel.close} data-opx-close>
              <X aria-hidden />
            </button>
          ) : null}
        </header>

        <main className="opx-body" ref={scroller} onScroll={onScroll}>
          {all ? (
            <div className="opx-thread" data-opx-thread="all">
              <button type="button" className="opx-newconv" onClick={() => void toConversation("new")} disabled={holding || !feed} data-opx-new>
                <Plus aria-hidden />
                New conversation
              </button>
              {convs.length ? (
                <ul className="opx-convs" aria-label="Conversations kept">
                  {convs.map((c) => (
                    <li key={c.id || "open"}>
                      <button
                        type="button"
                        className="opx-conv"
                        aria-current={c.current ? "true" : undefined}
                        disabled={holding && !c.current}
                        onClick={() => void toConversation(c.current ? "" : c.id)}
                        data-opx-conv={c.id}
                      >
                        <span className="opx-conv-t">{c.title}</span>
                        <span className="opx-conv-s">{c.current ? "Open now" : `${dayWord(c.at)} · ${clockOf(c.at)}`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="opx-none">Loading…</p>
              )}
              <p className="opx-convnote">The last {THREADS_KEPT} conversations are kept. Starting one more clears the one used longest ago.</p>
            </div>
          ) : (
            <div className="opx-thread" data-opx-thread="now" role="log" aria-label="Conversation" aria-busy={turns.some((t) => t.state === "working")}>
              {/* Nothing asked yet in this conversation: what the button is for, in a line (owner, 2026-12-08: "it's
                  supposed to be really short"). Not before it has loaded — an empty screen there was a conversation
                  that had not arrived yet (2026-12-10). */}
              {turns.length || talking ? null : feed ? (
                <div className="opx-hello" data-opx-hello>
                  <p className="opx-hello-t">Tap and ask</p>
                  <p className="opx-hello-s">Proposals, your calendar, clients, money — you&rsquo;ll hear it and see it here.</p>
                </div>
              ) : (
                <p className="opx-none" data-opx-loading>
                  Loading your conversation…
                </p>
              )}
              {earlier ? (
                <button type="button" className="opx-tbtn opx-earlier" onClick={() => setShownEarlier((n) => n + HISTORY_PAGE)}>
                  Earlier messages
                </button>
              ) : null}
              {/* (by place from the conversation's start, not by id: a request is "live" until the conversation has it,
                  and stays the same one) */}
              {turns.map((t, i) => {
                const day = i === 0 || dayWord(turns[i - 1].at) !== dayWord(t.at) ? dayWord(t.at) : null;
                return (
                  <div key={board.tasks.length - turns.length + i} className={atOpen?.has(t.id) ? "opx-was" : undefined}>
                    {day && (i > 0 || earlier || turns.length > 1) ? <p className="opx-day">{day}</p> : null}
                    {turn(t, i === turns.length - 1 && said !== null && t.asked?.trim() === said)}
                  </div>
                );
              })}
              {talking ? (
                <div className="opx-turn">
                  <p className={`opx-bub mine hearing${voice.words ? "" : " wait"}`} data-opx-hearing>
                    {/* (each word comes in softly as it is heard — owner, 2026-12-10: "it should appear more smoothly";
                        by place, so a word already there stays still) */}
                    {voice.words
                      ? voice.words.split(/(\s+)/).map((w, i) => (/^\s+$/.test(w) ? w : <span key={i} className="opx-w">{w}</span>))
                      : voice.phase === "listening"
                        ? "Listening…"
                        : "Writing it down…"}
                    {voice.phase === "listening" ? <i className="opx-caret" aria-hidden /> : null}
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </main>

        {note ? (
          <p className="opx-tell" role={note.bad ? "alert" : "status"} data-bad={note.bad ? "" : undefined} data-opx-note>
            <span>{note.text}</span>
            {voice.note ? (
              <button type="button" className="opx-ib plain" aria-label="Dismiss" onClick={voice.clearNote}>
                <X aria-hidden />
              </button>
            ) : null}
          </p>
        ) : null}

        {/* The foot: one field and one button (owner, 2026-12-09: "only text field … but send button there"). The
            button is the microphone while the field is empty — tap to talk, tap again to send (2026-12-08) — and Send
            once something is typed. Part of the screen, never over it: open at the newest line, one line while they
            scroll up to read. */}
        <footer className="opx-deck" data-opx-deck data-low={low && !focused && !draft && !voice.on ? "" : undefined}>
          <div className="opx-compose" data-on={voice.on ? "" : undefined}>
            {voice.on ? (
              <>
                <button type="button" className="opx-ib plain" aria-label="Cancel — send nothing" title="Cancel" onClick={voice.cancel} data-opx-stop>
                  <X aria-hidden />
                </button>
                <span className="opx-wave" ref={wave} aria-hidden>
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </>
            ) : (
              <textarea
                ref={field}
                className="opx-input"
                rows={1}
                value={draft}
                maxLength={1200}
                enterKeyHint="send"
                aria-label={shownHint === "change" ? "What should change" : "Ask the Operator"}
                placeholder={shownHint === "change" ? "What should change?" : "Ask anything…"}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                  setFocused(false);
                  if (!draft) setHint("ask");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendDraft();
                  }
                }}
                data-opx-box
              />
            )}
            {draft.trim() && !voice.on ? (
              <button key="send" type="button" className="opx-go" aria-label="Send" onClick={sendDraft} data-opx-send>
                <ArrowUp aria-hidden />
              </button>
            ) : (
              <button
                key="mic"
                type="button"
                className="opx-go"
                aria-label={!canTalk ? "No microphone here" : voice.on ? "Send" : "Tap to talk"}
                title={!canTalk ? "No microphone here" : voice.on ? "Tap to send" : "Tap to talk"}
                aria-pressed={voice.on}
                disabled={!canTalk}
                onClick={onDial}
                onContextMenu={(e) => e.preventDefault()}
                data-opx-mic
              >
                {voice.on ? <ArrowUp aria-hidden /> : <Mic aria-hidden />}
              </button>
            )}
          </div>
        </footer>

        {sheet === "menu" ? (
          <MenuSheet
            lang={lang}
            usage={feed?.usage ?? null}
            onClose={() => setSheet(null)}
            go={go}
            leave={panel?.close}
          />
        ) : null}
      </div>
    </div>
    {/* The page under the panel, a little darker and out of focus (owner, 2026-12-10); a click on it closes the panel.
        After the panel in the page, so `.jf-opx` still finds the panel first. */}
    {panel ? <div className="jf-opx opx-scrim" aria-hidden onClick={panel.close} data-opx-scrim /> : null}
    </>
  );
}

/** THE WAVE FOLLOWS THE VOICE (owner, 2026-12-10: "when I speak the line becomes longer, like other voices have"): the
 *  bars stand as tall as the microphone is loud (lib/micLevel, the meter that already listens), drawn
 *  through one CSS number every LEVEL_EVERY_MS — nothing re-renders. Where no level can be read, the bars keep their own slow wave. */
function useMicLevel(on: boolean, el: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = el.current;
    if (!on || !node) return;
    let lv = 0;
    // (a short timer, not animation frames: the bars' own 70ms easing fills between readings, and it keeps going
    // where a browser holds frames back)
    const timer = window.setInterval(() => {
      const now = micLevel();
      if (now === null) {
        node.removeAttribute("data-live");
        return;
      }
      // (speech reads about 0.02–0.2: a quiet voice already moves the bars, a loud one fills them)
      const target = Math.min(1, Math.sqrt(now * 9));
      lv += (target - lv) * (target > lv ? 0.5 : 0.18);
      node.style.setProperty("--lv", lv.toFixed(3));
      node.setAttribute("data-live", "");
    }, LEVEL_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      node.removeAttribute("data-live");
    };
  }, [on, el]);
}

// ── one request: their words, the card of what is being done, the Operator's words ──

type TurnProps = {
  t: BoardTask;
  busy: boolean;
  onAnswer: (id: string, yes: boolean, pin?: string) => void;
  onChange: () => void;
  onDrop: (id: string) => void;
  /** A request asked again (a failed one's Try again). */
  onSay: (text: string) => void;
  /** In the panel: a record opens on the page beside it (OperatorApp `go`). */
  go?: (href: string) => (e: ReactMouseEvent<HTMLAnchorElement>) => void;
  /** Their words were said to the button just now: the listening bubble turns into this one where it stands. */
  said?: boolean;
};

/** The card of what is being done, over time: on while it works, waits for an OK or didn't go; then it shows where it
 *  ended up for a moment and folds away (owner, 2026-12-09: "after the Checked … Done … it should animation it
 *  disappears"). A request answered further down folds at once; one that was over before it was drawn has none. */
function useFold(live: boolean, quick: boolean): "on" | "done" | "fold" | null {
  const [phase, setPhase] = useState<"on" | "done" | "fold" | null>(live ? "on" : null);
  if (live && phase !== "on") setPhase("on");
  else if (!live && phase === "on") setPhase(quick ? "fold" : "done");
  useEffect(() => {
    if (phase !== "done" && phase !== "fold") return;
    const id = window.setTimeout(() => setPhase(phase === "done" ? "fold" : null), phase === "done" ? DONE_HOLD_MS : FOLD_MS);
    return () => window.clearTimeout(id);
  }, [phase]);
  return phase;
}

// What the answer is about comes as small square cards under its words (owner, 2026-12-08: "this individual square
// where it shows the things I ask … a mini version card of it"), and each card is the way to its page. No line of
// "Open proposal ↗" links and no suggested next requests under an answer ("I don't want to see them … the respond
// buttons like send it or did they open it"); a change still waits for Do it / Change / Cancel, and a request that
// got no answer still offers Try again (a way back, not a next request).
function Turn({ t, busy, onAnswer, onChange, onDrop, onSay, go, said }: TurnProps) {
  const a = t.action;
  // (once said, always said: the bubble's colour settled once and does not come in again when a newer one is asked)
  const [wasSaid, setWasSaid] = useState(false);
  if (said && !wasSaid) setWasSaid(true);
  // The card stands over the words while it works on them, waits for an OK, or didn't go; an answer that needed
  // nothing (no look-up, no change) never had one.
  const live = !t.answered && (t.state === "working" || t.state === "next" || t.state === "needs" || t.state === "failed") && (a !== null || t.steps.length > 0 || t.state === "working" || t.state === "next");
  const fold = useFold(live, Boolean(t.answered));
  return (
    <div className="opx-turn" data-opx-turn data-state={t.state} data-answered={t.answered ? "" : undefined}>
      {t.asked ? <p className={`opx-bub mine${wasSaid ? " said" : ""}`}>{t.asked}</p> : null}
      {fold ? (
        <div className="opx-fold" data-fold={fold === "fold" ? "" : undefined} aria-hidden={fold === "fold" ? true : undefined}>
          <Job t={t} onDrop={onDrop} />
        </div>
      ) : null}
      {t.text ? (
        <p className={`opx-bub theirs${t.state === "failed" ? " bad" : ""}`} data-opx-answer>
          {t.text}
        </p>
      ) : null}
      {t.cards.length ? <Cards cards={t.cards} go={go} /> : null}
      {t.state === "needs" && t.waiting && a ? <Yes key={a.id} a={a} busy={busy} onAnswer={onAnswer} onChange={onChange} /> : null}
      {t.state === "failed" && t.next.length ? (
        <div className="opx-after">
          {t.next.map((n) => (
            <button key={n.label} type="button" className="opx-btn sm" onClick={() => onSay(n.say)} data-opx-retry>
              {n.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CardIcon({ kind }: { kind: CardKind }) {
  if (kind === "proposal") return <FileText aria-hidden />;
  if (kind === "client") return <User aria-hidden />;
  if (kind === "lead") return <UserPlus aria-hidden />;
  if (kind === "job") return <Hammer aria-hidden />;
  if (kind === "visit") return <CalendarClock aria-hidden />;
  if (kind === "worker") return <HardHat aria-hidden />;
  if (kind === "project") return <FolderKanban aria-hidden />;
  if (kind === "money") return <DollarSign aria-hidden />;
  if (kind === "reminder") return <Bell aria-hidden />;
  if (kind === "invoice") return <Receipt aria-hidden />;
  if (kind === "todo") return <ListChecks aria-hidden />;
  if (kind === "time") return <Clock aria-hidden />;
  return <Handshake aria-hidden />;
}

/** The records an answer is about, each a small square; money as one wide card of its figures. A card with a page
 *  is that page's link (in the panel it opens on the page beside it); one without is only what it says. */
function Cards({ cards, go }: { cards: readonly MiniCard[]; go?: (href: string) => (e: ReactMouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <ul className="opx-cards" aria-label="What this is about" data-opx-cards>
      {cards.map((c) => {
        const face = (
          <>
            <span className="opx-ch">
              <span className="opx-ck">
                <CardIcon kind={c.kind} />
                {CARD_WORD[c.kind]}
              </span>
              {c.status ? (
                <span className="opx-stamp" data-tone={c.tone ?? undefined}>
                  {c.status}
                </span>
              ) : null}
            </span>
            <strong className="opx-ct">{c.title}</strong>
            {c.sub ? <span className="opx-cs">{c.sub}</span> : null}
            {c.figures ? (
              <span className="opx-cfig">
                {c.figures.map((f) => (
                  <span key={f.k}>
                    <small>{f.k}</small>
                    <b>{f.v}</b>
                  </span>
                ))}
              </span>
            ) : (
              <span className="opx-cb">
                {c.amount ? (
                  <b className="opx-ca">
                    {c.amount}
                    {c.of ? <small> {c.of}</small> : null}
                  </b>
                ) : null}
                {c.foot ? <span className="opx-cf">{c.foot}</span> : null}
              </span>
            )}
          </>
        );
        return (
          <li key={cardKey(c)} className={c.figures ? "wide" : undefined}>
            {c.href ? (
              <a className="opx-card" href={c.href} target="_blank" rel="noopener noreferrer" onClick={go?.(c.href)} data-opx-card={c.kind}>
                {face}
              </a>
            ) : (
              <div className="opx-card" data-opx-card={c.kind}>
                {face}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the Operator is doing, as a card: the kind's icon, what it is, where it stands. */
function Job({ t, onDrop }: { t: BoardTask; onDrop: (id: string) => void }) {
  const title = jobTitle(t);
  const stamp = stampOf(t);
  const steps = buildSteps(t);
  const runs = t.state === "working" || (t.state === "needs" && !t.waiting);
  const facts = t.state === "needs" && t.action ? t.action.facts.slice(0, 6) : [];
  return (
    <article className="opx-job" data-state={t.state} data-runs={runs ? "" : undefined} data-kind={t.kind} data-opx-task={t.id}>
      <div className="opx-jh">
        <span className="opx-jk">
          <KindIcon kind={t.kind} />
        </span>
        <div className="opx-g">
          <h2 className="opx-jt">{title}</h2>
          {/* (the stamp alone — owner, 2026-12-09: "remove the word that appear besides the badge") */}
          <div className="opx-jr">
            <span className="opx-stamp" data-tone={stamp.tone}>
              {stamp.word}
            </span>
          </div>
        </div>
        {t.state === "next" ? (
          <button type="button" className="opx-ib plain" aria-label="Take it out of the line" onClick={() => onDrop(t.id)} data-opx-drop>
            <X aria-hidden />
          </button>
        ) : null}
      </div>
      {runs ? (
        <div className={`opx-meter${t.progress ? "" : " run"}`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={t.progress?.of ?? 100} aria-valuenow={t.progress ? t.progress.at : undefined}>
          <i style={t.progress ? { width: `${Math.round((t.progress.at / t.progress.of) * 100)}%` } : undefined} />
        </div>
      ) : null}
      {facts.length ? (
        <dl className="opx-facts">
          {facts.map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {steps.length ? (
        <ol className="opx-steps" data-opx-steps>
          {steps.map((s, i) => (
            <li key={`${s.label}:${i}`} className={s.st}>
              <Mark st={s.st} />
              <span>{s.label}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {steps.length && runs ? <p className="opx-note wf">You can close JobFlex. It keeps going, and your linked phone gets a text when it&apos;s ready.</p> : null}
    </article>
  );
}

/** A change read back and waiting for a yes: the PIN when it is money, and its three buttons. */
function Yes({ a, busy, onAnswer, onChange }: { a: FeedAction; busy: boolean; onAnswer: (id: string, yes: boolean, pin?: string) => void; onChange: () => void }) {
  const [pin, setPin] = useState("");
  const needPin = PIN_TOOLS.includes(a.tool);
  return (
    <div className="opx-yes" data-opx-need={a.id}>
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
        <button type="button" className="opx-btn pri" disabled={busy || (needPin && pin.length !== 4)} onClick={() => onAnswer(a.id, true, needPin ? pin : undefined)} data-opx-do>
          Do it
        </button>
        <button type="button" className="opx-btn" disabled={busy} onClick={onChange} data-opx-change>
          Change
        </button>
        <button type="button" className="opx-btn" disabled={busy} onClick={() => onAnswer(a.id, false)} data-opx-cancel>
          Cancel
        </button>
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

type MenuProps = {
  lang: string;
  usage: { used: number; limit: number | null } | null;
  onClose: () => void;
  /** In the panel: Settings opens on the page beside it, and "Back to JobFlex" is closing the panel. */
  go?: (href: string) => (e: ReactMouseEvent<HTMLAnchorElement>) => void;
  leave?: () => void;
};

function MenuSheet({ lang, usage, onClose, go, leave }: MenuProps) {
  // (the voice's on/off is the switch in the screen's corner — owner, 2026-12-08)
  return (
    <SheetFrame name="menu" title="AI Operator" onClose={onClose}>
      <div className="opx-frame">
        <a className="opx-set tap" href="/dashboard/settings" target="_blank" rel="noopener noreferrer" onClick={go?.("/dashboard/settings")}>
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
        {leave ? (
          <button type="button" className="opx-set tap" onClick={leave} data-opx-leave>
            <span className="opx-g opx-st">Close the Operator</span>
            <X aria-hidden />
          </button>
        ) : (
          <a className="opx-set tap" href="/dashboard">
            <span className="opx-g opx-st">Back to JobFlex</span>
            <ChevronRight aria-hidden />
          </a>
        )}
      </div>
      {usage ? (
        <div className="opx-frame">
          <div className="opx-set">
            <div className="opx-g">
              <p className="opx-st">{usage.limit === null ? `${usage.used} requests this cycle.` : `${usage.used} of ${usage.limit} requests used this cycle.`}</p>
              {usage.limit ? (
                <div className="opx-meter">
                  <i style={{ width: `${Math.round((Math.min(usage.used, usage.limit) / usage.limit) * 100)}%` }} />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <p className="opx-note">This screen is being tested by JobFlex admins.</p>
    </SheetFrame>
  );
}
