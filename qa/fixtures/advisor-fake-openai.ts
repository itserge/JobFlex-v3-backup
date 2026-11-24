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
  const attach = facts.includes("THE SOURCES:") ? { sources: ["e.irs-p538-accrual", "e.made-up-study"] } : {};
  return {
    status: 200,
    content: JSON.stringify({
      headline: second ? "Now that I know how your customers pay, the first thing to look at is the gap between paying for a job and being paid for it." : "You have steady work and a clear goal, but whether growing is safe depends on cash, and I do not yet know how your money comes in.",
      advice: [second ? { ...SNAP_ADVICE_CASH, ...attach, title: "Change how new jobs are paid before you take on more of them", basedOn: ["t.q.terms", "t.worry", "t.goal", "u.cash"], wouldChange: "How long your cash would last with no money coming in." } : { ...SNAP_ADVICE_CASH, ...attach }, SNAP_ADVICE_PHONE, SNAP_ADVICE_DEPOSIT],
      question: second ? { topic: "terms", why: "Already answered: the checker must move on to the next one." } : { topic: "terms", why: "If most of the price comes at the end, more jobs make the cash gap bigger, not smaller." },
      plan7: ["Day 1–2: list the last 5 finished jobs with the start date, the paid-in-full date and what went out in between", "Day 3: write down how each customer paid", "Day 4–7: log every new lead and how long it waited"],
      plan30: ["If money comes in slowly: change how new jobs are paid before taking on more", "If money comes in quickly: look at how full the crews are", "By then your business health score should be 85 out of 100"],
      track: ["Every invoice and every payment, so who owes you is a recorded number", "The cost of each finished job"],
    }),
  };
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
    const factsMessage = messages.find((m) => m.role === "user" && m.content.startsWith("THE FACTS:"))?.content;
    if (factsMessage) {
      const user = factsMessage;
      const a = advisorSnapshot(user, messages.some((m) => m.role === "user" && m.content.startsWith("A checker threw out your answer")));
      console.log(`[fake-openai] advisor advice ${a.status} ← ${user.split("\n").length - 1} facts`);
      if (LOG) fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), advice: true, model, messages })}\n`);
      return send(200, { ...completion(model, a.content), usage: { prompt_tokens: 3200, completion_tokens: 1800, total_tokens: 5000 } });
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
