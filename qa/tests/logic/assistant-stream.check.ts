// The Operator answers as it works (lib/assistant/stream, 2026-11-22 — owner: "the AI operator is so slow … make it
// responsive as it shows on this video"): a streamed completion put back together, what it says as it goes, the
// page's live turn, the lines on the wire, and the readout. Plain objects in, no model and no server.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-stream.check.ts
import { ACK_LINES, EMPTY_TURN, newAssembler, readLines, stepLine, takeEvent, wantsAck, type StreamChunk, type TurnEvent } from "../../../src/lib/assistant/stream";
import { speedLine } from "../../../src/lib/assistant/words";
import type { FeedAction } from "../../../src/lib/assistant/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};

const delta = (d: NonNullable<NonNullable<StreamChunk["choices"]>[number]["delta"]>): StreamChunk => ({ choices: [{ delta: d }] });
const run = (chunks: StreamChunk[]) => {
  const seen: string[] = [];
  const asm = newAssembler({ onCall: (i, name) => seen.push(`call ${i} ${name}`), onWords: (t) => seen.push(`words ${t}`), onClear: () => seen.push("clear") });
  for (const c of chunks) asm.push(c);
  return { seen, msg: asm.done() };
};

// One look-up, as OpenAI streams it: the role, the call's id and name, its arguments in pieces, the usage.
{
  const { seen, msg } = run([
    delta({ content: "" }),
    delta({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "projects_overview", arguments: "" } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '{"ask":' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '"behind"}' } }] }),
    { choices: [], usage: { prompt_tokens: 35000, prompt_tokens_details: { cached_tokens: 33600 } } },
  ]);
  check("a look-up is told once, the moment its name is known", seen.join("|") === "call 0 projects_overview", seen);
  check("… and its arguments are whole at the end", msg.tool_calls[0]?.function.arguments === '{"ask":"behind"}' && msg.tool_calls[0]?.id === "call_a" && msg.content === null, msg);
  check("the prompt's tokens and the share kept ready are read", msg.usage?.prompt_tokens === 35000 && msg.usage.cached_tokens === 33600, msg.usage);
}
// A name that arrives in pieces is told when its arguments begin, never half a name.
{
  const { seen, msg } = run([delta({ tool_calls: [{ index: 0, function: { name: "open_" } }] }), delta({ tool_calls: [{ index: 0, function: { name: "proposals" } }] }), delta({ tool_calls: [{ index: 0, function: { arguments: "{}" } }] })]);
  check("a name in pieces is told whole", seen.join("|") === "call 0 open_proposals" && msg.tool_calls[0]?.function.name === "open_proposals", seen);
}
// A call with no arguments at all is still told, at the end.
{
  const { seen, msg } = run([delta({ tool_calls: [{ index: 0, function: { name: "today" } }] })]);
  check("a call never given arguments is told at the end", seen.join("|") === "call 0 today" && msg.tool_calls.length === 1, seen);
}
// Two look-ups asked for at once keep their places.
{
  const { seen, msg } = run([
    delta({ tool_calls: [{ index: 0, id: "c0", function: { name: "find", arguments: "" } }] }),
    delta({ tool_calls: [{ index: 1, id: "c1", function: { name: "crew", arguments: "" } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '{"q":"Lee"}' } }] }),
    delta({ tool_calls: [{ index: 1, function: { arguments: "{}" } }] }),
  ]);
  check("two look-ups at once: both told, each with its own arguments", seen.join("|") === "call 0 find|call 1 crew" && msg.tool_calls.map((c) => c.function.arguments).join("|") === '{"q":"Lee"}|{}' && msg.indexes.join() === "0,1", { seen, msg });
}
// A gap in the stream's numbering: the calls that exist keep the number they were told with.
{
  const { seen, msg } = run([delta({ tool_calls: [{ index: 2, id: "c2", function: { name: "money", arguments: "{}" } }] })]);
  check("a call numbered 2 with none before it is one call, still numbered 2", msg.tool_calls.length === 1 && msg.indexes[0] === 2 && seen[0] === "call 2 money", { seen, msg });
}
// The answer: every piece hands on the whole of it so far.
{
  const { seen, msg } = run([delta({ content: "" }), delta({ content: "You have " }), delta({ content: "3 open " }), delta({ content: "proposals." })]);
  check("the answer grows a piece at a time", seen.join("|") === "words You have |words You have 3 open |words You have 3 open proposals." && msg.content === "You have 3 open proposals." && msg.tool_calls.length === 0, seen);
}
// Words first, a tool call after them: they were not the answer.
{
  const { seen, msg } = run([delta({ content: "Let me look." }), delta({ tool_calls: [{ index: 0, id: "c", function: { name: "find", arguments: "{}" } }] }), delta({ content: " (still looking)" })]);
  check("words before a tool call are taken back, and none are shown after it", seen.join("|") === "words Let me look.|clear|call 0 find" && msg.tool_calls.length === 1, seen);
}

// The page's live turn.
{
  const card = { id: "act1", tool: "send_proposal", status: "AWAITING", readback: "Send the Smith roof proposal to smith@example.com?", result: null, createdAt: "2026-11-22T00:00:00.000Z", facts: [], progress: null, link: null } as unknown as FeedAction;
  const events: TurnEvent[] = [
    { t: "step", id: "0:0", tool: "find", label: "Find", kind: "read" },
    { t: "step", id: "0:0", tool: "find", label: "Find", kind: "read" },
    { t: "stepDone", id: "0:0" },
    { t: "step", id: "1:0", tool: "send_proposal", label: "Send a proposal", kind: "write" },
    { t: "card", action: card },
    { t: "card", action: card },
    { t: "words", text: "Sure" },
    { t: "clear" },
  ];
  const turn = events.reduce(takeEvent, EMPTY_TURN);
  check("a step is listed once and ticked when it ends", turn.steps.length === 2 && turn.steps[0].done && !turn.steps[1].done, turn.steps);
  check("a read-back is shown once", turn.cards.length === 1 && turn.cards[0].id === "act1");
  check("words taken back are gone", turn.words === "");
  const less = takeEvent(turn, { t: "stepGone", id: "1:0" });
  check("a step not taken after all goes, the others stay", less.steps.length === 1 && less.steps[0].id === "0:0" && turn.steps.length === 2, less.steps);
  check("the empty turn is never changed in place", EMPTY_TURN.steps.length === 0 && EMPTY_TURN.cards.length === 0);
  check("a step's line names what is being done", stepLine(turn.steps[0]) === "Checked · Find" && stepLine(turn.steps[1]) === "Getting it ready · Send a proposal" && stepLine({ label: "Deck estimate", kind: "build", done: false }) === "Starting · Deck estimate" && stepLine({ label: "Find", kind: "read", done: false }) === "Checking · Find");
}

// "One sec.": only for a look-up, only in English.
{
  const read: TurnEvent = { t: "step", id: "0:0", tool: "find", label: "Find", kind: "read" };
  check("a look-up earns a spoken one-sec", wantsAck(read, "en-US"));
  check("a change's read-back and a build do not", !wantsAck({ ...read, kind: "write" }, "en-US") && !wantsAck({ ...read, kind: "build" }, "en-US") && !wantsAck({ t: "words", text: "hi" }, "en-US"));
  check("another language is not spoken to in English", !wantsAck(read, "ru-RU") && !wantsAck(read, "es-US"));
  check("there are a few short lines to say", ACK_LINES.length >= 3 && ACK_LINES.every((l) => l.length <= 16 && /\.$/.test(l)));
}

// The readout says how long the model was waited for before its first word.
{
  const line = speedLine({ sentMs: 1800, heardMs: 900, answeredMs: 3100, voiceMs: 500, ears: "meter", server: { turnMs: 3000, modelMs: 2800, rounds: 2, model: "gpt-6-luna", engine: "new", cachedPct: 96, firstMs: 1900 } });
  check("the readout names the wait before the first word", line.includes("model 2.8 s, 1.9 s of it before its first word, 2 rounds, gpt-6-luna, cache 96%"), line);
  const plain = speedLine({ sentMs: null, heardMs: null, answeredMs: 2000, voiceMs: null, server: { turnMs: 1900, modelMs: 1800, rounds: 1, model: "gpt-6-luna", engine: "new" } });
  check("a turn not streamed reads as before", plain === "Speed test · answered in 2.0 s (model 1.8 s, 1 round, gpt-6-luna)", plain);
}

// The wire: JSON lines however they are cut, a broken one skipped, a last one with no line end.
async function wire() {
  const enc = new TextEncoder();
  const parts = ['{"t":"step","id":"0:0"}\n{"t":"wor', 'ds","text":"Hi"}\n', "not json\n", '\n{"t":"done","ok":true}'];
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
  const got: unknown[] = [];
  await readLines(body, (v) => got.push(v));
  check("lines are read whole however they arrive", got.length === 3 && (got[1] as { text?: string }).text === "Hi" && (got[2] as { ok?: boolean }).ok === true, got);
  // A character cut in two between pieces (the read-back's dash) is still one character.
  const bytes = enc.encode('{"t":"words","text":"Mon – Tue"}\n');
  const cut = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes.slice(0, 27));
      c.enqueue(bytes.slice(27));
      c.close();
    },
  });
  const one: unknown[] = [];
  await readLines(cut, (v) => one.push(v));
  check("a character cut between two pieces is put back", (one[0] as { text?: string })?.text === "Mon – Tue", one);
}

wire()
  .then(() => {
    console.log(bad ? `\n${bad} FAILED` : "\nall passed");
    process.exit(bad ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
