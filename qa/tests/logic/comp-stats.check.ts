// The complimentary plan and the statistics (owner, 2026-11-19: "Do not count a complimentary accounts into the
// statistic. And into the investors link. It should be separate totally. Only we will add and count when somebody
// sign up for any paid tools. And then you add to statistic and to cost per customer." — lib/compPlan/stats):
// which company a statistic leaves out, the day it counts one that bought a plan, the sign-ups of a period, the
// giveaway's own ad campaigns, and the investors' visitors without the giveaway's page.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/comp-stats.check.ts
import { COMP_LANDING_PATH, COMP_ONLY_ORG, COMP_ONLY_SUB, COMP_PLAN_SLUG, isCompCampaignName, isCompOnlyRow, newCompRecord, parseCompRecord } from "../../../src/lib/compPlan/shared";
import { signupAt, signupsBetween } from "../../../src/lib/compPlan/stats";
import { countedOrgs } from "../../../src/lib/statsHidden";
import { cleanInsights, forReaders, type InvestorReport } from "../../../src/lib/investors";
import { buildInvestorVisitorsQuery } from "../../../src/lib/traffic-live";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

// ── the mark keeps the moment the first paid plan started ────────────────────
{
  const at = new Date("2026-11-19T18:00:00Z");
  const rec = newCompRecord(at);
  ok(rec.paidAt === undefined, "a new mark has bought nothing");
  eq(parseCompRecord(JSON.stringify(rec))?.paidAt, undefined, "…and reads back so");
  const paid = { ...rec, paidAt: "2026-12-03T10:00:00.000Z" };
  eq(parseCompRecord(JSON.stringify(paid))?.paidAt, "2026-12-03T10:00:00.000Z", "the paid start is kept on the mark");
  eq(parseCompRecord(JSON.stringify({ ...rec, paidAt: "soon" }))?.paidAt, undefined, "a paid start that is no date is dropped");
  eq(parseCompRecord(JSON.stringify(paid))?.endsAt, rec.endsAt, "the two years are untouched by it");
}

// ── which row is "complimentary, nothing bought" — the screens' rule and the database's are one ─────────────
{
  ok(isCompOnlyRow({ plan: COMP_ONLY_SUB.plan, externalSubId: COMP_ONLY_SUB.externalSubId, externalCustomerId: COMP_ONLY_SUB.externalCustomerId }), "the database's question describes a complimentary-only row");
  eq(COMP_ONLY_SUB.plan, COMP_PLAN_SLUG, "it asks for the plan's own slug");
  ok(!isCompOnlyRow({ plan: COMP_PLAN_SLUG, externalSubId: "sub_1", externalCustomerId: "cus_1" }), "a Stripe subscription on the row: it bought a plan");
  ok(!isCompOnlyRow({ plan: "TOOLS-SOLO", externalSubId: null, externalCustomerId: null }), "another plan on the row: no longer complimentary-only");
  eq(COMP_ONLY_ORG, { subscription: { is: COMP_ONLY_SUB } }, "asked of an organization through its subscription");
}

// ── every statistic's "counted accounts" leaves them out, in the query ──────
{
  eq(countedOrgs([]), { deletedAt: null, NOT: COMP_ONLY_ORG }, "counted accounts: not deleted, not complimentary-only");
  eq(countedOrgs(["h1", "h2"]), { deletedAt: null, id: { notIn: ["h1", "h2"] }, NOT: COMP_ONLY_ORG }, "…and not hidden");
}

// ── the day a statistic gives an account ────────────────────────────────────
const made = new Date("2026-11-20T09:00:00Z");
const bought = new Date("2026-12-10T15:30:00Z");
const paidFrom = new Map<string, Date>([["conv", bought], ["hiddenConv", bought]]);
{
  eq(signupAt(paidFrom, { id: "plain", createdAt: made }).toISOString(), made.toISOString(), "an ordinary account: the day it was made");
  eq(signupAt(paidFrom, { id: "conv", createdAt: made }).toISOString(), bought.toISOString(), "a complimentary company that bought a plan: the day it bought it");
}

// ── the sign-ups of a period ────────────────────────────────────────────────
// A small reader of the `where` signupsBetween builds, over accounts held here — the rule proved, not its spelling.
type Org = { id: string; createdAt: Date; deletedAt: Date | null; sub: { plan: string; externalSubId: string | null; externalCustomerId: string | null } | null };
type Where = ReturnType<typeof signupsBetween>;
function matches(w: Where, o: Org): boolean {
  if (w.deletedAt === null && o.deletedAt !== null) return false;
  if (w.NOT && isCompOnlyRow(o.sub)) return false;
  const one = (c: Record<string, unknown>): boolean => {
    const idc = c.id as { in?: string[]; notIn?: string[] } | undefined;
    if (idc?.in && !idc.in.includes(o.id)) return false;
    if (idc?.notIn && idc.notIn.includes(o.id)) return false;
    const range = c.createdAt as { gte?: Date; lt?: Date } | undefined;
    if (range?.gte && o.createdAt < range.gte) return false;
    if (range?.lt && o.createdAt >= range.lt) return false;
    return true;
  };
  return (w.OR as Record<string, unknown>[]).some(one);
}
const compRow = { plan: COMP_PLAN_SLUG, externalSubId: null, externalCustomerId: null };
const paidRow = { plan: "TOOLS-SOLO", externalSubId: "sub_1", externalCustomerId: "cus_1" };
const ORGS: Org[] = [
  { id: "plain", createdAt: made, deletedAt: null, sub: paidRow },
  { id: "compOnly", createdAt: made, deletedAt: null, sub: compRow },
  { id: "conv", createdAt: made, deletedAt: null, sub: paidRow },
  { id: "hiddenConv", createdAt: made, deletedAt: null, sub: paidRow },
  { id: "hidden", createdAt: made, deletedAt: null, sub: paidRow },
  { id: "gone", createdAt: made, deletedAt: new Date("2026-11-21T00:00:00Z"), sub: paidRow },
];
const HIDDEN = ["hidden", "hiddenConv"];
const inWindow = (from: string, to?: string) => ORGS.filter((o) => matches(signupsBetween(HIDDEN, paidFrom, new Date(from), to ? new Date(to) : null), o)).map((o) => o.id);
{
  eq(inWindow("2026-11-20T00:00:00Z", "2026-11-21T00:00:00Z"), ["plain"], "the day they were all made: only the ordinary account is a sign-up — not the complimentary one, not the one that bought a plan weeks later, not a hidden or a deleted one");
  eq(inWindow("2026-12-10T00:00:00Z", "2026-12-11T00:00:00Z"), ["conv"], "the day the plan was bought: the company is a sign-up of THAT day (a hidden one stays hidden)");
  eq(inWindow("2026-11-01T00:00:00Z"), ["plain", "conv"], "from before both, with no end: each once");
  eq(inWindow("2026-12-11T00:00:00Z"), [], "after both: nobody");
  eq(inWindow("2026-11-21T00:00:00Z", "2026-12-10T00:00:00Z"), [], "between the free plan and the paid one: it is nobody's sign-up yet");
  const w = signupsBetween([], new Map(), new Date("2026-11-01T00:00:00Z"));
  eq(w.OR?.length, 1, "nobody bought a plan: one plain range, no list of ids");
  ok(!("id" in (w.OR as Record<string, unknown>[])[0]), "…and nothing to leave out by id");
  eq(ORGS.filter((o) => matches(w, o)).map((o) => o.id), ["plain", "conv", "hiddenConv", "hidden"], "with nothing hidden and no paid start read, every account but the complimentary-only and the deleted");
}

// ── the giveaway's own ads: by the campaign's name ──────────────────────────
{
  for (const name of ["Thanksgiving giveaway – Reels", "JobFlex COMPLIMENTARY plan", "complimentary_plan_nov", "Free 2 years GIVEAWAY", "thanksgiving-move-30"]) ok(isCompCampaignName(name), `"${name}" is the giveaway's campaign`);
  for (const name of ["Deck Studio – leads", "Roofing free trial", "JobFlex – contractors – Nov", "", null, undefined]) ok(!isCompCampaignName(name), `"${String(name)}" is an ordinary campaign`);
}

// ── Meta's kept figures: the giveaway's days ride beside the days, never in them ────────────────────────────
{
  const raw = { at: "2026-11-21T08:00:00.000Z", since: "2026-11-08", until: "2026-11-21", campaignsSince: "2026-11-08", days: [{ date: "2026-11-20", spendCents: 4000, impressions: 900, clicks: 40, reach: 700 }], campaigns: [{ id: "1", name: "Roofing", spendCents: 4000, impressions: 900, clicks: 40, reach: 700 }],
    apart: { campaigns: [{ id: "9", name: "Thanksgiving giveaway", spendCents: 2500, impressions: 600, clicks: 55, reach: 500 }], days: [{ date: "2026-11-20", spendCents: 2500, impressions: 600, clicks: 55 }, { date: "nope", spendCents: 1 }] } };
  const kept = cleanInsights(raw);
  eq(kept?.apart?.days, [{ date: "2026-11-20", spendCents: 2500, impressions: 600, clicks: 55 }], "the giveaway's days are read back (a day that is no date dropped)");
  eq(kept?.apart?.campaigns.map((c) => c.name), ["Thanksgiving giveaway"], "…with its campaigns' names");
  eq(kept?.days[0].spendCents, 4000, "the days' own figures are as stored");
  ok(cleanInsights({ ...raw, apart: undefined })?.apart === undefined, "no giveaway: nothing kept apart");
  ok(cleanInsights({ ...raw, apart: { campaigns: [], days: [] } })?.apart === undefined, "an empty one is none");
  const report = { settings: { links: [] }, spend: { entries: [], byPlatform: [] }, insights: kept, keptApart: { accounts: 12, adSpendCents: 2500, adClicks: 55, campaigns: ["Thanksgiving giveaway"] } } as unknown as InvestorReport;
  ok(forReaders(report).keptApart === null, "a reader of the shared link is not sent what is kept apart");
  ok(forReaders(report).insights === null, "…nor Meta's figures, as before");
}

// ── the investors' visitors: the giveaway's page is not a visit ─────────────
{
  const q = buildInvestorVisitorsQuery("America/Los_Angeles", "2026-10-06");
  ok(q.includes(`NOT startsWith(pathname, '${COMP_LANDING_PATH}')`), "the visitors' query leaves the offer's landing page out");
  ok(q.includes("NOT startsWith(pathname, '/admin/')"), "…beside the admin's pages, as before");
  eq(COMP_LANDING_PATH, "/thanksgiving", "the page is the one the ads send people to");
}

console.log(fails ? `comp-stats: ${fails} of ${n} FAILED` : `comp-stats: ${n} checks ok`);
process.exit(fails ? 1 : 0);
