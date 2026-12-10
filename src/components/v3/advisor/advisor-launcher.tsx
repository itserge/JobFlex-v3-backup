"use client";

// BUSINESS ADVISOR · THE FLOATING BUTTON (2026-11-24, stage 12 part 1). Mounted by app/dashboard/layout OUTSIDE the
// shell (so a phone's handheld pages carry it too), and only for a person the server let in: canUseAdvisor and not a
// limited seat. A small `Advisor` button in the bottom-right corner, stacked above whatever stands there (Help, the
// AI Operator's dial — lib/advisor/launcher cornerBottom). It opens a panel with Talk / Type / Open full Advisor:
//   · the question goes to the same action as the full page's "Ask me a question" (askAdvisor) — the same thread,
//     the same checks, the same daily limit — so the full page shows the same answer;
//   · "Open full Advisor" opens a NEW TAB on Talk, so the page underneath keeps anything not yet saved (FLOAT-02);
//   · closing stops the microphone, and what was typed is kept for reopening (FLOAT-03); the microphone is the
//     shared one (lib/micOwner via useAdvisorMic), so it never runs at the same time as the Operator's (FLOAT-04);
//   · it stands aside on the Advisor's own page, with a phone's keyboard up, under a pop-up or SmartHelp's or the
//     Operator's panel, and when hidden for today (FLOAT-05);
//   · a change of company or person clears it (FLOAT-07).
// It reads no page yet and says so.

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { askAdvisor } from "@/actions/advisor";
import { QUESTION_MAX, QUESTION_MIN, type DecisionView } from "@/lib/advisor/decision";
import { PAGE_NAME, PAGE_OFFER, pageOf, type PageRef } from "@/lib/advisor/page";
import { FULL_ADVISOR_HREF, FULL_IN_NEW_TAB, HIDDEN_TODAY, LAUNCHER_REST_DESK, LAUNCHER_REST_PHONE, NO_PAGE_CONTEXT, cornerBottom, dayOf, draftKey, hideKey, keyboardUp, standAside, type Box } from "@/lib/advisor/launcher";
import { MIC_WORDS, TAKE_MAX_SECONDS, clock, joinWords } from "@/lib/advisor/voice";
import s from "./advisor-launcher.module.css";
import { useAdvisorMic } from "./use-advisor-mic";

type Shown = DecisionView & { madeLabel: string };
const noSubscribe = () => () => {};
/** The controls already in the corner: Help's plate and the AI Operator's dial on a phone. */
const CORNER = ".jfsup-fab, .jf-opfab";
const PANELS = "html[data-smarthelp-open], html[data-assistant-open], html[data-operator-open]";

const read = (k: string): string | null => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* a private window: it simply is not kept */
  }
};

export function AdvisorLauncher({ scope }: { scope: string }) {
  const path = usePathname() ?? "";
  // Read only in the browser, after the page is drawn (the server cannot see this person's browser).
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [open, setOpen] = useState(false);
  const [hideTick, setHideTick] = useState(0);
  const [justHid, setJustHid] = useState(false);
  const [bottom, setBottom] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [modal, setModal] = useState(false);
  const [panel, setPanel] = useState(false);
  const [words, setWords] = useState("");
  const [spoken, setSpoken] = useState(false);
  const [answer, setAnswer] = useState<Shown | null>(null);
  // The page the panel was opened on, if it is one the Advisor can read (lib/advisor/page), and whether the person
  // ticked "Ask about this …". Nothing is assumed: unticked until they tick it.
  const [page, setPage] = useState<PageRef | null>(null);
  const [usePage, setUsePage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const mic = useAdvisorMic((heard) => {
    setWords((typed) => joinWords(typed, heard).slice(0, QUESTION_MAX));
    setSpoken(true);
    setError(null);
  }, "The Business Advisor (floating button)");

  // A new person or company remounts this whole button (the layout keys it by both), so nothing of the last one
  // stays (FLOAT-07). The hidden-for-today mark and what was typed are this browser's own, read when needed.
  // `hideTick` changes when this browser hides or shows it, so the mark is read again then.
  const hiddenToday = mounted && hideTick >= 0 && read(hideKey(dayOf(new Date()))) === "1";
  useEffect(() => {
    write(draftKey(scope), words.trim() ? words : null);
  }, [scope, words]);
  // A page change closes the panel (and with it the microphone, below).
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }

  // Where it stands, and whether it stands aside — measured on the page, a few times a second while it is shown.
  useEffect(() => {
    const measure = () => {
      const phone = window.matchMedia("(max-width: 768px)").matches;
      const boxes: Box[] = [...document.querySelectorAll<HTMLElement>(CORNER)].map((el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return st.display === "none" || st.visibility === "hidden" ? { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 } : { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      });
      setBottom(cornerBottom(boxes, window.innerWidth, window.innerHeight, phone ? LAUNCHER_REST_PHONE : LAUNCHER_REST_DESK));
      setKeyboard(phone && keyboardUp(window.visualViewport?.height ?? null, window.innerHeight));
      setPanel(document.querySelector(PANELS) !== null);
      // A pop-up counts only while it is really on the screen: some pages keep their closed sheets mounted, pushed
      // below the screen or faded out.
      setModal(
        [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], dialog[open]')].some((d) => {
          if (sheet.current?.contains(d)) return false;
          const r = d.getBoundingClientRect();
          const st = getComputedStyle(d);
          return r.width > 0 && r.height > 0 && r.top < window.innerHeight - 1 && r.bottom > 1 && st.visibility !== "hidden" && st.display !== "none" && st.pointerEvents !== "none" && Number(st.opacity) > 0.05;
        }),
      );
    };
    measure();
    const t = window.setInterval(measure, 400);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);

  const aside = standAside({ path, keyboard, modal: modal && !open, panel, hiddenToday });
  // The microphone as it is now, for `close` — which stays the same function, so opening the panel is the only
  // thing that moves the focus.
  const micNow = useRef(mic);
  useEffect(() => {
    micNow.current = mic;
  });
  const close = useCallback(() => {
    setOpen(false);
    // No microphone stays on behind a closed panel (FLOAT-03): a recording is cancelled, a heard one stays in the box.
    const m = micNow.current;
    if (m.state === "recording" || m.state === "asking") m.cancel();
    window.requestAnimationFrame(() => button.current?.focus());
  }, []);
  useEffect(() => {
    if (!open && (mic.state === "recording" || mic.state === "asking")) mic.cancel();
  }, [open, mic]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    window.requestAnimationFrame(() => (sheet.current?.querySelector<HTMLElement>("textarea") ?? sheet.current?.querySelector<HTMLElement>("button"))?.focus());
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const ask = () =>
    start(async () => {
      setError(null);
      try {
        const res = await askAdvisor(words, spoken ? "voice" : "text", page && usePage ? page : null);
        if (!res.ok) return setError(res.error);
        setAnswer(res.decision);
        setWords("");
        setSpoken(false);
        mic.rest();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const openSheet = () => {
    // What was typed before (on this page or another) is back in the box.
    if (!words) setWords(read(draftKey(scope)) ?? "");
    const here = pageOf(window.location.pathname, window.location.search);
    if (here?.id !== page?.id) setUsePage(false);
    setPage(here);
    setOpen(true);
  };
  const hideForToday = () => {
    write(hideKey(dayOf(new Date())), "1");
    setHideTick((n) => n + 1);
    setJustHid(true);
    close();
  };

  if (aside === "own-page" || !mounted) return null;
  if (aside === "hidden")
    return justHid ? (
      <p className={s.hiddenNote} role="status" style={{ bottom: bottom ?? undefined }} data-advisor-launcher-hidden>
        {HIDDEN_TODAY}{" "}
        <button
          type="button"
          onClick={() => {
            write(hideKey(dayOf(new Date())), null);
            setHideTick((n) => n + 1);
            setJustHid(false);
          }}
          data-advisor-launcher-unhide
        >
          Show it again
        </button>
      </p>
    ) : null;
  const standing = aside === null || open;

  return (
    <div className={s.root} data-advisor-launcher data-open={open ? "yes" : "no"} data-aside={aside ?? "no"} style={{ "--advisor-bottom": `${bottom ?? LAUNCHER_REST_DESK}px` } as React.CSSProperties}>
      {open ? (
        <div className={s.sheet} ref={sheet} role="dialog" aria-modal="false" aria-labelledby="advisor-launcher-title" data-advisor-sheet aria-busy={busy}>
          <div className={s.sheetHead}>
            <b id="advisor-launcher-title">Business Advisor</b>
            <button className={s.quiet} type="button" onClick={close} data-advisor-sheet-close>
              Close
            </button>
          </div>
          {page ? (
            <div className={s.context} data-advisor-context={page.kind}>
              <p>{PAGE_OFFER(page.kind)}</p>
              <label className={s.tick}>
                <input type="checkbox" checked={usePage} disabled={busy} onChange={(e) => setUsePage(e.target.checked)} data-advisor-use-page />
                <span>Ask about this {PAGE_NAME[page.kind]}</span>
              </label>
            </div>
          ) : (
            <p className={s.context} data-advisor-context="none">
              {NO_PAGE_CONTEXT}
            </p>
          )}
          {answer ? (
            <div className={s.answer} data-advisor-sheet-answer data-case={answer.caseId}>
              <span className={s.lab}>You asked · {answer.madeLabel}</span>
              <p className={s.asked}>“{answer.question}”</p>
              {answer.page ? (
                <span className={s.lab} data-advisor-sheet-page={answer.page}>
                  About this {answer.page} — read from JobFlex
                </span>
              ) : null}
              <p className={s.said}>{answer.answer}</p>
              <span className={s.lab}>What I would do first</span>
              <p>{answer.first.title}</p>
              <a className={s.btn} href={FULL_ADVISOR_HREF} target="_blank" rel="noopener" data-advisor-sheet-more>
                See the whole answer
              </a>
            </div>
          ) : null}
          <div className={s.talkRow} data-advisor-sheet-mic data-mic-state={mic.state}>
            {mic.state === "recording" ? (
              <>
                <span className={s.rec} aria-hidden="true" />
                <span className={s.micText}>
                  <b>Recording</b> {clock(mic.seconds)} of {clock(TAKE_MAX_SECONDS)}
                </span>
                <button className={`${s.btn} ${s.primary}`} type="button" onClick={mic.stop} data-mic-stop>
                  Stop
                </button>
                <button className={s.quiet} type="button" onClick={mic.cancel} data-mic-cancel>
                  Cancel
                </button>
              </>
            ) : mic.state === "processing" ? (
              <span className={s.micText}>{MIC_WORDS.processing}</span>
            ) : mic.state === "asking" ? (
              <>
                <span className={s.micText}>{MIC_WORDS.asking}</span>
                <button className={s.quiet} type="button" onClick={mic.cancel} data-mic-cancel>
                  Cancel
                </button>
              </>
            ) : mic.state === "failed" ? (
              <>
                <span className={s.micText}>Your recording is still here.</span>
                <button className={`${s.btn} ${s.primary}`} type="button" onClick={mic.retry} data-mic-retry>
                  Try again
                </button>
                <button className={s.quiet} type="button" onClick={mic.discard} data-mic-discard>
                  Discard it
                </button>
              </>
            ) : mic.state === "unsupported" ? (
              <span className={s.micText}>{MIC_WORDS.unsupported}</span>
            ) : (
              <button className={`${s.btn} ${s.primary} ${s.talk}`} type="button" disabled={busy} onClick={mic.start} data-mic-start>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3.5h6v10H9z" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
                </svg>
                Talk
              </button>
            )}
          </div>
          {mic.message && mic.state !== "processing" && mic.state !== "asking" && mic.state !== "unsupported" ? (
            <p className={mic.trouble ? s.error : s.note} role={mic.trouble ? "alert" : "status"} data-mic-message>
              {mic.message}
            </p>
          ) : null}
          <label className={s.field}>
            <span>{mic.state === "heard" ? "What I heard — fix anything" : "Or type your question"}</span>
            <textarea
              value={words}
              rows={3}
              maxLength={QUESTION_MAX}
              disabled={busy}
              onChange={(e) => {
                setWords(e.target.value);
                if (!e.target.value.trim()) {
                  setSpoken(false);
                  mic.rest();
                }
              }}
              placeholder={page?.kind === "job" ? "For example: Is this job on track for money?" : page?.kind === "proposal" ? "For example: Why hasn't this been accepted yet?" : "For example: Should I hire a third crew?"}
              data-advisor-sheet-words
            />
          </label>
          {busy ? (
            <p className={s.note} role="status" data-advisor-sheet-thinking>
              Thinking it through. This can take up to a minute.
            </p>
          ) : null}
          {error ? (
            <p className={s.error} role="alert" data-advisor-sheet-error>
              {error}
            </p>
          ) : null}
          <div className={s.row}>
            <button className={`${s.btn} ${s.primary}`} type="button" disabled={busy || words.trim().length < QUESTION_MIN} onClick={ask} data-advisor-sheet-ask>
              {busy ? "Working…" : "Ask"}
            </button>
            <a className={s.btn} href={FULL_ADVISOR_HREF} target="_blank" rel="noopener" data-advisor-sheet-full>
              Open full Advisor
            </a>
          </div>
          <p className={s.fine}>
            {FULL_IN_NEW_TAB} The same conversation as the full page. Nothing in JobFlex is changed.
          </p>
          <button className={s.quiet} type="button" onClick={hideForToday} data-advisor-launcher-hide>
            Hide the button for today
          </button>
        </div>
      ) : null}
      {standing ? (
        <button
          ref={button}
          className={s.fab}
          type="button"
          aria-expanded={open}
          aria-label={open ? "Close the Business Advisor" : "Open the Business Advisor"}
          onClick={() => (open ? close() : openSheet())}
          data-advisor-launcher-button
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V17h5.2v-1.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
            <path d="M9.8 20h4.4" />
          </svg>
          <span>Advisor</span>
        </button>
      ) : null}
    </div>
  );
}
