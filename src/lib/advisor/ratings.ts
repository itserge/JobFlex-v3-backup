// BUSINESS ADVISOR · "WAS THIS USEFUL?" (2026-11-27, stage 20 part 2 — the prompt's "Iterate on comprehension,
// correction effort, and first useful outcome"; "Have founder and qualified contractor … reviewers independently score
// representative outputs"). Pure: no database.
//
// The founder's choice (2026-11-27): after the pilot terms, a quick rating — 👍 or 👎 and one optional line — on each
// advice, health report and weekly review; Admin → Pilot shows them with the other pilot numbers.
//
// The rules:
//   · ONE RATING PER PERSON PER THING: an advice, a report (each by when it was written), a week. Rated again, it is
//     replaced — the newest word stands.
//   · ONLY WHAT IS ON THE PAGE NOW can be rated (the server checks the key against the newest advice, report and week).
//   · THE LINE IS THE OWNER'S WORDS, kept as data: cut to one line, never read as an instruction, never sent to a model.

export const RATE_KINDS = ["advice", "report", "weekly"] as const;
export type RateKind = (typeof RATE_KINDS)[number];
export const isRateKind = (v: unknown): v is RateKind => typeof v === "string" && (RATE_KINDS as readonly string[]).includes(v);
export const RATE_WORD: Record<RateKind, string> = { advice: "Advice", report: "Health report", weekly: "Weekly review" };
export const NOTE_MAX = 200;
export const RATINGS_MAX = 200;

export type Rating = { kind: RateKind; key: string; verdict: "up" | "down"; note: string; at: string; userId: string };

const isIso = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));
const KEY = /^(?:\d{4}-\d{2}-\d{2}T[\d:.]+Z|\d{4}-\d{2}-\d{2})$/;
const oneLine = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX) : "");

export function cleanRatings(raw: unknown): Rating[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((r): Rating[] => {
      const x = r as Record<string, unknown>;
      return x && isRateKind(x.kind) && typeof x.key === "string" && KEY.test(x.key) && (x.verdict === "up" || x.verdict === "down") && isIso(x.at) && typeof x.userId === "string" ? [{ kind: x.kind, key: x.key, verdict: x.verdict, note: oneLine(x.note), at: x.at, userId: x.userId.slice(0, 60) }] : [];
    })
    .slice(0, RATINGS_MAX);
}

export type RateResult = { ok: true; ratings: Rating[]; rating: Rating } | { ok: false; error: string };

/** A rating, kept — replacing this person's earlier one on the same thing. `current`: the key of the thing on the page now. */
export function applyRating(list: readonly Rating[], input: { kind: unknown; key: unknown; verdict: unknown; note: unknown }, current: string | null, userId: string, now: string): RateResult {
  if (!isRateKind(input.kind)) return { ok: false, error: "Rate an advice, a health report or a weekly review." };
  if (input.verdict !== "up" && input.verdict !== "down") return { ok: false, error: "Pick 👍 or 👎." };
  if (typeof input.key !== "string" || !current || input.key !== current) return { ok: false, error: "That is not the newest one any more. Reload the page." };
  const rating: Rating = { kind: input.kind, key: input.key, verdict: input.verdict, note: oneLine(input.note), at: now, userId };
  const rest = list.filter((r) => !(r.kind === rating.kind && r.key === rating.key && r.userId === userId));
  return { ok: true, rating, ratings: [rating, ...rest].slice(0, RATINGS_MAX) };
}

/** This person's ratings, by "kind:key" — what the page shows as already rated. */
export const mineOf = (list: readonly Rating[], userId: string): Record<string, { verdict: "up" | "down"; note: string }> => Object.fromEntries(list.filter((r) => r.userId === userId).map((r) => [`${r.kind}:${r.key}`, { verdict: r.verdict, note: r.note }]));

export const RATE_ASK = "Was this useful?";
export const RATE_NOTE_ASK = "What would have made it better? One line, if you like.";
