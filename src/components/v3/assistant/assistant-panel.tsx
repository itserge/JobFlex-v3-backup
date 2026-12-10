"use client";
// THE ASSISTANT · THE DESK PANEL (2026-11-04). Opened by the Assistant row under
// SmartHelp (./assistant-row, event `jf:assistant`); mounted once, beside
// SmartHelp inside SupportWidget, so it exists wherever Help does.
//
// WHERE IT STANDS — SmartHelp's geometry (DESIGN.md):
//   ≥1024px    a 380px panel on the right; the page moves over (globals.css pads <body>
//              while html[data-assistant-open]) so nothing is covered.
//   769–1023   the same panel over the page.
//   ≤768px     no panel: the rows go to the handheld page (/mobile-assistant-v1).
// The two panels share the right edge, so opening one closes the other. Esc (with
// focus inside) and ✕ close it; it stays open across pages.
//
// THE NEW OPERATOR SLIDES OUT HERE TOO (owner, 2026-12-08: "the way I want the AI operator appear on laptop is slide
// out like the AI helper, but on mobile it will be screen appearing on the website"): for those whose Operator is the
// new screen (`app`, ./assistant-row useAssistantDoorAnswer — platform admins while it is tested) this panel IS that
// screen (operator-app, given `panel`), by the same row, plate and event — no new tab. A record it offers opens on the
// page beside it and the panel stays. On a phone it is still the full screen: /operator.
// IT STANDS OVER THE PAGE (owner, 2026-12-09: "AI operator is not supposed to squish the job flex"), AGAINST THE RIGHT
// EDGE, top to bottom (the same day: "move the ai operator on the right side and it will be connected fully to the
// sides"): that panel never moves the page — it marks html[data-operator-open], not data-assistant-open, so
// globals.css pads nothing (it only moves the Help corner left of it) — and shares the right edge with SmartHelp,
// each closing the other (operator-app.css).

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { AudioLines, X } from "lucide-react";
import { useIsHandheld } from "@/components/v3/responsive-shell/use-handheld";
import { OPEN_EVENT as SMARTHELP_OPEN } from "@/components/v3/smarthelp/events";
import { OPEN_EVENT, operatorHref, type OpenDetail } from "./events";
import { useAssistantDoorAnswer } from "./assistant-row";
import { Conversation } from "./conversation";
import { TaskList } from "./task-list";
import { useAssistant } from "./use-assistant";
import s from "./assistant.module.css";

// (the new screen's code is fetched the first time it slides out, not with every page)
const OperatorApp = dynamic(() => import("@/components/v3/operator-app/operator-app").then((m) => m.OperatorApp), { ssr: false });

const WIDE = "(min-width: 1024px)";

function subscribeWide(onChange: () => void) {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const useIsWide = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );

export function AssistantRoot() {
  const router = useRouter();
  const phone = useIsHandheld();
  const wide = useIsWide();
  const titleId = useId();
  const state = useAssistant();
  const { load, warm } = state;
  const [open, setOpen] = useState(false);
  // (`at` tells one hand-over from the next, so the same question handed twice is put in the field again — never sent)
  const [prefill, setPrefill] = useState<{ text: string; at: number } | null>(null);
  // Tasks (2026-11-05): the week's changes in place of the conversation, while the button is on.
  const [showTasks, setShowTasks] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const showing = open && !phone;
  /** Theirs is the new screen: it is what slides out. */
  const app = useAssistantDoorAnswer()?.app === true;

  // A row, anywhere: open it — or, on a phone, go to their Operator's own page.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenDetail>).detail;
      if (window.matchMedia("(max-width: 768px)").matches) {
        router.push(operatorHref(app) as Route);
        return;
      }
      openerRef.current = detail?.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setPrefill(detail?.text ? { text: detail.text, at: Date.now() } : null);
      setOpen(true);
    };
    document.addEventListener(OPEN_EVENT, onOpen);
    return () => document.removeEventListener(OPEN_EVENT, onOpen);
  }, [router, app]);

  // SmartHelp shares the right edge: it opening closes this.
  useEffect(() => {
    const onSmartHelp = () => setOpen(false);
    document.addEventListener(SMARTHELP_OPEN, onSmartHelp);
    return () => document.removeEventListener(SMARTHELP_OPEN, onSmartHelp);
  }, []);

  // The conversation, read each time the panel opens (it lives in the database). The new screen reads its own.
  useEffect(() => {
    if (!showing || app) return;
    load();
    // The first request of a visit was the slow one: the server gets ready while they type or reach for the microphone.
    warm();
  }, [showing, app, load, warm]);
  const { loadTasks } = state;
  useEffect(() => {
    if (showing && showTasks && !app) loadTasks();
  }, [showing, showTasks, app, loadTasks]);

  // The page moves over for the desk panel (globals.css), only while it is drawn — not for the new Operator's, which
  // stands over the page against the right edge and moves nothing.
  useEffect(() => {
    const root = document.documentElement;
    const mark = app ? "data-operator-open" : "data-assistant-open";
    if (showing) root.setAttribute(mark, "");
    else root.removeAttribute(mark);
    return () => root.removeAttribute(mark);
  }, [showing, app]);

  const close = () => {
    setOpen(false);
    setPrefill(null);
    const back = openerRef.current;
    openerRef.current = null;
    // A frame later: the corner plate that may have opened it (support-widget SupportFab) is hidden while the panel
    // is up, and only back once the panel has gone.
    window.requestAnimationFrame(() => {
      if (back?.isConnected) back.focus();
    });
  };

  if (!showing) return null;
  if (app)
    return (
      <OperatorApp
        panel={{
          close,
          // A JobFlex page goes beside it; anything else (never expected) in a tab of its own.
          go: (href) => {
            const to = new URL(href, window.location.href);
            if (to.origin === window.location.origin) router.push(`${to.pathname}${to.search}${to.hash}` as Route);
            else window.open(to.href, "_blank", "noopener,noreferrer");
          },
          prefill,
        }}
      />
    );
  return (
    <div className={s.host} data-nest="">
      <aside
        className={`${s.panel} ${wide ? "" : s.mid}`}
        role="dialog"
        aria-modal={!wide}
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
      >
        <header className={s.head}>
          <span className={s.mark} aria-hidden="true">
            <AudioLines />
          </span>
          <div className={s.headText}>
            <h2 className={s.headName} id={titleId}>
              AI Operator
            </h2>
            <p className={s.headSub}>Ask, or tell JobFlex what to do.</p>
          </div>
          <button type="button" className={`${s.tasksBtn} ${showTasks ? s.tasksOn : ""}`} aria-pressed={showTasks} onClick={() => setShowTasks((v) => !v)}>
            Tasks
          </button>
          <button type="button" className={s.close} aria-label="Close the AI Operator" onClick={close}>
            <X />
          </button>
        </header>
        {showTasks ? (
          <div className={`${s.body} ${s.tasksBody}`}>
            <TaskList
              tasks={state.tasks}
              waitingId={state.feed?.awaiting?.id ?? null}
              busy={state.busy}
              onAnswer={async (id, yes, pin) => {
                await state.answer(id, yes, pin);
                state.loadTasks();
              }}
            />
          </div>
        ) : (
          <div className={s.body}>
            <Conversation state={state} prefill={prefill?.text ?? null} autoFocus variant="panel" />
          </div>
        )}
      </aside>
    </div>
  );
}
