// Job completion and Buying & subs after the usability audit's brief 07 (2026-11-30; owner: "do it").
//   DEL-002 — the job's own Completed button said nothing of the review request the Jobs menu mentions: job-detail-data
//             completeWords says it beside the button, as the rule is (one request per job, emailed when there is an
//             email on file, else left on Reviews to send by hand).
//   UI-001  — Buying & subs led with "Nothing to order yet" under a "2 need you" badge: project-sections
//             buyingDecisions names what waits ("Payment to record · quote to compare").
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit07-completion-buying.check.ts
import { completeWords } from "../../../src/components/v3/job-detail-blueprint/job-detail-data";
import { buyingDecisions, waitingBySection } from "../../../src/components/v3/project-detail-blueprint/project-sections";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}

console.log("── DEL-002: what Completed also does");
{
  const withEmail = completeWords({ name: "Sam Ortiz", email: "sam@example.com" });
  check("with an email on file: says it emails the review request, to which address, once per job", withEmail === "Completed also emails Sam Ortiz a review request (sam@example.com) — once per job.", withEmail);
  const noEmail = completeWords({ name: "Sam Ortiz", email: null });
  check("no email on file: says the request waits on Reviews to send by hand", /no email on file, so it waits on Reviews for you to send/.test(noEmail) && /Once per job/.test(noEmail), noEmail);
  check("no client at all: \"the client\"", /for the client/.test(completeWords(null)));
  check("a blank email counts as none", /no email on file/.test(completeWords({ name: "A", email: "  " })));
}

console.log("── UI-001: Buying & subs leads with the decision");
{
  check("a payment to record and a quote to compare", buyingDecisions(["sub-pay:i1", "quotes-in"]) === "Payment to record · quote to compare");
  check("the same kind twice is said once", buyingDecisions(["sub-pay:i1", "sub-pay:i2"]) === "Payment to record");
  check("materials only: the materials work", buyingDecisions(["order:Framing"]) === "Materials to order");
  check("nothing waiting: no decision line (the quiet summary stays)", buyingDecisions([]) === null);
  check("more than three: the first three, then how many more", buyingDecisions(["sub-pay:a", "sub-inv:b", "quotes-in", "contract-send:c", "delivery:d"]) === "Payment to record · invoice to review · quote to compare · 2 more");
  const item = (key: string, href: string) => ({ key, tone: "amber" as const, text: key, why: null, act: { t: "open" as const, href, label: "Open" }, alt: null, rank: 1 });
  const w = waitingBySection({ doNow: [item("sub-pay:i1", "/dashboard/projects/p/subs?tab=invoices"), item("quotes-in", "/dashboard/projects/p/subs?tab=compare")] } as never);
  check("the card's waiting rows carry their kinds, so the headline is built from them", w.buying.n === 2 && buyingDecisions(w.buying.keys ?? []) === "Payment to record · quote to compare", w.buying);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
