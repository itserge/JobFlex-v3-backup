// The video estimator, made to see more and to be held to what it sees (2026-11-21; owner: "reading everything
// from the video … listening the voice and comments, and it measuring the sizes … any job … what that kind of a job
// includes before the finish … very smart and fast responding, working professionally"):
//   · which stills the reader gets (lib/estimate/video-stills): sharpest of each stretch, the ones a size was said
//     over, no look-alikes, inside one request's weight;
//   · the things of known size a picture is measured against (video-reference);
//   · the reading held to what backs it (video-settle): spoken sizes that were said, picture sizes with a footing;
//   · what a kind of job includes before the finish (video-playbooks);
//   · speech: what is speech, which model, words without times, where the sound is cut (video-speech);
//   · a reading no model answer can refuse (video-schema), and the instructions that ask for all of it.
// Pure — no DOM, no model, no database.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/video-estimator-deep.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SAME_PICTURE_BITS,
  STILLS_BUDGET_CHARS,
  chooseStills,
  greyOf,
  printDistance,
  printOf,
  pullCountFor,
  sendCountFor,
  sharpnessOf,
  speechCues,
  type StillCandidate,
} from "../../../src/lib/estimate/video-stills";
import { REFERENCE_SIZES, REFERENCE_SIZES_TEXT, referenceIn } from "../../../src/lib/estimate/video-reference";
import { JOB_PLAYBOOKS, PLAYBOOK_ADD_MAX, jobPlaybookFor, standardWorkMissing } from "../../../src/lib/estimate/video-playbooks";
import { numbersSaid, pricingProjectType, readerJson, settleMeasurement, settleReading } from "../../../src/lib/estimate/video-settle";
import {
  SPEECH_DECODER_PROMPT,
  isModelGone,
  isPromptEcho,
  isSpeech,
  returnsTimes,
  speechCuts,
  speechModels,
  spreadSentences,
  wavSeconds,
} from "../../../src/lib/estimate/video-speech";
import { BEHIND_HANDLING, BEHIND_MAX, FRAME_MAX_COUNT, MEASUREMENTS_MAX, briefFromAnalysis, walkthroughAnalysisSchema, type WalkthroughAnalysis } from "../../../src/lib/estimate/video-schema";
import { LOOK_AHEAD_GUIDE, VIDEO_TRADE_IDS, WALKTHROUGH_JSON_CONTRACT, WALKTHROUGH_READER_PROMPT } from "../../../src/lib/estimate/video-prompt";
import { AI_SPECIALTIES } from "../../../src/lib/estimate/legacy/specialties";
import { buildLegacyEstimatePrompt, specialtyFor } from "../../../src/lib/estimate/legacy-estimate";
import { detectTrade } from "../../../src/lib/estimate/trade-knowledge";
import { STILLS_SEND_MAX } from "../../../src/lib/estimate/video-stills";

let bad = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};
const src = (rel: string) => readFileSync(join(__dirname, "../../../src", rel), "utf8");

// ── How many stills ──────────────────────────────────────────────────────────
check("pulled: one per ~2.5 s — 8 for a 5-s clip, 14 for 35 s, 24 for a minute, 30 from 75 s up", pullCountFor(5) === 8 && pullCountFor(35) === 14 && pullCountFor(60) === 24 && pullCountFor(75) === 30 && pullCountFor(300) === 30);
check("sent: one per ~4 s — 6 at least, 9 for 35 s (it was 4), 15 for a minute (it was 5), 16 at most", sendCountFor(5) === 6 && sendCountFor(35) === 9 && sendCountFor(60) === 15 && sendCountFor(64) === 16 && sendCountFor(300) === 16);
check("the most sent is what the action accepts", STILLS_SEND_MAX === FRAME_MAX_COUNT);
check("a broken length still gives a count", pullCountFor(NaN) === 8 && sendCountFor(Infinity) === 6);

// ── Judging a still ──────────────────────────────────────────────────────────
const W = 48;
const picture = (fn: (x: number, y: number) => number) => {
  const g = new Uint8Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) g[y * W + x] = Math.max(0, Math.min(255, Math.round(fn(x, y))));
  return g;
};
const blur = (g: Uint8Array, r: number) => {
  const out = new Uint8Array(g.length);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || xx < 0 || yy >= W || xx >= W) continue;
          s += g[yy * W + xx];
          n++;
        }
      out[y * W + x] = s / n;
    }
  return out;
};
const boards = picture((x, y) => ((Math.floor(x / 4) + Math.floor(y / 6)) % 2 ? 220 : 40));
const smeared = blur(boards, 3);
const flat = picture(() => 128);
check("a crisp picture scores well above the same picture smeared, and a flat wall scores nothing", sharpnessOf(boards, W, W) > 3 * sharpnessOf(smeared, W, W) && sharpnessOf(flat, W, W) === 0, `${sharpnessOf(boards, W, W).toFixed(1)} vs ${sharpnessOf(smeared, W, W).toFixed(1)}`);
check("…and a picture too small to judge scores 0, never throws", sharpnessOf(new Uint8Array(4), 2, 2) === 0 && printOf(new Uint8Array(4), 2, 2) === "");
const leftDark = picture((x) => (x < W / 2 ? 30 : 210));
const leftDarkNoisy = picture((x, y) => (x < W / 2 ? 30 : 210) + ((x * 7 + y * 13) % 9) - 4);
// The same view panned a sixth of the frame on.
const leftDarkPanned = picture((x) => (x < W / 2 + 8 ? 30 : 210));
const topDark = picture((_, y) => (y < W / 2 ? 30 : 210));
check("the look-alike print: the same view is 0 bits apart, the same view with noise a few, another view about half", printDistance(printOf(leftDark, W, W), printOf(leftDark, W, W)) === 0 && printDistance(printOf(leftDark, W, W), printOf(leftDarkNoisy, W, W)) <= SAME_PICTURE_BITS && printDistance(printOf(leftDark, W, W), printOf(topDark, W, W)) > 20, `${printDistance(printOf(leftDark, W, W), printOf(topDark, W, W))} bits`);
check("a slow pan is not 'the same picture': a view moved a sixth of the frame is past the limit", printDistance(printOf(leftDark, W, W), printOf(leftDarkPanned, W, W)) > SAME_PICTURE_BITS, `${printDistance(printOf(leftDark, W, W), printOf(leftDarkPanned, W, W))} bits`);
check("a missing print is never 'the same picture'", printDistance(undefined, printOf(leftDark, W, W)) === 64 && printDistance("", "") === 64);
check("grey from RGBA", Array.from(greyOf([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255])).join(",") === "255,0,76");

// ── Where the talking points at something ────────────────────────────────────
const cues = speechCues([
  { start: 3, text: "Okay so we're in the kitchen." },
  { start: 9, text: "This wall is 12 by 14." },
  { start: 15, text: "You can see the old cabinets right here." },
  { start: 22, text: "And yeah, that's about it." },
  { start: 30, text: "Потолок 3 метра." },
  { start: 36, text: "Mira aquí, el piso." },
  { start: 40, text: "The run is about forty feet." },
]);
check("a size said is a strong cue, a 'right here' a weaker one, small talk none", cues.find((c) => c.t === 9)?.weight === 2 && cues.find((c) => c.t === 15)?.weight === 1 && !cues.some((c) => c.t === 3));
check("…in Russian and Spanish too, and a size said in words", cues.find((c) => c.t === 30)?.weight === 2 && cues.find((c) => c.t === 36)?.weight === 1 && cues.find((c) => c.t === 40)?.weight === 2);
check("'that's about it' points at nothing worth a still… but is allowed to", cues.filter((c) => c.t === 22).length <= 1);

// ── The pick ────────────────────────────────────────────────────────────────
const hex = (n: number) => n.toString(16).padStart(16, "0");
// Thirty stills over a minute, every one a different view.
const spread: StillCandidate[] = Array.from({ length: 30 }, (_, i) => ({ t: 1 + i * 2, sharp: 10, print: hex(0x1111_1111 * (i + 1) * 977), chars: 150_000 }));
const p1 = chooseStills(spread, { count: 15, duration: 60 });
const gaps = p1.picked.map((i, k) => (k ? spread[i].t - spread[p1.picked[k - 1]].t : 0));
check("a minute of 30 stills gives 15, in clip order, none twice, no stretch of the clip skipped", p1.picked.length === 15 && p1.picked.every((i, k) => k === 0 || i > p1.picked[k - 1]) && Math.max(...gaps) <= 8, `largest gap ${Math.max(...gaps)} s`);
// The sharper of two in a stretch.
const twoEach = spread.map((c, i) => ({ ...c, sharp: i % 2 ? 22 : 6 }));
const p2 = chooseStills(twoEach, { count: 15, duration: 60 });
check("inside a stretch the sharpest still wins", p2.picked.every((i) => i % 2 === 1));
// …unless the other one is what was being talked about.
// (Said at 11.2 s: the still at 13 s is inside the few seconds after it, the sharper one at 15 s is past them.)
const p3 = chooseStills(twoEach, { count: 15, duration: 60, cues: [{ t: 11.2, weight: 2 }] });
const cueStill = twoEach.findIndex((c) => c.t === 13);
check("…but a still taken as a size was said beats a sharper one beside it", p3.picked.includes(cueStill) && twoEach[cueStill].sharp === 6 && p3.forSpeech >= 1);
// A camera held on one wall for 20 seconds.
const held = spread.map((c, i) => (i >= 10 && i < 20 ? { ...c, print: hex(0xabcdef) } : c));
const p4 = chooseStills(held, { count: 15, duration: 60 });
check("a wall the camera held on is sent once, and its places go to stills that show something new", p4.picked.filter((i) => i >= 10 && i < 20).length === 1 && p4.picked.length === 15 && p4.skippedSame >= 1, `${p4.picked.length} picked, ${p4.skippedSame} passed over`);
// The same coarse print minutes apart is two places, not one.
const farApart = spread.map((c, i) => (i === 2 || i === 27 ? { ...c, print: hex(0x777) } : c));
check("two stills that look alike but are minutes apart are both kept", (() => { const p = chooseStills(farApart, { count: 15, duration: 60 }); return p.skippedSame === 0 && p.picked.length === 15; })());
// A tripod.
const tripod = spread.map((c) => ({ ...c, print: hex(0x42) }));
check("a clip that is one picture end to end still sends three, never one alone", chooseStills(tripod, { count: 15, duration: 60 }).picked.length === 3);
// Heavy stills.
const heavy = spread.map((c) => ({ ...c, chars: 320_000 }));
const p5 = chooseStills(heavy, { count: 16, duration: 60, cues: [{ t: 30, weight: 2 }] });
const weight5 = p5.picked.reduce((s, i) => s + heavy[i].chars, 0);
check("the set stays inside one request's weight, and what the speech points at is kept", weight5 <= STILLS_BUDGET_CHARS && p5.droppedForSize > 0 && p5.picked.some((i) => heavy[i].t >= 29.4 && heavy[i].t <= 33.5), `${p5.picked.length} stills, ${(weight5 / 1e6).toFixed(2)}M chars`);
check("…but never thinned below four", chooseStills(spread.map((c) => ({ ...c, chars: 2_000_000 })), { count: 16, duration: 60 }).picked.length === 4);
// Fewer pulled than wanted.
const few = spread.slice(0, 5);
check("fewer pulled than wanted: every different one goes", chooseStills(few, { count: 9, duration: 12 }).picked.join(",") === "0,1,2,3,4" && chooseStills([], { count: 9, duration: 12 }).picked.length === 0);
check("stills the browser could not judge are treated as typical, not dropped", chooseStills(spread.map(({ t, chars }) => ({ t, chars })), { count: 15, duration: 60 }).picked.length === 15);

// ── Known sizes ─────────────────────────────────────────────────────────────
const names = REFERENCE_SIZES.map((r) => r.name);
check("the list has the things a walkthrough passes: door, hood, range, cabinets, tub, drywall sheet, brick, deck board", ["entry door", "interior door", "range hood", "range or stove", "base cabinet", "countertop", "dishwasher", "bathtub", "drywall or plywood sheet", "light switch", "brick", "concrete block", "deck board", "5-gallon bucket"].every((n) => names.includes(n)));
check("every one of them is in the reader's instructions, with its size", REFERENCE_SIZES.every((r) => WALKTHROUGH_READER_PROMPT.includes(`${r.name}: ${r.size}`)) && WALKTHROUGH_READER_PROMPT.includes(REFERENCE_SIZES_TEXT));
const ref = (b: string) => referenceIn(b);
const nameOf = (b: string) => {
  const r = ref(b);
  return r === "tool" ? "tool" : r ? r.name : null;
};
check("a basis is read for what it names", nameOf("entry door, 80 in tall") === "entry door" && nameOf("the hood over the range") === "range hood" && nameOf("front door") === "entry door" && nameOf("upper cabinets, 30 in") === "wall cabinet" && nameOf("counted 14 courses of brick") === "brick" && nameOf("the stove, 30 in wide") === "range or stove");
check("a tape or a laser in the frame is a tool, not a guess", nameOf("tape measure in frame") === "tool" && nameOf("laser reading on screen") === "tool");
check("'carpet' is not a car, and nothing named is nothing", nameOf("the carpet seam") === null && nameOf("") === null && nameOf("by eye") === null);
check("one-size things are told from things that come in a few", (ref("base cabinet 34½ in") as { fixed: boolean }).fixed === true && (ref("refrigerator about 36 in") as { fixed: boolean }).fixed === false && (ref("the truck in the driveway") as { fixed: boolean }).fixed === false);

// ── Numbers that were said ──────────────────────────────────────────────────
const has = (text: string, ...ns: number[]) => {
  const s = numbersSaid(text);
  return ns.every((n) => s.has(n));
};
check("numbers said as digits", has("It's 128 feet, with a 6 foot gate and 1,200 square feet of yard", 128, 6, 1200) && has("10.5 feet", 10.5, 10) && has("8-foot ceilings", 8));
check("numbers said in words", has("twelve by fourteen", 12, 14) && has("about a hundred and thirty feet", 130) && has("one twenty-eight feet of fence", 128) && has("two thousand four hundred square feet", 2400) && has("ten and a half", 10) && has("a dozen windows", 12));
check("…and a number that was not said is not there", !numbersSaid("twelve by fourteen").has(45) && !numbersSaid("no numbers here").has(1));

// ── One measurement held to what backs it ────────────────────────────────────
const said = numbersSaid("[00:09] this wall is 12 by 14 and the fence is one twenty-eight");
const M = (m: Partial<WalkthroughAnalysis["measurements"][number]>) => ({ label: "Wall", value: "12", unit: "ft", confidence: "high" as const, source: "spoken" as const, basis: undefined, frame: undefined, ...m });
check("a spoken size that was said stays ground truth", settleMeasurement(M({}), said, 9).confidence === "high" && settleMeasurement(M({ label: "Fence", value: "128" }), said, 9).source === "spoken");
const never = settleMeasurement(M({ label: "Run", value: "45" }), said, 9);
check("a 'spoken' size nobody said is marked low, to confirm — never ground truth", never.source === "inferred" && never.confidence === "low" && /not found in what was said/.test(never.basis ?? ""));
check("a transcript that is not English is not judged by English number words", settleMeasurement(M({ value: "45" }), null, 9).source === "spoken");
check("a picture size against a one-size thing is medium at best", settleMeasurement(M({ source: "visual", confidence: "high", basis: "entry door, 80 in tall" }), said, 9).confidence === "medium" && settleMeasurement(M({ source: "visual", confidence: "low", basis: "entry door" }), said, 9).confidence === "low");
check("…against a thing that comes in a few sizes, or against nothing, low", settleMeasurement(M({ source: "visual", confidence: "high", basis: "the car in the driveway" }), said, 9).confidence === "low" && settleMeasurement(M({ source: "visual", confidence: "medium" }), said, 9).confidence === "low");
check("…read off a tape in the frame, as the reader gave it", settleMeasurement(M({ source: "visual", confidence: "high", basis: "tape measure in frame" }), said, 9).confidence === "high");
check("a count needs no reference", settleMeasurement(M({ label: "Windows", value: "6", unit: "ea", source: "visual", confidence: "high", basis: "stills 2 and 5" }), said, 9).confidence === "high");
check("a still that was never sent is not pointed at", settleMeasurement(M({ frame: 12 }), said, 9).frame === undefined && settleMeasurement(M({ frame: 3 }), said, 9).frame === 3);

// ── A reading no answer can refuse ───────────────────────────────────────────
const loose = walkthroughAnalysisSchema.safeParse({
  projectType: "kitchen",
  jobKind: "  kitchen remodel  ",
  scope: "Gut and remodel the kitchen.",
  work: [{ what: "Remove the cabinets" }],
  measurements: [
    { label: "Room", value: 12, unit: "ft", confidence: "certain", source: "seen", basis: "x".repeat(400), frame: "3" },
    { label: "", value: "5" },
    { label: "No value" },
    "not an object",
    ...Array.from({ length: 30 }, (_, i) => ({ label: `m${i}`, value: String(i) })),
  ],
  observations: ["o".repeat(500), "", ...Array.from({ length: 20 }, (_, i) => `note ${i}`)],
  frames: [{ index: "2", label: "Old cabinets" }, { index: 1.5, label: "bad" }, { index: -1 }, { label: "no index" }, ...Array.from({ length: 12 }, (_, i) => ({ index: i + 3, label: `f${i}` }))],
  questions: [{ id: "a", question: "Cabinet grade?", kind: "select", options: ["Stock", "Semi-custom"] }, { id: "b", question: "   " }, { nope: true }, ...Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, question: `Question ${i}?` }))],
  enoughDetail: "yes",
  confidence: "85",
  transcriptHighlights: ["h".repeat(400), ...Array.from({ length: 14 }, (_, i) => `quote ${i}`)],
});
check("a sloppy answer still parses", loose.success);
if (loose.success) {
  const d = loose.data;
  check("an off-list project type is 'other', the job's own name is kept", d.projectType === "other" && d.jobKind === "kitchen remodel");
  check("a missing title gets one", d.title === "Walkthrough estimate");
  check(`measurements: a number as value is read, the unusable are dropped alone, the rest cut to ${MEASUREMENTS_MAX}`, d.measurements.length === MEASUREMENTS_MAX && d.measurements[0].value === "12" && d.measurements[0].confidence === "medium" && d.measurements[0].source === "visual" && d.measurements[0].basis?.length === 160 && d.measurements[0].frame === 3 && d.measurements[1].label === "m0");
  check("site notes: clipped at 240, blanks dropped, cut to 16", d.observations.length === 16 && d.observations[0].length === 240);
  check("captioned stills: a bad index is dropped alone, cut to 8", d.frames.length === 8 && d.frames[0].index === 2 && d.frames.every((f) => Number.isInteger(f.index) && f.index >= 0));
  check("questions: one with no text is dropped alone, cut to 8", d.questions.length === 8 && d.questions[0].question === "Cabinet grade?");
  check("confidence written as text is read; a wrong 'enough detail' does not refuse", d.confidence === 85 && d.enoughDetail === true);
  check("quotes: clipped and cut to 10", d.transcriptHighlights.length === 10 && d.transcriptHighlights[0].length === 240);
}
check("confidence past the scale is held to it", walkthroughAnalysisSchema.parse({ scope: "x", confidence: 150 }).confidence === 100 && walkthroughAnalysisSchema.parse({ scope: "x", confidence: "?" }).confidence === 50);
check("an answer that is not an object is still refused", !walkthroughAnalysisSchema.safeParse("no").success && !walkthroughAnalysisSchema.safeParse(null).success);

// ── The JSON in an answer ───────────────────────────────────────────────────
check("the JSON is found bare, fenced, or after a sentence", (readerJson('{"a":1}') as { a: number }).a === 1 && (readerJson('```json\n{"a":2}\n```') as { a: number }).a === 2 && (readerJson('Here is the reading:\n{"a":3}\nDone.') as { a: number }).a === 3);
check("…and no JSON, a cut-off one, or a list is null", readerJson("") === null && readerJson('{"a": [1, 2') === null && readerJson("[1,2]") === null && readerJson("sorry") === null);

// ── The whole reading, settled ──────────────────────────────────────────────
const paint = walkthroughAnalysisSchema.parse({
  projectType: "other",
  jobKind: "interior repaint",
  title: "Repaint living room and hallway",
  scope: "Repaint the living room and hallway walls and ceilings in the same colours. Two rooms, 8 ft ceilings.",
  work: [{ what: "Paint the living room walls and ceiling", source: "spoken" }, { what: "Paint the hallway", source: "spoken" }],
  steps: [{ step: "Roll the walls" }],
  measurements: [
    { label: "Living room", value: "12 x 14", unit: "ft", confidence: "high", source: "spoken", basis: "said at 00:09" },
    { label: "Living room", value: "12 x 15", unit: "ft", confidence: "medium", source: "visual", basis: "interior door" },
    { label: "Ceiling height", value: "8", unit: "ft", confidence: "high", source: "visual", basis: "interior door, 80 in tall", frame: 1 },
    { label: "Hallway length", value: "45", unit: "ft", confidence: "high", source: "spoken" },
    { label: "Windows", value: "3", unit: "ea", confidence: "high", source: "visual" },
  ],
  frames: [{ index: 0, label: "Living room" }, { index: 0, label: "again" }, { index: 40, label: "never sent" }, { index: 2, label: "" }],
  enoughDetail: false,
  questions: [{ id: "", question: "What sheen on the walls?", kind: "select", options: ["Flat"] }, { id: "x", question: "what sheen on the walls?" }],
  confidence: 71.6,
});
const settledPaint = settleReading(paint, { frameCount: 9, transcript: "[00:09] The living room is 12 by 14.", typed: "" });
check("a reading settles", !!settledPaint);
if (settledPaint) {
  const r = settledPaint.reading;
  const lr = r.measurements.filter((m) => m.label === "Living room");
  check("the same size written twice is kept once — the spoken one", lr.length === 1 && lr[0].source === "spoken" && lr[0].value === "12 x 14");
  check("the ceiling read against a door is medium, with its still", r.measurements.find((m) => m.label === "Ceiling height")?.confidence === "medium" && r.measurements.find((m) => m.label === "Ceiling height")?.frame === 1);
  check("the 45 ft nobody said is low, to confirm", r.measurements.find((m) => m.label === "Hallway length")?.confidence === "low" && r.measurements.find((m) => m.label === "Hallway length")?.source === "inferred");
  check("captions: each still once, only ones that were sent, a blank caption filled", r.frames.length === 2 && r.frames[0].label === "Living room" && r.frames[1].label === "Still 3");
  check("questions: asked once, with an id, a one-option pick-list becomes a typed answer", r.questions.length === 1 && r.questions[0].id === "what-sheen-on-the-walls" && r.questions[0].kind === "text");
  check("what a paint job includes before the finish is added, with the reason in words", r.behind.length >= 3 && r.behind.some((b) => /masking/i.test(b.item)) && r.behind.some((b) => /Surface prep/.test(b.item)) && r.behind.some((b) => /Primer/.test(b.item)) && r.behind.every((b) => /standard on an interior paint job — not said or shown in the clip/.test(b.because)));
  check("…and reaches the planner's brief as lines", /Protection and masking[^\n]*\[INCLUDED\]/.test(briefFromAnalysis(r, "")));
  check("the size's footing rides into the brief", briefFromAnalysis(r, "").includes("- Ceiling height: 8 ft (visual, medium confidence — interior door, 80 in tall)"));
  check("the confidence is a whole number; the log says what was changed", r.confidence === 72 && settledPaint.notes.length >= 2);
  check("the pricing engine hears the job's own name — the trade's word first", pricingProjectType(r) === "interior repaint" && pricingProjectType({ ...r, trade: "painting" }) === "painting — interior repaint" && pricingProjectType({ projectType: "other", jobKind: "interior painting", trade: "painting" }) === "interior painting" && pricingProjectType({ projectType: "roof", jobKind: "roof repair", trade: "residential-roof-repair" }) === "roof" && pricingProjectType({ projectType: "other", jobKind: undefined, trade: undefined }) === "other" && pricingProjectType({ projectType: "other", jobKind: undefined, trade: "trim-molding" }) === "trim molding");
}
check("no scope and no task is not a reading", settleReading(walkthroughAnalysisSchema.parse({}), { frameCount: 4, transcript: "", typed: "" }) === null);
const fromWork = settleReading(walkthroughAnalysisSchema.parse({ work: [{ what: "Replace the faucet" }, { what: "Replace the sink" }] }), { frameCount: 4, transcript: "", typed: "" });
check("a scope the model left out is made from the work list", fromWork?.reading.scope === "Replace the faucet; Replace the sink");
check("'not enough detail' with no question is not a gate", settleReading(walkthroughAnalysisSchema.parse({ scope: "x", enoughDetail: false }), { frameCount: 4, transcript: "", typed: "" })?.reading.enoughDetail === true);
check("what the contractor typed counts as said", settleReading(walkthroughAnalysisSchema.parse({ scope: "x", measurements: [{ label: "Run", value: "210", unit: "ft", source: "spoken", confidence: "high" }] }), { frameCount: 4, transcript: "", typed: "about 210 feet of fence" })?.reading.measurements[0].confidence === "high");

// ── What a kind of job includes before the finish ───────────────────────────
const job = (o: Partial<Parameters<typeof standardWorkMissing>[0]>) => ({ projectType: "other", jobKind: "", title: "", scope: "", work: [], behind: [], steps: [], observations: [], ...o });
const kindOf = (o: Partial<Parameters<typeof standardWorkMissing>[0]>) => jobPlaybookFor(job(o))?.id ?? null;
check("the job's own name decides its kind", kindOf({ jobKind: "interior repaint" }) === "paint-interior" && kindOf({ jobKind: "exterior repaint" }) === "paint-exterior" && kindOf({ jobKind: "kitchen remodel" }) === "remodel" && kindOf({ jobKind: "crown and baseboard" }) === "millwork" && kindOf({ jobKind: "water heater replacement" }) === "replacement" && kindOf({ jobKind: "LVP flooring" }) === "flooring" && kindOf({ jobKind: "tile shower" }) === "tile" && kindOf({ jobKind: "deck joist reframing" }) === null);
check("a rebuild and a damage job are their own kinds, ahead of 'remodel' and 'replacement'", kindOf({ jobKind: "subfloor rebuild", title: "Rebuild the bathroom floor framing" }) === "rebuild" && kindOf({ jobKind: "water damage repair" }) === "restoration" && kindOf({ title: "Load-bearing wall removal — beam install" }) === "rebuild");
check("house painting is outside work; painting the rooms of a house is not", kindOf({ title: "House painting" }) === "paint-exterior" && kindOf({ title: "Paint the whole house interior" }) === "paint-interior" && kindOf({ title: "Paint the house" }) === "paint-exterior");
check("the five the pricing engine knows whole are left alone", kindOf({ projectType: "roof", jobKind: "roof replacement" }) === null && kindOf({ projectType: "other", jobKind: "fence replacement" }) === null && kindOf({ projectType: "deck", title: "Deck rebuild" }) === null && kindOf({ jobKind: "gutter replacement" }) === null);
check("a touch-up is not a paint job, an epoxy floor is not a flooring job, tree trimming is not millwork", kindOf({ jobKind: "paint touch-up" }) === null && kindOf({ jobKind: "garage floor epoxy coating" }) === null && kindOf({ jobKind: "tree trimming" }) === null);
check("a job that is none of these gets nothing", kindOf({ jobKind: "sprinkler repair" }) === null && standardWorkMissing(job({ jobKind: "sprinkler repair" })).length === 0);
const bareRemodel = standardWorkMissing(job({ jobKind: "kitchen remodel", scope: "New cabinets and counters." }));
check("a remodel that only names the new things gets its protection, demolition, shut-offs, patching and final clean", bareRemodel.length === 5 && /dust control/.test(bareRemodel[0].item) && /Demolition/.test(bareRemodel[1].item) && bareRemodel.every((b) => b.because === "standard on a remodel — not said or shown in the clip"));
const fullRemodel = standardWorkMissing(job({ jobKind: "kitchen remodel", scope: "Protect the floors, demo the kitchen and haul it off, shut off the water and cap the lines, patch the drywall and paint, final clean." }));
check("…and one that already says them gets nothing", fullRemodel.length === 0, fullRemodel.map((b) => b.item).join(" | "));
const swap = standardWorkMissing(job({ jobKind: "water heater replacement", steps: [{ step: "Shut off and disconnect the old heater, haul it away" }, { step: "Set the new heater, reconnect water and gas, test for leaks" }] }));
check("a like-for-like swap already walked through gets nothing — no padding", swap.length === 0);
const bareSwap = standardWorkMissing(job({ jobKind: "window replacement", scope: "Six new vinyl windows." }));
check("…a bare one gets removal, reconnection and testing", bareSwap.length === 3 && /hauled away/.test(bareSwap[0].item));
const trim = standardWorkMissing(job({ jobKind: "crown and baseboard", scope: "Install crown in the dining room and new baseboard through the first floor." }));
check("millwork: layout, fitting, filling, the finish to confirm, the old trim to confirm", trim.length === 5 && trim[3].handling === "verify" && trim[4].handling === "verify" && trim[0].handling === "include");
const rebuild = standardWorkMissing(job({ jobKind: "subfloor rebuild", scope: "Rebuild the rotted bathroom floor." }));
check("a rebuild: shoring and the engineer are to confirm, never assumed", rebuild.some((b) => /shoring/.test(b.item) && b.handling === "verify") && rebuild.some((b) => /Engineering and permit/.test(b.item) && b.handling === "verify"));
check("never more than five, and every handling is one the schema knows", JOB_PLAYBOOKS.every((p) => p.always.every((a) => (BEHIND_HANDLING as readonly string[]).includes(a.handling))) && JOB_PLAYBOOKS.every((p) => standardWorkMissing(job({ jobKind: p.label, title: p.id === "paint-interior" ? "Interior painting" : p.id === "paint-exterior" ? "Exterior painting" : p.id === "millwork" ? "Millwork" : p.id === "restoration" ? "Water damage restoration" : p.id })).length <= PLAYBOOK_ADD_MAX));
check("each playbook's own items are found by its own words (an item is never added twice)", JOB_PLAYBOOKS.every((p) => p.always.every((a) => a.found.test(a.item))));
const crowded = walkthroughAnalysisSchema.parse({ jobKind: "interior repaint", scope: "Repaint.", behind: Array.from({ length: BEHIND_MAX - 1 }, (_, i) => ({ item: `thing ${i}` })) });
check("the look-ahead never grows past its cap", settleReading(crowded, { frameCount: 4, transcript: "", typed: "" })?.reading.behind.length === BEHIND_MAX);

// ── The trade is named, not guessed from the brief's words ──────────────────
const catalog = new Set(AI_SPECIALTIES.map((sp) => sp.id));
check("every trade the reader may name is in the pricing engine's catalog, each once", VIDEO_TRADE_IDS.every((id) => catalog.has(id)) && new Set(VIDEO_TRADE_IDS).size === VIDEO_TRADE_IDS.length, VIDEO_TRADE_IDS.filter((id) => !catalog.has(id)).join(", "));
check("the list covers painting, trim, carpentry, cabinets, rebuilds, replacements and damage", ["painting", "trim-molding", "finish-carpentry", "millwork-cabinet", "framing-contractor", "window-replacement", "water-heater-replacement", "water-damage-restoration", "kitchen-remodel", "general-contracting"].every((id) => (VIDEO_TRADE_IDS as readonly string[]).includes(id)));
check("the instructions give the list and say: the main trade, never a side task", VIDEO_TRADE_IDS.every((id) => WALKTHROUGH_READER_PROMPT.includes(id)) && /"trade": string\|null/.test(WALKTHROUGH_JSON_CONTRACT) && /its main trade, never a side task/.test(WALKTHROUGH_READER_PROMPT));
check("a trade written badly is dropped by the schema, a clean id kept", walkthroughAnalysisSchema.parse({ scope: "x", trade: " Painting " }).trade === "painting" && walkthroughAnalysisSchema.parse({ scope: "x", trade: "interior painting!" }).trade === undefined && walkthroughAnalysisSchema.parse({ scope: "x", trade: null }).trade === undefined);
// A video brief is full of other trades' words. Guessed from them, a repaint is not priced as painting…
const videoBrief = (first: string) => `${first}\n\nThe work, as said or shown — every item is priced:\n- Protect floors — living room (inferred)\n- Patch drywall and paint walls and ceiling (spoken)\n\nWhat the work brings with it — behind, under and around it:\n- Outlet and switch plates off and back [INCLUDED]\n- Electrical outlets moved [TO CONFIRM]\n\nMeasured from the walkthrough:\n- Room: 12 x 14 ft (spoken, high confidence)\n\nSite observations:\n- Hardwood floor, tile hearth, bathroom next door`;
const paintBrief = videoBrief("Repaint the living room and hallway walls and ceilings in the same colours. Two rooms, 8 ft ceilings.");
const trimBrief = videoBrief("Install crown in the dining room and new baseboard through the first floor, about 180 linear feet, primed MDF.");
const guessed = specialtyFor({ projectType: "other", description: paintBrief }).specialty.id;
check("guessed from a video brief's words, a repaint lands on another trade (why the trade is named)", guessed !== "painting", guessed);
// …named and pinned, it is.
const pinned = (id: string, brief: string, kind: string) => buildLegacyEstimatePrompt({ description: brief, projectType: pricingProjectType({ projectType: "other", jobKind: kind, trade: id }) }, { specialtyId: id }).specialty.id;
check("named by the reader and pinned, a repaint is priced as painting and a crown job as trim", pinned("painting", paintBrief, "interior repaint") === "painting" && pinned("trim-molding", trimBrief, "crown and baseboard") === "trim-molding");
check("…and the engine's trade rules meet the right trade word first", detectTrade(`${pricingProjectType({ projectType: "other", jobKind: "interior repaint", trade: "painting" })} ${paintBrief}`).id === "painting");
const smartRun = src("lib/estimate/smartRun.ts");
check("the pricing run takes a pinned trade only when the catalog has it", /specialtyId: plan\?\.setup\.specialtyId \?\? pinnedSpecialty\(input\.specialtyId\)/.test(smartRun) && /getAiSpecialtyByIdSync\(id\) \? id : undefined/.test(smartRun));

// ── Speech ──────────────────────────────────────────────────────────────────
check("the speech model is told the words of every trade it will hear", ["remodel", "drywall", "paint", "crown molding", "millwork", "cabinets", "range hood", "LVP", "framing", "shingles", "pressure treated"].every((w) => SPEECH_DECODER_PROMPT.includes(w)) && SPEECH_DECODER_PROMPT.split(/\s+/).length < 110);
check("the prompt said back is not speech", isPromptEcho("Measurements in feet and inches: 128 feet, 6 foot, 12 by 14, 36 inch") && isPromptEcho("drywall, primer and paint, baseboard, crown molding, casing"));
check("…real talk about the same things is", !isPromptEcho("So this is about 128 feet of cedar, pressure treated posts, six foot tall") && !isPromptEcho("We're painting the walls and adding crown molding in the dining room"));
const seg = (o: object) => ({ start: 0, end: 2, text: "The wall is twelve feet.", no_speech_prob: 0.1, avg_logprob: -0.3, compression_ratio: 1.4, ...o });
check("a segment is speech unless the model doubted it, mumbled it, looped it or echoed the prompt", isSpeech(seg({})) && !isSpeech(seg({ no_speech_prob: 0.7 })) && !isSpeech(seg({ avg_logprob: -1.5 })) && !isSpeech(seg({ compression_ratio: 3 })) && !isSpeech(seg({ text: "  " })) && !isSpeech(seg({ text: "Kitchen and bath remodel, demo, drywall, primer and paint" })));
check("a segment without the model's own doubts is judged on its words", isSpeech({ start: 0, end: 1, text: "Replace the vanity." }));
check("the models asked, in order: the environment's, the one with times, the one that stays", speechModels(undefined).join(",") === "whisper-1,gpt-transcribe" && speechModels(" gpt-transcribe ").join(",") === "gpt-transcribe,whisper-1" && speechModels("whisper-1").join(",") === "whisper-1,gpt-transcribe" && speechModels("").join(",") === "whisper-1,gpt-transcribe");
check("only the Whisper family returns times", returnsTimes("whisper-1") && !returnsTimes("gpt-transcribe") && !returnsTimes("gpt-4o-transcribe"));
check("'no such model' hands over to the next; a busy service or a bad key does not", isModelGone({ status: 404 }) && isModelGone({ status: 400, code: "model_not_found" }) && isModelGone({ status: 400, message: "The model `whisper-1` has been deprecated" }) && isModelGone({ status: 403, message: "Project does not have access to model whisper-1" }) && !isModelGone({ status: 429 }) && !isModelGone({ status: 401, message: "Incorrect API key" }) && !isModelGone({ status: 400, message: "Invalid file format" }));
check("a WAV's length from its weight", Math.abs(wavSeconds(44 + 32_000 * 100) - 100) < 1e-9 && wavSeconds(10) === 0);
const spreadOut = spreadSentences("This wall is twelve feet. We take it down to the studs! Then new board.", 100, 30);
check("words that came without times are spread over their chunk, sentence by sentence", spreadOut.length === 3 && spreadOut[0].start === 100 && Math.abs(spreadOut[2].end - 130) < 1e-9 && spreadOut[1].start > spreadOut[0].start && spreadOut[2].start > spreadOut[1].start && spreadOut[1].text === "We take it down to the studs!" && spreadSentences("  ", 0, 10).length === 0);
// Five minutes of "talk" at a low sample rate, with a pause near each third.
const RATE = 200;
const talk = new Float32Array(300 * RATE);
for (let i = 0; i < talk.length; i++) talk[i] = Math.sin(i * 0.7) * 0.4;
const pause = (fromS: number, toS: number) => talk.fill(0, fromS * RATE, toS * RATE);
pause(96.5, 97.5);
pause(203, 204);
const cuts = speechCuts(talk, RATE).map((c) => c / RATE);
const pieces = [0, ...cuts, 300].slice(1).map((e, i) => e - [0, ...cuts][i]);
check("five minutes is three pieces, cut in the pauses, none over 110 s", cuts.length === 2 && cuts[0] > 96.5 && cuts[0] < 97.5 && cuts[1] > 203 && cuts[1] < 204 && pieces.every((p) => p <= 110), cuts.map((c) => c.toFixed(1)).join(", "));
check("a clip that fits one piece is not cut", speechCuts(new Float32Array(100 * RATE), RATE).length === 0 && speechCuts(new Float32Array(110 * RATE), RATE).length === 0);
const steady = new Float32Array(219 * RATE).fill(0.3);
const c2 = speechCuts(steady, RATE).map((c) => c / RATE);
check("with no pause to find, the cut still leaves every piece inside the limit", c2.length === 1 && c2[0] <= 110 && 219 - c2[0] <= 110, c2.join(","));

// ── The instructions ask for all of it ──────────────────────────────────────
check("the contract names the job's kind and each size's footing", /"jobKind": string/.test(WALKTHROUGH_JSON_CONTRACT) && /"basis": string, "frame"\?: number/.test(WALKTHROUGH_JSON_CONTRACT));
check("measuring has a method: a tape first, a one-size thing in the same plane, repeating units, and the footing named", /MEASURING OFF A PICTURE/.test(WALKTHROUGH_READER_PROMPT) && /a tape, a laser, a level or a written dimension/.test(WALKTHROUGH_READER_PROMPT) && /in the same plane/.test(WALKTHROUGH_READER_PROMPT) && /repeating units/.test(WALKTHROUGH_READER_PROMPT) && /`basis` names that thing with its size/.test(WALKTHROUGH_READER_PROMPT));
check("the quantities an estimate is priced by are worked out, with the arithmetic", /WORK OUT THE QUANTITIES/.test(WALKTHROUGH_READER_PROMPT) && /wall area to paint or board/.test(WALKTHROUGH_READER_PROMPT) && /trim and baseboard run/.test(WALKTHROUGH_READER_PROMPT));
check("every job is walked from protection to punch list before the answer", /WHAT THIS KIND OF JOB INCLUDES BEFORE THE FINISH/.test(WALKTHROUGH_READER_PROMPT) && /A finish is never estimated without the preparation under it/.test(WALKTHROUGH_READER_PROMPT));
check("the trade memory covers painting, millwork, cabinets, rebuilds, replacements and damage", ["Interior painting:", "Exterior painting:", "Millwork, trim and finish carpentry:", "Cabinets and built-ins:", "Rebuild, reframing or structural repair:", "Like-for-like replacement", "Water, fire or mould damage:", "Stairs and railings:"].every((t) => LOOK_AHEAD_GUIDE.includes(t)));
check("speech in any language is read; the reading is in English", /in whatever language it was said/.test(WALKTHROUGH_READER_PROMPT) && /write the whole reading in English/.test(WALKTHROUGH_READER_PROMPT));
check("the instructions are one system message of a sane size", WALKTHROUGH_READER_PROMPT.length > 12_000 && WALKTHROUGH_READER_PROMPT.length < 20_000, `${WALKTHROUGH_READER_PROMPT.length} chars`);

// ── The wiring ──────────────────────────────────────────────────────────────
const action = src("actions/videoEstimator.ts");
check("the reader gets every still at high detail", /detail: "high"/.test(action) && !/detail: "auto"/.test(action));
check("the action settles the reading, asks twice at most, and never returns the provider's own words", /settleReading\(/.test(action) && /READ_TRIES = 2/.test(action) && /friendlyAIError\(/.test(action) && !/return \{ ok: false, error: msg \}/.test(action));
const hook = src("components/v3/video-estimator-blueprint/use-video-estimator.ts");
check("the page picks the stills after the speech is in, and sends only those", /chooseStills\(/.test(hook) && /speechCues\(spoken\)/.test(hook) && /frames: sent\.map/.test(hook));
check("the page hands pricing the trade the reader named", /specialtyId: a\.trade/.test(hook));
check("the action keeps a named trade only when the catalog has it", /getAiSpecialtyByIdSync\(named\) \? named : undefined/.test(action));
check("the pictures go to pricing one object each — never a bare list React refuses past a million characters", /chosen\.map\(\(f\) => \(\{ url: f\.dataUrl \}\)\)/.test(hook) && /photos: pickPhotos\(sent, a\.frames\)/.test(hook));
check("the page's own strip shows the sharpest still of each quarter, and the wait on the price names the job", /stripFrames: strip,/.test(hook) && /count: 4, duration:/.test(hook) && /setStageNote\(readingNote\(a\)\)/.test(hook));
check("the sound is prepared at pick time, after the stills", /void prepareAudio\(f\)/.test(hook) && /await prepareAudio\(file\)/.test(hook));
const route = src("app/api/estimator/video/transcribe/route.ts");
check("the speech route asks the models in order and hands over when one is gone", /speechModels\(process\.env\.OPENAI_TRANSCRIBE_MODEL\)/.test(route) && /isModelGone\(err\)/.test(route) && /spreadSentences\(/.test(route) && /friendlyAIError\(/.test(route));
const ingest = src("components/v3/video-estimator-blueprint/video-ingest.ts");
check("the browser cuts the sound in the pauses, lifts it from a heavy clip, and judges each still", /speechCuts\(mono, AUDIO_RATE, AUDIO_CHUNK_MAX_S\)/.test(ingest) && /file\.size > WHOLE_FILE_MAX_BYTES/.test(ingest) && /sharpnessOf\(grey, JUDGE_PX, JUDGE_PX\)/.test(ingest));

console.log(bad === 0 ? "\nvideo-estimator-deep.check: all ok" : `\nvideo-estimator-deep.check: ${bad} FAILED`);
process.exit(bad === 0 ? 0 : 1);
