"use client";

// WOOD STUDIO · THE BUILD GUIDE (2026-11-24). The owner: "show kind of a more entertainment how it needs to be done …
// easy to understand even for the beginner." The plan's own steps (lib/wood/guide), one at a time: the 3D shows the piece
// at that moment (the parts being worked on glow; the boards slide together at a glue-up; an end-grain blank is sliced
// and turned; the top comes down on its base), beside a card a beginner can follow — what to do, why, a tip, the usual
// mistake, how hard, the tools, the wait. Play runs the whole build like a film; the steps you have done are ticked and
// kept in this browser.

import * as React from "react";
import type { planProject } from "@/lib/wood/plan";
import { GLOSSARY, guideFor, progressOf, termsIn, type GuideStep } from "@/lib/wood/guide";
import { PHASES } from "@/lib/wood/operations";
import { minutesWords } from "@/lib/wood/units";
import { Wood3D } from "./wood-3d";
import { Note } from "./wood-fields";
import s from "./wood-studio.module.css";

type Plan = ReturnType<typeof planProject>;

const PLAY_MS = 4600;

/** The text with the words a beginner may not know made into buttons that explain them. */
function Glossed({ text, open, setOpen }: { text: string; open: string | null; setOpen: (t: string | null) => void }) {
  const terms = React.useMemo(() => termsIn(text), [text]);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`\\b(${terms.map((t) => t.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")).join("|")})\\b`, "gi");
  const parts = text.split(re);
  const used = new Set<string>();
  return (
    <>
      {parts.map((part, i) => {
        const key = part.toLowerCase();
        if (i % 2 === 1 && GLOSSARY[key] && !used.has(key)) {
          used.add(key);
          return (
            <span key={i} className={s.termWrap}>
              <button type="button" className={s.term} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} data-wood-term={key}>{part}</button>
              {open === key ? <span className={s.termTip} role="note">{GLOSSARY[key]}</span> : null}
            </span>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
}

function Level({ n }: { n: 1 | 2 | 3 }) {
  const words = n === 1 ? "Easy" : n === 2 ? "Take care" : "For the experienced";
  return (
    <span className={s.level} data-level={n} title={words}>
      {[1, 2, 3].map((k) => <i key={k} data-on={k <= n ? "" : undefined} />)}
      {words}
    </span>
  );
}

function storeKey(projectId: string | null, plan: Plan): string {
  return `jobflex:wood-guide:${projectId ?? `${plan.design.kind}-${plan.design.title}`}`;
}

export function BuildGuide({ plan, labels, projectId }: { plan: Plan; labels: Map<string, string>; projectId: string | null }) {
  const guide = React.useMemo(() => guideFor(plan), [plan]);
  const [at, setAt] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [done, setDone] = React.useState<Set<string>>(() => new Set());
  const [term, setTerm] = React.useState<string | null>(null);
  const [cheer, setCheer] = React.useState(false);
  const key = storeKey(projectId, plan);
  // the ticks come back from this browser once the page is on screen
  React.useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) setDone(new Set(JSON.parse(raw) as string[]));
      } catch {
        /* private mode: the ticks live only on this page */
      }
    });
    return () => cancelAnimationFrame(id);
  }, [key]);
  const keep = (next: Set<string>) => {
    setDone(next);
    try {
      window.localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      /* fine */
    }
  };
  const i = Math.min(at, Math.max(0, guide.length - 1));
  const step: GuideStep | undefined = guide[i];
  const go = React.useCallback((n: number) => {
    setTerm(null);
    setAt(Math.max(0, Math.min(guide.length - 1, n)));
  }, [guide.length]);
  // play: one step every few seconds, the 3D easing between them; the end is a small celebration
  React.useEffect(() => {
    if (!playing) return;
    const last = i >= guide.length - 1;
    const t = setTimeout(() => {
      if (last) {
        setPlaying(false);
        setCheer(true);
      } else go(i + 1);
    }, last ? 2600 : PLAY_MS);
    return () => clearTimeout(t);
  }, [playing, i, guide.length, go]);
  React.useEffect(() => {
    if (!cheer) return;
    const t = setTimeout(() => setCheer(false), 4200);
    return () => clearTimeout(t);
  }, [cheer]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "ArrowRight") go(i + 1);
      else if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, i]);
  if (!step) return <p className={s.hint}>No steps yet.</p>;
  const pct = Math.round(progressOf(guide, done) * 100);
  const phases = PHASES.filter((ph) => guide.some((g) => g.phase === ph.id));
  const what = plan.design.kind === "table" ? "table" : plan.design.kind === "board" ? (plan.design.board.use === "counter" ? "countertop" : plan.design.board.use === "block" ? "butcher block" : "board") : "box";
  return (
    <section className={s.guide} data-wood-guide="">
      <div className={s.guideTop}>
        <div style={{ minWidth: 0 }}>
          <span className={s.kicker}>Build it, step by step</span>
          <h2 className={s.guideTitle}>Step {i + 1} of {guide.length}</h2>
        </div>
        <div className={s.headActions}>
          <button type="button" className={s.btn} onClick={() => go(i - 1)} disabled={i === 0} data-wood-guide-prev="">◀ Back</button>
          <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => { if (i >= guide.length - 1) go(0); setPlaying((v) => !v); }} data-wood-guide-play="" aria-pressed={playing}>{playing ? "❚❚ Pause" : i >= guide.length - 1 ? "▶ Play again" : "▶ Play the whole build"}</button>
          <button type="button" className={s.btn} onClick={() => go(i + 1)} disabled={i >= guide.length - 1} data-wood-guide-next="">Next ▶</button>
        </div>
      </div>
      <div className={s.phaseBar} role="list" aria-label="The build's stages">
        {phases.map((ph) => {
          const list = guide.filter((g) => g.phase === ph.id);
          const first = guide.indexOf(list[0]);
          const on = step.phase === ph.id;
          const all = list.every((g) => done.has(g.id));
          return (
            <button key={ph.id} type="button" role="listitem" className={s.phaseSeg} style={{ flexGrow: list.length }} data-on={on ? "" : undefined} data-done={all ? "" : undefined} onClick={() => go(first)}>
              <span>{ph.label}</span>
              <i style={{ width: `${(list.filter((g) => done.has(g.id)).length / list.length) * 100}%` }} />
            </button>
          );
        })}
      </div>
      <div className={s.guideGrid}>
        <div className={s.guideStage}>
          <Wood3D model={plan.model} design={plan.design} labels={labels} explode={0} backdrop="studio" quality="work" stage={step.stage} ariaLabel={`Step ${i + 1}: ${step.title}`} />
          <div className={s.guideCaption} data-wood-guide-caption="">
            <b>{step.n}</b>
            <span>{step.title}</span>
          </div>
          {cheer ? (
            <div className={s.cheer} data-wood-cheer="">
              {Array.from({ length: 28 }, (_, k) => <i key={k} style={{ left: `${(k * 37) % 100}%`, animationDelay: `${(k % 7) * 0.12}s` }} />)}
              <b>Your {what} is built!</b>
            </div>
          ) : null}
        </div>
        <article className={s.stepCard} data-wood-guide-step={step.id}>
          <div className={s.stepMeta}>
            <span className={s.phaseChip}>{step.phaseLabel}</span>
            <Level n={step.level} />
            <span className={s.label}>{minutesWords(step.laborMin)} of work{step.people > 1 ? " · 2 people" : ""}</span>
          </div>
          <h3 className={s.stepTitle}>{step.title}</h3>
          {step.blocked ? <Note tone="risk" title="Your shop doesn't have a tool for this yet">{step.how}. See “Full plan” for what would unblock it.</Note> : null}
          <div className={s.stepBlock}>
            <span className={s.label}>What you’ll do</span>
            <p><Glossed text={step.what} open={term} setOpen={setTerm} /></p>
          </div>
          {step.why ? (
            <div className={s.stepBlock}>
              <span className={s.label}>Why</span>
              <p><Glossed text={step.why} open={term} setOpen={setTerm} /></p>
            </div>
          ) : null}
          <div className={s.stepBlock}>
            <span className={s.label}>You’ll use</span>
            <p className={s.soft}><Glossed text={step.how} open={term} setOpen={setTerm} /></p>
          </div>
          {step.tip ? <div className={s.tipBox}><b>Pro tip</b><p><Glossed text={step.tip} open={term} setOpen={setTerm} /></p></div> : null}
          {step.mistake ? <div className={s.oopsBox}><b>Don’t</b><p>{step.mistake}</p></div> : null}
          {step.safety.map((x) => <div key={x} className={s.safeBox}><b>Safety</b><p>{x}</p></div>)}
          {step.waitMin ? <p className={s.waitLine}>Then wait {minutesWords(step.waitMin)}{step.waitWhy ? ` — ${step.waitWhy}` : ""}.</p> : null}
          <label className={s.doneCheck}>
            <input type="checkbox" checked={done.has(step.id)} onChange={(e) => { const next = new Set(done); if (e.target.checked) next.add(step.id); else next.delete(step.id); keep(next); if (e.target.checked && i < guide.length - 1 && !playing) setTimeout(() => go(i + 1), 450); }} data-wood-guide-done="" />
            I did this step
          </label>
          <div className={s.progressLine}><i style={{ width: `${pct}%` }} /><span>{pct}% built</span></div>
        </article>
      </div>
      <ol className={s.stepStrip} aria-label="Every step">
        {guide.map((g, k) => (
          <li key={g.id}>
            <button type="button" aria-current={k === i ? "step" : undefined} data-done={done.has(g.id) ? "" : undefined} data-phase={g.phase} onClick={() => { setPlaying(false); go(k); }} title={g.title}>
              {done.has(g.id) ? "✓" : g.n}
            </button>
          </li>
        ))}
      </ol>
      <p className={s.hint}>Words with a dotted line explain themselves — tap one. The guide follows the plan for your shop: change the design or your machines and the steps change with it.</p>
    </section>
  );
}
