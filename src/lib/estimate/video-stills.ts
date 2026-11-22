// VIDEO ESTIMATOR — WHICH STILLS THE READER SEES (2026-11-21). Pure: no DOM, no model.
//
// Owner, 2026-11-21: "make sure it's reading everything from the video … measuring the sizes … very professional
// and high accuracy". Until now the browser pulled one still per ~12 s (a 35-second clip gave FOUR, a minute gave
// five) and sent every one of them: whatever the camera passed between two stills was never seen, and a still that
// landed mid-pan was a smear nobody could measure a door on.
//
// Now the browser pulls MORE stills than it sends (one per ~2.5 s, up to 30), notes how sharp each is and what it
// looks like, and — once the speech is in — this file picks the ones the reader gets:
//   · the clip is cut into equal stretches, one still wanted from each, so nothing walked past is skipped;
//   · inside a stretch the SHARPEST still wins, and a still taken as a size or "this one here" was being said
//     wins over a sharper one that shows nothing in particular;
//   · a still that is the picture before it again (the camera held on one wall) gives its place to a stretch
//     that has more to show — a slow pan is NOT that: each still of it shows something new;
//   · the whole set stays inside what one request may carry (Vercel takes ~4.5 MB a request).
//
// The numbers a still is judged by are worked out here too (sharpness, a 64-bit look-alike print), from the grey
// pixels the browser hands over — so the check can run them on made-up pictures.

/** The most stills one reading is sent (the action's FRAME_MAX_COUNT). */
export const STILLS_SEND_MAX = 16;
export const STILLS_SEND_MIN = 6;
/** The most stills the browser pulls from a clip to choose from. */
export const STILLS_PULL_MAX = 30;
export const STILLS_PULL_MIN = 8;
/**
 * What the chosen stills may weigh together, in data-URL characters. A server action's request tops out near
 * 4.5 MB on Vercel; the transcript (≤ 24k), the ticket and the envelope ride in the same request.
 */
export const STILLS_BUDGET_CHARS = 3_600_000;
/** Never thinned below this many to fit the budget — fewer and the clip is not read, it is glanced at. */
const STILLS_BUDGET_FLOOR = 4;
/**
 * Two prints this close (of 64 bits), taken within SAME_PICTURE_WINDOW_S of each other, are the same picture.
 * Measured on a test walkthrough: a camera held on one wall gives 0 bits between stills 2.5 s apart, a SLOW PAN
 * gives 4–9 (every still of it shows something new and must be kept), a change of view 10 and up.
 */
export const SAME_PICTURE_BITS = 2;
/** Only stills this close in time are compared: two rooms minutes apart can share a coarse print by chance. */
export const SAME_PICTURE_WINDOW_S = 20;
/** A still taken within this long after a size or a "this one" was said shows what was being talked about. */
const CUE_WINDOW_S = 3.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How many stills the browser pulls: one per ~2.5 s of clip, 8 at least, 30 at most. */
export function pullCountFor(duration: number): number {
  return clamp(Math.round((Number.isFinite(duration) ? duration : 0) / 2.5), STILLS_PULL_MIN, STILLS_PULL_MAX);
}

/** How many the reader is sent: one per ~4 s, 6 at least, 16 at most (a minute and up gets all sixteen). */
export function sendCountFor(duration: number): number {
  return clamp(Math.round((Number.isFinite(duration) ? duration : 0) / 4), STILLS_SEND_MIN, STILLS_SEND_MAX);
}

// ── What a still is judged by ───────────────────────────────────────────────

/** RGBA pixels as grey (0–255), one value a pixel. */
export function greyOf(rgba: ArrayLike<number>): Uint8Array {
  const n = Math.floor(rgba.length / 4);
  const out = new Uint8Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) out[i] = (rgba[k] * 77 + rgba[k + 1] * 150 + rgba[k + 2] * 29) >> 8;
  return out;
}

/**
 * How sharp a picture is: the mean strength of its edges (a Laplacian over the grey pixels). A still caught
 * mid-pan is smeared and scores a fraction of the same scene held steady. Only compared inside one clip.
 */
export function sharpnessOf(grey: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3 || grey.length < w * h) return 0;
  let sum = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      sum += Math.abs(4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w]);
    }
  }
  return sum / ((w - 2) * (h - 2));
}

/**
 * A 64-bit look-alike print of a picture (an 8×8 average hash, as 16 hex digits): two stills of the same view
 * differ in a few bits, two views in about half.
 */
export function printOf(grey: ArrayLike<number>, w: number, h: number): string {
  if (w < 8 || h < 8 || grey.length < w * h) return "";
  const cell = new Float64Array(64);
  for (let cy = 0; cy < 8; cy++) {
    const y0 = Math.floor((cy * h) / 8);
    const y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * h) / 8));
    for (let cx = 0; cx < 8; cx++) {
      const x0 = Math.floor((cx * w) / 8);
      const x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * w) / 8));
      let s = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += grey[y * w + x];
      cell[cy * 8 + cx] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  let mean = 0;
  for (let i = 0; i < 64; i++) mean += cell[i];
  mean /= 64;
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    let nib = 0;
    for (let b = 0; b < 4; b++) if (cell[i + b] > mean) nib |= 8 >> b;
    hex += nib.toString(16);
  }
  return hex;
}

const BITS = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/** How many of the 64 bits two prints differ in; 64 when either is missing. */
export function printDistance(a: string | undefined, b: string | undefined): number {
  if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
  let d = 0;
  for (let i = 0; i < 16; i++) d += BITS[(parseInt(a[i], 16) ^ parseInt(b[i], 16)) & 15] ?? 4;
  return d;
}

// ── Where the talking points at something ───────────────────────────────────

/** A size being said ("twelve by fourteen", "36 inches", "3 метра"), in the languages a crew speaks here. */
const SAYS_A_SIZE =
  /\d\s*(?:['"′″]|ft\b|feet\b|foot\b|in\b|inch|inches\b|by\b|x\b|sq\b|square|linear|yards?\b|meters?\b|metres?\b|cm\b|mm\b|pies?\b|pulgadas?\b|metros?\b|фут|дюйм|метр|сантиметр)|\b(?:feet|foot|inch(?:es)?|square feet|linear feet)\b/i;
/** Pointing with words: "this one", "right here", "see that" — and the same in Spanish and Russian. */
const POINTS_AT_IT =
  /\b(?:this|that|these|those|here|there|see|look|notice)\b|\b(?:este|esta|estos|estas|aqu[ií]|ah[ií]|mira)\b|(?:^|[^\p{L}])(?:вот|здесь|тут|этот|эта|это|эти|смотри(?:те)?)(?=$|[^\p{L}])/iu;

export type SpokenLine = { start: number; end?: number; text: string };

/**
 * The moments of the clip where the speech points at something to look at: a size said (weight 2) or a "this
 * one here" (weight 1). The still taken just after is the one that shows it.
 */
export function speechCues(lines: ReadonlyArray<SpokenLine>): Array<{ t: number; weight: number }> {
  const out: Array<{ t: number; weight: number }> = [];
  for (const l of lines) {
    if (!l || typeof l.text !== "string" || !Number.isFinite(l.start)) continue;
    const size = SAYS_A_SIZE.test(l.text);
    if (!size && !POINTS_AT_IT.test(l.text)) continue;
    out.push({ t: Math.max(0, l.start), weight: size ? 2 : 1 });
  }
  return out;
}

// ── The pick ────────────────────────────────────────────────────────────────

export type StillCandidate = {
  /** Seconds into the clip. */
  t: number;
  /** sharpnessOf its pixels; absent when the browser could not judge it. */
  sharp?: number;
  /** printOf its pixels. */
  print?: string;
  /** Length of its data URL. */
  chars: number;
};

export type StillPick = {
  /** Indexes into the candidates, in clip order. */
  picked: number[];
  /** Of them, how many were taken for what was being said. */
  forSpeech: number;
  /** Look-alikes passed over. */
  skippedSame: number;
  /** Stills dropped to fit one request. */
  droppedForSize: number;
};

/**
 * THE STILLS THE READER GETS, out of the ones the browser pulled. `count` is how many are wanted (sendCountFor),
 * `cues` the moments the speech points at something (speechCues). See this file's header for the rules.
 */
export function chooseStills(
  cands: ReadonlyArray<StillCandidate>,
  opts: { count: number; duration: number; cues?: ReadonlyArray<{ t: number; weight: number }>; budgetChars?: number },
): StillPick {
  const want = clamp(Math.round(opts.count), 1, STILLS_SEND_MAX);
  const budget = opts.budgetChars ?? STILLS_BUDGET_CHARS;
  const cues = opts.cues ?? [];
  const n = cands.length;
  if (n === 0) return { picked: [], forSpeech: 0, skippedSame: 0, droppedForSize: 0 };

  // Sharpness against the clip's own middle value: 1 is typical for this clip, 0.4 a smear, 1.5 crisp.
  const sharps = cands.map((c) => c.sharp).filter((s): s is number => typeof s === "number" && s > 0).sort((a, b) => a - b);
  const median = sharps.length ? sharps[Math.floor(sharps.length / 2)] : 0;
  const sharpRel = (c: StillCandidate) => (median > 0 && typeof c.sharp === "number" ? clamp(c.sharp / median, 0.2, 1.6) : 1);
  const cueWeight = (c: StillCandidate) => {
    let best = 0;
    for (const q of cues) {
      const after = c.t - q.t;
      // From a beat before the words to a few seconds after them: the camera is on it by then.
      if (after >= -0.6 && after <= CUE_WINDOW_S) best = Math.max(best, q.weight);
    }
    return best;
  };
  const score = (c: StillCandidate) => sharpRel(c) + 0.45 * cueWeight(c);

  const chosen = new Set<number>();
  let skippedSame = 0;
  const looksLikeChosen = (i: number) => {
    for (const j of chosen) {
      if (Math.abs(cands[i].t - cands[j].t) <= SAME_PICTURE_WINDOW_S && printDistance(cands[i].print, cands[j].print) <= SAME_PICTURE_BITS) return true;
    }
    return false;
  };

  if (n <= want) {
    // Fewer pulled than wanted: every different picture goes, in order.
    for (let i = 0; i < n; i++) {
      if (chosen.size > 0 && looksLikeChosen(i)) skippedSame += 1;
      else chosen.add(i);
    }
  } else {
    // One from each equal stretch of the clip — the best of the stretch that is not a picture already taken.
    const span = Math.max(opts.duration, cands[n - 1].t, 0.001);
    const stretches: number[][] = Array.from({ length: want }, () => []);
    cands.forEach((c, i) => stretches[clamp(Math.floor((c.t / span) * want), 0, want - 1)].push(i));
    for (const members of stretches) {
      const ranked = [...members].sort((a, b) => score(cands[b]) - score(cands[a]) || a - b);
      const fresh = ranked.find((i) => !looksLikeChosen(i));
      if (fresh !== undefined) chosen.add(fresh);
      else if (ranked.length) skippedSame += 1;
    }
    // Places left over (a stretch with nothing new in it) go to the best of the rest that shows something new.
    if (chosen.size < want) {
      const rest = cands.map((_, i) => i).filter((i) => !chosen.has(i)).sort((a, b) => score(cands[b]) - score(cands[a]) || a - b);
      for (const i of rest) {
        if (chosen.size >= want) break;
        if (!looksLikeChosen(i)) chosen.add(i);
      }
    }
  }
  // A clip that is one picture end to end (a camera on a tripod) still sends a few, never one alone.
  if (chosen.size < Math.min(3, n)) {
    const rest = cands.map((_, i) => i).filter((i) => !chosen.has(i)).sort((a, b) => score(cands[b]) - score(cands[a]) || a - b);
    for (const i of rest) {
      if (chosen.size >= Math.min(3, n)) break;
      chosen.add(i);
    }
  }

  // The request's weight: the least telling stills go first, never the ones the speech points at while others remain.
  let droppedForSize = 0;
  const total = () => {
    let s = 0;
    for (const i of chosen) s += cands[i].chars;
    return s;
  };
  while (chosen.size > STILLS_BUDGET_FLOOR && total() > budget) {
    const order = [...chosen].sort((a, b) => cueWeight(cands[a]) - cueWeight(cands[b]) || score(cands[a]) - score(cands[b]) || cands[b].chars - cands[a].chars);
    chosen.delete(order[0]);
    droppedForSize += 1;
  }

  const picked = [...chosen].sort((a, b) => cands[a].t - cands[b].t || a - b);
  return { picked, forSpeech: picked.filter((i) => cueWeight(cands[i]) > 0).length, skippedSame, droppedForSize };
}
