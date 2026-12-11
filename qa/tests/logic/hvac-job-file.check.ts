// Synthetic check of the HVAC job file's words — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-job-file.check.ts
// The job file (lib/hvac/jobFile) says where a job stands in six steps and offers one thing to do now. The step is
// the job board's own, so the file and the home's list agree. A payment button shows only while something is
// owed, a payment link only when the customer can be reached, and nothing here marks money as received.
import { FILE_STEPS, PARTS_STEP, fileSteps, stepIndex, unitLine, whatNow, type FileFacts, type NextAct, type PartsFact } from "../../../src/lib/hvac/jobFile";
import type { JobStep } from "../../../src/lib/hvac/jobBoard";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};

const facts = (over: Partial<FileFacts> = {}): FileFacts => ({ sentOn: "Dec 9", viewedOn: null, acceptedOn: "Dec 10", scheduledOn: "Dec 12", contract: "$394.00", collected: "$0.00", left: "$394.00", canReach: true, hasCustomer: true, install: false, ...over });
const acts = (step: JobStep, left = 0, f: Partial<FileFacts> = {}) => whatNow({ step, left }, facts(f)).acts;
const does = (a: NextAct[]) => a.filter((x): x is Extract<NextAct, { kind: "do" }> => x.kind === "do").map((x) => x.what);
const links = (a: NextAct[]) => a.filter((x): x is Extract<NextAct, { kind: "link" }> => x.kind === "link").map((x) => x.to);
const ALL: JobStep[] = ["estimate", "proposal", "sent", "sold", "scheduled", "done", "paid", "lost"];

// ── the six steps ──
ok("six steps, in the order the work goes", FILE_STEPS.join(" > ") === "Estimate > Proposal > Customer's yes > Work > Payment > Paid");
ok("a new estimate: step 1 in hand, nothing done", fileSteps("estimate").map((s) => s.state).join(",") === "now,next,next,next,next,next");
ok("a proposal not sent: step 2 in hand", fileSteps("proposal").map((s) => s.state).join(",") === "done,now,next,next,next,next");
ok("sent: waiting on the customer's yes", fileSteps("sent").map((s) => s.state).join(",") === "done,done,now,next,next,next");
ok("accepted, with or without a day: the work is in hand", fileSteps("sold").map((s) => s.state).join(",") === "done,done,done,now,next,next" && fileSteps("scheduled").join() === fileSteps("scheduled").join() && stepIndex("scheduled") === stepIndex("sold"));
ok("work done: the payment is in hand", fileSteps("done").map((s) => s.state).join(",") === "done,done,done,done,now,next");
ok("paid: all six are done, none in hand", fileSteps("paid").every((s) => s.state === "done"));
ok("closed, not sold: it stops at the customer's yes, the rest struck out", fileSteps("lost").map((s) => s.state).join(",") === "done,done,off,off,off,off");
ok("never two steps in hand", ALL.every((s) => fileSteps(s).filter((x) => x.state === "now").length <= 1));

// ── what now ──
ok("every step has a title, words and at least one thing to press", ALL.every((s) => { const w = whatNow({ step: s, left: 0 }, facts()); return w.title.length > 3 && w.words.length > 10 && w.acts.length >= 1; }));
ok("at most one main button per step", ALL.every((s) => [0, 394].every((left) => acts(s, left).filter((a) => a.primary).length <= 1)));
ok("an estimate: open the estimate, nothing to mark", links(acts("estimate")).join() === "estimate" && does(acts("estimate")).length === 0);
ok("a proposal not sent: open it to send, or mark the yes", links(acts("proposal")).join() === "proposal" && does(acts("proposal")).join() === "accept");
ok("…with no customer on it, the words say to add one", /no customer/.test(whatNow({ step: "proposal", left: 0 }, facts({ hasCustomer: false })).words));
ok("sent: the yes is the main button", acts("sent")[0].kind === "do" && does(acts("sent")).join() === "accept" && acts("sent")[0].primary === true);
ok("…and says whether it was opened", /not opened yet/.test(whatNow({ step: "sent", left: 0 }, facts()).words) && /opened Dec 10/.test(whatNow({ step: "sent", left: 0 }, facts({ viewedOn: "Dec 10" })).words));
ok("accepted: set the day here, or say the work is done", does(acts("sold", 394)).slice(0, 2).join() === "day,workDone" && acts("sold", 394)[0].primary === true && links(acts("sold", 394)).length === 0, JSON.stringify(acts("sold", 394)));
ok("scheduled: 'the work is done' is the main button, and it says the day", acts("scheduled", 394)[0].primary === true && does(acts("scheduled", 394))[0] === "workDone" && /Dec 12/.test(whatNow({ step: "scheduled", left: 394 }, facts()).words));
ok("…and the day can be changed here, or on the calendar", does(acts("scheduled", 394)).includes("day") && links(acts("scheduled", 394)).join() === "calendar");
ok("work done: the words say what is still to collect", /\$394\.00 of \$394\.00 is still to collect/.test(whatNow({ step: "done", left: 394 }, facts()).words));

// ── the money buttons ──
ok("a payment can be recorded as soon as the customer said yes (a deposit)", (["sold", "scheduled", "done"] as JobStep[]).every((s) => does(acts(s, 394)).includes("payment")));
ok("…never before the yes", (["estimate", "proposal", "sent"] as JobStep[]).every((s) => !does(acts(s, 394)).includes("payment") && !does(acts(s, 394)).includes("payLink")));
ok("…and not when nothing is owed", (["sold", "scheduled", "done", "paid", "lost"] as JobStep[]).every((s) => !does(acts(s, 0)).includes("payment") && !does(acts(s, 0)).includes("payLink")));
ok("the payment link shows only when the customer can be reached", does(acts("done", 394)).includes("payLink") && !does(acts("done", 394, { canReach: false })).includes("payLink"));
ok("work done with money owed: recording it is the main button", acts("done", 394)[0].primary === true && does(acts("done", 394))[0] === "payment");
ok("paid: nothing to mark, a plan to offer", does(acts("paid")).length === 0 && links(acts("paid")).includes("plans") && /Nothing is owed/.test(whatNow({ step: "paid", left: 0 }, facts({ collected: "$394.00" })).words));
ok("no step offers a button that marks money received without asking", ALL.every((s) => [false, true].every((install) => does(acts(s, 394, { install })).every((w) => ["accept", "workDone", "payment", "payLink", "day", "closeout"].includes(w)))));

// ── a job that puts equipment in finishes with the closeout ──
const inst = { install: true };
ok("an install, accepted: set the install day first, the closeout beside it", does(acts("sold", 394, inst)).slice(0, 2).join() === "day,closeout" && acts("sold", 394, inst)[0].primary === true && /Set the install day/.test(whatNow({ step: "sold", left: 394 }, facts(inst)).title));
ok("…it is never finished with a bare 'the work is done'", (["sold", "scheduled", "done", "paid"] as JobStep[]).every((s) => !does(acts(s, 394, inst)).includes("workDone")));
ok("an install on the calendar: the closeout is the main button", does(acts("scheduled", 394, inst))[0] === "closeout" && acts("scheduled", 394, inst)[0].primary === true && does(acts("scheduled", 394, inst)).includes("day") && /serial number, the warranty and the checks/.test(whatNow({ step: "scheduled", left: 394 }, facts(inst)).words));
ok("an install marked done elsewhere still offers its closeout, and says why", does(acts("done", 394, inst)).includes("closeout") && does(acts("paid", 0, inst)).join() === "closeout" && /not closed out yet/.test(whatNow({ step: "done", left: 394 }, facts(inst)).words) && /not closed out yet/.test(whatNow({ step: "paid", left: 0 }, facts(inst)).words));
ok("…once closed out, nothing about it is left", !does(acts("done", 394)).includes("closeout") && !/closed out/.test(whatNow({ step: "paid", left: 0 }, facts()).words));
ok("a repair never offers a closeout", ALL.every((s) => !does(acts(s, 394)).includes("closeout")));
ok("no closeout before the customer's yes", (["estimate", "proposal", "sent", "lost"] as JobStep[]).every((s) => !does(acts(s, 394, inst)).includes("closeout") && !does(acts(s, 394, inst)).includes("day")));
ok("still one main button at most, install or not", ALL.every((s) => [0, 394].every((left) => acts(s, left, inst).filter((a) => a.primary).length <= 1)));

// ── the unit on one line ──
const label = (k: string) => ({ "split-ac-furnace": "AC + gas furnace" } as Record<string, string>)[k] ?? k;
ok("a full plate reads on one line", unitLine({ kind: "split-ac-furnace", brand: "Trane", model: "4TTR6036", serial: "1234ABC", tons: 3, yearMade: 2011 }, label) === "AC + gas furnace · Trane 4TTR6036 · serial 1234ABC · 3 ton · 2011");
ok("only what is known is said", unitLine({ kind: "split-ac-furnace" }, label) === "AC + gas furnace" && unitLine({ kind: "none", brand: " ", model: "" }, label) === null && unitLine(null, label) === null);
ok("a year from before plates were read is left out", unitLine({ kind: "split-ac-furnace", yearMade: 0, tons: 0 }, label) === "AC + gas furnace");

// ── parts (piece 2): a seventh step when the stock list knows the job's parts, and what the card says ──
{
  const waiting: PartsFact = { state: "waiting", toGet: 1, onOrder: 1, words: "1 to get · 1 on order" };
  const onOrder: PartsFact = { state: "waiting", toGet: 0, onOrder: 2, words: "2 on order" };
  const ready: PartsFact = { state: "ready", toGet: 0, onOrder: 0, words: "" };
  const taken: PartsFact = { state: "taken", toGet: 0, onOrder: 0, words: "" };
  const states = (step: JobStep, p: PartsFact) => fileSteps(step, p).map((s) => s.state).join(",");
  ok("nothing to say about parts: six steps, as before", ALL.every((s) => fileSteps(s, null).length === 6 && JSON.stringify(fileSteps(s, null)) === JSON.stringify(fileSteps(s))));
  ok("the stock list knows the parts: seven steps, Parts between the yes and the work", fileSteps("sold", ready).map((s) => s.label).join(" > ") === "Estimate > Proposal > Customer's yes > Parts > Work > Payment > Paid" && PARTS_STEP === "Parts");
  ok("before the yes Parts is ahead like the rest", states("estimate", waiting) === "now,next,next,next,next,next,next" && states("proposal", waiting) === "done,now,next,next,next,next,next" && states("sent", ready) === "done,done,now,next,next,next,next");
  ok("after the yes, waiting for a part: Parts is in hand and the work comes next", states("sold", waiting) === "done,done,done,now,next,next,next" && states("scheduled", waiting) === "done,done,done,now,next,next,next");
  ok("…on the shelf, or taken: Parts is done and the work is in hand", states("sold", ready) === "done,done,done,done,now,next,next" && states("scheduled", taken) === "done,done,done,done,now,next,next");
  ok("the work done: Parts is done whatever the shelf says — a finished job waits for nothing", states("done", waiting) === "done,done,done,done,done,now,next" && fileSteps("paid", waiting).every((s) => s.state === "done"));
  ok("a job that closed unsold: Parts is struck out with the rest", states("lost", waiting) === "done,done,off,off,off,off,off");
  ok("only one step is ever in hand", ALL.every((s) => [null, waiting, ready, taken].every((p) => fileSteps(s, p).filter((x) => x.state === "now").length <= 1)));

  const sold = whatNow({ step: "sold", left: 394 }, facts({ parts: waiting }));
  ok("sold and something to get: 'Get the parts', the missing parts said, the first button goes to them", sold.title === "Get the parts" && /waits for parts: 1 to get · 1 on order\./.test(sold.words) && /Order what is missing on the Parts card/.test(sold.words) && does(sold.acts)[0] === "parts" && sold.acts[0].primary === true);
  ok("…the day can still be set, and the money still taken", does(sold.acts).join(",") === "parts,day,workDone,payment,payLink" && sold.acts.filter((x) => x.primary).length === 1);
  const install = whatNow({ step: "sold", left: 0 }, facts({ parts: waiting, install: true }));
  ok("…an install offers its install day and its closeout", does(install.acts).join(",") === "parts,day,closeout" && install.acts[1].label === "Set the install day");
  const wait = whatNow({ step: "sold", left: 0 }, facts({ parts: onOrder }));
  ok("sold and everything missing is on order: 'Waiting for the parts', mark what arrives", wait.title === "Waiting for the parts" && /waits for parts: 2 on order\. Mark what arrives on the Parts card/.test(wait.words));
  const shelf = whatNow({ step: "sold", left: 0 }, facts({ parts: ready }));
  ok("sold and the parts are on the shelf: the day is the thing to do, and the card says the parts are in", shelf.title === "Do the work" && /The parts are on the shelf\./.test(shelf.words) && does(shelf.acts)[0] === "day" && !does(shelf.acts).includes("parts"));
  const riding = whatNow({ step: "sold", left: 0 }, facts({ parts: { ...ready, onTruck: true } }));
  ok("…a truck carries one of them: 'on hand', not 'on the shelf' — and the steps are the same", /The parts are on hand\./.test(riding.words) && !/on the shelf/.test(riding.words) && riding.title === shelf.title && states("sold", { ...ready, onTruck: true }) === states("sold", ready));
  ok("…taken, or nothing to say: no word about parts", !/parts/i.test(whatNow({ step: "sold", left: 0 }, facts({ parts: taken })).words) && !/parts/i.test(whatNow({ step: "sold", left: 0 }, facts()).words));
  const sched = whatNow({ step: "scheduled", left: 0 }, facts({ parts: waiting }));
  ok("on the calendar and still short: the day stands, the card says what is missing, and offers the parts", sched.title === "The work is on the calendar" && /Set for Dec 12\. Parts are still missing: 1 to get · 1 on order\./.test(sched.words) && does(sched.acts).join(",") === "workDone,parts,day" && sched.acts[0].primary === true && !sched.acts[1].primary);
  ok("…on the calendar with the parts in: as before", JSON.stringify(whatNow({ step: "scheduled", left: 0 }, facts({ parts: ready }))) === JSON.stringify(whatNow({ step: "scheduled", left: 0 }, facts())));
  ok("parts change nothing once the work is done", (["done", "paid", "lost", "estimate", "proposal", "sent"] as JobStep[]).every((s) => JSON.stringify(whatNow({ step: s, left: 10 }, facts({ parts: waiting }))) === JSON.stringify(whatNow({ step: s, left: 10 }, facts({ parts: null })))));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
