// THE PROJECT PAGE IN SECTIONS, AND ITS CONTROL PANEL (2026-11-18, owner: "one long page … you have to scroll a lot,
// let's organize it with a name over each section", then "a control panel where you see everything that's going on
// … and it would get you where something needs changing"). The pure half
// (components/v3/project-detail-blueprint/project-sections): which card lives in which section, which of the
// Overview's "Do now" rows belongs where — every kind of row the Overview makes, read off its own source — how many
// wait in each, where the page opens, and the control panel's tiles on a busy remodel and on an empty one.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/project-sections.check.ts
import fs from "node:fs";
import path from "node:path";
import { CARD_SECTION, SECTION_NAME, SECTION_ORDER, controlTiles, sectionAbout, sectionOfCard, sectionOfItem, startSection, waitingBySection, type SectionId, type TileInput } from "../../../src/components/v3/project-detail-blueprint/project-sections";
import type { OvCard, OvItem, Overview } from "../../../src/lib/projectOverview/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── Sections and cards ─────────────────────────────────────────────────────────────────────────────────────────────
check("seven sections, the control panel first, each with a name and a line on what is in it", SECTION_ORDER.join() === "control,stages,schedule,client,site,buying,money" && SECTION_ORDER.every((id) => SECTION_NAME[id] && sectionAbout(id, "REMODEL").length > 20 && sectionAbout(id, "NEW_BUILD").length > 20));
check("…a new build's Stages names the phases and the lot; the control panel speaks of a build, a remodel, a project", /phases, the lot/.test(sectionAbout("stages", "NEW_BUILD")) && /this build/.test(sectionAbout("control", "NEW_BUILD")) && /this remodel/.test(sectionAbout("control", "REMODEL")) && /this project/.test(sectionAbout("control", "JOB")));
const OV_CARDS: OvCard[] = ["stages", "timeline", "buying", "subs", "selections", "money", "payments", "field", "finish", "client", "phases", "budget"];
check("every card the Overview's buttons can open lives in a section", OV_CARDS.every((c) => sectionOfCard(c) !== null), OV_CARDS.filter((c) => !sectionOfCard(c)));
check("…the cards where a builder looks for them: the lot and plans with the stages, the jobs with the schedule, selections with the client, subs with buying, the budget and proposals with the money", CARD_SECTION.lot === "stages" && CARD_SECTION.plans === "stages" && CARD_SECTION.jobs === "schedule" && CARD_SECTION.selections === "client" && CARD_SECTION.subs === "buying" && CARD_SECTION.deliveries === "buying" && CARD_SECTION.budget === "money" && CARD_SECTION.proposals === "money" && sectionOfCard("nothing") === null);

// ── The "Do now" rows ──────────────────────────────────────────────────────────────────────────────────────────────
// Every kind of row the Overview makes, read off its own source: a new kind with no section would count nowhere.
const src = fs.readFileSync(path.join(__dirname, "../../../src/lib/projectOverview/shared.ts"), "utf8");
const doNowPart = src.slice(src.indexOf("function doNow"), src.indexOf("function ahead") > 0 ? src.indexOf("function ahead") : undefined);
const kinds = new Set<string>();
for (const m of (doNowPart || src).matchAll(/push\(\{\s*key:\s*(?:`([a-z-]+)[:$`]|"([a-z-]+)")/g)) kinds.add(m[1] ?? m[2]);
for (const m of src.matchAll(/\n\s+key:\s*`([a-z-]+):/g)) if (["late", "order", "delivery"].includes(m[1])) kinds.add(m[1]);
const unplaced = [...kinds].filter((k) => !sectionOfItem({ key: `${k}:x`, act: null, alt: null }));
check("every kind of 'Do now' row the Overview makes belongs to a section", kinds.size >= 20 && unplaced.length === 0, { kinds: [...kinds].sort(), unplaced });
const item = (key: string, tone: "red" | "amber", act: OvItem["act"] = null, alt: OvItem["alt"] = null): OvItem => ({ key, tone, text: key, why: null, act, alt, rank: 1 });
check("…a crew problem is On site, an inspection the Schedule, a late stage the Stages, a quote Buying & subs, client picks the Client, money owed the Money", sectionOfItem(item("problem:1", "red")) === "site" && sectionOfItem(item("insp-soon:1", "amber")) === "schedule" && sectionOfItem(item("late:1", "red")) === "stages" && sectionOfItem(item("quotes-in", "amber")) === "buying" && sectionOfItem(item("picks-late", "red")) === "client" && sectionOfItem(item("owed:1", "amber")) === "money");
check("…a row of a kind not known yet goes by where its button goes", sectionOfItem(item("new-kind", "amber", { t: "go", card: "payments", label: "x" })) === "money" && sectionOfItem(item("new-kind", "amber", { t: "stage-done", stageId: "s", label: "x" })) === "stages" && sectionOfItem(item("new-kind", "amber", { t: "inspection", inspectionId: "i", result: "PASSED", label: "x" })) === "schedule" && sectionOfItem(item("new-kind", "amber", { t: "remind-picks", note: "n", label: "x" })) === "client" && sectionOfItem(item("new-kind", "amber", { t: "open", href: "/dashboard/projects/p/subs?tab=invoices", label: "x" })) === "buying" && sectionOfItem(item("new-kind", "amber")) === null);

const overview = (doNow: OvItem[], over: Partial<Overview> = {}): Overview => ({ tone: "red", word: "At risk", line: "3 days behind", sub: "", behind: 3, doNow, ahead: [], people: [], money: null, road: [], history: [], ...over });
const ov = overview([item("problem:1", "red"), item("quotes-in", "amber"), item("order:s1", "amber"), item("delivery:o1", "red"), item("picks-soon", "amber"), item("mystery", "amber")]);
const w = waitingBySection(ov, {});
check("the waiting rows counted by section: the control panel counts every one, each section its own", w.control.n === 6 && w.site.n === 1 && w.buying.n === 3 && w.client.n === 1 && w.money.n === 0 && w.stages.n === 0, Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v.n])));
check("…a section's colour is red when any of its rows is, its first row the most urgent one", w.buying.tone === "red" && w.buying.first?.key === "delivery:o1" && w.client.tone === "amber" && w.money.tone === null);
const snoozed = waitingBySection(ov, { "quotes-in": { until: "2099-01-01", tone: "amber" }, "problem:1": { until: "2099-01-01", tone: "amber" } });
check("…a row put off with 'Not now' is not counted — unless it has turned red since", snoozed.buying.n === 2 && snoozed.site.n === 1 && snoozed.control.n === 5, { buying: snoozed.buying.n, site: snoozed.site.n });
check("…no Overview (a Free plan's page): nothing waits anywhere", Object.values(waitingBySection(null)).every((v) => v.n === 0));

// ── Where the page opens ───────────────────────────────────────────────────────────────────────────────────────────
const all = SECTION_ORDER;
check("the page opens on the control panel; ?section= opens that part; ?askSub= Buying & subs; ?view=calendar the Schedule", startSection({}, all) === "control" && startSection({ section: "money" }, all) === "money" && startSection({ askSub: "q1" }, all) === "buying" && startSection({ view: "gantt" }, all) === "schedule" && startSection({ section: "client", askSub: "q1" }, all) === "client");
check("…a part this project does not have (or a word that is none) opens the control panel", startSection({ section: "buying" }, ["control", "schedule", "money"]) === "control" && startSection({ section: "nowhere" }, all) === "control" && startSection({ askSub: "q", view: "list" }, ["control", "money"]) === "control");

// ── The tiles on a busy remodel ────────────────────────────────────────────────────────────────────────────────────
const T = "2026-11-18";
const stage = (id: string, name: string, status: string, startsAt: string | null, endsAt: string | null) => ({ id, name, position: 0, status, startsAt, endsAt, doneAt: null, weight: 1, tasks: [] });
const busy: TileInput = {
  kind: "REMODEL",
  today: T,
  present: all,
  waiting: waitingBySection(overview([item("late:s2", "red"), item("insp-soon:i1", "amber"), item("picks-late", "red"), item("problem:f1", "red"), item("quotes-in", "amber"), item("over-budget", "red")]), {}),
  clientName: "Sarah Lee",
  projectEnds: "2026-12-21",
  stages: { stages: [stage("s1", "Demolition", "DONE", "2026-11-01", "2026-11-05"), stage("s2", "Rough-in", "ACTIVE", "2026-11-10", "2026-11-15"), stage("s3", "Drywall", "PLANNED", "2026-11-20", "2026-11-25")], done: 33, draftedByAi: false } as never,
  plans: [],
  timeline: { today: T, tz: "America/Los_Angeles", stages: [], inspections: [{ id: "i1", name: "Electrical rough", date: "2026-11-19", readyNote: null, isFinal: false, result: "PENDING", resultNote: null, resultAt: null, stageId: "s2", stageName: "Rough-in", kind: null, gate: false }], deliveries: [], crewDays: [], jobs: [] } as never,
  jobs: [{ id: "j1", title: "Lee kitchen", status: "IN_PROGRESS", startsAt: new Date("2026-11-10T00:00:00Z"), endsAt: null, clientName: "Sarah Lee" }, { id: "j2", title: "Lee tile", status: "SCHEDULED", startsAt: null, endsAt: null, clientName: "Sarah Lee" }],
  share: { token: "t", href: "/p/t", sharedAt: null, updateSentAt: null, photosShared: 0, files: [{ id: "f" }, { id: "g" }], clientName: "Sarah Lee", clientEmail: null, clientPhone: null, textsOn: false } as never,
  selections: { today: T, selections: [{}, {}, {}] as never, open: 2, late: 1, chosen: 1 },
  field: { problems: [{ id: "f1", note: "No shut-off valve", blocking: true, by: "crew", when: "today", status: "OPEN", resolution: null, jobId: "j1", jobTitle: "Lee kitchen" }, { id: "f2", note: "old", blocking: false, by: null, when: "", status: "RESOLVED", resolution: "fixed", jobId: "j1", jobTitle: "Lee kitchen" }], hoursWeek: [{ workerId: "w", name: "Mike", hours: 22.5, cost: 0 }, { workerId: "v", name: "Ana", hours: 8, cost: 0 }], hoursAll: { hours: 30.5, cost: 0 }, subs: [], week: { from: T, to: T } } as never,
  finish: { punch: { open: 2, total: 5, withPhoto: 0 }, finishedAt: null } as never,
  buying: { materials: [{ quantity: 60, orderedQty: 0, receivedQty: 0, stageDone: false }, { quantity: 8, orderedQty: 8, receivedQty: 0, stageDone: false }, { quantity: 4, orderedQty: 0, receivedQty: 0, stageDone: true }], orders: [{ status: "SHIPPED" }, { status: "DELIVERED" }, { status: "CANCELED" }], suppliers: [], crew: [], deckTakeoff: false, unseeded: 0 } as never,
  subs: { quotes: [{ status: "ASKED" }, { status: "VIEWED" }, { status: "QUOTED" }, { status: "AWARDED" }, { status: "DECLINED" }] } as never,
  budget: { summary: { budget: 120000, spent: 19800 } } as never,
  payments: [{ proposalId: "p", title: "Kitchen", status: "ACCEPTED", billed: 60000, base: 55000, paid: 15000, remaining: 45000, stages: [] }],
  proposals: [{ id: "p", title: "Kitchen", status: "ACCEPTED", total: 55000, contract: 55000, clientName: "Sarah Lee", updatedAt: new Date(), co: { count: 0, approved: 0, pending: 0, approvedTotal: 0, pendingTotal: 0 } }],
  money: { budget: 120000, spent: 19800, committed: 9000, headingFor: 192000, over: 72000, contract: 55000, margin: null, collected: 15000, owed: 45000, ideas: 0 },
};
const tiles = controlTiles(busy);
const by = Object.fromEntries(tiles.map((t) => [t.id, t]));
for (const t of tiles) console.log(`     ${t.id} [${t.tone} · ${t.state}] ${t.headline} | ${t.todo ?? "-"} | ${t.lines.join(" | ")}`);
check("a tile for every section but the control panel, in the page's order", tiles.map((t) => t.id).join() === "stages,schedule,client,site,buying,money");
check("Stages: every stage under way (audit brief 04), the next one on its own line, how many done, the bar, and the late stage in red as the first thing to do", by.stages.headline === "Rough-in under way · 1 of 3 done" && by.stages.lines.includes("Next: Drywall") && by.stages.bar === 33 && by.stages.tone === "red" && by.stages.state === "1 needs you" && by.stages.todo === "late:s2" && by.stages.lines.includes("No building plans yet"));
check("Schedule: the next stage to start by its day (a weekday within the week), the inspection, the crew's jobs and the finish date", by.schedule.headline === "Next: Drywall · starts Friday" && by.schedule.lines.some((l) => l === "Electrical rough tomorrow") && by.schedule.lines.some((l) => l === "2 crew jobs · 1 in progress · 1 needs dates") && by.schedule.lines.some((l) => l === "Finish date Dec 21") && by.schedule.tone === "amber", by.schedule);
check("Client: the client by name, the page not shared with the files counted, the picks with the late ones", by.client.headline === "Sarah Lee" && by.client.lines.includes("Client page not shared yet · 2 files") && by.client.lines.includes("2 to pick · 1 late · 1 picked") && by.client.tone === "red", by.client.lines);
check("On site: the open problem that stops the work (a resolved one not counted), the week's hours, the punch list", by.site.headline === "1 problem open · stops the work" && by.site.lines.includes("30.5 h on site this week") && by.site.lines.includes("Punch list: 2 open of 5") && by.site.tone === "red", by.site);
check("Buying & subs: the decision waiting there first (audit brief 07: \"Quote to compare\"), then what is left to order (a done stage's lines not counted), what is on the way, the quotes by where they stand", by.buying.headline === "Quote to compare" && by.buying.lines[0] === "1 thing to order · 1 order on the way" && by.buying.lines.includes("Quotes: 2 asked · 1 in · 1 hired") && by.buying.tone === "amber", by.buying);
check("Money: the budget against what is spent with its bar, where it is heading, what the client has paid of what was billed", by.money.headline === "Budget $120,000 · spent $19,800" && by.money.bar === 17 && by.money.lines.includes("Heading for $192,000") && by.money.lines.includes("Client paid $15,000 of $60,000") && by.money.tone === "red", by.money);
check("no tile says the same line twice", tiles.every((t) => new Set([t.headline, t.todo, ...t.lines].filter(Boolean).map((v) => v!.toLowerCase())).size === [t.headline, t.todo, ...t.lines].filter(Boolean).length));

// ── The tiles on an empty project ──────────────────────────────────────────────────────────────────────────────────
const none = waitingBySection(null);
const empty = controlTiles({ kind: "JOB", today: T, present: all, waiting: none, clientName: null, projectEnds: null, stages: { stages: [], done: null, draftedByAi: false }, jobs: [], payments: [], proposals: [], share: { token: null, href: null, sharedAt: null, updateSentAt: null, photosShared: 0, files: [], clientName: null, clientEmail: null, clientPhone: null, textsOn: false }, selections: { today: T, selections: [], open: 0, late: 0, chosen: 0 }, field: { problems: [], hoursWeek: [], hoursAll: { hours: 0, cost: 0 }, subs: [], week: { from: T, to: T } } as never, buying: { materials: [], orders: [], suppliers: [], crew: [], deckTakeoff: false, unseeded: 0 } as never, subs: { quotes: [] } as never, budget: { summary: { budget: 0, spent: 0 } } as never });
const e = Object.fromEntries(empty.map((t) => [t.id, t]));
check("an empty project: every tile says plainly that nothing is there yet, none of them in a warning colour", e.stages.headline === "No stages yet" && e.stages.state === "Not set up" && e.schedule.headline === "Nothing on the calendar yet" && e.client.headline === "No client on this project" && e.site.headline === "No problems on site" && e.buying.headline === "Nothing to order yet" && e.money.headline === "No budget yet" && empty.every((t) => t.tone === "idle"), empty.map((t) => `${t.id}:${t.tone}`));
const allDone = controlTiles({ ...busy, waiting: none, stages: { stages: [stage("a", "A", "DONE", null, null), stage("b", "B", "DONE", null, null)], done: 100, draftedByAi: false } as never });
check("…all stages done: the Stages tile says so in green", allDone[0].headline === "All 2 stages done" && allDone[0].tone === "ok" && allDone[0].state === "All done");
const only = controlTiles({ ...busy, present: ["control", "schedule", "money"] as SectionId[] });
check("a Free plan's page (only the jobs and the money): only those tiles", only.map((t) => t.id).join() === "schedule,money");

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
