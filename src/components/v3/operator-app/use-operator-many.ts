"use client";
// THE OPERATOR'S BOARD · ITS REQUESTS (2026-12-07). Owner, with the design of the phone screen ("Your business, in
// motion." — two tasks running, two complete, one waiting for him): "this is multifunction at the same time … make
// sure it works super fast."
//
// The conversation screen keeps a line (./use-operator-board): one request out, the rest "Next". Here a request goes
// out the moment it is asked, beside the ones still being answered — each through its own call to the route that
// tells a turn as it happens (/api/assistant/turn, `many`), each with its own look-ups and words as they come:
//  · SIDE BY SIDE, up to MANY_AT_ONCE. One that leans on what is still out ("send it", "to Smith", a yes) waits for
//    it — lib/assistant/many standsAlone decides; in doubt it waits, which is always right, only slower.
//  · A YES OR A NO goes at once, for the card it was tapped on: several read-backs may wait together. It goes to an
//    ADDRESS (/api/assistant/answer, 2026-12-08 — the owner's Confirm that "still did not send" was a server action,
//    which a page of an older version can lose and which waits behind this page's other ones; ../assistant/wire),
//    and so does every reading of the conversation. When the server cannot be
//    reached the conversation is read once to see where the change stands — a yes is never sent twice on a guess —
//    and what went wrong is handed back to the sheet the tap was made on.
//  · A NEWER VERSION IS LIVE (`stale`): every answer names the version that gave it; a board that came from another
//    one says so, and the screen opens itself again when nothing is going on (operator-board).
//  · A BUILD runs behind its request (/api/assistant/run), as ever — several may; the conversation is read every few
//    seconds while anything is still being worked on that this page is not being told about as it happens.
//  · The conversation itself stays where it is (../assistant/use-assistant): what comes back is handed to it, the
//    later read winning when two arrive out of order.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { answerTap, feedNow, serverBuildSeen } from "@/components/v3/assistant/wire";
import { CALLING_CHIP, boardFrom, type Board, type BoardLive } from "@/lib/assistant/board";
import { MANY_AT_ONCE, fresherFeed, standsAlone } from "@/lib/assistant/many";
import { EMPTY_TURN, readLines, takeEvent, type LiveTurn, type TurnEvent } from "@/lib/assistant/stream";
import type { AssistantFeed } from "@/lib/assistant/shared";
import type { AssistantState } from "@/components/v3/assistant/use-assistant";

export type ManyAsk = {
  spoken?: boolean;
  /** The read-back this request changes (a card's "Change"). */
  about?: string | null;
  onEvent?: (ev: TurnEvent) => void;
  onReply?: (reply: string) => void;
  /** A spoken request's own times, asked for a few seconds after its answer (its voice has started by then): the
   *  wait after the last word, the writing down, the voice. */
  times?: () => { sentMs: number | null; heardMs: number | null; voiceMs: number | null; cutMs?: number | null; pieces?: number | null; madeMs?: number | null; liveMs?: number | null; liveFail?: number | null; liveErr?: string | null; liveCfg?: string | null; liveSeen?: number | null; liveAuto?: number | null };
};

type Entry = {
  key: string;
  seq: number;
  text: string;
  opts?: ManyAsk;
  state: "line" | "out" | "failed";
  /** It leans on what was asked before it: it goes when those are over. */
  leans: boolean;
  turn: LiveTurn;
  inId: string | null;
  error: string | null;
  resolve: (reply: string | null) => void;
};

const TURN_URL = "/api/assistant/turn";
const FAILED = "That didn't go through. Check your connection and try again.";
const LIVE_EVENTS = new Set(["step", "stepDone", "stepGone", "words", "clear", "card"]);
// (1.5 s since 2026-12-07 — it was 2.5: a build that lands is on the screen a second sooner; one small read, and only
//  while something is being worked on behind the page)
const POLL_MS = 1500;
/** A desk call that was placed (2026-12-08): how often the conversation is read for its news, and for how long. */
const CALL_POLL_MS = 4000;
const CALL_WATCH_MS = 20 * 60_000;
/** The page's own times for a request go to its trace this long after the answer (its voice has started by then). */
const TIMES_WAIT_MS = 4000;

const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

export interface ManyBoard {
  board: Board;
  /** A request: out now, or in its turn. The reply's words, or null when it didn't go through or was taken out. */
  request: (text: string, opts?: ManyAsk) => Promise<string | null>;
  /** Take a request out of the line, or one that didn't go off the board. */
  drop: (key: string) => void;
  /** Do it / Cancel on a read-back; the reply's words — or, when it did not go through, why (the change still
   *  waits) — or null when another tap on it is already on its way. */
  answer: (actionId: string, yes: boolean, pin?: string) => Promise<string | null>;
  /** The server answering is a newer version of the app than the one this page came from. */
  stale: boolean;
  /** The changes a yes or a no is on its way for. */
  answering: ReadonlySet<string>;
  /** Something worked on behind a request has landed (a build): its card and its words. A new object each time. */
  landed: { uid: string; text: string; ok: boolean } | null;
  /** What went wrong with the last yes, no or reading (not a request's own failure: that is on its card). */
  error: string | null;
  clearError: () => void;
}

export function useOperatorMany(state: AssistantState, build: string | null = null): ManyBoard {
  const [stale, setStale] = useState(false);
  const [snap, setSnap] = useState<{ lives: BoardLive[]; alias: ReadonlyMap<string, string> }>({ lives: [], alias: new Map() });
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set());
  const [landed, setLanded] = useState<{ uid: string; text: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const entries = useRef<Entry[]>([]);
  const alias = useRef(new Map<string, string>());
  const answeringNow = useRef(new Set<string>());
  /** How many pieces of work are still going behind the page (a build, a request asked elsewhere). */
  const behindNow = useRef(0);
  const serial = useRef(0);
  const alive = useRef(true);
  const latest = useRef<AssistantFeed | null>(null);
  const takeRef = useRef(state.takeFeed);
  useEffect(() => {
    takeRef.current = state.takeFeed;
    // (the conversation as the page first read it comes through the state itself)
    if (state.feed && fresherFeed(latest.current, state.feed)) latest.current = state.feed;
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // The page is going: nobody waits for these any more (what is out is still answered, and kept).
      for (const e of entries.current) e.resolve(null);
      entries.current = [];
    };
  }, []);

  const show = useCallback(() => {
    if (!alive.current) return;
    setSnap({
      lives: entries.current.map((e) => ({ key: e.key, text: e.text, turn: e.state === "out" ? e.turn : null, inId: e.inId, state: e.state, error: e.error })),
      alias: new Map(alias.current),
    });
  }, []);

  /** A conversation that came back: shown unless a later read is already on the screen. */
  const take = useCallback(
    (f: AssistantFeed) => {
      if (!alive.current) return;
      // (whoever answered named its version: another one than this page's own means a newer one is live)
      const seen = serverBuildSeen();
      if (build && seen && seen !== build) setStale(true);
      if (!fresherFeed(latest.current, f)) return;
      latest.current = f;
      takeRef.current(f);
    },
    [build],
  );

  const pumpRef = useRef<() => void>(() => {});

  /** One request, out: told as it happens, then the conversation it left behind. */
  const go = useCallback(
    async (e: Entry) => {
      e.state = "out";
      e.turn = EMPTY_TURN;
      show();
      const over = (reply: string | null) => {
        entries.current = entries.current.filter((x) => x !== e);
        show();
        e.resolve(reply);
        pumpRef.current();
      };
      const fail = (message: string) => {
        e.state = "failed";
        e.error = message;
        show();
        e.resolve(null);
        pumpRef.current();
      };
      /** The line dropped: never asked twice (a change could be planned twice) — the conversation says where it stands. */
      const unsure = async () => {
        await sleep(1500);
        const after = await feedNow().catch(() => null);
        if (after) take(after);
        const mine = e.inId ? after?.messages.filter((m) => m.re === e.inId) ?? [] : [];
        if (mine.length) return over(mine[mine.length - 1].body);
        // Kept but not answered yet: it is still being answered behind the page — its card says "Working" from the
        // conversation, and the reading below picks the answer up.
        if (e.inId && after?.messages.some((m) => m.id === e.inId)) return over(null);
        fail(FAILED);
      };
      let res: Response;
      const askedAt = Date.now();
      try {
        res = await fetch(TURN_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: e.text, many: true, ...(e.opts?.spoken ? { spoken: true } : {}), ...(e.opts?.about ? { about: e.opts.about } : {}) }),
        });
      } catch {
        return unsure();
      }
      if (!res.ok || !res.body) {
        if (res.status >= 500) return unsure();
        const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
        return fail(typeof said?.error === "string" ? said.error : FAILED);
      }
      let done: { ok: true; reply: string; feed: AssistantFeed; running: string | null } | { ok: false; error: string } | null = null;
      let replied = false;
      let repliedAt = 0;
      let trace: string | null = null;
      await readLines(res.body, (value) => {
        const ev = value as { t?: unknown; id?: unknown; ok?: unknown; reply?: unknown; error?: unknown; feed?: unknown; running?: unknown; trace?: unknown };
        if (ev.t === "kept" && typeof ev.id === "string") {
          e.inId = ev.id;
          alias.current.set(ev.id, e.key);
          show();
        } else if (ev.t === "reply" && typeof ev.reply === "string") {
          if (replied) return;
          replied = true;
          repliedAt = Date.now();
          // On the card at once (a read-back's own card is there already and says it).
          if (!e.turn.cards.length) e.turn = { ...e.turn, words: ev.reply };
          show();
          e.opts?.onReply?.(ev.reply);
        } else if (ev.t === "done") {
          if (typeof ev.trace === "string") trace = ev.trace;
          done = ev.ok === true && typeof ev.reply === "string" && ev.feed ? { ok: true, reply: ev.reply, feed: ev.feed as AssistantFeed, running: typeof ev.running === "string" ? ev.running : null } : { ok: false, error: typeof ev.error === "string" ? ev.error : FAILED };
        } else if (typeof ev.t === "string" && LIVE_EVENTS.has(ev.t)) {
          e.turn = takeEvent(e.turn, ev as TurnEvent);
          show();
          e.opts?.onEvent?.(ev as TurnEvent);
        }
      }).catch(() => undefined);
      const end = done as { ok: true; reply: string; feed: AssistantFeed; running: string | null } | { ok: false; error: string } | null;
      if (!end) return unsure();
      if (!end.ok) return fail(end.error);
      take(end.feed);
      // THE PAGE'S OWN TIMES for this request (lib/assistant/trace, 2026-12-07 — the board told none, so its first
      // "it is slow" could only be read from the server's half): how long the answer took to arrive here, and for a
      // spoken one the wait after the last word, the writing down and the voice. Numbers only, once, behind the answer.
      const traceId: string | null = trace;
      if (traceId) {
        const answeredMs = (repliedAt || Date.now()) - askedAt;
        const times = e.opts?.times;
        setTimeout(
          () => {
            const t = times?.() ?? { sentMs: null, heardMs: null, voiceMs: null };
            void fetch(TURN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trace: traceId, client: { ...t, answeredMs } }), keepalive: true }).catch(() => undefined);
          },
          // (never at once: the trace's row is written behind the answer)
          times ? TIMES_WAIT_MS : TIMES_WAIT_MS / 2,
        );
      }
      // A build left to run behind its reply: started now, with room for it; the reading below sees it move and land.
      // (…and the moment that call is back the build is over: the conversation is read AT ONCE, not at the next look —
      //  2026-12-07, up to two and a half seconds of a finished estimate nobody could see)
      if (end.running)
        void fetch("/api/assistant/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: end.running, many: true }) })
          .then(() => (alive.current ? feedNow().then(take) : undefined))
          .catch(() => undefined);
      over(end.reply);
    },
    [show, take],
  );

  /** Whatever may go now, goes: side by side up to MANY_AT_ONCE; one that leans on the ones before it, after them. */
  const pump = useCallback(() => {
    if (!alive.current) return;
    const all = entries.current;
    let free = MANY_AT_ONCE - all.filter((x) => x.state === "out").length;
    for (const e of all) {
      if (e.state !== "line") continue;
      if (e.leans && (answeringNow.current.size > 0 || behindNow.current > 0 || all.some((x) => x.seq < e.seq && x.state !== "failed"))) continue;
      if (free <= 0) break;
      free -= 1;
      void go(e);
    }
  }, [go]);
  useEffect(() => {
    pumpRef.current = pump;
  });

  const request = useCallback(
    (text: string, opts?: ManyAsk) => {
      const t = text.trim();
      if (!t) return Promise.resolve<string | null>(null);
      return new Promise<string | null>((resolve) => {
        serial.current += 1;
        const busy = answeringNow.current.size > 0 || behindNow.current > 0 || entries.current.some((x) => x.state !== "failed");
        entries.current.push({ key: `q:${serial.current}`, seq: serial.current, text: t, opts, state: "line", leans: busy && !standsAlone(t), turn: EMPTY_TURN, inId: null, error: null, resolve });
        show();
        pump();
      });
    },
    [pump, show],
  );

  const drop = useCallback(
    (key: string) => {
      const e = entries.current.find((x) => x.key === key);
      if (!e || e.state === "out") return;
      entries.current = entries.current.filter((x) => x !== e);
      if (e.state === "line") e.resolve(null);
      show();
      pump();
    },
    [pump, show],
  );

  const answer = useCallback(
    async (actionId: string, yes: boolean, pin?: string) => {
      if (answeringNow.current.has(actionId)) return null;
      answeringNow.current.add(actionId);
      setAnswering(new Set(answeringNow.current));
      setError(null);
      try {
        const r = await answerTap({ actionId, answer: yes ? "yes" : "no", ...(pin ? { pin } : {}), many: true });
        if (r.ok) take(r.feed);
        else setError(r.error);
        return r.ok ? r.reply : r.error;
      } catch {
        // The server was not reached, or its answer was lost on the way back. Never sent again on a guess (a yes
        // that did arrive would be answered "no longer waiting"): the conversation says where the change stands.
        await sleep(1200);
        const after = await feedNow().catch(() => null);
        if (after) take(after);
        const still = after ? (after.waiting ?? (after.awaiting ? [after.awaiting] : [])).some((a) => a.id === actionId) : true;
        if (!still) return null;
        setError(FAILED);
        return FAILED;
      } finally {
        answeringNow.current.delete(actionId);
        if (alive.current) setAnswering(new Set(answeringNow.current));
        pumpRef.current();
      }
    },
    [take],
  );

  const { feed } = state;
  const board = useMemo(() => boardFrom({ feed, lives: snap.lives, answeringAll: answering, alias: snap.alias }), [feed, snap, answering]);

  // ── what is worked on behind the page: read every few seconds until it is over ──
  const outKeys = useMemo(() => new Set(snap.lives.filter((l) => l.state === "out").map((l) => l.key)), [snap.lives]);
  const behind = useMemo(() => board.tasks.filter((t) => t.state === "working" && !outKeys.has(t.uid)), [board.tasks, outKeys]);
  const watching = behind.length > 0;
  useEffect(() => {
    behindNow.current = behind.length;
    // Nothing is going behind the page any more: a request that waited for it goes.
    if (!behind.length) pumpRef.current();
  }, [behind.length]);
  useEffect(() => {
    if (!watching) return;
    let reading = false;
    const id = setInterval(() => {
      if (reading || document.hidden) return;
      reading = true;
      feedNow()
        .then(take)
        .catch(() => undefined)
        .finally(() => {
          reading = false;
        });
    }, POLL_MS);
    return () => clearInterval(id);
  }, [watching, take]);

  // Back on the page (a phone comes back from another app): the conversation as it is now.
  useEffect(() => {
    const onShow = () => {
      if (!document.hidden) void feedNow().then(take).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [take]);

  // A build that was running and now is not: it landed (said aloud and shown by the screen).
  const building = useRef(new Map<string, string>());
  useEffect(() => {
    const now = new Map<string, string>();
    for (const t of behind) if (t.action) now.set(t.action.id, t.uid);
    for (const [id] of building.current) {
      if (now.has(id)) continue;
      const t = board.tasks.find((x) => x.action?.id === id);
      if (t && (t.state === "done" || t.state === "failed" || t.state === "needs")) setLanded({ uid: t.uid, text: t.text ?? t.title, ok: t.state !== "failed" });
    }
    building.current = now;
  }, [behind, board.tasks]);

  // A DESK CALL THAT WAS PLACED (2026-12-08, board CALLING_CHIP): its card is done the moment the phone rings, and how
  // it went is written to the conversation minutes later (lib/aiDesk/askedCall). So while such a card is young the
  // conversation is read every few seconds, and when its news comes it is said aloud — like a build that landed.
  const callingCards = useMemo(
    () =>
      board.tasks
        .filter((t) => t.chip === CALLING_CHIP && t.action)
        .map((t) => `${t.action!.id}@${t.at}`)
        .join(","),
    [board.tasks],
  );
  const calling = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(callingCards ? callingCards.split(",").map((x) => x.slice(0, x.lastIndexOf("@"))) : []);
    for (const id of calling.current) {
      if (now.has(id)) continue;
      const t = board.tasks.find((x) => x.action?.id === id);
      if (t && t.state === "done" && t.chip !== CALLING_CHIP && t.text) setLanded({ uid: t.uid, text: t.text, ok: true });
    }
    calling.current = now;
  }, [callingCards, board.tasks]);
  useEffect(() => {
    if (!callingCards) return;
    // (a card whose news never came — a call from yesterday — is not waited on for ever)
    const placed = callingCards.split(",").map((x) => Date.parse(x.slice(x.lastIndexOf("@") + 1)));
    const young = () => placed.some((at) => Date.now() - at < CALL_WATCH_MS);
    if (!young()) return;
    let reading = false;
    const id = setInterval(() => {
      if (!young()) return clearInterval(id);
      if (reading || document.hidden) return;
      reading = true;
      feedNow()
        .then(take)
        .catch(() => undefined)
        .finally(() => {
          reading = false;
        });
    }, CALL_POLL_MS);
    return () => clearInterval(id);
  }, [callingCards, take]);

  return { board, request, drop, answer, answering, landed, error, clearError: () => setError(null), stale };
}
