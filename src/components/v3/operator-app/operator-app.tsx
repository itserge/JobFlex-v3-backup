"use client";
// THE OPERATOR'S OWN SCREEN (2026-12-03) — /operator, platform admins only until the owner opens it. The owner, with
// two demos (a picture of a task board in neon, and a calm glass voice screen): "here is the demo version of AI
// operator that is going to be API connected with JobFlex, and later on this interface we're gonna be uploading in
// App Store … when the results coming back it should show as well, and offer to open it, actual proposal or deck or
// anything … see which one is better and maybe combine, get the best out of two."
//
// What was taken from each. From the glass one: the layout — a voice-first home with the orb, three pages (Voice,
// Results, Needs you), the bell for the activity, a dock with the microphone and the keyboard, result cards that
// offer the next step, a note when a result arrives. From the task board: every request as a card with its state in
// its own colour (working, next, needs you, done, didn't go), a build's real progress, and the count line.
//
// Nothing here is a second Operator: the same conversation, engine, ears and voice as the sheet (../assistant) —
// read as a board (lib/assistant/board). No pause button: a request cannot be paused, so none pretends to; one still
// waiting its turn can be taken out of the line.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock,
  ArrowUpRight,
  AudioLines,
  Bell,
  CalendarDays,
  Check,
  CircleAlert,
  CircleCheck,
  DollarSign,
  FileText,
  FolderKanban,
  Hammer,
  HardHat,
  Keyboard,
  Loader2,
  MessageSquareText,
  Mic,
  MoreHorizontal,
  Send,
  Sparkles,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAssistant } from "@/components/v3/assistant/use-assistant";
import { APP_HREF, CLASSIC_HREF } from "@/components/v3/assistant/events";
import { PIN_TOOLS, SPEECH_LANGS, TOOL_LABEL } from "@/lib/assistant/shared";
import { TRY_SAYING, countLine, tookWords, type BoardKind, type BoardState, type BoardTask } from "@/lib/assistant/board";
import { useOperatorBoard } from "./use-operator-board";
import { useOperatorVoice, type VoicePhase } from "./use-operator-voice";
import "./operator-app.css";

type Tab = "voice" | "results" | "needs";
type Sheet = null | "type" | "activity" | "menu";

const KIND_WORD: Record<BoardKind, string> = { proposal: "Proposals", schedule: "Schedule", money: "Money", people: "People", project: "Projects", crew: "Crew", build: "Estimates", reminder: "Reminders", answer: "Answers" };

const PHASE_WORD: Record<VoicePhase, string> = { off: "Ready", connecting: "Connecting", listening: "Listening", hearing: "Hearing you", writing: "Writing it down", working: "Working", speaking: "Speaking" };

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

function when(iso: string): string {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${t}`;
}

/** What a working card says it is doing right now. */
function workingLine(t: BoardTask): string {
  if (t.progress) return t.progress.label;
  const now = t.steps.find((s) => !s.done) ?? t.steps[t.steps.length - 1];
  if (now) return `${now.done ? "Checked" : "Checking"} · ${now.label}`;
  return t.line ?? (t.state === "next" ? "Goes as soon as the one before is answered." : "Starting…");
}

export function OperatorApp({ talk = false }: { talk?: boolean }) {
  const state = useAssistant();
  const { board, request, drop, inLine, answer, answering } = useOperatorBoard(state);
  const { feed, error, muted, setMuted, lang, load, warm } = state;
  const waiting = feed?.awaiting ?? null;
  const waitingRef = useRef(waiting);
  const voice = useOperatorVoice({
    state,
    request,
    inLine,
    cancelWaiting: () => {
      const w = waitingRef.current;
      if (w) void answer(w.id, false);
    },
  });
  const [tab, setTab] = useState<Tab>("voice");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | BoardKind>("all");
  const [toast, setToast] = useState<{ id: string; title: string; chip: string; state: BoardState } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    waitingRef.current = waiting;
  });
  useEffect(() => {
    load();
    warm();
  }, [load, warm]);

  // The dial button on another page, tapped (`?talk=1`): the screen comes up listening, once — as the Operator
  // before it did. It waits for the ears to be known, and the address is the screen's own again afterwards, so a
  // refresh never starts the microphone a second time.
  const wantTalk = useRef(talk);
  const openVoice = useRef(voice.open);
  useEffect(() => {
    openVoice.current = voice.open;
  });
  useEffect(() => {
    if (!wantTalk.current || !voice.canTalk) return;
    const t = setTimeout(() => {
      wantTalk.current = false;
      openVoice.current();
      window.history.replaceState(null, "", APP_HREF);
    }, 150);
    return () => clearTimeout(t);
  }, [voice.canTalk]);

  const working = useMemo(() => board.tasks.filter((t) => t.state === "working" || t.state === "next"), [board]);
  const needs = useMemo(() => board.tasks.filter((t) => t.state === "needs"), [board]);
  const results = useMemo(() => board.tasks.filter((t) => t.state === "done" || t.state === "failed" || t.state === "off"), [board]);
  const back = useMemo(() => results.filter((t) => t.state !== "off").slice(0, 3), [results]);
  const kinds = useMemo(() => [...new Set(results.map((t) => t.kind))], [results]);
  const shown = filter === "all" ? results : results.filter((t) => t.kind === filter);
  const doneToday = useMemo(() => {
    const today = new Date().toDateString();
    return results.filter((t) => t.state === "done" && new Date(t.at).toDateString() === today).slice(0, 8);
  }, [results]);
  const open = detail ? (board.tasks.find((t) => t.id === detail) ?? null) : null;

  // A result that arrives while they look elsewhere says so (the glass demo's note): on another page, or behind a sheet.
  const seen = useRef<Set<string> | null>(null);
  const lookingAway = tab !== "voice" || sheet !== null || detail !== null;
  useEffect(() => {
    const landed = board.tasks.filter((t) => t.state === "done" || t.state === "failed" || t.state === "needs");
    const key = (t: BoardTask) => `${t.id}:${t.state}`;
    if (seen.current === null) {
      // The conversation as it was when the screen opened is not news.
      if (feed) seen.current = new Set(landed.map(key));
      return;
    }
    const fresh = landed.find((t) => !seen.current?.has(key(t)));
    for (const t of landed) seen.current.add(key(t));
    if (!fresh || !lookingAway || fresh.id === detail) return;
    const on = setTimeout(() => setToast({ id: fresh.id, title: fresh.title, chip: fresh.chip, state: fresh.state }), 0);
    return () => clearTimeout(on);
  }, [board, feed, lookingAway, detail]);
  useEffect(() => {
    if (!toast) return;
    // Back on the board the card itself is in front of them: the note is over, and never comes back for that result.
    const off = setTimeout(() => setToast(null), lookingAway ? 7000 : 0);
    return () => clearTimeout(off);
  }, [toast, lookingAway]);

  const send = async (text: string) => {
    const reply = await request(text);
    voice.sayReply(reply);
  };
  const onAnswer = async (id: string, yes: boolean, pin?: string) => {
    const reply = await answer(id, yes, pin);
    voice.sayReply(reply, yes ? "Do it" : "Cancel");
  };
  const say = (text: string) => {
    setSheet(null);
    setDetail(null);
    setTab("voice");
    scroller.current?.scrollTo({ top: 0 });
    void send(text);
  };
  const go = (t: Tab) => {
    setTab(t);
    scroller.current?.scrollTo({ top: 0 });
  };

  const talking = voice.phase !== "off";
  const pill = talking ? PHASE_WORD[voice.phase] : board.counts.working ? "Working" : board.counts.needs ? "Needs you" : "Ready";
  const pillTone = talking ? "live" : board.counts.working ? "work" : board.counts.needs ? "need" : "ok";
  // (While a conversation is on, the dock says so: "ready, tap the mic" beside a microphone that is open read as two answers.)
  const dockTitle = board.counts.working ? `${board.counts.working} ${board.counts.working === 1 ? "request" : "requests"} in progress` : board.counts.needs ? "Needs your OK" : voice.live ? "Conversation on" : "Operator ready";
  const dockSub = board.counts.working ? "Ask for another" : board.counts.needs ? "Review it, then say yes" : voice.live ? "Talk, or tap to end" : voice.canTalk ? "Tap the mic, or type" : "Type what you need";
  const caption =
    voice.phase === "off"
      ? "Just say the word."
      : voice.phase === "connecting"
        ? "Connecting…"
        : voice.phase === "listening"
          ? "Listening. Just talk."
          : voice.phase === "hearing"
            ? voice.words || "Hearing you…"
            : voice.phase === "writing"
              ? "Writing that down…"
              : voice.phase === "working"
                ? "On it…"
                : voice.words || "…";
  const problem = voice.error ?? error;
  const head = tab === "voice" ? { title: "Your business, in motion.", sub: "Speak. Tap. Keep moving." } : tab === "results" ? { title: "Fresh from your operator.", sub: "Your answers, ready when you are." } : { title: needs.length ? "One decision away." : "Nothing waits for you.", sub: needs.length ? "Review it. Say the word. Move on." : "A change always stops here for your OK first." };

  return (
    <div className="jf-opx" data-opx-phase={voice.phase} data-opx-tab={tab}>
      <div className="opx-phone">
        <header className="opx-top">
          <div className="opx-brand" aria-label="JobFlex AI Operator">
            <span className="opx-mark" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <span className="opx-brand-words">
              <b>JOBFLEX</b>
              <small>AI OPERATOR</small>
            </span>
          </div>
          <span className="opx-pill" data-tone={pillTone} data-opx-status>
            <i aria-hidden />
            {pill}
          </span>
          <button type="button" className="opx-round" aria-label="Activity" onClick={() => setSheet("activity")} data-opx-open="activity">
            <Bell aria-hidden />
            {board.counts.working || board.counts.needs ? <i className="opx-dot" aria-hidden /> : null}
          </button>
          <button type="button" className="opx-round" aria-label="More" onClick={() => setSheet("menu")} data-opx-open="menu">
            <MoreHorizontal aria-hidden />
          </button>
        </header>

        <div className="opx-scroll" ref={scroller}>
          <div className="opx-head">
            <p className="opx-kicker">YOUR AI OPERATOR</p>
            <h1>{head.title}</h1>
            <p className="opx-sub">{head.sub}</p>
            {tab === "voice" ? (
              <button type="button" className="opx-count" onClick={() => go(board.counts.needs ? "needs" : "results")} data-opx-count>
                <Sparkles aria-hidden />
                {feed ? countLine(board.counts) : "Reading your day…"}
              </button>
            ) : null}
          </div>

          {problem ? (
            <p className="opx-problem" role="alert" data-opx-problem>
              <CircleAlert aria-hidden />
              <span>{problem}</span>
              {voice.error ? (
                <button type="button" aria-label="Dismiss" onClick={voice.clearError}>
                  <X aria-hidden />
                </button>
              ) : null}
            </p>
          ) : null}

          {tab === "voice" ? (
            <>
              <section className="opx-orb-wrap">
                <button type="button" className="opx-orb" aria-label={voice.live ? "End the conversation" : "Speak to your AI Operator"} aria-pressed={voice.live} onClick={voice.toggle} data-opx-orb>
                  <span className="opx-orb-ring a" aria-hidden />
                  <span className="opx-orb-ring b" aria-hidden />
                  <span className="opx-orb-core" aria-hidden>
                    <svg className="opx-wave" viewBox="0 0 120 40" preserveAspectRatio="none">
                      <path d="M0 20 C 15 2, 25 38, 40 20 S 65 2, 80 20 S 105 38, 120 20" />
                      <path d="M0 20 C 12 32, 28 8, 40 20 S 68 32, 80 20 S 108 8, 120 20" />
                    </svg>
                    {voice.live ? <Square className="opx-orb-ico fill" /> : <Mic className="opx-orb-ico" />}
                  </span>
                </button>
                <p className="opx-caption" data-opx-caption aria-live="polite">
                  {caption}
                </p>
                <p className="opx-hint">{voice.live ? (voice.onLine ? `Live · ${String(Math.floor(voice.seconds / 60)).padStart(2, "0")}:${String(voice.seconds % 60).padStart(2, "0")} · tap to end` : "Tap to end") : voice.canTalk ? "Tap to talk" : "Type your request below"}</p>
              </section>

              {working.length ? (
                <section className="opx-sec" data-opx-section="working">
                  <h2>Working now</h2>
                  {working.map((t) => (
                    <TaskCard key={t.id} t={t} onOpen={setDetail} onSay={say} onDrop={drop} />
                  ))}
                </section>
              ) : null}

              {needs.length ? (
                <section className="opx-sec" data-opx-section="needs">
                  <h2>Needs your OK</h2>
                  {needs.map((t) => (
                    <NeedCard key={t.id} t={t} busy={answering !== null} onAnswer={onAnswer} />
                  ))}
                </section>
              ) : null}

              <section className="opx-sec" data-opx-section="back">
                <div className="opx-sec-head">
                  <h2>Coming back to you</h2>
                  {results.length > back.length ? (
                    <button type="button" className="opx-link" onClick={() => go("results")}>
                      View all
                    </button>
                  ) : null}
                </div>
                {back.length ? (
                  back.map((t) => <TaskCard key={t.id} t={t} onOpen={setDetail} onSay={say} onDrop={drop} />)
                ) : (
                  <p className="opx-empty">{feed ? "Nothing yet. Ask for something and it lands here, ready to open." : "Reading your conversation…"}</p>
                )}
              </section>

              <section className="opx-sec" data-opx-section="try">
                <h2 className="quiet">Try saying</h2>
                <div className="opx-chips">
                  {TRY_SAYING.map((s) => (
                    <button key={s} type="button" className="opx-chipbtn" onClick={() => say(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : null}

          {tab === "results" ? (
            <section className="opx-sec" data-opx-section="results">
              {kinds.length > 1 ? (
                <div className="opx-filters" role="tablist" aria-label="Filter results">
                  <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
                    All results
                  </button>
                  {kinds.map((k) => (
                    <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
                      {KIND_WORD[k]}
                    </button>
                  ))}
                </div>
              ) : null}
              {shown.length ? shown.map((t) => <TaskCard key={t.id} t={t} onOpen={setDetail} onSay={say} onDrop={drop} full />) : <p className="opx-empty">{feed ? "No results yet. Everything the Operator brings back is kept here." : "Reading your conversation…"}</p>}
            </section>
          ) : null}

          {tab === "needs" ? (
            <>
              <section className="opx-sec" data-opx-section="needs">
                {needs.length ? needs.map((t) => <NeedCard key={t.id} t={t} busy={answering !== null} onAnswer={onAnswer} />) : <p className="opx-empty">Nothing waits for your OK. When you ask for a change — a send, a booking, a text — it stops here first.</p>}
              </section>
              {doneToday.length ? (
                <section className="opx-sec" data-opx-section="taken">
                  <h2>Already taken care of</h2>
                  <ul className="opx-taken">
                    {doneToday.map((t) => (
                      <li key={t.id}>
                        <button type="button" onClick={() => setDetail(t.id)}>
                          <CircleCheck aria-hidden />
                          <span>
                            <b>{t.title}</b>
                            <small>
                              {t.chip} · {when(t.at)}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Only while they look elsewhere: back on the board, the card itself is in front of them. */}
        {toast && lookingAway ? (
          <button
            type="button"
            className="opx-toast"
            data-tone={toast.state}
            data-opx-toast
            onClick={() => {
              setSheet(null);
              setDetail(toast.id);
              setToast(null);
            }}
          >
            {toast.state === "needs" ? <CircleAlert aria-hidden /> : toast.state === "failed" ? <CircleAlert aria-hidden /> : <CircleCheck aria-hidden />}
            <span>
              <b>{toast.title}</b>
              <small>{toast.state === "needs" ? "Needs your OK" : toast.state === "failed" ? "Didn't go" : "New result from your operator"}</small>
            </span>
            <em>Open</em>
          </button>
        ) : null}

        <div className="opx-dock" data-opx-dock>
          <div className="opx-dock-words">
            <b>{dockTitle}</b>
            <small>{dockSub}</small>
          </div>
          <button type="button" className="opx-mic" aria-label={voice.live ? "End the conversation" : "Start voice command"} aria-pressed={voice.live} onClick={voice.toggle} data-opx-mic>
            {voice.live ? <Square className="fill" aria-hidden /> : <Mic aria-hidden />}
          </button>
          <button type="button" className="opx-key" aria-label="Type a command" onClick={() => setSheet("type")} data-opx-open="type">
            <Keyboard aria-hidden />
          </button>
        </div>

        <nav className="opx-tabs" aria-label="Pages">
          <button type="button" className={tab === "voice" ? "on" : ""} aria-current={tab === "voice" ? "page" : undefined} onClick={() => go("voice")} data-opx-tabbtn="voice">
            <Mic aria-hidden />
            Voice
          </button>
          <button type="button" className={tab === "results" ? "on" : ""} aria-current={tab === "results" ? "page" : undefined} onClick={() => go("results")} data-opx-tabbtn="results">
            <FileText aria-hidden />
            Results
            {results.length ? <i>{results.length}</i> : null}
          </button>
          <button type="button" className={tab === "needs" ? "on" : ""} aria-current={tab === "needs" ? "page" : undefined} onClick={() => go("needs")} data-opx-tabbtn="needs">
            <Check aria-hidden />
            Needs you
            {needs.length ? <i className="hot">{needs.length}</i> : null}
          </button>
        </nav>

        {open ? <DetailSheet t={open} busy={answering !== null} onClose={() => setDetail(null)} onSay={say} onAnswer={onAnswer} /> : null}
        {sheet === "type" ? <TypeSheet lang={lang} onClose={() => setSheet(null)} onSend={say} /> : null}
        {sheet === "activity" ? (
          <ActivitySheet
            tasks={board.tasks}
            onClose={() => setSheet(null)}
            onOpen={(id) => {
              setSheet(null);
              setDetail(id);
            }}
          />
        ) : null}
        {sheet === "menu" ? <MenuSheet muted={muted} setMuted={setMuted} lang={lang} usage={feed?.usage ?? null} onClose={() => setSheet(null)} /> : null}
      </div>
    </div>
  );
}

// ── a card ───────────────────────────────────────────────────────────────────

function TaskCard({ t, onOpen, onSay, onDrop, full = false }: { t: BoardTask; onOpen: (id: string) => void; onSay: (text: string) => void; onDrop: (id: string) => void; full?: boolean }) {
  const busy = t.state === "working" || t.state === "next";
  const first = t.opens[0] ?? null;
  return (
    <article className="opx-card" data-state={t.state} data-kind={t.kind} data-opx-task={t.id}>
      <div className="opx-card-top">
        <span className="opx-ico">
          <KindIcon kind={t.kind} />
        </span>
        <span className="opx-chip" data-state={t.state}>
          {t.state === "working" ? <Loader2 className="opx-spin" aria-hidden /> : null}
          {t.chip}
        </span>
        {t.state === "next" ? (
          <button type="button" className="opx-x" aria-label={`Take "${t.title}" out of the line`} onClick={() => onDrop(t.id)}>
            <X aria-hidden />
          </button>
        ) : null}
      </div>
      <h3>
        {busy ? (
          t.title
        ) : (
          <button type="button" onClick={() => onOpen(t.id)}>
            {t.title}
          </button>
        )}
      </h3>
      {busy ? (
        <>
          <p className="opx-line live">{workingLine(t)}</p>
          {t.state === "working" ? (
            <div className={`opx-bar ${t.progress ? "" : "run"}`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={t.progress?.of ?? 100} aria-valuenow={t.progress ? t.progress.at : undefined}>
              <i style={t.progress ? { width: `${Math.round((t.progress.at / t.progress.of) * 100)}%` } : undefined} />
            </div>
          ) : null}
        </>
      ) : (
        <>
          {t.line ? <p className="opx-line">{full && t.text && t.text.length < 260 ? t.text : t.line}</p> : null}
          <p className="opx-meta">
            {when(t.at)}
            {t.ms !== null ? ` · took ${tookWords(t.ms)}` : ""}
            {first?.name ? ` · ${first.name}` : ""}
          </p>
          <div className="opx-acts">
            {first ? (
              <a className="opx-btn primary" href={first.href} target="_blank" rel="noopener noreferrer" data-opx-open-record={first.kind}>
                {first.label}
                <ArrowUpRight aria-hidden />
              </a>
            ) : (
              <button type="button" className="opx-btn primary" onClick={() => onOpen(t.id)}>
                View result
              </button>
            )}
            {t.next.map((n) => (
              <button key={n.label} type="button" className="opx-btn" onClick={() => onSay(n.say)} data-opx-next>
                {n.label}
              </button>
            ))}
            {first && (t.opens.length > 1 || (t.text && t.text !== t.line)) ? (
              <button type="button" className="opx-btn quiet" onClick={() => onOpen(t.id)}>
                Details
              </button>
            ) : null}
          </div>
        </>
      )}
    </article>
  );
}

/** A change read back and waiting for a yes: what it will do, in full, and the two buttons (and the PIN for money). */
function NeedCard({ t, busy, onAnswer }: { t: BoardTask; busy: boolean; onAnswer: (id: string, yes: boolean, pin?: string) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const a = t.action;
  if (!a) return null;
  const needPin = PIN_TOOLS.includes(a.tool);
  return (
    <article className="opx-card need" data-state="needs" data-kind={t.kind} data-opx-task={t.id} data-opx-need={a.id}>
      <div className="opx-card-top">
        <span className="opx-ico">
          <KindIcon kind={t.kind} />
        </span>
        <span className="opx-chip" data-state="needs">
          Needs your decision
        </span>
      </div>
      <h3>{TOOL_LABEL[a.tool] ?? t.title}</h3>
      {t.asked ? <p className="opx-asked">“{t.asked}”</p> : null}
      {t.text ? <p className="opx-readback">{t.text}</p> : null}
      {a.facts.length ? (
        <dl className="opx-facts">
          {a.facts.slice(0, 6).map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="opx-acts">
        {needPin ? (
          <input className="opx-pin" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" placeholder="PIN" aria-label="Your 4-digit PIN" value={pin} disabled={busy} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} />
        ) : null}
        <button type="button" className="opx-btn go" disabled={busy || (needPin && pin.length !== 4)} onClick={() => void onAnswer(a.id, true, needPin ? pin : undefined)} data-opx-do>
          {busy ? <Loader2 className="opx-spin" aria-hidden /> : <Check aria-hidden />}
          Do it
        </button>
        <button type="button" className="opx-btn" disabled={busy} onClick={() => void onAnswer(a.id, false)} data-opx-cancel>
          Cancel
        </button>
      </div>
      <p className="opx-note">Nothing happens until you say so. It waits here for 30 minutes.</p>
    </article>
  );
}

// ── sheets ───────────────────────────────────────────────────────────────────

function SheetFrame({ title, sub, onClose, children, name }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; name: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="opx-shade"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="opx-sheet" role="dialog" aria-modal="true" aria-label={title} data-opx-sheet={name}>
        <i className="opx-grab" aria-hidden />
        <header>
          <div>
            <h2>{title}</h2>
            {sub ? <p>{sub}</p> : null}
          </div>
          <button type="button" className="opx-round" aria-label="Close" onClick={onClose} data-opx-close>
            <X aria-hidden />
          </button>
        </header>
        <div className="opx-sheet-body">{children}</div>
      </section>
    </div>
  );
}

function DetailSheet({ t, busy, onClose, onSay, onAnswer }: { t: BoardTask; busy: boolean; onClose: () => void; onSay: (text: string) => void; onAnswer: (id: string, yes: boolean, pin?: string) => Promise<void> }) {
  return (
    <SheetFrame name="detail" title={t.title} sub={`${t.chip} · ${when(t.at)}${t.ms !== null ? ` · took ${tookWords(t.ms)}` : ""}`} onClose={onClose}>
      {t.state === "needs" ? (
        <NeedCard t={t} busy={busy} onAnswer={onAnswer} />
      ) : (
        <>
          {t.asked ? (
            <div className="opx-block">
              <h3>You asked</h3>
              <p className="opx-asked">“{t.asked}”</p>
            </div>
          ) : null}
          {t.text ? (
            <div className="opx-block">
              <h3>{t.state === "failed" ? "What happened" : "The answer"}</h3>
              <p className="opx-answer" data-opx-answer>
                {t.text}
              </p>
            </div>
          ) : null}
          {t.opens.length ? (
            <div className="opx-block">
              <h3>Open</h3>
              <ul className="opx-opens">
                {t.opens.map((o) => (
                  <li key={o.href}>
                    <a href={o.href} target="_blank" rel="noopener noreferrer" data-opx-open-record={o.kind}>
                      <span>
                        <b>{o.name || o.label}</b>
                        {o.name ? <small>{o.label}</small> : null}
                      </span>
                      <ArrowUpRight aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {t.next.length ? (
            <div className="opx-block">
              <h3>Next step</h3>
              <div className="opx-chips">
                {t.next.map((n) => (
                  <button key={n.label} type="button" className="opx-chipbtn" onClick={() => onSay(n.say)}>
                    {n.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {t.steps.length ? (
            <div className="opx-block">
              <h3>What I did</h3>
              <ul className="opx-steps">
                {t.steps.map((s, i) => (
                  <li key={`${s.label}:${i}`}>
                    <Check aria-hidden />
                    {s.label}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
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
    <SheetFrame name="type" title="Tell JobFlex what you need." sub={`Type it here, or close this and talk. You speak ${SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"} to it.`} onClose={onClose}>
      <label className="opx-field">
        <span>Your request</span>
        <textarea
          ref={box}
          rows={3}
          value={text}
          maxLength={1200}
          placeholder="Send the Smith proposal…"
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
      <div className="opx-chips">
        {TRY_SAYING.map((s) => (
          <button key={s} type="button" className="opx-chipbtn" onClick={() => onSend(s)}>
            {s}
          </button>
        ))}
      </div>
      <div className="opx-acts end">
        <button type="button" className="opx-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="opx-btn go" disabled={!text.trim()} onClick={go} data-opx-send>
          <Send aria-hidden />
          Send
        </button>
      </div>
      <p className="opx-note">A look-up is answered at once. A change is read back first and waits for your OK.</p>
    </SheetFrame>
  );
}

function ActivitySheet({ tasks, onClose, onOpen }: { tasks: BoardTask[]; onClose: () => void; onOpen: (id: string) => void }) {
  return (
    <SheetFrame name="activity" title="Activity" sub="Everything asked and done, newest first." onClose={onClose}>
      {tasks.length ? (
        <ul className="opx-activity">
          {tasks.map((t) => {
            const busy = t.state === "working" || t.state === "next";
            return (
              <li key={t.id} data-state={t.state}>
                <button type="button" disabled={busy} onClick={() => onOpen(t.id)}>
                  <i aria-hidden />
                  <span>
                    <b>{t.title}</b>
                    <small>
                      {t.chip} · {when(t.at)}
                      {t.steps.length ? ` · ${t.steps.map((s) => s.label).join(", ")}` : ""}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="opx-empty">Nothing yet.</p>
      )}
    </SheetFrame>
  );
}

function MenuSheet({ muted, setMuted, lang, usage, onClose }: { muted: boolean; setMuted: (m: boolean) => void; lang: string; usage: { used: number; limit: number | null } | null; onClose: () => void }) {
  return (
    <SheetFrame name="menu" title="AI Operator" sub="This screen is being tested by JobFlex admins." onClose={onClose}>
      <ul className="opx-menu">
        <li>
          <button type="button" onClick={() => setMuted(!muted)} aria-pressed={!muted} data-opx-mute>
            {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
            <span>
              <b>Spoken answers</b>
              <small>{muted ? "Off: answers show on the screen only" : "On: answers are read out while you talk"}</small>
            </span>
          </button>
        </li>
        <li>
          <a href="/dashboard/settings" target="_blank" rel="noopener noreferrer">
            <MessageSquareText aria-hidden />
            <span>
              <b>You speak {SPEECH_LANGS.find((l) => l.code === lang)?.label ?? "English"}</b>
              <small>Language, voice, PIN and alerts: Settings → AI Operator</small>
            </span>
            <ArrowUpRight aria-hidden />
          </a>
        </li>
        <li>
          <a href={CLASSIC_HREF} data-opx-classic>
            <AudioLines aria-hidden />
            <span>
              <b>The Operator before</b>
              <small>The screen everyone else still has, while this one is tested</small>
            </span>
          </a>
        </li>
        <li>
          <a href="/dashboard">
            <FolderKanban aria-hidden />
            <span>
              <b>Back to JobFlex</b>
              <small>The dashboard, as before</small>
            </span>
          </a>
        </li>
      </ul>
      {usage ? <p className="opx-note">{usage.limit === null ? `${usage.used} requests this cycle.` : `${usage.used} of ${usage.limit} requests used this cycle.`}</p> : null}
    </SheetFrame>
  );
}
