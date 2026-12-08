// The Business Advisor, stage 3 (owner, 2026-11-23: the prompt "JobFlex AI Business Advisor" — goal selection, and
// "prefill … existing JobFlex data without forcing redundant questions"; lib/advisor/focus, known, server): what the
// owner wants help with first, what JobFlex already holds about the company — counted, labelled, never changed — and
// whether there is enough history to start from the records.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-focus.check.ts
import fs from "node:fs";
import path from "node:path";
import { ADVISOR_GOALS, ALSO_MAX, CHECKUP_GOAL, HISTORY_MAX, LATER_GOAL, applyFocus, cleanFocus, emptyFocus, goalName, isGoalId, type FocusRecord } from "../../../src/lib/advisor/focus";
import { ASK_YOU, ESTABLISHED_MIN, asOfLabel, dataState, knownFacts, knownTiles, placeOf, type KnownRaw } from "../../../src/lib/advisor/known";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const NOW = "2026-11-23T22:00:00.000Z";
const LATER = "2026-11-30T16:30:00.000Z";

const raw = (over: Partial<KnownRaw["counts"]> = {}, company: Partial<KnownRaw["company"]> = {}): KnownRaw => ({
  asOf: NOW,
  company: { name: "Harbor Roofing", address: "4120 Harbor View Dr, Everett, WA 98201", timezone: "America/Los_Angeles", trades: ["Roofing", "Other"], otherTrade: "Gutters", serviceRadiusMiles: 40, createdAt: "2026-03-02T10:00:00.000Z", ...company },
  team: { members: 4, office: 2, field: 2, workers: 5 },
  counts: { clients: 0, leads: 0, proposals: 0, proposalsSent: 0, proposalsAccepted: 0, jobs: 0, projects: 0, invoices: 0, paymentsReceived: 0, ...over },
});

function begin(primary: string, also: string[] = []): FocusRecord {
  const r = applyFocus(emptyFocus(), { primary, also }, "Dana", NOW);
  if (!r.ok) throw new Error(r.error);
  return r.record;
}

function main() {
  // ── the choices ──────────────────────────────────────────────────────────────
  {
    eq(ADVISOR_GOALS.map((g) => g.name), ["Understand my business", "Increase my profit", "Get more customers", "Scale my business", "Improve operations"], "the prompt's five, in its order");
    eq(new Set(ADVISOR_GOALS.map((g) => g.id)).size, 5, "no goal twice");
    ok(ADVISOR_GOALS.every((g) => g.line.length > 10), "each says in plain words what it is about");
    eq([LATER_GOAL.name, isGoalId(LATER_GOAL.id)], ["Protect my projects", false], "Protect my projects is shown and can never be a choice");
    eq(CHECKUP_GOAL, "understand", "“Not sure?” starts with the business checkup");
    eq(goalName("scale"), "Scale my business", "a goal's name");
    eq(goalName(null), "", "no goal, no name");
  }

  // ── choosing ─────────────────────────────────────────────────────────────────
  {
    const a = applyFocus(emptyFocus(), { primary: "profit" }, "Dana", NOW);
    ok(a.ok && a.changed && a.record.primary === "profit" && a.record.also.length === 0 && a.record.setAt === NOW && a.record.by === "Dana" && a.record.history.length === 0, "one goal is enough; who and when are kept");
    eq(applyFocus(emptyFocus(), { primary: "" }, "Dana", NOW), { ok: false, error: "Pick what you want help with first." }, "a first choice is required");
    eq(applyFocus(emptyFocus(), { primary: "world-peace" }, "Dana", NOW).ok, false, "a goal that is not one of the five is refused");
    ok(/comes later/.test((applyFocus(emptyFocus(), { primary: "projects" }, "Dana", NOW) as { error: string }).error), "Protect my projects as the first choice: 'comes later'");
    ok(/comes later/.test((applyFocus(emptyFocus(), { primary: "profit", also: ["projects"] }, "Dana", NOW) as { error: string }).error), "…and as an extra one too");
    eq(applyFocus(emptyFocus(), { primary: "profit", also: "scale" as never }, "Dana", NOW).ok, false, "the extras must be a list");
    const three = applyFocus(emptyFocus(), { primary: "profit", also: ["scale", "customers", "operations"] }, "Dana", NOW);
    ok(!three.ok && /up to 2 more/.test(three.ok ? "" : three.error), `more than ${ALSO_MAX} extras is refused, not silently cut`);
    const dup = applyFocus(emptyFocus(), { primary: "profit", also: ["scale", "scale", "profit"] }, "Dana", NOW);
    ok(dup.ok && JSON.stringify(dup.record.also) === '["scale"]', "the first choice and repeats are dropped from the extras");
    const kept = applyFocus(emptyFocus(), { primary: "profit", also: ["scale", "customers"] }, "Dana", NOW);
    ok(kept.ok && JSON.stringify(kept.record.also) === '["scale","customers"]', "the extras keep the order they were picked in");
  }

  // ── changing: the history is kept ────────────────────────────────────────────
  {
    const first = begin("profit", ["scale"]);
    const same = applyFocus(first, { primary: "profit", also: ["scale"] }, "Lee", LATER);
    ok(same.ok && !same.changed && same.record === first, "the same choice again changes nothing (no second history row, no new date)");
    const next = applyFocus(first, { primary: "customers", also: ["profit"] }, "Lee", LATER);
    ok(next.ok && next.changed && next.record.primary === "customers" && next.record.setAt === LATER && next.record.by === "Lee", "a new choice takes its own date and name");
    if (next.ok) eq(next.record.history, [{ at: NOW, by: "Dana", primary: "profit", also: ["scale"] }], "the choice before it is kept, with its own date and name");
    const reorder = applyFocus(begin("profit", ["scale", "customers"]), { primary: "profit", also: ["customers", "scale"] }, "Lee", LATER);
    ok(reorder.ok && reorder.changed, "reordering the extras is a change");
    let r = first;
    for (let i = 0; i < HISTORY_MAX + 8; i++) {
      const x = applyFocus(r, { primary: i % 2 ? "profit" : "scale" }, "Dana", new Date(Date.parse(NOW) + (i + 1) * 60_000).toISOString());
      if (!x.ok) throw new Error(x.error);
      r = x.record;
    }
    eq(r.history.length, HISTORY_MAX, `the history keeps the newest ${HISTORY_MAX}`);
    ok(r.history[0].at > r.history[1].at, "newest first");
  }

  // ── what is kept is read back tolerantly ─────────────────────────────────────
  {
    eq(cleanFocus(null), emptyFocus(), "nothing kept: no focus");
    eq(cleanFocus("profit"), emptyFocus(), "rubbish: no focus");
    const dirty = cleanFocus({ v: 7, primary: "scale", also: ["scale", "profit", "projects", "customers", "operations"], setAt: "never", by: 42, history: [{ at: NOW, primary: "profit", also: ["profit", "scale"] }, { at: "x", primary: "profit" }, { at: NOW, primary: "projects" }, null], extra: "<b>" });
    eq([dirty.v, dirty.primary, dirty.also, dirty.setAt, dirty.by], [1, "scale", ["profit", "customers"], null, null], "extras: no repeats of the first, no 'later' goal, at most two; bad date and name dropped");
    eq(dirty.history, [{ at: NOW, by: null, primary: "profit", also: ["scale"] }], "history rows without a real goal or date are dropped");
    eq(cleanFocus({ primary: "projects", also: ["profit"] }), emptyFocus(), "a first choice that is not a goal is no focus at all (its extras go with it)");
    const round = begin("operations", ["profit"]);
    eq(cleanFocus(JSON.parse(JSON.stringify(round))), round, "a saved focus reads back as it was");
  }

  // ── what JobFlex already knows ───────────────────────────────────────────────
  {
    const facts = knownFacts(raw({ clients: 12, leads: 30, proposals: 18, proposalsSent: 14, proposalsAccepted: 6, jobs: 5, projects: 1, invoices: 7, paymentsReceived: 9 }));
    const by = Object.fromEntries(facts.map((f) => [f.id, f]));
    eq(facts.map((f) => f.group).filter((g, i, a) => a.indexOf(g) === i), ["Company", "Team", "Records in JobFlex"], "three groups, in order");
    eq(by.trades.value, "Roofing, Gutters", "the trades as the company set them: the named 'other' trade in place of the word Other");
    eq(by.radius.value, "40 miles", "the service radius");
    eq(by.since.value, "Mar 2026", "on JobFlex since");
    eq(by.members.value, "4 in all: 2 in the office, 2 in the field", "the team by where they work");
    eq(by.proposals.value, "18 made, 14 sent, 6 accepted", "proposals: made, sent and accepted are three numbers, never one");
    eq(by.jobs.value, "5 jobs, 1 project", "singular and plural");
    eq(by.money.value, "7 invoices, 9 payments received", "invoices and payments are counted apart");
    ok(facts.every((f) => f.where.length > 2), "every fact says where in JobFlex it comes from");
    ok(facts.every((f) => f.recorded), "all of these are recorded");
    ok(!facts.some((f) => /\$/.test(f.value)), "no amount of money at this stage");
    // What is not set is said so — never guessed, never hidden.
    const bare = knownFacts(raw({}, { address: "  ", trades: [], otherTrade: null, serviceRadiusMiles: 0, createdAt: null }));
    const bb = Object.fromEntries(bare.map((f) => [f.id, f]));
    for (const id of ["trades", "address", "radius", "since"]) eq([bb[id].value, bb[id].recorded], ["Not set in JobFlex", false], `${id} missing: "Not set in JobFlex"`);
    eq(bb.clients.value, "0", "a count of zero is a recorded zero, not 'not set'");
    eq(knownFacts(raw({}, { trades: ["Other"], otherTrade: " " }))[1].value, "Other", "'Other' with no name stays Other");
    eq(knownTiles(raw({ proposalsSent: 14, proposalsAccepted: 6, paymentsReceived: 9 })).map((t) => `${t.label}:${t.value}:${t.note}`), ["Team:4:people with a sign-in", "Proposals sent:14:6 accepted", "Payments:9:received, all time"], "three figures: counts of records, nothing judged");
    eq(knownTiles({ ...raw(), team: { members: 1, office: 1, field: 0, workers: 0 } })[0].note, "person with a sign-in", "one person is a person");
    eq(ASK_YOU.length, 4, "four things JobFlex has no place for");
    ok(ASK_YOU.some((l) => /crews/i.test(l)), "crews are asked, never read off the worker count");
  }

  // ── the place and the time ───────────────────────────────────────────────────
  {
    eq(placeOf("4120 Harbor View Dr, Everett, WA 98201"), "Everett, WA", "city and state off a full address");
    eq(placeOf("77 River Rd, Bend, OR 97701-1234, USA"), "Bend, OR", "ZIP+4 and the country do not hide them");
    eq(placeOf("12 Main St, Boise, ID"), "Boise, ID", "no ZIP");
    eq(placeOf("somewhere near the lake"), null, "loose words are not read as a place");
    eq(placeOf(null), null, "no address, no place");
    eq(asOfLabel(raw()), "Nov 23, 2:00 PM PST", "the time the records were read, on the company's clock");
    eq(asOfLabel(raw({}, { timezone: null })), "Nov 23, 10:00 PM UTC", "no zone: UTC, said so");
    eq(asOfLabel(raw({}, { timezone: "Mars/Olympus" })), "Nov 23, 10:00 PM UTC", "a zone that is not one: UTC, never an error");
  }

  // ── new, some history, or established ────────────────────────────────────────
  {
    const fresh = dataState(raw());
    eq([fresh.kind, fresh.headline], ["new", "New to JobFlex"], "nothing recorded: new");
    ok(/will not pretend to have reviewed records that are not there/.test(fresh.line), "and it says it will not pretend");
    const some = dataState(raw({ leads: 3, proposals: 4, proposalsSent: 2, paymentsReceived: 1 }));
    eq(some.kind, "some", "a little: some history");
    ok(/2 sent proposals and 1 received payment\b/.test(some.line) && some.line.includes(`${ESTABLISHED_MIN.proposalsSent} and ${ESTABLISHED_MIN.paymentsReceived}`), "it says what there is and what it looks for");
    eq(dataState(raw({ leads: 1 })).kind, "some", "one lead is not 'new'");
    eq(dataState(raw({ proposalsSent: ESTABLISHED_MIN.proposalsSent, paymentsReceived: ESTABLISHED_MIN.paymentsReceived })).kind, "established", "at the rule: established");
    eq(dataState(raw({ proposalsSent: ESTABLISHED_MIN.proposalsSent - 1, paymentsReceived: 99 })).kind, "some", "one proposal short: not yet");
    eq(dataState(raw({ proposalsSent: 99, paymentsReceived: ESTABLISHED_MIN.paymentsReceived - 1 })).kind, "some", "one payment short: not yet");
    for (const st of [fresh, some, dataState(raw({ proposalsSent: 40, paymentsReceived: 30 }))]) ok(!/profit|healthy|doing (well|badly)|score|%/i.test(`${st.headline} ${st.line}`), `"${st.headline}" judges nothing about the business`);
  }

  // ── the server side: the lock first, the company's id in every read, one row written ──
  {
    const action = read("src/actions/advisor.ts");
    const exported = [...action.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    ok(exported.includes("saveAdvisorFocus"), "the focus action");
    // Stage 20: accepting the pilot terms and leaving are the two actions that may run before the terms are accepted.
    for (const name of exported) ok((["acceptAdvisorPilot", "leaveAdvisorPilot"].includes(name) ? /^[^\n]*\n\s*const g = await gate\(false\);\n\s*if \(!g\.ok\) return g;/ : /^[^\n]*\n\s*const g = await gate\(\);\n\s*if \(!g\.ok\) return g;/).test(action.slice(action.indexOf(`export async function ${name}(`))), `${name} asks the gate before anything else`);
    eq((action.match(/await gate\(false\)/g) ?? []).length, 2, "only accepting the terms and leaving skip the terms — every other action needs them accepted");
    const body = action.slice(action.indexOf("export async function saveAdvisorFocus("));
    ok(/^[^\n]*\n\s*const g = await gate\(\);\n\s*if \(!g\.ok\) return g;/.test(body), "it asks the gate before anything else");
    const gate = action.slice(action.indexOf("async function gate("), action.indexOf("export async function acceptAdvisorPilot("));
    ok(gate.indexOf("isLimitedRole(") < gate.indexOf("readPilot(") && gate.indexOf("readPilot(") < gate.indexOf("db.user") && /if \(terms && !\(await readPilot\(ctx\.organizationId, ctx\.user\.id\)\)\) return \{ ok: false, error: PILOT_FIRST \};/.test(gate), "stage 20: then the pilot terms, accepted by this person in this company — before any read");
    ok(gate.indexOf("canUseAdvisor(ctx.user, ctx.organizationId)") > 0 && gate.indexOf("canUseAdvisor(") < gate.indexOf("isLimitedRole(") && gate.indexOf("canUseAdvisor(") < gate.indexOf("db.user"), "the lock is the first question, before the role and before any read");
    ok(/return \{ ok: false, error: "Not found\." \};/.test(gate), "everyone the lock refuses gets the same 'Not found.'");
    ok(/if \(next\.changed\) await writeFocus\(g\.org, next\.record\);/.test(body), "only a real change is written, for the company the session is in");
    const server = read("src/lib/advisor/server.ts");
    ok(/^import "server-only";/.test(server), "the reads are server-only");
    const reads = [...server.matchAll(/db\.(\w+)\.(findMany|findFirst|findUnique|count)\(\{ where: ([^\n]+)/g)];
    ok(reads.length >= 11, `every read is seen by this check (${reads.length})`);
    for (const m of reads) ok(m[1] === "syncState" ? /key: (focusKey|progressKey|growthKey|historyKey|followKey|weeklyKey|ratingsKey)\(org\)/.test(m[3]) : /^(by\b|\{ \.\.\.by\b|\{ id: org, deletedAt: null \})/.test(m[3]), `db.${m[1]}.${m[2]} is asked for this company only`);
    eq([...server.matchAll(/db\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => `${m[1]}.${m[2]}`), ["syncState.upsert", "syncState.upsert", "syncState.upsert", "syncState.upsert", "syncState.upsert", "syncState.upsert", "syncState.upsert"], "the seven writes are the Advisor's own rows: the focus, the growth target, the sums kept from past files, the owner's marks, the ratings (stage 20) and kept weeks (stage 17), and the ticks on Today");
    ok([...server.matchAll(/db\.syncState\.upsert\(\{ where: \{ key: (\w+)\(org\) \}/g)].map((m) => m[1]).join(",") === "focusKey,growthKey,historyKey,followKey,ratingsKey,weeklyKey,progressKey", "…keyed by the company: advisor:focus:<org>, advisor:growth:<org>, advisor:history:<org>, advisor:follow:<org>, advisor:ratings:<org>, advisor:weekly:<org> and advisor:progress:<org>");
    ok(/const followKey = \(org: string\) => `advisor:follow:\$\{org\}`;/.test(server) && /const weeklyKey = \(org: string\) => `advisor:weekly:\$\{org\}`;/.test(server), "stage 17's two rows carry the company in their key");
    ok(/const focusKey = \(org: string\) => `advisor:focus:\$\{org\}`;/.test(server), "the focus is kept per company");
    const code = server.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    ok(!/amount|subtotal|netAmount|billedAmount|taxTotal/i.test(code), "the company card reads counts only: every amount of money is the numbers' own file (numbersServer)");
    ok(!/getOpenAI|anthropic|openai/i.test(server + action + read("src/lib/advisor/focus.ts") + read("src/lib/advisor/known.ts")), "no model is asked anything");
    const page = read("src/app/dashboard/advisor/page.tsx");
    ok(page.indexOf("loadAdvisor(org") > 0 && page.indexOf("if (!open) notFound();") < page.indexOf("loadAdvisor(org"), "the page reads the company only after the lock said yes");
    const view = read("src/components/v3/advisor/advisor-page.tsx");
    ok(/data-advisor-asof/.test(view) && /Nothing was changed/.test(view), "the card says when it was read, and that nothing was changed");
    ok(/JobFlex-recorded/.test(view) && /Not set in JobFlex/.test(view) && /not checked accounting/.test(view), "the labels: JobFlex-recorded / not set, and 'recorded' is not 'checked accounting'");
    ok(!/toLocale(Date|Time)?String\(/.test(view), "the page formats no date itself (the server's label is shown as it is)");
  }

  console.log(fails ? `advisor-focus: ${fails} of ${n} FAILED` : `advisor-focus: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
