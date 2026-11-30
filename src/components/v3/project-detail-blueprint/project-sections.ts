// THE PROJECT PAGE IN SECTIONS, AND ITS CONTROL PANEL (2026-11-18). The owner, on the desk's project page: "since we
// just have one long page … you have to scroll a lot, let's kind of organized with name over each section"; then "or
// maybe we need that kind of a control panel where you see everything what's going on in the remodel or home building
// — what's in progress, what's needed … and it would get you where needed to be changed something. Make it smart, very
// understandable, easy to use. Not complicated, but very smart and very friendly."
//
// So the page is seven named sections, one shown at a time: the Control panel (the Overview card and a tile for every
// other section) and Stages, Schedule, Client, On site, Buying & subs, Money. Each tile says, in a line or three, where
// that part of the job stands, how many of the Overview's "Do now" rows wait there, and opens it. This file is the
// pure half: which card lives in which section, which "Do now" row belongs where, and the tiles' words — read off what
// the page already loads; nothing new is asked of the server.

import { dayWord, dollars, shortDay, stagesNowWords, visibleItems, type OvCard, type OvItem, type Overview, type Snoozes } from "@/lib/projectOverview/shared";
import { toBuyQty } from "@/lib/projectBuying/shared";
import type { PlanRow } from "@/lib/projectPlans/server";
import { proposalTone, type PdBudget, type PdBuying, type PdField, type PdFinish, type PdJob, type PdPayments, type PdPhases, type PdProposal, type PdSelections, type PdShare, type PdStages, type PdSubs, type PdTimeline } from "./project-detail-data";

export type SectionId = "control" | "stages" | "schedule" | "client" | "site" | "buying" | "money";
export type WorkSection = Exclude<SectionId, "control">;

export const SECTION_ORDER: SectionId[] = ["control", "stages", "schedule", "client", "site", "buying", "money"];

export const SECTION_NAME: Record<SectionId, string> = {
  control: "Control panel",
  stages: "Stages",
  schedule: "Schedule",
  client: "Client",
  site: "On site",
  buying: "Buying & subs",
  money: "Money",
};

/** The line under a section's name: what is in it. */
export function sectionAbout(id: SectionId, kind: string): string {
  const what = kind === "NEW_BUILD" ? "build" : kind === "JOB" ? "project" : "remodel";
  switch (id) {
    case "control":
      return `Every part of this ${what} at a glance — what's moving, what needs you. Click a part to open it.`;
    case "stages":
      return kind === "NEW_BUILD" ? "The phases, the lot, the order of the work and the building plans" : "The order of the work, its tasks and the building plans";
    case "schedule":
      return "The weeks ahead, the inspections and the crew's jobs";
    case "client":
      return "The client's page, the files and what the client has to pick";
    case "site":
      return "Problems the crew flagged, the hours and the finish line";
    case "buying":
      return "What to order, the deliveries and the subs who do the work";
    case "money":
      return "The proposals, the budget and what the client has paid";
  }
}

/** Every card on the page by its `data-project-*` name, and the section it lives in. */
export type PageCard = OvCard | "lot" | "plans" | "deliveries" | "proposals" | "combine" | "jobs";
export const CARD_SECTION: Record<PageCard, WorkSection> = {
  phases: "stages",
  lot: "stages",
  stages: "stages",
  plans: "stages",
  timeline: "schedule",
  jobs: "schedule",
  client: "client",
  selections: "client",
  field: "site",
  finish: "site",
  buying: "buying",
  deliveries: "buying",
  subs: "buying",
  money: "money",
  budget: "money",
  payments: "money",
  proposals: "money",
  combine: "money",
};

export function sectionOfCard(card: string): WorkSection | null {
  return (CARD_SECTION as Record<string, WorkSection>)[card] ?? null;
}

/** The Overview's "Do now" rows by the first part of their key (lib/projectOverview/shared doNow). */
const KEY_SECTION: Record<string, WorkSection> = {
  problem: "site",
  finish: "site",
  "insp-failed": "schedule",
  "insp-result": "schedule",
  "insp-soon": "schedule",
  late: "stages",
  start: "stages",
  ticked: "stages",
  "no-stages": "stages",
  order: "buying",
  delivery: "buying",
  "quotes-overdue": "buying",
  "quotes-in": "buying",
  "sub-inv": "buying",
  "sub-pay": "buying",
  "contract-send": "buying",
  contract: "buying",
  "picks-late": "client",
  "picks-soon": "client",
  "over-budget": "money",
  losing: "money",
  "no-budget": "money",
  owed: "money",
  draw: "money",
};

/** The section a "Do now" row is about: by its key, else by where its button goes. */
export function sectionOfItem(item: Pick<OvItem, "key" | "act" | "alt">): WorkSection | null {
  const byKey = KEY_SECTION[item.key.split(":")[0]];
  if (byKey) return byKey;
  for (const a of [item.act, item.alt]) {
    if (!a) continue;
    if (a.t === "go") return sectionOfCard(a.card);
    if (a.t === "stage-done") return "stages";
    if (a.t === "inspection") return "schedule";
    if (a.t === "remind-picks") return "client";
    if (a.t === "open" && a.href.includes("/subs")) return "buying";
  }
  return null;
}

export type Waiting = { n: number; tone: "red" | "amber" | null; first: OvItem | null; keys?: string[] };

/** How many of the "Do now" rows (the ones not put off with "Not now") wait in each section; the control panel counts them all. */
export function waitingBySection(overview: Overview | null | undefined, snoozes: Snoozes = {}): Record<SectionId, Waiting> {
  const out = Object.fromEntries(SECTION_ORDER.map((id) => [id, { n: 0, tone: null, first: null }])) as Record<SectionId, Waiting>;
  if (!overview) return out;
  const { shown } = visibleItems(overview.doNow, snoozes);
  const add = (id: SectionId, x: OvItem) => {
    const w = out[id];
    w.n++;
    (w.keys ??= []).push(x.key);
    if (x.tone === "red") w.tone = "red";
    else if (!w.tone) w.tone = "amber";
    // the most urgent row first: red before amber, then the Overview's own order
    if (!w.first || (x.tone === "red" && w.first.tone !== "red")) w.first = x;
  };
  for (const x of shown) {
    add("control", x);
    const id = sectionOfItem(x);
    if (id) add(id, x);
  }
  return out;
}

/** Where a section opens on: the query's own word, else the place a link names (a sub to ask, a job view), else the control panel. */
export function startSection(q: { section?: string | null; askSub?: string | null; view?: string | null }, present: readonly SectionId[]): SectionId {
  const has = (id: string | null | undefined): id is SectionId => !!id && (present as readonly string[]).includes(id);
  if (has(q.section)) return q.section;
  if (q.askSub && has("buying")) return "buying";
  if ((q.view === "calendar" || q.view === "gantt") && has("schedule")) return "schedule";
  return "control";
}

// ── The control panel's tiles ────────────────────────────────────────────────────────────────────────────────────

export type TileTone = "red" | "amber" | "go" | "ok" | "idle";
export type Tile = {
  id: WorkSection;
  name: string;
  /** red / amber: something here needs you · go: under way · ok: done, or nothing owed · idle: nothing yet */
  tone: TileTone;
  /** The state in two or three words: "2 need you", "Under way", "Not set up". */
  state: string;
  /** The one line in bold. */
  headline: string;
  /** Up to three more, muted. */
  lines: string[];
  /** 0–100 for a bar under the headline, or null. */
  bar: number | null;
  /** The first thing to do here, in its own words — the Overview's row. */
  todo: string | null;
  todoTone: "red" | "amber" | null;
};

export type TileInput = {
  kind: string;
  /** Today, the company's day (ISO). */
  today: string;
  present: readonly SectionId[];
  waiting: Record<SectionId, Waiting>;
  clientName: string | null;
  projectEnds: string | null;
  stages?: PdStages;
  phases?: PdPhases;
  plans?: PlanRow[];
  timeline?: PdTimeline;
  jobs: PdJob[];
  share?: PdShare;
  selections?: PdSelections;
  field?: PdField;
  finish?: PdFinish;
  buying?: PdBuying;
  subs?: PdSubs;
  budget?: PdBudget;
  payments: PdPayments;
  proposals: PdProposal[];
  money?: Overview["money"] | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const needYou = (n: number) => `${n} need${n === 1 ? "s" : ""} you`;
const iso = (d: string | Date | null | undefined) => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const join = (parts: Array<string | null | false | undefined>) => parts.filter(Boolean).join(" · ");

/** The tile's tone and state: what waits there first, else what the section says of itself. */
function toned(w: Waiting, own: { tone: Exclude<TileTone, "red" | "amber"> | "amber"; state: string }): Pick<Tile, "tone" | "state" | "todo" | "todoTone"> {
  if (w.n > 0) return { tone: w.tone ?? "amber", state: needYou(w.n), todo: w.first?.text ?? null, todoTone: w.first?.tone ?? null };
  return { tone: own.tone, state: own.state, todo: null, todoTone: null };
}

function stagesTile(x: TileInput): Tile {
  const list = x.stages?.stages ?? [];
  const done = list.filter((s) => s.status === "DONE").length;
  const late = list.filter((s) => s.status !== "DONE" && s.endsAt && iso(s.endsAt)! < x.today).length;
  // Every stage under way, with its ticked tasks, and the next planned one on its own line (audit brief 04, CON-005):
  // the card named the first running stage only, so a second crew's stage was found only inside the list.
  const [goingWords, nextWords] = (() => {
    const w = stagesNowWords(list);
    const going = w.find((x) => x.endsWith(" under way")) ?? null;
    const next = w.find((x) => x.startsWith("next: ")) ?? null;
    return [going, next ? `Next: ${next.slice(6)}` : null];
  })();
  const now = list.find((s) => s.status !== "DONE") ?? null;
  const plans = x.plans ? (x.plans.length ? plural(x.plans.length, "building plan") : "No building plans yet") : null;
  const phase = x.kind === "NEW_BUILD" && x.phases?.current ? `Phase: ${x.phases.current.name}` : null;
  const w = x.waiting.stages;
  if (!list.length) {
    return { id: "stages", name: SECTION_NAME.stages, ...toned(w, { tone: "idle", state: "Not set up" }), headline: "No stages yet", lines: ["Lay the work out from a template, or from the budget", ...(plans ? [plans] : [])], bar: null };
  }
  if (done === list.length) {
    return { id: "stages", name: SECTION_NAME.stages, ...toned(w, { tone: "ok", state: "All done" }), headline: `All ${plural(list.length, "stage")} done`, lines: [phase, plans].filter(Boolean) as string[], bar: 100 };
  }
  return {
    id: "stages",
    name: SECTION_NAME.stages,
    ...toned(w, { tone: late ? "amber" : "go", state: late ? `${late} running late` : "Under way" }),
    headline: `${goingWords ?? `${now!.name} next`} · ${done} of ${list.length} done`,
    lines: [goingWords ? nextWords : null, phase, plans].filter(Boolean) as string[],
    bar: x.stages?.done ?? Math.round((done / list.length) * 100),
  };
}

function scheduleTile(x: TileInput): Tile {
  const stages = x.stages?.stages ?? [];
  const next = stages
    .filter((s) => s.status === "PLANNED" && s.startsAt && iso(s.startsAt)! >= x.today)
    .sort((a, b) => iso(a.startsAt)!.localeCompare(iso(b.startsAt)!))[0];
  const insp = (x.timeline?.inspections ?? [])
    .filter((i) => i.date && iso(i.date)! >= x.today && i.result !== "PASSED" && i.result !== "FAILED")
    .sort((a, b) => iso(a.date)!.localeCompare(iso(b.date)!))[0];
  const jobs = x.jobs.filter((j) => j.status !== "CANCELED");
  const inProg = jobs.filter((j) => j.status === "IN_PROGRESS").length;
  const undated = jobs.filter((j) => j.status !== "COMPLETED" && !j.startsAt).length;
  const nextLine = next ? `Next: ${next.name} · starts ${dayWord(iso(next.startsAt)!, x.today)}` : null;
  const inspLine = insp ? `${insp.name} ${dayWord(iso(insp.date)!, x.today)}` : null;
  const jobsLine = jobs.length ? join([plural(jobs.length, "crew job"), inProg ? `${inProg} in progress` : null, undated ? `${undated} need${undated === 1 ? "s" : ""} dates` : null]) : null;
  const ends = x.projectEnds ? `Finish date ${shortDay(x.projectEnds)}` : null;
  const all = [nextLine, inspLine, jobsLine, ends].filter(Boolean) as string[];
  const dated = !!(next || insp || jobs.some((j) => j.startsAt) || stages.some((s) => s.startsAt));
  return {
    id: "schedule",
    name: SECTION_NAME.schedule,
    ...toned(x.waiting.schedule, { tone: dated ? "go" : "idle", state: dated ? "On the calendar" : "No dates yet" }),
    headline: all[0] ?? "Nothing on the calendar yet",
    lines: all.slice(1, 4),
    bar: null,
  };
}

function clientTile(x: TileInput): Tile {
  const share = x.share;
  const sel = x.selections;
  const page = share ? (share.sharedAt ? `Client page shared ${shortDay(share.sharedAt.slice(0, 10))}` : "Client page not shared yet") : null;
  const files = share ? (share.files.length ? plural(share.files.length, "file") : "No files yet") : null;
  const picks = sel ? (sel.selections.length ? join([`${sel.open} to pick`, sel.late ? `${sel.late} late` : null, sel.chosen ? `${sel.chosen} picked` : null]) : "Nothing for the client to pick yet") : null;
  return {
    id: "client",
    name: SECTION_NAME.client,
    ...toned(x.waiting.client, { tone: share?.sharedAt ? "go" : "idle", state: share?.sharedAt ? "Shared" : "Not shared" }),
    headline: x.clientName ?? "No client on this project",
    lines: [join([page, files]) || null, picks].filter(Boolean) as string[],
    bar: null,
  };
}

function siteTile(x: TileInput): Tile {
  const open = (x.field?.problems ?? []).filter((p) => p.status !== "RESOLVED");
  const stops = open.some((p) => p.blocking);
  const hours = Math.round((x.field?.hoursWeek ?? []).reduce((n, h) => n + h.hours, 0) * 10) / 10;
  const punch = x.finish?.punch;
  const finished = x.finish?.finishedAt ?? null;
  const lines = [
    x.field ? (hours ? `${hours} h on site this week` : "No hours this week") : null,
    punch ? (punch.total ? `Punch list: ${punch.open} open of ${punch.total}` : "No punch list yet") : null,
  ].filter(Boolean) as string[];
  const own: { tone: "go" | "ok" | "idle" | "amber"; state: string } = finished ? { tone: "ok", state: "Finished" } : open.length ? { tone: "amber", state: "Problems open" } : hours ? { tone: "go", state: "Crew working" } : { tone: "idle", state: "Quiet" };
  return {
    id: "site",
    name: SECTION_NAME.site,
    ...toned(x.waiting.site, own),
    headline: finished ? `Finished ${shortDay(finished.slice(0, 10))}` : open.length ? `${plural(open.length, "problem")} open${stops ? " · stops the work" : ""}` : "No problems on site",
    lines,
    bar: null,
  };
}

function buyingTile(x: TileInput): Tile {
  const toBuy = (x.buying?.materials ?? []).filter((m) => !m.stageDone && toBuyQty(m) > 0).length;
  const onWay = (x.buying?.orders ?? []).filter((o) => o.status === "ORDERED" || o.status === "SHIPPED" || o.status === "PARTIAL").length;
  const quotes = x.subs?.quotes ?? [];
  const asked = quotes.filter((q) => q.status === "ASKED" || q.status === "VIEWED" || q.status === "REVISION").length;
  const quoted = quotes.filter((q) => q.status === "QUOTED").length;
  const hired = quotes.filter((q) => q.status === "AWARDED" || q.status === "INVOICED" || q.status === "PAID").length;
  const order = x.buying ? (toBuy || onWay ? join([toBuy ? `${plural(toBuy, "thing")} to order` : null, onWay ? `${plural(onWay, "order")} on the way` : null]) : "Nothing to order yet") : null;
  const subs = x.subs ? (quotes.length ? `Quotes: ${join([asked ? `${asked} asked` : null, quoted ? `${quoted} in` : null, hired ? `${hired} hired` : null]) || plural(quotes.length, "quote")}` : "No quotes asked yet") : null;
  const busy = !!(toBuy || onWay || quotes.length);
  const lines = [order, subs].filter(Boolean) as string[];
  // THE DECISIONS FIRST (audit brief 07, UI-001, 2026-11-30): with a payment to record and a quote to compare, the
  // card's bold line read "Nothing to order yet" under a "2 need you" badge. When something waits here, the headline
  // names it ("Payment to record · quote to compare"); the materials and quotes status stay below. Opening the card
  // only shows the work — recording a payment or awarding a quote keeps its own button.
  const decisions = buyingDecisions(x.waiting.buying.keys ?? []);
  return {
    id: "buying",
    name: SECTION_NAME.buying,
    ...toned(x.waiting.buying, { tone: busy ? "go" : "idle", state: busy ? "Under way" : "Nothing yet" }),
    headline: decisions ?? lines[0] ?? "Nothing to order yet",
    lines: decisions ? lines : lines.slice(1),
    bar: null,
  };
}

/** "Payment to record · quote to compare" — what waits on Buying & subs, by its Do now rows' kinds, in the order the
 *  office acts on them; null when nothing waits there. */
export function buyingDecisions(keys: readonly string[]): string | null {
  const kinds = new Set(keys.map((k) => k.split(":")[0]));
  const said = [
    kinds.has("sub-pay") ? "payment to record" : null,
    kinds.has("sub-inv") ? "invoice to review" : null,
    kinds.has("quotes-in") ? "quote to compare" : null,
    kinds.has("contract-send") ? "contract to send" : null,
    kinds.has("contract") ? "contract to get signed" : null,
    kinds.has("order") ? "materials to order" : null,
    kinds.has("delivery") ? "delivery running late" : null,
    kinds.has("quotes-overdue") ? "quote overdue" : null,
  ].filter((w): w is string => !!w);
  if (!said.length) return null;
  const line = said.slice(0, 3).join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1) + (said.length > 3 ? ` · ${said.length - 3} more` : "");
}

function moneyTile(x: TileInput): Tile {
  const m = x.money ?? null;
  const sum = x.budget?.summary;
  const budget = m?.budget ?? sum?.budget ?? 0;
  const spent = m?.spent ?? sum?.spent ?? 0;
  const over = m?.over ?? 0;
  const billed = x.payments.reduce((n, p) => n + p.billed, 0);
  const paid = x.payments.reduce((n, p) => n + p.paid, 0);
  const sold = x.proposals.filter((p) => proposalTone(p.status) === "done").reduce((n, p) => n + p.contract, 0);
  const lines = [
    m && m.headingFor > 0 ? `Heading for ${dollars(m.headingFor)}${over > 0 && !x.waiting.money.n ? ` · ${dollars(over)} over` : ""}` : null,
    billed > 0 ? `Client paid ${dollars(paid)} of ${dollars(billed)}` : sold > 0 ? `Sold ${dollars(sold)}` : x.proposals.length ? plural(x.proposals.length, "proposal") : "No proposal yet",
  ].filter(Boolean) as string[];
  const own: { tone: "go" | "idle" | "amber"; state: string } = over > 0 ? { tone: "amber", state: "Over budget" } : budget > 0 ? { tone: "go", state: "On budget" } : { tone: "idle", state: "No budget" };
  return {
    id: "money",
    name: SECTION_NAME.money,
    ...toned(x.waiting.money, own),
    headline: budget > 0 ? `Budget ${dollars(budget)} · spent ${dollars(spent)}` : "No budget yet",
    lines,
    bar: budget > 0 ? Math.max(0, Math.min(100, Math.round((spent / budget) * 100))) : null,
  };
}

const MAKERS: Record<WorkSection, (x: TileInput) => Tile> = {
  stages: stagesTile,
  schedule: scheduleTile,
  client: clientTile,
  site: siteTile,
  buying: buyingTile,
  money: moneyTile,
};

/** One tile for every section on the page, in the page's order — no line said twice on a tile (the first thing to do is
 *  often the section's own next step). */
export function controlTiles(x: TileInput): Tile[] {
  return SECTION_ORDER.filter((id): id is WorkSection => id !== "control" && x.present.includes(id)).map((id) => {
    const t = MAKERS[id](x);
    const said = new Set([t.headline, t.todo].filter(Boolean).map((v) => v!.toLowerCase()));
    return { ...t, lines: t.lines.filter((l) => !said.has(l.toLowerCase())) };
  });
}
