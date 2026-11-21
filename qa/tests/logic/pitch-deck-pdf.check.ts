// The pitch deck as a PDF (lib/pitchDeckPdfShared, lib/pdf/PitchDeckPdf — owner, 2026-11-18): the blurb is the
// investor door's own, word for word; the founders' box; which pages a copy has, with figures and without; the prices
// a new shop sees; the signs the PDF's typefaces lack; and the file itself — made, page for page, with sample figures.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/pitch-deck-pdf.check.ts
import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import { addDays, customerCostStory, investorFigures, launchDay, type ModelInput } from "../../../src/lib/investorModel";
import type { RecurringInput } from "../../../src/lib/investorRecurring";
import { RAISE_DRAFT, askLines } from "../../../src/lib/investorPitchShared";
import {
  COMPARE_ROWS_PER_PAGE, FIGURE_PAGES, PITCH_BLURB, PITCH_TAIL_ALPHABET, TEAM_DRAFT, classicPricing, isPitchToken, linkSlug, pdfSafe, pitchFileName, pitchLinkUrl, pitchPages, pitchToken, referencePlan, teamPeople,
  toolsPricing,
} from "../../../src/lib/pitchDeckPdfShared";
import { DEFAULT_CATALOG } from "../../../src/lib/toolPlans/shared";
import { CAVEAT_LABEL, COMPARE_COMPETITORS, COMPARE_ROWS } from "../../../src/components/v3/landing-e/landing-compare";
import type { PitchData } from "../../../src/components/v3/investor-deck/pitch-deck";
import { PitchDeckPdfDocument, type PitchPdfData } from "../../../src/lib/pdf/PitchDeckPdf";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const src = (rel: string) => readFileSync(path.join(__dirname, "../../../src", rel), "utf8");

console.log("── the blurb is the investor door's own");
const gate = src("components/v3/investor-gate/investor-gate.tsx").replace(/&amp;/g, "&").replace(/&apos;/g, "'");
check("the title, as the door says it", gate.includes(PITCH_BLURB.title));
check("the first line", gate.includes(PITCH_BLURB.lede));
check("each of the three paragraphs", PITCH_BLURB.paragraphs.length === 3 && PITCH_BLURB.paragraphs.every((p) => gate.includes(p)));
check("the closing line", gate.includes(PITCH_BLURB.close));

console.log("── the founders' box");
const draft = teamPeople("");
check("nothing saved: the owner's two founders, with their roles", draft.length === 2 && draft[0].name === "Dmitriy Apetenok" && draft[0].role === "Founder, CPO & CTO" && draft[1].name === "Serge Ermolov" && draft[1].role === "Co-founder, CEO", draft);
check("…and no line about them", draft.every((p) => p.line === ""));
check("the draft is two lines", TEAM_DRAFT.split("\n").length === 2);
const own = teamPeople("Ada Lovelace — CTO — wrote the first program\nGrace Hopper - COO\n\nJust A Name");
check("a saved box wins: name, role, a line; a hyphen splits too; a bare name stands", own.length === 3 && own[0].line === "wrote the first program" && own[1].role === "COO" && own[2].name === "Just A Name" && own[2].role === "", own);
check("a hyphen inside a role is not a split", teamPeople("Sam Park — Co-founder, CEO")[0].role === "Co-founder, CEO");
check("a single dash leaves the team off", teamPeople("-").length === 0 && teamPeople(" — ").length === 0);
check("no more than six people", teamPeople(Array.from({ length: 9 }, (_, i) => `Person ${i} — role`).join("\n")).length === 6);

console.log("── the pages");
const full = pitchPages({ figures: true, recurring: true, compareRows: 13, roadmap: 0, team: 2 });
check("with figures: 22 pages, the blurb first, the ask last, the team just before it", full.length === 22 && full[0] === "blurb" && full.at(-1) === "ask" && full.at(-2) === "team", full);
check("the newer product pages follow the estimators", full.indexOf("projects") === full.indexOf("estimators") + 1 && full.indexOf("office") === full.indexOf("projects") + 1);
const plain = pitchPages({ figures: false, recurring: true, compareRows: 13, roadmap: 0, team: 2 });
check("without figures: none of the five figure pages, everything else as it was", plain.length === 17 && plain.every((p) => !FIGURE_PAGES.has(p)) && JSON.stringify(plain) === JSON.stringify(full.filter((p) => !FIGURE_PAGES.has(p))), plain);
check("no MRR read: no recurring page", !pitchPages({ figures: true, recurring: false, compareRows: 13, roadmap: 0, team: 2 }).includes("recurring"));
check("what's next and the team show only when there is something to say", pitchPages({ figures: false, recurring: false, compareRows: 0, roadmap: 2, team: 0 }).join() === "blurb,problem,value,calculator,product,estimators,projects,office,homeowners,model,financing,market,why-now,go-to-market,roadmap,ask");
check("a long comparison runs over two pages", pitchPages({ figures: false, recurring: false, compareRows: COMPARE_ROWS_PER_PAGE + 1, roadmap: 0, team: 0 }).filter((p) => p === "competition").length === 2);

console.log("── the prices a new shop sees");
const tools = toolsPricing(DEFAULT_CATALOG, 7);
check("the four sizes at their prices", tools.model === "tools" && tools.sizes.map((s) => `${s.name} ${s.cents}`).join() === "Basic 3999,Professional 7500,Advanced 24900,Complete 44900", tools.sizes);
check("twelve tools, the office ones told apart", tools.tools.length === 12 && tools.tools.filter((t) => t.kind === "office").map((t) => t.label).join() === "AI desk,Text messaging,Smart CRM");
check("a size's few words: who it is for, what is included", tools.sizes[0].note === "the owner alone" && tools.sizes[1].note === "up to 5 people, then $9.99 each" && /any 2 trade tools included/.test(tools.sizes[2].note) && /every tool included/.test(tools.sizes[3].note), tools.sizes.map((s) => s.note));
check("the examples measure against Professional", JSON.stringify(referencePlan(tools)) === JSON.stringify({ name: "Professional", cents: 7500 }));
const classic = classicPricing([{ name: "Starter", priceCents: 4500, trialDays: 7, highlight: false }, { name: "Professional", priceCents: 9500, trialDays: 7, highlight: true }, { name: "Advanced", priceCents: 19900, trialDays: 7, highlight: false }]);
check("the earlier plans: no tools, the marked plan is the measure", classic.model === "classic" && classic.tools.length === 0 && referencePlan(classic)?.cents === 9500 && classic.trialDays === 7);
check("no marked plan: the middle one; no plans: none", referencePlan({ ...classic, sizes: classic.sizes.map((s) => ({ ...s, highlight: false })) })?.name === "Professional" && referencePlan({ ...classic, sizes: [] }) === null);

console.log("── signs the PDF's typefaces lack");
check("said in letters", pdfSafe("≈12 of them → −$340 ≥ 3 ✓") === "about 12 of them to -$340 at least 3 yes", pdfSafe("≈12 of them → −$340 ≥ 3 ✓"));
check("ordinary punctuation is left alone", pdfSafe("$1,200 — 2–3% · “yes” × 12 ÷ 4") === "$1,200 — 2–3% · “yes” × 12 ÷ 4");
check("the file's name carries the day, and says when it has no figures", pitchFileName("2026-11-18", true) === "JobFlex-pitch-deck-2026-11-18.pdf" && pitchFileName("2026-11-18", false) === "JobFlex-pitch-deck-2026-11-18-no-figures.pdf");

console.log("── a link to send");
const TAIL = "8f3k2m9q4t";
check("a typed name as a link carries it", linkSlug("Acme Capital (NY)") === "acme-capital-ny" && linkSlug("  Müller & Söhne  ") === "muller-and-sohne" && linkSlug("!!!") === "", [linkSlug("Acme Capital (NY)"), linkSlug("  Müller & Söhne  ")]);
check("a long name is cut, never left ending on a hyphen", linkSlug("a".repeat(31) + " bcd").length <= 32 && !linkSlug("a".repeat(31) + " bcd").endsWith("-"));
check("the name, then ten signs nobody can guess; no name, the signs alone", pitchToken("Acme Capital", TAIL) === `acme-capital-${TAIL}` && pitchToken("", TAIL) === TAIL && pitchToken("???", TAIL) === TAIL);
check("the ten signs have no look-alikes", !/[l1io0]/.test(PITCH_TAIL_ALPHABET) && PITCH_TAIL_ALPHABET.length === 31);
check("what a link's ending may be", isPitchToken(TAIL) && isPitchToken(`acme-capital-${TAIL}`) && isPitchToken(pitchToken("x".repeat(60), TAIL)));
check("…and may not: a name alone, a short tail, capitals, a path, a look-alike sign", !isPitchToken("acme-capital") && !isPitchToken("8f3k2m9q4") && !isPitchToken(`Acme-${TAIL}`) && !isPitchToken(`../${TAIL}`) && !isPitchToken("8f3k2m9q4l") && !isPitchToken(""));
check("the address to send", pitchLinkUrl("https://www.jobflex.app/", `acme-${TAIL}`) === `https://www.jobflex.app/pitch/acme-${TAIL}`);

console.log("── the examples are where the link's sliders open");
const deckSrc = src("components/v3/investor-deck/pitch-deck.tsx");
const pdfSrc = src("lib/pdf/PitchDeckPdf.tsx");
check("the example shop", deckSrc.includes("const SHOP_START = { estimates: 5, perEstimate: 1.5, office: 4, hourly: 75 };") && pdfSrc.includes("const SHOP = { estimates: 5, perEstimate: 1.5, office: 4, hourly: 75 };"));
check("the example lead month", deckSrc.includes("const LEADS_START = { perMonth: 100, priceDollars: 50 };") && pdfSrc.includes("const LEADS = { perMonth: 100, priceDollars: 50 };"));
check("the example financing month", deckSrc.includes("const FIN_START = { jobs: 40, avgDollars: 15_000, sharePct: 2.5 };") && pdfSrc.includes("const FIN = { jobs: 40, avgDollars: 15_000, sharePct: 2.5 };"));

// ── the file itself, with made-up figures ──
const since = "2026-09-30";
const today = "2026-11-18";
const paying = Array.from({ length: 40 }, (_, i) => {
  const signedUpAt = addDays(since, 2 + Math.floor(i * 0.95));
  return { signedUpAt, startedAt: addDays(signedUpAt, 7), monthlyCents: i % 5 === 0 ? 15400 : i % 3 === 0 ? 7500 : 9500 };
});
const input = {
  since, today,
  spend: Array.from({ length: 50 }, (_, i) => ({ date: addDays(since, i), cents: 40000 + (i % 7) * 2500 })),
  paying,
  trials: Array.from({ length: 12 }, (_, i) => ({ createdAt: addDays(today, -(i % 7)), endsAt: addDays(today, 7 - (i % 7)), monthlyCents: i % 2 ? 7500 : 12400 })),
  lapsed: 60,
  lapsedSignups: Array.from({ length: 60 }, (_, i) => ({ date: addDays(since, 1 + Math.floor(i * 0.66)) })),
  settings: { horizonDays: 180, trialDays: 7, dailyBudgetCents: null, budgetFrom: null },
  visitors: 21000,
} as ModelInput;
const f = investorFigures(input);
const mrr = paying.reduce((s, p) => s + p.monthlyCents, 0);
const recurring: RecurringInput = {
  since, today, basis: "stripe", error: null, mrrCents: mrr, customers: paying.length,
  history: Array.from({ length: 50 }, (_, i) => {
    const date = addDays(since, i);
    const on = paying.filter((p) => p.startedAt <= date);
    return { date, mrrCents: on.reduce((s, p) => s + p.monthlyCents, 0), customers: on.length };
  }),
  moved: { from: addDays(today, -30), days: 30, startCents: Math.round(mrr * 0.35), newCents: Math.round(mrr * 0.7), newCount: 27, lostCents: Math.round(mrr * 0.05), lostCount: 2 },
  trialsEnding: [1, 2, 3, 4, 5, 6, 7].map((k) => ({ date: addDays(today, k), cents: 19900, count: 2 })),
  signupsPerDay: 2.4, spendPerDayCents: 47500, trialDays: 7, newCustomerCents: 9900, converted: 40, ended: 100,
  churn: { left: 3, due: 24, firstRenewal: null },
};
const launch = launchDay("2026-08-01", today);
const deck: PitchData = {
  token: "",
  launch: { day: launch.day, date: launch.date },
  traction: { since: f.since, signups: f.signups, paying: f.paying.count, payingMrrCents: mrr, trialsNow: f.trials.count, ratePct: f.rate.pct, ratePaid: f.rate.paid, rateEnded: f.rate.ended, rateLowPct: f.rate.lowPct, rateHighPct: f.rate.highPct, collected: { read: true, cents: 612300, invoices: 71 }, at: `${today}T17:05:00Z` },
  unit: { spendCents: f.spend.totalCents, won: f.paying.won, wonMrrCents: f.paying.wonMrrCents, arrCents: mrr * 12, costPerPayingCents: f.unit.costPerPayingCents, costPerSignupCents: f.unit.costPerSignupCents, paybackMonths: f.unit.paybackMonths, matured: f.unit.matured, expectedPayers: f.expected.payers, expectedMrrCents: f.expected.mrrCents, cost: f.cost, costWords: customerCostStory(f), today: f.today },
  recurring,
  leadPrice: { minCents: 1000, maxCents: 15000 },
  deskPack: { minutes: 500, cents: 4900 },
  plans: [],
  compare: { competitors: COMPARE_COMPETITORS, rows: COMPARE_ROWS.map((r) => ({ id: r.id, label: r.label, detail: (r as { detail?: string }).detail, them: r.them })), caveats: CAVEAT_LABEL },
  words: { ask: askLines(RAISE_DRAFT), roadmap: [] },
};
const data = (over: Partial<PitchPdfData> = {}): PitchPdfData => ({ deck, figures: true, pricing: tools, team: teamPeople(""), images: {}, sample: true, ...over });
const render = (d: PitchPdfData) => renderToBuffer(createElement(PitchDeckPdfDocument, { data: d }) as unknown as Parameters<typeof renderToBuffer>[0]);
/** The pages a PDF file holds: its page objects, counted. */
const pagesIn = (buf: Buffer) => (buf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
const expected = (d: PitchPdfData) => pitchPages({ figures: d.figures, recurring: !!d.deck.recurring, compareRows: d.deck.compare.rows.length, roadmap: d.deck.words.roadmap.length, team: d.team.length }).length;

(async () => {
  console.log("── the file");
  const withFigures = await render(data());
  check("a PDF is made, with no screen at hand (an empty frame, never a refusal)", withFigures.subarray(0, 5).toString("latin1") === "%PDF-" && withFigures.length > 20_000, withFigures.length);
  check("one sheet a page: nothing spills onto a page of its own", pagesIn(withFigures) === expected(data()), [pagesIn(withFigures), expected(data())]);
  const noFigures = await render(data({ figures: false }));
  check("without figures: five pages fewer", pagesIn(noFigures) === pagesIn(withFigures) - 5, [pagesIn(noFigures), pagesIn(withFigures)]);
  const noTeam = await render(data({ figures: false, team: [] }));
  check("no team: one page fewer", pagesIn(noTeam) === pagesIn(noFigures) - 1);
  const roadmap = await render(data({ figures: false, deck: { ...deck, words: { ask: ["Raising $1M"], roadmap: ["Spanish for crews", "Payments inside every proposal"] } } }));
  check("with what's next: one page more", pagesIn(roadmap) === pagesIn(noFigures) + 1);
  const bare = await render(data({ deck: { ...deck, recurring: null, compare: { ...deck.compare, rows: [] }, unit: { ...deck.unit, cost: { ...deck.unit.cost, points: [] } } }, pricing: classic }));
  check("no MRR read, no comparison, no cost curve, the earlier plans: still a PDF", bare.subarray(0, 5).toString("latin1") === "%PDF-" && pagesIn(bare) === pagesIn(withFigures) - 2, pagesIn(bare));
  const shot = { data: readFileSync(path.join(__dirname, "../../../public/investors/deck-pdf/roof-estimator.jpg")), format: "jpg" as const };
  const withShot = await render(data({ figures: false, images: { "roof-estimator": shot } }));
  check("a screen is drawn into the file", withShot.length > noFigures.length + 30_000, [withShot.length, noFigures.length]);

  console.log(bad ? `\n${bad} FAILED` : "\nall passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
