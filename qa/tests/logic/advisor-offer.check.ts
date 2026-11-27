// The Business Advisor, stage 19 — the price screen, in test mode (owner's prompt: price screens "may be built and
// tested in admin preview using sandbox/test mode only; no real customer billing"; "Do not invent pricing or silently
// enroll users"; "Show real price, recurring period, trial/renewal terms and cancellation access before payment
// confirmation. No automatic paid enrollment"; "do not hardcode one business model"; ADMIN-03). The founder's choices
// (2026-11-27): the price is set in Admin and packaging is decided at launch; Get started records a test consent only;
// platform admins see it as a preview.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-offer.check.ts

import fs from "node:fs";
import path from "node:path";
import { BENEFITS, CONSENTS_MAX, INCLUDED_MAX, OFFER_LEAD, OFFER_TITLE, TEST_BANNER, TRIAL_MAX_DAYS, applyOffer, cleanConsents, cleanOffer, offerLines, recordConsent, type Offer, type TestConsent } from "../../../src/lib/advisor/offer";
import { ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

let n = 0;
const failed: string[] = [];
function ok(cond: unknown, what: string) {
  n++;
  if (cond) console.log(`  ✓ ${what}`);
  else {
    failed.push(what);
    console.log(`  ✗ ${what}`);
  }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const NOW = "2026-11-27T15:00:00.000Z";
const GOOD = { monthly: "49.99", trialDays: "14", included: "Talk or type, any time\nThe weekly review\n\n", cancel: "Cancel any time on the Subscription page; you keep it to the end of the month." };

function main() {
  console.log("the price is set in Admin — every part, or none");
  {
    const r = applyOffer(GOOD, "Dmitriy", NOW);
    ok(r.ok && r.offer.monthlyCents === 4999 && r.offer.trialDays === 14 && r.offer.included.length === 2 && r.offer.setAt === NOW && r.offer.by === "Dmitriy", "a price, free days, what is included (empty lines dropped) and how to cancel — kept with who and when");
    eq([applyOffer({ ...GOOD, monthly: "0.5" }, null, NOW).ok, applyOffer({ ...GOOD, monthly: "2500" }, null, NOW).ok, applyOffer({ ...GOOD, monthly: "abc" }, null, NOW).ok], [false, false, false], "a price under $1, over $2,000 a month, or not a number is refused");
    eq([applyOffer({ ...GOOD, trialDays: "31" }, null, NOW).ok, applyOffer({ ...GOOD, trialDays: "2.5" }, null, NOW).ok, applyOffer({ ...GOOD, trialDays: "0" }, null, NOW).ok], [false, false, true], `free days: whole, 0 to ${TRIAL_MAX_DAYS}`);
    eq([applyOffer({ ...GOOD, included: "  \n " }, null, NOW).ok, applyOffer({ ...GOOD, included: Array.from({ length: INCLUDED_MAX + 1 }, (_, i) => `Line ${i}`).join("\n") }, null, NOW).ok, applyOffer({ ...GOOD, cancel: "Call us" }, null, NOW).ok], [false, false, false], "nothing included, too many lines, or no real way to cancel: refused — half a price would be an invented one");
    eq(cleanOffer({ monthlyCents: 4999, trialDays: 14, included: ["x"], cancel: "Cancel any time here.", setAt: NOW }), { v: 1, monthlyCents: 4999, trialDays: 14, included: ["x"], cancel: "Cancel any time here.", setAt: NOW, by: null }, "a kept price read back");
    eq([cleanOffer(null), cleanOffer({ monthlyCents: 4999, trialDays: 14, included: [], cancel: "Cancel any time here.", setAt: NOW }), cleanOffer({ monthlyCents: 49.99, trialDays: 14, included: ["x"], cancel: "Cancel any time here.", setAt: NOW })], [null, null, null], "a kept price missing a part, or not in whole cents, is no price");
  }

  console.log("what the screen says about money comes from that price only");
  {
    const o = (applyOffer(GOOD, null, NOW) as { ok: true; offer: Offer }).offer;
    eq(offerLines(o), { price: "$49.99 a month", trial: "The first 14 days are free.", renewal: "After the free days, $49.99 is charged every month on the same day, until you cancel.", today: "Nothing is charged today.", cancel: GOOD.cancel, consent: "I agree: after 14 free days, $49.99 will be charged every month until I cancel.", included: ["Talk or type, any time", "The weekly review"] }, "the real price, the recurring period, the trial, what happens after it, today's charge, how to cancel — and the consent in the same words");
    const none = offerLines({ ...o, trialDays: 0 });
    eq([none.trial, none.today, none.consent], [null, "$49.99 is charged today.", "I agree: $49.99 will be charged today and every month until I cancel."], "no free days: it says so, and that the price is charged today");
    eq(offerLines({ ...o, trialDays: 1 }).trial, "The first 1 day is free.", "one free day, in the singular");
  }

  console.log("Get started, in the test: a consent kept, nothing else");
  {
    const o = (applyOffer(GOOD, null, NOW) as { ok: true; offer: Offer }).offer;
    const who = { by: "Dmitriy", userId: "u1" };
    eq([recordConsent([], null, { agreed: true, offerSetAt: NOW }, who, NOW).ok, recordConsent([], o, { agreed: false, offerSetAt: NOW }, who, NOW).ok, recordConsent([], o, { agreed: "yes", offerSetAt: NOW }, who, NOW).ok], [false, false, false], "no price, or the box not ticked: nothing recorded");
    const stale = recordConsent([], o, { agreed: true, offerSetAt: "2026-11-01T00:00:00.000Z" }, who, NOW);
    ok(!stale.ok && /The price changed since this screen was opened/.test(stale.error), "a consent to a price that has changed since is refused");
    const r = recordConsent([], o, { agreed: true, offerSetAt: o.setAt }, who, "2026-11-27T16:00:00.000Z");
    ok(r.ok && r.consent.shown.price === "$49.99 a month" && r.consent.shown.consent === offerLines(o).consent && r.consent.offerSetAt === o.setAt && r.consent.by === "Dmitriy" && r.consent.userId === "u1", "kept: who, when, and the exact lines that were shown");
    let list: TestConsent[] = [];
    for (let i = 0; i < CONSENTS_MAX + 5; i++) {
      const x = recordConsent(list, o, { agreed: true, offerSetAt: o.setAt }, who, NOW);
      if (x.ok) list = x.consents;
    }
    eq(list.length, CONSENTS_MAX, "thirty at most");
    eq(cleanConsents([{ at: NOW, by: "x", offerSetAt: NOW, shown: { price: "$1", consent: "c", renewal: "r", cancel: "c", today: "t" } }, { at: "nope" }]).length, 1, "read back strictly");
  }

  console.log("the words on the screen");
  {
    eq([OFFER_TITLE, OFFER_LEAD], ["Meet your Business Advisor", "Tell me how your business works, and I'll help you find your next best move."], "the prompt's own welcome");
    ok(BENEFITS.length === 6 && !BENEFITS.some((b) => /\$|\bremind|text you|email you|guarantee|increase your|double/i.test(b)), "the benefits are what is built — no figure, no reminder or message, no promise of results");
    ok(/only platform admins see this/.test(TEST_BANNER) && /no card is asked for, nothing is charged or billed, and nothing is turned on/.test(TEST_BANNER), "the test preview says who sees it and that nothing is charged, billed or turned on");
  }

  console.log("Admin, and nothing beyond it");
  {
    const page = code("src/app/(admin)/admin/advisor/offer/page.tsx");
    ok(page.indexOf("await requirePlatformAdmin();") >= 0 && page.indexOf("await requirePlatformAdmin();") < page.indexOf("readOffer()") && /robots: \{ index: false, follow: false \}/.test(page), "the preview: platform admins only, guarded before it reads; never a search result");
    const actions = code("src/actions/advisorAdmin.ts");
    const consent = actions.slice(actions.indexOf("export async function recordAdvisorTestConsent("), actions.indexOf("export type TesterLookup"));
    ok(/const a = await admin\(\);\s*if \(!a\.ok\) return a;/.test(consent) && /writeConsents\(next\.consents\)/.test(consent) && !/setAdvisorSwitch|addAdvisorTester|writeOffer|db\.|checkout|charge\(|invoice/i.test(consent), "Get started: a platform admin; only the consent is written — the lock, the price and every company's records are left as they are; no checkout, no charge");
    const save = actions.slice(actions.indexOf("export async function saveAdvisorOffer("), actions.indexOf("export type ConsentRes"));
    ok(/const a = await admin\(\);\s*if \(!a\.ok\) return a;/.test(save) && /logAdvisorChange\(a\.by, `Set the price for the test screen/.test(save), "the price: a platform admin, and the change is in the Advisor's log");
    const srv = code("src/lib/advisor/offerServer.ts");
    ok(/^import "server-only";/.test(read("src/lib/advisor/offerServer.ts")) && /const OFFER_KEY = "advisor:offer";/.test(srv) && /const CONSENTS_KEY = "advisor:consents";/.test(srv) && !/db\.(?!syncState)\w+\./.test(srv), "two rows of the Advisor's own, nothing else");
    const ui = code("src/components/v3/admin-advisor/advisor-offer.tsx");
    ok(/\{TEST_BANNER\}/.test(ui) && /No price is set yet/.test(ui) && /disabled=\{busy \|\| !agreed \|\| !!recorded\}/.test(ui) && /\{lines\.consent\}/.test(ui) && /Get started \(test — nothing is charged\)/.test(ui), "the screen: the test banner, no button without a price, Get started only after the box is ticked, the consent in the price's own words");
    ok(!/\$\s?\d/.test(ui), "the screen holds no price of its own");
    const adv = code("src/components/v3/advisor/advisor-page.tsx");
    ok(/No price is set yet/.test(adv) && !/advisor-offer|AdvisorOffer/.test(adv), "the Advisor's own page still shows no price — the screen is a preview in Admin only");
    ok(ADVISOR_STAGE.now >= 19 && ADVISOR_TODAY.some((l) => /Preview as a new customer/.test(l) && /nothing is charged or billed, and nothing is turned on/.test(l)) && ADVISOR_NOT_YET.some((l) => /decided at launch/.test(l)), "stage 19; what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-offer: ${failed.length} of ${n} FAILED` : `advisor-offer: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
