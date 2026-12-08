// BUSINESS ADVISOR · THE HEALTH REPORT OVER TIME (2026-11-26, stage 14 part 3 — the prompt's §62.3 "Make it accessible
// later and comparable over time; do not overwrite historical baselines when new data arrives"; item 9 "Next review
// date and outcome-tracking mechanism"; BHA-03 "Given new payment and cost records, then the next health review
// reflects changed data and preserves prior dated baseline"). Pure: no model, no database.
//
// Every report is kept as it was written, with the facts it stood on that day (./report KeptReport). Nothing here
// rewrites one. Plain code sets the newest beside the one before it:
//   · WHAT CHANGED IN THE FACTS — the same comparison as Today's "what changed" (./today whatChanged): a fact known
//     then and different now, known now and not then, or no longer there. Code's own arithmetic and the trade notes
//     are not facts about the company and are left out.
//   · WHERE EACH AREA STANDS AMONG THE TOP THREE — by area, because two readings word the same priority differently:
//     first then and first now; new among the three; no longer among them.
//   · HOW SOON EACH AREA MATTERS — an urgency that changed between the two readings.
// No number is worked out here, and none is said to have improved or worsened: the reader sees both and judges.
import { HEALTH_AREAS, type HealthAreaId } from "./health";
import { URGENCY_WORD, type KeptReport, type Urgency } from "./report";
import { whatChanged, type Change } from "./today";

/** How many earlier reports the page lists. */
export const PAST_MAX = 6;

const nameOf = (id: HealthAreaId) => HEALTH_AREAS.find((a) => a.id === id)!.name;

export type RankChange = { area: HealthAreaId; areaName: string; then: number | null; now: number | null; titleThen: string | null; titleNow: string | null; word: string };
export type UrgencyChange = { area: HealthAreaId; areaName: string; was: string; now: string };
export type ReportCompare = { since: string; facts: Change[]; ranks: RankChange[]; urgency: UrgencyChange[] };

/** "1st", "2nd", "3rd". */
const place = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : "3rd");

/**
 * The newest report beside the one before it. `prev` must be the earlier one. Facts are compared without code's own
 * comparisons of two periods (h.) and without the trade notes (k.): those are not facts about the company.
 */
export function compareReports(prev: KeptReport, now: KeptReport): ReportCompare {
  const own = (k: KeptReport) => k.facts.filter((f) => !f.id.startsWith("h.") && !f.id.startsWith("k.") && !f.id.startsWith("f."));
  const facts = whatChanged(own(prev), own(now), 10);
  const rankIn = (k: KeptReport, area: HealthAreaId) => {
    const i = k.report.priorities.findIndex((p) => p.area === area);
    return i < 0 ? null : i + 1;
  };
  const titleIn = (k: KeptReport, area: HealthAreaId) => k.report.priorities.find((p) => p.area === area)?.title ?? null;
  const areas = HEALTH_AREAS.map((a) => a.id).filter((id) => rankIn(prev, id) !== null || rankIn(now, id) !== null);
  const ranks: RankChange[] = areas
    .map((area) => {
      const then = rankIn(prev, area);
      const nowRank = rankIn(now, area);
      const word = then === null ? `New among the top three: ${place(nowRank!)} now` : nowRank === null ? `No longer among the top three (was ${place(then)})` : then === nowRank ? `${place(nowRank)} then and now` : `${place(then)} then, ${place(nowRank)} now`;
      return { area, areaName: nameOf(area), then, now: nowRank, titleThen: titleIn(prev, area), titleNow: titleIn(now, area), word };
    })
    .sort((a, b) => (a.now ?? 9) - (b.now ?? 9) || (a.then ?? 9) - (b.then ?? 9));
  const urgencyOf = (k: KeptReport, area: HealthAreaId): Urgency | null => k.report.areas.find((x) => x.id === area)?.urgency ?? null;
  const urgency: UrgencyChange[] = HEALTH_AREAS.flatMap((a) => {
    const was = urgencyOf(prev, a.id);
    const is = urgencyOf(now, a.id);
    return was && is && was !== is ? [{ area: a.id, areaName: a.name, was: URGENCY_WORD[was], now: URGENCY_WORD[is] }] : [];
  });
  return { since: prev.madeAt, facts, ranks, urgency };
}

export type PastReport = { madeAt: string; top: { area: HealthAreaId; areaName: string; title: string }[] };
export type ReportHistory = { compare: ReportCompare | null; past: PastReport[] };

/** `kept`: the company's reports, newest first. The first is the one on screen; the rest are listed, never rewritten. */
export function reportHistory(kept: readonly KeptReport[]): ReportHistory {
  const sorted = [...kept].sort((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt));
  if (sorted.length < 2) return { compare: null, past: [] };
  return {
    compare: compareReports(sorted[1], sorted[0]),
    past: sorted.slice(1, 1 + PAST_MAX).map((k) => ({ madeAt: k.madeAt, top: k.report.priorities.map((p) => ({ area: p.area, areaName: nameOf(p.area), title: p.title })) })),
  };
}

export const HISTORY_NOTE = "Each report is kept as it was written, with the facts it stood on that day. A new one is added beside them; none is changed.";
