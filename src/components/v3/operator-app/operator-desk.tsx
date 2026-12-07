"use client";

// THE DESK'S OPERATOR SCREEN — the conversation, unless the window is as narrow as a phone (owner, 2026-12-07)
//
// The page (app/(mobile)/operator) sends a phone straight to the board and everything else here. Here it is the
// Blueprint conversation (./operator-app) — and the board (./operator-board) when the window is phone-narrow and the
// browser never said it was a phone (a desk window pulled thin, a phone asking for the "desktop site"). The board's
// code is fetched only then, so a desk does not carry it.

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { OperatorApp } from "@/components/v3/operator-app/operator-app";
import { BOARD_MAX_WIDTH } from "@/components/v3/operator-app/look";

const OperatorBoard = dynamic(() => import("@/components/v3/operator-app/operator-board").then((m) => m.OperatorBoard), { ssr: false });

const NARROW = `(max-width: ${BOARD_MAX_WIDTH}px)`;

function watch(onChange: () => void): () => void {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function OperatorDesk({ named }: { named: boolean }) {
  // (the server cannot see the window: it paints the conversation, and a narrow window swaps on arrival)
  const narrow = useSyncExternalStore(
    watch,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
  return narrow && !named ? <OperatorBoard /> : <OperatorApp />;
}
