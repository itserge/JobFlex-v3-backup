import "server-only";
// THE SPEED TEST (2026-12-02, part 2 of the owner's speed brief: "for every optimized operation show the real speed
// before and after … do not claim a speed-up without measurements").
//
// Eight everyday questions (lib/assistant/route SPEED_TEST_ASKS), each asked three ways with the real AI model and
// the company's real records: the long way — the model picks the look-up, then words the answer; the short way,
// where a plainly simple look-up is made ahead and the model is asked once; and the long way again with only the
// look-up tools shown (`few`) — asked by the test alone, to measure what a smaller tool list would save. Both ways use the turn's own pieces: the
// same prompt, the same tool definitions, the same gate before every look-up (engine systemPrompt, openAiToolsFor,
// callTool). What comes back is times and names: how long, how many rounds, which look-ups, how many tokens.
//
// A test changes nothing: nothing is kept in anyone's conversation, nothing counts toward a plan's requests, and a
// model that asks for a CHANGE is stopped there — a test never plans or makes one. The answers themselves are not
// kept either; the last run's numbers are, in one SyncState row, for the admin page.
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { db } from "@/lib/db";
import { ensureModel, getOpenAI, isOpenAIEnabled, resolveOpenAIModel } from "@/lib/sdk/openai";
import type { AssistantActor } from "@/lib/assistant/actor";
import { callTool, openAiToolsFor, systemPrompt } from "@/lib/assistant/engine";
import { modelTools } from "@/lib/assistant/registry";
import { toolNamed, type AnyTool, type ToolContext } from "@/lib/assistant/tools";
import { NEW_BRAIN_MODEL, brainOptions } from "@/lib/assistant/words";
import { newAssembler, type StreamChunk } from "@/lib/assistant/stream";
import { dayOf } from "@/lib/assistant/shared";
import { AHEAD_TOOLS, FEW_GROUPS, SPEED_TEST_ASKS, SPEED_TEST_WAYS, lookAhead, type SpeedTestRow, type SpeedTestWay } from "@/lib/assistant/route";

export const SPEED_TEST_KEY = "assistant:speedtest:last";
const MAX_ROUNDS = 3;

export interface SpeedTestRun {
  at: string;
  model: string;
  rows: SpeedTestRow[];
}

export type SpeedTestEvent = { t: "start"; model: string; asks: number } | { t: "row"; row: SpeedTestRow } | { t: "done"; run: SpeedTestRun } | { t: "error"; error: string };

const refused = (err: unknown): boolean => {
  const status = (err as { status?: unknown })?.status;
  return status === 400 || status === 403 || status === 404;
};

/** The tools a way shows the model: every live one — or, the `few` way, only the look-ups (route FEW_GROUPS). */
function toolsFor(way: SpeedTestWay, all: readonly AnyTool[]): readonly AnyTool[] {
  return way === "few" ? all.filter((t) => FEW_GROUPS.includes(t.card.group)) : all;
}

/** One question, one way. Never throws: a failure is the row's own note. */
async function askOnce(actor: AssistantActor, say: string, way: SpeedTestWay, model: string, all: readonly AnyTool[]): Promise<SpeedTestRow> {
  const now = new Date();
  const ctx: ToolContext = { actor, now };
  const live = toolsFor(way, all);
  const row: SpeedTestRow = { say, way, shown: live.length, ok: true, ms: 0, firstWordMs: null, modelMs: 0, rounds: 0, tools: [], promptTokens: 0, cachedTokens: 0, ahead: false, note: null };
  const t0 = performance.now();
  let modelMs = 0;
  try {
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt(actor, now, null, [], live, "", false, { words: [], short: way === "short" }) },
      { role: "user", content: say },
    ];
    if (way === "short") {
      const a = lookAhead(say, dayOf(now, actor.timezone));
      const tool = a && AHEAD_TOOLS.includes(a.tool) ? live.find((t) => t.name === a.tool && t.kind === "read") ?? null : null;
      if (a && tool) {
        const args = JSON.stringify(a.args);
        const r = await callTool(tool, args, ctx);
        const data = r.data as Record<string, unknown> | null;
        if (data && typeof data === "object" && !("error" in data) && !("notAllowed" in data)) {
          row.ahead = true;
          row.tools.push(tool.name);
          messages.push({ role: "assistant", content: null, tool_calls: [{ id: "ahead_0", type: "function", function: { name: tool.name, arguments: args } }] });
          messages.push({ role: "tool", tool_call_id: "ahead_0", content: JSON.stringify(r.data).slice(0, 12000) });
        }
      }
    }
    const tools = openAiToolsFor(live);
    const client = getOpenAI();
    let several = true;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const m0 = performance.now();
      const open = (parallel: boolean) => client.chat.completions.create({ model, ...brainOptions(model), messages, tools, tool_choice: "auto", parallel_tool_calls: parallel, stream: true, stream_options: { include_usage: true } });
      // A model that will not take several look-ups at once is asked for one at a time, as the engine does.
      const stream = await open(several).catch((err) => {
        if (!several || !refused(err)) throw err;
        several = false;
        return open(false);
      });
      const asm = newAssembler({
        onWords: () => {
          if (row.firstWordMs === null) row.firstWordMs = Math.round(performance.now() - t0);
        },
      });
      for await (const chunk of stream) asm.push(chunk as StreamChunk);
      const msg = asm.done();
      modelMs += performance.now() - m0;
      row.rounds++;
      row.promptTokens += msg.usage?.prompt_tokens ?? 0;
      row.cachedTokens += msg.usage?.cached_tokens ?? 0;
      if (!msg.tool_calls.length) break;
      // Words before a look-up were not the answer.
      row.firstWordMs = null;
      const change = msg.tool_calls.find((c) => toolNamed(c.function.name)?.kind !== "read");
      if (change) {
        row.note = `It asked for a change (${change.function.name}); a test never makes one.`;
        break;
      }
      if (round === MAX_ROUNDS - 1) {
        row.note = "Still looking things up after three rounds.";
        break;
      }
      messages.push({ role: "assistant", content: msg.content, tool_calls: msg.tool_calls });
      const results = await Promise.all(msg.tool_calls.map((c) => callTool(toolNamed(c.function.name), c.function.arguments, ctx)));
      msg.tool_calls.forEach((c, i) => {
        row.tools.push(c.function.name);
        messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(results[i].data).slice(0, 12000) });
      });
    }
  } catch (err) {
    row.ok = false;
    row.note = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  }
  row.ms = Math.round(performance.now() - t0);
  row.modelMs = Math.round(modelMs);
  return row;
}

/** The model the Operator's new engine answers with on this server, as a turn would choose it. */
async function testModel(): Promise<string> {
  const resolved = await resolveOpenAIModel();
  const wanted = process.env.ASSISTANT_MODEL?.trim() || NEW_BRAIN_MODEL;
  return wanted === resolved || (await ensureModel(wanted)) ? wanted : resolved;
}

/**
 * The whole test, told a row at a time. One small question first, not counted, so both ways start from a prompt
 * the AI service already holds — as a request does a moment after the panel opened (engine warmTurn).
 */
export async function runSpeedTest(actor: AssistantActor, tell: (ev: SpeedTestEvent) => void): Promise<SpeedTestRun> {
  if (!isOpenAIEnabled()) throw new Error("There is no AI key on this server.");
  const [model, live] = await Promise.all([testModel(), modelTools()]);
  tell({ t: "start", model, asks: SPEED_TEST_ASKS.length * SPEED_TEST_WAYS.length });
  // (the short way's opening differs from the long way's by one rule, and the few-tools way by its tools: each is
  // readied, so no way's first question pays for being first)
  for (const way of SPEED_TEST_WAYS) {
    const shown = toolsFor(way, live);
    await getOpenAI()
      .chat.completions.create({
        model,
        ...brainOptions(model),
        messages: [
          { role: "system", content: systemPrompt(actor, new Date(), null, [], shown, "", false, { words: [], short: way === "short" }) },
          { role: "user", content: "Hello." },
        ],
        tools: openAiToolsFor(shown),
        tool_choice: "auto",
        max_completion_tokens: 16,
      })
      .catch(() => null);
  }
  const rows: SpeedTestRow[] = [];
  for (const a of SPEED_TEST_ASKS) {
    for (const way of SPEED_TEST_WAYS) {
      const row = await askOnce(actor, a.say, way, model, live);
      rows.push(row);
      tell({ t: "row", row });
    }
  }
  const run: SpeedTestRun = { at: new Date().toISOString(), model, rows };
  const cursor = JSON.stringify(run);
  await db.syncState.upsert({ where: { key: SPEED_TEST_KEY }, create: { key: SPEED_TEST_KEY, cursor }, update: { cursor } }).catch(() => null);
  return run;
}

/** The last run's numbers, for the admin page — or null when none was made (or it cannot be read). */
export async function lastSpeedTest(): Promise<SpeedTestRun | null> {
  try {
    const row = await db.syncState.findUnique({ where: { key: SPEED_TEST_KEY }, select: { cursor: true } });
    if (!row?.cursor) return null;
    const v = JSON.parse(row.cursor) as Partial<SpeedTestRun>;
    return typeof v.at === "string" && typeof v.model === "string" && Array.isArray(v.rows) ? { at: v.at, model: v.model, rows: v.rows as SpeedTestRow[] } : null;
  } catch {
    return null;
  }
}
