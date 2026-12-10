// Synthetic check of the HVAC workspace's six buttons — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-workspace-tabs.check.ts
// The six buttons stand on top of every HVAC page and the one you are on is lit (lib/hvac/workspaceTabs). Which
// button an address belongs to is one pure function, so the frame, a walk and this check read the same answer.
import { HVAC_ROOT, HVAC_TABS, hvacTabOf } from "../../../src/lib/hvac/workspaceTabs";
import { boardRow, type BoardSource } from "../../../src/lib/hvac/jobBoard";
import { JOBS } from "../../../src/lib/hvac/jobs";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
/** The button lit for a whole address, as the browser gives it: the path and its query. */
const at = (url: string) => {
  const u = new URL(url, "https://example.test");
  return hvacTabOf(u.pathname, u.searchParams);
};

// ── the six, in their order ──
ok("six buttons, in the order they stand", HVAC_TABS.map((t) => t.id).join(",") === "new,jobs,desk,stock,menu,catalog");
ok("each has a name, a line and an address under the HVAC root", HVAC_TABS.every((t) => t.label.length > 2 && t.note.length > 5 && t.href.startsWith(HVAC_ROOT)));
ok("no two share an address", new Set(HVAC_TABS.map((t) => t.href)).size === HVAC_TABS.length);
ok("every button's own address lights that button", HVAC_TABS.every((t) => at(t.href) === t.id), HVAC_TABS.map((t) => `${t.id}:${at(t.href)}`).join(" "));

// ── starting something: "New job" ──
ok("the home", at(HVAC_ROOT) === "new" && at(`${HVAC_ROOT}/`) === "new");
ok("a tile's estimator, for every kind of work", JOBS.every((j) => at(`${HVAC_ROOT}?job=${j.id}`) === "new"));
ok("…with a customer picked", at(`${HVAC_ROOT}?job=replace-system&client=cmabcdefghijklmnopqrstuv`) === "new");
ok("the estimator from its first step", at(`${HVAC_ROOT}?classic=1`) === "new");
ok("the quick repair", at(`${HVAC_ROOT}/repair`) === "new" && at(`${HVAC_ROOT}/repair?client=cmabcdefghijklmnopqrstuv`) === "new");

// ── a job's own pages: "My HVAC jobs" ──
ok("the job list", at(`${HVAC_ROOT}/jobs`) === "jobs" && at(`${HVAC_ROOT}/jobs/`) === "jobs");
ok("a job's file", at(`${HVAC_ROOT}/job/cmabcdefghijklmnopqrstuv`) === "jobs");
ok("a job's estimate, reopened", at(`${HVAC_ROOT}?estimate=cmabcdefghijklmnopqrstuv`) === "jobs");
ok("…an empty `estimate=` is not a job", at(`${HVAC_ROOT}?estimate=`) === "new");

// ── the other four ──
ok("the service desk, on any of its tabs", ["", "?tab=today", "?tab=schedule", "?tab=clients", "?tab=plans", "?tab=reminders"].every((q) => at(`${HVAC_ROOT}/service-desk${q}`) === "desk"));
ok("the inventory's stock", at(`${HVAC_ROOT}/inventory?tab=stock`) === "stock");
ok("the inventory's service menu", at(`${HVAC_ROOT}/inventory?tab=services`) === "menu");
ok("the inventory's price book has no button of its own: it sits with Stock", at(`${HVAC_ROOT}/inventory`) === "stock" && at(`${HVAC_ROOT}/inventory?tab=book`) === "stock");
ok("a tab the inventory does not have falls to Stock, never to the menu", at(`${HVAC_ROOT}/inventory?tab=nonsense`) === "stock");
ok("the catalog", at(`${HVAC_ROOT}/catalog`) === "catalog");

// ── never a seventh answer ──
const ids = new Set(HVAC_TABS.map((t) => t.id));
ok("any address under the root lights one of the six", [`${HVAC_ROOT}/something-new`, `${HVAC_ROOT}/job`, `${HVAC_ROOT}?x=1`, "/dashboard", ""].every((u) => ids.has(at(u))));
ok("a path that only starts like the job list is not the job list", at(`${HVAC_ROOT}/jobs-archive`) === "new" && at(`${HVAC_ROOT}/jobber`) === "new");

// ── a job's row carries the kind the tiles name, for its icon and drawing ──
{
  const src = (jobKind: string | null): BoardSource => ({ estimateId: "e1", jobKind, address: "742 Evergreen Terrace, Springfield, IL", title: "", createdAt: "2026-12-10T01:00:00.000Z", subtotal: 100, proposal: null });
  ok("every kind of work keeps its id on the row", JOBS.every((j) => boardRow(src(j.id)).kindId === j.id));
  ok("an old estimate with no kind, or an unknown one, has none", boardRow(src(null)).kindId === null && boardRow(src("not-a-kind")).kindId === null && boardRow(src("not-a-kind")).kind === "HVAC job");
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
