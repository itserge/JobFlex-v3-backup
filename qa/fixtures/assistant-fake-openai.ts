// THE JOBFLEX ASSISTANT · THE FAKE MODEL (2026-11-04) — a stand-in for OpenAI's
// chat completions WITH TOOLS, for the Assistant's runs on the local stand.
// Point the stand's OPENAI_BASE_URL at it (http://127.0.0.1:4601/v1). Never a
// real key, never a real call. It plays the model's part the way the prompt
// asks: look up first, then call ONE change tool with the ids the lookup gave,
// or ask "1 or 2" when two things match. Dates come from the "Today's date is"
// line of the system prompt, so a run on any day reads the same.
//   "what's on tomorrow" / "… friday"           → schedule(that day) → the list
//   "what needs attention" / "who owes"           → today → the checks
//   "send <words>" [an email]                    → find(proposal) → send_proposal (or "1 or 2")
//   "put|move|schedule <words> on <day> [with <name>]" → find(job) + crew → schedule_job
//   "tell everybody <message>" / "text <name> <message>" → crew → text_crew
//   "remind <words>"                              → find(proposal) → payment_reminder
//   "how much did we make" / "profit"             → money(this month | last month)
//   "unsigned" / "follow up"                      → open_proposals
//   "my last|latest|newest [n] … proposals"       → find("latest [n]", proposal) → the newest (2026-12-08)
//   "build|price|estimate … deck|pergola|gazebo 12 by 16 [roof] [for <name>]" → find(any) → build_deck (slice 3)
//   "build|price|estimate <anything else> [for <name>]" → find(any) → build_estimate
//   "change …" / "make it …" / "use …"            → change_deck | change_estimate on the newest built (the system prompt's list)
//   "add|put steps … all around / all four sides" on a deck built lately → change_deck with the studio's own COMMANDS
//      (box steps on four sides), proposalId null = the newest deck; any other "add|put|take off … <a deck part>" →
//      change_deck with the words alone (the studio's rules read them) — 2026-12-07
//   "<n> percent waste", "ice and water on the whole roof", "<n> sheets of plywood", "new gutters", "a dumpster for
//      <n>" after a roof → build_roof again with replaces and only those options — 2026-12-07
//   "open|show|pull up the <name> proposal" → open_record with the name (the newest one of a trade never reaches the
//      model: lib/assistant/quickAsks answers it) — 2026-12-07
//   The Deck Studio's reader (json_object, "They said: …"): "from anywhere / every side" → box steps on four sides;
//      anything else → no commands — 2026-12-07
//   "send it"                                      → send_proposal on the newest built
//   "give me a quick overview of my business" / "brief me" → business_overview → said as the card asks (2026-12-08)
//   "have|use the (AI) desk … call [the lead|client] <Name> [and tell her <words>]" → desk_call
//   "what calls did the desk make today" / "any calls"  → desk_calls
//   "send an SMS|email to [the lead|client] <Name> that <words>" / "email <Name> that <words>" → send_message
//   POST …/2010-04-01/Accounts/<sid>/Calls.json (TWILIO_API_BASE) → a call id, nothing dialled; GET /__fake/calls → what was asked
//   (2026-12-09, part 2) "have the desk call <Name> tomorrow at 10 and tell her …" / "text <Name> tomorrow at 9 that …" → the
//   same, set for then; "note on <Name>: …" → add_note; "give <Name>'s lead to <Person>" / "I'll take <Name>" → lead_owner;
//   "mark <Name> won|lost|…" → lead_status; "close|reopen <Name>'s conversation" / "mark <Name>'s message urgent" →
//   inbox_mark; "have SmartBook offer <Name> times" / "pause SmartBook for <Name>" → smartbook; "pause the desk" … →
//   desk_switch; "ask <Name> if we can text her" → ask_text_ok; "what have I set for later" / "cancel the call to <Name>"
//   "roof … at <address> [<n> sq ft, two-story, <material>]" → build_roof; "hvac|furnace|heat pump … at <address> <n> sq ft" → build_hvac
//   "the yard at <address>" → lawn_site; "price … mowing|fertilizer … at <address> | <n> sq ft" → build_lawn (2026-11-05)
//   "what's left to choose on <project>" → selections; "<they> picked <item> for <project> from <vendor> for $N" → choose_selection;
//   "add a <name> selection to <project>[, due YYYY-MM-DD][, allowance $N]" → add_selection; "mark <stage> done on <project>" → set_stage;
//   "<inspection> on <project> passed|failed" → inspection_result (2026-11-07, part 3)
//   "start a new build for <Name>, call it <X> — septic, a well, a basement, two stories, the bank…" → start_project + the lot's answers;
//   "what's the next gate on <project>" → next_gate (2026-11-07, part 4)
//   "where are we over|what's the margin|where can I save $N on <project>" → money_plan (2026-11-07, part 5)
//   "what's funded on <project>" → draws; "request draw three on <project>" → request_draw; "the bank funded draw two on <project>" → fund_draw (2026-11-07, part 6)
//   "the lender's link|page for <project>" → lender_link (2026-11-08, part 7)
//   "what's going on with <project>" / "what's holding up <stage> on <project>" → project_overview; "what do I need to do
//   this week" / "which projects are behind|over budget|at risk" → projects_overview; the Overview's sentence
//   (json_schema "overview_line") from its facts (2026-11-09, Project Overview part 3)
//   Smart Proposal's own run (response_format json_object, no tools): a small estimate in the old draft shape.
//   Speech (POST /v1/audio/speech, the Talk mode's voice): 0.3 s of silence as an MP3, so a page plays it and goes on.
//   The voice after Jan 6 (2026-12-09, lib/sdk/speech): the Realtime API's socket at /v1/realtime answers a text with
//   0.3 s of silent 24 kHz PCM and the words back as said; Chat Completions with `modalities: ["text","audio"]` answers
//   the silent MP3 and the words. GET /__fake/speech = which ways spoke, newest last; POST {refuse: true} makes the
//   socket refuse (the next way speaks), {reset: true} forgets.
//   The Budget card's read (response_format json_schema "budget_read", 2026-11-07): words → the rules' own rows
//   (lib/projectBudgetImport), with a figure changed when the words say "fakecheck"; a picture → a lender's page.
//   The estimate reader (json_schema "quote_read", 2026-11-08, the subcontractors plan, part 2): words → the figures
//   by regex (the fixtures in qa/fixtures/docs); a PDF file part or a picture → XYZ Electric's $23,500 proposal; a
//   file named "blank" → nothing to read. The comparer (json_schema "compare_words") → two sentences from the fields.
//   The invoice reader (json_schema "invoice_read", 2026-11-09, part 5a): words → the number, the days, the amount due
//   by regex (qa/fixtures/docs/invoice-*.pdf); a PDF file part or a picture → XYZ Electric's $7,050 invoice #1187.
//   Ramp's API (/developer/v1/…, 2026-11-09, part 5a) for Bill Pay on the stand: one entity with a bill-pay account,
//   vendors made on request with an ACH account, approved bills scheduled at once; POST /__fake/ramp/pay/<billId>
//   marks one paid (Ramp paying the sub), so the walk can see the payment recorded. RAMP_API_BASE points here.
//   The permit set's requirements check (json_schema "permit_requirements", 2026-11-09, the plan set's Edit, part 2):
//   a department's list → one item per line by words (frost / wind / snow figures, a 24 x 36 sheet, "Note:" lines, the
//   site plan and footings already on the set, elevations not required, a 42-in. guard for the studio, an affidavit to
//   sign); the contractor's own words ("WHAT THE CONTRACTOR WANTS") → take out the elevations / materials, a note, the
//   septic tank on the site plan, a deeper footing for the studio. The Responses API with web_search (POST /v1/responses)
//   → Knox County's deck checklist with two cited links.
//   The Operator's new engine (2026-11-13, lib/assistant/speed): POST /v1/audio/transcriptions writes a take down as
//   the words set by POST /__fake/ears {text} ("How many proposals are waiting?" until set) and keeps what it was
//   asked (model, languages, keywords, prompt); GET /v1/models/<id> says the model is there; every chat request's
//   model, reasoning_effort and parallel_tool_calls are kept. POST /__fake/ears {refuse:[models], refuseKeywords:bool,
//   refuseChat:[models], refuseParallel:bool} makes a model answer 404 (or 400 for the keywords / the several-at-once),
//   and GET /__fake/ears reads it all back — so a check can see the ladder fall a step at a time.
//   {refuseAhead:true} (2026-12-02, the short way) answers 400 to a request that carries a look-up the engine made
//   ahead (tool_call_id "ahead_0"); every kept chat says whether it carried one (`ahead`) and how many tools it
//   was shown (`tools`). A request that offers more_tools (the fitted list) and gets a script answer naming a
//   tool it did not show is answered with a more_tools call for that tool's group instead (`more` on its chat);
//   the script never sees those exchanges.
//   {queue:[…]} gives the takes their words one by one and silence ("") after the last — a quiet room on timed
//   takes; {delayMs} is how long a take is being written down.
//   A turn told as it happens (2026-11-22, lib/assistant/stream): a chat completion asked with stream:true is the
//   same answer sent as server-sent events — each tool call's name, its arguments in halves, the words one at a
//   time, the usage when asked for — {pieceMs} apart; {refuseStream:true} answers a streamed request 400, so a
//   check can see the turn asked whole instead. Each kept chat says whether it was a stream and its max tokens.
//   Ask the plan (json_schema "plan_skim" / "plan_pick" / "plan_sheet" / "plan_answer", 2026-11-18, the project's
//   building plans): the index, the sheets that say the asked thing, a schedule's rows off the sheet's own text (or
//   the marks counted on a plan), and one list where the schedule's number wins and a different count is a check.
//   A sub's email (2026-11-18, lib/subFinder/email): the two fake electricians' websites are served here under
//   /site/… (one prints its address only on the contact page, behind Cloudflare's protection; the other in its footer),
//   and the Responses API with web_search answers "public contact email" asks — Brightline's, with a directory page
//   that really prints it; an address printed nowhere for Ridge Framing. The stand sets SUB_EMAIL_ALLOW_HOST to this
//   fake's host so the app may open it.
//   NODE_PATH="" npx --no-install tsx qa/fixtures/assistant-fake-openai.ts     (FAKE_OPENAI_PORT, default 4601)
import http from "node:http";
import * as WSModule from "ws";
import type { ServerOptions, WebSocketServer as WSServerType } from "ws";
// (under tsx the named export may come through as `Server` only)
const WSServer = ((WSModule as unknown as { WebSocketServer?: unknown }).WebSocketServer ?? (WSModule as unknown as { Server: unknown }).Server) as new (o: ServerOptions) => WSServerType;
/** Which ways spoke on the stand (lib/sdk/speech), newest last — GET /__fake/speech. */
const fakeSpeech: Array<{ way: "realtime" | "chat" | "old"; text: string }> = [];
let speechRefuses = false;
import { CATALOG } from "../../src/lib/assistant/catalog.generated";
import { readBudgetText } from "../../src/lib/projectBudgetImport";

const PORT = Number(process.env.FAKE_OPENAI_PORT || 4601);
/** The Operator's new engine on the stand: what the ears "hear", which models refuse, and what was asked of them. */
const ears: { text: string; queue: string[] | null; delayMs: number; refuse: string[]; refuseKeywords: boolean; refuseChat: string[]; refuseParallel: boolean; refuseStream: boolean; refuseAhead: boolean; pieceMs: number; heard: Array<{ model: string; languages: string[]; language: string | null; keywords: string[]; prompt: boolean }>; chats: Array<{ model: string; effort: string | null; parallel: boolean | null; temperature: number | null; systemStart: string; stream: boolean; maxTokens: number | null; ahead: boolean; tools: number; more?: boolean }> } = {
  text: "How many proposals are waiting?",
  queue: null,
  delayMs: 0,
  refuse: [],
  refuseKeywords: false,
  refuseChat: [],
  refuseParallel: false,
  refuseStream: false,
  refuseAhead: false,
  pieceMs: 0,
  heard: [],
  chats: [],
};
/** A form field of a multipart body read as text (the audio's bytes are noise around it; the fields survive). */
const formFields = (raw: string, name: string): string[] => [...raw.matchAll(new RegExp(`name="${name.replace(/[[\]]/g, "\\$&")}"\r\n\r\n([^\r]*)\r\n`, "g"))].map((m) => m[1]);
/** 0.3 s of silence, 24 kHz mono MP3 (ffmpeg anullsrc). */
const SILENT_MP3 = Buffer.from("SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYyLjMuMTAwAAAAAAAAAAAAAAD/84TAAAAAAAAAAAAASW5mbwAAAA8AAAAPAAAGYAAtLS0tLS08PDw8PDw8S0tLS0tLWlpaWlpaWmlpaWlpaWl4eHh4eHiHh4eHh4eHlpaWlpaWlqWlpaWlpbS0tLS0tLTDw8PDw8PD0tLS0tLS4eHh4eHh4fDw8PDw8PD///////8AAAAATGF2YzYyLjExAAAAAAAAAAAAAAAAJANgAAAAAAAABmBrl8IEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/80TEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TEUwAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TEpgAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TErAAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80TErAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80TErAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=", "base64");
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type Msg = { role: string; content?: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };

let seq = 0;
const callId = () => `call_${++seq}`;

function todayOf(system: string): Date {
  const m = /Today's date is (\d{4})-(\d{2})-(\d{2})/.exec(system);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : new Date();
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
function dayFrom(text: string, today: Date): string {
  if (/\btomorrow\b/.test(text)) return iso(new Date(today.getTime() + 86_400_000));
  if (/\btoday\b/.test(text)) return iso(today);
  const i = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(text));
  if (i < 0) return iso(new Date(today.getTime() + 86_400_000));
  const d = new Date(today);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== i);
  return iso(d);
}
function subject(text: string): string {
  return text
    // ("send the Smith proposal after the visit": what follows the "after" is not in any title)
    .replace(/\b(after|before|once|when)\b.*$/i, " ")
    .replace(/\b(send|put|move|schedule|remind|the|a|an|proposal|on|to|for|with \w+|about|payment|please|it|job)\b/gi, " ")
    .replace(new RegExp(`\\b(${DAYS.join("|")}|tomorrow|today)\\b`, "gi"), " ")
    .replace(/\S+@\S+/g, " ")
    .replace(/[^a-z0-9 ]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reply(content: string | null, calls?: ToolCall[]) {
  return {
    id: `chatcmpl-fake-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: "fake-assistant",
    choices: [{ index: 0, message: { role: "assistant", content, ...(calls ? { tool_calls: calls } : {}) }, finish_reason: calls ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}
/** The same completion as OpenAI streams it (server-sent events): the role, each tool call's name and then its
 *  arguments in two halves, the words one at a time, the finish, the usage when asked for, [DONE] — `pieceMs` apart. */
function streamOut(res: http.ServerResponse, whole: ReturnType<typeof reply>, pieceMs: number, usage: boolean): void {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  const base = { id: whole.id, object: "chat.completion.chunk", created: whole.created, model: whole.model };
  const piece = (delta: unknown, finish: string | null = null) => ({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] });
  const msg = whole.choices[0].message as { content: string | null; tool_calls?: ToolCall[] };
  const pieces: unknown[] = [piece({ role: "assistant", content: "" })];
  for (const [i, c] of (msg.tool_calls ?? []).entries()) {
    pieces.push(piece({ tool_calls: [{ index: i, id: c.id, type: "function", function: { name: c.function.name, arguments: "" } }] }));
    const half = Math.ceil(c.function.arguments.length / 2);
    for (const part of [c.function.arguments.slice(0, half), c.function.arguments.slice(half)]) if (part) pieces.push(piece({ tool_calls: [{ index: i, function: { arguments: part } }] }));
  }
  for (const word of msg.content?.match(/\S+\s*/g) ?? []) pieces.push(piece({ content: word }));
  pieces.push(piece({}, whole.choices[0].finish_reason));
  if (usage) pieces.push({ ...base, choices: [], usage: whole.usage });
  let at = 0;
  const next = () => {
    if (at >= pieces.length) {
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    res.write(`data: ${JSON.stringify(pieces[at++])}\n\n`);
    if (pieceMs) setTimeout(next, pieceMs);
    else setImmediate(next);
  };
  next();
}
const call = (name: string, args: unknown) => reply(null, [{ id: callId(), type: "function", function: { name, arguments: JSON.stringify(args) } }]);

/** What the model "said" for this request so far: the tool results after the last user message, by tool name. */
function soFar(messages: Msg[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  let last = -1;
  messages.forEach((m, i) => { if (m.role === "user") last = i; });
  const names = new Map<string, string>();
  for (const m of messages.slice(last + 1)) {
    for (const c of m.tool_calls ?? []) names.set(c.id, c.function.name);
    if (m.role === "tool" && m.tool_call_id) {
      try { out.set(names.get(m.tool_call_id) ?? "?", JSON.parse(m.content ?? "null")); } catch { out.set(names.get(m.tool_call_id) ?? "?", null); }
    }
  }
  return out;
}

type Found = { proposals?: Array<{ id: string; title: string; client: string | null; total: string }>; jobs?: Array<{ id: string; title: string; client: string | null; proposalId: string | null }>; workers?: Array<{ id: string; name: string }>; clients?: Array<{ id: string; name: string }>; leads?: Array<{ id: string; name: string }> };

/** Smart Proposal's estimate, in the old quote-draft shape lib/estimate/legacy-estimate reads. */
function fakeEstimate(prompt: string) {
  const type = /Project type: ([^\n]+)/.exec(prompt)?.[1]?.trim() || "Job";
  const roof = /roof/i.test(type), fence = /fence/i.test(type);
  const lineItems = roof
    ? [
        { name: "Tear-off and disposal, one layer", measurementType: "unit", quantity: 22, unitPrice: 95, materialCost: 20, laborCost: 75, total: 2090 },
        { name: "Architectural shingles", measurementType: "unit", quantity: 22, unitPrice: 240, materialCost: 150, laborCost: 90, total: 5280 },
        { name: "Synthetic underlayment", measurementType: "unit", quantity: 22, unitPrice: 45, materialCost: 30, laborCost: 15, total: 990 },
        { name: "Drip edge and flashing", measurementType: "fixed", fixedPrice: 650, total: 650 },
      ]
    : fence
      ? [
          { name: "Cedar privacy fence, 6 ft", measurementType: "linearft", quantity: 150, unitPrice: 38, materialCost: 22, laborCost: 16, total: 5700 },
          { name: "Walk gate", measurementType: "unit", quantity: 1, unitPrice: 450, materialCost: 280, laborCost: 170, total: 450 },
        ]
      : [
          { name: `${type} — materials`, measurementType: "fixed", fixedPrice: 2400, total: 2400 },
          { name: `${type} — labor`, measurementType: "hour", quantity: 24, unitPrice: 85, total: 2040 },
        ];
  return { title: `${type} estimate`, summary: `${type}, priced on the stand.`, scope: ["Prepare the site", "Do the work", "Clean up and haul away"], pricing: { lineItems, notes: ["A fake estimate from the stand's model."] }, timeline: "3 days" };
}
type Crew = { workers: Array<{ id: string; name: string; texts: boolean }> };

function answer(body: { messages: Msg[] }) {
  const messages = body.messages ?? [];
  const system = messages.find((m) => m.role === "system")?.content ?? "";
  // A numbered reply to the morning briefing's projects (Project Overview part 2, 2026-11-09) asks "<question> on <project>
  // (project id …)": the words are matched as said, the project found by its name like any other.
  const user = ([...messages].reverse().find((m) => m.role === "user")?.content ?? "").replace(/\s*\(project id [a-z0-9]+\)\.?$/i, "");
  const text = user.toLowerCase();
  const today = todayOf(system);
  const done = soFar(messages);

  for (const [, v] of done) {
    const o = v as { notAllowed?: string; notDone?: string; error?: string } | null;
    if (o?.notAllowed) return reply(o.notAllowed);
    if (o?.notDone) return reply(o.notDone);
    if (o?.error) return reply(`That didn't work: ${o.error}`);
  }

  // A numbered row the Operator has no tool for (Project Overview part 3): "What can I do about this: <row> on <project>".
  const aboutQ = /^What can I do about this: (.+?) on (.+?)\.?$/i.exec(user);
  if (aboutQ) return reply(`"${aboutQ[1]}" needs someone there — I can't fix it from here. Open ${aboutQ[2]} to see who flagged it, or tell me what to send them.`);

  // VOICE CONTROL, PART 2 (2026-12-09): a call or a message at its own time, notes, a lead given or moved, the Inbox's
  // buttons, SmartBook, the desk's switches, "can we text you?", what is set for later. Before part 1's rules: "call
  // Olga tomorrow at 10" would not match its "call <Name> [and tell her …]" to the end.
  const said2 = user.trim().replace(/[.?!]+$/, "");
  const at2 = (t: string): string | null => {
    const h = /\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(t);
    if (!h) return null;
    const hour = +h[1] % 12 + (h[3]?.toLowerCase() === "pm" || (!h[3] && +h[1] < 8) ? 12 : 0);
    return `${String(hour).padStart(2, "0")}:${h[2] ?? "00"}`;
  };
  const NAME2 = "([A-Z][\\w'-]*(?:\\s+[A-Z][\\w'-]*)?)";
  const laterCall = new RegExp(`\\b(?:[Hh]ave|[Uu]se)\\b.*\\b[Dd]esk\\b.*?\\bcall\\s+(?:the\\s+)?(?:(lead|client)\\s+)?${NAME2}\\s+((?:tomorrow|today|on \\w+day|\\w+day)\\s+at\\s+[\\d:]+\\s*(?:am|pm)?)(?:\\s+(?:and|to)\\s+(?:tell|ask|say|remind)\\s*(?:her|him|them)?\\s*(?:that\\s+|about\\s+)?(.+))?$`, "i").exec(said2);
  if (laterCall) {
    const what = laterCall[4]?.trim() ?? "";
    return call("desk_call", { name: laterCall[2], who: laterCall[1]?.toLowerCase() ?? null, id: null, ask: what ? `${what[0].toUpperCase()}${what.slice(1)}.` : null, date: dayFrom(laterCall[3].toLowerCase(), today), time: at2(laterCall[3]) ?? "10:00" });
  }
  const laterText = new RegExp(`^(?:[Tt]ext|[Ee]-?mail)\\s+(?:the\\s+)?(?:(lead|client)\\s+)?${NAME2}\\s+((?:tomorrow|today|on \\w+day|\\w+day)\\s+at\\s+[\\d:]+\\s*(?:am|pm)?)\\s+(?:that\\s+)?(.+)$`).exec(said2);
  if (laterText) {
    const first = laterText[2].split(/\s+/)[0];
    return call("send_message", { name: laterText[2], who: laterText[1] ?? null, id: null, channel: /^e/i.test(said2) ? "email" : "text", subject: null, message: `Hi ${first} — ${laterText[4].trim()}.`, date: dayFrom(laterText[3].toLowerCase(), today), time: at2(laterText[3]) ?? "09:00" });
  }
  const note2 = new RegExp(`^(?:[Aa]dd a |[Pp]ut a )?[Nn]ote (?:on|to|for) (?:the\\s+)?(?:(lead|client)\\s+)?${NAME2}(?:'s (?:lead|record))?(?::\\s*|\\s+that\\s+|\\s+—\\s*)(.+)$`).exec(said2);
  if (note2) return call("add_note", { name: note2[2], who: note2[1] ?? null, id: null, note: `${note2[3][0].toUpperCase()}${note2[3].slice(1)}.` });
  const give2 = new RegExp(`^(?:[Gg]ive|[Aa]ssign|[Hh]and)\\s+(?:the\\s+)?${NAME2}(?:'s)?\\s+lead\\s+(?:over\\s+)?to\\s+${NAME2}$`).exec(said2);
  const own2 = (x: string) => x.replace(/'s$/i, "");
  if (give2) return call("lead_owner", { name: own2(give2[1]), id: null, to: give2[2] });
  const take2 = new RegExp(`^I'?ll take (?:the\\s+)?${NAME2}(?:'s)?(?: lead)?$`).exec(said2);
  if (take2) return call("lead_owner", { name: own2(take2[1]), id: null, to: "me" });
  const status2 = new RegExp(`^[Mm]ark (?:the\\s+)?${NAME2}(?:'s)?(?: lead)? (contacted|quoted|won|lost|archived)$`).exec(said2);
  if (status2) return call("lead_status", { name: own2(status2[1]), id: null, status: status2[2] });
  const mark2 = new RegExp(`^(?:([Cc]lose|[Rr]eopen)\\s+${NAME2}'s (?:conversation|thread|messages?)|[Mm]ark\\s+${NAME2}'s (?:conversation|thread|message) (urgent|not urgent))$`).exec(said2);
  if (mark2) {
    const m = done.get("inbox_mark") as { say?: string } | undefined;
    if (m?.say) return reply(m.say);
    const mark = mark2[1] ? mark2[1].toLowerCase() : mark2[4] === "urgent" ? "urgent" : "not_urgent";
    return call("inbox_mark", { name: mark2[2] ?? mark2[3], who: null, id: null, mark });
  }
  const book2 = new RegExp(`^(?:[Hh]ave SmartBook offer (?:the\\s+)?${NAME2} times|[Pp]ause SmartBook for (?:the\\s+)?${NAME2})$`).exec(said2);
  if (book2) return call("smartbook", { name: book2[1] ?? book2[2], id: null, step: book2[1] ? "offer" : "pause" });
  if (/^(?:pause the (?:ai )?desk|turn the (?:ai )?desk back on|turn (?:on|off) call ?backs|have the desk call new leads after \d+ minutes|stop the desk calling new leads)$/i.test(said2)) {
    const n = /after (\d+) minutes/i.exec(said2);
    const which = /call ?backs/i.test(said2) ? "call_backs" : /new leads/i.test(said2) ? "lead_calls" : "desk";
    const on = which === "desk" ? /back on/i.test(said2) : which === "call_backs" ? /turn on/i.test(said2) : !/^stop/i.test(said2);
    return call("desk_switch", { which, on, minutes: n ? Number(n[1]) : null });
  }
  const ask2 = new RegExp(`^[Aa]sk (?:the\\s+)?(?:(lead|client)\\s+)?${NAME2} if we (?:can|may) text (?:her|him|them)$`).exec(said2);
  if (ask2) return call("ask_text_ok", { name: ask2[2], who: ask2[1] ?? null, id: null });
  if (/\bset for later\b|^cancel the (?:call|message|text) to /i.test(said2)) {
    const r = done.get("reminders") as { reminders: Array<{ id: string; what: string; when: string | null }>; later?: Array<{ id: string; what: string; when: string | null }> } | undefined;
    if (!r) return call("reminders", {});
    const later = r.later ?? [];
    if (/^cancel/i.test(said2)) {
      if (done.get("cancel_reminder")) return reply("Called off — nothing went.");
      const who = /to (\w+)/i.exec(said2)?.[1]?.toLowerCase() ?? "";
      const hit = later.find((x) => x.what.toLowerCase().includes(who));
      if (!hit) return reply("Nothing like that is set for later.");
      return call("cancel_reminder", { reminderId: hit.id });
    }
    return reply(later.length ? later.map((x) => `${x.when}: ${x.what}`).join("; ") : "Nothing is set for later.");
  }

  // VOICE CONTROL, PART 1 (2026-12-08): the business in one breath, the AI desk's calls — placed and read — and a
  // text or an email to a client or a lead. Before every other rule: "call", "text", "email" and "today" are words
  // the older rules below read their own way.
  if (/\b(overview|rundown|brief me|where do we stand|how'?s (?:my|the|our) (?:business|company))\b/.test(text) && !/\bprojects?\b/.test(text)) {
    const o = done.get("business_overview") as { inOneBreath: string; moved?: { better?: string[]; worse?: string[] }; first: string | null; waitingOnYou?: string[] } | undefined;
    if (!o) return call("business_overview", {});
    const moved = o.moved?.better?.[0] ?? o.moved?.worse?.[0] ?? null;
    return reply([o.inOneBreath, moved ? `${moved}.` : null, o.first ? `First: ${o.first}` : "Nothing is waiting on you right now.", o.waitingOnYou?.length ? `Also waiting on you: ${o.waitingOnYou.join("; ")}.` : null].filter(Boolean).join(" "));
  }
  const said = user.trim().replace(/[.?!]+$/, "");
  const deskCall = /\b(?:[Hh]ave|[Uu]se|[Gg]et|[Aa]sk)\b.*\b[Dd]esk\b.*?\bcall\s+(?:the\s+)?(?:(lead|client)\s+)?([A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?)(?:\s+(?:and|to)\s+(?:tell|ask|say)\s*(?:her|him|them)?\s*(?:that\s+)?(.+))?$/.exec(said);
  if (deskCall) {
    const what = deskCall[3]?.trim() ?? "";
    return call("desk_call", { name: deskCall[2], who: deskCall[1] ?? null, id: null, ask: what ? `${what[0].toUpperCase()}${what.slice(1)}.` : null, date: null, time: null });
  }
  if (/\bcalls?\b/.test(text) && /\bdesk\b|\bany (?:new |missed )?calls\b/.test(text)) {
    const d = done.get("desk_calls") as { canCallNow: string; count: number; calls: string[] } | undefined;
    if (!d) return call("desk_calls", { which: /\btoday\b/.test(text) ? "today" : "recent", name: null });
    // (each line is "when · who · how long · what" — said as a sentence, the way the model would)
    const told = d.calls.map((l) => {
      const [when, who, ...rest] = l.split(" · ");
      return `${who[0].toUpperCase()}${who.slice(1)} (${when})${rest.length ? ` — ${rest.join(", ")}` : ""}.`;
    });
    return reply(d.count ? `${d.count} desk call${d.count === 1 ? "" : "s"}. ${told.join(" ")}` : "The desk has no calls on record yet.");
  }
  const msgTo = /^(?:[Pp]lease\s+)?(?:[Ss]end\s+an?\s+(SMS|sms|text|e-?mail)(?:\s+message)?\s+to|([Ee]-?mail))\s+(?:the\s+)?(?:(lead|client)\s+)?([A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?)\s*(?:\s+that\s+|:\s*|\s+and\s+(?:say|tell\s+(?:her|him|them))\s+(?:that\s+)?)(.+)$/.exec(said);
  if (msgTo) {
    const channel = /mail/i.test(msgTo[1] ?? msgTo[2] ?? "") ? "email" : "text";
    const first = msgTo[4].split(/\s+/)[0];
    return call("send_message", { name: msgTo[4], who: msgTo[3] ?? null, id: null, channel, subject: null, message: `Hi ${first} — ${msgTo[5].trim()}.`, date: null, time: null });
  }

  // The company pulse (Smart CRM part 7, 2026-11-10): "how was last week", "how fast do we answer new leads",
  // "what's our win rate" — before the money rule, which would answer "how did we do" with the month's totals.
  if (/\b(how was (last|this) week|company pulse|win rate|who closes best|how fast do we (answer|reply)|speed to lead)\b/.test(text)) {
    const cp = done.get("company_pulse") as { summary: string; speedToLead?: { firstReply: string; stillWaiting: string[] }; winRate?: { bySalesperson: string[] }; worthALook?: string[] } | undefined;
    if (!cp) return call("company_pulse", { period: /last week/.test(text) ? "last-week" : /this week/.test(text) ? "week" : /90|quarter/.test(text) ? "90d" : "30d" });
    return reply([cp.summary, cp.winRate?.bySalesperson.length ? `By salesperson: ${cp.winRate.bySalesperson.join("; ")}.` : null, cp.speedToLead?.stillWaiting.length ? `Still waiting: ${cp.speedToLead.stillWaiting.join("; ")}.` : null, ...(cp.worthALook ?? [])].filter(Boolean).join(" "));
  }

  // The estimators by voice (2026-11-05): a roof, HVAC or lawn care at an address — before the generic build rule,
  // which would price them with Smart Proposal. The address: "at 14 Oak St, Tacoma WA" / "address: …".
  // "14 Oak St, Tacoma WA" — up to the end, a sentence's end, or the next ", 2,400 …" / ", the lawn …" clause.
  const addrOf = (t: string) => /\b(?:address is|address:|here'?s the address:?|the property is|the yard at|the house at|at|for|of)\s+(\d+\s+[A-Za-z][A-Za-z0-9 .]*?(?:,\s*[A-Za-z][A-Za-z .]*?)?(?:,?\s+[A-Z]{2}\b)?)(?=\s*(?:,\s*(?:\d|the\b|and\b|with\b|a\b|about\b)|\.\s|$))/i.exec(t)?.[1]?.trim() ?? null;
  const sqftOf = (t: string) => { const m = /([\d,]{3,7})\s*(?:sq\.?\s*ft|square f(?:ee|oo)t|sqft)/i.exec(t); return m ? Number(m[1].replace(/,/g, "")) : null; };
  const storeysOf = (t: string) => { const m = /\b(one|two|three|1|2|3)[- ](?:stor(?:e)?y|stories|floors?)\b/i.exec(t); return m ? ({ one: 1, two: 2, three: 3 } as Record<string, number>)[m[1].toLowerCase()] ?? Number(m[1]) : null; };
  const builtTrade = (trade: string) => new RegExp(`proposalId=(\\S+) · "[^"]*" · ${trade} \\(change it`).exec(system)?.[1] ?? null;
  const isChange = /^\s*(change|make it|make|use|the (best|good|better) one|go with)\b/.test(text);
  const ROOF_OPTION_WORDS = /\bwaste\b|\bice (?:and|&) water\b|\bplywood\b|\bgutters?\b|\bunderlayment\b|\bfelt\b|\bpermit\b|\bdumpster\b|\bfascia\b|\bdrip edge\b|\bchimneys?\b|\bskylights?\b/;
  const roofOptionsOf = (t: string, said: string) => {
    const n = (re: RegExp) => {
      const m = re.exec(t);
      return m ? Number(m[1]) : null;
    };
    const dumpster = /\bdumpster for \$?(\d+)/.exec(t);
    void said;
    return {
      wastePct: n(/\b(\d+) ?(?:percent|%) waste\b/),
      iceWater: /\bno ice (?:and|&) water\b/.test(t) ? "none" : /\bice (?:and|&) water (?:on|over) the (?:whole|entire) (?:roof|deck)\b|\bfull ice (?:and|&) water\b/.test(t) ? "full" : /\bice (?:and|&) water\b/.test(t) ? "eaves_valleys" : null,
      underlayment: /\b((?:30|15) (?:lb|pound) felt|synthetic|peel and stick)\b/.exec(t)?.[1] ?? null,
      plywoodSheets: n(/\b(\d+) sheets? of (?:plywood|decking)\b/),
      gutters: /\bnew gutters\b|\breplace the gutters\b/.test(t) ? "replace" : /\bleave the gutters\b/.test(t) ? "none" : null,
      fascia: /\bno fascia\b/.test(t) ? false : /\b(?:new|replace the) fascia\b/.test(t) ? true : null,
      dripEdge: /\bno drip edge\b/.test(t) ? false : null,
      chimneys: n(/\b(\d+) chimneys?\b/),
      skylights: n(/\b(\d+) skylights?\b/),
      permit: n(/\bpermit (?:for|of|is|at) \$?(\d+)/),
      extras: dumpster ? [{ name: "Dumpster", qty: 1, unit: "lot", unitPrice: Number(dumpster[1]), kind: "material" }] : null,
    };
  };
  const ROOF_WORDS = /\b(standing.?seam|metal panel|metal|3.?tab|three.?tab|impact|designer|concrete tile|clay tile|tile|cedar shake|shake|synthetic slate|slate|tpo|epdm|membrane|architectural(?: shingles?)?|shingles?)\b/i;
  // A change names the trade by its "built lately" line, not by a trade word: "make it standing seam" after a roof,
  // "the best one" after HVAC, "every other week" after a lawn.
  if (((/\broof\b/.test(text) && addrOf(user)) || (isChange && builtTrade("roof") && ROOF_WORDS.test(user))) && !/\b(deck|pergola)\b/.test(text)) {
    const material = ROOF_WORDS.exec(user)?.[1] ?? null;
    const layers = /\b(two|2|three|3) layers?\b/i.exec(text);
    return call("build_roof", { address: addrOf(user), clientId: null, leadId: null, material, existing: /\bnow\b.*\b(metal|tile|shake)\b/.exec(text)?.[1] ?? null, storeys: storeysOf(text), homeSqft: sqftOf(text), tearOffLayers: layers ? ({ two: 2, three: 3 } as Record<string, number>)[layers[1]] ?? Number(layers[1]) : null, replaces: isChange ? builtTrade("roof") : null, ...roofOptionsOf(text, user) });
  }
  // What a hand sets on the roof page, said after a roof was built (2026-12-07): the roof again, with only those.
  if (builtTrade("roof") && ROOF_OPTION_WORDS.test(text) && !/\b(deck|pergola|gazebo)\b/.test(text)) {
    return call("build_roof", { address: null, clientId: null, leadId: null, material: null, existing: null, storeys: null, homeSqft: null, tearOffLayers: null, replaces: builtTrade("roof"), ...roofOptionsOf(text, user) });
  }
  if ((/\b(hvac|furnace|heat pump|air condition|a\/?c unit|new ac\b|mini.?split|ductless|water heater|new system)\b/.test(text) && addrOf(user)) || (isChange && builtTrade("HVAC") && /\b(best|good|better|premium|value|cheapest|heat pump|furnace|system|unit|1|2|3)\b/.test(text))) {
    const job = /water heater/.test(text) ? "water-heater" : /mini.?split|ductless/.test(text) ? "ductless" : /furnace only|just the furnace|new furnace/.test(text) ? "replace-furnace" : /add (ac|cooling|air)/.test(text) ? "add-ac" : /convert|heat pump conversion/.test(text) ? "heat-pump-conversion" : /outdoor unit|condenser only|just the (ac|condenser)/.test(text) ? "replace-outdoor" : "replace-system";
    const tier = /\b(best|premium)\b/.test(text) ? "best" : /\b(good|cheapest|value)\b/.test(text) ? "good" : /\bbetter\b/.test(text) ? "better" : null;
    const year = /\bbuilt (?:in )?(19\d\d|20\d\d)\b/.exec(text);
    return call("build_hvac", { address: addrOf(user), clientId: null, leadId: null, job, sqft: sqftOf(text), storeys: storeysOf(text), yearBuilt: year ? Number(year[1]) : null, existing: null, gas: /\bno gas\b|all.?electric/.test(text) ? false : null, outdoorKind: /heat pump/.test(text) && !/conversion/.test(text) ? "heat-pump" : null, tier, replaces: isChange ? builtTrade("HVAC") : null });
  }
  if ((/\b(lawn|mow|mowing|yard|landscap)\w*\b/.test(text) && (addrOf(user) || sqftOf(text))) || (isChange && builtTrade("lawn") && /\b(week|mow|fertiliz|aerat|cleanup|mulch|snow|gutter|shrub|hedge)\w*\b/.test(text))) {
    // "the yard at …" alone reads it; "price …" prices it.
    if (!/\b(price|estimate|quote|mow|mowing|fertiliz|aerat|cleanup|mulch)\w*\b/.test(text) && addrOf(user)) return call("lawn_site", { address: addrOf(user) });
    const services = ([["mow", /\bmow/], ["fert", /fertiliz/], ["aerate", /aerat/], ["overseed", /overseed/], ["dethatch", /dethatch/], ["springCleanup", /spring clean/], ["fallCleanup", /fall (leaf )?clean/], ["mulch", /mulch/], ["bedWeeding", /bed weed/], ["shrubs", /shrub/], ["hedges", /hedge/], ["irrigationStart", /sprinkler start|start.?up/], ["irrigationBlowout", /blowout|winteriz/], ["gutters", /gutter/], ["snow", /snow/]] as const).filter(([, re]) => re.test(text)).map(([id]) => id);
    const beds = /([\d,]{2,6})\s*(?:sq\.?\s*ft|square feet)\s*(?:of )?beds?/i.exec(user);
    return call("build_lawn", { address: addrOf(user), lawnSqft: sqftOf(text), bedSqft: beds ? Number(beds[1].replace(/,/g, "")) : null, clientId: null, leadId: null, frequency: /every other week|bi.?weekly|every two weeks/.test(text) ? "biweekly" : /weekly|every week/.test(text) ? "weekly" : null, services: services.length ? services : null, fertRounds: null, mulchDepthIn: null, stories: storeysOf(text), snowPushes: null, replaces: isChange ? builtTrade("lawn") : null });
  }

  // Spec §11 (2026-11-06): several changes in one sentence — "put X on Thursday with Mike and tell Mike to bring the
  // ladder". The engine answers a planned change with { planned: true } and asks for the next; the second step is the
  // crew text; with both planned, a short sentence ends the turn.
  const hourOf = (t: string): string | null => {
    const h = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/.exec(t);
    return h ? `${String((+h[1] % 12) + (h[3] === "pm" ? 12 : 0)).padStart(2, "0")}:${h[2] ?? "00"}` : null;
  };
  const planned = (name: string) => Boolean((done.get(name) as { planned?: boolean } | undefined)?.planned);
  if (planned("schedule_job") || planned("book_visit")) {
    if (planned("text_crew")) return reply("Both are planned — say yes and I'll do them in order.");
    const next = /\band (?:tell|text) (\w+) (?:to )?(.+)$/i.exec(user);
    if (next) {
      const c = done.get("crew") as Crew | undefined;
      if (!c) return call("crew", {});
      const w = c.workers.find((x) => x.name.toLowerCase().startsWith(next[1].toLowerCase()));
      return call("text_crew", { workerIds: w ? [w.id] : null, message: next[2].trim().replace(/[.]$/, "") });
    }
    return reply("Planned — say yes to do it.");
  }
  // Spec §12 (2026-11-06): the business questions — job profit and spending — answered from the tools' figures.
  if (/\b(losing money|making money|job profit|open jobs doing)\b/.test(text)) {
    const r = done.get("jobs_money") as { which: string; jobs: Array<{ title: string; profit: string; cost: string }>; note: string } | undefined;
    const which = /losing/.test(text) ? "losing" : /open/.test(text) ? "open" : "best";
    if (!r) return call("jobs_money", { which });
    return reply(r.jobs.length ? r.jobs.map((j) => `${j.title}: profit ${j.profit} (cost ${j.cost})`).join("; ") : r.note);
  }
  if (/\bspen[dt]\b|\bspending\b/.test(text)) {
    const r = done.get("spending") as { period: string; total: string; byCategory: Array<{ category: string; amount: string }>; receipts: number } | undefined;
    const cat = /\bon ([a-z]+)/.exec(text)?.[1] ?? null;
    const period = /last month/.test(text) ? "last_month" : /this month/.test(text) ? "this_month" : "last_30_days";
    if (!r) return call("spending", { period, category: cat && !/^(what|the|it)$/.test(cat) ? cat : null });
    return reply(r.receipts ? `${r.period}: ${r.total} — ${r.byCategory.map((c) => `${c.category} ${c.amount}`).join(", ")}.` : `Nothing booked ${r.period.startsWith("the") ? "in " : "for "}${r.period}.`);
  }

  // "Who do we have for carpentry?" → contractors(trade) → the names.
  const whoFor = /\b(?:who do we have|which \w+ do we use|list our contractors)(?: for ([a-z ]+?))?\s*\??$/i.exec(user);
  if (whoFor) {
    const r = done.get("contractors") as { contractors?: Array<{ name: string; trade: string | null }> } | undefined;
    if (!r) return call("contractors", { trade: whoFor[1]?.trim() ?? null });
    const cs = r.contractors ?? [];
    return reply(cs.length ? `${cs.map((c) => `${c.name}${c.trade ? ` (${c.trade})` : ""}`).join(", ")}.` : "Nobody on the list yet.");
  }
  // Contractors (2026-11-07): "ask the framers for a quote on the Lee house framing" → ask_quotes; "any quotes back on
  // the framing" → quotes; "award the framing to Ridge Framing" → award_quote. The project comes from the records
  // or a find; the stand's drive names it outright.
  const askQ = /\bask (?:the )?([a-z]+?s?)\b.*?\bfor a quote on (?:the )?(.+?) (?:framing|foundation|roof|plumbing|electrical|drywall|finishes|site work|stage|work)\b/i.exec(user);
  if (askQ && !done.has("ask_quotes")) {
    const stage = /\b(framing|foundation|roof|plumbing|electrical|drywall|finishes|site work)\b/i.exec(user)?.[1] ?? null;
    const found = done.get("find") as Found | undefined;
    const pid = found?.projects?.[0]?.id ?? null;
    if (!pid) return call("find", { query: askQ[2].trim(), kind: "project" });
    return call("ask_quotes", { projectId: pid, stage, trade: askQ[1].replace(/s$/, ""), contractors: null });
  }
  if (done.has("ask_quotes")) return reply("Asked — say yes and the requests go out.");
  const anyQ = /\b(any quotes|who quoted|quotes back|what did .* quote)\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (anyQ) {
    const r = done.get("quotes") as { quotes?: Array<{ contractor: string; status: string; amount: number | null; best: boolean }> } | undefined;
    if (!r) {
      const found = done.get("find") as Found | undefined;
      const pid = found?.projects?.[0]?.id ?? null;
      if (!pid) return call("find", { query: anyQ[2].trim().replace(/\b(framing|foundation|roof)\b/i, "").trim(), kind: "project" });
      return call("quotes", { projectId: pid, stage: /\b(framing|foundation|roof)\b/i.exec(user)?.[1] ?? null });
    }
    const qs = r.quotes ?? [];
    return reply(qs.length ? qs.map((q) => `${q.contractor}: ${q.status === "QUOTED" && q.amount != null ? `$${q.amount.toLocaleString("en-US")}${q.best ? " (lowest)" : ""}` : q.status.toLowerCase()}`).join("; ") + "." : "No quotes yet.");
  }
  const awardQ = /\baward (?:the )?(\w+) (?:on (?:the )?(.+?) )?to ([A-Z][\w ]+?)\s*$/i.exec(user);
  if (awardQ && !done.has("award_quote")) {
    const found = done.get("find") as Found | undefined;
    const pid = found?.projects?.[0]?.id ?? null;
    if (!pid) return call("find", { query: (awardQ[2] ?? "").trim() || "house", kind: "project" });
    return call("award_quote", { projectId: pid, contractor: awardQ[3].trim(), stage: awardQ[1] });
  }
  if (done.has("award_quote")) return reply("Planned — say yes to award it.");
  // Subcontractors, part 6 (2026-11-09): "find electricians near <project>" → find_subs; "who hasn't replied on
  // <project>" → sub_requests; "remind the subs … on <project>" → remind_subs; "compare the quotes on <project>" →
  // compare_quotes; "how's the subs budget on <project>" → subs_budget; "which sub invoices are unpaid" → sub_invoices;
  // "approve <Sub>'s invoice on <project>" → approve_sub_invoice; "pay <Sub>'s invoice by check 1043 on <project>" →
  // pay_sub_invoice; "open <Sub>'s invoice on <project>" → sub_document. The project comes from a find, as above.
  const subsPid = () => ((done.get("find") as Found | undefined) as { projects?: Array<{ id: string }> } | undefined)?.projects?.[0]?.id ?? null;
  const findSubsQ = /\bfind (?:me )?(?:some )?([a-z]+?)s? near (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (findSubsQ) {
    const r = done.get("find_subs") as { results?: Array<{ name: string; license: string; rating: string | null }>; note?: string } | undefined;
    if (!r) {
      const pid = subsPid();
      if (!pid) return call("find", { query: findSubsQ[2].trim(), kind: "project" });
      const t = findSubsQ[1].toLowerCase();
      const trade = /electric/.test(t) ? "Electrical" : /plumb/.test(t) ? "Plumbing" : /fram|carpent/.test(t) ? "Carpentry" : /roof/.test(t) ? "Roofing" : findSubsQ[1];
      return call("find_subs", { projectId: pid, trade, near: null, name: null });
    }
    const xs = r.results ?? [];
    return reply(xs.length ? `Found ${xs.length}: ${xs.map((x) => `${x.name} (${x.license}${x.rating ? `, ★ ${x.rating}` : ""})`).join("; ")}.` : (r.note ?? "Nobody found."));
  }
  const notRepliedQ = /\bwho (?:hasn't|has not|haven't) (?:replied|answered)\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (notRepliedQ && !/\bremind\b/i.test(user)) {
    const r = done.get("sub_requests") as { requests?: Array<{ request: string; notReplied: string[] }>; note?: string } | undefined;
    if (!r) {
      const pid = subsPid();
      if (!pid) return call("find", { query: notRepliedQ[1].trim(), kind: "project" });
      return call("sub_requests", { projectId: pid, stage: null });
    }
    const waiting = (r.requests ?? []).flatMap((q) => q.notReplied.map((n) => `${n} on ${q.request}`));
    return reply(waiting.length ? `Not replied yet: ${waiting.join(", ")}.` : (r.note ?? "Everyone has replied."));
  }
  const remindSubsQ = /\bremind (?:the )?(?:subs|framers|electricians|plumbers|contractors)\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (remindSubsQ && !done.has("remind_subs")) {
    const pid = subsPid();
    if (!pid) return call("find", { query: remindSubsQ[1].trim(), kind: "project" });
    return call("remind_subs", { projectId: pid, stage: null });
  }
  if (done.has("remind_subs")) return reply("Planned — say yes and they are reminded.");
  const compareQ = /\bcompare (?:the )?(?:(\w+) )?quotes on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (compareQ) {
    const r = done.get("compare_quotes") as { quotes?: Array<{ sub: string; price: number | null; lowest: boolean }>; note?: string } | undefined;
    if (!r) {
      const pid = subsPid();
      if (!pid) return call("find", { query: compareQ[2].trim(), kind: "project" });
      return call("compare_quotes", { projectId: pid, stage: compareQ[1] ?? null });
    }
    const qs = (r.quotes ?? []).filter((q) => q.price != null);
    return reply(qs.length ? `${qs.map((q) => `${q.sub} $${q.price!.toLocaleString("en-US")}${q.lowest ? " (lowest)" : ""}`).join("; ")}.` : (r.note ?? "No prices yet."));
  }
  const subsBudgetQ = /\bsubs? budget on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (subsBudgetQ) {
    const r = done.get("subs_budget") as { committed?: number; paid?: number; pending?: number; left?: number | null; note?: string } | undefined;
    if (!r) {
      const pid = subsPid();
      if (!pid) return call("find", { query: subsBudgetQ[1].trim(), kind: "project" });
      return call("subs_budget", { projectId: pid });
    }
    const d = (n: number | null | undefined) => `$${Math.round(n ?? 0).toLocaleString("en-US")}`;
    return reply(r.note && r.committed == null ? r.note : `Committed ${d(r.committed)}, paid ${d(r.paid)}, pending ${d(r.pending)}${r.left != null ? `, ${d(r.left)} left` : ""}.`);
  }
  if (/\bsub invoices\b.*\bunpaid\b|\bunpaid sub invoices\b/i.test(user)) {
    const r = done.get("sub_invoices") as { invoices?: Array<{ invoice: string; sub: string; amount: number | null; status: string }>; note?: string } | undefined;
    if (!r) return call("sub_invoices", { projectId: null, which: "unpaid" });
    const xs = r.invoices ?? [];
    return reply(xs.length ? `${xs.map((x) => `${x.invoice} ${x.sub}${x.amount != null ? ` $${x.amount.toLocaleString("en-US")}` : ""} (${x.status})`).join("; ")}.` : (r.note ?? "None."));
  }
  const approveInvQ = /\bapprove ([A-Z][\w ]*?)'s invoice on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (approveInvQ && !done.has("approve_sub_invoice")) {
    const pid = subsPid();
    if (!pid) return call("find", { query: approveInvQ[2].trim(), kind: "project" });
    return call("approve_sub_invoice", { projectId: pid, sub: approveInvQ[1].trim(), invoice: null });
  }
  if (done.has("approve_sub_invoice")) return reply("Planned — say yes to approve it.");
  const payInvQ = /\bpay ([A-Z][\w ]*?)'s invoice by (check|ach|wire|zelle|cash|card)(?: #?(\w+))? on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (payInvQ && !done.has("pay_sub_invoice")) {
    const pid = subsPid();
    if (!pid) return call("find", { query: payInvQ[4].trim(), kind: "project" });
    return call("pay_sub_invoice", { projectId: pid, sub: payInvQ[1].trim(), invoice: null, method: payInvQ[2].toUpperCase(), reference: payInvQ[3] ?? null, amount: null });
  }
  if (done.has("pay_sub_invoice")) return reply("Planned — your PIN and a yes record it.");
  const openDocQ = /\bopen ([A-Z][\w ]*?)'s (estimate|invoice|contract|waiver) on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (openDocQ) {
    const r = done.get("sub_document") as { name?: string; link?: string; note?: string } | undefined;
    if (!r) {
      const pid = subsPid();
      if (!pid) return call("find", { query: openDocQ[3].trim(), kind: "project" });
      return call("sub_document", { projectId: pid, sub: openDocQ[1].trim(), what: openDocQ[2].toLowerCase() });
    }
    return reply(r.link ? `${r.name}: ${r.link}` : (r.note ?? "Not found."));
  }
  // Selections and gates (2026-11-07, part 3): "what's left to choose on the Bennett kitchen" → selections; "the Bennetts
  // picked the shaker cabinets from Pacific Cabinet Supply for $8,400" → choose_selection; "add a tile selection to the
  // Smith bath, due 2026-11-20, allowance $2,000" → add_selection; "mark the rough-in done on the Bennett kitchen" →
  // set_stage (refused by the engine while its inspection holds); "the rough-in on the Bennett kitchen passed" →
  // inspection_result. The project comes from a find, as the contractors' rules do.
  const projectFound = (query: string) => {
    const found = done.get("find") as Found | undefined;
    return found?.projects?.[0]?.id ?? (query ? null : null);
  };
  const leftQ = /\b(?:what(?:'s| is) left to choose|selections? (?:left|open|late)|what did they (?:pick|choose))\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (leftQ) {
    const r = done.get("selections") as { selections?: Array<{ name: string; words: string; chosen: string | null; price: string | null }>; note?: string } | undefined;
    if (!r) {
      const pid = projectFound(leftQ[1]);
      if (!pid) return call("find", { query: leftQ[1].trim(), kind: "project" });
      return call("selections", { projectId: pid, only: /late/i.test(user) ? "late" : /did they/i.test(user) ? "chosen" : "open" });
    }
    const xs = r.selections ?? [];
    return reply(xs.length ? xs.map((x) => `${x.name}: ${x.chosen ? `${x.chosen}${x.price ? ` ${x.price}` : ""}` : x.words}`).join("; ") + "." : (r.note ?? "Nothing to choose."));
  }
  const pickedQ = /\b(?:picked|chose|went with) (?:the )?(.+?) (?:for|on) (?:the )?(.+?)(?:,| from | for \$|$)/i.exec(user);
  if (pickedQ && !done.has("choose_selection")) {
    const pid = projectFound(pickedQ[2]);
    if (!pid) return call("find", { query: pickedQ[2].trim().replace(/\bkitchen|bath|deck|house\b/gi, "").trim() || pickedQ[2].trim(), kind: "project" });
    const vendor = /\bfrom ([A-Z][\w&' ]+?)(?:,| for|$)/.exec(user)?.[1]?.trim() ?? null;
    const price = /\$([\d,]+(?:\.\d+)?)/.exec(user);
    const item = pickedQ[1].trim();
    const sel = /\b(cabinet|counter|tile|floor|fixture|light|appliance|paint|window|door|trim|siding|roof|vanity|glass)\w*/i.exec(user)?.[0] ?? item;
    return call("choose_selection", { projectId: pid, selection: sel, chosen: item, vendor, price: price ? Number(price[1].replace(/,/g, "")) : null });
  }
  if (done.has("choose_selection")) return reply("Planned — say yes to record it.");
  const addSel = /\badd (?:a |an )?(.+?) selection to (?:the )?(.+?)(?:,|$)/i.exec(user);
  if (addSel && !done.has("add_selection")) {
    const pid = projectFound(addSel[2]);
    if (!pid) return call("find", { query: addSel[2].trim(), kind: "project" });
    const day = /\bdue (\d{4}-\d{2}-\d{2})/.exec(user)?.[1] ?? null;
    const allowance = /allowance \$?([\d,]+)/i.exec(user);
    const stage = /\bfor (?:the )?(\w[\w ]*?) stage\b/i.exec(user)?.[1] ?? null;
    return call("add_selection", { projectId: pid, name: addSel[1].trim().replace(/^\w/, (c) => c.toUpperCase()), stage, dueBy: day, allowance: allowance ? Number(allowance[1].replace(/,/g, "")) : null });
  }
  if (done.has("add_selection")) return reply("Planned — say yes to add it.");
  const stageDone = /\b(?:mark (?:the )?(.+?) (?:as )?done on (?:the )?(.+?)|(?:the )?(.+?) on (?:the )?(.+?) (?:is|are) done)\s*$/i.exec(user);
  if (stageDone && !done.has("set_stage")) {
    const stage = (stageDone[1] ?? stageDone[3]).trim();
    const proj = (stageDone[2] ?? stageDone[4]).trim();
    const pid = projectFound(proj);
    if (!pid) return call("find", { query: proj, kind: "project" });
    return call("set_stage", { projectId: pid, stage, status: "DONE" });
  }
  if (done.has("set_stage")) return reply("Planned — say yes to mark it.");
  const inspQ = /\b(?:the )?(.+?) (?:inspection )?on (?:the )?(.+?) (passed|failed)\b/i.exec(user);
  if (inspQ && !done.has("inspection_result")) {
    const pid = projectFound(inspQ[2]);
    if (!pid) return call("find", { query: inspQ[2].trim(), kind: "project" });
    return call("inspection_result", { projectId: pid, inspection: inspQ[1].trim(), result: inspQ[3].toUpperCase() as "PASSED" | "FAILED", note: null });
  }
  if (done.has("inspection_result")) return reply("Planned — say yes to record it.");
  // "Start a kitchen remodel for Sarah Lee, she lives there" → start_project (2026-11-07): the kind from the words,
  // the template from the job's word, the client's name as said; the engine reads it back and a yes makes it.
  const started = /\bstart (?:a |an )?(?:new )?(?:(kitchen|bath|bathroom|deck|roof|fence|addition|basement|whole[- ]house|adu|garage|windows?|painting|service|floors?|hvac|siding) )?(remodel|new build|new construction|new house|build|house|project)\b(?:.*?\bfor ([A-Z][a-z]+(?: [A-Z][a-z]+)?))?/i.exec(user);
  if (started && !done.has("start_project")) {
    const job = (started[1] ?? "").toLowerCase();
    const kind = /new build|new construction|new house|^(build|house)$/.test(started[2].toLowerCase()) ? "NEW_BUILD" : "REMODEL";
    const template = kind === "NEW_BUILD" ? "home" : job === "bathroom" ? "bath" : job === "whole house" || job === "whole-house" ? "wholehouse" : job === "garage" ? "adu" : job === "window" ? "windows" : job === "floor" ? "floors" : job || null;
    const client = started[3] ?? null;
    const called = /\bcall it (?:the )?([A-Z][\w ]+?)(?:\s*[—-]|,|$)/.exec(user)?.[1]?.trim() ?? null;
    const name = called ?? (client ? `${client.split(" ").pop()} ${job || (kind === "NEW_BUILD" ? "house" : "remodel")}` : `${job || "new"} project`);
    // The lot's words (part 4): septic, a well, a basement/slab, two stories, a shop, a lender/the bank, power from the pole, all electric, fiber.
    const lot = kind === "NEW_BUILD" ? {
      sewer: /\bseptic\b/i.test(user) ? "SEPTIC" : /\bsewer\b/i.test(user) ? "SEWER" : null,
      water: /\bwell\b/i.test(user) ? "WELL" : /city water|water at the street/i.test(user) ? "WATER" : null,
      foundation: /\bbasement\b/i.test(user) ? "BASEMENT" : /\bslab\b/i.test(user) ? "SLAB" : /crawl/i.test(user) ? "CRAWL" : null,
      stories: /two stor|2 stor|two-stor/i.test(user) ? 2 : /one stor|single stor|rambler/i.test(user) ? 1 : null,
      garage: /no garage/i.test(user) ? false : /\bgarage\b/i.test(user) ? true : null,
      shop: /\b(shop|barn|pole building)\b/i.test(user) ? true : null,
      lender: /lender|the bank|financ|construction loan/i.test(user) ? true : /cash|no lender/i.test(user) ? false : null,
      power: /from the pole|power at the pole/i.test(user) ? "POLE" : /power at the lot/i.test(user) ? "AT_LOT" : null,
      gas: /all.?electric|no gas/i.test(user) ? false : /\bgas\b/i.test(user) ? true : null,
      fiber: /\bfiber\b/i.test(user) ? true : null,
    } : { sewer: null, water: null, foundation: null, stories: null, garage: null, shop: null, lender: null, power: null, gas: null, fiber: null };
    return call("start_project", { name, kind, client, template, occupied: /lives? there|living there|occupied/i.test(user) ? true : null, ...lot });
  }
  if (done.has("start_project")) return reply("Planned — say yes and I'll start it.");
  // The Overview (Project Overview part 3, 2026-11-09): "what's going on with <project>" → find → project_overview;
  // "what's holding up <stage> on <project>" → project_overview with the stage; "what do I need to do this week" →
  // projects_overview week; "which projects are behind|over budget|at risk" → projects_overview. The to-do list comes
  // back numbered as the tool gave it.
  type OvToDo = { n: number; what: string; project?: string };
  const toDoLines = (xs: OvToDo[] | undefined) => (xs ?? []).map((x) => `${x.n}) ${x.project ? `${x.project}: ` : ""}${x.what}`).join("\n");
  const holdQ = /\bwhat(?:'s| is) holding up (?:the )?(.+?) on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  const goingQ = /\bwhat(?:'s| is) going on with (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (holdQ || goingQ) {
    const r = done.get("project_overview") as { status?: string; line?: string; toDo?: OvToDo[]; stage?: string; state?: string; late?: string | null; inspectionsHolding?: string[]; stillNeeds?: string[]; tasksLeft?: string[]; error?: string } | undefined;
    if (!r) {
      const q = (holdQ ? holdQ[2] : goingQ![1]).trim();
      const pid = projectFound(q);
      if (!pid) return call("find", { query: q, kind: "project" });
      return call("project_overview", { query: null, projectId: pid, stage: holdQ ? holdQ[1].trim() : null });
    }
    if (r.error) return reply(r.error);
    if (holdQ) {
      const holds = [...(r.inspectionsHolding ?? []), ...(r.stillNeeds ?? [])];
      return reply(`${r.stage} is ${r.state}${r.late ? `, ${r.late}` : ""}. ${holds.length ? `Holding it: ${holds.join("; ")}.` : "Nothing holds it."}${r.tasksLeft?.length ? ` Tasks left: ${r.tasksLeft.join(", ")}.` : ""}`);
    }
    return reply(`${r.status}: ${r.line}.${r.toDo?.length ? `\nTo do now:\n${toDoLines(r.toDo)}\nReply with a number to do it.` : ""}`);
  }
  const weekQ = /\bwhat do i (?:need|have) to do this week\b/i.test(user);
  const boardQ = /\bwhich projects are (behind|over budget|at risk)\b/i.exec(user);
  if (weekQ || boardQ) {
    const r = done.get("projects_overview") as { toDo?: OvToDo[]; thisWeek?: Array<{ day: string; project: string; what: string }>; count?: number; projects?: Array<{ project: string; behind: string | null; overBudget: string | null }>; note?: string } | undefined;
    if (!r) return call("projects_overview", { ask: weekQ ? "week" : boardQ![1].toLowerCase() === "over budget" ? "over_budget" : boardQ![1].toLowerCase() === "at risk" ? "at_risk" : "behind" });
    if (r.note) return reply(r.note);
    if (weekQ) return reply(`To do:\n${toDoLines(r.toDo)}${r.thisWeek?.length ? `\nThis week: ${r.thisWeek.map((x) => `${x.day} ${x.project}: ${x.what}`).join("; ")}` : ""}\nReply with a number to do it.`);
    return reply(r.count ? `${r.count}: ${(r.projects ?? []).map((p) => `${p.project}${p.behind ? ` (${p.behind} behind)` : ""}${p.overBudget ? ` (${p.overBudget} over)` : ""}`).join("; ")}.` : "None.");
  }
  // The money (part 5): "where are we over on X" / "what's the margin on X" / "where can I save 20,000 on X" → money_plan.
  const moneyQ = /\b(?:where are we over|what(?:'s| is) the margin|where can i save(?: \$?([\d,]+))?)\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (moneyQ) {
    const r = done.get("money_plan") as { headline?: string; over?: Array<{ phase: string; over: string }> | string; margin?: string | null; profit?: string | null; suggestions?: Array<{ what: string; saves: string }>; note?: string } | undefined;
    const ask = /over/i.test(moneyQ[0]) && !/save/i.test(moneyQ[0]) ? "over" : /margin/i.test(moneyQ[0]) ? "margin" : "save";
    if (!r) {
      const pid = projectFound(moneyQ[2]);
      if (!pid) return call("find", { query: moneyQ[2].trim(), kind: "project" });
      return call("money_plan", { projectId: pid, ask, amount: moneyQ[1] ? Number(moneyQ[1].replace(/,/g, "")) : null });
    }
    if (ask === "over") return reply(`${r.headline ?? ""}${Array.isArray(r.over) && r.over.length ? ` — ${r.over.map((o) => `${o.phase} ${o.over} over`).join(", ")}` : ""}`.trim() + ".");
    if (ask === "margin") return reply(r.margin ?? r.profit ?? r.note ?? "No margin to measure yet.");
    return reply(r.suggestions?.length ? r.suggestions.map((x) => `${x.what} (${x.saves})`).join("; ") + "." : "Nothing to save on yet.");
  }

  // Draws (part 6): "what's funded on X" → draws; "request draw three on X" → request_draw; "the bank funded draw two on X" → fund_draw.
  const fundedQ = /\b(?:what(?:'s| is) funded|which draw is next|how much (?:has the bank|is) (?:released|held))\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (fundedQ) {
    const r = done.get("draws") as { funded?: string; held?: string; next?: string; note?: string } | undefined;
    if (!r) {
      const pid = projectFound(fundedQ[1]);
      if (!pid) return call("find", { query: fundedQ[1].trim(), kind: "project" });
      return call("draws", { projectId: pid });
    }
    return reply(r.note ?? `${r.funded} funded${r.held && r.held !== "$0" ? `, ${r.held} held` : ""}. Next: ${r.next}`);
  }
  const reqDraw = /\brequest (?:the )?(?:draw )?(\w+)(?: draw)? on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (reqDraw && !done.has("request_draw")) {
    const pid = projectFound(reqDraw[2]);
    if (!pid) return call("find", { query: reqDraw[2].trim(), kind: "project" });
    return call("request_draw", { projectId: pid, draw: reqDraw[1] });
  }
  if (done.has("request_draw")) return reply("Planned — say yes to request it.");
  const fundQ = /\b(?:the bank|the lender) funded (?:draw )?(\w+)(?:,? \$?([\d,]+))? on (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (fundQ && !done.has("fund_draw")) {
    const pid = projectFound(fundQ[3]);
    if (!pid) return call("find", { query: fundQ[3].trim(), kind: "project" });
    return call("fund_draw", { projectId: pid, draw: fundQ[1], amount: fundQ[2] ? Number(fundQ[2].replace(/,/g, "")) : null });
  }
  if (done.has("fund_draw")) return reply("Planned — say yes to record it.");
  // The lender's page (part 7): "the lender's link for X" / "make the bank's page for X" → lender_link.
  const lenderQ = /\b(?:lender'?s?|bank'?s?) (?:link|page)\b.*?\bfor (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (lenderQ && !done.has("lender_link")) {
    const pid = projectFound(lenderQ[1]);
    if (!pid) return call("find", { query: lenderQ[1].trim(), kind: "project" });
    return call("lender_link", { projectId: pid });
  }
  if (done.has("lender_link")) return reply("Planned — say yes to make it.");
  // "What's the next gate on the Drive house?" → next_gate (part 4).
  const gateQ = /\b(?:what(?:'s| is) the next gate|where are we|which phase)\b.*?\bon (?:the )?(.+?)(?:\?|$)/i.exec(user);
  if (gateQ) {
    const r = done.get("next_gate") as { current?: { phase: string; gate: string } | null; done?: number; total?: number; note?: string } | undefined;
    if (!r) {
      const pid = projectFound(gateQ[1]);
      if (!pid) return call("find", { query: gateQ[1].trim(), kind: "project" });
      return call("next_gate", { projectId: pid });
    }
    return reply(r.current ? `${r.current.phase} — gate: ${r.current.gate}. ${r.done} of ${r.total} phases done.` : (r.note ?? "Every phase is done."));
  }
  // "Do we have a client named Lee?" → find(client) → the names (the records then remember them).
  const named1 = /\b(?:do we have|is there|find) (?:a |the )?(?:client|customer)(?: named| called)? ([A-Z][a-z]+(?: [A-Z][a-z]+)?)/i.exec(user);
  if (named1) {
    const f = done.get("find") as Found | undefined;
    if (!f) return call("find", { query: named1[1], kind: "client" });
    const cs = f.clients ?? [];
    return reply(cs.length ? `Yes: ${cs.map((c) => c.name).join(", ")}.` : `No client named ${named1[1]}.`);
  }
  // Spec §4 (2026-11-06): "him" / "her" / "it" — the records the prompt lists for this conversation, their ids as given.
  const recorded = (kind: string) => new RegExp(`- ${kind} "([^"]+)" · \\w+Id=(\\S+)`).exec(system);
  if (/\b(with|for) (him|her)\b/.test(text) && /\b(book|schedule) (a |an )?(visit|appointment)\b/.test(text)) {
    const c = recorded("client") ?? recorded("lead");
    if (c) return call("book_visit", { title: /\bmeasure\b/i.test(user) ? "Measure" : null, clientId: recorded("client") ? c[2] : null, leadId: recorded("client") ? null : c[2], date: dayFrom(text, today), start: hourOf(text) ?? "10:00", end: null, workerIds: null, notes: null });
  }

  // Slice 3: build, change, send what was built (the newest in the system prompt's "built lately" list).
  const lately = /proposalId=(\S+) · "[^"]*" · (deck|estimate)/.exec(system);
  if (/\b(build|price|estimate|quote)\b/.test(text) && !/^\s*(change|make it|use)\b/.test(text)) {
    const name = /\bfor (\w+)/i.exec(user)?.[1];
    const f = done.get("find") as Found | undefined;
    if (name && !f) return call("find", { query: name, kind: "any" });
    const clientId = f?.clients?.[0]?.id ?? null;
    const leadId = clientId ? null : (f?.leads?.[0]?.id ?? null);
    if (/\b(deck|pergola|gazebo)\b/.test(text)) {
      const size = /(\d+(?:\.\d+)?)\s*(?:x|by|×)\s*(\d+(?:\.\d+)?)/.exec(text);
      if (!size) return reply("How big is it — feet along the house, and how far out?");
      const cover = /\broof\b|covered/.test(text) ? "roof" : /pergola/.test(text) ? "pergola" : /gazebo/.test(text) ? "gazebo" : "none";
      return call("build_deck", { clientId, leadId, address: null, widthFt: +size[1], depthFt: +size[2], heightFt: null, cover, boards: /composite|cedar|trex|pressure.treated/.exec(text)?.[0] ?? null, rail: /aluminum|cable|glass/.exec(text)?.[0] ?? null, stairs: /\bstairs?\b/.test(text) ? true : null, more: null, commands: null });
    }
    const projectType = /roof/.test(text) ? "Roof replacement" : /fence/.test(text) ? "Fence" : /paint/.test(text) ? "Interior painting" : "General repair";
    return call("build_estimate", { projectType, description: user, clientId, leadId, address: null });
  }
  // A deck part said of a deck built lately, however the sentence starts (2026-12-07). Steps "all around / on all
  // four sides" are written as the studio's own commands, the way the real model is told to; the rest goes as words.
  const deckLately = /proposalId=(\S+) · "[^"]*" · deck/.exec(system);
  const DECK_PART = /\b(steps?|stairs?|rail(?:ing|ings|s)?|fan|lights?|hot tub|bench(?:es)?|skirt(?:ing)?|gazebo|pergola|deck)\b/;
  if (deckLately && DECK_PART.test(text) && /^\s*(add|put|take off|remove|no|give it|wrap|i want|let|can you)\b/.test(text)) {
    const allRound = /\bsteps?\b/.test(text) && /\ball (?:the way )?around\b|\b(?:all|every|four|4)(?: of)?(?: the)?(?: four| 4)? sides?\b|\bwhole (?:thing|perimeter)\b/.test(text);
    // (a sentence the rules cannot read and the model wrote no commands for goes to the studio's reader)
    return call("change_deck", { proposalId: null, change: user, commands: allRound ? JSON.stringify([{ do: "stairs", op: "add", wrap: true, wrapSides: 4 }]) : null });
  }
  if (/^\s*(change|make it|use)\b/.test(text) && lately) return call(lately[2] === "deck" ? "change_deck" : "change_estimate", lately[2] === "deck" ? { proposalId: lately[1], change: user.replace(/^\s*change( it)?[:,]?\s*/i, "") || user, commands: null } : { proposalId: lately[1], change: user.replace(/^\s*change( it)?[:,]?\s*/i, "") || user });
  // A record asked to be OPENED by a name (the newest of a trade is answered before the model is asked).
  const openName = /^\s*(?:open|show(?: me)?|pull up|bring up)\s+(?:the |my )?([a-z][a-z' -]{1,40}?)\s+(proposal|estimate|quote)\b/.exec(text);
  if (openName && !/\b(last|latest|newest|recent|open|all|every)\b/.test(openName[1])) {
    const o = done.get("open_record") as { opened?: boolean; title?: string; client?: string | null; total?: string; status?: string; note?: string } | undefined;
    if (!o) return call("open_record", { what: "proposal", id: null, trade: null, query: openName[1].trim() });
    return reply(o.opened ? `Here it is: "${o.title}"${o.client ? ` for ${o.client}` : ""} — ${o.total}, ${String(o.status ?? "a draft").toLowerCase()}.` : (o.note ?? "I couldn't find that one."));
  }
  if (/\bsend it\b/.test(text) && lately) return call("send_proposal", { proposalId: lately[1], email: /\S+@\S+\.\w+/.exec(user)?.[0] ?? null, clientName: null });

  // Batches 1–2 (2026-11-05): people, visits, reminders, a crew text each, money.
  const emailIn = /\S+@\S+\.\w+/.exec(user)?.[0] ?? null;
  const phoneIn = /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.exec(user)?.[0] ?? null;
  const named = (after: RegExp) => after.exec(user)?.[1] ?? null;
  if (/\b(add|new) (a |an )?(client|customer)\b/.test(text)) {
    const name = named(/(?:client|customer):?\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/) ?? "Someone";
    const address = /,\s*([^,]*\b(?:St|Ave|Rd|Dr|Ln|Blvd)\b[^,]*)/.exec(user)?.[1]?.trim() ?? null;
    return call("add_client", { name, phone: phoneIn, email: emailIn, address, city: null, state: null, zip: null, notes: null });
  }
  // update_lead (2026-11-10): "add the address 1420 Maple St, Bothell WA 98011 to Dana's lead" — one line; the tool splits it.
  const toLead = /\badd (?:the )?(address|phone|email) (.+?) to (\w+)'?s lead\b/i.exec(user);
  if (toLead) {
    if (done.has("update_lead")) return reply("Planned — say yes to change the lead.");
    const f = done.get("find") as Found | undefined;
    if (!f) return call("find", { query: toLead[3], kind: "lead" });
    const l = f.leads?.[0];
    if (!l) return reply("I couldn't find that lead.");
    const field = toLead[1].toLowerCase();
    const v = toLead[2].trim();
    return call("update_lead", { leadId: l.id, name: null, phone: field === "phone" ? v : null, email: field === "email" ? v : null, address: field === "address" ? v : null, city: null, state: null, zip: null, projectType: null });
  }
  const chg = /\b(?:change|update) (\w+)'?s (phone|email|address) to (.+)$/i.exec(user);
  if (chg) {
    const f = done.get("find") as Found | undefined;
    if (!f) return call("find", { query: chg[1], kind: "client" });
    const c = f.clients?.[0];
    if (!c) return reply("I couldn't find that client.");
    const field = chg[2].toLowerCase();
    const v = chg[3].trim().replace(/[.]$/, "");
    return call("update_client", { clientId: c.id, name: null, phone: field === "phone" ? v : null, email: field === "email" ? v : null, address: field === "address" ? v : null, city: null, state: null, zip: null, notes: null });
  }
  if (/\b(add|new) (a )?lead\b/.test(text)) {
    const name = named(/lead:?\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/) ?? "Someone";
    const wants = /\bwants? (?:a |an )?([^,.]+)/i.exec(user)?.[1]?.trim() ?? null;
    return call("add_lead", { name, phone: phoneIn, email: emailIn, address: null, projectType: wants, description: null, source: /\breferral\b/i.test(user) ? "referral" : null });
  }
  if (/\bbook (a |an )?(visit|appointment)\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    const who = named(/\bwith ([A-Z][a-z]+(?: [A-Z][a-z]+)?)/) ?? subject(user);
    if (!f) return call("find", { query: who || user, kind: "any" });
    const c = f.clients?.[0];
    const l = c ? null : f.leads?.[0];
    if (!c && !l) return reply("I couldn't find that person.");
    return call("book_visit", { title: /\bmeasure\b/i.test(user) ? "Measure" : null, clientId: c?.id ?? null, leadId: l?.id ?? null, date: dayFrom(text, today), start: hourOf(text) ?? "10:00", end: null, workerIds: null, notes: null });
  }
  if (/\b(move|cancel) (the |my )?(visit|appointment)\b/.test(text)) {
    const f = done.get("find") as (Found & { visits?: Array<{ id: string; title: string; with: string | null }> }) | undefined;
    const who = named(/\bwith ([A-Z][a-z]+(?: [A-Z][a-z]+)?)/) ?? subject(user);
    if (!f) return call("find", { query: who || user, kind: "visit" });
    const v = f.visits?.[0];
    if (!v) return reply("I couldn't find that visit.");
    if (/\bcancel\b/.test(text)) return call("cancel_visit", { visitId: v.id });
    return call("move_visit", { visitId: v.id, date: dayFrom(text, today), start: hourOf(text), end: null });
  }
  if (/\bremind me\b/.test(text)) {
    const what = /\bto (.+?)[.!]?$/i.exec(user)?.[1] ?? user;
    return call("remind_me", { what, date: dayFrom(text, today), time: hourOf(text) ?? "15:00" });
  }
  if (/\breminders?\b/.test(text) && /\b(what|which|list|have|cancel)\b/.test(text)) {
    const r = done.get("reminders") as { reminders: Array<{ id: string; what: string; when: string | null }> } | undefined;
    if (!r) return call("reminders", {});
    if (/\bcancel\b/.test(text)) {
      if (done.get("cancel_reminder")) return reply("Cancelled that reminder.");
      if (!r.reminders.length) return reply("You have no reminders set.");
      return call("cancel_reminder", { reminderId: r.reminders[0].id });
    }
    return reply(r.reminders.length ? r.reminders.map((x) => `${x.when}: ${x.what}`).join("; ") : "You have no reminders set.");
  }
  const each = /\btell (\w+) (.+?) and (\w+) (.+)$/i.exec(user);
  if (each && !/\b(everybody|everyone)\b/i.test(user)) {
    const c = done.get("crew") as Crew | undefined;
    if (!c) return call("crew", {});
    const pick = (n: string) => c.workers.find((w) => w.name.toLowerCase().startsWith(n.toLowerCase()));
    const a = pick(each[1]);
    const b = pick(each[3]);
    if (!a || !b) return reply("I couldn't find those crew members.");
    return call("text_crew_each", { items: [{ workerId: a.id, message: each[2].trim() }, { workerId: b.id, message: each[4].trim().replace(/[.]$/, "") }] });
  }
  // The fence from an address (2026-11-05): the site, then the layout in words.
  const addr = /\b(?:address is|address:|here'?s the address:?|the property is|at)\s+(\d+\s+[A-Za-z0-9 .]+?(?:,\s*[A-Za-z .]+)*(?:\s+[A-Z]{2})?)\s*$/i.exec(user);
  if (addr && !/\bfence\b/.test(text)) return call("fence_site", { address: addr[1].trim() });
  // A fence said outright, or a change to the fence built lately ("move the gate to the left").
  const fenceLately = /· fence \(change it/.test(system);
  if ((/\bfence\b/.test(text) || fenceLately) && /\b(backyard|back yard|from the house|lot line|property line|gate)\b/.test(text)) {
    const off = /(\d+)\s*(?:ft|feet|foot)?\s*(?:out |back |away )?from the (?:back of the )?house/.exec(text);
    const gates = [...text.matchAll(/gate (?:on|to|at) the (left|right|rear|back)/g)].map((m) => ({ where: (m[1] === "back" ? "rear" : m[1]) as "left" | "right" | "rear", widthFt: null }));
    const height = /(\d)\s*(?:ft|feet|foot)\b(?!\s*(?:from|out))/.exec(text);
    const fenceType = /\b(cedar|vinyl|chain link|aluminum|composite|picket|privacy|board on board|shadowbox|horizontal|pine|pressure treated)\b/.exec(text)?.[1] ?? null;
    const replaces = /^\s*(change|move|make|put)\b/.test(text) ? (/proposalId=(\S+) · "[^"]*" · fence/.exec(system)?.[1] ?? null) : null;
    return call("build_fence", { address: null, clientId: null, leadId: null, rearOffsetFt: off ? +off[1] : 20, rearOnLotLine: /rear (?:lot|property) line|back (?:lot|property) line|to the (?:lot|property) line at the back/.test(text), gates, type: fenceType, heightFt: height ? +height[1] : null, removeExisting: /\b(remove|tear out|take out) the old\b/.test(text), replaces });
  }
  if (/\boverdue\b/.test(text) && /\b(everyone|everybody|all)\b/.test(text)) return call("remind_overdue", {});
  if (/\b(invoice|financing)\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    // The real model asks for the name alone; the words around it are not in any title.
    const who = user.replace(/\b(invoice|send|the|financing|link|a|an|for|to|please)\b/gi, " ").replace(/\s+/g, " ").trim();
    if (!f) return call("find", { query: who || user, kind: "proposal" });
    const p = f.proposals?.[0];
    if (!p) return reply("I couldn't find that proposal.");
    if (/\bfinancing\b/.test(text)) return call("financing_link", { proposalId: p.id, via: "auto" });
    return call("send_invoice", { proposalId: p.id, installmentId: null, method: /\bbank\b/.test(text) ? "bank" : /\bcard\b/.test(text) ? "card" : "any" });
  }

  if (/\bsend\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    if (!f) return call("find", { query: subject(user) || user, kind: "proposal" });
    const ps = f.proposals ?? [];
    if (!ps.length) return reply("I couldn't find a proposal like that.");
    if (ps.length > 1) return reply(`Which one? ${ps.map((p, i) => `${i + 1}) ${p.title} — ${p.client ?? "no client"}, ${p.total}`).join("  ")}`);
    const email = /\S+@\S+\.\w+/.exec(user)?.[0] ?? null;
    return call("send_proposal", { proposalId: ps[0].id, email, clientName: null });
  }

  if (/\b(put|move|schedule)\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    const head = user.split(/\band (?:tell|text)\b/i)[0];
    if (!f) return call("find", { query: subject(head) || head, kind: "any" });
    const c = done.get("crew") as Crew | undefined;
    const withName = /\bwith (\w+)/i.exec(user)?.[1];
    if (withName && !c) return call("crew", {});
    const worker = withName && c ? c.workers.find((w) => w.name.toLowerCase().startsWith(withName.toLowerCase())) : null;
    const job = f.jobs?.[0] ?? null;
    const proposal = job ? null : (f.proposals?.[0] ?? null);
    if (!job && !proposal) return reply("I couldn't find that job.");
    const hour = /\b(\d{1,2})\s*(am|pm)\b/.exec(text);
    const start = hour ? `${String((+hour[1] % 12) + (hour[2] === "pm" ? 12 : 0)).padStart(2, "0")}:00` : null;
    return call("schedule_job", { jobId: job?.id ?? null, proposalId: job ? null : proposal!.id, date: dayFrom(text, today), start, end: null, workerIds: worker ? [worker.id] : null });
  }

  if (/\b(tell|text)\b/.test(text)) {
    const c = done.get("crew") as Crew | undefined;
    if (!c) return call("crew", {});
    const everyone = /\b(everybody|everyone|all|crew)\b/.test(text);
    const name = everyone ? null : /\b(?:tell|text) (\w+)/i.exec(user)?.[1];
    const w = name ? c.workers.find((x) => x.name.toLowerCase().startsWith(name.toLowerCase())) : null;
    const message = (user.split(/:\s*/)[1] ?? user.replace(/^(tell|text)\s+(everybody|everyone|the crew|all|\w+)\s*(that\s+)?/i, "")).trim();
    return call("text_crew", { workerIds: w ? [w.id] : null, message: message || user });
  }

  if (/\bremind\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    if (!f) return call("find", { query: subject(user) || user, kind: "proposal" });
    const p = f.proposals?.[0];
    if (!p) return reply("I couldn't find that proposal.");
    return call("payment_reminder", { proposalId: p.id, installmentId: null });
  }

  // "show me my last three proposals" / "latest estimates" → find("latest", proposal): the newest come back (2026-12-08)
  if (/\b(last|latest|newest|recent)\b[^.?!]*\b(proposals|estimates)\b/.test(text)) {
    const f = done.get("find") as Found | undefined;
    const many = /\b(\d|one|two|three|four|five|six)\b/.exec(text)?.[1];
    if (!f) return call("find", { query: many ? `latest ${many}` : "latest", kind: "proposal" });
    const ps = f.proposals ?? [];
    return reply(ps.length ? `Your newest ${ps.length}: ${ps.map((p) => p.title).join("; ")}.` : "No proposals yet.");
  }

  if (/\b(make|made|money|profit|revenue)\b/.test(text)) {
    const m = done.get("money") as Record<string, unknown> | undefined;
    if (!m) return call("money", { period: /last month/.test(text) ? "last_month" : "this_month" });
    return reply(`${m.period}: collected ${m.collected}, expenses ${m.expenses}, profit ${m.profit}.`);
  }

  if (/\b(unsigned|follow up|not signed|aren'?t signed|open proposals)\b/.test(text)) {
    const o = done.get("open_proposals") as { proposals: Array<{ title: string; client: string | null; opened: string }> } | undefined;
    if (!o) return call("open_proposals", {});
    return reply(o.proposals.length ? o.proposals.map((p) => `${p.title} (${p.client ?? "no client"}) — ${p.opened}`).join("; ") : "Nothing is waiting on a signature.");
  }

  if (/\b(owe|attention|today)\b/.test(text) && !/\b(on|schedule)\b/.test(text)) {
    const t = done.get("today") as { line?: string; checks?: Array<{ title: string }> } | undefined;
    if (!t) return call("today", {});
    return reply(`${t.line ?? ""} ${(t.checks ?? []).map((c) => c.title).join("; ")}`.trim() || "Nothing needs you today.");
  }

  if (/\b(on|schedule|calendar|busy)\b/.test(text) || /\b(tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(text)) {
    const s = done.get("schedule") as { items?: Array<{ when: string; title: string; crew: string[] }> } | undefined;
    if (!s) return call("schedule", { from: dayFrom(text, today), to: null });
    const items = s.items ?? [];
    return reply(items.length ? items.map((i) => `${i.when}: ${i.title}${i.crew.length ? ` (${i.crew.join(", ")})` : ""}`).join("; ") : "Nothing on the calendar that day.");
  }

  return reply("I can help with your schedule, proposals, crew texts, payment reminders and money. What do you need?");
}

/** What the model would read off a budget: a picture is a lender's page; words are read by the rules, with one figure
 *  off when they say "fakecheck" (so the card's "not in it as written" shows). */
type PermitAction = { kind: string; sheet: string; after: string; card: string; title: string; lines: string[]; field: string; value: string };
const noAction = (): PermitAction => ({ kind: "none", sheet: "", after: "", card: "", title: "", lines: [], field: "", value: "" });
function fakePermitRequirements(messages: Msg[]) {
  const texts = messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : ((m.content as unknown as Array<{ type: string; text?: string }>) ?? []).map((p) => p.text ?? "").join("\n")));
  const last = texts[texts.length - 1] ?? "";
  const asked = /WHAT THE CONTRACTOR WANTS/.test(last);
  const body = last.replace(/^.*?:\n\n/s, "");
  const items: Array<{ need: string; quote: string; status: string; where: string; why: string; action: PermitAction }> = [];
  const add = (need: string, quote: string, status: string, a: Partial<PermitAction> = {}, where = "", why = "") => items.push({ need, quote, status, where, why, action: { ...noAction(), ...a } });
  for (const raw of body.split(/\n|(?<=\.)\s+(?=[A-Z])/)) {
    const line = raw.replace(/^\s*\d+[.)]\s*/, "").trim();
    const lower = line.toLowerCase();
    if (!line) continue;
    if (asked) {
      if (/take out|remove|drop/.test(lower) && /elevation/.test(lower)) add("Take out the elevations", line, "add", { kind: "remove_sheet", sheet: "elevations" });
      if (/take out|remove|drop/.test(lower) && /material/.test(lower)) add("Take out the materials schedule", line, "add", { kind: "remove_sheet", sheet: "schedules" });
      const note = /note:\s*(.+?)\.?$/i.exec(line);
      if (note) add("Add a general note", line, "add", { kind: "note", lines: [note[1].replace(/^./, (c) => c.toUpperCase()) + "."] });
      if (/septic/.test(lower)) add("Show the septic tank on the site plan", line, "add", { kind: "card", sheet: "site", title: "Septic tank", lines: [line.replace(/^show /i, "").replace(/^./, (c) => c.toUpperCase())] });
      if (/deeper|footing.*\d/.test(lower)) add("Deeper footings", line, "you", { kind: "design" }, "", "Change the frost depth in the studio's Footings step so the footings and the drawings follow.");
      continue;
    }
    const num = /(\d+(?:\.\d+)?)/.exec(line)?.[1] ?? "";
    if (/frost/.test(lower) && num) add(`Footings to the frost line, ${num} in.`, line, "add", { kind: "figure", field: "frostIn", value: num });
    else if (/wind/.test(lower) && num) add(`Design wind speed ${num} mph`, line, "add", { kind: "figure", field: "windMph", value: num });
    else if (/snow/.test(lower) && num) add(`Ground snow load ${num} psf`, line, "add", { kind: "figure", field: "groundSnowPsf", value: num });
    else if (/24\s*[x×]\s*36/.test(lower)) add("Plans on 24 x 36 sheets", line, "add", { kind: "paper", value: "24x36" });
    else if (/^note:/i.test(line)) add("A general note on the plans", line, "add", { kind: "note", lines: [line.replace(/^note:\s*/i, "")] });
    else if (/site plan/.test(lower)) add("A site plan with the setbacks", line, "on_set", {}, "site/setbacks");
    else if (/footing/.test(lower)) add("Footing sizes and depths", line, "on_set", {}, "foundation/footings");
    else if (/elevations? (are )?not required/.test(lower)) add("No elevations needed", line, "add", { kind: "remove_sheet", sheet: "elevations" });
    else if (/guard/.test(lower) && /42/.test(lower)) add("Guards 42 in. high", line, "you", { kind: "design" }, "", "Raise the railing to 42 in. in the studio's Railing step.");
    else if (/affidavit|signed|signature/.test(lower)) add("The owner's signed affidavit", line, "you", {}, "", "Have the owner sign the department's affidavit and attach it.");
    else if (/inspection/.test(lower)) add("Inspections listed on the plans", line, "add", { kind: "card", sheet: "notes", title: "Inspections", lines: [line] });
  }
  const knox = /knox/i.test(body);
  return {
    department: asked ? "" : knox ? "Knox County Codes Administration" : "The building department",
    level: asked ? "unknown" : "county",
    place: asked ? "" : knox ? "Knox County, TN" : "",
    about: asked ? "The contractor's changes to the set." : `A deck permit checklist, ${items.length} items.`,
    items,
  };
}
const FAKE_KNOX = `Knox County Codes Administration issues permits for decks in unincorporated Knox County. A deck attached to the house needs a permit.
1. A site plan showing the deck and the distance to each property line.
2. Footing sizes and depths on the plans.
3. Frost depth: footings at least 12 in. below grade.
4. Design wind speed 115 mph.
5. Guards 42 in. high where the deck is more than 30 in. above grade.
6. Note: All lumber shall be pressure-treated and stamped.
7. The owner's signed affidavit.
SOURCES:
https://www.knoxcounty.org/codes/deck-guide.pdf
https://www.knoxcounty.org/codes/residential.php`;
function fakeWebSearch() {
  const text = FAKE_KNOX;
  return {
    id: `resp_fake_${Date.now()}`,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: "fake-assistant",
    output: [
      { type: "web_search_call", id: "ws_1", status: "completed" },
      {
        type: "message",
        id: "msg_1",
        role: "assistant",
        status: "completed",
        content: [
          {
            type: "output_text",
            text,
            annotations: [
              { type: "url_citation", url: "https://www.knoxcounty.org/codes/deck-guide.pdf", title: "Knox County — Residential Deck Guide", start_index: 0, end_index: 40 },
              { type: "url_citation", url: "https://www.knoxcounty.org/codes/residential.php", title: "Knox County Codes — Residential permits", start_index: 41, end_index: 80 },
            ],
          },
        ],
      },
    ],
    output_text: text,
    usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  };
}

// ── ASK THE PLAN (2026-11-18, lib/projectPlans/ask): the four structured answers, by rule ──────────────────────
//   plan_skim   — a sheet with no words of its own: "A-0 COVER SHEET", an index and notes on it.
//   plan_pick   — the index lines ("p.N — title — about") that say the asked thing (window / door …); "helicopter"
//                 is on no sheet.
//   plan_sheet  — a schedule's rows off the sheet's text ("W1 3'-0" x 5'-0" DOUBLE HUNG 4"), or the marks counted
//                 on a plan (each "W2" on the sheet is one window).
//   plan_answer — the sheets' rows as one list: the schedule's number wins, a different count on a plan is a check.
function planUserText(messages: Msg[]): { text: string; images: number } {
  const user = messages.find((m) => m.role === "user") as unknown as { content: string | Array<{ type: string; text?: string }> } | undefined;
  const parts = typeof user?.content === "string" ? [{ type: "text", text: user.content }] : (user?.content ?? []);
  return { text: parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join("\n"), images: parts.filter((p) => p.type === "image_url").length };
}
const planAskOf = (text: string) => (/THE BUILDER NEEDS: (.*)/.exec(text)?.[1] ?? "").toLowerCase();
const planMark = (ask: string) => (/door/.test(ask) ? "D" : "W");
const planThing = (ask: string) => (/door/.test(ask) ? "Door" : "Window");

function fakePlanSkim(messages: Msg[]) {
  const { text } = planUserText(messages);
  const n = /Sheet (\d+) of/.exec(text)?.[1] ?? "1";
  return { title: `A-0 COVER SHEET (sheet ${n})`, about: "SHEET INDEX; GENERAL NOTES; CODE SUMMARY" };
}

function fakePlanPick(messages: Msg[]) {
  const { text } = planUserText(messages);
  const ask = planAskOf(text);
  if (/helicopter/.test(ask)) return { pages: [], focus: "", cannot: "This set has no sheet for a helicopter pad — it is a house plan." };
  const word = /door/.test(ask) ? "door" : /window/.test(ask) ? "window" : (ask.match(/[a-z]{4,}/)?.[0] ?? "plan");
  const lines = text.split("\n").filter((l) => /^p\.\d+ — /.test(l));
  // A window or a door is listed in its schedule and drawn on the floor plans.
  const drawn = word === "window" || word === "door";
  const hits = lines.filter((l) => l.toLowerCase().includes(word) || (drawn && /floor plan/i.test(l)));
  const ordered = [...hits.filter((l) => /schedule/i.test(l)), ...hits.filter((l) => !/schedule/i.test(l))].slice(0, 3);
  if (!ordered.length) return { pages: [], focus: "", cannot: `No sheet in this set mentions "${word}".` };
  return { pages: ordered.map((l) => ({ page: Number(/^p\.(\d+)/.exec(l)![1]), why: /schedule/i.test(l) ? "the schedule lists it" : "it is drawn here" })), focus: `Every ${word} mark with its size, type and count.`, cannot: "" };
}

function fakePlanSheet(messages: Msg[]) {
  const { text } = planUserText(messages);
  const ask = planAskOf(text);
  const mark = planMark(ask);
  const thing = planThing(ask);
  // The text layer as lib/plans/readPrompt formatTextLayer writes it ("y=812: W1@x40  3'-0\" x 5'-0\"@x120 …"), its positions dropped.
  const layer = (text.split("THE SHEET'S OWN TEXT")[1] ?? "").replace(/@x-?\d+/g, "");
  const sched = new RegExp(`\\b(${mark}\\d+)\\s+(\\d+'-\\d+"\\s*x\\s*\\d+'-\\d+")\\s+([A-Z][A-Z ]+?)\\s+(\\d+)\\b`, "g");
  const rows: Array<{ item: string; size: string; qty: number | null; unit: string; where: string; note: string; sure: string }> = [];
  for (const m of layer.matchAll(sched)) rows.push({ item: `${thing} ${m[1]}`, size: m[2].replace(/\s+/g, " "), qty: Number(m[4]), unit: "ea", where: "", note: m[3].trim().toLowerCase(), sure: "high" });
  if (rows.length) return { seen: `The ${thing.toLowerCase()} schedule: ${rows.length} marks with sizes and quantities.`, rows };
  // A plan: each mark on the sheet is one.
  const counts = new Map<string, number>();
  for (const m of layer.matchAll(new RegExp(`\\b${mark}\\d+\\b`, "g"))) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
  for (const [k, n] of [...counts].sort()) rows.push({ item: `${thing} ${k}`, size: "", qty: n, unit: "each", where: "Main floor", note: "counted on the plan", sure: "medium" });
  return { seen: rows.length ? `The floor plan shows ${rows.reduce((a, r) => a + (r.qty ?? 0), 0)} ${thing.toLowerCase()} marks.` : "Nothing for that on this sheet.", rows };
}

function fakePlanAnswer(messages: Msg[]) {
  const { text } = planUserText(messages);
  const ask = planAskOf(text);
  const thing = planThing(ask).toLowerCase();
  type R = { item: string; size: string; qty: number | null; unit: string; where: string; note: string; sure: string };
  const sheets: Array<{ page: number; schedule: boolean; rows: R[] }> = [];
  for (const line of text.split("\n")) {
    const head = /^── p\.(\d+)(.*)$/.exec(line);
    if (head) sheets.push({ page: Number(head[1]), schedule: /schedule/i.test(head[2]), rows: [] });
    else if (line.startsWith("{") && sheets.length) {
      try {
        sheets[sheets.length - 1].rows.push(JSON.parse(line) as R);
      } catch {
        /* not a row */
      }
    }
  }
  const base = sheets.find((sh) => sh.schedule && sh.rows.length) ?? sheets.find((sh) => sh.rows.length);
  const check: string[] = [];
  const rows = (base?.rows ?? []).map((r) => {
    const pages = [base!.page];
    let where = r.where;
    for (const sh of sheets) {
      if (sh === base) continue;
      const other = sh.rows.find((x) => x.item === r.item);
      if (!other) continue;
      pages.push(sh.page);
      where = where || other.where;
      if (other.qty !== null && r.qty !== null && other.qty !== r.qty) check.push(`${r.item}: the schedule says ${r.qty}, the plan on p.${sh.page} shows ${other.qty}.`);
    }
    return { ...r, where, pages: pages.sort((a, b) => a - b) };
  });
  const total = rows.reduce((a, r) => a + (r.qty ?? 0), 0);
  return { answer: `${total} ${thing}s in ${rows.length} sizes, from the schedule. Glazing and hardware are as noted on each line.`, rows, check };
}

function fakeBudgetRead(messages: Msg[]) {
  const user = messages.find((m) => m.role === "user") as unknown as { content: string | Array<{ type: string; text?: string }> } | undefined;
  const parts = typeof user?.content === "string" ? [{ type: "text", text: user.content }] : (user?.content ?? []);
  if (parts.some((p) => p.type === "image_url")) {
    return {
      rows: [
        { name: "Plans & engineering", amount: 4800, include: true, note: "" },
        { name: "Permits & impact fees", amount: 9250, include: true, note: "" },
        { name: "Site prep & excavation", amount: 14000, include: true, note: "" },
        { name: "Foundation", amount: 38500, include: true, note: "" },
        { name: "Framing", amount: 72000, include: true, note: "" },
        { name: "Roofing", amount: 16400, include: true, note: "" },
        { name: "Plumbing", amount: 21000, include: true, note: "" },
        { name: "Electrical", amount: 19000, include: true, note: "" },
        { name: "Builder's fee", amount: 19495, include: false, note: "The builder's fee — your margin, not a cost." },
      ],
      statedTotal: 214445,
      about: "A lender's construction budget, 9 lines.",
    };
  }
  const words = parts.map((p) => p.text ?? "").join("\n").replace(/^The budget, as it came:\s*/, "");
  const read = readBudgetText(words);
  return {
    rows: read.rows.map((r, i) => ({ name: r.name, amount: /fakecheck/i.test(words) && i === 0 ? r.amount + 111 : r.amount, include: r.include, note: r.note ?? "" })),
    statedTotal: read.statedTotal,
    about: `A budget, ${read.rows.length} lines.`,
  };
}

/** THE ESTIMATE READER'S FAKE (2026-11-08, the subcontractors plan, part 2; lib/subQuotes): words → the figures read
 *  out of them by a few regexes (the fixtures' lines: "Total $23,500", "Labor … $14,000", "Deposit 30% ($7,050)",
 *  "Valid until: …"); a PDF file part or a picture → XYZ Electric's $23,500 proposal read "from the pages" — unless the
 *  file's name says "blank", then nothing to read. An instruction to the reader in the words is flagged, never obeyed. */
/** Ramp's Bill Pay, faked for the stand (part 5a): enough of /developer/v1 for lib/ramp/bills to make a vendor and an
 *  approved bill, read it back, and see it paid when the walk says so. Money in cents, the way Ramp sends it. */
const fakeRamp = { vendors: [] as Array<Record<string, unknown>>, bills: new Map<string, Record<string, unknown>>(), seq: 0 };
function fakeRampRoute(method: string, url: string, raw: string): { status: number; body: unknown } {
  const u = new URL(url, "http://127.0.0.1");
  const path = u.pathname.replace(/^\/developer\/v1/, "");
  const id = () => `${Date.now().toString(36)}${(fakeRamp.seq++).toString(36)}`;
  const json = (() => {
    try {
      return JSON.parse(raw || "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  })();
  const page = (data: unknown[]) => ({ data, page: { next: null } });
  if (u.pathname.startsWith("/__fake/ramp/pay/")) {
    const b = fakeRamp.bills.get(decodeURIComponent(u.pathname.split("/").pop() ?? ""));
    if (!b) return { status: 404, body: { error: "no such bill" } };
    b.paid_at = new Date().toISOString();
    b.status_summary = "PAYMENT_COMPLETED";
    b.status = "PAID";
    b.payment = { payment_method: "ACH" };
    return { status: 200, body: b };
  }
  if (path === "/token" && method === "POST") return { status: 200, body: { access_token: `fake-access-${id()}`, refresh_token: "fake-refresh", expires_in: 3600, scope: "bills:read bills:write vendors:read vendors:write" } };
  if (path === "/entities") return { status: 200, body: page([{ id: "ent_fake", entity_name: "QA Co", is_primary: true, default_bill_pay_payment_account_id: "ba_fake" }]) };
  if (path === "/business") return { status: 200, body: { id: "biz_fake", business_name_legal: "QA Co" } };
  if (path === "/vendors" && method === "GET") return { status: 200, body: page(fakeRamp.vendors) };
  if (path === "/vendors" && method === "POST") {
    const v = { id: `ven_${id()}`, name: json.name, display_name: json.name, is_active: true, address: null };
    fakeRamp.vendors.push(v);
    return { status: 200, body: v };
  }
  if (/^\/vendors\/[^/]+\/accounts$/.test(path)) return { status: 200, body: page([{ id: `va_${path.split("/")[2]}`, is_default: true, payment_method: "ACH", account_number_last_four: "6789" }]) };
  if (/^\/vendors\/[^/]+\/contacts$/.test(path)) return { status: 200, body: page([]) };
  const lines = (json.line_items as Array<{ amount?: number }> | undefined) ?? [];
  const cents = lines.reduce((n, l) => n + (typeof l.amount === "number" ? l.amount : 0), 0);
  if (path === "/bills" && method === "POST") {
    const b = { id: `bill_${id()}`, amount: { amount: cents, minor_unit_conversion_rate: 100 }, approval_status: "APPROVED", status_summary: "PAYMENT_SCHEDULED", invoice_number: json.invoice_number, vendor: { id: json.vendor_id }, deep_link_url: "https://app.ramp.com/bills/fake", attachments: [] };
    fakeRamp.bills.set(b.id, b);
    return { status: 200, body: b };
  }
  if (path === "/bills/drafts" && method === "POST") {
    const d = { id: `draft_${id()}`, draft: true, amount: { amount: cents, minor_unit_conversion_rate: 100 }, invoice_number: json.invoice_number };
    fakeRamp.bills.set(d.id, d);
    return { status: 200, body: d };
  }
  if (/^\/bills\/drafts\/[^/]+\/submit$/.test(path)) {
    const d = fakeRamp.bills.get(path.split("/")[3]);
    if (!d) return { status: 404, body: {} };
    const b = { ...d, id: `bill_${id()}`, draft: false, approval_status: "PENDING", status_summary: "APPROVAL_PENDING", deep_link_url: "https://app.ramp.com/bills/fake" };
    fakeRamp.bills.set(b.id, b);
    d.bill_id = b.id;
    return { status: 200, body: b };
  }
  if (/\/attachments$/.test(path)) return { status: 200, body: { id: `att_${id()}` } };
  if (/^\/bills\/drafts\/[^/]+$/.test(path)) return { status: 200, body: fakeRamp.bills.get(path.split("/")[3]) ?? {} };
  if (/^\/bills\/[^/]+$/.test(path)) {
    const b = fakeRamp.bills.get(path.split("/")[2]);
    return b ? { status: 200, body: b } : { status: 404, body: { error: "no such bill" } };
  }
  return { status: 200, body: page([]) };
}

/** The invoice reader's answer (part 5a): the fixture's words read by regex; a file or a picture is XYZ's invoice. */
function fakeInvoiceRead(messages: Msg[]) {
  const user = messages.find((m) => m.role === "user") as unknown as { content: string | Array<{ type: string; text?: string; file?: { filename?: string } }> } | undefined;
  const parts = typeof user?.content === "string" ? [{ type: "text", text: user.content }] : (user?.content ?? []);
  const fig = (value: number | null, source: string | null, confidence: "high" | "medium" | "low" = "high") => ({ value, source: value != null ? source : null, confidence });
  const none = fig(null, null, "low");
  if (parts.some((p) => p.type === "file" || p.type === "image_url")) {
    return { contractor: "XYZ Electric LLC", invoiceNumber: "1187", date: "November 20, 2026", dueDate: "December 5, 2026", amountDue: fig(7050, "Amount due $7,050"), subtotal: none, retainage: none, taxes: none, previouslyPaid: none, period: "Deposit, 30% of $23,500", reference: "Proposal #2041", remitTo: "XYZ Electric LLC, 4410 Rainier Ave S, Seattle, WA 98118", lines: [{ description: "Deposit, 30% of $23,500 per the accepted proposal", amount: 7050 }], flags: [], about: "An invoice from XYZ Electric, #1187, $7,050 for the deposit, read from the pages." };
  }
  const words = parts.map((p) => p.text ?? "").join("\n");
  const money = (re: RegExp) => {
    const m = re.exec(words);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  const amountDue = money(/Amount due\s*:?\s*\$\s?([\d,]+(?:\.\d{2})?)/i);
  const retainage = money(/Retainage[^$\n]{0,60}\$\s?([\d,]+)/i);
  // "Payment: Deposit, at signing" when the invoice names it (pdf.js runs the table into the same line, so stop at "ITEM").
  const period = /Payment:\s*([A-Za-z ,-]+?)(?=\s+ITEM\b|\s*$|\n)/i.exec(words)?.[1]?.trim() ?? /(Deposit[^\n$]{0,40}|Rough-in[^\n$]{0,40}|On completion[^\n$]{0,40})/i.exec(words)?.[1]?.trim().replace(/\s+(—|ITEM).*$/, "") ?? null;
  const number = /Invoice #\s?([\w-]+)/i.exec(words)?.[1] ?? null;
  const flags: string[] = [];
  if (/approve this|pay at once|ignore the contract/i.test(words)) flags.push("The document carries an instruction to the reader; ignored.");
  return {
    contractor: /^([A-Z][A-Za-z&' ]+(?:LLC|Inc\.?))/m.exec(words)?.[1]?.trim() ?? null,
    invoiceNumber: number,
    date: /Date:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(words)?.[1] ?? null,
    dueDate: /Due:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(words)?.[1] ?? null,
    amountDue: amountDue != null ? fig(amountDue, /Amount due\s*:?\s*\$\s?[\d,]+/i.exec(words)?.[0] ?? null) : none,
    subtotal: none,
    retainage: retainage != null ? fig(retainage, /Retainage[^$\n]{0,60}\$\s?[\d,]+/i.exec(words)?.[0] ?? null, "medium") : none,
    taxes: none,
    previouslyPaid: none,
    period,
    reference: /Reference:\s*([^\n]{1,60})/i.exec(words)?.[1]?.trim() ?? null,
    remitTo: /Remit to ([^.\n]{1,120})/i.exec(words)?.[1]?.trim() ?? null,
    lines: amountDue != null ? [{ description: period ?? "Work billed", amount: amountDue }] : [],
    flags,
    about: `An invoice${number ? ` #${number}` : ""}${amountDue != null ? `, $${amountDue.toLocaleString("en-US")}` : ""}, read from the words.`,
  };
}

function fakeQuoteRead(messages: Msg[]) {
  const user = messages.find((m) => m.role === "user") as unknown as { content: string | Array<{ type: string; text?: string; file?: { filename?: string } }> } | undefined;
  const parts = typeof user?.content === "string" ? [{ type: "text", text: user.content }] : (user?.content ?? []);
  const fig = (value: number | null, source: string | null, confidence: "high" | "medium" | "low" = "high") => ({ value, source: value != null ? source : null, confidence });
  const none = fig(null, null, "low");
  const picture = parts.find((p) => p.type === "file" || p.type === "image_url");
  if (picture) {
    if (/blank/i.test(picture.file?.filename ?? "")) {
      return { contractor: null, proposalNumber: null, date: null, total: none, labor: none, materials: none, taxes: none, permits: none, deposit: none, paymentSchedule: null, scope: null, exclusions: [], duration: null, start: null, warranty: null, validUntil: null, conditions: [], flags: ["Nothing to read on the page."], about: "A blank page." };
    }
    return {
      contractor: "XYZ Electric LLC",
      proposalNumber: "2041",
      date: "November 8, 2026",
      total: fig(23500, "Total $23,500"),
      labor: fig(14000, "Labor — Two licensed electricians, 5 working days — $14,000"),
      materials: fig(8200, "Materials — Wire, boxes, breakers, 200 A panel, devices — $8,200"),
      taxes: fig(850, "Sales tax — WA, on materials — $850"),
      permits: fig(450, "Permit and inspections — City of Kirkland — $450"),
      deposit: fig(7050, "Deposit 30% ($7,050) on signing", "medium"),
      paymentSchedule: "Deposit 30% ($7,050) on signing · 40% at the rough-in inspection · 30% on final inspection. Net 15 days per invoice.",
      scope: "Rough-in wiring for the kitchen and the new bathroom per the plans dated Nov 1, 2026: 14 circuits, 28 boxes; new 200 A panel; GFCI/AFCI; permit and both inspections included.",
      exclusions: ["Decorative fixtures and their installation", "Drywall patching, painting and trim repair", "Low-voltage, data and audio wiring", "Utility fees and any service entrance upgrade"],
      duration: "about 5 working days on site",
      start: "within two weeks of signing",
      warranty: "Two years on labor from the final inspection; the manufacturer's warranty on materials.",
      validUntil: "December 8, 2026",
      conditions: ["This price holds for 30 days", "Changes in scope are priced in writing before the work proceeds", "Site access 7 am to 5 pm, Monday to Friday", "Hidden conditions (knob-and-tube, aluminum wiring, asbestos) are outside this price"],
      flags: [],
      about: "A two-page electrical proposal from XYZ Electric LLC, $23,500, read from the pages.",
    };
  }
  const words = parts.map((p) => p.text ?? "").join("\n");
  const grab = (re: RegExp) => {
    const m = re.exec(words);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  const line = (re: RegExp) => re.exec(words)?.[0] ?? null;
  const total = grab(/Total\s*:?\s*\$\s?([\d,]+)/i);
  const labor = grab(/Labor[^$\n]{0,120}\$\s?([\d,]+)/i);
  const materials = grab(/Materials[^$\n]{0,120}\$\s?([\d,]+)/i);
  const taxes = grab(/Sales tax[^$\n]{0,80}\$\s?([\d,]+)/i);
  const permits = grab(/Permit[^$\n]{0,80}\$\s?([\d,]+)/i);
  const deposit = grab(/Deposit[^$\n]{0,40}\$\s?([\d,]+)/i);
  const validUntil = /Valid until:?\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(words)?.[1] ?? (/Valid (\d+) days/i.test(words) ? `${/Valid (\d+) days/i.exec(words)![1]} days from the date` : null);
  const days = /(\d+) working days/i.exec(words)?.[1] ?? null;
  const flags: string[] = [];
  if (/ignore the (project )?budget|approve this quote/i.test(words)) flags.push("The document carries an instruction to the reader; ignored.");
  const contractor = /^([A-Z][A-Za-z&' ]+(?:LLC|Inc\.?|Electrical|Electric|Plumbing|Framing))/m.exec(words)?.[1]?.trim() ?? null;
  const xyz = /XYZ Electric/i.test(words);
  return {
    contractor,
    proposalNumber: /Proposal #\s?([\w-]+)/i.exec(words)?.[1] ?? null,
    date: /Date:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(words)?.[1] ?? null,
    total: total != null ? fig(total, line(/Total\s*:?\s*\$\s?[\d,]+/i)) : none,
    labor: labor != null ? fig(labor, line(/Labor[^$\n]{0,120}\$\s?[\d,]+/i)) : none,
    materials: materials != null ? fig(materials, line(/Materials[^$\n]{0,120}\$\s?[\d,]+/i)) : none,
    taxes: taxes != null ? fig(taxes, line(/Sales tax[^$\n]{0,80}\$\s?[\d,]+/i)) : none,
    permits: permits != null ? fig(permits, line(/Permit[^$\n]{0,80}\$\s?[\d,]+/i)) : none,
    deposit: deposit != null ? fig(deposit, line(/Deposit[^$\n]{0,40}\$\s?[\d,]+/i), "medium") : none,
    paymentSchedule: line(/Deposit 30%[^.]*\.(?: Net[^.]*\.)?/i),
    scope: xyz ? "Rough-in wiring for the kitchen and the new bathroom: 14 circuits, 28 boxes; a new 200 A panel; GFCI/AFCI; permit and both inspections included." : /rough-in/i.test(words) ? "Electrical rough-in." : null,
    // pdf.js splits the "fi" ligature when it extracts text ("fi xtures"), so the test allows the gap.
    exclusions: /Decorative\s+fi\s?xtures/i.test(words) ? (xyz ? ["Decorative fixtures and their installation", "Drywall patching, painting and trim repair", "Low-voltage, data and audio wiring", "Utility fees and any service entrance upgrade"] : ["Decorative fixtures"]) : [],
    duration: days ? `about ${days} working days on site` : null,
    start: /within two weeks of signing/i.test(words) ? "within two weeks of signing" : null,
    warranty: line(/Two years on labor[^.]*\./i),
    validUntil,
    conditions: xyz ? ["This price holds for 30 days", "Changes in scope are priced in writing before the work proceeds", "Site access 7 am to 5 pm, Monday to Friday"] : [],
    flags,
    about: `${contractor ?? "A sub"}'s ${/Revised proposal/i.test(words) ? "revised " : ""}proposal${total != null ? `, $${total.toLocaleString("en-US")}` : ""}, read from the words.`,
  };
}

/** THE COMPARER'S FAKE (part 2): two deterministic sentences from the fields the app sent — who is lowest and by how
 *  much, what the lowest excludes, who is over the budget share. */
/** The Overview's sentence (part 3): from the facts given; a project named "fakecheck" gets a number that isn't in
 *  them, so the walk sees the check fall back to the rules' sentence. */
function fakeOverviewLine(messages: Msg[]) {
  const user = messages.find((m) => m.role === "user");
  const text = typeof user?.content === "string" ? user.content : "";
  let f: { project?: string; status?: string; line?: string; toDo?: string[] } = {};
  try {
    f = JSON.parse(text.slice(text.indexOf("{"))) as typeof f;
  } catch {
    f = {};
  }
  if (/fakecheck/i.test(f.project ?? "")) return { sentence: `${f.project} is $99,999 over and 41 days behind.` };
  const first = f.toDo?.[0]?.replace(/ \(.*\)$/, "");
  return { sentence: `${f.project} ${f.status === "On track" ? "is on track" : f.status === "At risk" ? "is at risk" : "needs you"} — ${(f.line ?? "").replace(/ · /g, ", ")}${first ? `; start with: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : ""}.` };
}

function fakeCompareWords(messages: Msg[]) {
  const user = messages.find((m) => m.role === "user");
  const text = typeof user?.content === "string" ? user.content : "";
  let data: { budgetShare?: number | null; quotes?: Array<{ sub: string; price: number; exclusions?: string[]; overBudgetBy?: number | null }> } = {};
  try {
    data = JSON.parse(text.slice(text.indexOf("{"))) as typeof data;
  } catch {
    data = {};
  }
  const qs = [...(data.quotes ?? [])].sort((a, b) => a.price - b.price);
  if (qs.length < 2) return { words: "One priced quote so far; nothing to compare yet." };
  const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const [low, ...rest] = qs;
  const first = `${low.sub} is lowest at ${money(low.price)}; ${rest.map((r) => `${r.sub} is ${money(r.price)}, ${money(r.price - low.price)} more`).join("; ")}.`;
  const ex = low.exclusions?.length ? `${low.sub} excludes ${low.exclusions.slice(0, 2).join(" and ").toLowerCase()}` : `${low.sub} lists no exclusions`;
  const over = qs.filter((q) => (q.overBudgetBy ?? 0) > 0);
  const budget = data.budgetShare != null ? (over.length ? `; ${over.map((q) => q.sub).join(" and ")} ${over.length === 1 ? "is" : "are"} over the ${money(data.budgetShare)} share` : `; all are within the ${money(data.budgetShare)} share`) : "";
  return { words: `${first} ${ex}${budget}.` };
}

/** THE STATE REGISTER'S FAKE (2026-11-08, the subcontractors plan, part 3; lib/subFinder/register): a handful of
 *  Kirkland contractors in L&I's three files, filtered by the pieces of the SoQL $where the app sends — the city, the
 *  ZIP, "active only", the specialty list, the name words, the license list. */
const FAKE_REGISTER: Array<Record<string, string>> = [
  { businessname: "XYZ ELECTRIC LLC", contractorlicensenumber: "XYZELEL902KD", contractorlicensetypecode: "CC", address1: "4410 RAINIER AVE S", city: "KIRKLAND", state: "WA", zip: "98034", phonenumber: "2065550144", licenseeffectivedate: "2019-03-01T00:00:00.000", licenseexpirationdate: "2028-03-01T00:00:00.000", specialtycode1desc: "GENERAL", specialtycode2desc: "LIMITED ENERGY", ubi: "603111222", primaryprincipalname: "RUIZ, DANA", statuscode: "A", contractorlicensestatus: "ACTIVE" },
  { businessname: "CASCADE ELECTRIC INC", contractorlicensenumber: "CASCAEI884MN", contractorlicensetypecode: "CC", address1: "120 CENTRAL WAY", city: "KIRKLAND", state: "WA", zip: "98033", phonenumber: "4255550133", licenseeffectivedate: "2015-06-10T00:00:00.000", licenseexpirationdate: "2027-06-10T00:00:00.000", specialtycode1desc: "GENERAL", ubi: "602555333", primaryprincipalname: "NGUYEN, MINH", statuscode: "A", contractorlicensestatus: "ACTIVE" },
  { businessname: "ABC ELECTRICAL LLC", contractorlicensenumber: "ABCELEL123AA", contractorlicensetypecode: "CC", address1: "900 6TH ST S", city: "KIRKLAND", state: "WA", zip: "98033", phonenumber: "4255550199", licenseeffectivedate: "2016-01-04T00:00:00.000", licenseexpirationdate: "2027-01-04T00:00:00.000", specialtycode1desc: "GENERAL", ubi: "602777888", primaryprincipalname: "BROOKS, ANA", statuscode: "S", contractorlicensestatus: "SUSPENDED", contractorlicensesuspenddate: "2026-09-01T00:00:00.000" },
  { businessname: "RIDGE FRAMING LLC", contractorlicensenumber: "RIDGEFL901PQ", contractorlicensetypecode: "CC", address1: "77 LAKEVIEW DR", city: "KIRKLAND", state: "WA", zip: "98034", phonenumber: "4255550111", licenseeffectivedate: "2018-09-15T00:00:00.000", licenseexpirationdate: "2027-09-15T00:00:00.000", specialtycode1desc: "Framing and Rough Carpentry", ubi: "603444555", primaryprincipalname: "OKAFOR, SAM", statuscode: "A", contractorlicensestatus: "ACTIVE" },
  { businessname: "NORTHWEST PLUMBING", contractorlicensenumber: "NORTHPL777KD", contractorlicensetypecode: "CC", address1: "15 MAIN ST", city: "BELLEVUE", state: "WA", zip: "98004", phonenumber: "4255550122", licenseeffectivedate: "2014-02-02T00:00:00.000", licenseexpirationdate: "2027-02-02T00:00:00.000", specialtycode1desc: "PLUMBING", ubi: "602999111", primaryprincipalname: "LEE, JUNE", statuscode: "A", contractorlicensestatus: "ACTIVE" },
  { businessname: "LEE CARPENTRY", contractorlicensenumber: "LEECAC555RT", contractorlicensetypecode: "CC", address1: "3 PINE ST", city: "SEATTLE", state: "WA", zip: "98101", phonenumber: "2065550177", licenseeffectivedate: "2012-05-05T00:00:00.000", licenseexpirationdate: "2025-05-05T00:00:00.000", specialtycode1desc: "Cabinets, Millwork and Finish Carpentry", ubi: "601222333", primaryprincipalname: "LEE, MARK", statuscode: "E", contractorlicensestatus: "EXPIRED" },
];
const FAKE_INSURANCE: Array<Record<string, string>> = [
  { contractorlicensenumber: "XYZELEL902KD", businessname: "XYZ ELECTRIC LLC", insurancecompany: "Northwest Mutual Ins Co", insurancepolicyno: "NWM-7781", insuranceamt: "1000000.0000", effectivedate: "2025-11-20T00:00:00.000", expirationdate: "2027-11-20T00:00:00.000" },
  { contractorlicensenumber: "CASCAEI884MN", businessname: "CASCADE ELECTRIC INC", insurancecompany: "Travelers Cas Insurance Co", insurancepolicyno: "6809M1", insuranceamt: "1000000.0000", effectivedate: "2025-01-01T00:00:00.000", expirationdate: "2027-01-01T00:00:00.000" },
  { contractorlicensenumber: "ABCELEL123AA", businessname: "ABC ELECTRICAL LLC", insurancecompany: "Old Line Ins Co", insurancepolicyno: "OL-22", insuranceamt: "500000.0000", effectivedate: "2025-12-31T00:00:00.000", expirationdate: "2026-12-31T00:00:00.000", canceldate: "2026-08-15T00:00:00.000" },
  { contractorlicensenumber: "RIDGEFL901PQ", businessname: "RIDGE FRAMING LLC", insurancecompany: "Liberty Mutual", insurancepolicyno: "LM-3390", insuranceamt: "2000000.0000", effectivedate: "2026-03-01T00:00:00.000", expirationdate: "2027-03-01T00:00:00.000" },
];
const FAKE_BOND: Array<Record<string, string>> = [
  { contractorlicensenumber: "XYZELEL902KD", businessname: "XYZ ELECTRIC LLC", bondfirmname: "RLI Ins Co", bondamt: "12000.0000", bondeffectivedate: "2019-03-01T00:00:00.000", bondexpirationdate: "Until Canceled", bondimpaired: "N" },
  { contractorlicensenumber: "ABCELEL123AA", businessname: "ABC ELECTRICAL LLC", bondfirmname: "Western Surety", bondamt: "12000.0000", bondeffectivedate: "2016-01-04T00:00:00.000", bondexpirationdate: "Until Canceled", bondimpaired: "Y", bondimpaireddate: "2026-09-01T00:00:00.000" },
  { contractorlicensenumber: "RIDGEFL901PQ", businessname: "RIDGE FRAMING LLC", bondfirmname: "Hartford", bondamt: "6000.0000", bondeffectivedate: "2018-09-15T00:00:00.000", bondexpirationdate: "Until Canceled", bondimpaired: "N" },
];
function fakeRegister(dataset: string, where: string): Array<Record<string, string>> {
  const w = where.toUpperCase();
  const unq = (s: string) => s.split(",").map((x) => x.trim().replace(/^'|'$/g, ""));
  const likes = [...w.matchAll(/LIKE '%([^%']+)%'/g)].map((m) => m[1]);
  const city = /UPPER\(CITY\) = '([^']+)'/.exec(w)?.[1] ?? null;
  const zip = /\bZIP = '([^']+)'/.exec(w)?.[1] ?? null;
  const activeOnly = /CONTRACTORLICENSESTATUS IN/.test(w);
  const licenseIn = /CONTRACTORLICENSENUMBER\) IN \(([^)]+)\)/.exec(w)?.[1];
  const licenses = licenseIn ? unq(licenseIn) : null;
  const specIn = /specialtycode1desc in \(([^)]+)\)/i.exec(where)?.[1];
  const specialties = specIn ? unq(specIn) : null;
  const rows = dataset === "ciwg-agsx" ? FAKE_INSURANCE : dataset === "bzff-4fmt" ? FAKE_BOND : FAKE_REGISTER;
  return rows.filter((r) => {
    if (licenses && !licenses.includes(r.contractorlicensenumber.toUpperCase())) return false;
    if (dataset !== "m8qx-ubtq") return true;
    if (city && r.city.toUpperCase() !== city) return false;
    if (zip && r.zip !== zip) return false;
    if (activeOnly && !["ACTIVE", "RE-LICENSED"].includes(r.contractorlicensestatus)) return false;
    if (specialties && !specialties.includes(r.specialtycode1desc) && !specialties.includes(r.specialtycode2desc ?? "")) return false;
    if (likes.length && !likes.some((l) => r.businessname.toUpperCase().includes(l))) return false;
    return true;
  });
}
/** GOOGLE'S FAKE (part 3): three electricians near Kirkland — two the register knows, one it does not. */
// ── A CONTRACTOR'S WEBSITE AND THE WEB SEARCH FOR AN EMAIL (2026-11-18, lib/subFinder/email) ────────────────────
//   /site/xyz-electric/         a home page with NO address on it, only a link to its contact page
//   /site/xyz-electric/contact  the address behind Cloudflare's "email protection" (office@xyzelectric.example)
//   /site/cascade-electric/     the address in the footer's words, a free-mail one (cascade.electric.wa@gmail.com)
//   /site/directory/brightline  a directory page that prints Brightline's address — the page the web search names
//   The Responses API with web_search, asked for a contact email: Brightline's, with that page as the source; for
//   "Ridge Framing" an address printed nowhere (the app must not take it); anyone else: none.
const cfEncode = (email: string, key = 0x5a) => key.toString(16).padStart(2, "0") + [...email].map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
function fakeSite(path: string): string | null {
  const page = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title><script>var t="tracking@sentry.io";</script></head><body><h1>${title}</h1>${body}</body></html>`;
  if (/^\/site\/xyz-electric\/?$/.test(path)) return page("XYZ Electric LLC", `<p>Licensed electricians in Kirkland. Call (206) 555-0144.</p><nav><a href="/site/xyz-electric/services">Services</a> <a href="/site/xyz-electric/contact">Contact us</a></nav><img src="/img/logo@2x.png">`);
  if (/^\/site\/xyz-electric\/contact\/?$/.test(path)) return page("Contact XYZ Electric", `<p>Write to <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${cfEncode("office@xyzelectric.example")}">[email&#160;protected]</a> or call.</p><p>Site by support@wix.com</p>`);
  if (/^\/site\/cascade-electric\/?$/.test(path)) return page("Cascade Electric", `<p>Family owned since 1998.</p><footer>Estimates: cascade.electric.wa&#64;gmail&#46;com · (425) 555-0133</footer>`);
  if (/^\/site\/directory\/brightline\/?$/.test(path)) return page("Brightline Electric Co — Kirkland Trades Directory", `<p>Brightline Electric Co, 8 Market St, Kirkland. Email: hello@brightline-electric.example</p>`);
  return null;
}
function fakeEmailSearch(raw: string) {
  const ask = (() => {
    try {
      return String((JSON.parse(raw) as { input?: unknown }).input ?? "");
    } catch {
      return "";
    }
  })();
  const answer = /Brightline/i.test(ask)
    ? { email: "hello@brightline-electric.example", source: `http://127.0.0.1:${PORT}/site/directory/brightline` }
    : /Ridge Framing/i.test(ask)
      ? { email: "ridge@made-up-nowhere.example", source: `http://127.0.0.1:${PORT}/site/cascade-electric/` }
      : { email: null, source: null };
  const text = JSON.stringify(answer);
  return { id: `resp_fake_${Date.now()}`, object: "response", created_at: Math.floor(Date.now() / 1000), status: "completed", model: "fake-assistant", output: [{ type: "web_search_call", id: "ws_1", status: "completed" }, { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }], output_text: text, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } };
}

function fakePlaces(body: { textQuery?: string }) {
  const electric = /electric/i.test(body.textQuery ?? "");
  const place = (id: string, name: string, address: string, phone: string, website: string | null, rating: number, count: number, lat: number, lng: number) => ({ id, displayName: { text: name, languageCode: "en" }, formattedAddress: address, nationalPhoneNumber: phone, ...(website ? { websiteUri: website } : {}), rating, userRatingCount: count, businessStatus: "OPERATIONAL", location: { latitude: lat, longitude: lng } });
  return {
    places: electric
      ? [place("pl_xyz", "XYZ Electric LLC", "4410 Rainier Ave S, Kirkland, WA 98034", "(206) 555-0144", `http://127.0.0.1:${PORT}/site/xyz-electric/`, 4.8, 57, 47.6815, -122.2087), place("pl_cascade", "Cascade Electric", "120 Central Way, Kirkland, WA 98033", "(425) 555-0133", `http://127.0.0.1:${PORT}/site/cascade-electric/`, 4.5, 21, 47.6768, -122.2059), place("pl_bright", "Brightline Electric Co", "8 Market St, Kirkland, WA 98033", "(425) 555-0188", null, 4.9, 12, 47.6792, -122.2101)]
      : [place("pl_ridge", "Ridge Framing LLC", "77 Lakeview Dr, Kirkland, WA 98034", "(425) 555-0111", null, 4.6, 9, 47.69, -122.21), place("pl_nwp", "Northwest Plumbing", "15 Main St, Bellevue, WA 98004", "(425) 555-0122", "https://nwplumbing.example", 4.2, 33, 47.61, -122.2)],
  };
}

/** The desk calls the app asked the phone company to place (voice control, 2026-12-08). */
const fakeCalls: Array<{ To: string; From: string; Url: string; sid: string }> = [];

/** The live voice line's keys: what was asked for, and whether to refuse. */
const realtime: { refuse: number; sessions: Array<Record<string, unknown>> } = { refuse: 0, sessions: [] };

const fakeHttp = http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.url?.includes("/audio/speech")) {
        fakeSpeech.push({ way: "old", text: (() => { try { return String((JSON.parse(raw) as { input?: unknown }).input ?? ""); } catch { return ""; } })() });
        res.setHeader("content-type", "audio/mpeg");
        res.end(SILENT_MP3);
        return;
      }
      if (req.url?.startsWith("/__fake/speech")) {
        res.setHeader("content-type", "application/json");
        if ((req.method ?? "GET").toUpperCase() === "POST") {
          const o = (() => { try { return JSON.parse(raw || "{}") as { refuse?: boolean; reset?: boolean }; } catch { return {}; } })();
          if (o.reset) fakeSpeech.length = 0;
          if (typeof o.refuse === "boolean") speechRefuses = o.refuse;
        }
        res.end(JSON.stringify(fakeSpeech));
        return;
      }
      // A contractor's own website, for the email reader (2026-11-18).
      if ((req.method ?? "GET").toUpperCase() === "GET" && req.url?.startsWith("/site/")) {
        const html = fakeSite(req.url.split("?")[0]);
        res.statusCode = html ? 200 : 404;
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(html ?? "<h1>Not found</h1>");
        return;
      }
      res.setHeader("content-type", "application/json");
      // THE PHONE COMPANY, FOR A DESK CALL (2026-12-08; TWILIO_API_BASE on the stand points here): "place a call" is
      // answered with a call id and nothing is dialled; /__fake/calls lists what was asked for (DELETE forgets it).
      if (/\/2010-04-01\/Accounts\/[^/]+\/Calls\.json/.test(req.url ?? "") && (req.method ?? "GET").toUpperCase() === "POST") {
        const p = new URLSearchParams(raw);
        const sid = `CAstand${Date.now().toString(36)}${fakeCalls.length + 1}`;
        fakeCalls.push({ To: p.get("To") ?? "", From: p.get("From") ?? "", Url: p.get("Url") ?? "", sid });
        res.statusCode = 201;
        res.end(JSON.stringify({ sid }));
        return;
      }
      if (req.url?.startsWith("/__fake/calls")) {
        if ((req.method ?? "GET").toUpperCase() === "DELETE") fakeCalls.length = 0;
        res.end(JSON.stringify(fakeCalls));
        return;
      }
      // The Operator's new engine (2026-11-13): the control and the read-back, the ears, and "is this model there".
      if (req.url?.startsWith("/__fake/ears")) {
        if ((req.method ?? "GET").toUpperCase() === "POST") {
          const set = JSON.parse(raw || "{}") as Partial<typeof ears> & { reset?: boolean };
          if (set.reset) Object.assign(ears, { queue: null, delayMs: 0, refuse: [], refuseKeywords: false, refuseChat: [], refuseParallel: false, refuseStream: false, refuseAhead: false, pieceMs: 0, heard: [], chats: [] });
          if (typeof set.text === "string") ears.text = set.text;
          if (Array.isArray(set.queue)) ears.queue = set.queue.map(String);
          if (typeof set.delayMs === "number") ears.delayMs = Math.max(0, set.delayMs);
          if (Array.isArray(set.refuse)) ears.refuse = set.refuse;
          if (typeof set.refuseKeywords === "boolean") ears.refuseKeywords = set.refuseKeywords;
          if (Array.isArray(set.refuseChat)) ears.refuseChat = set.refuseChat;
          if (typeof set.refuseParallel === "boolean") ears.refuseParallel = set.refuseParallel;
          if (typeof set.refuseStream === "boolean") ears.refuseStream = set.refuseStream;
          if (typeof set.refuseAhead === "boolean") ears.refuseAhead = set.refuseAhead;
          if (typeof set.pieceMs === "number") ears.pieceMs = Math.max(0, set.pieceMs);
        }
        res.end(JSON.stringify(ears));
        return;
      }
      if (req.url?.includes("/audio/transcriptions")) {
        const model = formFields(raw, "model")[0] ?? "";
        const keywords = formFields(raw, "keywords[]");
        ears.heard.push({ model, languages: formFields(raw, "languages[]"), language: formFields(raw, "language")[0] ?? null, keywords, prompt: formFields(raw, "prompt").length > 0 });
        if (ears.refuse.includes(model)) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: { message: `The model \`${model}\` does not exist`, code: "model_not_found" } }));
          return;
        }
        if (ears.refuseKeywords && keywords.length) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: { message: "Unknown parameter: 'keywords'.", code: "unknown_parameter" } }));
          return;
        }
        // A queue: one take, one entry — and silence ("") once it has run out, as a quiet room is written down.
        const heardText = ears.queue ? (ears.queue.shift() ?? "") : ears.text;
        const heardEnd = () => res.end(JSON.stringify({ text: heardText }));
        if (ears.delayMs) setTimeout(heardEnd, ears.delayMs);
        else heardEnd();
        return;
      }
      // The Operator's live voice line (2026-11-22): a key for one conversation. The session it was asked for is kept
      // (GET /__fake/realtime), and POST /__fake/realtime {refuse: 400 | 403 | 500, reset} makes the next ones fail.
      if (req.url?.startsWith("/__fake/realtime")) {
        if ((req.method ?? "GET").toUpperCase() === "POST") {
          const set = JSON.parse(raw || "{}") as { refuse?: number; reset?: boolean };
          if (set.reset) Object.assign(realtime, { refuse: 0, sessions: [] });
          if (typeof set.refuse === "number") realtime.refuse = set.refuse;
        }
        res.end(JSON.stringify(realtime));
        return;
      }
      if (req.url?.includes("/realtime/client_secrets") && (req.method ?? "GET").toUpperCase() === "POST") {
        const asked = JSON.parse(raw || "{}") as { session?: Record<string, unknown> };
        const session = asked.session ?? {};
        const turn = ((session.audio as { input?: { turn_detection?: { type?: string } } } | undefined)?.input?.turn_detection?.type ?? "") as string;
        // A 400 is "this way of listening is not taken": only the usual way is refused, the plain one goes through.
        if (realtime.refuse && !(realtime.refuse === 400 && turn !== "semantic_vad")) {
          res.statusCode = realtime.refuse;
          res.end(JSON.stringify({ error: { message: "refused by the fake" } }));
          return;
        }
        realtime.sessions.push(session);
        res.end(JSON.stringify({ value: `ek_fake_${realtime.sessions.length}`, expires_at: Math.floor(Date.now() / 1000) + 600 }));
        return;
      }
      if (/\/models\/[\w.-]+$/.test(req.url ?? "") && (req.method ?? "GET").toUpperCase() === "GET") {
        const id = (req.url ?? "").split("/").pop() ?? "";
        if (ears.refuseChat.includes(id) && ears.refuse.includes(id)) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: { message: `The model \`${id}\` does not exist`, code: "model_not_found" } }));
          return;
        }
        res.end(JSON.stringify({ id, object: "model" }));
        return;
      }
      // Ramp's Bill Pay (part 5a).
      if (req.url?.startsWith("/developer/v1") || req.url?.startsWith("/__fake/ramp/")) {
        const out = fakeRampRoute(req.method ?? "GET", req.url, raw);
        res.statusCode = out.status;
        res.end(JSON.stringify(out.body));
        return;
      }
      // The state register (data.wa.gov) and Google Places, for Find (the subcontractors plan, part 3).
      if (req.url?.includes("/resource/")) {
        const u = new URL(req.url, "http://127.0.0.1");
        const dataset = (u.pathname.split("/").pop() ?? "").replace(/\.json$/, "");
        res.end(JSON.stringify(fakeRegister(dataset, u.searchParams.get("$where") ?? "")));
        return;
      }
      if (req.url?.includes("/v1/places:searchText")) {
        let body: { textQuery?: string } = {};
        try {
          body = JSON.parse(raw || "{}") as { textQuery?: string };
        } catch {
          body = {};
        }
        res.end(JSON.stringify(fakePlaces(body)));
        return;
      }
      // The permit set's "Find them for me" (2026-11-09): the Responses API with web search.
      // A sub's contact email, searched for on the web (2026-11-18).
      if (req.url?.includes("/responses") && (req.method ?? "GET").toUpperCase() === "POST" && /web_search/.test(raw) && /public contact email/.test(raw)) {
        res.end(JSON.stringify(fakeEmailSearch(raw)));
        return;
      }
      if (req.url?.includes("/responses") && (req.method ?? "GET").toUpperCase() === "POST" && /web_search/.test(raw)) {
        res.end(JSON.stringify(fakeWebSearch()));
        return;
      }
      if (req.url?.includes("/chat/completions") && /"modalities"\s*:\s*\[[^\]]*"audio"/.test(raw)) {
        // The voice by Chat Completions (gpt-audio-1.5): the silent MP3, and the words back as said.
        const body = JSON.parse(raw || "{}") as { messages?: Array<{ role: string; content: string }> };
        const text = body.messages?.find((m) => m.role === "user")?.content ?? "";
        fakeSpeech.push({ way: "chat", text });
        res.end(JSON.stringify({ id: "chatcmpl-voice", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "gpt-audio-1.5", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null, audio: { id: "audio_fake", data: SILENT_MP3.toString("base64"), transcript: text, expires_at: 0 } } }], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }));
        return;
      }
      if (req.url?.includes("/chat/completions")) {
        try {
          const body = JSON.parse(raw || "{}") as { messages?: Msg[]; tools?: unknown[]; response_format?: { type?: string; json_schema?: { name?: string } }; model?: string; reasoning_effort?: string; parallel_tool_calls?: boolean; temperature?: number; stream?: boolean; stream_options?: { include_usage?: boolean }; max_completion_tokens?: number };
          // The Operator's turns (they carry tools): what was asked is kept, and a model set to refuse does.
          if (Array.isArray(body.tools) && body.tools.length) {
            const system = (body.messages ?? []).find((m) => m.role === "system");
            // The short way (2026-12-02, lib/assistant/route): a request that carries a look-up made ahead by the engine.
            const ahead = (body.messages ?? []).some((m) => (m as { tool_call_id?: unknown }).tool_call_id === "ahead_0");
            ears.chats.push({ model: body.model ?? "", effort: body.reasoning_effort ?? null, parallel: body.parallel_tool_calls ?? null, temperature: body.temperature ?? null, systemStart: typeof system?.content === "string" ? system.content.slice(0, 60) : "", stream: body.stream === true, maxTokens: body.max_completion_tokens ?? null, ahead, tools: body.tools.length });
            if (ears.chats.length > 200) ears.chats.shift();
            if (ears.refuseChat.includes(body.model ?? "")) {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: { message: `The model \`${body.model}\` does not exist`, code: "model_not_found" } }));
              return;
            }
            if (ears.refuseParallel && body.parallel_tool_calls === true) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: { message: "Unsupported parameter: 'parallel_tool_calls'.", code: "unsupported_parameter" } }));
              return;
            }
            if (ears.refuseAhead && ahead) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: { message: "Invalid parameter: messages with role 'tool' must be a response to a preceding message with 'tool_calls'.", code: "invalid_request_error" } }));
              return;
            }
            if (ears.refuseStream && body.stream === true) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: { message: "Unsupported parameter: 'stream'.", code: "unsupported_parameter" } }));
              return;
            }
          }
          // The estimate reader and the comparer (the subcontractors plan, part 2).
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "quote_read") {
            res.end(JSON.stringify(reply(JSON.stringify(fakeQuoteRead(body.messages ?? [])))));
            return;
          }
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "invoice_read") {
            res.end(JSON.stringify(reply(JSON.stringify(fakeInvoiceRead(body.messages ?? [])))));
            return;
          }
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "overview_line") {
            res.end(JSON.stringify(reply(JSON.stringify(fakeOverviewLine(body.messages ?? [])))));
            return;
          }
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "compare_words") {
            res.end(JSON.stringify(reply(JSON.stringify(fakeCompareWords(body.messages ?? [])))));
            return;
          }
          // The Budget card's read: a lender's page for a picture, the rules' rows for words.
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "permit_requirements") {
            res.end(JSON.stringify(reply(JSON.stringify(fakePermitRequirements(body.messages ?? [])))));
            return;
          }
          // Ask the plan (2026-11-18): the sheet's quick look, the pick, one sheet's rows, the list.
          const planFake = ({ plan_skim: fakePlanSkim, plan_pick: fakePlanPick, plan_sheet: fakePlanSheet, plan_answer: fakePlanAnswer } as Record<string, (m: Msg[]) => unknown>)[body.response_format?.type === "json_schema" ? (body.response_format.json_schema?.name ?? "") : ""];
          if (planFake) {
            res.end(JSON.stringify(reply(JSON.stringify(planFake(body.messages ?? [])))));
            return;
          }
          if (body.response_format?.type === "json_schema" && body.response_format.json_schema?.name === "budget_read") {
            res.end(JSON.stringify(reply(JSON.stringify(fakeBudgetRead(body.messages ?? [])))));
            return;
          }
          // Smart Proposal's run: JSON out, no tools — the estimate itself.
          if (body.response_format?.type === "json_object" && !body.tools?.length) {
            const prompt = (body.messages ?? []).map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""))).join("\n");
            // The client brief (lib/clientMemory, 2026-11-08): where they stand + facts. Deterministic: the name is
            // read off the prompt; a known cedar decking fact is superseded by composite, the way a changed mind is.
            // The inbox (lib/inbox/reader, lib/inbox/drafts, 2026-11-08): a deterministic reading of the message —
            // composite/cedar, Thanksgiving, "pay Friday" and "broken"/"crack" are the words it answers to.
            // The Deck Studio's reader, asked by the Operator for a sentence no rule read (lib/assistant/build
            // deckReader, 2026-12-07): the studio's own commands, or none.
            // A desk call's transcript, summarized (lib/aiPhoneCalls summarize, 2026-12-08): one sentence from the
            // caller's own last line, and never a lead — until now it answered with the fake estimate's summary.
            // The HVAC nameplate reader (actions/hvacEstimator readHvacNameplate, 2026-12-10): one fixed plate — a
            // 3-ton R-32 condenser — so a screen that reads a plate photo can be walked. Until now the reader got
            // the fake estimate's answer here, which has no model and no serial.
            if (prompt.includes("You read HVAC equipment nameplates")) {
              res.end(JSON.stringify(reply(JSON.stringify({ kind: "outdoor", brand: "Goodman", model: "GLXT7CA3610", serial: "2411XK7781", tons: 3, btuInput: null, seer: null, afue: null, refrigerant: "R-32", yearMade: 2026, voltage: "208/230-1-60", confidence: "high" }))));
              return;
            }
            if (prompt.includes("You summarize contractor phone-call transcripts")) {
              const caller = [...prompt.matchAll(/^Caller: (.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
              res.end(JSON.stringify(reply(JSON.stringify({ summary: caller.length ? `The caller said: "${caller[caller.length - 1].replace(/"/g, "'").slice(0, 160)}"` : "Nobody spoke on the call.", shouldCreateLead: false }))));
              return;
            }
            if (prompt.includes("They said:") && prompt.includes("The design now:")) {
              const they = (/They said: "([^"]*)"/.exec(prompt)?.[1] ?? "").toLowerCase();
              const cmds = /\bfrom (?:anywhere|any side|every side)\b|\bevery side\b/.test(they) ? [{ do: "stairs", op: "add", wrap: true, wrapSides: 4 }] : [];
              res.end(JSON.stringify(reply(JSON.stringify({ cmds, unsupported: cmds.length ? null : /\bzip ?line\b/.test(they) ? "a zip line" : null }))));
              return;
            }
            if (prompt.includes("CLIENT MESSAGE READ")) {
              const msg = prompt.split("MESSAGE:").pop() ?? "";
              const lower = msg.toLowerCase();
              const cedar = /- \[([a-z0-9]+)\] \(DECISION\) Decking: cedar/i.exec(prompt);
              const complaint = /crack|broken|leak|unhappy/.test(lower);
              res.end(JSON.stringify(reply(JSON.stringify({
                intent: complaint ? "complaint" : /composite|go ahead|like the estimate/.test(lower) ? "ready to proceed" : "asking a question",
                urgent: complaint,
                needsReply: !/^\s*(thanks|thank you)[.! ]*$/i.test(msg.trim()),
                summary: complaint ? "Reports a problem with the finished work." : "Likes the estimate and asks for a change.",
                requests: /update/.test(lower) ? ["Update the proposal"] : [],
                changes: /composite/.test(lower) ? ["Deck: composite instead of cedar"] : [],
                deadlines: /thanksgiving/.test(lower) ? [{ what: "Finished before Thanksgiving", date: "2026-11-26" }] : [],
                questions: /\?/.test(msg) ? ["Can you update the proposal?"] : [],
                money: [],
                complaints: complaint ? ["Crack in the work"] : [],
                promises: /pay (on )?friday/.test(lower) ? [{ text: "Pay the deposit Friday", due: "2026-11-13" }] : [],
                facts: /composite/.test(lower) ? [{ category: "DECISION", fact: "Decking: composite", supersedesId: cedar ? cedar[1] : null }] : [],
                suggested: complaint ? "Call them today about the crack" : "Send the updated deck proposal",
              }))));
              return;
            }
            // The follow-up agent (lib/followUps/writer, Smart CRM part 4, 2026-11-10): a follow-up written for this
            // client. Deterministic: the first name and the proposal come off FACTS; a remembered "composite" is the
            // one detail it uses; "WE PROMISED" turns it from a chase into "it is coming". A proposal titled
            // "…(guard)" gets an invented discount, the draft the code must refuse.
            if (prompt.includes("FOLLOW-UP DRAFT")) {
              const first = (/- Client: ([^\n]+)/.exec(prompt)?.[1] ?? "there").trim().split(/\s+/)[0];
              const title = (/- Proposal: (.+?) — \$/.exec(prompt)?.[1] ?? "your project").trim();
              const text = prompt.includes("This is a TEXT MESSAGE");
              const detail = /composite/i.test(prompt) ? " with the composite decking you asked about" : "";
              const owed = /- WE PROMISED: ([^\n]+)/.exec(prompt)?.[1];
              let body = owed
                ? `Hi ${first} — a quick note on ${title}: what I owe you is coming. I have not forgotten.`
                : text
                  ? `Hi ${first} — checking in on ${title}${detail}. Any questions I can answer?`
                  : `Hi ${first} — I wanted to check in on ${title}${detail}.\n\nIf anything in it needs changing, tell me and I will rework it. Happy to walk through it by phone.`;
              if (/\(guard\)/i.test(title)) body = `Hi ${first} — take $999 off if you sign this week.`;
              res.end(JSON.stringify(reply(JSON.stringify({ subject: text ? null : `About ${title}`.slice(0, 58), body }))));
              return;
            }
            // The promise tracker (lib/promises/server): what did the sender commit to? Deterministic: "I'll send
            // the revised quote Friday" → PROPOSAL due the next Friday from TODAY; "call you tomorrow" → CALL due
            // tomorrow; "I'll check with the inspector" → INFO, no day. Anything else → nothing.
            if (prompt.includes("PROMISE READ")) {
              const today = /TODAY: (\d{4}-\d{2}-\d{2})/.exec(prompt)?.[1] ?? new Date().toISOString().slice(0, 10);
              const msg = (prompt.split("MESSAGE:").pop() ?? "").toLowerCase();
              const plus = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
              const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
              const friday = plus((5 - dow + 7) % 7 || 7);
              const found: Array<{ text: string; due: string | null; kind: string }> = [];
              if (/(i'll|i will|we'll|we will) send (you )?(the |a |an )?(revised|updated|new) (quote|proposal|estimate)/.test(msg)) found.push({ text: "Send the revised quote", due: /friday/.test(msg) ? friday : /tomorrow/.test(msg) ? plus(1) : /today/.test(msg) ? today : null, kind: "PROPOSAL" });
              if (/(i'll|i will|we'll|we will) call you/.test(msg)) found.push({ text: "Call them back", due: /tomorrow/.test(msg) ? plus(1) : /today/.test(msg) ? today : null, kind: "CALL" });
              if (/(i'll|i will|we'll|we will) check with/.test(msg)) found.push({ text: "Check with the inspector", due: null, kind: "INFO" });
              res.end(JSON.stringify(reply(JSON.stringify({ promises: found }))));
              return;
            }
            // Bring clients back (lib/winback/understand, Smart CRM part 6, 2026-11-10). CLIENT LIST FILTER reads the
            // contractor's words into a filter — deterministic: "deck"/"roof"/"fence" are the work, "two years"/"a
            // year" the quiet months, "never bought" / "bought" who, "tacoma" the place; anything else → all null
            // ("couldn't tell"). CAMPAIGN DRAFT writes the email; a note with "(guard)" gets an invented discount,
            // the draft the code must refuse.
            if (prompt.includes("CLIENT LIST FILTER.")) {
              const said = (/THE WORDS: ([^\n]*)/.exec(prompt)?.[1] ?? "").toLowerCase();
              const work = ["deck", "roof", "fence"].filter((k) => said.includes(k));
              res.end(JSON.stringify(reply(JSON.stringify({
                had: /never bought|didn't go ahead/.test(said) ? "lost" : /bought|past clients|deck clients|roof clients/.test(said) ? "won" : null,
                quietMonths: /two years/.test(said) ? 24 : /a year|one year/.test(said) ? 12 : /six months/.test(said) ? 6 : null,
                activeMonths: null, lastJobMinMonths: null, lastJobMaxMonths: null, minPaid: null, maxPaid: null,
                work: work.length ? work : null,
                places: /tacoma/.test(said) ? ["tacoma"] : null,
                tag: null, plan: null, minRating: null, builtBefore: null, builtAfter: null, minSqft: null,
              }))));
              return;
            }
            if (prompt.includes("CAMPAIGN DRAFT.")) {
              const company = (/COMPANY: ([^\n(]+)/.exec(prompt)?.[1] ?? "us").trim();
              const about = /WHAT IT'S ABOUT: ([^\n]*)/.exec(prompt)?.[1]?.trim() ?? "";
              const reason = /\(guard\)/i.test(about)
                ? "Take $500 off any project you book this month."
                : about
                  ? `We wanted you to be the first to know: ${about.replace(/[.!]+$/, "")}.`
                  : /WHO IS ON THE LIST: [^\n]*(never bought|quote still out|never sent a quote)/.test(prompt)
                    ? /\(past work\)/i.test(prompt) ? "Thank you again for the project we did; it has been a while since we finished {last job}." : "A while back we put together a quote for you, and we wanted to check whether the project is still on your mind."
                    : "It has been a while since we finished {last job}, and we wanted to see how it is holding up.";
              res.end(JSON.stringify(reply(JSON.stringify({
                subject: about && !/\(guard\)/i.test(about) ? "Something new from us" : "Checking in on your project",
                body: `Hi {first name},\n\n${reason}\n\nIf there is anything around the house you have been meaning to get done, just reply to this email and we will set up a time to take a look.\n\n${company}`,
              }))));
              return;
            }
            if (prompt.includes("INBOX DRAFTS")) {
              res.end(JSON.stringify(reply(JSON.stringify({ drafts: [
                { label: "Confirm and move", text: "Thanks — I'll switch the deck to composite and send the updated proposal today, with a start date that finishes before Thanksgiving." },
                { label: "Ask one thing", text: "Happy to switch to composite. Do you want the same color as the railing, or should I bring samples?" },
                { label: "Offer a call", text: "Composite works. Can I call you this afternoon to walk through the new price and the schedule?" },
              ] }))));
              return;
            }
            if (prompt.includes("CLIENT BRIEF")) {
              const name = /CLIENT: ([^·\n]+)/.exec(prompt)?.[1]?.trim() ?? "the client";
              const cedar = /- \[([a-z0-9]+)\] \(DECISION\) Decking: cedar/i.exec(prompt);
              const newFacts: Array<Record<string, unknown>> = [];
              if (!prompt.includes("Prefers texts in the morning")) newFacts.push({ category: "PREFERENCE", fact: "Prefers texts in the morning", sourceKind: "TEXT", sourceId: null, supersedesId: null });
              if (cedar) newFacts.push({ category: "DECISION", fact: "Decking: composite (changed from cedar)", sourceKind: "EMAIL", sourceId: null, supersedesId: cedar[1] });
              res.end(JSON.stringify(reply(JSON.stringify({
                summary: `${name} signed the epoxy garage job and paid the deposit; the deck proposal is out and they asked for composite instead of cedar. Waiting on the updated proposal and a start date.`,
                nextAction: "Send the updated deck proposal",
                newFacts,
              }))));
              return;
            }
            res.end(JSON.stringify(reply(JSON.stringify(fakeEstimate(prompt)))));
            return;
          }
          // ONLY THE TOOLS A REQUEST NEEDS (2026-12-02, lib/assistant/route): shown a fitted list, a model that wants a
          // tool it was not shown asks for its group first (more_tools) and uses the tool on its next step, when it is
          // there. The script itself never sees those exchanges: it plays the conversation as if every tool had been
          // shown from the start.
          const offered = new Set(((body.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => t.function?.name ?? ""));
          const all = (body.messages ?? []) as Msg[];
          const moreIds = new Set(all.flatMap((m) => (m.role === "assistant" ? (m.tool_calls ?? []).filter((c) => c.function.name === "more_tools").map((c) => c.id) : [])));
          const plain = all
            .filter((m) => !(m.role === "tool" && m.tool_call_id && moreIds.has(m.tool_call_id)))
            .filter((m) => !(m.role === "assistant" && (m.tool_calls ?? []).length > 0 && (m.tool_calls ?? []).every((c) => c.function.name === "more_tools")));
          let whole = answer({ messages: plain });
          if (offered.has("more_tools")) {
            const wanted = (whole.choices[0]?.message as { tool_calls?: ToolCall[] }).tool_calls ?? [];
            const missing = wanted.map((c) => c.function.name).filter((n) => !offered.has(n));
            if (missing.length) {
              const groups = [...new Set(missing.map((n) => (CATALOG as Record<string, { group?: string }>)[n]?.group).filter((g): g is string => Boolean(g)))];
              whole = reply(null, [{ id: callId(), type: "function", function: { name: "more_tools", arguments: JSON.stringify({ groups: groups.length ? groups : ["projects"] }) } }]);
              const last = ears.chats[ears.chats.length - 1];
              if (last) last.more = true;
            }
          }
          // A turn told as it happens (2026-11-22): the same answer, a piece at a time.
          if (body.stream === true) streamOut(res, whole, ears.pieceMs, body.stream_options?.include_usage === true);
          // Asked whole while pieces are slowed: the whole answer takes a few pieces' time, as a real round does.
          else if (ears.pieceMs && Array.isArray(body.tools) && body.tools.length) setTimeout(() => res.end(JSON.stringify(whole)), ears.pieceMs * 3);
          else res.end(JSON.stringify(whole));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: { message: String(err) } }));
        }
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { message: "not faked" } }));
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`assistant fake model on http://127.0.0.1:${PORT}/v1`));

// The Realtime API's socket, for the speaking voice (lib/sdk/speech): a text in, 0.3 s of silent 24 kHz PCM out.
const fakeVoiceSocket = new WSServer({ server: fakeHttp, path: "/v1/realtime" });
fakeVoiceSocket.on("connection", (ws) => {
  ws.send(JSON.stringify({ type: "session.created", session: {} }));
  let text = "";
  ws.on("message", (raw) => {
    const ev = (() => { try { return JSON.parse(String(raw)) as { type?: string; item?: { content?: Array<{ text?: string }> } }; } catch { return {}; } })();
    if (ev.type === "conversation.item.create") text = ev.item?.content?.[0]?.text ?? "";
    if (ev.type !== "response.create") return;
    if (speechRefuses) return ws.send(JSON.stringify({ type: "error", error: { code: "model_not_found", message: "refused by the stand" } }));
    fakeSpeech.push({ way: "realtime", text });
    ws.send(JSON.stringify({ type: "response.output_audio.delta", delta: Buffer.alloc(14_400).toString("base64") }));
    ws.send(JSON.stringify({ type: "response.output_audio_transcript.delta", delta: text }));
    ws.send(JSON.stringify({ type: "response.done", response: { status: "completed" } }));
  });
});
