// BUSINESS ADVISOR · READY TO GROW? (2026-11-24, stage 10 part 2 — the prompt's Phase 1 item 7 "basic scaling
// readiness", §63.5 point 9 "ready now, conditionally ready, or not yet ready", §63.8 "not all owners should scale",
// and GROW-01: "a growth request reviews current sales, team, capacity and cash readiness before recommending more
// advertising or hiring"). Pure: no model, no database — the page runs it too, so a tapped answer shows at once.
//
// The verdict is CODE'S, worked out from the owner's own tapped answers, never a model's guess and never a score:
//   · five parts of the business — cash, money on each job, crews, leads, the owner's own time — each "ready",
//     "a gap" or "not known yet", with the reason in the owner's own answer;
//   · NOT YET when cash or money on each job is a gap: growing spends cash before customers pay, and more jobs
//     priced the same way lose more;
//   · I CAN'T TELL YET while any part is not known — and the next question to tap is the one that would tell;
//   · READY IF … when the only gaps are crews, leads or the owner's time — named, the first one to fix;
//   · READY when nothing is a gap — still in steps that can be checked.
// What would break first if the work doubled, and what to fix before spending on more leads, are fixed words per part.
// The one figure it gives is plain arithmetic on two figures the owner said (jobs a month, crews), as a range, and
// only as "at today's pace": it never says how many crews, how much cash or how many leads a company needs.

import { PLACES, TOPICS, type PlaceId, type SnapFact, type TopicId, type ToldFact } from "./snapshot";
import type { FieldValue } from "./understand";

export type AreaId = "cash" | "money" | "delivery" | "sales" | "owner";
export type AreaState = "ok" | "gap" | "unknown";
export type Verdict = "ready" | "readyIf" | "notYet" | "cannotTell";

type AreaDef = { name: string; topics: TopicId[]; breaks: string; fix: string; where: PlaceId | null };
/** In the order they are looked at — and the order a gap is fixed in: cash before money, money before more work. */
export const AREA_IDS: readonly AreaId[] = ["cash", "money", "delivery", "sales", "owner"];
export const AREAS: Record<AreaId, AreaDef> = {
  cash: {
    name: "Cash",
    topics: ["cash", "terms"],
    breaks: "Wages and materials come due before customers pay, so the bank account runs dry first.",
    fix: "Change how new jobs are paid — a deposit, and a payment as each stage finishes — before taking on more of them.",
    where: "financials",
  },
  money: {
    name: "Money on each job",
    topics: ["jobCost", "overBudget"],
    breaks: "If jobs already cost more than their price, twice the jobs means twice the loss.",
    fix: "Go through your last 3 finished jobs: what each was priced at, and what it really cost. Fix the price of the kind that goes over.",
    where: "jobs",
  },
  delivery: {
    name: "Crews and room for more work",
    topics: ["backlog"],
    breaks: "Your crews are already full, so new customers wait longer for a start date — and some go elsewhere.",
    fix: "Try the extra work with a subcontracted crew on a few overflow jobs before hiring anyone.",
    where: "jobs",
  },
  sales: {
    name: "Leads and how fast you answer them",
    topics: ["leads", "reply"],
    breaks: "There is not enough work coming in to keep more people busy, or the leads you pay for go cold before you call.",
    fix: "Answer every new lead the same day for a month before paying for more of them.",
    where: "leads",
  },
  owner: {
    name: "Your own time",
    topics: ["ownerTime"],
    breaks: "Everything still runs through you, so the extra work waits on you.",
    fix: "Hand one thing you do every day — the phones, the schedule, or the supply orders — to someone else for a month.",
    where: null,
  },
};

export const VERDICT_HEAD: Record<Verdict, string> = {
  ready: "Ready to grow — in steps you can check.",
  readyIf: "Ready to grow, if you fix one thing first.",
  notYet: "Not yet.",
  cannotTell: "I can't tell yet.",
};

export type Answers = Partial<Record<TopicId, string>>;
/** Two figures the owner said, as ranges: jobs a month and crews. Null when either is missing. */
export type Pace = { jobs: { min: number; max: number }; crews: { min: number; max: number } } | null;

export type AreaView = { id: AreaId; name: string; state: AreaState; why: string };
export type Readiness = {
  verdict: Verdict;
  head: string;
  /** The one sentence under the head: why this verdict. */
  line: string;
  areas: AreaView[];
  /** The part to fix first: the first gap in the order above, or null. */
  binding: AreaId | null;
  breaksFirst: string | null;
  fixFirst: { text: string; where: { name: string; href: string } | null } | null;
  /** What it still needs to know, in the order it would ask; the first is asked now. */
  missing: TopicId[];
  /** "At today's pace…" — arithmetic on the owner's two figures, or null. */
  pace: string | null;
};

const said = (a: Answers, t: TopicId): string | null => {
  const v = a[t];
  return v && (TOPICS[t].options as readonly string[]).includes(v) ? v : null;
};
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One part of the business, from the owner's answers only. */
function judgeArea(id: AreaId, a: Answers): { state: AreaState; why: string; missing: TopicId[] } {
  const missing = AREAS[id].topics.filter((t) => !said(a, t));
  if (id === "cash") {
    const cash = said(a, "cash");
    const terms = said(a, "terms");
    const atEnd = terms === "Everything at the end" ? " — and customers pay everything at the end, so you pay for every new job first" : "";
    if (cash === "Less than 2 weeks" || cash === "About a month") return { state: "gap", why: `Your cash would last ${lower(cash)} with no money coming in${atEnd}.`, missing };
    if (cash) return { state: "ok", why: `Your cash would last ${lower(cash)} with no money coming in${atEnd}.`, missing };
    return { state: "unknown", why: "I don't know yet how long your cash would last with no money coming in.", missing: ["cash", ...missing.filter((t) => t !== "cash")] };
  }
  if (id === "money") {
    const cost = said(a, "jobCost");
    const over = said(a, "overBudget");
    if (cost === "No, I find out at the end") return { state: "gap", why: "You find out what a job cost only at the end.", missing };
    if (over === "Most jobs") return { state: "gap", why: "Most jobs cost more than you priced them.", missing };
    if (over === "I don't know until the end") return { state: "gap", why: "You don't know whether a job went over until it is finished.", missing };
    if (cost && over) return { state: "ok", why: `${cost === "Yes, I track it job by job" ? "You track what each job costs" : "You know roughly what a job costs"}, and ${over === "Rarely" ? "jobs rarely" : "only some jobs"} cost more than you priced them.`, missing };
    return { state: "unknown", why: "I don't know yet whether your jobs make money as priced.", missing };
  }
  if (id === "delivery") {
    const backlog = said(a, "backlog");
    if (backlog === "A month or more") return { state: "gap", why: "Your crews are booked a month or more ahead.", missing };
    if (backlog) return { state: "ok", why: `Your crews are booked ${lower(backlog)} ahead, so there is room for more work.`, missing };
    return { state: "unknown", why: "I don't know yet how far ahead your crews are booked.", missing };
  }
  if (id === "sales") {
    const leads = said(a, "leads");
    const reply = said(a, "reply");
    if (leads === "Not enough") return { state: "gap", why: "You don't have enough leads right now.", missing };
    if (reply === "The next day or later") return { state: "gap", why: "A new lead usually hears back the next day or later.", missing };
    if (leads) return { state: "ok", why: `${leads === "More than we can handle" ? "You have more leads than you can handle" : "You have about enough leads"}${reply ? `, and a new lead hears back ${lower(reply)}` : ""}.`, missing: missing.filter((t) => t !== "reply") };
    return { state: "unknown", why: "I don't know yet whether you have enough leads.", missing };
  }
  const week = said(a, "ownerTime");
  if (week === "A bit of everything") return { state: "gap", why: "Your own week goes to a bit of everything — it all still runs through you.", missing };
  if (week) return { state: "ok", why: `Most of your own week goes to ${lower(week)}.`, missing };
  return { state: "unknown", why: "I don't know yet where your own week goes.", missing };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const span = (lo: number, hi: number) => (round1(lo) === round1(hi) ? `${round1(lo)}` : `${round1(lo)}–${round1(hi)}`);

/** "At today's pace…": twice the work at the jobs each crew does now. Arithmetic on the owner's figures, as a range. */
export function paceLine(pace: Pace): string | null {
  if (!pace || pace.crews.min <= 0 || pace.jobs.min <= 0) return null;
  const perLo = pace.jobs.min / pace.crews.max;
  const perHi = pace.jobs.max / pace.crews.min;
  const crewsLo = pace.crews.min * 2;
  const crewsHi = pace.crews.max * 2;
  return `At today's pace — about ${span(perLo, perHi)} jobs a month for each crew — twice the work (about ${span(pace.jobs.min * 2, pace.jobs.max * 2)} jobs a month) needs about ${span(crewsLo, crewsHi)} crews' worth of work: your own, subcontracted, or the same crews working faster. Worked out from the rough figures you gave me; it is not a plan.`;
}

const rangeOf = (v: FieldValue | null | undefined): { min: number; max: number } | null => {
  if (!v) return null;
  if (v.kind === "count") return { min: v.n, max: v.n };
  if (v.kind === "range" || v.kind === "money") return { min: v.min, max: v.max };
  return null;
};
/** The two figures pace needs, from what the owner confirmed. */
export function paceOf(told: readonly ToldFact[]): Pace {
  const jobs = rangeOf(told.find((t) => t.key === "jobsPerMonth")?.value);
  const crews = rangeOf(told.find((t) => t.key === "crews")?.value);
  return jobs && crews ? { jobs, crews } : null;
}
/** The owner's tapped answers, from what they confirmed. */
export function answersOf(told: readonly { key: string; text: string }[]): Answers {
  const out: Answers = {};
  for (const t of told) if (t.key.startsWith("q.")) out[t.key.slice(2) as TopicId] = t.text;
  return out;
}

export function readiness(answers: Answers, pace: Pace = null): Readiness {
  const judged = AREA_IDS.map((id) => ({ id, ...judgeArea(id, answers) }));
  const areas: AreaView[] = judged.map((j) => ({ id: j.id, name: AREAS[j.id].name, state: j.state, why: j.why }));
  const gaps = judged.filter((j) => j.state === "gap").map((j) => j.id);
  const unknown = judged.filter((j) => j.state === "unknown");
  const missing = [...new Set(unknown.flatMap((j) => j.missing))];
  const hard = gaps.find((g) => g === "cash" || g === "money") ?? null;
  const verdict: Verdict = hard ? "notYet" : unknown.length ? "cannotTell" : gaps.length ? "readyIf" : "ready";
  const binding = hard ?? (verdict === "readyIf" ? gaps[0] : null);
  const line =
    verdict === "notYet"
      ? hard === "cash"
        ? "Growing spends cash before it brings any in — wages, materials and deposits are paid before customers pay. Fix cash first."
        : "More jobs priced the way they are now would lose more, not make more. Fix the money on each job first."
      : verdict === "cannotTell"
        ? `${missing.length === 1 ? "One more answer" : `${missing.length} more answers`} and I can tell you. ${gaps.length ? `So far: ${gaps.map((g) => lower(AREAS[g].name)).join(" and ")} ${gaps.length === 1 ? "is a gap" : "are gaps"}.` : "Nothing I know of so far stops you."}`
        : verdict === "readyIf"
          ? `The first thing to fix: ${lower(AREAS[binding!].name)}.${gaps.length > 1 ? ` Then ${gaps.slice(1).map((g) => lower(AREAS[g].name)).join(" and ")}.` : ""} Cash and the money on each job look ready.`
          : "Nothing in your answers stops you. Grow in steps, and check cash and the money on each job after each one.";
  return {
    verdict,
    head: VERDICT_HEAD[verdict],
    line,
    areas,
    binding,
    breaksFirst: binding ? AREAS[binding].breaks : null,
    fixFirst: binding ? { text: AREAS[binding].fix, where: AREAS[binding].where ? { name: PLACES[AREAS[binding].where!].name, href: PLACES[AREAS[binding].where!].href } : null } : null,
    missing,
    pace: paceLine(pace),
  };
}

// ── as a fact the AI is handed, for a question about growing ─────────────────

export const READINESS_ID = "c.readiness";
const STATE_WORD: Record<AreaState, string> = { ok: "ready", gap: "a gap", unknown: "not known yet" };

/** The verdict as one numbered fact: words only — no figure, so nothing in it can be quoted as a number. */
export function readinessFact(r: Readiness): SnapFact {
  const parts = r.areas.map((x) => `${x.name}: ${STATE_WORD[x.state]}`).join("; ");
  return {
    id: READINESS_ID,
    label: "calculated",
    name: "Ready to grow? (worked out by code from the owner's own answers)",
    text: `${r.head} ${r.binding ? `Fix first: ${lower(AREAS[r.binding].name)}. ` : ""}${parts}.`,
    note: "This verdict is not yours to change: explain it.",
  };
}

/** The verdict a fact list carries, read back from the fact code wrote; null when there is none. */
export function verdictIn(facts: readonly SnapFact[]): Verdict | null {
  const f = facts.find((x) => x.id === READINESS_ID);
  if (!f) return null;
  return (Object.keys(VERDICT_HEAD) as Verdict[]).find((v) => f.text.startsWith(VERDICT_HEAD[v])) ?? null;
}
