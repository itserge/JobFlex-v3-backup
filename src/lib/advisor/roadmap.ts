// BUSINESS ADVISOR · THE SCALING READINESS REPORT, PART 2: THE ROADMAP (2026-11-26, stage 15 part 2 — the prompt's
// §63.6 "a concrete 30/60/90-day plan plus longer milestones. Every milestone should have an owner, metric, due date,
// prerequisite, expected impact, confidence and a link to existing JobFlex workflows … Recalculate when sales, capacity,
// prices or costs change. Distinguish recommendations from actions"; §63.5 points 5–7 and 10: what breaks first, what
// to fix before spending on more leads, resources, risks, mitigation and decision checkpoints). Pure: no model, no
// database. Worked out afresh on every view, so it follows every new answer and every new record.
//
// The rules:
//   · FIX BEFORE GROW. While Ready to grow says not yet, the 90 days are the fix and the checks that it held — no
//     growth step. While it cannot tell, the first milestone is the answers it needs. A gap that is not a hard stop
//     (crews, leads, the owner's time) is fixed in the first 30 days, and growth starts after it.
//   · EVERY GROWTH STEP IS A SHARE OF THE OWNER'S OWN TARGET at the pace they chose: the extra jobs spread over its
//     months. Ranges, as in ./growth. No figure of JobFlex's own.
//   · A CHECK BEFORE EVERY NEXT STEP: cash, and the money on each job — the two things that turn growth into a loss.
//   · RECOMMENDATIONS, NOT ACTIONS. Nothing here does anything in JobFlex; each milestone links to where the owner does it.
import { PACES, spanN, type GrowthView, type PaceId, type Range } from "./growth";
import { AREAS, AREA_IDS, type AreaId, type Readiness } from "./readiness";
import { PLACES, TOPICS } from "./snapshot";

export type Milestone = {
  id: string;
  /** Which part of the 90 days, or the target itself. */
  when: "30" | "60" | "90" | "target";
  /** The due date (ISO, the day's start in UTC); the page writes it out on the company's clock. */
  due: string;
  kind: "fix" | "answer" | "step" | "check" | "target";
  title: string;
  owner: string;
  /** What to look at to know it is done. */
  metric: string;
  prerequisite: string | null;
  impact: string | null;
  confidence: string;
  link: { name: string; href: string } | null;
  /** A growth step's more jobs a month in all, as figures (stage 17 part 2: what the records are held against). */
  jobs?: Range | null;
};
export type Risk = { area: string; risk: string; mitigation: string };
export type Roadmap = { pace: PaceId; paceName: string; months: number; chosen: boolean; start: string; milestones: Milestone[]; risks: Risk[]; checkpoints: string[]; note: string | null };

const DAY = 86_400_000;
const OWNER = "You";
const FROM_ANSWERS = "From your own answers";
const FROM_FIGURES = "From your figures and JobFlex's records — a range, not a promise";

/** How to know each fix is done: something the owner can look at. */
export const FIX_METRIC: Record<AreaId, string> = {
  cash: "Asked again on Ready to grow, your cash would last a month or more with no money coming in",
  money: "The last 3 finished jobs, each one's cost written beside its price — and none over",
  delivery: "A few overflow jobs done by a subcontracted crew, each one in JobFlex",
  sales: "Every new lead answered the same day — the reply speed on My business",
  owner: "One thing you did every day, done by someone else for a month",
};
export const CHECK = "Before the next step: your cash still lasts as long as it did, and the newest finished jobs cost no more than their price.";

const iso = (start: number, days: number) => new Date(Math.floor(start / DAY) * DAY + days * DAY).toISOString();
const link = (id: AreaId) => (AREAS[id].where ? { name: PLACES[AREAS[id].where!].name, href: PLACES[AREAS[id].where!].href } : null);
const scale = (r: Range, k: number): Range => ({ min: r.min * k, max: r.max * k });

/**
 * The 90 days and the target, for the pace the owner chose (the careful one until they choose). `now`: when the page
 * is read; the roadmap starts on the day the pace was chosen, or today.
 */
export function roadmapOf(view: GrowthView, r: Readiness, now: string, quiet: Risk | null = null): Roadmap | null {
  if (!view.target || view.stop) return null;
  const paceId: PaceId = view.record.pace ?? "careful";
  const pace = PACES.find((p) => p.id === paceId)!;
  const startMs = Date.parse(view.record.paceAt ?? now);
  const start = Number.isFinite(startMs) ? startMs : Date.parse(now);
  const due = (days: number) => iso(start, days);
  const ms: Milestone[] = [];
  const v = r.verdict;
  const step = view.jobs ? scale(view.jobs, 1 / pace.months) : null;

  // The first 30 days: the answers it needs, or the fix — or the first step.
  if (v === "cannotTell") {
    const named = r.missing.slice(0, 3).map((t) => TOPICS[t].unknown.toLowerCase());
    const more = r.missing.length - named.length;
    ms.push({ id: "answer", when: "30", due: due(30), kind: "answer", title: `Answer what Ready to grow still needs: ${named.join("; ")}${more > 0 ? `, and ${more} more` : ""}`, owner: OWNER, metric: "Ready to grow says ready, ready if, or not yet — not “I can't tell yet”", prerequisite: null, impact: "Tells whether growing is safe now, and what to fix first", confidence: FROM_ANSWERS, link: null });
  }
  if (r.binding) {
    ms.push({ id: `fix-${r.binding}`, when: "30", due: due(30), kind: "fix", title: AREAS[r.binding].fix, owner: OWNER, metric: FIX_METRIC[r.binding], prerequisite: null, impact: `Closes the gap that would break first: ${AREAS[r.binding].breaks.charAt(0).toLowerCase()}${AREAS[r.binding].breaks.slice(1)}`, confidence: FROM_ANSWERS, link: link(r.binding) });
  }
  const growNow = v === "ready";
  const growAfterFix = v === "readyIf";
  if (v === "cannotTell" && step) {
    ms.push({ id: "step-60", when: "60", due: due(60), kind: "step", title: `If Ready to grow then says ready: ${spanN(step)} more jobs a month`, owner: OWNER, metric: "Jobs started in the month, in JobFlex", prerequisite: "The answers, given — and a verdict that is not “not yet”", impact: `The first step of the ${pace.name.toLowerCase()} pace`, confidence: FROM_FIGURES, link: { name: PLACES.jobs.name, href: PLACES.jobs.href } });
  }
  if (v === "notYet") {
    ms.push({ id: "check-60", when: "60", due: due(60), kind: "check", title: "Check the fix held", owner: OWNER, metric: r.binding ? FIX_METRIC[r.binding] : CHECK, prerequisite: "The first 30 days' fix", impact: null, confidence: FROM_ANSWERS, link: r.binding ? link(r.binding) : null });
    ms.push({ id: "ask-90", when: "90", due: due(90), kind: "answer", title: "Ask Ready to grow again, with your answers as they are now", owner: OWNER, metric: "Ready to grow no longer says not yet", prerequisite: "The fix held for 60 days", impact: "Opens the first growth step", confidence: FROM_ANSWERS, link: null });
  } else if (step && (growNow || growAfterFix)) {
    // Growth: one step a month from day 30 (or from day 60 when a gap is fixed first), a check before each next one.
    const first = growNow ? 30 : 60;
    let k = 1;
    for (const day of [30, 60, 90]) {
      if (day < first) continue;
      const total = scale(view.jobs!, Math.min(k, pace.months) / pace.months);
      if (k > 1) ms.push({ id: `check-${day}`, when: String(day) as Milestone["when"], due: due(day - 7), kind: "check", title: "Check before the next step", owner: OWNER, metric: CHECK, prerequisite: `The step before it, done`, impact: "If either has slipped, stop and fix it before adding more work", confidence: FROM_ANSWERS, link: { name: PLACES.financials.name, href: PLACES.financials.href } });
      ms.push({ id: `step-${day}`, when: String(day) as Milestone["when"], due: due(day), kind: "step", title: `${spanN(total).replace("about", "About")} more jobs a month in all`, owner: OWNER, metric: "Jobs started in the month, in JobFlex", prerequisite: k === 1 ? (growAfterFix ? "The first 30 days' fix, done" : null) : "The check before it, passed", impact: `${spanN(step)} more jobs added this month, at the ${pace.name.toLowerCase()} pace`, confidence: FROM_FIGURES, link: { name: PLACES.jobs.name, href: PLACES.jobs.href }, jobs: total });
      k++;
      if (k > pace.months) break;
    }
    ms.push({ id: "target", when: "target", due: due(Math.round((pace.months * 365) / 12) + (growAfterFix ? 30 : 0)), kind: "target", title: `${view.target.amount} a month, counted as ${view.target.measureName.toLowerCase()}`, owner: OWNER, metric: view.target.measure === "completed" ? "What you finish in a month, as you tell me" : `${view.target.measureName} a month, on My business`, prerequisite: "Every check on the way, passed", impact: view.jobs ? `${spanN(view.jobs)} more jobs a month than today` : null, confidence: FROM_FIGURES, link: null });
  }

  // Risks: what each part of the business would do under more work, and what to do about it.
  const risks: Risk[] = [];
  for (const a of r.areas) {
    if (a.state === "gap") risks.push({ area: a.name, risk: AREAS[a.id].breaks, mitigation: AREAS[a.id].fix });
    else if (a.state === "unknown") risks.push({ area: a.name, risk: `Not known yet: ${a.why.charAt(0).toLowerCase()}${a.why.slice(1)}`, mitigation: "Answer it on Ready to grow, below." });
  }
  if (paceId === "bold" && v !== "notYet") risks.push({ area: "The pace", risk: "Every month adds a lot of work, so a slip in cash or in the money on each job shows up late.", mitigation: "Check cash every two weeks, not every month." });
  // Stage 16 part 2b: the quietest months, from the owner's past file (./pastFile quietRisk) — while growing only.
  if (quiet && v !== "notYet") risks.push(quiet);
  if (view.unknown.some((u) => /ties up in cash/.test(u))) risks.push({ area: "Cash for the extra work", risk: "What the extra work ties up before its customers pay is not known: JobFlex does not hold what a job costs you.", mitigation: "Record the costs of the next few jobs in JobFlex, and the roadmap will carry them." });
  // Sorted as Ready to grow looks at them: cash first.
  const order = (name: string) => {
    const i = AREA_IDS.findIndex((id) => AREAS[id].name === name);
    return i < 0 ? 99 : i;
  };
  risks.sort((a, b) => order(a.area) - order(b.area));

  const checkpoints = v === "notYet" ? ["Day 60: the fix held.", "Day 90: Ready to grow, asked again, no longer says not yet."] : ms.filter((m) => m.kind === "check").map((m) => `Day ${m.when}: ${CHECK.replace("Before the next step: ", "")}`);
  const note = !step && v !== "notYet" && (growNow || growAfterFix) ? "The growth steps need what a typical job brings in: tell me, or how many jobs you do in a month." : null;
  return { pace: paceId, paceName: pace.name, months: pace.months, chosen: view.record.pace !== null, start: iso(start, 0), milestones: ms, risks, checkpoints, note };
}

export const ROADMAP_NOTE = "A plan to follow, not something JobFlex does for you: each step links to where you do it. Worked out again every time you open this tab, from your answers and your records as they are then.";
