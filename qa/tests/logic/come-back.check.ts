// A plan that ended comes back on the new plans (owner, 2026-11-20: "from old users if they cancel their subscription
// and later want to get back again should use new subscription plan like we have now") — the parts that need no
// database: which stored statuses are "the plan ended" (the Free plan: cancelled and run out, an ended trial, never
// paid) and which still HOLD a plan (active, trialing, a payment being retried — a cancellation only booked is still
// active); and the words a returning company reads over the plan builder — the plan it had, that everything is still
// there, that the plans have changed (only when it was on an older plan), and that it is billed from today.
// The rule with the database and the switch (lib/comeBack comeBackState), the redirects, the refused Classic checkout
// and the Checkout itself are walked in a browser on the stand (.cache/lawn-comeback-walk.ts).
//   npx tsx qa/tests/logic/come-back.check.ts
import { FREE_STATUSES, onFreePlan } from "../../../src/lib/freePlan";
import { comeBackWords } from "../../../src/lib/comeBackWords";
import { isToolsSlug } from "../../../src/lib/toolPlans/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};

console.log("── when a plan has ended");
check("cancelled and run out, an ended trial, the Free row: the plan has ended", ["CANCELED", "TRIAL_ENDED", "FREE"].every((status) => onFreePlan({ status })) && FREE_STATUSES.length === 3);
check("active, trialing, a payment being retried: the shop still holds its plan — it keeps it", ["ACTIVE", "TRIALING", "PAST_DUE", "UNPAID"].every((status) => !onFreePlan({ status })));
check("no subscription at all is not a return (the sign-up's own step sells the first plan)", !onFreePlan(null) && !onFreePlan(undefined));
check("a Classic plan is any slug that is not one of the new plans'", ["PROFESSIONAL", "starter", "enterprise", "CUSTOM"].every((s) => !isToolsSlug(s)) && isToolsSlug("tools-basic"));

console.log("── what a returning company reads");
const classic = comeBackWords({ wasName: "Professional", classic: true, trialDays: 0 });
check("it names the plan it had and says everything is still there", /^Your Professional plan has ended — everything you made is still here\./.test(classic.sub), classic.sub);
check("from an older plan: the plans have changed since", /Our plans have changed since then: pick a size and tick the tools you use\./.test(classic.sub));
check("it has had its trial: billed from today, never free days", /Billed from today\.$/.test(classic.sub) && !/free/i.test(classic.sub));
const tools = comeBackWords({ wasName: "Basic", classic: false, trialDays: 0 });
check("from one of the new plans: nothing about the plans having changed", /^Your Basic plan has ended/.test(tools.sub) && !/changed/.test(tools.sub) && /Pick a size and tick the tools you use\. Billed from today\.$/.test(tools.sub), tools.sub);
const unnamed = comeBackWords({ wasName: "", classic: true, trialDays: 0 });
check("with no plan's name to say: Your plan has ended", /^Your plan has ended — /.test(unnamed.sub));
check("the title and the small print", classic.title === "Pick your plan to come back" && classic.fine === "Your card is taken on Stripe's secure page. Cancel any time.");
check("free days, were a company ever to have them, are said as days", /The first 7 days are free\.$/.test(comeBackWords({ wasName: "Starter", classic: true, trialDays: 7 }).sub));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
