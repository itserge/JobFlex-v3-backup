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
