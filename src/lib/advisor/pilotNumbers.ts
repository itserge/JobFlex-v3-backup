import "server-only";
// BUSINESS ADVISOR · THE PILOT'S NUMBERS (2026-11-27, stage 20 part 2 — the prompt's "Iterate on comprehension,
// correction effort, and first useful outcome"; its success metrics "time to first useful recommendation … structured-
// field confirmation rate … repeat use"). For Admin → Business Advisor → Pilot, platform admins only. Reads only — the
// Advisor's own rows and tables, every query by the tester's company; no company record (no job, proposal, invoice,
// client, payment) is read.
//
// What each line means, said on the page too:
//   · accepted          when this person accepted the pilot terms (./pilot)
//   · to first advice   minutes from accepting to the company's first advice made after it
//   · told / corrected  details confirmed and still standing / confirmed details later replaced by a newer one
//   · advice, reports, questions, weeks kept — how often it was used
//   · 👍 / 👎            the ratings people in that company gave (./ratings), and their lines
//   · AI today / 7 days what the company's model calls cost (the meter's own totals)
import { db } from "@/lib/db";
import { advisorTestersNamed, readAdvisorGate } from "./access";
import { cleanSpent, dayKey } from "./meter";
import { readPilot } from "./pilotServer";
import { RATE_WORD, type Rating } from "./ratings";
import { readRatings, readWeekly } from "./server";

export type PilotRow = {
  userId: string;
  organizationId: string;
  name: string;
  email: string | null;
  company: string;
  gone: boolean;
  addedAt: string;
  accepted: string | null;
  minutesToAdvice: number | null;
  told: number;
  corrected: number;
  advice: number;
  reports: number;
  questions: number;
  weeksKept: number;
  up: number;
  down: number;
  spentTodayCents: number;
  spentWeekCents: number;
};
export type PilotNote = { company: string; kind: string; verdict: "up" | "down"; note: string; at: string };

export async function pilotNumbers(now = new Date()): Promise<{ rows: PilotRow[]; notes: PilotNote[] }> {
  const gate = await readAdvisorGate();
  const named = await advisorTestersNamed(gate.testers);
  const today = dayKey(now);
  const weekAgo = dayKey(new Date(now.getTime() - 6 * 86_400_000));
  const notes: PilotNote[] = [];
  const rows = await Promise.all(
    named.map(async (t): Promise<PilotRow> => {
      const org = t.organizationId;
      const [pilot, counts, facts, weekly, ratings, spends] = await Promise.all([
        readPilot(org, t.userId),
        db.advisorMessage.groupBy({ by: ["kind"], where: { organizationId: org, role: "advisor", kind: { in: ["snapshot", "report", "decision"] } }, _count: { _all: true } }).catch(() => [] as { kind: string; _count: { _all: number } }[]),
        db.advisorFact.groupBy({ by: ["status"], where: { organizationId: org }, _count: { _all: true } }).catch(() => [] as { status: string; _count: { _all: number } }[]),
        readWeekly(org).catch(() => ({ v: 1 as const, weeks: [] })),
        readRatings(org).catch(() => [] as Rating[]),
        db.syncState.findMany({ where: { key: { startsWith: "advisor:orgspend:", endsWith: `:${org}` } }, select: { key: true, cursor: true } }).catch(() => [] as { key: string; cursor: string }[]),
      ]);
      const firstAdvice = pilot ? await db.advisorMessage.findFirst({ where: { organizationId: org, role: "advisor", kind: "snapshot", createdAt: { gte: new Date(pilot.at) } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }).catch(() => null) : null;
      const count = (k: string) => counts.find((c) => c.kind === k)?._count._all ?? 0;
      const status = (k: string) => facts.find((f) => f.status === k)?._count._all ?? 0;
      const day = (key: string) => key.slice("advisor:orgspend:".length, "advisor:orgspend:".length + 10);
      for (const r of ratings) if (r.note) notes.push({ company: t.company, kind: RATE_WORD[r.kind], verdict: r.verdict, note: r.note, at: r.at });
      return {
        userId: t.userId,
        organizationId: org,
        name: t.name,
        email: t.email,
        company: t.company,
        gone: t.gone,
        addedAt: t.addedAt,
        accepted: pilot?.at ?? null,
        minutesToAdvice: pilot && firstAdvice ? Math.max(0, Math.round((firstAdvice.createdAt.getTime() - Date.parse(pilot.at)) / 60_000)) : null,
        told: status("CONFIRMED"),
        corrected: status("RETIRED"),
        advice: count("snapshot"),
        reports: count("report"),
        questions: count("decision"),
        weeksKept: weekly.weeks.length,
        up: ratings.filter((r) => r.verdict === "up").length,
        down: ratings.filter((r) => r.verdict === "down").length,
        spentTodayCents: spends.filter((s) => day(s.key) === today).reduce((a, s) => a + cleanSpent(s.cursor), 0),
        spentWeekCents: spends.filter((s) => day(s.key) >= weekAgo).reduce((a, s) => a + cleanSpent(s.cursor), 0),
      };
    }),
  );
  notes.sort((a, b) => b.at.localeCompare(a.at));
  return { rows, notes: notes.slice(0, 40) };
}

export const PILOT_NUMBERS_NOTE = "Accepted: when the person accepted the pilot terms. To first advice: minutes from accepting to the company's first advice made after it. Told: details confirmed and still standing; corrected: confirmed details later replaced by a newer one. AI: what the company's model calls cost, from the Advisor's own meter. Ratings and lines are the people's own words.";
