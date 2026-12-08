"use client";

// WOOD STUDIO · THE BUILD GUIDE (2026-11-24; in pictures the same day). The owner: "when you show the steps, I need more
// visual, like every cut, how it's gonna look like, show glue, sandpaper, and then stages 1, 2, 3, 4, 5. Show each
// part, how it gets together, where it cuts … make it more professional, interactive."
//
// One step at a time, and each step in a few numbered STAGES (lib/wood/shop): the big picture plays the stage — a small
// workshop scene with this design's own pieces on an approximate tool, the red line where the saw goes, the glue, the
// clamps, the sander's path (./wood-shop-3d) — or the piece itself going together with name tags on its parts
// (./wood-3d). The stages play one after another like a film and can be stepped by hand; the words sit beside the
// picture, short. "Play the whole build" runs every step. Steps done are ticked and kept in this browser.

import * as React from "react";
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from "lucide-react";
import type { planProject } from "@/lib/wood/plan";
import { GLOSSARY, progressOf, termsIn, type GuideStep } from "@/lib/wood/guide";
import { patternSvg } from "@/lib/wood/shopSvg";
import { minutesWords } from "@/lib/wood/units";
import { Wood3D } from "./wood-3d";
import { WoodShop3D } from "./wood-shop-3d";
import { Note } from "./wood-fields";
import s from "./wood-studio.module.css";

type Plan = ReturnType<typeof planProject>;

/** How long a stage that shows the piece itself is held before the next. */
const PIECE_MS = 4400;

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

/** The guide's steps are worked out once by the Build plan section (it counts them in its head) and handed in. */
export function BuildGuide({ plan, guide, labels, projectId, goShop }: { plan: Plan; guide: GuideStep[]; labels: Map<string, string>; projectId: string | null; goShop: () => void }) {
  const [at, setAt] = React.useState(0);
  const [stageAt, setStageAt] = React.useState(0);
  /** The whole build is playing: every stage of every step, one after another. */
  const [playing, setPlaying] = React.useState(false);
  /** This step's stages are playing through once (they do when a step is opened). */
  const [auto, setAuto] = React.useState(true);
  const [done, setDone] = React.useState<Set<string>>(() => new Set());
  const [term, setTerm] = React.useState<string | null>(null);
  const [cheer, setCheer] = React.useState(false);
  const key = storeKey(projectId, plan);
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
  const stages = step?.stages ?? [];
  const k = Math.min(stageAt, Math.max(0, stages.length - 1));
  const sub = stages[k];
  const go = React.useCallback((n: number) => {
    setTerm(null);
    setAt(Math.max(0, Math.min(guide.length - 1, n)));
    setStageAt(0);
    setAuto(true);
  }, [guide.length]);
  /** The stage on screen has played once: on to the next — of this step, or of the build when it is playing. */
  const advance = React.useCallback(() => {
    if (k < stages.length - 1) {
      if (auto || playing) setStageAt(k + 1);
      return;
    }
    if (!playing) return setAuto(false);
    if (i >= guide.length - 1) {
      setPlaying(false);
      setCheer(true);
    } else go(i + 1);
  }, [k, stages.length, auto, playing, i, guide.length, go]);
  // a stage that shows the piece itself has no film of its own to end: it is held a few seconds
  const isPiece = !!sub && !sub.shot;
  React.useEffect(() => {
    if (!isPiece || !(auto || playing)) return;
    const t = setTimeout(advance, PIECE_MS);
    return () => clearTimeout(t);
  }, [isPiece, auto, playing, advance, i, k]);
  React.useEffect(() => {
    if (!cheer) return;
    const t = setTimeout(() => setCheer(false), 4200);
    return () => clearTimeout(t);
  }, [cheer]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "ArrowRight") {
        if (k < stages.length - 1) {
          setAuto(false);
          setStageAt(k + 1);
        } else go(i + 1);
      } else if (e.key === "ArrowLeft") {
        if (k > 0) {
          setAuto(false);
          setStageAt(k - 1);
        } else go(i - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, i, k, stages.length]);
  const board = plan.model.panels.find((p) => p.id === "board");
  const pattern = React.useMemo(() => (board ? patternSvg(board, 300) : null), [board]);
  if (!step || !sub) return <p className={s.hint}>No steps yet.</p>;
  const pct = Math.round(progressOf(guide, done) * 100);
  const what = plan.design.kind === "table" ? "table" : plan.design.kind === "board" ? (plan.design.board.use === "counter" ? "countertop" : plan.design.board.use === "block" ? "butcher block" : "board") : "box";
  return (
    <section className={s.guide} data-wood-guide="">
      <div className={s.guideGrid}>
        <nav className={s.ops} aria-label="Every operation" data-wood-ops="">
          <div className={s.opsHead}><span>Operations</span><span>{guide.length}</span></div>
          <ol className={s.opsList}>
            {guide.map((g, n) => (
              <li key={g.id}>
                <button type="button" aria-current={n === i ? "step" : undefined} data-done={done.has(g.id) ? "" : undefined} data-phase={g.phase} data-wood-op={n + 1} onClick={() => { setPlaying(false); go(n); }}>
                  <i>{done.has(g.id) ? "✓" : String(g.n).padStart(2, "0")}</i>
                  <span>{g.title}</span>
                  {g.blocked ? <span className={s.opsTag}>Tool</span> : null}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <article className={s.opPanel} data-wood-guide-step={step.id}>
          <header className={s.opHead}>
            <div className={s.opKicker}>
              <span>Operation {i + 1} of {guide.length}</span>
              <span className={s.phaseChip}>{step.phaseLabel}</span>
              <Level n={step.level} />
              <span>{minutesWords(step.laborMin)} of work{step.people > 1 ? " · 2 people" : ""}</span>
            </div>
            <h2 className={s.guideTitle}>{step.title}</h2>
          </header>
          <div className={s.guideStage} data-wood-guide-view={sub.shot ? "shop" : "piece"}>
            {sub.shot
              ? <WoodShop3D shot={sub.shot} model={plan.model} design={plan.design} onLoop={advance} ariaLabel={`${step.title}: ${sub.title}`} />
              : <Wood3D model={plan.model} design={plan.design} labels={labels} explode={0} backdrop="studio" quality="work" stage={sub.piece ?? step.stage} ariaLabel={`${step.title}: ${sub.title}`} />}
            {sub.tool ? <div className={s.toolChip} data-wood-guide-tool=""><span>You’ll use</span>{sub.tool}</div> : null}
            {cheer ? (
              <div className={s.cheer} data-wood-cheer="">
                {Array.from({ length: 28 }, (_, n) => <i key={n} style={{ left: `${(n * 37) % 100}%`, animationDelay: `${(n % 7) * 0.12}s` }} />)}
                <b>Your {what} is built!</b>
              </div>
            ) : null}
          </div>
          <div className={s.guideCaption} data-wood-guide-caption="">
            <b>Stage {k + 1} of {stages.length}</b>
            <div><strong>{sub.title}</strong><span><Glossed text={sub.text} open={term} setOpen={setTerm} /></span></div>
          </div>
          <ol className={s.stageStrip} aria-label="This step, stage by stage" data-wood-stages="">
            {stages.map((st, n) => (
              <li key={`${step.id}-${n}`}>
                <button type="button" aria-current={n === k ? "step" : undefined} data-past={n < k ? "" : undefined} onClick={() => { setAuto(false); setPlaying(false); setStageAt(n); }} data-wood-stage={n + 1}>
                  <b>{n + 1}.</b>
                  <span>{st.title}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className={s.opNav}>
            <button type="button" className={s.btn} onClick={() => go(i - 1)} disabled={i === 0} data-wood-guide-prev=""><ArrowLeft aria-hidden="true" />Back</button>
            <button type="button" className={s.btn} onClick={() => { if (!playing && i >= guide.length - 1 && k >= stages.length - 1) go(0); setPlaying((v) => !v); }} data-wood-guide-play="" aria-pressed={playing}>{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{playing ? "Pause" : "Play the whole build"}</button>
            <button type="button" className={s.btn} onClick={() => { setStageAt(0); setAuto(true); }} data-wood-stage-replay=""><RotateCcw aria-hidden="true" />Replay this step</button>
            <button type="button" className={s.btn} onClick={() => go(i + 1)} disabled={i >= guide.length - 1} data-wood-guide-next="">Next step<ArrowRight aria-hidden="true" /></button>
          </div>
          <div className={s.opBody}>
            <div>
          {step.blocked ? <Note tone="risk" title="Your shop doesn't have a tool for this yet">{step.how}. See “Full plan” for what would unblock it.</Note> : (
            <div className={s.stepBlock}>
              <span className={s.label}>In your shop</span>
              <p className={s.soft}><Glossed text={step.how} open={term} setOpen={setTerm} /></p>
            </div>
          )}
          {step.why ? (
            <div className={s.stepBlock}>
              <span className={s.label}>Why</span>
              <p><Glossed text={step.why} open={term} setOpen={setTerm} /></p>
            </div>
          ) : null}
          {pattern && (step.id === "size-strips" || step.id === "glue1" || step.id === "slice" || step.id === "glue2" || step.id === "check") ? (
            <div className={s.stepBlock} data-wood-pattern="">
              <span className={s.label}>The pattern you are making, from the top</span>
              <div className={s.patternPic} dangerouslySetInnerHTML={{ __html: pattern }} />
            </div>
          ) : null}
            </div>
            <div>
          {step.tip ? <div className={s.tipBox}><b>Pro tip</b><p><Glossed text={step.tip} open={term} setOpen={setTerm} /></p></div> : null}
          {step.mistake ? <div className={s.oopsBox}><b>Don’t</b><p>{step.mistake}</p></div> : null}
          {step.safety.map((x) => <div key={x} className={s.safeBox}><b>Safety</b><p>{x}</p></div>)}
          {step.waitMin ? <p className={s.waitLine}>Then wait {minutesWords(step.waitMin)}{step.waitWhy ? ` — ${step.waitWhy}` : ""}.</p> : null}
            </div>
          </div>
          <footer className={s.opFoot}>
            <div>
              {step.blocked ? <><span className={s.tRisk} style={{ fontWeight: 700 }}>A tool is missing for this step.</span><button type="button" className={s.quiet} onClick={goShop} data-wood-review-equipment="">Review equipment</button></> : null}
              <div className={s.progressLine}><i style={{ width: `${pct}%` }} /><span>{pct}% built</span></div>
            </div>
          <label className={s.doneCheck}>
            <input type="checkbox" checked={done.has(step.id)} onChange={(e) => { const next = new Set(done); if (e.target.checked) next.add(step.id); else next.delete(step.id); keep(next); if (e.target.checked && i < guide.length - 1 && !playing) setTimeout(() => go(i + 1), 450); }} data-wood-guide-done="" />
            I did this step
          </label>
          </footer>
        </article>
      </div>
      <p className={s.hint}>Drag the picture to look round it; scroll to zoom. Words with a dotted line explain themselves — tap one. The tools are drawn as likenesses; the sizes on the tags are your plan’s. Change the design or your machines and the steps change with it.</p>
    </section>
  );
}
