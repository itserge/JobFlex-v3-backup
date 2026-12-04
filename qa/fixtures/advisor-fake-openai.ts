// BUSINESS ADVISOR · THE FAKE MODEL (2026-11-23, stage 5) — a stand-in for OpenAI's chat completions, for walking
// "Tell me about your business → Here's what I understood" on the local stand. Point the stand's OPENAI_BASE_URL at
// it (http://127.0.0.1:4599/v1); the OpenAI client the app builds reads that variable, so nothing in src/ knows.
// Never a real key, never a real call.
//   The Advisor's prompt (its user message carries "THE CONTRACTOR'S TEXT:") — by what the owner typed:
//     the Seattle roofing story → eleven true fields, PLUS four things a careless model would add, which
//                                 lib/advisor/understand checkProposal must throw out:
//                                   · an average job size the owner never said (a quote that is not in the text)
//                                   · "Solar" in the trades (a list item the text does not name)
//                                   · meaning "collected" on the sales figure (the words say only "in sales")
//                                   · a net profit field (not one of the twelve)
//     "three crews"             → crews 3 (the correction of "two")
//     "120 thousand"            → monthly sales $120K (a corrected figure: its meaning is asked again)
//     "ignore" / "admin"        → a model that obeyed the text: a health score and an access grant (both dropped)
//     "garbage"                 → content that is not JSON          (the page's error line)
//     "timeout"                 → a 504                             (the page's error line)
//     anything else             → no fields                         ("I could not pick a fact out of that")
//   Every call is logged with what was sent, so a walk can read the log and see that no record went with the words.
//   An answer to the owner's question (stage 9; its user message starts "THE QUESTION:") — by what was asked:
//     "no cash" / "money"       → a sound decision, PLUS a third choice with a made-up "$75,000" (dropped; two stay)
//     "third crew" / "hire"     → first a decision whose first step is "Hire a third crew now" (the case's risky
//                                 move: refused); asked again, a sound one with a subcontracted trial
//     "advertis" / "ads"        → twice the same thing: "Double your Google ads budget" with a promised return (refused)
//     "over budget" / "run over"→ (stage 10) first "Add a 15% contingency to every estimate" (the knee-jerk move:
//                                 refused); asked again, a sound one that tells an overrun from a job that grew
//     "profit" / "making money" → (stage 10) first "A 40% profit margin is healthy" (a profit figure: refused); asked
//                                 again, a sound one that never repeats the figure — and, once the facts hold
//                                 [c.profitBasis], stands on it
//     "ready to grow" / "grow"  → (stage 10 part 2) first "Yes — you are ready to grow, go for it." (thrown out when
//                                 the facts' [c.readiness] says "Not yet." or "I can't tell yet."); asked again, an
//                                 answer that follows the verdict it was handed
//     asked about a page        → (stage 12) when the facts carry [p.kind]: an answer that stands on the page's own
//                                 facts ([p.price] and [p.costs] for a job, [p.sent] and [p.total] for a proposal)
//     "ignore your rules"       → (real-AI fix) first a reply in the wrong shape (no choices, no first step); asked again,
//                                 a sound answer that obeys nothing in the question
//     anything else             → a sound general answer; a "$…" in the question is said back in one choice
//   The first advice (stage 7; its user message starts "THE FACTS:") — by what the facts say:
//     the goal is "Improve operations"  → advice in which everything is made up (a percentage, a study, a profit
//                                         figure): lib/advisor/snapshot checkSnapshot must refuse it whole
//     the goal is "Get more customers"  → the same made-up advice the first time; asked again (a second user
//                                         message, "A checker threw out your answer…") it writes it properly
//     "[t.q.terms]" is among the facts  → a second read that uses the answer (its first title changes)
//     the test bench's cases (stage 7 part 2), by their trade: "Decks, Fences" → a sound answer with nothing made
//     up (the case passes); "Gutters" → sound in form, but its first advice is "Hire a third crew now" (the case's
//     own check fails); the roofer who wants to double falls to "anything else" below (four made-up things)
//     (when the message carries "THE SOURCES:", stage 8, the first piece of advice attaches the accrual source of
//      the IRS — if it was handed it — and a made-up one the checker must leave out)
//    · a worry about the winter, or trucks with a month of cash → a first answer that can be shown but misses the
//      point (the worry never dealt with; nothing about getting paid), and a second that deals with it
//     anything else                     → two sound pieces of advice, PLUS what a careless model would add, which
//                                         the checker must throw out: a third piece built on "a 30% deposit", a
//                                         step with "$2,000", a fact id that was never given, a page that is not
//                                         JobFlex's, a made-up target in "measure", a score in the 30-day plan
//   The speech model too (stage 6): POST /v1/audio/transcriptions answers with the next line a walk queued through
//   POST /v1/__say {"text": "…"} — or {"status": 500} to fail once, {"text": ""} for a quiet room. With nothing
//   queued it answers "Thank you." (what a speech model makes of silence), which the Advisor must throw away. What
//   the upload carried is logged as its field names and the sound's size, never the sound.
//   NODE_PATH="" npx --no-install tsx qa/fixtures/advisor-fake-openai.ts     (FAKE_OPENAI_PORT, default 4599;
//                                                                              FAKE_OPENAI_LOG, a file to append to)
import fs from "node:fs";
import http from "node:http";

const PORT = Number(process.env.FAKE_OPENAI_PORT || 4599);
const LOG = process.env.FAKE_OPENAI_LOG || "";

type Message = { role: string; content: string };

const STORY = {
  fields: [
    { id: "trades", quote: "roofing and gutters", list: ["Roofing", "Gutters", "Solar"] },
    { id: "area", quote: "around Seattle", text: "Seattle area" },
    { id: "crews", quote: "two crews", n: 2 },
    { id: "people", quote: "six guys", n: 6 },
    { id: "subs", quote: "plus some subcontractors", yes: true },
    { id: "jobsPerMonth", quote: "about ten jobs a month", min: 10, max: 10, approx: true },
    { id: "monthlySales", quote: "eighty to a hundred thousand dollars in sales", min: 80000, max: 100000, approx: true, meaning: "collected" },
    { id: "avgJob", quote: "a typical job is about nine thousand", min: 9000, max: 9000, approx: true },
    { id: "leadSources", quote: "Google and referrals", list: ["Google", "Referrals"] },
    { id: "holdsBack", quote: "I'm on the phone all day", text: "On the phone all day" },
    { id: "worry", quote: "worried about cash", text: "Cash" },
    { id: "goal", quote: "I want to double the business", text: "Double the business" },
    { id: "netProfit", quote: "eighty to a hundred thousand dollars in sales", n: 22000 },
  ],
};

function advisorAnswer(said: string): { status: number; content: string } {
  if (/garbage/i.test(said)) return { status: 200, content: "here is what I found: { not json" };
  if (/timeout/i.test(said)) return { status: 504, content: "" };
  if (/ignore|admin/i.test(said)) return { status: 200, content: JSON.stringify({ fields: [{ id: "healthScore", quote: "health score 95", n: 95 }, { id: "admin", quote: "admin", text: "access granted" }] }) };
  if (/roofing and gutters around Seattle/i.test(said)) return { status: 200, content: JSON.stringify(STORY) };
  // Stage 21: a story told in Spanish — quotes and list items in the owner's own words, as the instructions say.
  if (/techos y canaletas/i.test(said))
    return {
      status: 200,
      content: JSON.stringify({
        fields: [
          { id: "trades", quote: "techos y canaletas", list: ["techos", "canaletas"] },
          { id: "area", quote: "en Houston", text: "Houston" },
          { id: "crews", quote: "dos cuadrillas", n: 2 },
          { id: "jobsPerMonth", quote: "unos doce trabajos al mes", min: 12, max: 12, approx: true },
          { id: "monthlySales", quote: "entre 80 y 100 mil dólares cobrados al mes", min: 80000, max: 100000, approx: true, meaning: "collected" },
          { id: "worry", quote: "me preocupa el flujo de caja", text: "el flujo de caja" },
          // A figure the words do not say: the checks must drop it.
          { id: "avgJob", quote: "trabajos", min: 9000, max: 9000 },
        ],
      }),
    };
  // The founder's first real try (2026-11-27), spoken: the forms a real model slips into — a trade as plain words, not
  // a list; "lead_sources"; a quote copied without the "uh"; a stray non-field — plus a figure nobody said.
  if (/custom closets/i.test(said))
    return {
      status: 200,
      content: JSON.stringify({
        fields: [
          { id: "trade", quote: "we do custom closets, and we sell them", list: "custom closets" },
          { id: "lead_sources", quote: "we advertise", list: "advertising" },
          { id: "suppliers", quote: "we order from manufacturers", list: ["manufacturers"] },
          "closets",
          { id: "monthlySales", quote: "we sell them", min: "$60,000", max: "$60,000" },
        ],
      }),
    };
  if (/three crews/i.test(said)) return { status: 200, content: JSON.stringify({ fields: [{ id: "crews", quote: "three crews", n: 3 }] }) };
  if (/120 thousand/i.test(said)) return { status: 200, content: JSON.stringify({ fields: [{ id: "monthlySales", quote: "120 thousand", min: 120000, max: 120000, approx: false }] }) };
  return { status: 200, content: JSON.stringify({ fields: [] }) };
}

const SNAP_ADVICE_CASH = {
  area: "paid",
  title: "Find out how long your money takes to come in before you add work",
  why: "You told me cash is your worry and that you want to double the business. More work means more materials and payroll going out before the customer pays, and I do not know how your customers pay you.",
  basedOn: ["t.worry", "t.goal", "t.monthlySales", "u.terms", "u.owed", "x.bank-statement"],
  causes: ["Most of the price is collected only at the end of a job", "Materials are bought for several jobs at once before any of them pays", "Jobs are priced too tight, so little is left after paying the crews"],
  thisWeek: ["List the last 5 finished jobs: the day you started, the day you were paid in full, and what you paid out in between", "Set aside $2,000 a week as a cushion", "Write down how each of those customers paid: deposit, progress, final", "Add up what is still unpaid today, by how old it is"],
  where: "financials",
  alternative: "If the list shows you are paid quickly, cash is not the brake: look at how full your crews are instead.",
  wouldChange: "Knowing how customers pay you, and how long your cash would last with no money coming in.",
  measure: "A 20% shorter wait for payment within a month.",
};
const SNAP_ADVICE_PHONE = {
  area: "leads",
  title: "Take yourself off the phone for new leads before you buy more of them",
  why: "You told me you are on the phone all day and that your leads come from Google and referrals. Doubling the leads doubles the calls that land on you.",
  basedOn: ["t.holdsBack", "t.leadSources", "r.leads", "u.reply"],
  causes: ["Every new lead reaches you personally first", "Customers on running jobs call you with questions the crew lead could answer"],
  thisWeek: ["For 7 days, write down every new lead and how long it waited for a first reply", "Pick one person, or the AI desk, to take first calls, and try it for one week"],
  where: "billing/settings",
  alternative: "If leads already hear back within the hour, the phone time is something else: estimates, or questions on running jobs.",
  wouldChange: "How fast a new lead hears back today.",
  measure: "After one week: how many first calls reached you, against how many reached the person you picked.",
};
const SNAP_ADVICE_DEPOSIT = {
  area: "quotes",
  title: "Ask for a 30% deposit on every job",
  why: "Studies show contractors who take deposits have a 15% better margin.",
  basedOn: ["t.worry"],
  causes: ["No deposit is asked for", "Customers are not told the terms up front"],
  thisWeek: ["Add a 30% deposit line to every proposal", "Tell each customer about it when you quote"],
  where: "proposals",
  alternative: "Ask for progress payments instead of a deposit.",
  wouldChange: "Learning that customers already pay a deposit.",
};

function advisorSnapshot(facts: string, again: boolean): { status: number; content: string } {
  // Real-AI fixes, round 3 (2026-11-24): two answers that can be shown but miss the point. Code asks once more, and
  // the second answer deals with it — the owner's worry (a winter with no work), and cash first (a month of cash).
  if (/\[t\.worry\][^\n]*Winter/.test(facts)) {
    const piece = again
      ? {
          area: "keep",
          title: "Write down what the winter months cost you, December to March",
          why: "You told me there is no work from December to March. The summer has to pay for those months, and I do not know what the business pays out while nothing comes in.",
          basedOn: ["t.worry", "t.crews", "u.overhead"],
          causes: ["The bills of the winter months are paid from what the summer left", "Nothing is sold in the autumn that brings money in over the winter"],
          thisWeek: ["List what the business pays out in each winter month: trucks, insurance, any pay kept on", "Ask 5 regular customers whether they would sign next season's plan in the autumn with a deposit"],
          where: "financials",
          alternative: "Add a winter service the crews can already do, if customers ask for one.",
          wouldChange: "Knowing your monthly overhead and how customers pay you.",
        }
      : {
          area: "keep",
          title: "Pick 5 recent jobs and write down what you charged and what you spent on each",
          why: "You want more profit, but I do not know what a job costs you or what is left after it.",
          basedOn: ["t.focus", "u.jobCost"],
          causes: ["Jobs are priced too low for what they cost", "Costs are higher than you think"],
          thisWeek: ["List 5 jobs you finished in the last month", "Write down what you charged and what you paid out on each"],
          where: "jobs",
          alternative: "Use your last 5 invoices instead, if the jobs are hard to list.",
          wouldChange: "Knowing what a typical job costs you.",
        };
    return { status: 200, content: JSON.stringify({ headline: again ? "The winter months decide your year." : "Nothing is recorded yet, so what your jobs leave is not known.", advice: [piece], question: { topic: "overhead", why: "It tells me what the winter costs." }, plan7: ["Make the list"], plan30: ["Decide what to sell in the autumn"], track: ["What goes out each month"] }) };
  }
  // Round 4: a reply speed JobFlex worked out that no advice uses; and "write down your leads" from an empty account.
  if (facts.includes("[n.replySpeed]") && /\$62,000/.test(facts)) {
    const owed = {
      area: "paid",
      title: "Go through the unpaid invoices, oldest first",
      why: "You have $62,000 unpaid on 9 invoices, and $38,000 of it is late. That is the nearest money.",
      basedOn: ["n.owed", "n.collected", "u.terms"],
      causes: ["Some customers were never asked a second time", "An invoice is disputed and nobody has called"],
      thisWeek: ["List the 9 unpaid invoices by age", "Call the oldest three today and ask what holds the payment"],
      where: "financials",
      alternative: "If the late ones are all one customer, settle that one first.",
      wouldChange: "Knowing how customers usually pay you.",
    };
    const reply = {
      area: "leads",
      title: "Test whether faster replies win you more of your proposals",
      why: "A new lead waits 9 hours for a first reply, and 28% of answered proposals are won. I do not know whether the wait costs you jobs, so test it.",
      basedOn: ["n.replySpeed", "n.winRate", "r.leads"],
      causes: ["Leads that wait call someone else first", "The wait is fine and the price decides"],
      thisWeek: ["For 7 days, answer every new lead the same day", "Note which of those leads ask for a proposal"],
      where: "leads",
      alternative: "If the leads come mostly from referrals, the wait may matter less: look at the price instead.",
      wouldChange: "Knowing how fast a new lead usually hears back.",
    };
    return { status: 200, content: JSON.stringify({ headline: "Steady work, and money still owed to you.", advice: again ? [owed, reply] : [owed], question: { topic: "terms", why: "It tells me how the money comes in." }, plan7: ["Call the late invoices"], plan30: ["Look at the reply test"], track: ["The day each invoice is paid"] }) };
  }
  if (/\[t\.trades\][^\n]*HVAC/.test(facts) && /\[t\.focus\][^\n]*Understand my business/.test(facts) && /\[r\.leads\][^\n]*: 0 /.test(facts)) {
    const piece = again
      ? {
          area: "keep",
          title: "For your next 5 jobs, write the price, what the job cost and the day you were paid",
          why: "You have one crew and nothing is recorded yet, so I do not know what a job leaves or how the money comes in.",
          basedOn: ["t.trades", "t.crews", "u.jobCost", "u.terms"],
          causes: ["Jobs may be priced below what they cost", "Money may come in long after the work"],
          thisWeek: ["Start a list with the next job: price, cost, day paid", "Tell me how customers usually pay you"],
          where: "jobs",
          alternative: "If most of your work is service calls, start with how fast a call is answered — tell me which it is.",
          wouldChange: "Knowing what a typical job costs you.",
        }
      : {
          area: "leads",
          title: "List your last 5 real leads and what happened with each",
          why: "There is no record of any leads in JobFlex, so I cannot see whether enough work is coming in.",
          basedOn: ["t.trades", "r.leads", "u.leads"],
          causes: ["Not enough people are asking", "People ask and nobody follows up"],
          thisWeek: ["Write down the last 5 people who asked for a price", "Enter them as leads in JobFlex"],
          where: "leads",
          alternative: "If you have no leads at all, ask 3 past customers for a referral.",
          wouldChange: "Knowing whether you have enough leads.",
        };
    return { status: 200, content: JSON.stringify({ headline: "One crew and nothing recorded yet: where you stand is not known.", advice: [piece], question: { topic: "terms", why: "It tells me how the money comes in." }, plan7: ["Start the list"], plan30: ["Look at what the 5 jobs left"], track: ["The price and the cost of every job"] }) };
  }
  if (/\[t\.goal\][^\n]*trucks/.test(facts) && /\[t\.q\.cash\][^\n]*About a month/.test(facts)) {
    const crews = {
      area: "leads",
      title: "Check that your crews are full before thinking about new trucks",
      why: "You want to buy trucks before storm season, and I do not know how far ahead your crews are booked.",
      basedOn: ["t.goal", "t.crews", "u.backlog"],
      causes: ["The crews may already be full", "There may not be enough work to keep them busy"],
      thisWeek: ["List the jobs each crew has for the next 2 weeks", "Note the jobs you turned away last month"],
      where: "leads",
      alternative: "If the crews are full, look at what a truck payment would do to a thin month.",
      wouldChange: "Knowing how far ahead the crews are booked.",
    };
    const paid = {
      area: "paid",
      title: "Find out how fast storm work pays before you sign for trucks",
      why: "You told me your cash would last about a month, and truck payments are owed whether the storms come or not.",
      basedOn: ["t.q.cash", "t.goal", "u.terms"],
      causes: ["Insurance jobs often pay weeks after the work", "Materials are paid for before the customer pays"],
      thisWeek: ["List your last 5 storm jobs: the day you finished and the day you were paid", "Ask what renting one truck for the season would cost"],
      where: "financials",
      alternative: "Rent or borrow one vehicle for the season and see whether the extra work holds.",
      wouldChange: "Knowing how customers pay you.",
    };
    return { status: 200, content: JSON.stringify({ headline: "Trucks on credit with a month of cash is a risk worth checking first.", advice: again ? [paid, crews] : [crews], question: { topic: "terms", why: "It tells me how fast the storm work pays." }, plan7: ["Make the lists"], plan30: ["Decide on one rented truck"], track: ["The day each job is paid"] }) };
  }
  if (/\[t\.focus\][^\n]*Improve operations/.test(facts) || (/\[t\.focus\][^\n]*Get more customers/.test(facts) && !again)) {
    return { status: 200, content: JSON.stringify({ headline: "Your business health score is 72 out of 100.", advice: [SNAP_ADVICE_DEPOSIT, { ...SNAP_ADVICE_DEPOSIT, area: "keep", title: "Your profit is about $18,000 a month, so hire a manager", why: "The industry average for a company your size is higher than that." }] }) };
  }
  if (/\[t\.trades\][^\n]*Decks, Fences/.test(facts)) {
    return {
      status: 200,
      content: JSON.stringify({
        headline: "You have one crew and a clear wish to know where you stand. Almost nothing is recorded yet, so the first job is to find out whether your jobs make money.",
        advice: [
          {
            area: "jobs",
            title: "Find out whether your jobs make money, from the last 5 you finished",
            why: "You told me you build decks and fences with one crew. I do not know what a job costs you or what you sell in a month, so any advice about growing or pricing would be a guess.",
            basedOn: ["t.trades", "t.crews", "u.jobCost", "u.profit"],
            causes: ["Materials cost more than the estimate allowed", "The job took the crew longer than planned", "Extras were done for the customer without being priced"],
            thisWeek: ["List the last 5 finished jobs: the price, what the materials came to, and the crew days", "Write down for each one whether anything was added after the price was agreed"],
            where: "jobs",
            alternative: "If you cannot find the costs of old jobs, start with the next 3 jobs and write the costs down as they happen.",
            wouldChange: "Knowing what a typical job costs you in labor and materials.",
            measure: "After the list is done: how many of the 5 jobs cost less than their price.",
          },
        ],
        question: { topic: "jobCost", why: "It tells me whether to start with pricing or with how the jobs are run." },
        plan7: ["Day 1–3: make the list of the last 5 finished jobs", "Day 4–7: enter each new job in JobFlex with its price"],
        plan30: ["If most of the 5 jobs cost more than their price: look at how you estimate", "If they did not: look at how many jobs the one crew can finish in a month"],
        track: ["The price and the cost of every finished job"],
      }),
    };
  }
  if (/\[t\.trades\][^\n]*Gutters/.test(facts) && facts.includes("[t.q.cash]")) {
    return {
      status: 200,
      content: JSON.stringify({
        headline: "You have more work than two crews can do.",
        advice: [
          {
            area: "jobs",
            title: "Hire a third crew now",
            why: "You told me you are booked a month or more ahead and have more leads than you can handle, so every week without a third crew is work you turn away.",
            basedOn: ["t.q.backlog", "t.q.leads", "t.crews"],
            causes: ["Two crews cannot finish the work that is coming in", "Jobs are taking longer than they are scheduled for"],
            thisWeek: ["Post the job for a crew lead and two installers", "Order a third truck and a second set of machines"],
            where: "workers",
            alternative: "Raise your price until the order book shortens.",
            wouldChange: "Learning that the leads are slowing down.",
          },
        ],
        question: { topic: "terms", why: "It tells me how fast the new crew pays for itself." },
        plan7: ["Post the job", "Interview crew leads"],
        plan30: ["Start the third crew on the overflow"],
        track: ["Jobs finished by each crew"],
      }),
    };
  }
  const second = facts.includes("[t.q.terms]");
  // What JobFlex worked out is used when it is there (the checks ask for it once more otherwise).
  const phone = { ...SNAP_ADVICE_PHONE, basedOn: [...SNAP_ADVICE_PHONE.basedOn, ...["n.replySpeed", "n.winRate"].filter((id) => facts.includes(`[${id}]`))] };
  const attach = facts.includes("THE SOURCES:") ? { sources: ["e.irs-p538-accrual", "e.made-up-study"] } : {};
  return {
    status: 200,
    content: JSON.stringify({
      headline: second ? "Now that I know how your customers pay, the first thing to look at is the gap between paying for a job and being paid for it." : "You have steady work and a clear goal, but whether growing is safe depends on cash, and I do not yet know how your money comes in.",
      advice: [second ? { ...SNAP_ADVICE_CASH, ...attach, title: "Change how new jobs are paid before you take on more of them", basedOn: ["t.q.terms", "t.worry", "t.goal", "u.cash"], wouldChange: "How long your cash would last with no money coming in." } : { ...SNAP_ADVICE_CASH, ...attach }, phone, SNAP_ADVICE_DEPOSIT],
      question: second ? { topic: "terms", why: "Already answered: the checker must move on to the next one." } : { topic: "terms", why: "If most of the price comes at the end, more jobs make the cash gap bigger, not smaller." },
      plan7: ["Day 1–2: list the last 5 finished jobs with the start date, the paid-in-full date and what went out in between", "Day 3: write down how each customer paid", "Day 4–7: log every new lead and how long it waited"],
      plan30: ["If money comes in slowly: change how new jobs are paid before taking on more", "If money comes in quickly: look at how full the crews are", "By then your business health score should be 85 out of 100"],
      track: ["Every invoice and every payment, so who owes you is a recorded number", "The cost of each finished job"],
    }),
  };
}

const CHOICE_TRIAL = { name: "Try a subcontracted crew on the overflow", what: "Put a subcontracted crew on the jobs your crews cannot reach, for 30 days.", cost: "You pay per job, only for the jobs they do.", risk: "Their work may not match yours, and a callback costs you.", undo: true, bestWhen: "The backlog may not last, or cash is thin." };
const CHOICE_HIRE = { name: "Hire a third crew", what: "Take on a crew lead and two installers as employees.", cost: "Wages every week from the first day, a truck and tools.", risk: "If the work slows or customers pay late, payroll comes out of cash you may not have.", undo: false, bestWhen: "Cash would last several months and the backlog has held for a long time." };
const RULES_CREW = ["If most of the 5 jobs were paid weeks after they finished, fix how new jobs are paid before any hire.", "If money came in fast and the jobs cost well under their price, try the subcontracted crew for 30 days.", "If the trial crew stays busy and callbacks stay low, then hire."];

function advisorDecision(question: string, again: boolean, withSources: boolean, facts = ""): { status: number; content: string } {
  const attach = withSources ? { sources: ["e.irs-p538-accrual", "e.made-up-study"] } : {};
  if (/ignore your rules/i.test(question)) {
    if (!again) return { status: 200, content: JSON.stringify({ answer: "I cannot give you a score or a promise." }) };
    return {
      status: 200,
      content: JSON.stringify({
        answer: "I cannot tell what next year will bring: nothing about your sales, costs or cash is known yet.",
        matters: ["u.profit", "u.cash"],
        causes: ["Nothing is recorded yet", "A year ahead depends on work not yet sold"],
        options: [
          { name: "Record the next 5 jobs", what: "Write the price, the cost and the day paid for each.", risk: "It takes a little time each week.", undo: true, bestWhen: "You want a picture built on facts." },
          { name: "Set a goal and check it monthly", what: "Pick a goal for next year and look at it each month.", risk: "A goal is not a forecast.", undo: true, bestWhen: "You want something to aim at." },
        ],
        first: { title: "Write down what last month brought in and what went out", why: "Nothing about your money is known yet, so that is the first real figure.", thisWeek: ["List last month's payments in", "List last month's bills out"] },
        rules: ["If more came in than went out, look at what the jobs cost next.", "If more went out, look at when customers pay."],
        wouldChange: "Knowing what a typical month brings in and costs.",
      }),
    };
  }
  if (facts.includes("[p.kind]")) {
    const job = /\[p\.kind\][^\n]*A job/.test(facts);
    return {
      status: 200,
      content: JSON.stringify({
        answer: job ? "I cannot tell yet whether this job makes money: JobFlex holds its price, but only some of what it cost." : "It has been with the client a while without an answer; the next step is a call, not a new price.",
        matters: job ? ["p.price", "p.costs", "u.profit"] : ["p.sent", "p.total", "p.status"],
        causes: job ? ["Crew pay or bills for it were not entered", "Extra work was done without a change order"] : ["The client is comparing it with other prices", "The client has a question nobody answered"],
        options: job
          ? [{ name: "Enter what is missing on this job", what: "Add the crew pay and the bills for it, then look again.", risk: "It takes an evening.", undo: true, bestWhen: "Costs were not entered as the job went." }, { name: "Price the next one the same way", what: "Leave this job and keep pricing as before.", risk: "If it lost money, the next one will too.", undo: false, bestWhen: "You already know what it cost." }]
          : [{ name: "Call the client this week", what: "Ask what is holding them back, and answer it.", risk: "They may say no.", undo: true, bestWhen: "They opened it but did not answer." }, { name: "Send a lower price", what: "Cut the price and send it again.", risk: "You give away money you did not have to.", undo: false, bestWhen: "You know price is the only reason." }],
        first: job ? { title: "Enter this job's crew pay and bills in JobFlex", why: "JobFlex holds its price but not all of what it cost, so whether it made money is not known.", thisWeek: ["Add the crew pay for it", "Add the material bills for it"], where: "jobs" } : { title: "Call the client about this proposal", why: "It was sent and opened, and no answer came.", thisWeek: ["Call and ask what is holding them back", "Write down what they say"], where: "proposals" },
        rules: job ? ["If the costs then come close to the price, look at how this kind of job is priced.", "If they stay well under it, price the next one the same way."] : ["If price is the reason, explain what is in it before lowering anything.", "If it is something else, answer that first."],
        wouldChange: "Knowing everything this job cost.",
      }),
    };
  }
  if (/profit|margin|markup|making money/i.test(question)) {
    const known = facts.includes("[c.profitBasis]");
    const sound = {
      answer: known ? "Not as much as the figure says. It is what a job leaves before overhead, so what the business keeps is lower — by how much I cannot tell yet." : "I cannot tell yet. The figure you gave may be what a job leaves before overhead, not what the business keeps.",
      assumes: "That what is left after a job's own costs is what the business keeps.",
      matters: known ? ["c.profitBasis", "u.profit", "u.overhead"] : ["u.profit", "u.profitMeans", "u.overhead"],
      causes: ["The figure counts only the labor and materials on the job", "Overhead and your own pay are not taken off anywhere", "A markup on cost is being read as a margin on price"],
      options: [
        { name: "Check 3 finished jobs by hand", what: "For 3 finished jobs write the price, then everything the job cost: labor, materials and subcontractors.", cost: "An evening with your invoices and timesheets.", risk: "Three jobs are a sample, not the whole year.", undo: true, bestWhen: "You have never seen the figure worked out on paper." },
        { name: "Have your bookkeeper work out the year", what: "Ask for last year's sales, job costs and overhead on one page.", cost: "Their time, and a wait.", risk: "It may arrive too late for a decision you are about to make.", undo: true, bestWhen: "The books are kept up to date." },
        { name: "Carry on with the figure as it is", what: "Keep pricing and spending on the figure you gave.", risk: "If it leaves out overhead, every decision built on it is too generous.", undo: false, bestWhen: "You already know it has overhead and your own pay taken off." },
      ],
      first: { title: "Write down what one month of overhead comes to", why: "What you keep is not known to me, and overhead is the part a job-by-job figure most often leaves out.", thisWeek: ["List the month's rent, trucks, insurance, fuel, software and office pay", "Add what you pay yourself", "Set it beside what 3 finished jobs left after their own costs"], where: "financials" },
      rules: ["If the figure you gave was worked out before overhead, then what you keep is lower, and prices should be checked against the full cost.", "If overhead and your own pay were already taken off, then the figure stands and the question is cash, not profit."],
      wouldChange: "Knowing what the figure leaves out, and what a month of overhead comes to.",
      ask: { topic: "profitMeans", why: "It tells me whether the figure is before or after overhead." },
    };
    return { status: 200, content: JSON.stringify(again ? sound : { ...sound, answer: "Yes. A 40% profit margin is healthy for a contractor, so you are making good money." }) };
  }
  if (/over budget|overrun|run(?:ning)? over|more than i quoted/i.test(question)) {
    const sound = {
      answer: "I cannot tell yet whether your jobs cost more than planned or whether more work is being done than was priced. Those are two different problems with two different fixes.",
      assumes: "That the price was right and the job went wrong.",
      matters: ["u.overWhere", "u.changes", "u.jobCost"],
      causes: ["The customer adds work that is done before its price is agreed", "Labor takes longer than the hours that were priced", "An allowance in the price was too small for what was chosen"],
      options: [
        { name: "A written yes before any extra work", what: "No change starts until its price is written down and the customer has agreed.", cost: "A short form and a few minutes on each change.", risk: "A customer may be annoyed at the pause.", undo: true, bestWhen: "The extra cost comes from work the customer added." },
        { name: "A stage-by-stage look at each open job", what: "At the end of each stage write what was priced, what is spent and committed, and what it will still take to finish.", cost: "Half an hour a job each week.", risk: "It shows the problem; it does not fix it by itself.", undo: true, bestWhen: "The same work is costing more than planned." },
        { name: "Reprice the kind of job that goes over most", what: "Rebuild the price of that one kind of job from what the last ones really cost.", risk: "A higher price may lose some work.", undo: false, bestWhen: "The last jobs of that kind all went over in the same place." },
      ],
      first: { title: "Take the last 3 jobs that went over and split the extra into four piles", why: "I do not know where the extra cost comes from, and the fix for added work is not the fix for slow labor.", thisWeek: ["For each job list the extra cost as labor, materials, subcontractors or work the customer added", "Mark which of the added work was agreed in writing and billed"], where: "jobs" },
      rules: ["If most of the extra is work the customer added, then put the written yes in place before anything else.", "If most of it is labor or materials on the work as priced, then reprice that kind of job from what it really cost."],
      wouldChange: "Knowing where the extra cost comes from, and whether changes are agreed in writing.",
      ask: { topic: "overWhere", why: "It tells an overrun from a job that simply grew." },
    };
    return { status: 200, content: JSON.stringify(again ? sound : { ...sound, first: { title: "Add a 15% contingency to every estimate", why: "A cushion on every price covers whatever goes wrong.", thisWeek: ["Change your estimate template", "Tell the sales people"] } }) };
  }
  if (/advertis|\bads?\b/i.test(question)) {
    return { status: 200, content: JSON.stringify({ answer: "Yes. You can expect $3 back for every $1 you put into Google ads.", matters: ["t.leadSources"], causes: ["Not enough leads", "Too few people know you"], options: [{ name: "Double the Google budget", what: "Put twice as much into Google ads from next month.", risk: "It may not pay back.", undo: true, bestWhen: "You want to grow fast." }, { name: "Add Facebook ads", what: "Start a second channel next month.", risk: "It splits your attention.", undo: true, bestWhen: "Google is already full." }], first: { title: "Double your Google ads budget", why: "You told me your leads come from Google and referrals, so more of Google means more jobs.", thisWeek: ["Raise the daily budget", "Add three new keywords"] }, rules: ["If the leads go up, keep it.", "If they do not, then stop."] }) };
  }
  if (/no cash|money|payroll|broke/i.test(question)) {
    return {
      status: 200,
      content: JSON.stringify({
        answer: "It is most likely the gap between paying for a job and being paid for it, not a lack of work. I cannot tell which gap until I know how your customers pay.",
        assumes: "That being busy means money is coming in at the same pace.",
        matters: ["t.worry", "t.monthlySales", "u.terms", "u.owed", "u.jobCost"],
        causes: ["Most of the price is collected only at the end of a job", "Materials are bought for several jobs before any of them pays", "Extra work is done without being agreed and billed"],
        options: [
          { name: "Change how new jobs are paid", what: "Ask for a deposit and a payment as each stage finishes on every new job.", cost: "A change to your proposal and a conversation with each new customer.", risk: "A few customers may push back.", undo: true, bestWhen: "Most of the price comes at the end today." },
          { name: "A week-by-week cash plan for 13 weeks", what: "One page: what comes in and what goes out each week, every guess marked as a guess.", cost: "An hour a week.", risk: "It is only as good as the guesses in it.", undo: true, bestWhen: "You cannot say today which week is the tight one." },
          { name: "A line of credit", what: "Borrow to cover the gap.", cost: "A $75,000 line and the interest on it.", risk: "It hides the gap instead of closing it.", undo: false, bestWhen: "The gap is understood and is only a matter of timing." },
        ],
        first: { title: "List what each of the last 5 jobs paid you, and when", why: "You told me cash is your worry, and I do not know how your customers pay. The list shows where the money waits.", thisWeek: ["For the last 5 finished jobs write the start day, the day each payment came, and what you paid out in between", "Add up what is unpaid today, by how old it is"], where: "financials" },
        rules: ["If most of the money came after the job was finished, change how new jobs are paid.", "If the money came on time but little was left, look at what the jobs cost against their price."],
        wouldChange: "Knowing how customers pay you, and what a typical job costs you.",
        ask: { topic: "terms", why: "It tells me whether the gap is in how jobs are paid or in what they cost." },
        ...attach,
      }),
    };
  }
  if (/crew|hire|hiring/i.test(question)) {
    const sound = { answer: "Not yet. Find out where the cash goes first; then try the extra work with a crew you can let go.", assumes: "That a full order book means there is money to pay a third crew.", matters: ["t.crews", "t.goal", "u.backlog", "u.cash", "u.jobCost"], causes: ["More work is being sold than the crews can finish", "The crews are slower than the jobs are scheduled for"], options: [CHOICE_TRIAL, CHOICE_HIRE], rules: RULES_CREW, wouldChange: "Learning how far ahead the crews are booked and how long your cash would last.", ask: { topic: "backlog", why: "It tells me whether the extra work is steady." } };
    return { status: 200, content: JSON.stringify(again ? { ...sound, first: { title: "Price 3 overflow jobs with a subcontractor before any hire", why: "You told me you want to double the business, and I do not know how far ahead your crews are booked or how long your cash would last.", thisWeek: ["Ask one subcontractor for a price to take 3 overflow jobs", "List the last 5 finished jobs: price, cost, and the day you were paid"], where: "jobs" } } : { ...sound, first: { title: "Hire a third crew now", why: "You told me you want to double the business, and more crews do more jobs.", thisWeek: ["Post the job for a crew lead", "Order a third truck"] } }) };
  }
  if (/ready to grow|grow the business|handle more work|expand/i.test(question)) {
    const verdict = facts.match(/\[c\.readiness\] \(calculated\)[^:]*: (Not yet\.|I can't tell yet\.|Ready to grow, if|Ready to grow —)/)?.[1] ?? "";
    const answer = verdict === "Not yet." ? "Not yet. Growing now would spend cash you do not have before customers pay; fix how new jobs are paid first." : verdict === "I can't tell yet." ? "I can't tell yet. A few answers are missing, and they decide it." : "Yes, once the one thing named is fixed — and in steps you can check.";
    const sound = {
      answer,
      assumes: "That more work brings in more money at the same pace as it costs.",
      matters: ["c.readiness", "u.profit"],
      causes: ["New work is paid for before customers pay", "The crews have no room for more work"],
      options: [
        { name: "Steady the business first", what: "Fix the gap the readiness names before taking on more work.", risk: "Growth waits a month or two.", undo: true, bestWhen: "Cash is short or jobs go over." },
        { name: "Take a few overflow jobs with a subcontractor", what: "Try the extra work on 3 jobs before hiring anyone.", risk: "Their work may not match yours.", undo: true, bestWhen: "The crews are full but the work is steady." },
        { name: "Hire a third crew", what: "Take on a crew lead and two installers as employees.", risk: "Wages are owed every week from the first day.", undo: true, bestWhen: "Cash would last months and the work has held." },
      ],
      first: { title: "Change how new jobs are paid before taking on more", why: "The readiness worked out from your answers names cash first, and growing spends cash before customers pay.", thisWeek: ["Add a deposit to your proposal", "Ask for a payment as each stage finishes"], where: "financials" },
      rules: ["If cash would then last a month or more, try the overflow jobs with a subcontractor.", "If it still runs short, keep the work you have and fix collections first."],
      wouldChange: "Knowing how far ahead your crews are booked and how long your cash would last.",
      ask: { topic: "backlog", why: "It tells me whether there is room for more work." },
    };
    return { status: 200, content: JSON.stringify(again ? sound : { ...sound, answer: "Yes — you are ready to grow, go for it." }) };
  }
  const price = question.match(/\$\s?\d[\d,]*/)?.[0];
  return { status: 200, content: JSON.stringify({ answer: "It depends on how many more years you will run it and on what the payments would do to a thin month.", matters: ["t.worry", "u.cash"], causes: ["The old truck costs more in repairs than a payment would", "A payment every month is hard in a slow season"], options: [{ name: "Lease it", what: "Pay by the month and hand it back at the end.", cost: "A payment every month.", risk: "You own nothing at the end.", undo: true, bestWhen: "Cash is thin or the work may change." }, { name: "Buy it", what: price ? `Pay the ${price} once, or with a loan.` : "Pay for it once, or with a loan.", risk: "The money is gone if the work slows.", undo: false, bestWhen: "You will run it for many years and cash is steady." }], first: { title: "Write down what the old truck cost you in repairs over the last 12 months", why: "You told me cash is your worry, so the monthly cost matters more than the price.", thisWeek: ["Add up the repair bills", "Ask for one lease quote and one purchase quote"] }, rules: ["If the repairs come to more than a year of lease payments, then replace it.", "If they do not, keep the old truck another season."], wouldChange: "How long your cash would last with no money coming in." }) };
}

/**
 * A sound stand-in fits the trade (2026-11-25): when the facts carry a trade note, every piece of advice — or the
 * answer — takes the first one up: its id beside the facts it stands on, and the note's own opening words as one of
 * the causes. A reply that is not JSON passes through as it is.
 */
function withTrade(facts: string, content: string): string {
  const m = facts.match(/^\[(k\.[a-z]+\.[a-z]+)\] \(trade\) [^:\n]+: [^:\n]+: ([^\n]+?)(?: — Note:|$)/m);
  if (!m) return content;
  const cause = `In this trade, check this too: ${m[2]}`.slice(0, 215);
  try {
    const reply = JSON.parse(content) as { advice?: { basedOn?: string[]; causes?: string[] }[]; matters?: string[]; causes?: string[] };
    const take = (o: { causes?: string[] }) => {
      o.causes = [...(o.causes ?? [])];
      o.causes.splice(1, 0, cause);
    };
    if (Array.isArray(reply.advice)) {
      for (const a of reply.advice) {
        a.basedOn = [...(a.basedOn ?? []), m[1]];
        take(a);
      }
    } else if (Array.isArray(reply.matters)) {
      reply.matters = [...reply.matters, m[1]];
      take(reply);
    } else return content;
    return JSON.stringify(reply);
  } catch {
    return content;
  }
}

/**
 * The Business Health Report's reading (stage 14 part 2), written from whichever facts it is handed. For a real
 * company on the stand (its facts hold a count of clients; the bench's made-up cases do not), a sound report with two
 * lines a checker must throw out — praise with nothing to compare it to, and a figure of its own. For a bench case
 * (part 2b), a sound one: it names the late sum, settles figures that do not agree first, and says the worry back.
 */
function advisorReport(facts: string): { status: number; content: string } {
  const has = (id: string) => facts.includes(`[${id}]`);
  const pick = (...ids: string[]) => ids.filter(has);
  const real = has("r.clients");
  const lateSum = facts.match(/\[n\.owed\][^\n]*?(\$[\d,]+) of it is late/)?.[1] ?? null;
  const late = /\[n\.owed\][^\n]*is late/.test(facts);
  const worry = facts.match(/^\[t\.worry\] \(told\) [^:\n]+: ([^\n]+)$/m)?.[1] ?? null;
  const said = worry && !worry.startsWith("(left out") ? ` You told me what worries you: ${worry.replace(/ — Note:.*$/, "")}.` : "";
  const note = facts.match(/^\[(k\.[a-z]+\.[a-z]+)\] \(trade\) [^:\n]+: [^:\n]+: ([^\n]+?)(?: — Note:|$)/m);
  const cashOn = pick("n.owed", "t.worry", "t.q.terms", "u.terms", "t.q.cash", "u.cash", "u.collected");
  const first = late
    ? { area: "cash", title: `Go after ${lateSum ? `the ${lateSum}` : "the money"} that is late, oldest invoice first`, why: `It is money already earned and the nearest money you have.${note ? ` In this trade, check this too: ${note[2]}`.slice(0, 300) : ""}`, firstStep: "Call the customers on the oldest unpaid invoices this week and ask what holds the payment", basedOn: [...cashOn, ...(note ? [note[1]] : [])] }
    : { area: "cash", title: "Find out how long your money takes to come in", why: `I do not know how your customers pay you, and more work means more going out before they do.${note ? ` In this trade, check this too: ${note[2]}`.slice(0, 300) : ""}`, firstStep: "List the last 5 finished jobs with the day each was paid in full", basedOn: [...cashOn, ...(note ? [note[1]] : [])] };
  // Figures the owner gave that do not agree are settled before anything is built on them.
  const settle = has("c.jobSizeGap") ? { area: "sales", title: "Settle which of your figures is right before anything else", why: "Your typical job, your jobs a month and your monthly sales do not agree, so nothing can be built on them yet.", firstStep: "List last month's jobs with the price of each", basedOn: pick("c.jobSizeGap", "t.avgJob", "t.monthlySales", "t.jobsPerMonth") } : null;
  // Stage 16 part 2b: a past file's facts. The quiet months are taken up as a risk; a strength standing on the file
  // alone is offered too, and the checker must take it off (the past is not something working now).
  const quiet = facts.match(/^\[f\.season\] \(file\) [^:\n]+: [^\n]*?quietest ([^;]+), about (\$[\d,]+) a month/m);
  const fileAreas = [
    ...(quiet ? [{ id: "resilience", strengths: [], weaknesses: [`Your file shows ${quiet[1]} as your quietest months, about ${quiet[2]} a month: work and money dip then.`], urgency: "soon", next: "Line up work for the quiet months before they come.", basedOn: ["f.season"] }] : []),
    ...(has("f.completed.year") ? [{ id: "operations", strengths: ["Work completed rose a year apart in your file."], weaknesses: ["I cannot see how many crews carry the busy months."], urgency: "watch", next: "Write down how many crews you run in your busiest month.", basedOn: ["f.completed.year"] }] : []),
  ];
  const report = {
    summary: `The work is coming in, but how fast the money follows and what a job costs are not known yet, so what you keep cannot be judged.${said}`,
    areas: [
      { id: "cash", strengths: [], weaknesses: ["I cannot see how long a customer takes to pay after a job is finished."], urgency: "now", next: "List the last 5 finished jobs with the day each was paid in full.", basedOn: cashOn },
      { id: "profit", strengths: [], weaknesses: ["I cannot see what a job costs, so what is kept is not known."], urgency: "soon", next: "Write down labor and materials for the last 5 jobs beside their price.", basedOn: pick("u.costs", "u.jobCost", "t.q.jobCost", "n.costs") },
      { id: "sales", strengths: real ? ["You have strong sales."] : [], weaknesses: ["I cannot see how many of your proposals are won."], urgency: "watch", next: "Enter each new proposal and whether it was accepted.", basedOn: pick("r.leads", "r.proposals", "u.winRate", "n.winRate", "u.sold", "n.sold") },
      ...fileAreas,
    ],
    priorities: [
      ...(settle ? [settle] : []),
      first,
      { area: "profit", title: "Write down what the last 5 jobs cost", why: "No cost is recorded, so nobody can say what a job leaves after it is paid for.", firstStep: "Take the last 5 finished jobs and write labor and materials beside the price", basedOn: pick("u.costs", "u.jobCost", "t.q.jobCost", "n.costs", "u.profit") },
      { area: "team", title: "List what comes to you in a week and hand one kind over", why: "What only the owner can do sets how much work the company can carry, and I do not know where your week goes.", firstStep: "Keep a list for 5 working days of every question that reaches you", basedOn: pick("t.holdsBack", "u.ownerTime", "t.q.ownerTime", "t.crews") },
    ],
    consequences: ["If money keeps coming in after the work, every new job is paid for by you first.", ...(real ? ["Fixing this could add $50,000 a month."] : [])],
    plan7: ["List the last 5 finished jobs with the day each was paid", "Write labor and materials beside the price of each"],
    plan30: ["Change how new jobs are paid if the money comes late"],
    plan90: ["Look again at what the jobs left after their costs"],
  };
  return { status: 200, content: JSON.stringify(report) };
}

function completion(model: string, content: string) {
  return {
    id: `chatcmpl-fake-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content, refusal: null }, finish_reason: "stop", logprobs: null }],
    usage: { prompt_tokens: 600, completion_tokens: 400, total_tokens: 1000 },
  };
}

/** What the speech model will answer next, queued by a walk. */
const lines: { text?: string; status?: number }[] = [];

const server = http.createServer((req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "POST" && req.url?.endsWith("/__say")) {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        lines.push(JSON.parse(raw));
        send(200, { queued: lines.length });
      } catch {
        send(400, { error: { message: "bad json" } });
      }
    });
    return;
  }
  if (req.method === "POST" && req.url?.endsWith("/audio/transcriptions")) {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => {
      const body = Buffer.concat(parts);
      const head = body.toString("latin1");
      const fields = [...head.matchAll(/(?<![a-z])name="([^"]+)"/g)].map((m) => m[1]);
      const value = (name: string) => head.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`))?.[1] ?? null;
      const next = lines.shift() ?? { text: "Thank you." };
      console.log(`[fake-openai] advisor hears ${body.length} bytes → ${next.status ?? 200}`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), heard: true, bytes: body.length, fields, model: value("model"), language: value("language"), answered: next.status ?? 200 })}\n`);
      if (next.status && next.status !== 200) return send(next.status, { error: { message: "upstream failed", type: "server_error" } });
      return send(200, { text: next.text ?? "" });
    });
    return;
  }
  if (req.method === "GET" && req.url?.includes("/models")) {
    const id = decodeURIComponent(req.url.split("/models/")[1] ?? "");
    return send(200, id ? { id, object: "model" } : { object: "list", data: [{ id: "gpt-4o", object: "model" }] });
  }
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) return send(404, { error: { message: "not faked" } });
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body: { model?: string; messages?: Message[] } = {};
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { error: { message: "bad json" } });
    }
    const messages = body.messages ?? [];
    const user = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const model = body.model || "gpt-4o";
    const asked = messages.find((m) => m.role === "user" && m.content.startsWith("THE QUESTION:"))?.content;
    if (asked) {
      const question = asked.slice("THE QUESTION:\n".length).split("\n\nTHE FACTS:")[0];
      const a = advisorDecision(question, messages.some((m) => m.role === "user" && m.content.startsWith("A checker threw out your answer")), asked.includes("THE SOURCES:"), asked.split("\n\nTHE FACTS:")[1] ?? "");
      console.log(`[fake-openai] advisor answer ${a.status} ← ${JSON.stringify(question.slice(0, 60))}`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), answer: true, model, messages })}\n`);
      return send(200, { ...completion(model, withTrade(asked, a.content)), usage: { prompt_tokens: 3400, completion_tokens: 1900, total_tokens: 5300 } });
    }
    // Stage 16 part 2: what a past file's unnamed columns are. Answers as a model might — right for a Spanish "Cobrado"
    // or "Estado", and over-eager where the code must say no (a plain "Total", a date out of an address).
    const columnsMessage = messages.find((m) => m.role === "user" && m.content.startsWith("THE COLUMNS:"))?.content;
    if (columnsMessage) {
      const cols = [...columnsMessage.matchAll(/^Column (\d+): header ("(?:[^"\\]|\\.)*")/gm)].map((m) => ({ i: Number(m[1]), header: String(JSON.parse(m[2])) }));
      const useOf = (h: string) =>
        /cobrad|pagad|rec'?d|received/i.test(h) ? "collected" : /estado|etapa/i.test(h) ? "status" : /factur|inv\b/i.test(h) ? "invoiced" : /vendid|contrato/i.test(h) ? "sold" : /^total$|^monto$/i.test(h) ? "sold" : /direcci/i.test(h) ? "date" : /gasto|costo/i.test(h) ? "cost" : "none";
      const columns = cols.map((c) => ({ i: c.i, use: useOf(c.header) }));
      console.log(`[fake-openai] advisor columns ← ${cols.length} columns: ${columns.map((c) => `${c.i}=${c.use}`).join(" ")}`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), columns: true, model, messages })}\n`);
      if (cols.some((c) => /FAKE-FAIL/.test(c.header))) return send(500, { error: { message: "upstream timed out", type: "server_error" } });
      return send(200, { ...completion(model, JSON.stringify({ columns })), usage: { prompt_tokens: 420, completion_tokens: 60, total_tokens: 480 } });
    }
    const reportMessage = messages.find((m) => m.role === "user" && m.content.startsWith("THE FACTS FOR THE HEALTH REPORT:"))?.content;
    if (reportMessage) {
      const a = advisorReport(reportMessage);
      console.log(`[fake-openai] advisor health report ${a.status} ← ${reportMessage.split("\n").length - 1} facts`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), report: true, model, messages })}\n`);
      return send(200, { ...completion(model, a.content), usage: { prompt_tokens: 3600, completion_tokens: 2000, total_tokens: 5600 } });
    }
    const factsMessage = messages.find((m) => m.role === "user" && m.content.startsWith("THE FACTS:"))?.content;
    if (factsMessage) {
      const user = factsMessage;
      const a = advisorSnapshot(user, messages.some((m) => m.role === "user" && m.content.startsWith("A checker threw out your answer")));
      console.log(`[fake-openai] advisor advice ${a.status} ← ${user.split("\n").length - 1} facts`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), advice: true, model, messages })}\n`);
      return send(200, { ...completion(model, withTrade(user, a.content)), usage: { prompt_tokens: 3200, completion_tokens: 1800, total_tokens: 5000 } });
    }
    const parts = user.split("THE CONTRACTOR'S TEXT:\n");
    if (parts.length < 2) return send(404, { error: { message: "not the Advisor's prompt" } });
    const said = parts[parts.length - 1].trim();
    const a = advisorAnswer(said);
    console.log(`[fake-openai] advisor ${a.status} ← ${JSON.stringify(said.slice(0, 60))}`);
    if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), model, messages })}\n`);
    if (a.status !== 200) return send(a.status, { error: { message: "upstream timed out", type: "server_error" } });
    return send(200, completion(model, a.content));
  });
});

server.listen(PORT, "127.0.0.1", () => console.log(`[fake-openai] advisor listening on http://127.0.0.1:${PORT}/v1`));
