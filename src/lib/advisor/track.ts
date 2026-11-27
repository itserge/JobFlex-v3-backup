// BUSINESS ADVISOR · THE ROADMAP, FOLLOWED WEEK BY WEEK (2026-11-27, stage 17 part 2 — the prompt's SCALE-05 "Given
// the owner accepts a 90-day growth plan, then weekly reviews track actual milestones and recommend adjustments based
// on observed changes"; §63.6 "Recalculate when sales, capacity, prices or costs change. Distinguish recommendations
// from actions"). Pure: no model, no database.
//
// The founder's choices (2026-11-27): each step of the roadmap is marked like a piece of advice (Doing, Done, Put
// off, Not for me) and JobFlex's records verify it where they can; a growth step is verified by the jobs started in
// JobFlex in its 30 days, the target by the month's own measure; when a step is behind or a check does not pass, the
// review says HOLD — the next step waits — and offers the slower pace. The plan's dates never move on their own.
//
// The rules:
//   · A PLAN IS FOLLOWED ONLY ONCE ITS PACE IS PICKED: its days start on that day, so each step keeps one name.
//   · A STEP'S 30 DAYS ARE THE 30 DAYS BEFORE ITS DUE DAY, set beside the 30 days before the plan began — both from
//     JobFlex's own records, so work kept outside JobFlex is missing from both alike.
//   · THE FIX, THE ANSWERS AND THE CHECKS rest on the owner's answers and word: the records cannot see cash in hand.
import { PACES, type GrowthView, type PaceId } from "./growth";
import { money } from "./numbers";
import type { Readiness } from "./readiness";
import type { Milestone, Roadmap } from "./roadmap";
import { AREAS } from "./readiness";
import { STATE_WORD, type FollowRecord, type ItemState } from "./weekly";

const DAY = 86_400_000;
/** A step's records: the jobs started and the money in a span of days. */
export type Span = { from: string; to: string; jobs: number; sold: number; invoiced: number; collected: number };
export type StepCheck = { kind: "verified" | "behind" | "onTheWay" | "cannot"; text: string };
export type StepTrack = { key: string; id: string; when: Milestone["when"]; kind: Milestone["kind"]; title: string; due: string; state: ItemState; stateWord: string; until: string | null; back: boolean; check: StepCheck };
export type Track = { followed: boolean; steps: StepTrack[]; hold: { text: string; slower: { id: PaceId; name: string; months: number } | null } | null };

/** A step's name for the owner's marks: the plan's first day and the step. */
export const stepKey = (start: string, id: string) => `g:${start}:${id}`;
export const STEP_KEY = /^g:\d{4}-\d{2}-\d{2}T[\d:.]+Z:[a-z0-9-]{2,20}$/;
const day = (ms: number) => new Date(ms).toISOString();

/** The spans of days the records are read for: the 30 days before the plan, and each step's and the target's 30 days once they have begun. */
export function spansNeeded(plan: Roadmap, now: string): { id: string; from: string; to: string }[] {
  if (!plan.chosen) return [];
  const nowMs = Date.parse(now);
  const start = Date.parse(plan.start);
  const out = [{ id: "base", from: day(start - 30 * DAY), to: day(start) }];
  for (const m of plan.milestones) {
    if (m.kind !== "step" && m.kind !== "target") continue;
    const to = Date.parse(m.due);
    const from = to - 30 * DAY;
    if (from <= nowMs) out.push({ id: m.id, from: day(from), to: day(Math.min(to, nowMs)) });
  }
  return out;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function checkStep(m: Milestone, plan: Roadmap, spans: Record<string, Span>, view: GrowthView, r: Readiness, nowMs: number): StepCheck {
  const dueMs = Date.parse(m.due);
  const span = spans[m.id];
  const base = spans.base;
  const fits = (s: Span | undefined) => !!s && Date.parse(s.from) === dueMs - 30 * DAY;
  if (m.kind === "step") {
    if (!m.jobs) return { kind: "cannot", text: "This step has no job count to check." };
    if (!fits(span) || !base) return { kind: "cannot", text: "JobFlex counts the jobs started once this step's 30 days begin." };
    const need = Math.ceil(m.jobs.min);
    const more = span.jobs - base.jobs;
    const said = `${plural(span.jobs, "job")} started in JobFlex in this step's 30 days, against ${base.jobs} in the 30 days before the plan — ${more > 0 ? `${more} more` : "none more"}; the step is ${need} more.`;
    if (more >= need) return { kind: "verified", text: said };
    return { kind: dueMs <= nowMs ? "behind" : "onTheWay", text: said };
  }
  if (m.kind === "target") {
    const t = view.target;
    if (!t || view.record.amount === null) return { kind: "cannot", text: "No target to check." };
    if (t.measure === "completed") return { kind: "cannot", text: "JobFlex does not record finished work as a sum, so it cannot check this target." };
    if (!fits(span)) return { kind: "cannot", text: "JobFlex checks the target in its last 30 days." };
    const got = span[t.measure];
    const said = `${money(got)} ${t.measureName.toLowerCase()} in JobFlex in the target's last 30 days, against ${t.amount}.`;
    if (got >= view.record.amount) return { kind: "verified", text: said };
    return { kind: dueMs <= nowMs ? "behind" : "onTheWay", text: said };
  }
  if (m.kind === "answer") return { kind: "cannot", text: r.verdict === "cannotTell" ? "Ready to grow still cannot tell: it rests on your answers." : "Ready to grow can tell now, from your answers." };
  if (m.kind === "fix") {
    const area = m.id.replace(/^fix-/, "");
    return { kind: "cannot", text: r.binding === area ? `By your answers, ${AREAS[r.binding].name.toLowerCase()} is still the gap on Ready to grow.` : "By your answers, Ready to grow no longer finds this a gap." };
  }
  return { kind: "cannot", text: "Your word: mark it Done when both still hold, or Did not pass." };
}

/** The checks' own words: a check "not for me" is one that did not pass. */
const wordOf = (kind: Milestone["kind"], state: ItemState) => (kind === "check" && state === "no" ? "Did not pass" : kind === "check" && state === "done" ? "Passed — your word" : STATE_WORD[state]);

/**
 * The roadmap with each step's mark and the records' check, and whether the next step should wait. `spans`: the
 * records for spansNeeded, by id; `follow`: the owner's marks (./weekly); `r`: Ready to grow on the answers given.
 */
export function trackOf(plan: Roadmap | null, view: GrowthView | null, spans: Record<string, Span>, follow: FollowRecord, r: Readiness, now: string): Track {
  if (!plan || !view || !plan.chosen) return { followed: false, steps: [], hold: null };
  const nowMs = Date.parse(now);
  const steps: StepTrack[] = plan.milestones.map((m) => {
    const key = stepKey(plan.start, m.id);
    const e = follow.items[key] ?? null;
    let state: ItemState = e?.state ?? "open";
    const back = state === "later" && !!e?.until && Date.parse(e.until) <= nowMs;
    if (back) state = "open";
    const check = checkStep(m, plan, spans, view, r, nowMs);
    const verified = state === "done" && check.kind === "verified";
    return { key, id: m.id, when: m.when, kind: m.kind, title: m.title, due: m.due, state, stateWord: verified ? "Verified in JobFlex" : wordOf(m.kind, state), until: state === "later" ? (e?.until ?? null) : null, back, check };
  });
  // HOLD, never re-date: the first step behind, or a check that did not pass, stops the next step.
  // The slower pace: the same target over more months (PACES runs careful, middle, bold).
  const idx = PACES.findIndex((p) => p.id === plan.pace);
  const slowerPace = idx > 0 ? PACES[idx - 1] : null;
  const offer = slowerPace ? { id: slowerPace.id, name: slowerPace.name, months: slowerPace.months } : null;
  const behind = steps.find((s) => (s.kind === "step" || s.kind === "target") && s.check.kind === "behind" && s.state !== "no");
  const failed = steps.find((s) => s.kind === "check" && s.state === "no");
  const hold = behind
    ? { text: `Behind: “${behind.title}” — ${behind.check.text} Hold the next step until this one is done. The dates stay as they are.`, slower: offer }
    : failed
      ? { text: `A check did not pass (${failed.title.toLowerCase()}): hold the next step until it does. The dates stay as they are.`, slower: offer }
      : null;
  return { followed: true, steps, hold };
}

/** What the weekly review shows of the plan: steps due in the next seven days, and steps past due and not done. */
export function dueSteps(track: Track, now: string): (StepTrack & { late: boolean })[] {
  const nowMs = Date.parse(now);
  return track.steps
    .filter((s) => s.state !== "done" && s.state !== "no")
    .map((s) => ({ ...s, late: Date.parse(s.due) < nowMs }))
    .filter((s) => s.late || Date.parse(s.due) <= nowMs + 7 * DAY)
    .slice(0, 5);
}
