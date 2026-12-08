// The complimentary plan's rules (2026-11-19, lib/compPlan): the two years, what the plan opens and closes (the
// blocked list the menu and the layouts read — gated pages and the base pages only this plan closes), its ceilings,
// a preview for every closed menu row (with a real tutorial and a real tool behind it), the row that counts as "never
// had a plan", the names the admin prints, and the welcome letter's promises.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/comp-plan.check.ts
import {
  COMP_CLOSED_PAGES,
  COMP_INCLUDES,
  COMP_LIMITS,
  COMP_MARK,
  COMP_OPEN_PAGES,
  COMP_PLAN_SLUG,
  COMP_PREVIEWS,
  COMP_PROPOSALS_MONTH,
  COMP_YEARS,
  compClosedPageForPath,
  compEndsAt,
  compLive,
  compPreviewFor,
  isCompOnlyRow,
  isCompSlug,
  newCompRecord,
  parseCompRecord,
} from "../../../src/lib/compPlan/shared";
import { CUSTOM_PAGES, PAID_FEATURES, PLAN_ENDED_MARK, TOOLS_MARK, TOOLS_PAGES, compBlockedHrefs, isCustomBlockedPath, lapsedBlockedHrefs } from "../../../src/lib/customPlan";
import { NAV_SECTIONS, flattenNavItems, navDropsBlocked, navSectionsFor } from "../../../src/components/v3/blueprint-shell/nav-map";
import { freeWasLabel } from "../../../src/lib/freePlan";
import { planLapsed } from "../../../src/lib/planStatus";
import { signupPlanLabel, signupState } from "../../../src/lib/traffic-live";
import { isToolId } from "../../../src/lib/toolPlans/shared";
import { tutorialBySlug } from "../../../src/lib/tutorials/catalog";
import { buildCompWelcome } from "../../../src/lib/email/build/compPlan";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── the two years ──
const day = new Date("2026-11-26T18:30:00.000Z");
const rec = newCompRecord(day);
check("the plan lasts two years to the day", COMP_YEARS === 2 && rec.endsAt === "2028-11-26T18:30:00.000Z" && rec.since === day.toISOString() && rec.offer === "thanksgiving", rec);
check("a leap day's plan ends on a real day", compEndsAt(new Date("2028-02-29T12:00:00Z")).toISOString().slice(0, 10) === "2030-03-01");
check("the mark is live through its last day and not after", compLive(rec, new Date("2028-11-26T18:29:59Z")) && !compLive(rec, new Date("2028-11-26T18:30:00Z")) && !compLive(null));
check("a stored mark reads back; anything else is no mark", parseCompRecord(JSON.stringify(rec))?.endsAt === rec.endsAt && parseCompRecord("") === null && parseCompRecord("{}") === null && parseCompRecord('{"since":"x","endsAt":"y"}') === null && parseCompRecord("not json") === null);

// ── the row a sign-up starts with ──
const fresh = { plan: COMP_PLAN_SLUG, status: "FREE", externalSubId: null, externalCustomerId: null, currentPeriodEnd: null, trialEndsAt: null };
check("the sign-up's row closes every paid door by the same rule as a cancelled company", planLapsed(fresh));
check("it is the only row that counts as never having had a plan", isCompOnlyRow(fresh) && isCompSlug("complimentary") && !isCompOnlyRow({ ...fresh, externalCustomerId: "cus_1" }) && !isCompOnlyRow({ ...fresh, externalSubId: "sub_1" }) && !isCompOnlyRow({ plan: "TOOLS-BASIC", externalSubId: null, externalCustomerId: null }) && !isCompOnlyRow(null));

// ── what it opens and closes ──
const blocked = compBlockedHrefs();
const open = ["/dashboard", "/dashboard/proposals", "/dashboard/proposals/new", "/dashboard/manual-blueprint", "/dashboard/clients", "/dashboard/client-detail", "/dashboard/calendar", "/dashboard/company", "/dashboard/company/landing", "/dashboard/financials", "/dashboard/tutorials", "/dashboard/subscription", "/dashboard/settings", "/dashboard/referrals", "/dashboard/support", "/mobile-calendar-v2", "/mobile-company-v2", "/mobile-clients-v2", "/mobile-proposals-v2", "/mobile-financials-v2", "/mobile-manual-builder-v2"];
check("the plan's own pages are open, on the desk and on the phone", open.every((p) => !isCustomBlockedPath(blocked, p)), open.filter((p) => isCustomBlockedPath(blocked, p)));
const closed = ["/dashboard/leads", "/dashboard/leads/abc", "/dashboard/crm", "/dashboard/inbox", "/dashboard/pipeline", "/dashboard/projects", "/dashboard/projects/p1", "/dashboard/subcontractors", "/dashboard/quotes", "/dashboard/advanced-ai", "/dashboard/proposals/ai", "/dashboard/blueprint-estimator", "/dashboard/roof-estimator", "/dashboard/roof-estimator/inventory", "/dashboard/fence-estimator", "/dashboard/video-estimator", "/dashboard/hvac-estimator", "/dashboard/deck-estimator", "/dashboard/booking", "/dashboard/jobs", "/dashboard/jobs/j1", "/dashboard/workers", "/dashboard/hire", "/dashboard/phone", "/dashboard/texting", "/dashboard/messages", "/dashboard/reviews", "/dashboard/trade", "/dashboard/reports", "/mobile-leads-v2", "/mobile-crm-v2", "/mobile-projects-v2", "/mobile-jobs-v2", "/mobile-roof-estimator-v2", "/mobile-assistant-v1", "/mobile-reports-v2"];
check("every other page is closed at its address, sub-pages and phone addresses too", closed.every((p) => isCustomBlockedPath(blocked, p)), closed.filter((p) => !isCustomBlockedPath(blocked, p)));
check("the list carries the plan's mark and neither of the others", blocked.includes(COMP_MARK) && !blocked.includes(TOOLS_MARK) && !blocked.includes(PLAN_ENDED_MARK));
check("so the menu draws the closed rows locked instead of dropping them", !navDropsBlocked(blocked));
const gated = [...CUSTOM_PAGES, ...PAID_FEATURES, ...TOOLS_PAGES].filter((p) => p.href);
check("of the gated pages only Calendar and Company are open", gated.filter((p) => !blocked.includes(p.href as string)).map((p) => p.id).sort().join() === [...COMP_OPEN_PAGES].sort().join(), gated.filter((p) => !blocked.includes(p.href as string)).map((p) => p.id));
check("the base pages only this plan closes stay open for a cancelled company (the Free plan is unchanged)", COMP_CLOSED_PAGES.every((p) => !isCustomBlockedPath([...lapsedBlockedHrefs(), PLAN_ENDED_MARK], p.href)));
check("a closed base page is found by its longest address", compClosedPageForPath("/dashboard/projects/abc/subs")?.id === "projects" && compClosedPageForPath("/mobile-job-detail-v1/7")?.id === "jobs" && compClosedPageForPath("/dashboard/proposals") === null && compClosedPageForPath("/dashboard/crmx") === null);

// ── the owner's menu ──
const rows = navSectionsFor("OWNER", blocked).flatMap((sec) => flattenNavItems(sec.items));
// The rows folded under a closed estimator (its inventory) go with it, as under any locked row.
const all = NAV_SECTIONS.flatMap((sec) => sec.items).filter((r) => !r.preview);
check("the owner still sees every row of the menu", all.every((r) => rows.some((x) => x.href === r.href)), all.filter((r) => !rows.some((x) => x.href === r.href)).map((r) => r.href));
const openRows = rows.filter((r) => !r.locked).map((r) => r.href).sort();
check("the unlocked rows are the plan's pages (and Referrals, which brings contractors in)", openRows.join() === ["/dashboard", "/dashboard/calendar", "/dashboard/clients", "/dashboard/company", "/dashboard/financials", "/dashboard/proposals", "/dashboard/referrals", "/dashboard/subscription", "/dashboard/tutorials"].sort().join(), openRows);

// ── a preview for every closed row ──
const lockedRows = rows.filter((r) => r.locked && !r.preview && !/inventory|service-desk/.test(r.href));
const noWords = lockedRows.filter((r) => compPreviewFor(r.href, r.label).line === `${r.label} comes with a paid plan.`);
check("every closed row of the menu has its own preview words", noWords.length === 0, noWords.map((r) => r.href));
const previews = Object.entries(COMP_PREVIEWS);
check("a preview's tutorial is a film that exists", previews.every(([, p]) => p.tutorial === null || !!tutorialBySlug(p.tutorial)), previews.filter(([, p]) => p.tutorial && !tutorialBySlug(p.tutorial)).map(([h]) => h));
check("a preview that names a tool names one that is sold", previews.every(([, p]) => (p.comes === "tool" ? !!p.tool && isToolId(p.tool) : !p.tool)), previews.filter(([, p]) => (p.comes === "tool") !== !!p.tool || (p.tool && !isToolId(p.tool))).map(([h]) => h));
check("a page with no words of its own still gets a plain preview", /comes with a paid plan/.test(compPreviewFor("/dashboard/unknown", "Something").line) && compPreviewFor("/dashboard/inbox", "Inbox").label === "Smart CRM");

// ── the ceilings ──
check("ten proposals a month, the owner alone, nothing that costs per use", COMP_LIMITS.proposalsCreated === COMP_PROPOSALS_MONTH && COMP_PROPOSALS_MONTH === 10 && COMP_LIMITS.teamSeats === 0 && COMP_LIMITS.workers === 0 && COMP_LIMITS.managers === 0 && [COMP_LIMITS.estimatorUses, COMP_LIMITS.roofMeasurements, COMP_LIMITS.manualJReports, COMP_LIMITS.aiPhoneCalls, COMP_LIMITS.deskMinutes, COMP_LIMITS.assistantCommands, COMP_LIMITS.reviewRequests].every((n) => n === 0));
check("clients, calendar entries, jobs and projects are not capped", ["clients", "calendarEvents", "calendarCards", "jobs", "projects", "leads"].every((k) => !(k in COMP_LIMITS)));
check("the page and the letter list what the plan holds", COMP_INCLUDES.map((r) => r.title).join() === "Proposals,Clients,Calendar,Your company,Financials,Tutorials" && /10 new ones a month/.test(COMP_INCLUDES[0].note));

// ── the names the admin prints ──
check("the admin's tables name it Complimentary, never Free (was Complimentary)", freeWasLabel("Complimentary") === "Complimentary" && freeWasLabel("Professional") === "Free (was Professional)" && freeWasLabel("") === "Free");
check("the sign-up list names it and files it apart from trials and paying", signupPlanLabel({ plan: "COMPLIMENTARY", subStatus: "FREE", trialEndsAt: null }) === "Complimentary plan · no card" && signupState("FREE") === "free" && signupPlanLabel({ plan: "FREE", subStatus: "FREE", trialEndsAt: null }) === "Free plan");

// ── the welcome letter ──
const letter = buildCompWelcome({ name: "Pat Harvest", endsAt: new Date(rec.endsAt), proposals: 10, href: "https://jobflex.app/dashboard/manual-blueprint", trialDays: 7 });
const words = [letter.subject, letter.headline, ...(letter.prose ?? []), ...(letter.after ?? [])].join(" ");
check("the letter says free, until when, and no card — and never a trial or a charge", /free until November 26, 2028/.test(words) && /No card/.test(words) && !/first charge|trial ends|your card/i.test(words), words.slice(0, 200));
check("it greets the person, points at the manual builder and says a paid plan can be left", /Hi Pat —/.test(words) && letter.cta?.href.endsWith("/dashboard/manual-blueprint") === true && /every paid plan starts with 7 days free/.test(words) && /back on this plan/.test(words));
check("with no free days to give it does not promise any", !/days free/.test([...(buildCompWelcome({ name: "X", endsAt: new Date(rec.endsAt), proposals: 10, href: "h", trialDays: 0 }).after ?? [])].join(" ")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
