// Projects after the usability audit's brief 04 (2026-11-30; owner: "Start brief 04"). What is happening on site, what
// is mine to decide, and where the finish line stands:
//   CON-005 — a build with Site Prep and Footings both under way named Site Prep alone; Footings 2/2 ticked was not
//             said as the decision it is (close the stage, unless its inspection still holds it).
//   CON-006 — a remodel in demolition, and one with no stages, were told "final inspection next": the closeout's first
//             open step read as the crew's next move. lib/projectFinish finishReadiness says ready / working / unknown.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit04-projects.check.ts
import { overviewOf, stagesNowWords, type OverviewInput } from "../../../src/lib/projectOverview/shared";
import { atFinishLine, finishFlags, finishReadiness, finishSteps, type FinishRead } from "../../../src/lib/projectFinish/shared";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}

const TODAY = "2026-11-30";
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tasks = (done: number, total: number) => Array.from({ length: total }, (_, i) => ({ title: `Task ${i + 1}`, done: i < done }));
const stage = (id: string, name: string, status: string, extra: object = {}) => ({ id, name, status, startsAt: null, endsAt: null, doneAt: status === "DONE" ? `${day(-5)}T12:00:00.000Z` : null, ...extra });
function base(over: Partial<OverviewInput> = {}): OverviewInput {
  return {
    today: TODAY,
    project: { id: "p1", kind: "NEW_BUILD", status: "ACTIVE", endsAt: null, clientName: "Sam Ortiz", clientPhone: null, clientEmail: null, budget: 0 },
    stages: [],
    done: null,
    phases: null,
    field: null,
    timeline: null,
    buying: null,
    selections: null,
    subs: null,
    invoices: null,
    money: null,
    payments: [],
    draws: null,
    share: null,
    finish: [],
    jobs: [],
    collected: 0,
    owed: 0,
    subsHref: "/dashboard/projects/p1/subs",
    ...over,
  };
}

console.log("── CON-005: what is happening on site");
{
  const build = [stage("s1", "Site Prep", "ACTIVE", { tasks: tasks(1, 3) }), stage("s2", "Footings", "ACTIVE", { tasks: tasks(2, 2) }), stage("s3", "Foundation and Slab", "PLANNED", { tasks: tasks(0, 4) }), stage("s4", "Framing", "PLANNED")];
  const words = stagesNowWords(build);
  check("two stages under way are both named, each with its ticked tasks", words[0] === "Site Prep 1/3 and Footings 2/2 under way", words);
  check("…and the next planned stage on its own", words[1] === "next: Foundation and Slab", words);
  const o = overviewOf(base({ stages: build, done: 20 }));
  check("the Overview's line says both, then what is next", o.sub.startsWith("Site Prep 1/3 and Footings 2/2 under way · next: Foundation and Slab · 20% done"), o.sub);
  const three = stagesNowWords([stage("a", "Plumbing", "ACTIVE"), stage("b", "Electrical", "ACTIVE"), stage("c", "HVAC", "ACTIVE")]);
  check("three under way read as a list", three[0] === "Plumbing, Electrical and HVAC under way" && three.length === 1, three);
  const none = stagesNowWords([stage("a", "Demo", "DONE"), stage("b", "Rough-in", "PLANNED")]);
  check("nothing under way: only what is next", none.length === 1 && none[0] === "next: Rough-in", none);
  check("no stages: nothing said about stages", stagesNowWords([]).length === 0);

  const ticked = o.doNow.find((x) => x.key === "ticked:s2");
  check("Footings with every task ticked is a decision in Do now", !!ticked && ticked.text === "Footings: all 2 tasks ticked" && ticked.tone === "amber", ticked);
  check("…its buttons: open the stage, or mark it done — the explicit close stays the office's", ticked?.act?.t === "go" && ticked.act.card === "stages" && ticked.alt?.t === "stage-done" && ticked.alt.stageId === "s2", ticked);
  check("…Site Prep 1/3 is not a decision yet", !o.doNow.some((x) => x.key === "ticked:s1"));
  check("…the Operator's step for it plans the close (read back for a yes)", !!ticked?.op && "tool" in ticked.op && ticked.op.tool === "set_stage" && (ticked.op.args as { status: string }).status === "DONE", ticked?.op);
  check("…and the stage itself is untouched (still under way)", build[1].status === "ACTIVE");
  const held = overviewOf(base({ stages: [stage("s2", "Footings", "ACTIVE", { tasks: tasks(2, 2), gates: [{ id: "g1", name: "Footing inspection", result: "PENDING", date: day(2) }] })] }));
  const h = held.doNow.find((x) => x.key === "ticked:s2");
  check("an inspection still holding the stage: said, and no Mark it done", !!h && /Waits on Footing inspection/.test(h.why ?? "") && h.alt === null, h);
  check("…and the Operator only asks what holds it up", !!h?.op && "ask" in h.op && /holding up Footings/.test(h.op.ask), h?.op);
  const late = overviewOf(base({ stages: [stage("s2", "Footings", "ACTIVE", { tasks: tasks(2, 2), endsAt: day(-2) })] }));
  check("a late stage with every task ticked is said once (the late row)", late.doNow.filter((x) => x.key.endsWith(":s2")).length === 1 && !!late.doNow.find((x) => x.key === "late:s2"), late.doNow.map((x) => x.key));

  const quote = { id: "q1", status: "QUOTED", contractorId: "c1", contractorName: "Rock Footings LLC", amount: 8200, dueBy: null, stageName: "Footings", askedAt: `${day(-4)}T12:00:00Z`, sentAt: null, viewedAt: null, quotedAt: `${day(-1)}T12:00:00Z`, awardedAt: null, declinedAt: null, declineReason: null, invoicedAt: null, invoiceAmount: null, paidAt: null, contractorPhone: null, contractorEmail: null, contractorTrade: "Concrete", versions: [] };
  const withQuote = overviewOf(base({ stages: build, subs: { quotes: [quote] } as never }));
  const q = withQuote.doNow.find((x) => x.key === "quotes-in");
  check("a quote in is a decision with its stage beside it — and changes no stage", !!q && q.why === "For Footings" && withQuote.sub.startsWith("Site Prep 1/3 and Footings 2/2 under way"), q);
  const inv = { id: "i1", status: "APPROVED", contractorName: "Rock Footings LLC", amount: 8200, left: 8200, dueAt: null, stageName: "Footings", flags: [] };
  const withPay = overviewOf(base({ stages: build, invoices: { invoices: [inv], payments: [] } as never }));
  const pay = withPay.doNow.find((x) => x.key === "sub-pay:i1");
  check("a payment due names the stage it pays for", pay?.why === "For Footings · Approved, not paid", pay);
}

console.log("── CON-006: the finish line says when it is next");
{
  const fin = (over: Partial<FinishRead> = {}): FinishRead => ({
    status: "ACTIVE",
    stageCount: 0,
    stagesDone: true,
    jobsOpen: 0,
    jobsTotal: 0,
    punch: { open: 0, total: 0, withPhoto: 0 },
    finalInspection: null,
    signedOffAt: null,
    signedOffBy: null,
    payment: { proposals: 1, billed: 0, paid: 0, owed: 5000 },
    review: null,
    clientEmail: null,
    warrantyUntil: null,
    finishedAt: null,
    kind: "REMODEL",
    ...over,
  });
  const demo = fin({ stageCount: 6, stagesDone: false, onSite: [{ name: "Demolition", done: 1, total: 4 }] });
  check("a remodel in demolition is working, not at the finish line", finishReadiness(demo) === "working" && !atFinishLine(demo));
  check("…so Do now gets no \"final inspection next\"", finishFlags(demo).length === 0, finishFlags(demo));
  const empty = fin();
  check("a remodel with no stages and no jobs: readiness unknown, not at the finish line", finishReadiness(empty) === "unknown" && !atFinishLine(empty));
  check("…no \"Finish line: … next\" in Do now (the checklist stays on the card for planning)", finishFlags(empty).length === 0 && finishSteps(empty).length === 7, finishFlags(empty));
  const allDone = fin({ stageCount: 6, stagesDone: true });
  check("every stage done: ready — the closeout's first open step IS next", finishReadiness(allDone) === "ready" && finishFlags(allDone)[0]?.text === "Finish line: final inspection next, 5 more", finishFlags(allDone));
  check("no stages, every job closed: ready", finishReadiness(fin({ jobsTotal: 2, jobsOpen: 0 })) === "ready");
  check("no stages, a job still open: working", finishReadiness(fin({ jobsTotal: 2, jobsOpen: 1 })) === "working");
  check("an older reader without the job total keeps the old rule", finishReadiness(fin({ jobsTotal: undefined })) === "ready");
  check("a finished project is finished", finishReadiness(fin({ status: "COMPLETED", stageCount: 6, stagesDone: true })) === "finished");
  const punch = fin({ stageCount: 6, stagesDone: false, punch: { open: 2, total: 2, withPhoto: 0 } });
  check("open punch items are still said while the work goes on", finishFlags(punch).map((f) => f.kind).join() === "punch");
  const o = overviewOf(base({ finish: finishFlags(allDone) }));
  const row = o.doNow.find((x) => x.key === "finish:finish");
  check("the Overview's finish row says where it opens: the closeout", row?.act?.t === "go" && row.act.card === "finish" && row.act.label === "Open the closeout", row);
  const p = overviewOf(base({ finish: finishFlags(punch) })).doNow.find((x) => x.key === "finish:punch");
  check("…and a punch row opens the punch list", p?.act?.t === "go" && p.act.label === "Open the punch list", p);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
