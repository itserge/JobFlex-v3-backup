"use client";
// THE OPERATOR ON A PHONE — THE BOARD (/operator on a handheld; platform admins only until the owner opens it).
//
// Owner, 2026-12-07, with two designs ("Your business, in motion." and "Spatial Command") and one answer to which —
// "Best of both": "here is the design how it's supposed to look like. Only for the mobile version, and this is the
// design that will go later into the App Store. And this is multifunction at the same time. So check and make it
// smart … make sure it works super fast. And wow effect."
//
// What is on it, and whose idea each part is:
//  · THE TASK BOARD (the first design): every request a card — running with its bar, complete with what to open,
//    waiting for him with "Review & confirm" — under one count line; the big microphone, "Tap to speak · Add another
//    task anytime"; four pages, Voice · Tasks · Results · Activity.
//  · THE REVIEW SHEET and the SWIPE BETWEEN PAGES (the second design): a change is read in full on a sheet before it
//    is confirmed, with Change and Later beside Confirm; the pages follow the finger.
//  · SEVERAL REQUESTS AT ONCE: a request goes out the moment it is asked, beside the ones still being answered
//    (./use-operator-many, lib/assistant/many). One that leans on a request still out waits for it, as "Next".
//
// What it is NOT: a second Operator. The same conversation, engine, ears and voice as the conversation screen a desk
// has (./operator-app) and as the panel and the sheet (../assistant) — read as a board (lib/assistant/board).
// Nothing on it pretends: no pause button (a request cannot be paused), a percentage only where the work has real
// steps (a build), a moving bar where it has none (a look-up).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  AlarmClock,
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChartNoAxesColumn,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDollarSign,
  Clock,
  Ellipsis,
  FileCheck2,
  FolderKanban,
  HardHat,
  Keyboard,
  Layers,
  MessageSquareText,
  Mic,
  RotateCw,
  Send,
  Sparkles,
  Store,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { useAssistant } from "@/components/v3/assistant/use-assistant";
import { forgetClips } from "@/components/v3/assistant/ack";
import { unlockVoice } from "@/components/v3/deck-voice/use-deck-speech";
import { keepVoice, serverBuildSeen } from "@/components/v3/assistant/wire";
import { VOICES, VOICE_WORDS, type DeskVoice } from "@/lib/aiDesk/shared";
import { CLASSIC_HREF } from "@/components/v3/assistant/events";
import { APPROVAL_TTL_MS, BUILD_STEPS, PIN_TOOLS, SEND_TOOLS, SPEECH_LANGS, TOOL_LABEL, isBuild, type FeedAction } from "@/lib/assistant/shared";
import { CALLING_CHIP, TRY_SAYING, buildingNow, cardText, firstLine, isAnswerLine, spokenResult, tookWords, type BoardKind, type BoardMade, type BoardTask } from "@/lib/assistant/board";
import { useOperatorMany } from "./use-operator-many";
import { useBoardVoice } from "./use-board-voice";
import { BuildShow } from "./build-show";
import "./operator-board.css";

const PAGES = ["voice", "tasks", "results", "activity"] as const;
/** What a voice says when it is tried by ear (the menu). */
const VOICE_SAMPLE = "Hi, I'm your Operator. This is how I sound. What can I do for you?";
type Page = (typeof PAGES)[number];
type Sheet = null | { kind: "type" } | { kind: "menu" } | { kind: "task"; uid: string } | { kind: "review"; uid: string };
/** What a card's colours say: running, next in line, needs him, complete, didn't go. */
type Tone = "run" | "next" | "need" | "done" | "bad";

const toneOf = (t: BoardTask): Tone => (t.state === "working" ? "run" : t.state === "next" ? "next" : t.state === "needs" ? "need" : t.state === "failed" ? "bad" : "done");

function KindIcon({ kind, needs }: { kind: BoardKind; needs?: boolean }) {
  // A change waiting to go out is the paper plane of the design, whatever it is about.
  if (needs) return <Send aria-hidden />;
  if (kind === "proposal") return <FileCheck2 aria-hidden />;
  if (kind === "schedule") return <CalendarDays aria-hidden />;
  if (kind === "money") return <CircleDollarSign aria-hidden />;
  if (kind === "people") return <Users aria-hidden />;
  if (kind === "project") return <FolderKanban aria-hidden />;
  if (kind === "crew") return <HardHat aria-hidden />;
  if (kind === "build") return <Layers aria-hidden />;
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

/** Nothing to listen to: the answer only differs between the server's page and the browser's. */
const noSubscribe = () => () => {};

/** How far a card's work is, as a number — only where the work has real steps (a build). */
function percentOf(t: BoardTask): number | null {
  if (!t.progress) return null;
  return Math.max(4, Math.min(100, Math.round((t.progress.at / t.progress.of) * 100)));
}

/** What a running card says it is doing right now. */
/** A finished card's one word: "Sent" for what went out to somebody (the owner, 2026-12-08: "just confirm it's been
 *  sent"), "Completed" for everything else. Only when the change's OWN words say it was sent: a text that found no
 *  number to go from ends "done" too, and says "No text went out" — never "Sent" over that. */
// (2026-12-08: a desk call that was placed and has not reported yet is "Calling", never "Completed"; 2026-12-09: a
//  reminder, or a call or a message set for its own time, is "Set" until it goes — lib/assistant/later)
const doneWord = (t: BoardTask) => (t.chip === CALLING_CHIP ? "Calling" : t.chip === "Set" ? "Set" : t.action && t.action.status === "DONE" && SEND_TOOLS.includes(t.action.tool) && /^sent\b/i.test((t.text ?? "").trim()) ? "Sent" : "Completed");

function doingWords(t: BoardTask): string {
  if (t.state === "needs") return "On it";
  if (t.progress) return t.progress.label;
  const now = t.steps.find((s) => !s.done) ?? t.steps[t.steps.length - 1];
  if (!now) return t.chip === "Going out soon" ? "Going out in a moment" : t.text ? "Writing the answer" : "Thinking";
  const label = /^[A-Z][a-z']/.test(now.label) ? now.label.charAt(0).toLowerCase() + now.label.slice(1) : now.label;
  if (label.toLowerCase() === "find") return now.done ? "Found it" : "Finding it";
  // (a send said outright is done in its own request — lib/assistant/direct: the card says so while the email goes)
  if (label.toLowerCase() === "sending it") return now.done ? "Sent" : "Sending it";
  return `${now.done ? "Checked" : "Checking"} ${label}`;
}

/** WHAT IT IS DOING, STEP BY STEP (2026-12-07, the owner: "it doesn't show what it's doing … when you're thinking it
 *  just makes something agentic"): a running card's trail — a build's own steps with the one it is on (real steps: the
 *  Deck Studio, the rate book, priced, saved), else the look-ups and changes of this request as they start and end. */
function trailOf(t: BoardTask): { key: string; label: string; st: "done" | "now" | "todo" }[] {
  const p = t.progress;
  const names = p?.names ?? [];
  // (what it looked up on the way to the build stays in the trail, done, before the build's own steps)
  const before = t.steps.map((s) => ({ label: s.label, st: s.done || p ? ("done" as const) : ("now" as const) }));
  // (a build that has only begun is on its first step)
  const on = p ? Math.max(0, p.at - 1) : 0;
  const all = !p || !names.length ? before : [...before, ...names.map((label, i) => ({ label, st: i < on ? ("done" as const) : i === on ? ("now" as const) : ("todo" as const) }))];
  // Each step keeps ONE chip from "to come" to "done" — by its name, and which of that name it is — so a chip rises
  // once and then only changes its look; keyed by its place it would rise again at every step.
  const nth = new Map<string, number>();
  return all.map((x) => {
    const n = (nth.get(x.label) ?? 0) + 1;
    nth.set(x.label, n);
    return { ...x, key: `${x.label}#${n}` };
  });
}

/** The few steps a card has room for: up to the one it is on, and the one after. */
function trailWindow<T extends { st: "done" | "now" | "todo" }>(all: T[]): T[] {
  const at = all.findIndex((x) => x.st !== "done");
  const end = at < 0 ? all.length : Math.min(all.length, at + 2);
  return all.slice(Math.max(0, end - 4), end);
}

/** A sum of money as a number ("$9,840.50" → 9840.5); NaN when it is not one. */
const moneyNum = (s: string | null | undefined) => (s ? Number(s.replace(/[^0-9.]/g, "")) : NaN);

/** The board's own order: what needs him first, then what didn't go, what is running, what waits its turn, what is
 *  complete — the newest first within each. */
const ORDER: Record<Tone, number> = { need: 0, bad: 1, run: 2, next: 3, done: 4 };

/** A touch of the motor where the phone has one (Android): a request went, a card landed. Never an error to lack it. */
function buzz(ms: number) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* no motor here */
  }
}

// ── cards put away (2026-12-07; owner: "make slide cards to move away, make smart agentic wow") ──
// A finished card slid off the Tasks page is only put away, on this device: its answer stays on Results and its change
// on Activity, and nothing is deleted or undone. Kept by the request's own id for two days (only today's finished
// cards are on the page at all).
const AWAY_KEY = "jf-opb-away";
const AWAY_KEEP_MS = 2 * 24 * 3_600_000;
function readAway(): Map<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(AWAY_KEY) ?? "[]") as unknown;
    const now = Date.now();
    const out = new Map<string, number>();
    if (Array.isArray(raw)) for (const r of raw) if (Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "number" && now - r[1] < AWAY_KEEP_MS) out.set(r[0], r[1]);
    return out;
  } catch {
    return new Map();
  }
}
function writeAway(m: ReadonlyMap<string, number>) {
  try {
    window.localStorage.setItem(AWAY_KEY, JSON.stringify([...m].slice(-300)));
  } catch {
    /* private mode: put away for this visit only */
  }
}
/** A card that may leave the Tasks page on a slide: one that is over. (One still working, or waiting for a yes,
 *  moves with the finger and comes back — a request cannot be paused or lost by a gesture.) */
const canPutAway = (t: BoardTask) => t.state === "done" || t.state === "failed" || t.state === "next";

/** How long the board is at rest before it opens itself again on the newer version of the app. */
const UPDATE_AT_REST_MS = 8000;
const UPDATED_KEY = "jf-opb-updated";

/** `build`: the version of the app this page came from (the server's name for it; null on a stand). */
export function OperatorBoard({ build = null }: { build?: string | null }) {
  const state = useAssistant();
  const many = useOperatorMany(state, build);
  const { board, request, drop, answer, answering } = many;
  const { feed, error, muted, setMuted, lang, load, warm, tasks: changes, loadTasks } = state;
  const [page, setPage] = useState<Page>("tasks");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [toast, setToast] = useState<{ uid: string | null; text: string; bad: boolean; undo?: string[] } | null>(null);
  // SHOWN BY ITSELF (2026-12-07, the owner: "I would command with voice and everything pops up instantly"): what was
  // just built, changed or asked to be opened stands first on the Tasks page, large — its drawing drawn on, its price
  // counted up, what was done, what to do next — until the next request goes out. Not a sheet over the page: the
  // microphone stays where it is, so the next thing can be said at once.
  const [spot, setSpot] = useState<string | null>(null);
  // Cards put away on this device (read once the page is awake in the browser; the server's page has none).
  const [away, setAway] = useState<ReadonlyMap<string, number>>(() => new Map());
  useEffect(() => {
    const id = setTimeout(() => setAway(readAway()), 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    load();
    warm();
  }, [load, warm]);

  // A yes, a no, a number or "the second one" is nobody's card (lib/assistant/board isAnswerLine): what the Operator
  // says back to it is told on a toast — or, typed, it would be told nowhere.
  const afterChange = Boolean(board.tasks[0]?.action);
  const send = (text: string, opts?: Parameters<typeof request>[1]) => {
    buzz(8);
    // (the card that was shown large steps back: the one now being worked on is the news)
    setSpot(null);
    const reply = request(text, opts);
    if (isAnswerLine(text, afterChange)) {
      void reply.then((r) => {
        if (r) setToast({ uid: null, text: firstLine(cardText(r), 160), bad: false });
      });
    }
    return reply;
  };
  const ask = (text: string, about?: string | null) => send(text, about ? { about } : undefined);
  const say = (text: string) => {
    setSheet(null);
    setPage("tasks");
    void ask(text);
  };

  const needing = board.tasks.filter((t) => t.state === "needs" && t.waiting && t.action);
  const voice = useBoardVoice({
    state,
    request: (text, opts) => {
      setPage((p) => (p === "voice" ? p : "tasks"));
      return send(text, opts);
    },
    // What the voice follows up on (lib/assistant/board afterSaid): the builds still being made, what waits for a yes.
    watch: () => ({ building: buildingNow(board.tasks), needs: needing.length }),
    cancelOnly: () => {
      const only = needing.length === 1 ? needing[0].action : null;
      if (only) void answer(only.id, false);
      return needing.length <= 1;
    },
  });

  // ITS VOICE, picked by ear (the menu): a tap keeps that voice and says a line in it. The sounds made ahead were
  // the voice before's, so they are let go. (`undefined` = as the server last said.)
  const [sayPick, setSayPick] = useState<string | null | undefined>(undefined);
  const [trying, setTrying] = useState<string | null>(null);
  const saidIn = sayPick === undefined ? (feed?.say ?? null) : sayPick;
  const pickVoice = (v: DeskVoice) => {
    // Inside the touch itself: an iPhone lets a page make sound only from there.
    unlockVoice();
    setSayPick(v);
    setTrying(v);
    void keepVoice(v)
      .then(() => {
        forgetClips();
        voice.preview(VOICE_SAMPLE);
      })
      .catch(() => {
        setSayPick(undefined);
        setToast({ uid: null, text: "That voice could not be kept. Try again.", bad: true });
      })
      .finally(() => setTrying(null));
  };

  // Whether this browser can hear is known only once the page is awake in it: until then the button is drawn as it
  // will be for nearly everyone, so the page as the server sends it never says "No microphone" and then takes it back.
  const awake = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const canTalk = !awake || voice.canTalk;

  // ── what is on the Tasks page: today's work, and whatever is not over ──
  const today = new Date().toDateString();
  const cards = useMemo(() => {
    const live = board.tasks.filter((t) => {
      if (t.state === "off") return false;
      // (put away by a slide: only what is over — a card that needs them or is working again is back on the page)
      if (away.has(t.id) && (t.state === "done" || t.state === "failed")) return false;
      if (t.state === "done" || t.state === "failed") return new Date(t.at).toDateString() === today;
      return true;
    });
    // (a stable sort: the newest first within each group, as the board gives them)
    const sorted = live.map((t, i) => ({ t, i })).sort((a, b) => ORDER[toneOf(a.t)] - ORDER[toneOf(b.t)] || a.i - b.i).map((x) => x.t);
    // (what just landed and is shown large stands first, whatever its group)
    const at = spot ? sorted.findIndex((t) => t.uid === spot) : -1;
    return at > 0 ? [sorted[at], ...sorted.slice(0, at), ...sorted.slice(at + 1)] : sorted;
  }, [board.tasks, today, away, spot]);
  const finished = cards.filter((t) => t.state === "done" || t.state === "failed");
  /** Put cards away (a slide, or "Clear finished"): one in line leaves the line, as its own button does; one that
   *  is over leaves the page — and can be brought back from the toast. */
  const putAway = (list: readonly BoardTask[]) => {
    const ids: string[] = [];
    for (const t of list) {
      if (t.state === "next") drop(t.id);
      else if (t.state === "done" || t.state === "failed") {
        // (a request that never left this page has no line in the conversation: it is simply let go)
        if (t.state === "failed") drop(t.id);
        ids.push(t.id);
      }
    }
    if (!ids.length) return;
    buzz(10);
    setAway((m) => {
      const next = new Map(m);
      const now = Date.now();
      for (const id of ids) next.set(id, now);
      writeAway(next);
      return next;
    });
    setToast({ uid: null, text: ids.length === 1 ? "Cleared from the board. It is still on Results." : `Cleared ${ids.length} from the board. They are still on Results.`, bad: false, undo: ids });
  };
  const bringBack = (ids: readonly string[]) =>
    setAway((m) => {
      const next = new Map(m);
      for (const id of ids) next.delete(id);
      writeAway(next);
      return next;
    });
  const [sweep, setSweep] = useState(false);
  const finishedRef = useRef(finished);
  const putAwayRef = useRef(putAway);
  useEffect(() => {
    finishedRef.current = finished;
    putAwayRef.current = putAway;
  });
  useEffect(() => {
    if (!sweep) return;
    // (the cards slide off in turn — ./operator-board.css [data-sweep] — and are put away when the last has gone)
    const n = finishedRef.current.length;
    const id = setTimeout(() => {
      putAwayRef.current(finishedRef.current);
      setSweep(false);
    }, Math.min(900, 260 + n * 70));
    return () => clearTimeout(id);
  }, [sweep]);
  const results = useMemo(() => board.tasks.filter((t) => t.state === "done"), [board.tasks]);
  // (what is on Results and not on this page: yesterday's, and what was put away)
  const earlier = results.length - cards.filter((t) => t.state === "done").length;
  const running = board.counts.working;

  // ── a card that landed while it was out of sight: said on a toast ──
  const seen = useRef<Map<string, string> | null>(null);
  const sheetRef = useRef(sheet);
  const pageRef = useRef(page);
  useEffect(() => {
    sheetRef.current = sheet;
    pageRef.current = page;
  });
  useEffect(() => {
    const now = new Map(board.tasks.map((t) => [t.uid, t.state] as const));
    const before = seen.current;
    seen.current = now;
    // (the first reading of the conversation is not news)
    if (!before || !feed) return;
    for (const t of board.tasks) {
      const was = before.get(t.uid);
      if (was !== "working" && was !== "next") continue;
      if (t.state !== "done" && t.state !== "needs" && t.state !== "failed") continue;
      buzz(t.state === "failed" ? 30 : 14);
      const open = sheetRef.current;
      // Something built, changed or opened: shown large, by itself, on the Tasks page (nothing is opened over a sheet
      // they are reading — the toast tells them, as before).
      if (t.pop && open === null) {
        setSpot(t.uid);
        setPage("tasks");
        continue;
      }
      const hidden = pageRef.current !== "tasks" || (open !== null && !("uid" in open && open.uid === t.uid));
      if (hidden) setToast({ uid: t.uid, text: `${t.state === "needs" ? "Needs you" : t.state === "failed" ? "Didn't go" : "Complete"} · ${t.title}`, bad: t.state === "failed" });
    }
  }, [board.tasks, feed]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5200);
    return () => clearTimeout(id);
  }, [toast]);
  // The card shown large is brought to the top of the page it stands on — by where it STANDS in the page (its place
  // in the layout), not where it is drawn at that instant: it lands with a rise and a little growth, and a scroll
  // aimed at the card in mid-landing stops short of its title.
  useEffect(() => {
    if (!spot) return;
    const id = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-opb-task="${CSS.escape(spot)}"]`);
      const pane = el?.closest<HTMLElement>(".opb-page");
      if (!el || !pane) return;
      const down = (n: HTMLElement | null) => {
        let y = 0;
        for (let x = n; x; x = x.offsetParent as HTMLElement | null) y += x.offsetTop;
        return y;
      };
      pane.scrollTo({ top: Math.max(0, down(el) - down(pane) - 8), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [spot]);

  // A build that landed is said aloud, in its turn (the voice stays quiet while they talk, and when it is off).
  const { landed } = many;
  const tellRef = useRef(voice.tell);
  useEffect(() => {
    tellRef.current = voice.tell;
  });
  useEffect(() => {
    // (a build's result is said as its price and what was done — board spokenResult — never the whole answer)
    if (landed) tellRef.current(firstLine(spokenResult(landed.text), 260));
  }, [landed]);

  // The Activity page: the changes of the last week, read when it is opened and again as the conversation moves.
  const feedAt = feed?.at ?? 0;
  useEffect(() => {
    if (page === "activity") loadTasks();
  }, [page, feedAt, loadTasks]);

  // ── the pages: side by side, following the finger ──
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; on: boolean; w: number; id: number } | null>(null);
  const [pull, setPull] = useState(0);
  const at = PAGES.indexOf(page);
  const onTrackDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, on: false, w: track.current?.clientWidth ?? 1, id: e.pointerId };
  };
  const onTrackMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (!d.on) {
      // Up and down is the page's own scroll: this gesture is not ours.
      if (Math.abs(my) > 12 && Math.abs(my) >= Math.abs(mx)) {
        drag.current = null;
        return;
      }
      if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.4) return;
      d.on = true;
      try {
        track.current?.setPointerCapture(e.pointerId);
      } catch {
        /* fine */
      }
    }
    // Past the first and the last page it gives a little, and no more.
    const edge = (at === 0 && mx > 0) || (at === PAGES.length - 1 && mx < 0);
    setPull(edge ? mx * 0.25 : mx);
  };
  const onTrackUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.on) return;
    const mx = e.clientX - d.x;
    setPull(0);
    if (Math.abs(mx) < Math.min(90, d.w * 0.2)) return;
    const to = Math.max(0, Math.min(PAGES.length - 1, at + (mx < 0 ? 1 : -1)));
    setPage(PAGES[to]);
  };
  // The finger was taken from us (the system's own gesture, a call coming in): the page goes back to where it was —
  // it never rests between two pages.
  const onTrackLost = () => {
    if (!drag.current) return;
    drag.current = null;
    setPull(0);
  };

  // ── the microphone ──
  const mic = useRef<HTMLButtonElement>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const onMicDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !voice.canTalk) return;
    try {
      mic.current?.setPointerCapture(e.pointerId);
    } catch {
      /* fine */
    }
    downAt.current = { x: e.clientX, y: e.clientY };
    voice.press();
  };
  const onMicMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = downAt.current;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 70) return;
    downAt.current = null;
    voice.slideOff();
  };
  const onMicUp = () => {
    if (!downAt.current) return;
    downAt.current = null;
    voice.release();
  };

  // A NEWER VERSION OF THE APP IS LIVE (2026-12-08, lib/assistant/tap): this screen is a home-screen app that stays
  // open for days, so it would go on running the version it was opened with. Told by the server's own answers
  // (use-operator-many `stale`), it opens itself again — only when nothing is going on: no sheet, nothing being said
  // or heard, nothing being worked on — and once for a version, so a page that cannot be brought up never spins.
  const atRest = !sheet && voice.phase === "off" && !running && !answering.size;
  useEffect(() => {
    if (!many.stale || !atRest) return;
    const id = setTimeout(() => {
      const to = serverBuildSeen();
      try {
        if (!to || sessionStorage.getItem(UPDATED_KEY) === to) return;
        sessionStorage.setItem(UPDATED_KEY, to);
      } catch {
        return;
      }
      window.location.reload();
    }, UPDATE_AT_REST_MS);
    return () => clearTimeout(id);
  }, [many.stale, atRest]);

  const note = voice.note ?? (many.error ? { text: many.error, bad: true } : error ? { text: error, bad: true } : null);
  const clearNote = () => {
    voice.clearNote();
    many.clearError();
  };
  const listening = voice.phase === "listening";
  const status = listening ? "Listening" : voice.phase === "writing" ? "Got it" : running ? `${running} working` : voice.phase === "speaking" ? "Speaking" : "Ready";
  const micTitle = !canTalk ? "No microphone here" : listening ? (voice.how === "hold" ? "Let go to send" : voice.followUp ? "Your turn…" : "Listening…") : voice.phase === "writing" ? "Writing it down…" : voice.phase === "speaking" ? "Tap to quiet" : "Tap to speak";
  // (what it hears is shown where the eyes already are — under the microphone — on whichever page they are)
  const micSub = !canTalk ? "Type your request instead" : listening ? (voice.words ? `“${voice.words}”` : voice.how === "hold" ? "Slide off to cancel" : voice.followUp ? "I'm listening · say it, or just leave it" : "Tap again to send") : running ? `${running} running · add another anytime` : "Add another task anytime";

  const open = (t: BoardTask) => setSheet(t.state === "needs" && t.waiting ? { kind: "review", uid: t.uid } : { kind: "task", uid: t.uid });
  const shownTask = sheet && "uid" in sheet ? (board.tasks.find((t) => t.uid === sheet.uid) ?? null) : null;
  const last = board.tasks.find((t) => t.asked && (t.text || t.state === "working")) ?? null;

  return (
    <div className="jf-opb" data-opb-phase={voice.phase} data-opb-page={page} data-opb-voiced={voice.voiced ? "" : undefined} data-opb-follow={voice.followUp ? "" : undefined}>
      <div className="opb-phone">
        <div className="opb-sky" aria-hidden>
          <i />
          <i />
          <i />
          <b />
        </div>

        <header className="opb-hd">
          <a className="opb-brand" href="/dashboard" aria-label="Back to JobFlex">
            <svg viewBox="0 0 40 34" aria-hidden className="opb-mark">
              <defs>
                <linearGradient id="opb-mark-a" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="var(--opb-cyan)" />
                  <stop offset="1" stopColor="var(--opb-violet)" />
                </linearGradient>
              </defs>
              <path d="M10 2h28l-5 9H15z" fill="url(#opb-mark-a)" />
              <path d="M7 13h22l-5 9H4z" fill="url(#opb-mark-a)" opacity=".82" />
              <path d="M3 24h11l-6 9H0z" fill="url(#opb-mark-a)" opacity=".62" />
            </svg>
            <span className="opb-brand-t">
              <b>JobFlex</b>
              <small>AI Operator</small>
            </span>
          </a>
          <span className="opb-ready" data-on={listening ? "hear" : running ? "work" : voice.phase === "speaking" ? "talk" : "rest"} role="status" data-opb-status>
            <i aria-hidden />
            {status}
          </span>
          <button type="button" className="opb-biz" aria-label="My business" onClick={() => setSheet({ kind: "menu" })} data-opb-open="menu">
            <Store aria-hidden />
            <span>My business</span>
          </button>
        </header>

        <div className="opb-pages">
          <div className="opb-track" ref={track} data-drag={pull ? "" : undefined} style={{ transform: `translate3d(calc(${-at * 100}% + ${pull}px), 0, 0)` }} onPointerDown={onTrackDown} onPointerMove={onTrackMove} onPointerUp={onTrackUp} onPointerCancel={onTrackLost} onLostPointerCapture={onTrackLost}>
            {/* ── Voice ── */}
            <section className="opb-page" aria-label="Voice" aria-hidden={page !== "voice"} inert={page !== "voice"} data-opb-pane="voice">
              <p className="opb-eye">Voice</p>
              <h1 className="opb-h1">
                At your <em>command.</em>
              </h1>
              {listening || voice.phase === "writing" ? (
                <p className={`opb-hear${voice.words ? "" : " wait"}`} data-opb-hearing>
                  {voice.words || (listening ? "Listening…" : "Writing it down…")}
                  {listening ? <i aria-hidden /> : null}
                </p>
              ) : last ? (
                <div className="opb-talk" data-opb-talk>
                  <p className="mine">{last.asked}</p>
                  <button type="button" className="theirs" onClick={() => open(last)} data-tone={toneOf(last)}>
                    {last.text ? firstLine(last.text, 260) : `${doingWords(last)}…`}
                    {last.state === "needs" && last.waiting ? <small>Needs your OK · tap to review</small> : null}
                  </button>
                </div>
              ) : (
                <div className="opb-glass opb-hero">
                  <h2>Speak. It handles the rest.</h2>
                  <p>Ask for a proposal, the schedule, who owes you money, or tell it to build an estimate. You can start another request while it works.</p>
                </div>
              )}
              <p className="opb-sub">Try saying</p>
              <div className="opb-rows">
                {TRY_SAYING.map((s) => (
                  <button key={s} type="button" className="opb-row" onClick={() => say(s)} data-opb-try>
                    <span className="opb-row-i">
                      <AudioLines aria-hidden />
                    </span>
                    <span className="opb-row-g">
                      <b>{s}</b>
                    </span>
                    <ChevronRight aria-hidden className="opb-row-a" />
                  </button>
                ))}
              </div>
            </section>

            {/* ── Tasks ── */}
            <section className="opb-page" aria-label="Tasks" aria-hidden={page !== "tasks"} inert={page !== "tasks"} data-opb-pane="tasks">
              <h1 className="opb-h1 big">
                Your business, <em>in motion.</em>
              </h1>
              <CountPill counts={board.counts} loaded={feed !== null} />
              <div className="opb-cards" role="list" aria-busy={running > 0} data-sweep={sweep ? "" : undefined} data-opb-cards>
                {cards.map((t) => (
                  <Slide key={t.uid} can={canPutAway(t)} word={t.state === "next" ? "Take out" : "Clear"} stay={t.state === "needs" ? "Needs your OK" : "Still working"} onAway={() => putAway([t])}>
                    <Card t={t} spot={t.uid === spot} onOpen={() => open(t)} onDrop={() => drop(t.id)} onAway={() => putAway([t])} onSay={say} onRetry={() => {
                      if (!t.asked) return;
                      drop(t.id);
                      void ask(t.asked);
                    }} />
                  </Slide>
                ))}
              </div>
              {finished.length >= 1 ? (
                // The board tidies itself on one touch: everything that is over slides off, one after the other.
                // (From the first finished card, 2026-12-07 — the owner: "the old cards, I cannot delete it": the
                // button used to wait for two, and the slide had nothing on the screen that said it was there.)
                <button type="button" className="opb-tidy" onClick={() => setSweep(true)} disabled={sweep} data-opb-tidy>
                  <CheckCheck aria-hidden />
                  {finished.length >= 2 ? <>Clear {finished.length} finished</> : "Clear the finished card"}
                </button>
              ) : null}
              {finished.length >= 1 && !away.size ? (
                <p className="opb-hint" data-opb-hint>
                  Tip: tap the <X aria-hidden /> on a card, or slide the card sideways, to clear it. It stays on Results.
                </p>
              ) : null}
              {feed && !cards.length ? (
                <div className="opb-empty" data-opb-empty>
                  <p>Nothing running. Tap the microphone and say what you need — or start with one of these:</p>
                  <div className="opb-chips">
                    {TRY_SAYING.slice(0, 3).map((s) => (
                      <button key={s} type="button" className="opb-chip" onClick={() => say(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {earlier > 0 ? (
                <button type="button" className="opb-more" onClick={() => setPage("results")}>
                  {earlier} earlier {earlier === 1 ? "result" : "results"}
                  <ChevronRight aria-hidden />
                </button>
              ) : null}
            </section>

            {/* ── Results ── */}
            <section className="opb-page" aria-label="Results" aria-hidden={page !== "results"} inert={page !== "results"} data-opb-pane="results">
              <p className="opb-eye">Results</p>
              <h1 className="opb-h1">
                What came <em>back.</em>
              </h1>
              <div className="opb-rows">
                {results.map((t, i) => (
                  <div key={t.uid} className="opb-day-g">
                    {i === 0 || dayWord(results[i - 1].at) !== dayWord(t.at) ? <p className="opb-sub">{dayWord(t.at)}</p> : null}
                    <button type="button" className="opb-row" data-tone="done" onClick={() => open(t)} data-opb-result>
                      <span className="opb-row-i">
                        <KindIcon kind={t.kind} />
                      </span>
                      <span className="opb-row-g">
                        <b>{t.title}</b>
                        {t.line ? <small>{t.line}</small> : null}
                      </span>
                      <span className="opb-row-t">{clockOf(t.at)}</span>
                    </button>
                  </div>
                ))}
              </div>
              {results.length ? null : <p className="opb-none">{feed ? "Your completed results will show here." : "Loading…"}</p>}
            </section>

            {/* ── Activity ── */}
            <section className="opb-page" aria-label="Activity" aria-hidden={page !== "activity"} inert={page !== "activity"} data-opb-pane="activity">
              <p className="opb-eye">Activity</p>
              <h1 className="opb-h1">
                What it <em>did.</em>
              </h1>
              <p className="opb-lede">Every change the Operator made or offered in your account this week. Nothing goes out without your OK.</p>
              <ol className="opb-line">
                {(changes ?? []).map((a) => (
                  <ActivityRow key={a.id} a={a} />
                ))}
              </ol>
              {changes?.length ? null : <p className="opb-none">{changes ? "No changes this week. Look-ups are under Results." : "Loading…"}</p>}
            </section>
          </div>
        </div>

        {note ? (
          <p className="opb-tell" role={note.bad ? "alert" : "status"} data-bad={note.bad ? "" : undefined} data-opb-note>
            <span>{note.text}</span>
            <button type="button" className="opb-x" aria-label="Dismiss" onClick={clearNote}>
              <X aria-hidden />
            </button>
          </p>
        ) : null}

        <footer className="opb-dock" data-opb-dock>
          <div className="opb-mic-row">
            <Wave side="l" />
            <button
              ref={mic}
              type="button"
              className="opb-mic"
              aria-label={listening ? "Send" : "Tap to speak"}
              aria-pressed={listening}
              disabled={!canTalk}
              onPointerDown={onMicDown}
              onPointerMove={onMicMove}
              onPointerUp={onMicUp}
              onPointerCancel={onMicUp}
              onClick={(e) => {
                // The keyboard and a screen reader have no touch: a press is a tap.
                if (e.detail === 0) voice.tap();
              }}
              onContextMenu={(e) => e.preventDefault()}
              data-opb-mic
            >
              <i aria-hidden />
              {listening && voice.how === "tap" ? <ArrowUp aria-hidden /> : <Mic aria-hidden />}
            </button>
            <Wave side="r" />
            {listening ? (
              <button type="button" className="opb-key" aria-label="Cancel" onClick={voice.cancel} data-opb-cancel>
                <X aria-hidden />
              </button>
            ) : (
              <button type="button" className="opb-key" aria-label="Type a request" onClick={() => setSheet({ kind: "type" })} data-opb-open="type">
                <Keyboard aria-hidden />
              </button>
            )}
          </div>
          <p className="opb-mic-t" data-opb-mic-title>
            {micTitle}
          </p>
          <p className="opb-mic-s" data-opb-mic-sub>
            {micSub}
          </p>
        </footer>

        <nav className="opb-tabs" aria-label="Operator pages">
          <Tab page="voice" at={page} onPick={setPage} label="Voice">
            <Mic aria-hidden />
          </Tab>
          <Tab page="tasks" at={page} onPick={setPage} label="Tasks" badge={board.counts.needs}>
            <Layers aria-hidden />
          </Tab>
          <Tab page="results" at={page} onPick={setPage} label="Results">
            <ChartNoAxesColumn aria-hidden />
          </Tab>
          <Tab page="activity" at={page} onPick={setPage} label="Activity">
            <Clock aria-hidden />
          </Tab>
        </nav>

        {toast ? (
          <button
            type="button"
            className="opb-toast"
            data-bad={toast.bad ? "" : undefined}
            onClick={() => {
              const t = board.tasks.find((x) => x.uid === toast.uid);
              const undo = toast.undo;
              setToast(null);
              setPage("tasks");
              // (cards just put away: the touch brings them back)
              if (undo) bringBack(undo);
              else if (t) open(t);
            }}
            data-opb-toast
            data-opb-undo={toast.undo ? "" : undefined}
          >
            {toast.bad ? <CircleAlert aria-hidden /> : toast.undo ? <Undo2 aria-hidden /> : <CircleCheck aria-hidden />}
            <span>{toast.text}</span>
            <b>{toast.undo ? "Undo" : "View"}</b>
          </button>
        ) : null}

        {sheet?.kind === "type" ? <TypeSheet lang={lang} onClose={() => setSheet(null)} onSend={say} /> : null}
        {sheet?.kind === "menu" ? <MenuSheet muted={muted} setMuted={setMuted} lang={lang} usage={feed?.usage ?? null} say={saidIn} trying={trying} onSay={pickVoice} onClose={() => setSheet(null)} /> : null}
        {sheet?.kind === "task" && shownTask ? (
          <TaskSheet
            t={shownTask}
            onClose={() => setSheet(null)}
            onSay={say}
            onReview={() => setSheet({ kind: "review", uid: shownTask.uid })}
            onAway={
              (shownTask.state === "done" || shownTask.state === "failed") && cards.some((c) => c.uid === shownTask.uid)
                ? () => {
                    setSheet(null);
                    putAway([shownTask]);
                  }
                : undefined
            }
            onDrop={() => {
              drop(shownTask.id);
              setSheet(null);
            }}
          />
        ) : null}
        {sheet?.kind === "review" && shownTask ? (
          <ReviewSheet
            t={shownTask}
            busy={Boolean(shownTask.action && answering.has(shownTask.action.id))}
            onClose={() => setSheet(null)}
            onAnswer={(yes, pin) => (shownTask.action ? answer(shownTask.action.id, yes, pin) : Promise.resolve(null))}
            onChange={(text) => {
              const about = shownTask.action?.id ?? null;
              setSheet(null);
              void ask(text, about);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

// ── the count line ───────────────────────────────────────────────────────────

function CountPill({ counts, loaded }: { counts: { working: number; needs: number; done: number; failed: number }; loaded: boolean }) {
  const parts: { n: number; word: string; tone: Tone }[] = [];
  if (counts.working) parts.push({ n: counts.working, word: "running", tone: "run" });
  if (counts.done) parts.push({ n: counts.done, word: "complete", tone: "done" });
  if (counts.needs) parts.push({ n: counts.needs, word: counts.needs === 1 ? "needs you" : "need you", tone: "need" });
  if (counts.failed) parts.push({ n: counts.failed, word: "didn't go", tone: "bad" });
  return (
    <p className="opb-count" data-opb-count>
      <CheckCheck aria-hidden />
      {parts.length ? (
        parts.map((p, i) => (
          <span key={p.word} data-tone={p.tone}>
            {i ? <i aria-hidden>·</i> : null}
            {/* (a new element for a new number: it pops in) */}
            <b key={p.n}>{p.n}</b> {p.word}
          </span>
        ))
      ) : (
        <span>{loaded ? "All quiet. Ask for anything." : "Loading…"}</span>
      )}
    </p>
  );
}

// ── a card that follows the finger sideways ──────────────────────────────────
// (2026-12-07; owner: "make slide cards to move away".) A sideways slide that starts on a card is the card's — the
// pages do not turn under it; up and down is the page's own scroll, as everywhere. A card that is over goes off the
// side it was sent to once it has gone far enough (or was flicked), and the cards under it close the gap; one still
// working, or waiting for a yes, gives a little and comes back, with why. What "away" means is the screen's (putAway).
const SLIDE_START = 12;
const SLIDE_FLICK = 0.55; // px a millisecond

function Slide({ can, word, stay, onAway, children }: { can: boolean; word: string; stay: string; onAway: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const d = useRef<{ x: number; y: number; on: boolean; id: number; w: number; at: number; lastX: number; lastT: number; v: number } | null>(null);
  const dragged = useRef(false);
  const [dx, setDx] = useState(0);
  const [w, setW] = useState(320);
  const [held, setHeld] = useState(false);
  const [gone, setGone] = useState<"" | "l" | "r">("");
  const awayRef = useRef(onAway);
  useEffect(() => {
    awayRef.current = onAway;
  });
  useEffect(() => {
    if (!gone) return;
    // (it flies off and the gap closes — the stylesheet's [data-gone] — then it is put away)
    const id = setTimeout(() => awayRef.current(), 300);
    return () => clearTimeout(id);
  }, [gone]);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (gone || (e.pointerType === "mouse" && e.button !== 0)) return;
    // A slide that starts on a card is never the pages': they turn from anywhere else, and from the tabs.
    e.stopPropagation();
    dragged.current = false;
    d.current = { x: e.clientX, y: e.clientY, on: false, id: e.pointerId, w: box.current?.clientWidth ?? 320, at: e.timeStamp, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = d.current;
    if (!g || g.id !== e.pointerId) return;
    const mx = e.clientX - g.x;
    const my = e.clientY - g.y;
    if (!g.on) {
      if (Math.abs(my) > SLIDE_START && Math.abs(my) >= Math.abs(mx)) {
        d.current = null;
        return;
      }
      if (Math.abs(mx) < SLIDE_START || Math.abs(mx) < Math.abs(my) * 1.4) return;
      g.on = true;
      dragged.current = true;
      setHeld(true);
      setW(g.w);
      try {
        box.current?.setPointerCapture(e.pointerId);
      } catch {
        /* fine */
      }
    }
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) g.v = (e.clientX - g.lastX) / dt;
    g.lastX = e.clientX;
    g.lastT = e.timeStamp;
    // What cannot leave gives a little, and no more.
    setDx(can ? mx : Math.sign(mx) * Math.min(64, Math.abs(mx) * 0.22));
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = d.current;
    d.current = null;
    if (!g || !g.on) return;
    setHeld(false);
    const mx = e.clientX - g.x;
    const far = Math.abs(mx) > Math.min(140, g.w * 0.36);
    const flick = Math.abs(g.v) > SLIDE_FLICK && Math.abs(mx) > 36 && Math.sign(g.v) === Math.sign(mx);
    if (can && (far || flick)) {
      buzz(12);
      setGone(mx < 0 ? "l" : "r");
      return;
    }
    setDx(0);
  };
  const lost = () => {
    if (!d.current) return;
    d.current = null;
    setHeld(false);
    setDx(0);
  };
  const side = dx < 0 ? "l" : "r";
  const ready = can && Math.abs(dx) > Math.min(140, w * 0.36);
  return (
    <div
      ref={box}
      className="opb-slide"
      role="listitem"
      data-held={held ? "" : undefined}
      data-gone={gone || undefined}
      data-can={can ? "" : undefined}
      data-opb-slide
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={lost}
      onLostPointerCapture={lost}
      // (a slide is not a tap: what is under the finger when it lifts is not pressed)
      onClickCapture={(e) => {
        if (!dragged.current) return;
        dragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="opb-slide-in">
        {dx || gone ? (
          <span className="opb-slide-b" data-side={gone || side} data-ready={ready || gone ? "" : undefined} data-can={can ? "" : undefined} aria-hidden>
            {can ? <CheckCheck /> : <Clock />}
            {can ? word : stay}
          </span>
        ) : null}
        <div className="opb-slide-c" style={gone ? undefined : dx ? { transform: `translate3d(${dx}px, 0, 0) rotate(${(dx / w) * 2.2}deg)`, opacity: can ? Math.max(0.35, 1 - (Math.abs(dx) / w) * 0.75) : 1 } : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}

// ── one request, as a card ───────────────────────────────────────────────────

function Card({ t, spot = false, onOpen, onDrop, onRetry, onAway, onSay }: { t: BoardTask; spot?: boolean; onOpen: () => void; onDrop: () => void; onRetry: () => void; onAway?: () => void; onSay?: (text: string) => void }) {
  const tone = toneOf(t);
  const pct = percentOf(t);
  const first = t.opens[0] ?? null;
  // A yes or a no is on its way: the card runs until the answer is back.
  const going = t.state === "needs" && !t.waiting;
  const run = going || tone === "run";
  const trail = run && !going ? trailOf(t) : [];
  // Shown large (it just landed): the drawing at its full size, the price, what was done, what to do next.
  const large = spot && !run && (t.show !== null || t.made !== null);
  return (
    <article className="opb-card" data-tone={going ? "run" : tone} data-kind={t.kind} data-state={t.state} data-show={t.show ? "" : undefined} data-spot={large ? "" : undefined} data-opb-task={t.uid}>
      {/* (a new element when the state changes: the sweep of light plays once) */}
      <i className="opb-flash" key={t.state} aria-hidden />
      <button type="button" className="opb-card-m" onClick={onOpen} data-opb-card-open>
        <span className="opb-tile">
          <KindIcon kind={t.kind} needs={t.state === "needs"} />
        </span>
        <span className="opb-card-t">{t.title}</span>
        {run ? (
          <span className="opb-card-run">
            <span className="opb-card-l">
              {pct !== null ? <b>{pct}%</b> : null}
              <span data-opb-doing>{doingWords(t)}</span>
            </span>
            <span className={`opb-bar${pct === null ? " free" : ""}`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
              <i style={pct !== null ? { width: `${pct}%` } : undefined} />
            </span>
            {trail.length ? (
              // What it has done and what it is on, as it happens (the last few steps; the whole list is in its sheet).
              <span className="opb-trail" data-opb-trail>
                {trailWindow(trail).map((x) => (
                  <span key={x.key} data-st={x.st}>
                    {x.st === "done" ? <Check aria-hidden /> : <i aria-hidden />}
                    {x.label}
                  </span>
                ))}
              </span>
            ) : (
              <span className="opb-think" aria-hidden data-opb-think>
                <i />
                <i />
                <i />
              </span>
            )}
          </span>
        ) : tone === "next" ? (
          <span className="opb-card-f">Goes right after the one before it</span>
        ) : t.line ? (
          // (what came back — or what is about to happen — in one line; the whole of it is a tap away)
          <span className="opb-card-f">{t.line}</span>
        ) : null}
      </button>
      {run ? (
        <button type="button" className="opb-dots" aria-label="Details" onClick={onOpen}>
          <Ellipsis aria-hidden />
        </button>
      ) : tone === "next" ? (
        <button type="button" className="opb-dots" aria-label="Take it out of the line" onClick={onDrop} data-opb-drop>
          <X aria-hidden />
        </button>
      ) : onAway && (tone === "done" || tone === "bad") ? (
        // A way off the board that can be SEEN (2026-12-07; the slide alone was found by nobody). Off the Tasks page
        // only: the answer stays on Results, and the toast brings the card back.
        <button type="button" className="opb-card-x" aria-label="Clear from the board" onClick={onAway} data-opb-clear>
          <X aria-hidden />
        </button>
      ) : null}
      {/* What it built or found, shown: the drawing, the roof from the air. A touch opens the whole of it. (Its own
          button, under the card's — never inside it; nothing at all when there is no picture.) */}
      {t.show ? (
        large ? (
          // (large: the drawing at its full size — a touch plays it again, or brings the roof nearer)
          <div className="opb-spot-show">
            <BuildShow show={t.show} size="sheet" />
          </div>
        ) : (
          <BuildShow show={t.show} size="card" onOpen={onOpen} />
        )
      ) : null}
      {large && t.made ? <Made m={t.made} /> : null}
      {large && onSay && t.next.length ? (
        <div className="opb-chips opb-card-next">
          {t.next.map((n) => (
            <button key={n.label} type="button" className="opb-chip" onClick={() => onSay(n.say)} data-opb-next>
              {n.label}
            </button>
          ))}
        </div>
      ) : null}
      {run ? null : (
        // The foot of the card: its state at the left, what it offers at the right — and under the state, never over
        // it, where the two do not fit side by side.
        <div className="opb-card-foot">
          <span className="opb-st" data-tone={tone}>
            {tone === "done" ? <CircleCheck aria-hidden /> : tone === "next" ? <Clock aria-hidden /> : <CircleAlert aria-hidden />}
            {tone === "done" ? doneWord(t) : tone === "need" ? (t.action && PIN_TOOLS.includes(t.action.tool) ? "Needs your PIN" : "Needs approval") : tone === "next" ? "Next" : "Didn't go"}
          </span>
          {tone === "need" ? (
            <button type="button" className="opb-pill" data-tone="need" onClick={onOpen} data-opb-review>
              Review &amp; confirm
              <ChevronRight aria-hidden />
            </button>
          ) : tone === "bad" ? (
            <button type="button" className="opb-pill" data-tone="bad" onClick={onRetry} disabled={!t.asked} data-opb-retry>
              Try again
              <RotateCw aria-hidden />
            </button>
          ) : tone === "next" ? null : first ? (
            <a className="opb-pill" data-tone="done" href={first.href} target="_blank" rel="noopener noreferrer" data-opb-open-record={first.kind}>
              <span>{first.label}</span>
              <ChevronRight aria-hidden />
            </a>
          ) : (
            <button type="button" className="opb-pill" data-tone="done" onClick={onOpen} data-opb-view>
              View result
              <ChevronRight aria-hidden />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

// ── what a build made: its price counted up, the price before, what was done ──

/** A sum that counts up to where it stands — from the price before (a change) or from nothing (a new estimate). At
 *  once where motion is turned down, or when there is nothing to count. */
function Money({ to, from }: { to: string; from: string | null }) {
  const end = moneyNum(to);
  const start = from ? moneyNum(from) : 0;
  const cents = /\.\d{2}$/.test(to) ? 2 : 0;
  const moves = Number.isFinite(end) && Number.isFinite(start) && start !== end;
  const [v, setV] = useState(() => (moves && typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? start : end));
  useEffect(() => {
    if (!moves || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      setV(start + (end - start) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [moves, start, end]);
  if (!Number.isFinite(end)) return <>{to}</>;
  return <>{`$${v.toLocaleString("en-US", { minimumFractionDigits: cents, maximumFractionDigits: cents })}`}</>;
}

function Made({ m }: { m: BoardMade }) {
  const now = moneyNum(m.price);
  const before = moneyNum(m.was);
  const diff = Number.isFinite(now) && Number.isFinite(before) ? Math.round(now - before) : 0;
  return (
    <div className="opb-made" data-opb-made>
      <p className="opb-price" data-opb-price>
        <span aria-label={m.price}>
          <Money to={m.price} from={m.was} />
        </span>
        {m.was ? (
          <em data-dir={diff > 0 ? "up" : diff < 0 ? "down" : undefined}>
            {diff ? `${diff > 0 ? "+" : "−"}$${Math.abs(diff).toLocaleString("en-US")}` : "same price"} · was {m.was}
          </em>
        ) : null}
        <small>Draft · nothing has gone to the client</small>
      </p>
      {m.detail ? (
        <p className="opb-made-d" data-opb-made-detail>
          <Sparkles aria-hidden />
          <span>{m.detail}</span>
        </p>
      ) : null}
    </div>
  );
}

// ── atoms ────────────────────────────────────────────────────────────────────

/** The sound beside the microphone: nine bars that breathe at rest and move when a voice is heard or it speaks. */
function Wave({ side }: { side: "l" | "r" }) {
  return (
    <span className="opb-wave" data-side={side} aria-hidden>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <i key={i} />
      ))}
    </span>
  );
}

function Tab({ page, at, onPick, label, badge, children }: { page: Page; at: Page; onPick: (p: Page) => void; label: string; badge?: number; children: ReactNode }) {
  return (
    <button type="button" className="opb-tab" aria-current={page === at ? "page" : undefined} onClick={() => onPick(page)} data-opb-tab={page}>
      {children}
      <span>{label}</span>
      {badge ? (
        <b aria-label={`${badge} waiting for you`} data-opb-badge>
          {badge}
        </b>
      ) : null}
    </button>
  );
}

const STATUS_WORD: Record<string, { word: string; tone: Tone }> = {
  AWAITING: { word: "Waiting for you", tone: "need" },
  QUEUED: { word: "Going out", tone: "run" },
  RUNNING: { word: "Running", tone: "run" },
  DONE: { word: "Done", tone: "done" },
  FAILED: { word: "Didn't go", tone: "bad" },
  CANCELED: { word: "Cancelled", tone: "next" },
  EXPIRED: { word: "Expired", tone: "next" },
};

function ActivityRow({ a }: { a: FeedAction }) {
  const s = STATUS_WORD[a.status] ?? { word: a.status, tone: "next" as Tone };
  const said = cardText(a.status === "DONE" || a.status === "FAILED" ? (a.result ?? a.readback) : a.readback);
  return (
    <li data-tone={s.tone} data-opb-activity>
      <i aria-hidden />
      <div>
        <p className="opb-line-h">
          <b>{TOOL_LABEL[a.tool] ?? "Change"}</b>
          <span className="opb-st" data-tone={s.tone}>
            {s.word}
          </span>
        </p>
        <p className="opb-line-b">{firstLine(said, 180)}</p>
        <p className="opb-line-t">
          {dayWord(a.createdAt)} · {clockOf(a.createdAt)}
        </p>
        {a.link && a.status === "DONE" ? (
          <a className="opb-link" href={a.link} target="_blank" rel="noopener noreferrer">
            Open it
            <ArrowUpRight aria-hidden />
          </a>
        ) : null}
      </div>
    </li>
  );
}

// ── sheets ───────────────────────────────────────────────────────────────────

function SheetFrame({ title, eyebrow, onClose, children, name }: { title: string; eyebrow?: ReactNode; onClose: () => void; children: ReactNode; name: string }) {
  const box = useRef<HTMLElement>(null);
  // Once, when the sheet opens: the screen behind it redraws as requests move on, and that must never take the caret
  // out of the box being typed in (so the newest onClose is read from a ref, not listed below).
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
      <div className="opb-scrim" onClick={onClose} aria-hidden />
      <section ref={box} className="opb-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-opb-sheet={name}>
        <i className="opb-grab" aria-hidden />
        <div className="opb-sheet-h">
          <div>
            {eyebrow}
            <h2>{title}</h2>
          </div>
          <button type="button" className="opb-x" aria-label="Close" onClick={onClose} data-opb-close>
            <X aria-hidden />
          </button>
        </div>
        <div className="opb-sheet-b">{children}</div>
      </section>
    </>
  );
}

/** A build's own steps with ticks; a look-up's steps as it made them. */
function StepList({ t }: { t: BoardTask }) {
  const a = t.action;
  const names = a && isBuild(a.tool) ? (BUILD_STEPS[a.tool] ?? []) : [];
  const rows: { label: string; st: "done" | "now" | "todo" }[] = names.length
    ? names.map((label, i) => ({ label, st: t.state === "done" ? "done" : !t.progress ? "todo" : i < t.progress.at - 1 ? "done" : i === t.progress.at - 1 ? "now" : "todo" }))
    : t.steps.map((s) => ({ label: s.label, st: s.done ? "done" : "now" }));
  if (!rows.length) return null;
  return (
    <ol className="opb-steps" data-opb-steps>
      {rows.map((s, i) => (
        <li key={`${s.label}:${i}`} className={s.st}>
          <i aria-hidden>{s.st === "done" ? <Check /> : null}</i>
          <span>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function TaskSheet({ t, onClose, onSay, onReview, onDrop, onAway }: { t: BoardTask; onClose: () => void; onSay: (text: string) => void; onReview: () => void; onDrop: () => void; onAway?: () => void }) {
  const tone = toneOf(t);
  const took = tookWords(t.ms);
  const building = Boolean(t.action && isBuild(t.action.tool) && t.state === "working");
  // What was built, at a glance: its price large (the answer's own figure), and what it was asked to be.
  const price = t.made ? null : t.show && t.action && t.state === "done" ? (/\$\d[\d,]*(?:\.\d{2})?/.exec(t.text ?? "")?.[0] ?? null) : null;
  const facts = t.show && t.action ? t.action.facts : [];
  return (
    <SheetFrame
      name="task"
      title={t.title}
      onClose={onClose}
      eyebrow={
        <span className="opb-st" data-tone={tone}>
          {tone === "run" ? "Working" : tone === "done" ? doneWord(t) : tone === "need" ? "Needs approval" : tone === "next" ? "Next" : "Didn't go"}
          {tone === "done" && took ? ` · ${took}` : ""}
        </span>
      }
    >
      {t.asked && t.asked !== t.title ? <p className="opb-quote">“{t.asked}”</p> : null}
      {t.show ? <BuildShow show={t.show} size="sheet" /> : null}
      {t.made ? <Made m={t.made} /> : null}
      {price ? (
        <p className="opb-price" data-opb-price>
          {price}
          <small>Draft · nothing has gone to the client</small>
        </p>
      ) : null}
      {t.text ? (
        <p className="opb-answer" data-opb-answer>
          {t.text}
        </p>
      ) : tone === "run" ? (
        <p className="opb-answer dim">{doingWords(t)}…</p>
      ) : tone === "next" ? (
        <p className="opb-answer dim">It leans on a request that is still being answered, so it goes right after it.</p>
      ) : null}
      {facts.length ? (
        <dl className="opb-facts" data-opb-built-facts>
          {facts.slice(0, 8).map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <StepList t={t} />
      {building ? <p className="opb-fine">You can close JobFlex. It keeps going, and your linked phone gets a text when it&apos;s ready.</p> : null}
      {t.opens.length ? (
        <div className="opb-rows">
          {t.opens.slice(0, 4).map((o, i) => (
            <a key={o.href} className="opb-row" href={o.href} target="_blank" rel="noopener noreferrer" data-opb-open-record={o.kind}>
              <span className="opb-row-g">
                <b>{i === 0 ? o.label : o.name || o.label}</b>
                {i === 0 && o.name ? <small>{o.name}</small> : null}
              </span>
              <ArrowUpRight aria-hidden className="opb-row-a" />
            </a>
          ))}
        </div>
      ) : null}
      {t.next.length ? (
        <div className="opb-chips">
          {t.next.map((n) => (
            <button key={n.label} type="button" className="opb-chip" onClick={() => onSay(n.say)} data-opb-next>
              {n.label}
            </button>
          ))}
        </div>
      ) : null}
      {t.state === "needs" && t.waiting ? (
        <button type="button" className="opb-btn pri" onClick={onReview}>
          Review &amp; confirm
        </button>
      ) : null}
      {t.state === "next" ? (
        <button type="button" className="opb-btn" onClick={onDrop}>
          Take it out of the line
        </button>
      ) : null}
      {onAway ? (
        // (the slide's own doing, for a hand that does not slide: off the Tasks page, still on Results)
        <button type="button" className="opb-btn" onClick={onAway} data-opb-away>
          Clear from the board
        </button>
      ) : null}
      <p className="opb-fine">
        {dayWord(t.at)} · {clockOf(t.at)}
      </p>
    </SheetFrame>
  );
}

/** A change, read in full before it is done: Confirm · Change · Later, and a quiet way to call it off. */
function ReviewSheet({ t, busy, onClose, onAnswer, onChange }: { t: BoardTask; busy: boolean; onClose: () => void; onAnswer: (yes: boolean, pin?: string) => Promise<string | null>; onChange: (text: string) => void }) {
  const a = t.action;
  const [pin, setPin] = useState("");
  const [changing, setChanging] = useState(false);
  const [change, setChange] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (changing) box.current?.focus();
  }, [changing]);
  if (!a) return null;
  const needPin = PIN_TOOLS.includes(a.tool);
  const waiting = t.state === "needs" && t.waiting;
  const until = new Date(new Date(a.createdAt).getTime() + APPROVAL_TTL_MS).toISOString();
  const confirm = async () => {
    setSaid(null);
    const reply = await onAnswer(true, needPin ? pin : undefined);
    setPin("");
    // (a wrong PIN, or one not set yet, leaves it waiting: the sheet says why)
    setSaid(reply);
  };
  const callOff = async () => {
    await onAnswer(false);
    onClose();
  };
  return (
    <SheetFrame
      name="review"
      title={TOOL_LABEL[a.tool] ?? t.title}
      onClose={onClose}
      eyebrow={
        <span className="opb-st" data-tone={waiting ? "need" : toneOf(t)}>
          {waiting ? "Needs your decision" : busy ? "On it" : t.chip}
        </span>
      }
    >
      <p className="opb-answer" data-opb-readback>
        {waiting ? cardText(a.readback) : (t.text ?? cardText(a.readback))}
      </p>
      {a.facts.length ? (
        <dl className="opb-facts">
          {a.facts.slice(0, 8).map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {waiting ? (
        <>
          {said ? (
            <p className="opb-warn" role="alert">
              {said}
            </p>
          ) : null}
          {changing ? (
            <>
              <label className="opb-field">
                <span>What should be different?</span>
                <textarea
                  ref={box}
                  rows={3}
                  value={change}
                  maxLength={1200}
                  enterKeyHint="send"
                  placeholder="Send it by email only…"
                  onChange={(e) => setChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && change.trim()) {
                      e.preventDefault();
                      onChange(change.trim());
                    }
                  }}
                  data-opb-change-box
                />
              </label>
              <div className="opb-acts">
                <button type="button" className="opb-btn" onClick={() => setChanging(false)}>
                  Back
                </button>
                <button type="button" className="opb-btn pri" disabled={!change.trim()} onClick={() => onChange(change.trim())} data-opb-change-send>
                  Update it
                </button>
              </div>
            </>
          ) : (
            <>
              {needPin ? (
                <label className="opb-pin">
                  <span className="opb-pin-b">
                    <input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" aria-label="Your 4-digit PIN" value={pin} disabled={busy} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} data-opb-pin />
                    {[0, 1, 2, 3].map((i) => (
                      <i key={i} className={i < pin.length ? "on" : i === pin.length ? "at" : ""} aria-hidden />
                    ))}
                  </span>
                  <span className="opb-fine">Your 4-digit PIN</span>
                </label>
              ) : null}
              <button type="button" className="opb-btn pri" disabled={busy || (needPin && pin.length !== 4)} onClick={() => void confirm()} data-opb-do>
                <Check aria-hidden />
                {busy ? "On it…" : "Confirm"}
              </button>
              <div className="opb-acts">
                <button type="button" className="opb-btn" disabled={busy} onClick={() => setChanging(true)} data-opb-change>
                  Change
                </button>
                <button type="button" className="opb-btn" onClick={onClose} data-opb-later>
                  Later
                </button>
              </div>
              <button type="button" className="opb-link bad" disabled={busy} onClick={() => void callOff()} data-opb-cancel-it>
                Don&apos;t do it
              </button>
              <p className="opb-fine">Nothing happens until you confirm. It waits here until {clockOf(until)}.</p>
            </>
          )}
        </>
      ) : (
        <button type="button" className="opb-btn" onClick={onClose}>
          Close
        </button>
      )}
    </SheetFrame>
  );
}

function TypeSheet({ lang, onClose, onSend }: { lang: string; onClose: () => void; onSend: (text: string) => void }) {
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
    <SheetFrame name="type" title="Type a request" onClose={onClose}>
      <label className="opb-field">
        <span>Your request</span>
        <textarea
          ref={box}
          rows={3}
          value={text}
          maxLength={1200}
          enterKeyHint="send"
          placeholder="Send the Smith proposal…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              go();
            }
          }}
          data-opb-box
        />
      </label>
      <button type="button" className="opb-btn pri" disabled={!text.trim()} onClick={go} data-opb-send>
        <ArrowUp aria-hidden />
        Start task
      </button>
      <p className="opb-fine">
        It starts at once, beside whatever is already running. A look-up is answered right away; a change is read back first and waits for your OK.
        {lang !== "en-US" ? ` You speak ${SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"} to it.` : ""}
      </p>
    </SheetFrame>
  );
}

function MenuSheet({ muted, setMuted, lang, usage, say, trying, onSay, onClose }: { muted: boolean; setMuted: (m: boolean) => void; lang: string; usage: { used: number; limit: number | null } | null; say: string | null; trying: string | null; onSay: (v: DeskVoice) => void; onClose: () => void }) {
  return (
    <SheetFrame name="menu" title="My business" onClose={onClose}>
      <div className="opb-set">
        <div className="opb-row-g">
          <b>Spoken answers</b>
          <small>{muted ? "Off: answers show on the screen only." : "On: what you ask out loud is answered out loud."}</small>
        </div>
        <button type="button" className="opb-sw" role="switch" aria-checked={!muted} aria-label="Spoken answers" onClick={() => setMuted(!muted)} data-opb-mute>
          <i />
        </button>
      </div>
      {/* ITS VOICE (2026-12-07, the owner: "make nice voice"): picked by ear — a tap says a line in that voice and
          keeps it. In the open, not behind a row: it is the newest thing on this sheet. */}
      <div className="opb-voices" data-opb-voices>
        <div className="opb-row-g">
          <b>Its voice</b>
          <small>{say ? "Tap one to hear it. The one you tap is the one it keeps." : "Tap one to hear it. Until you pick, it uses your phone desk's voice."}</small>
        </div>
        <div className="opb-voices-g" role="group" aria-label="Its voice">
          {VOICES.map((v) => (
            <button key={v} type="button" className="opb-voice" aria-pressed={say === v} data-trying={trying === v ? "" : undefined} onClick={() => onSay(v)} data-opb-voice={v}>
              <b>{v[0].toUpperCase() + v.slice(1)}</b>
              <small>{VOICE_WORDS[v].replace(/ — the one we recommend$/, "")}</small>
              {say === v ? <Check aria-hidden /> : null}
            </button>
          ))}
        </div>
      </div>
      {usage ? (
        <div className="opb-set">
          <div className="opb-row-g">
            <b>{usage.limit === null ? `${usage.used} requests this cycle` : `${usage.used} of ${usage.limit} requests used this cycle`}</b>
            {usage.limit ? (
              <span className="opb-bar">
                <i style={{ width: `${Math.round((Math.min(usage.used, usage.limit) / usage.limit) * 100)}%` }} />
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="opb-rows">
        <a className="opb-row" href="/dashboard/settings" target="_blank" rel="noopener noreferrer">
          <span className="opb-row-g">
            <b>You speak {SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"}</b>
            <small>Language, voice, PIN and alerts: Settings → AI Operator</small>
          </span>
          <ArrowUpRight aria-hidden className="opb-row-a" />
        </a>
        <a className="opb-row" href={CLASSIC_HREF} data-opb-classic>
          <span className="opb-row-g">
            <b>The Operator before</b>
            <small>The screen everyone else still has, while this one is tested.</small>
          </span>
          <ChevronRight aria-hidden className="opb-row-a" />
        </a>
        <a className="opb-row" href="/dashboard">
          <span className="opb-row-g">
            <b>Back to JobFlex</b>
          </span>
          <ChevronRight aria-hidden className="opb-row-a" />
        </a>
      </div>
      <p className="opb-fine">This screen is being tested by JobFlex admins.</p>
    </SheetFrame>
  );
}
