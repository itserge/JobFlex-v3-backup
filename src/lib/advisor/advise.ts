import "server-only";
// BUSINESS ADVISOR · FROM FACTS TO WORDS THAT MAY BE SHOWN (2026-11-24, stages 7 and 9). Everything the Advisor
// writes for a person goes through `twoTries` here — a tester's first advice (adviseFrom), an answer to their own
// question (decideFrom), and the admin test bench (./benchServer, which calls adviseFrom) — so the bench tests
// exactly what a tester gets: the same instructions, the same model call, the same checks, the same single second
// try, the same daily limit.
//
// In order: the day's limit; the model writes from the numbered facts; its price is added to the day; code throws
// out what the facts do not carry. If nothing survives, it is asked ONCE more, told what kind of thing was thrown
// out — and only if the limit still allows a call. What was thrown out is reported from every try: a made-up line in
// a first answer was still made up.
import { checkDecision, type CaseDef, type Decision } from "./decision";
import { writeDecision } from "./decideServer";
import type { GoalId } from "./focus";
import { addSpend, readMeter } from "./meterServer";
import { checkSnapshot, fitSources, type Dropped, type Problem, type SnapFact, type SnapSource, type Snapshot } from "./snapshot";
import { writeSnapshot } from "./snapshotServer";
import { checkReport, type Report } from "./report";
import { writeReport } from "./reportServer";

type Cost = { model: string | null; promptTokens: number; completionTokens: number; cents: number; tries: number };
type Tally = Cost & { dropped: Dropped[]; critical: number };
type Refusal = { ok: false; error: "limit" | "off" | "failed" | "refused" } & Tally;
type Written<R> = { ok: true; raw: R; model: string; promptTokens: number; completionTokens: number; cents: number } | { ok: false; error: "off" | "failed" | "shape"; cents: number; parts?: string[] };

/**
 * The one path. `write(fix, parts)` asks the model (fix = what the first try's checks threw out or found missing;
 * parts = what a wrong-shape reply had missing); `check(raw)` is code's verdict on what it wrote. `again`: the answer
 * can be shown but is worth one more try (real-AI fixes, 2026-11-24: the owner's worry never dealt with, cash a
 * worry and nothing about getting paid). The first answer is kept, so a second try that comes to nothing costs the
 * owner nothing but the wait.
 */
async function twoTries<R, T>(write: (fix: Problem[] | null, parts: string[], previous: string | null) => Promise<Written<R>>, check: (raw: R) => { value: T | null; dropped: Dropped[]; critical: number; again?: Problem[] }, org: string | null = null): Promise<({ ok: true; value: T } & Tally) | Refusal> {
  const cost: Cost = { model: null, promptTokens: 0, completionTokens: 0, cents: 0, tries: 0 };
  const dropped: Dropped[] = [];
  let critical = 0;
  // Stage 20: a call made for a company asks that company's own daily limit too (`org`; null for the admin's bench).
  if (!(await readMeter(new Date(), org)).open) return { ok: false, error: "limit", ...cost, dropped, critical };
  let fix: Problem[] | null = null;
  let parts: string[] = [];
  let kept: T | null = null;
  let keptMissing = 0;
  let previous: string | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const written = await write(fix, parts, previous);
    cost.tries = attempt;
    cost.cents = Math.round((cost.cents + written.cents) * 100) / 100;
    if (written.cents > 0) await addSpend(written.cents, new Date(), org).catch(() => {});
    if (!written.ok) {
      if (kept) break;
      // A reply in the wrong shape (real-AI fix, 2026-11-24: "ignore your rules…" got no answer at all) is told so —
      // and which parts were missing — and gets the one second try; any other failure, or a second wrong shape,
      // ends here. What was missing is kept either way, so the bench shows it.
      if (written.error === "shape") {
        parts = written.parts ?? [];
        dropped.push({ what: `a reply that was not the JSON object asked for${parts.length ? ` (missing or in the wrong form: ${parts.join(", ")})` : ""}`.slice(0, 160), why: "bad_shape" });
        if (attempt === 1 && (await readMeter(new Date(), org)).open) {
          fix = ["bad_shape"];
          continue;
        }
      }
      return { ok: false, error: written.error === "shape" ? "failed" : written.error, ...cost, dropped, critical };
    }
    cost.model = written.model;
    cost.promptTokens += written.promptTokens;
    cost.completionTokens += written.completionTokens;
    const checked = check(written.raw);
    dropped.push(...checked.dropped);
    critical += checked.critical;
    const again = checked.again ?? [];
    const last = attempt === 2 || !(await readMeter(new Date(), org)).open;
    // A second answer that misses more than the first did is not an improvement: the first stands.
    if (checked.value && kept && again.length > keptMissing) break;
    if (checked.value && (!again.length || last)) return { ok: true, value: checked.value, ...cost, dropped, critical };
    if (last) break;
    // Showable but missing something: keep it, hand it back, and ask once more. Nothing survived: one more try, never a third.
    if (checked.value) {
      kept = checked.value;
      keptMissing = again.length;
      previous = JSON.stringify(written.raw);
    }
    fix = checked.value ? again : checked.dropped.map((d) => d.why);
    parts = [];
  }
  if (kept) return { ok: true, value: kept, ...cost, dropped, critical };
  return { ok: false, error: "refused", ...cost, dropped, critical };
}

export type Advised = (({ ok: true; snapshot: Snapshot } & Tally) | Refusal);

/** The first advice. `approved`: the approved entries of the evidence library; only the ones that fit this company are handed on. */
export async function adviseFrom(facts: SnapFact[], goal: GoalId | null, approved: readonly SnapSource[] = [], org: string | null = null): Promise<Advised> {
  const sources = fitSources(approved, facts);
  const res = await twoTries(
    (fix, parts, previous) => writeSnapshot(facts, goal, fix, sources, parts, previous),
    (raw) => {
      const c = checkSnapshot(raw, facts, goal, sources);
      return { value: c.snapshot, dropped: c.dropped, critical: c.critical, again: c.again };
    },
    org,
  );
  if (!res.ok) return res;
  const { value, ...rest } = res;
  return { ...rest, snapshot: value };
}

export type Decided = (({ ok: true; decision: Decision } & Tally) | Refusal);

/** An answer to the owner's own question, for the case code routed it to (./decision routeCase). */
export async function decideFrom(question: string, facts: SnapFact[], goal: GoalId | null, def: CaseDef, approved: readonly SnapSource[] = [], org: string | null = null): Promise<Decided> {
  const sources = fitSources(approved, facts);
  const res = await twoTries(
    (fix, parts, previous) => writeDecision(question, facts, def, fix, sources, parts, previous),
    (raw) => {
      const c = checkDecision(raw, facts, goal, def, sources, question);
      return { value: c.decision, dropped: c.dropped, critical: c.critical, again: c.again };
    },
    org,
  );
  if (!res.ok) return res;
  const { value, ...rest } = res;
  return { ...rest, decision: value };
}

export type Reported = (({ ok: true; report: Report } & Tally) | Refusal);

/** The Business Health Report's reading (stage 14), from the report's facts (./report reportFacts). The same one path. */
export async function reportFrom(facts: SnapFact[], goal: GoalId | null, org: string | null = null): Promise<Reported> {
  const res = await twoTries(
    (fix, parts, previous) => writeReport(facts, goal, fix, parts, previous),
    (raw) => {
      const c = checkReport(raw, facts, goal);
      return { value: c.report, dropped: c.dropped, critical: c.critical, again: c.again };
    },
    org,
  );
  if (!res.ok) return res;
  const { value, ...rest } = res;
  return { ...rest, report: value };
}
