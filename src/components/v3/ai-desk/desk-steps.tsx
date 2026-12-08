"use client";
// THE AI DESK — one piece for the desk pane and the handheld page. Blueprint since 2026-10-16 (owner: "it looks like
// another product — bring it to the JobFlex Blueprint"):
//   · the state, one line in the status tones (desk-overview.ts says which);
//   · one strip — the desk's number, minutes left (opens the minutes), calls this month, the voice;
//   · the setup as a checklist (owner, 2026-10-16: "a person will not understand that you have to click on those
//     things"). One framed card, a row per step — Phone & forwarding, Your business, Booking, Voice & test — each a
//     full-width button that says what it does ("Open" / "Close" and a chevron). The open step's part unfolds right
//     under its own row, so the click and what it opened sit together. It opens on the first thing not done.
//   · Minutes, opened from the strip, as its own card under the checklist.
// Every part stays mounted, so what is typed in one survives a look at another.
import { useEffect, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowRight, Building2, CalendarDays, Check, CheckCircle2, ChevronDown, Copy, Mic, Phone, Timer } from "lucide-react";

import type { DeskFaq } from "@/lib/aiDesk/profile";
import type { SmsRegistrationView } from "@/lib/sms/registrationShared";
import { DESK_COPY as C, type DeskSettingsData } from "@/components/v3/settings-blueprint/settings-data";
import { setDeskPaused } from "@/actions/aiDesk";
import { deskOverview, deskTasks, firstTab, pausedTo, SETUP_TABS, type DeskTab, type TabState } from "./desk-overview";
import { DeskBooking } from "./desk-booking";
import { CompanyClockNotice, useClockAsk } from "../company-clock/company-clock-notice";
import { DeskBrief } from "./desk-brief";
import { DeskLeadCalls } from "./desk-lead-calls";
import { DeskCallBacks } from "./desk-call-backs";
import { DeskMinutes } from "./desk-minutes";
import { DeskNumbers } from "./desk-numbers";
import { DeskVoiceAndTest } from "./desk-voice";
import { useDeskNumber } from "./use-desk-number";
import s from "./ai-desk.module.css";

const TABS: DeskTab[] = ["numbers", "business", "booking", "voice", "minutes"];
const TAB_KEY = "jf-desk-tab";
/** Under this many minutes the strip's figure turns amber (the minutes card warns at lib/aiDesk LOW_MINUTES_SECONDS). */
const FEW_MINUTES = 50;
/** Set once the page has hydrated: a desk built after that (the settings page rebuilding at another width) may read
 *  the tab this browser picked; the first, server-drawn one must not, or it would not match the server's HTML. */
let pageHydrated = false;
function rememberedTab(): DeskTab | null {
  if (typeof window === "undefined" || !pageHydrated) return null;
  try {
    const t = window.sessionStorage.getItem(TAB_KEY);
    return t && (TABS as string[]).includes(t) ? (t as DeskTab) : null;
  } catch {
    return null;
  }
}
const META: Record<DeskTab, { title: string; sub: string; Icon: typeof Phone }> = {
  numbers: { title: C.tabNumbers, sub: C.step1Sub, Icon: Phone },
  business: { title: C.tabBusiness, sub: C.step2Sub, Icon: Building2 },
  booking: { title: C.tabBooking, sub: C.step3Sub, Icon: CalendarDays },
  voice: { title: C.tabVoice, sub: C.step4Sub, Icon: Mic },
  minutes: { title: C.minutesTitle, sub: C.minutesSub, Icon: Timer },
};

/** A status stamp: the tone's frame, its soft fill, the words in caps. */
function Stamp({ state }: { state: TabState }) {
  return (
    <span className={s.chip} data-tone={state.tone} data-step-chip>
      {state.words}
    </span>
  );
}

/** A step's stamp in the checklist: done, its count to check, or what is left. */
function stepState(k: (typeof SETUP_TABS)[number], done: boolean, tab: TabState): TabState {
  if (done) return { tone: "done", words: C.stepDone };
  if (k === "numbers" && tab.tone === "check") return { tone: "check", words: C.checkThis };
  if (tab.tone === "check" || tab.tone === "warn") return tab;
  if (k === "voice") return tab;
  return { tone: "todo", words: C.stepTodo };
}

function CopyNumber({ number }: { number: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={s.iconBtn}
      aria-label={copied ? C.copied : `${C.copy} ${number}`}
      title={copied ? C.copied : C.copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(number);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check size={14} strokeWidth={2.4} aria-hidden /> : <Copy size={14} strokeWidth={2.2} aria-hidden />}
    </button>
  );
}

export function DeskSteps({
  desk,
  registration,
  onNumber,
  intro,
}: {
  desk: DeskSettingsData;
  registration: SmsRegistrationView | null;
  onNumber?: () => void;
  /** The pane's one line, where the host draws no pane head of its own (the handheld page). */
  intro?: string;
}) {
  const search = useSearchParams();
  const number = registration?.number ?? desk.assigned?.number ?? null;
  const [written, setWritten] = useState(desk.steps.profile);
  const [samples, setSamples] = useState<DeskFaq[]>([]);
  // The preset's highlighted parts: "Your business" reads "3 to check" until they are looked at.
  const [toCheck, setToCheck] = useState(desk.profile ? desk.review.length : 0);
  // Pause (2026-11-11): the owner's off switch, on the status line. Pausing asks first; turning back on doesn't.
  const router = useRouter();
  const [paused, setPaused] = useState(desk.paused);
  const [pauseAsk, setPauseAsk] = useState(false);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseErr, setPauseErr] = useState("");
  const numberAsk = useDeskNumber();
  const togglePause = async (next: boolean) => {
    setPauseBusy(true);
    setPauseErr("");
    try {
      const r = await setDeskPaused(next);
      if (r.ok) {
        setPaused(r.paused);
        setPauseAsk(false);
        router.refresh();
      } else setPauseErr(r.error);
    } catch {
      setPauseErr("Couldn't save. Try again.");
    } finally {
      setPauseBusy(false);
    }
  };
  const clockAsk = useClockAsk(desk.clock);
  const o = deskOverview({ ...desk, paused }, number, toCheck, written, clockAsk);
  // The lights (2026-11-26): what the desk can do on a call right now, each with why not.
  const tasks = deskTasks({ ...desk, paused }, number, clockAsk);
  // A rebuild of the page (another width) keeps the tab picked since it loaded; a fresh load reads the address.
  const [tab, setTab] = useState<DeskTab>(() => rememberedTab() ?? firstTab(o, typeof window !== "undefined" ? window.location.search : search ? `?${search.toString()}` : ""));
  // Every step starts closed (owner, 2026-10-17) unless the address names one (?step=, back from a minutes purchase).
  // A click on the open step's row folds it; picking any part opens it again.
  const [folded, setFolded] = useState(() => {
    const q = typeof window !== "undefined" ? window.location.search : search ? `?${search.toString()}` : "";
    return !/[?&](step|pack_paid)=/.test(q);
  });
  useEffect(() => {
    pageHydrated = true;
  }, []);

  // The tab goes in the address too, so a reload — or the page rebuilding itself at another width — keeps it.
  const pick = (t: DeskTab) => {
    setTab(t);
    setFolded(false);
    try {
      window.sessionStorage.setItem(TAB_KEY, t);
    } catch {
      /* private mode: the tab still changes */
    }
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("step", t);
      window.history.replaceState(window.history.state, "", u.toString());
    } catch {
      /* the tab still changes */
    }
  };
  const go = (t: DeskTab, then?: string) => {
    pick(t);
    window.setTimeout(() => {
      const el = (then && document.getElementById(then)) || document.getElementById(t === "minutes" ? "desk-panel-minutes" : `desk-tab-${t}`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  };
  const isOpen = (t: DeskTab) => tab === t && !folded;

  const phone = desk.businessPhone ?? "";
  const b = desk.minutes.balance;
  const minutesLeft = Math.max(0, Math.floor(b.remainingSeconds / 60));
  const minutesTone = b.out ? "bad" : b.low || minutesLeft < FEW_MINUTES ? "warn" : undefined;
  // One click, no form (owner, 2026-11-22): the number is bought and answers calls within a minute. `onNumber` (the
  // way to Texting) stays for changing a number the desk already has.
  const getNumber = (
    <button type="button" className={s.btn} onClick={numberAsk.get} disabled={numberAsk.busy} data-desk-get-number>
      {numberAsk.busy ? C.gettingNumber : C.getNumber}
    </button>
  );

  // The one next thing to do: the first step not done, or — all four done — a call to the desk. Drawn only while
  // that step is not already the open one, so it never points at what is in front of you.
  const nextBtn = o.next ? (
    isOpen(o.next) ? null : (
      <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => go(o.next!)} data-desk-next>
        {C.continueTo(META[o.next].title)}
        <ArrowRight size={15} strokeWidth={2.4} aria-hidden />
      </button>
    )
  ) : (
    <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => go("voice", "desk-test")} data-desk-next>
      <Mic size={15} strokeWidth={2.4} aria-hidden />
      {C.callTheDesk}
    </button>
  );

  const body = (k: DeskTab) => (
    <>
      {k === "numbers" ? <DeskNumbers desk={desk} registration={registration} onNumber={onNumber} ask={numberAsk} /> : null}
      {k === "business" ? (
        <DeskBrief
          desk={desk}
          onWritten={(xs) => {
            setWritten(true);
            setSamples(xs);
          }}
          onReview={setToCheck}
        />
      ) : null}
      {k === "booking" ? <DeskBooking desk={desk} /> : null}
      {k === "voice" ? <DeskVoiceAndTest desk={desk} samples={samples} /> : null}
      {k === "minutes" ? <DeskMinutes desk={desk} /> : null}
    </>
  );

  // data-nest: out of the shell's (0,1,0) margin/padding reset (dashboard-blueprint/blueprint.module.css), which the
  // production build emits after this module and which then zeroed every single-class rule here (2026-10-16).
  return (
    <div className={s.desk} data-desk-steps data-nest="">
      {intro ? <p className={s.intro}>{intro}</p> : null}

      {/* which clock the desk tells callers (2026-11-25): asked once, when nobody chose the company's */}
      <CompanyClockNotice clock={desk.clock} canManage={desk.canManage} where="desk" />

      {/* the state: amber while something stands between the desk and the calls, green once it answers */}
      {o.forwardingPending && !paused ? (
        <div className={s.notice} data-tone="warn" role="note" data-desk-fwd-banner data-desk-live>
          <AlertTriangle size={18} strokeWidth={2.2} aria-hidden />
          <span>{C.fwdBanner(phone)}</span>
          <button type="button" className={s.btn} onClick={() => go("numbers", "desk-forward")} data-desk-fwd-show>
            {C.fwdBannerBtn}
          </button>
        </div>
      ) : (
        <div className={s.notice} data-tone={o.status.tone} role="status" data-desk-live>
          {o.status.tone === "live" ? <CheckCircle2 size={18} strokeWidth={2.2} aria-hidden /> : <AlertTriangle size={18} strokeWidth={2.2} aria-hidden />}
          <span>{o.status.words}</span>
          {!number && desk.assistantOnPlan ? getNumber : null}
          {number && desk.assistantOnPlan && desk.canManage ? (
            paused ? (
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={pauseBusy} onClick={() => void togglePause(false)} data-desk-resume>
                {C.resume}
              </button>
            ) : pauseAsk ? null : (
              <button type="button" className={s.btn} disabled={pauseBusy} onClick={() => setPauseAsk(true)} data-desk-pause>
                {C.pause}
              </button>
            )
          ) : null}
        </div>
      )}
      {pauseAsk && !paused ? (
        <div className={s.confirm} role="alertdialog" aria-label={C.pause} data-desk-pause-confirm>
          <span>{C.pauseSure(pausedTo(desk))}</span>
          <span className={s.acts}>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={pauseBusy} onClick={() => void togglePause(true)} data-desk-pause-yes>
              {C.pauseYes}
            </button>
            <button type="button" className={s.btn} disabled={pauseBusy} onClick={() => setPauseAsk(false)}>
              {C.cancel}
            </button>
          </span>
        </div>
      ) : null}
      {pauseErr ? (
        <p className={`${s.note} ${s.noteErr}`} role="alert">
          {pauseErr}
        </p>
      ) : null}
      {/* The open Phone & forwarding step says the error under its own button; here only when it is closed. */}
      {numberAsk.error && !isOpen("numbers") ? (
        <p className={`${s.note} ${s.noteErr}`} role="alert" data-desk-number-error>
          {numberAsk.error}
        </p>
      ) : numberAsk.note ? (
        <p className={s.note} role="status" data-desk-number-note>
          {numberAsk.note}
        </p>
      ) : null}

      {/* the strip */}
      <dl className={s.strip} data-desk-overview aria-label={C.overviewLabel}>
        <div className={s.cell} data-cell="number">
          <dt>{C.statNumber}</dt>
          <dd className={s.cellNumber}>
            <span className={s.mono} data-desk-hero-number>
              {number ?? "—"}
            </span>
            {number ? <CopyNumber number={number} /> : null}
          </dd>
        </div>
        <div className={s.cell} data-cell="minutes" data-tone={minutesTone}>
          <dt>{C.statMinutes}</dt>
          <dd>
            <button
              type="button"
              className={s.cellBtn}
              id="desk-tab-minutes"
              aria-controls="desk-panel-minutes"
              aria-expanded={isOpen("minutes")}
              onClick={() => (isOpen("minutes") ? setFolded(true) : go("minutes"))}
              data-desk-tab="minutes"
            >
              <span className={s.big}>{minutesLeft}</span>
              <span className={s.unit}>min</span>
              <ArrowRight size={15} strokeWidth={2.2} aria-hidden />
            </button>
          </dd>
        </div>
        <div className={s.cell} data-cell="calls">
          <dt>{C.statCalls}</dt>
          <dd>
            <span className={s.big}>{desk.use.calls}</span>
          </dd>
        </div>
        <div className={s.cell} data-cell="voice">
          <dt>{C.statVoice}</dt>
          <dd>
            <span className={`${s.big} ${s.bigWord}`}>{desk.voice}</span>
          </dd>
        </div>
      </dl>

      {/* THE LIGHTS (2026-11-26, the desk audit's "readiness per task instead of 4 of 4"): one row per thing the desk
          does on a call — ready, not now, or off — with the reason, and the step that fixes it one press away. The
          state is said in words on the stamp, never by colour alone. */}
      {tasks.length ? (
        <section className={s.tasks} aria-labelledby="desk-tasks-t" data-desk-tasks>
          <header className={s.tasksHead}>
            <div className={s.tasksTitles}>
              <h3 id="desk-tasks-t">{C.tasksTitle}</h3>
              <p className={s.note}>{C.tasksSub}</p>
            </div>
            <span className={s.count} data-desk-tasks-count>
              {C.tasksCount(tasks.filter((t) => t.light === "ok").length, tasks.length)}
            </span>
          </header>
          <ul className={s.taskList}>
            {tasks.map((t) => (
              <li key={t.key} className={s.task} data-task={t.key} data-light={t.light}>
                <span className={s.chip} data-tone={t.light === "ok" ? "done" : t.light === "warn" ? "check" : undefined} data-task-light>
                  {t.light === "ok" ? "Ready" : t.light === "warn" ? "Not now" : "Off"}
                </span>
                <span className={s.taskText}>
                  <b className={s.taskName}>{t.label}</b>
                  <span className={s.taskWords}>{t.words}</span>
                </span>
                {t.tab && t.light !== "ok" ? (
                  <button type="button" className={`${s.btn} ${s.taskGo}`} onClick={() => go(t.tab!)} data-task-go={t.tab}>
                    {C.tasksOpen(META[t.tab].title)}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* the setup: a checklist, every step a row that opens its part right under it */}
      <section className={s.setup} aria-labelledby="desk-setup-t" id="desk-panels">
        <header className={s.setupHead}>
          <div className={s.setupTitles}>
            <h3 id="desk-setup-t">{C.checklistTitle}</h3>
            <div className={s.progress}>
              <span className={s.count}>{C.progressWords(o.count)}</span>
              <span
                className={s.fill}
                role="progressbar"
                aria-label={C.tabsLabel}
                aria-valuemin={0}
                aria-valuemax={SETUP_TABS.length}
                aria-valuenow={o.count}
                style={{ "--p": o.count / SETUP_TABS.length } as CSSProperties}
              >
                <span />
              </span>
            </div>
          </div>
          {nextBtn}
        </header>
        <ol className={s.steps}>
          {SETUP_TABS.map((k, i) => {
            const open = isOpen(k);
            const m = META[k];
            const done = o.done[k];
            return (
              <li key={k} className={s.step} data-open={open ? "1" : "0"} data-state={done ? "done" : k === o.next ? "now" : "todo"}>
                <button
                  type="button"
                  className={s.stepBtn}
                  id={`desk-tab-${k}`}
                  aria-expanded={open}
                  aria-controls={`desk-panel-${k}`}
                  data-desk-tab={k}
                  data-done={done ? "1" : "0"}
                  onClick={() => (open ? setFolded(true) : pick(k))}
                >
                  <span className={s.stepN} aria-hidden>
                    {done ? <Check size={16} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={s.stepText}>
                    <b className={s.stepName}>{m.title}</b>
                    {open ? <span className={s.stepSub}>{m.sub}</span> : null}
                  </span>
                  <Stamp state={stepState(k, done, o.tabs[k])} />
                  <span className={s.stepGo} aria-hidden>
                    <span className={s.stepGoText}>{open ? C.stepClose : C.stepOpen}</span>
                    <ChevronDown size={16} strokeWidth={2.4} />
                  </span>
                </button>
                <div
                  role="region"
                  id={`desk-panel-${k}`}
                  aria-labelledby={`desk-tab-${k}`}
                  hidden={!open}
                  className={s.stepBody}
                  data-desk-panel={k}
                  data-desk-step={i + 1}
                  data-done={done ? "1" : "0"}
                >
                  <div className={s.panelBody}>{body(k)}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Call new leads (2026-10-31): the desk dials the leads nobody reached — off until the owner turns it on */}
      <DeskLeadCalls desk={desk} />

      {/* Call backs (2026-11-23): a caller asks "call me back in five minutes" — the desk places that call itself */}
      <DeskCallBacks desk={desk} />

      {/* Minutes, opened from the strip */}
      <section
        role="region"
        id="desk-panel-minutes"
        aria-labelledby="desk-panel-minutes-t"
        hidden={!isOpen("minutes")}
        className={s.panel}
        data-desk-panel="minutes"
      >
        <header className={s.panelHead}>
          <Timer size={18} strokeWidth={2.2} aria-hidden className={s.panelIcon} />
          <div className={s.panelTitles}>
            <h3 id="desk-panel-minutes-t">{META.minutes.title}</h3>
            <p>{META.minutes.sub}</p>
          </div>
          <Stamp state={o.tabs.minutes} />
        </header>
        <div className={s.panelBody}>{body("minutes")}</div>
      </section>
    </div>
  );
}
