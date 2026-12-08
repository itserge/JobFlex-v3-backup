"use client";
// THE DIAL BUTTON ON EVERY PHONE PAGE (2026-11-05, batch 4 — Rev 2): a blue
// square with the microphone in the corner the thumb reaches, mounted by the
// handheld nav so it is on every page (not the Operator's own, which has the
// dial). Tap: the Operator's page, listening. Hold: the sheet opens over this
// page listening while the finger stays down — let go to send, slide off to
// cancel — and the page is still there under it when the sheet closes. Drawn
// only for those who have the Operator (./assistant-row useAssistantDoor).
// Those whose Operator is the new screen (/operator — platform admins while it is
// tested; owner, 2026-12-03: "mobile still same interface on ai operator") go to
// it on a tap and on a hold alike (at rest: that screen is hold-to-talk only for
// now): the sheet over the page is the Operator before it, and they are not shown two.

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Route } from "next";
import { Mic } from "lucide-react";
import { useNavRole } from "@/components/v3/blueprint-shell/nav-role";
import { useAssistantDoor } from "./assistant-row";
import { APP_HREF, MOBILE_HREF, operatorHref } from "./events";
import { unlockVoice } from "@/components/v3/deck-voice/use-deck-speech";
import { OperatorSheet, type OperatorHandle } from "./operator-sheet";
import { useAssistant } from "./use-assistant";
import "./operator.css";

const HOLD_MS = 300;

export function OperatorFab() {
  const { visible, app } = useAssistantDoor();
  const role = useNavRole();
  const pathname = usePathname();
  const router = useRouter();
  const state = useAssistant();
  const [open, setOpen] = useState<"hold" | null>(null);
  const [held, setHeld] = useState(false);
  const sheet = useRef<OperatorHandle>(null);
  const down = useRef<{ x: number; y: number; timer: number } | null>(null);
  const holding = useRef(false);

  if (!visible || role === "INSTALLER" || pathname === MOBILE_HREF || pathname === APP_HREF) return null;

  const onDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    // The finger is down: the one gesture iPhone Safari lets the reply's sound start from (the sheet opens later).
    unlockVoice();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* fine */
    }
    // The new screen has no sheet over the page: a hold is a tap there.
    const timer = app
      ? 0
      : window.setTimeout(() => {
          holding.current = true;
          setHeld(true);
          setOpen("hold");
        }, HOLD_MS);
    down.current = { x: e.clientX, y: e.clientY, timer };
  };
  const onMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = down.current;
    if (!d || !holding.current) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 60) {
      holding.current = false;
      setHeld(false);
      sheet.current?.cancel();
    }
  };
  const onUp = () => {
    const d = down.current;
    down.current = null;
    if (d) window.clearTimeout(d.timer);
    if (holding.current) {
      holding.current = false;
      setHeld(false);
      sheet.current?.release();
      return;
    }
    if (!open) router.push(operatorHref(app, true) as Route);
  };

  return (
    <>
      {open ? <OperatorSheet ref={sheet} state={state} variant="overlay" start={open} onClose={() => setOpen(null)} /> : null}
      <button
        type="button"
        className={`jf-opfab ${held ? "held" : ""}`}
        aria-label={app ? "AI Operator — tap to talk" : "AI Operator — tap to talk, hold to talk here"}
        title="AI Operator"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <Mic />
      </button>
    </>
  );
}
