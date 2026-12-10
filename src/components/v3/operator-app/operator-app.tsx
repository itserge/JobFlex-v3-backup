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
//  · the deck: Type · the button · Messages. No live voice for now ("for now remove the live voice feature").
//
// ON A DESK IT ALSO SLIDES OUT (owner, 2026-12-08: "the way I want the AI operator appear on laptop is slide out like
// the AI helper, but on mobile it will be screen appearing on the website"): the same screen, given `panel`, is the
// panel that the sidebar row and the corner plate open (../assistant/assistant-panel) — the page they are on stays
// beside it, a record it offers opens THAT page there and the panel stays open, ✕ and Esc close it. It FLOATS OVER THE
// LEFT SIDE of the page (2026-12-09: "not supposed to squish the job flex, but it's supposed to like hover the left
// side"): nothing under it moves. Each opening is a visit: it opens empty, as the page does. A phone keeps the full
// screen (/operator).
//
// THE CONVERSATION, 2026-12-08 (the owner, after his first evening with it on a laptop): empty, it says in a line what
// the button is for ("Tap and ask"); the button is TAP to talk and TAP to send, not held; every answer is spoken as
// well as shown, a typed one's too, unless the speaker in the corner is off; and what an answer is about comes as
// small square cards under its words (lib/assistant/cards), each the way to its page — no "Open proposal ↗" links
// and no suggested next requests under it.
//
// Nothing here is a second Operator: the same conversation, engine, ears and voice as the sheet (../assistant) —
// read as a board (lib/assistant/board). No button stops a request half way: a request cannot be stopped, so none
// pretends to; one still waiting its turn can be taken out of the line.

import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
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
  Keyboard,
  List,
  ListChecks,
  MessageSquareText,
  Mic,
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
import "./operator-app.css";

type Sheet = null | "type" | "change" | "menu";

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
/** The conversation keeps to its newest line unless they scrolled this far up from it. */
const NEAR_END = 80;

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
/** One step in the card's words. */
function stepWords(label: string, done: boolean): string {
  if (isFind(label)) return done ? "Found it" : "Finding it";
  if (isChange(label)) return done ? "Got it ready" : "Getting it ready";
  return `${done ? "Checked" : "Checking"} ${inSentence(label)}`;
}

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
/** What a working card says it is doing right now, under its title (nothing, before it has begun on anything). */
function workingLine(t: BoardTask): string {
  if (t.progress) return t.progress.label;
  const now = t.steps.find((s) => !s.done) ?? t.steps[t.steps.length - 1];
  if (now) return stepWords(now.label, now.done);
  return t.chip === "Going out soon" ? "It goes out in a moment." : "";
}

export function OperatorApp({ panel }: { panel?: OperatorPanel } = {}) {
  const state = useAssistant();
  const { board, request, drop, answer, answering } = useOperatorBoard(state);
  const { feed, error, muted, setMuted, lang, load, warm } = state;
  const waiting = feed?.awaiting ?? null;
  /** Messages: everything asked, this visit and before it. */
  const [all, setAll] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  // A question handed to the panel to start with (a project card's ask chip, the Advisor's note): in the typing sheet,
  // for them to send — never sent by itself.
  const [handed, setHanded] = useState<{ text: string; at: number } | null>(null);
  const pre = panel?.prefill ?? null;
  if (pre && pre.at !== handed?.at) {
    setHanded(pre);
    setSheet("type");
  }
  const [shownEarlier, setShownEarlier] = useState(HISTORY_PAGE);
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    load();
    warm();
  }, [load, warm]);

  // ── this visit: the screen opens empty. What the conversation already held is Messages' — except what still waits for
  // their OK or is still being worked on, and whatever they asked before it had even loaded. ──
  const [asked, setAsked] = useState(0);
  const [opened, setOpened] = useState<{ past: ReadonlySet<string>; keep: ReadonlySet<string> } | null>(null);
  if (feed && !opened) {
    const keep = new Set<string>();
    let early = asked;
    for (const t of board.tasks) {
      const theirs = t.asked !== null && early > 0;
      if (theirs) early -= 1;
      if (theirs || t.state === "needs" || t.state === "working" || t.state === "next") keep.add(t.id);
    }
    // (every line's id, not only the requests': an answer whose question has since fallen off the feed is not news)
    setOpened({ past: new Set(feed.messages.map((m) => m.id)), keep });
  }
  const turns = (opened ? board.tasks.filter((t) => !opened.past.has(t.id) || opened.keep.has(t.id)) : board.tasks).slice().reverse();

  /** To the newest line of this visit's conversation. */
  const toEnd = () => {
    stick.current = true;
    setAll(false);
  };
  const ask = (text: string, opts?: AskOpts) => {
    toEnd();
    setAsked((n) => n + 1);
    return request(text, opts);
  };
  // A typed request: answered on the screen and out loud, as a spoken one is (unless the voice is off).
  const say = (text: string) => {
    setSheet(null);
    voice.ask(text);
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
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
  };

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
  const turn = (t: BoardTask) => <Turn t={t} busy={answering !== null} onAnswer={onAnswer} onChange={() => setSheet("change")} onDrop={drop} onSay={say} go={go} />;
  const history = board.tasks.slice(0, shownEarlier).reverse();

  return (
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
          <h1 className="opx-ttl">{all ? "Messages" : "AI Operator"}</h1>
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
          <button type="button" className="opx-ib" aria-label="Menu" onClick={() => setSheet("menu")} data-opx-open="menu">
            <SlidersHorizontal aria-hidden />
          </button>
          {panel ? (
            <button type="button" className="opx-ib" aria-label="Close the AI Operator" title="Close" onClick={panel.close} data-opx-close>
              <X aria-hidden />
            </button>
          ) : null}
        </header>

        <main className="opx-body" ref={scroller} onScroll={onScroll}>
          {all ? (
            <div className="opx-thread" data-opx-thread="all">
              {board.tasks.length > shownEarlier ? (
                <button type="button" className="opx-tbtn opx-earlier" onClick={() => setShownEarlier((n) => n + HISTORY_PAGE)}>
                  Earlier messages
                </button>
              ) : null}
              {history.map((t, i) => (
                <div className="opx-past" key={t.id}>
                  {i === 0 || dayWord(history[i - 1].at) !== dayWord(t.at) ? <p className="opx-day">{dayWord(t.at)}</p> : null}
                  <p className="opx-who">{clockOf(t.at)}</p>
                  {turn(t)}
                </div>
              ))}
              {history.length ? null : <p className="opx-none">{feed ? "No messages yet." : "Loading…"}</p>}
            </div>
          ) : (
            <div className="opx-thread" data-opx-thread="now" role="log" aria-label="Conversation" aria-busy={turns.some((t) => t.state === "working")}>
              {/* Nothing asked yet this visit: what the button is for, in a line (owner, 2026-12-08: "it's supposed to be
                  really short"). */}
              {turns.length || talking ? null : (
                <div className="opx-hello" data-opx-hello>
                  <p className="opx-hello-t">Tap and ask</p>
                  <p className="opx-hello-s">Proposals, your calendar, clients, money — you&rsquo;ll hear it and see it here.</p>
                </div>
              )}
              {/* (by place, not by id: a request is "live" until the conversation has it, and stays the same one) */}
              {turns.map((t, i) => (
                <div key={i}>{turn(t)}</div>
              ))}
              {talking ? (
                <div className="opx-turn">
                  <p className={`opx-bub mine hearing${voice.words ? "" : " wait"}`} data-opx-hearing>
                    {voice.words || (voice.phase === "listening" ? "Listening…" : "Writing it down…")}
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

        <footer className="opx-deck" data-opx-deck>
          {voice.on ? (
            <Hint label="Cancel" onClick={voice.cancel} name="cancel">
              <X aria-hidden />
            </Hint>
          ) : (
            <Hint label="Type" onClick={() => setSheet("type")} name="type">
              <Keyboard aria-hidden />
            </Hint>
          )}
          <div className="opx-mid">
            <button
              type="button"
              className="opx-dial"
              aria-label={voice.on ? "Send" : "Tap to talk"}
              aria-pressed={voice.on}
              disabled={!canTalk}
              onClick={onDial}
              onContextMenu={(e) => e.preventDefault()}
              data-opx-mic
            >
              {voice.on ? <ArrowUp aria-hidden /> : <Mic aria-hidden />}
            </button>
            <span>{!canTalk ? "No microphone here" : voice.on ? "Tap to send" : "Tap to talk"}</span>
          </div>
          <Hint
            label="Messages"
            pressed={all}
            onClick={() => {
              stick.current = true;
              setAll(!all);
            }}
            name="messages"
          >
            <List aria-hidden />
          </Hint>
        </footer>

        {sheet === "type" || sheet === "change" ? (
          <TypeSheet
            key={sheet === "type" ? (handed?.at ?? 0) : "change"}
            change={sheet === "change"}
            start={sheet === "type" ? (handed?.text ?? "") : ""}
            lang={lang}
            onClose={() => setSheet(null)}
            onSend={say}
          />
        ) : null}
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
  );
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
};

// What the answer is about comes as small square cards under its words (owner, 2026-12-08: "this individual square
// where it shows the things I ask … a mini version card of it"), and each card is the way to its page. No line of
// "Open proposal ↗" links and no suggested next requests under an answer ("I don't want to see them … the respond
// buttons like send it or did they open it"); a change still waits for Do it / Change / Cancel, and a request that
// got no answer still offers Try again (a way back, not a next request).
function Turn({ t, busy, onAnswer, onChange, onDrop, onSay, go }: TurnProps) {
  const a = t.action;
  // The card stands over the words for as long as it works on them. An answer that turned out to need nothing (no
  // look-up, no change) keeps only the words.
  const card = a !== null || t.steps.length > 0 || t.state === "working" || t.state === "next";
  return (
    <div className="opx-turn" data-opx-turn data-state={t.state}>
      {t.asked ? <p className="opx-bub mine">{t.asked}</p> : null}
      {card ? <Job t={t} onDrop={onDrop} /> : null}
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
  const line = runs && t.state === "working" && !steps.length ? workingLine(t) : "";
  const facts = t.state === "needs" && t.action ? t.action.facts.slice(0, 6) : [];
  return (
    <article className="opx-job" data-state={t.state} data-runs={runs ? "" : undefined} data-kind={t.kind} data-opx-task={t.id}>
      <div className="opx-jh">
        <span className="opx-jk">
          <KindIcon kind={t.kind} />
        </span>
        <div className="opx-g">
          <h2 className="opx-jt">{title}</h2>
          <div className="opx-jr">
            <span className="opx-stamp" data-tone={stamp.tone}>
              {stamp.word}
            </span>
            {line && line !== title ? (
              <span className="opx-js" data-opx-line>
                {line}
              </span>
            ) : null}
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

function Hint({ label, onClick, children, pressed, tone, name }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean; tone?: "rec"; name: string }) {
  return (
    <button type="button" className="opx-hint" aria-pressed={pressed} onClick={onClick} data-opx-hint={name}>
      <span className="opx-ib" data-tone={tone}>
        {children}
      </span>
      {label}
    </button>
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

function TypeSheet({ change, start, lang, onClose, onSend }: { change: boolean; start: string; lang: string; onClose: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useState(start);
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
