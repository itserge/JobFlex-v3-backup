"use client";
// THE OPERATOR'S OWN SCREEN · ITS REQUESTS (2026-12-03). The conversation and everything delicate about a request —
// the turn told as it happens, the way back, the build that runs behind, the page's own times — stay where they are
// (../assistant/use-assistant): this adds only what a board needs on top.
//
//  · A LINE. The Operator answers one request at a time (one conversation, one read-back open at once), and the
//    screen never refuses a request for that: one asked while another is out waits its turn — on the board as
//    "Next" — and goes the moment the answer is in. Spoken or typed, in the order asked.
//  · THE BOARD. The conversation, the request that is out and the ones in line, read as cards (lib/assistant/board).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { boardFrom, isAnswerLine, type Board } from "@/lib/assistant/board";
import type { TurnEvent } from "@/lib/assistant/stream";
import type { AssistantState } from "@/components/v3/assistant/use-assistant";

export type AskOpts = { spoken?: boolean; heard?: string | null; onEvent?: (ev: TurnEvent) => void; onReply?: (reply: string) => void };

type Waiting = { id: string; text: string; opts?: AskOpts; resolve: (reply: string | null) => void };

const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

export interface OperatorBoard {
  board: Board;
  /** A request: asked now, or in its turn. The reply's words, or null when it didn't go through or was taken out
   *  of the line. */
  request: (text: string, opts?: AskOpts) => Promise<string | null>;
  /** Take a request out of the line before its turn. */
  drop: (id: string) => void;
  /** Do it / Cancel on a read-back; the reply's words, or null. */
  answer: (actionId: string, yes: boolean, pin?: string) => Promise<string | null>;
  /** The change a yes or a no is on its way for. */
  answering: string | null;
}

export function useOperatorBoard(state: AssistantState): OperatorBoard {
  const [queue, setQueue] = useState<{ id: string; text: string }[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);
  const line = useRef<Waiting[]>([]);
  const serial = useRef(0);
  const pumping = useRef(false);
  const alive = useRef(true);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // The page is going: nobody waits for these any more.
      for (const w of line.current) w.resolve(null);
      line.current = [];
    };
  }, []);

  const show = useCallback(() => setQueue(line.current.map((w) => ({ id: w.id, text: w.text }))), []);

  /** The line, served one at a time: each waits until nothing is out (a request, or a yes on its way). */
  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    try {
      while (alive.current && line.current.length) {
        if (stateRef.current.isBusy()) {
          await sleep(120);
          continue;
        }
        const next = line.current.shift();
        if (!next) break;
        show();
        const reply = await stateRef.current.ask(next.text, next.opts).catch(() => null);
        next.resolve(reply);
      }
    } finally {
      pumping.current = false;
    }
  }, [show]);

  const request = useCallback(
    (text: string, opts?: AskOpts) => {
      const t = text.trim();
      if (!t) return Promise.resolve<string | null>(null);
      return new Promise<string | null>((resolve) => {
        serial.current += 1;
        line.current.push({ id: `q:${serial.current}`, text: t, opts, resolve });
        // On the board only while it truly waits: one asked when nothing is out goes at once.
        if (stateRef.current.isBusy() || line.current.length > 1) show();
        void pump();
      });
    },
    [pump, show],
  );

  const drop = useCallback(
    (id: string) => {
      const i = line.current.findIndex((w) => w.id === id);
      if (i < 0) return;
      const [gone] = line.current.splice(i, 1);
      gone.resolve(null);
      show();
    },
    [show],
  );

  const answer = useCallback(async (actionId: string, yes: boolean, pin?: string) => {
    setAnswering(actionId);
    try {
      // A request may be out this very moment: the yes waits for its answer, never lost to a refusal.
      for (let i = 0; i < 400 && stateRef.current.isBusy(); i++) await sleep(120);
      return await stateRef.current.answer(actionId, yes, pin);
    } finally {
      setAnswering(null);
    }
  }, []);

  const { feed, pending, turn, busy, building } = state;
  // A yes or a no said or typed is on its way like one that was tapped: the change's card says so.
  const onWay = answering ?? (pending && feed?.awaiting && isAnswerLine(pending) ? feed.awaiting.id : null);
  const board = useMemo(() => boardFrom({ feed, pending, turn, queue, answering: onWay, busy: busy || building, split: true }), [feed, pending, turn, queue, onWay, busy, building]);

  return { board, request, drop, answer, answering: onWay };
}
