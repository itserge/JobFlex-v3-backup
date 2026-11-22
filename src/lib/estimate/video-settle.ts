// VIDEO ESTIMATOR — THE READING, HELD TO WHAT THE CLIP SUPPORTS (2026-11-21). Pure: no model, no database.
//
// The reader (a model) writes the reading; this file is what the code does to it before anyone is shown a number
// or a price is put on it. Owner, 2026-11-21: "make it very professional and high accuracy".
//
//   · A size the reader says was SPOKEN must be in what was said: its number is looked for in the transcript and
//     in what the contractor typed on the ticket. Not there — the reader made it "spoken" on its own — and it is
//     marked low confidence, to confirm on site, instead of reaching the planner as ground truth.
//   · A size read OFF A PICTURE is only as good as what it was measured against (lib/estimate/video-reference):
//     a tape or a laser in the frame can be trusted; a thing of one known size (a door, a base cabinet, a range
//     hood) gives "medium" at best; a thing that comes in a few sizes (a car, a refrigerator, a ceiling) or
//     nothing named at all gives "low". Counts need no reference.
//   · The same size written twice is kept once — the better-founded one.
//   · What that kind of job includes before the finish, and the reading left out, is added to the look-ahead
//     (lib/estimate/video-playbooks), with the reason in words.
//   · Stills, questions and the kind of job are tidied as the action always did: a caption must point at a still
//     that was really sent, a question with nothing to pick from becomes a typed one, "not enough detail" with no
//     question is not a gate anyone can pass.
//
// A reading with neither a scope nor a single task is not a reading: null, and the action asks the reader again.

import { referenceIn } from "@/lib/estimate/video-reference";
import { standardWorkMissing } from "@/lib/estimate/video-playbooks";
import {
  BEHIND_MAX,
  VIDEO_PROJECT_TYPES,
  type WalkthroughAnalysis,
  type WalkthroughMeasurement,
} from "@/lib/estimate/video-schema";

export type SettleContext = {
  /** How many stills the reader was sent. */
  frameCount: number;
  /** The transcript it was given; "" when the clip had no speech. */
  transcript: string;
  /** What the contractor typed on the ticket — project, address, notes. Said by them too. */
  typed: string;
};

/** The captioned stills a reading may carry (the screens show six). */
export const SETTLED_FRAMES_MAX = 6;

// ── Numbers that were said ──────────────────────────────────────────────────

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/**
 * Every number a text says, as digits or in English words — generously: "one twenty-eight" gives 1, 20, 8, 28
 * and 128. A superset on purpose: this is only used to tell that a number was NOT said.
 */
export function numbersSaid(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const whole = Number(m[0].replace(",", "."));
    if (Number.isFinite(whole)) {
      out.add(whole);
      out.add(Math.floor(whole));
    }
    // "1,200" is twelve hundred, not 1.2.
    const joined = Number(m[0].replace(/[.,]/g, ""));
    if (Number.isFinite(joined)) out.add(joined);
  }
  const words = text.toLowerCase().replace(/[^a-z\s-]/g, " ").split(/[\s-]+/).filter(Boolean);
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    // The words alone, then read as a number the long way and the short way.
    let formal = 0;
    let current = 0;
    let colloquial = "";
    for (const v of run) {
      out.add(v);
      if (v === 100) current = (current || 1) * 100;
      else if (v === 1000) {
        formal += (current || 1) * 1000;
        current = 0;
      } else current += v;
      colloquial += v >= 100 ? "" : String(v);
    }
    out.add(formal + current);
    // "one twenty-eight" → 1, 20, 8: the tens-and-units pairs join, then the pieces are read side by side.
    const pieces: number[] = [];
    for (let i = 0; i < run.length; i++) {
      const v = run[i];
      if (v >= 20 && v < 100 && run[i + 1] !== undefined && run[i + 1] < 10) {
        pieces.push(v + run[i + 1]);
        out.add(v + run[i + 1]);
        i++;
      } else if (v < 100) pieces.push(v);
    }
    if (pieces.length >= 2 && pieces.length <= 3) {
      const side = Number(pieces.map((x, i) => (i === 0 ? String(x) : String(x).padStart(2, "0"))).join(""));
      if (Number.isFinite(side)) out.add(side);
    }
    if (colloquial) {
      const c = Number(colloquial);
      if (Number.isFinite(c)) out.add(c);
    }
    run = [];
  };
  for (const w of words) {
    if (w in UNITS) run.push(UNITS[w]);
    else if (w in TENS) run.push(TENS[w]);
    else if (w === "hundred") run.push(100);
    else if (w === "thousand") run.push(1000);
    else if (w === "and" && run.length) continue;
    else if (w === "a" || w === "an") {
      flush();
      // "a hundred", "a thousand", "a dozen"
      run.push(1);
    } else if (w === "dozen") {
      run = [];
      out.add(12);
    } else if (w === "half") {
      out.add(0.5);
    } else flush();
  }
  flush();
  return out;
}

/** The first number a measurement's value carries: 128 of "128", 6 of 6'0", 12 of "12 x 14". */
function leadNumber(value: string): number | null {
  const m = value.match(/\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** Mostly Latin letters — the number words above are English, so only an English transcript is checked by them. */
function readsEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 8) return true;
  const latin = letters.filter((ch) => /[a-z]/i.test(ch)).length;
  return latin / letters.length > 0.8;
}

const COUNT_UNIT = /^(ea|each|pcs?|pieces?|count|qty|units?|x)$/i;
const RANK_SOURCE = { spoken: 3, visual: 2, inferred: 1 } as const;
const RANK_CONF = { high: 3, medium: 2, low: 1 } as const;
const lower = (c: WalkthroughMeasurement["confidence"], cap: WalkthroughMeasurement["confidence"]) => (RANK_CONF[c] > RANK_CONF[cap] ? cap : c);

/** One measurement held to what backs it. `said` is every number said or typed; null when that cannot be judged. */
export function settleMeasurement(m: WalkthroughMeasurement, said: Set<number> | null, frameCount: number): WalkthroughMeasurement {
  const frame = m.frame !== undefined && m.frame < frameCount ? m.frame : undefined;
  const isCount = !!m.unit && COUNT_UNIT.test(m.unit.trim());
  if (m.source === "spoken") {
    const n = leadNumber(m.value);
    if (said && n !== null && !said.has(n) && !said.has(Math.floor(n))) {
      return { ...m, frame, source: "inferred", confidence: "low", basis: "not found in what was said — confirm on site" };
    }
    return { ...m, frame };
  }
  if (m.source === "visual" && !isCount) {
    const ref = referenceIn(m.basis);
    if (ref === "tool") return { ...m, frame };
    if (ref === null) return { ...m, frame, confidence: "low" };
    return { ...m, frame, confidence: ref.fixed ? lower(m.confidence, "medium") : "low" };
  }
  return { ...m, frame };
}

/**
 * The JSON in a model's answer, however it was wrapped: bare, inside a ``` fence, or with a sentence before it.
 * Null when there is none — the caller asks again.
 */
export function readerJson(text: string): unknown | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const tries = [t, t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")];
  const open = t.indexOf("{");
  const close = t.lastIndexOf("}");
  if (open >= 0 && close > open) tries.push(t.slice(open, close + 1));
  for (const candidate of tries) {
    try {
      const v: unknown = JSON.parse(candidate);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    } catch {
      /* the next way */
    }
  }
  return null;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

/**
 * THE READING AS THE PAGE AND THE PLANNER GET IT. `notes` says what was changed, for the server's log.
 * Null when the model's answer is not a reading at all (no scope and no task).
 */
export function settleReading(parsed: WalkthroughAnalysis, ctx: SettleContext): { reading: WalkthroughAnalysis; notes: string[] } | null {
  if (!parsed.scope && parsed.work.length === 0) return null;
  const notes: string[] = [];
  const scope = parsed.scope || parsed.work.map((w) => w.what).join("; ");

  // The stills: ones really sent, each once, a caption on each.
  const seen = new Set<number>();
  const frames = parsed.frames
    .filter((f) => f.index < ctx.frameCount && !seen.has(f.index) && !!seen.add(f.index))
    .map((f) => ({ index: f.index, label: f.label || `Still ${f.index + 1}` }))
    .slice(0, SETTLED_FRAMES_MAX);

  // The questions: one of each, each with an id, a pick-list only when there is something to pick.
  const asked = new Set<string>();
  const ids = new Set<string>();
  const questions = parsed.questions
    .filter((q) => {
      const key = q.question.trim().toLowerCase();
      return !asked.has(key) && !!asked.add(key);
    })
    .map((q, i) => {
      let id = slug(q.id || q.question) || `q-${i + 1}`;
      while (ids.has(id)) id = `${id}-${i + 1}`;
      ids.add(id);
      const options = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
      return q.kind === "select" && options.length < 2 ? { ...q, id, kind: "text" as const, options: undefined } : { ...q, id, ...(q.options ? { options } : {}) };
    });

  // The sizes: held to what backs them, the same one kept once.
  const saidText = `${ctx.transcript}\n${ctx.typed}`;
  const said = readsEnglish(ctx.transcript) ? numbersSaid(saidText) : null;
  const byLabel = new Map<string, WalkthroughMeasurement>();
  let demoted = 0;
  for (const raw of parsed.measurements) {
    const m = settleMeasurement(raw, said, ctx.frameCount);
    if (m.source !== raw.source || m.confidence !== raw.confidence) demoted += 1;
    const key = `${m.label.toLowerCase().replace(/\s+/g, " ")}|${(m.unit ?? "").toLowerCase()}`;
    const had = byLabel.get(key);
    if (!had || RANK_SOURCE[m.source] > RANK_SOURCE[had.source] || (RANK_SOURCE[m.source] === RANK_SOURCE[had.source] && RANK_CONF[m.confidence] > RANK_CONF[had.confidence])) {
      byLabel.set(key, m);
    }
  }
  const measurements = [...byLabel.values()];
  if (demoted) notes.push(`${demoted} size${demoted === 1 ? "" : "s"} marked down to what backs them`);
  if (measurements.length < parsed.measurements.length) notes.push(`${parsed.measurements.length - measurements.length} repeated size(s) dropped`);

  const projectType = VIDEO_PROJECT_TYPES.includes(parsed.projectType) ? parsed.projectType : "other";

  // What this kind of job includes before the finish, where the reading left it out.
  const room = Math.max(0, BEHIND_MAX - parsed.behind.length);
  const added = standardWorkMissing({ ...parsed, projectType, scope }).slice(0, room);
  if (added.length) notes.push(`${added.length} standard item(s) added to the look-ahead`);

  const reading: WalkthroughAnalysis = {
    ...parsed,
    projectType,
    scope,
    frames,
    questions,
    measurements,
    behind: [...parsed.behind, ...added],
    enoughDetail: parsed.enoughDetail || questions.length === 0,
    confidence: Math.round(parsed.confidence),
    location: parsed.location?.trim() || null,
  };
  return { reading, notes };
}

/**
 * The job's kind as the pricing engine should hear it: one of its own five; else the trade the reader named, in
 * words, ahead of the reader's own name for the job ("painting — interior repaint") — the engine's trade rules
 * go by the FIRST trade word they meet, and this puts the right one first; else the job's own name; else "other".
 * (The trade itself is also pinned by id — lib/estimate/smartRun GenerateInput.specialtyId.)
 */
export function pricingProjectType(a: Pick<WalkthroughAnalysis, "projectType" | "jobKind" | "trade">): string {
  if (a.projectType !== "other") return a.projectType;
  const kind = a.jobKind?.trim() ?? "";
  const trade = a.trade ? a.trade.replace(/-/g, " ") : "";
  if (trade && kind) return kind.toLowerCase().includes(trade) ? kind : `${trade} — ${kind}`;
  return trade || kind || "other";
}
