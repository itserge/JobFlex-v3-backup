import "server-only";
// BUSINESS ADVISOR · FROM FACTS TO ADVICE THAT MAY BE SHOWN (2026-11-24, stage 7). One function, used by a
// tester's own "Get my first advice" (actions/advisor makeAdvisorSnapshot) and by the admin test bench
// (./benchServer) — so the bench tests exactly what a tester gets: the same instructions, the same model call, the
// same checks, the same single second try, the same daily limit.
//
// In order: the day's limit; the model writes from the numbered facts (./snapshotServer); its price is added to the
// day; code throws out what the facts do not carry (./snapshot checkSnapshot). If nothing survives, it is asked ONCE
// more, told what kind of thing was thrown out — and only if the limit still allows a call. What was thrown out is
// reported from every try: a made-up line in a first answer was still made up.
import type { GoalId } from "./focus";
import { addSpend, readMeter } from "./meterServer";
import { checkSnapshot, fitSources, type Dropped, type SnapFact, type SnapSource, type Snapshot } from "./snapshot";
import { writeSnapshot } from "./snapshotServer";

type Cost = { model: string | null; promptTokens: number; completionTokens: number; cents: number; tries: number };
export type Advised = ({ ok: true; snapshot: Snapshot } | { ok: false; error: "limit" | "off" | "failed" | "refused" }) & Cost & { dropped: Dropped[]; critical: number };

/** `approved`: the approved entries of the evidence library. Only the ones that fit this company are handed on. */
export async function adviseFrom(facts: SnapFact[], goal: GoalId | null, approved: readonly SnapSource[] = []): Promise<Advised> {
  const sources = fitSources(approved, facts);
  const cost: Cost = { model: null, promptTokens: 0, completionTokens: 0, cents: 0, tries: 0 };
  const dropped: Dropped[] = [];
  let critical = 0;
  if (!(await readMeter()).open) return { ok: false, error: "limit", ...cost, dropped, critical };
  let fix: Dropped[] | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const written = await writeSnapshot(facts, goal, fix ? fix.map((d) => d.why) : null, sources);
    cost.tries = attempt;
    cost.cents = Math.round((cost.cents + written.cents) * 100) / 100;
    if (written.cents > 0) await addSpend(written.cents).catch(() => {});
    if (!written.ok) return { ok: false, error: written.error, ...cost, dropped, critical };
    cost.model = written.model;
    cost.promptTokens += written.promptTokens;
    cost.completionTokens += written.completionTokens;
    const checked = checkSnapshot(written.raw, facts, goal, sources);
    dropped.push(...checked.dropped);
    critical += checked.critical;
    if (checked.snapshot) return { ok: true, snapshot: checked.snapshot, ...cost, dropped, critical };
    // Nothing survived. One more try, if the day's limit still allows a call; never a third.
    if (attempt === 2 || !(await readMeter()).open) break;
    fix = checked.dropped;
  }
  return { ok: false, error: "refused", ...cost, dropped, critical };
}
