import "server-only";
// THE SPEED TEST (2026-12-02, part 2 of the owner's speed brief: "for every optimized operation show the real speed
// before and after … do not claim a speed-up without measurements").
//
// Eight everyday questions (lib/assistant/route SPEED_TEST_ASKS), each asked three ways with the real AI model and
// the company's real records: the long way — the model picks the look-up, then words the answer; the short way,
// where a plainly simple look-up is made ahead and the model is asked once; and the short way with only the tools
// the request needs shown (`fit`) — a request as it runs with both switched on.
//
// And THE TOOL TEST, for what a shorter tool list could cost: every tool's own example sentences, each asked once
// with every tool shown and once with the fitted list — the model's first step only, so nothing is looked up and
// nothing changed — counting how often it picked the card's tool each way. Both ways use the turn's own pieces: the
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
import { callTool, fittedDefs, openAiToolsFor, systemPrompt } from "@/lib/assistant/engine";
import { modelTools } from "@/lib/assistant/registry";
import { toolNamed, type AnyTool, type ToolContext } from "@/lib/assistant/tools";
import { NEW_BRAIN_MODEL, brainOptions } from "@/lib/assistant/words";
import { newAssembler, type StreamChunk } from "@/lib/assistant/stream";
import { dayOf } from "@/lib/assistant/shared";
import { AHEAD_TOOLS, GROUPS, MORE_TOOLS, SPEED_TEST_ASKS, SPEED_TEST_WAYS, fitGroups, groupsAsked, lookAhead, moreToolsPrompt, widen, type Group, type OperatorTools, type SpeedTestRow, type SpeedTestWay, type ToolTestRow } from "@/lib/assistant/route";

export const SPEED_TEST_KEY = "assistant:speedtest:last";
export const TOOL_TEST_KEY = "assistant:tooltest:last";
const MAX_ROUNDS = 3;
/** How many of the tool test's sentences are asked at once (it measures the choice, not the time). */
const TOOL_TEST_AT_ONCE = 6;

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

/** One question, one way. Never throws: a failure is the row's own note. */
async function askOnce(actor: AssistantActor, say: string, way: SpeedTestWay, model: string, all: readonly AnyTool[]): Promise<SpeedTestRow> {
  const now = new Date();
  const ctx: ToolContext = { actor, now };
  const row: SpeedTestRow = { say, way, shown: all.length, ok: true, ms: 0, firstWordMs: null, modelMs: 0, rounds: 0, tools: [], promptTokens: 0, cachedTokens: 0, ahead: false, note: null };
  const t0 = performance.now();
  let modelMs = 0;
  try {
    // The fitted way's groups (null: every tool), and the tools they show — as the engine keeps them for a turn.
    let groups: Group[] | null = null;
    let shown: readonly AnyTool[] = all;
    let kept: AnyTool | null = null;
    const show = (g: Group[]) => {
      groups = g;
      shown = all.filter((t) => g.includes(t.card.group as Group) || t === kept);
    };
    const sys = () => systemPrompt(actor, now, null, [], shown, "", false, { words: [], short: way !== "all", more: groups ? moreToolsPrompt(groups) : "" });
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: sys() },
      { role: "user", content: say },
    ];
    if (way !== "all") {
      const a = lookAhead(say, dayOf(now, actor.timezone));
      const tool = a && AHEAD_TOOLS.includes(a.tool) ? all.find((t) => t.name === a.tool && t.kind === "read") ?? null : null;
      if (a && tool) {
        const args = JSON.stringify(a.args);
        const r = await callTool(tool, args, ctx);
        const data = r.data as Record<string, unknown> | null;
        if (data && typeof data === "object" && !("error" in data) && !("notAllowed" in data)) {
          row.ahead = true;
          kept = tool;
          row.tools.push(tool.name);
          messages.push({ role: "assistant", content: null, tool_calls: [{ id: "ahead_0", type: "function", function: { name: tool.name, arguments: args } }] });
          messages.push({ role: "tool", tool_call_id: "ahead_0", content: JSON.stringify(r.data).slice(0, 12000) });
        }
      }
    }
    if (way === "fit") {
      show(fitGroups(say, { ahead: row.ahead }));
      messages[0] = { role: "system", content: sys() };
      row.shown = shown.length;
    }
    const client = getOpenAI();
    let several = true;
    let widened = false;
    for (let round = 0; round < MAX_ROUNDS + (widened ? 1 : 0); round++) {
      const m0 = performance.now();
      const tools = groups ? fittedDefs(shown, groups) : openAiToolsFor(all);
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
      const change = msg.tool_calls.find((c) => c.function.name !== MORE_TOOLS && toolNamed(c.function.name)?.kind !== "read");
      if (change) {
        row.note = `It asked for a change (${change.function.name}); a test never makes one.`;
        break;
      }
      if (round === MAX_ROUNDS - 1 + (widened ? 1 : 0)) {
        row.note = "Still looking things up after its rounds.";
        break;
      }
      messages.push({ role: "assistant", content: msg.content, tool_calls: msg.tool_calls });
      const results = await Promise.all(
        msg.tool_calls.map(async (c) => {
          if (c.function.name !== MORE_TOOLS) return (await callTool(toolNamed(c.function.name), c.function.arguments, ctx)).data;
          // The model asked for more tools: shown from its next step on, as the engine does.
          let asked: Group[];
          try {
            asked = groupsAsked(JSON.parse(c.function.arguments || "{}"));
          } catch {
            asked = [...GROUPS];
          }
          const before: readonly Group[] = groups ?? GROUPS;
          show(widen(before, asked, widened));
          widened = true;
          return { shown: shown.filter((t) => !before.includes(t.card.group as Group)).map((t) => t.name), note: "These tools are shown now. Call the one that does what was asked." };
        }),
      );
      if (widened) messages[0] = { role: "system", content: sys() };
      msg.tool_calls.forEach((c, i) => {
        row.tools.push(c.function.name);
        messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(results[i]).slice(0, 12000) });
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
    // (the fitted way opens with the look-ups after a look-up made ahead, and with the small groups otherwise)
    for (const groups of way === "fit" ? [fitGroups("", { ahead: true }), fitGroups("")] : [null]) {
      const shown = groups ? live.filter((t) => groups.includes(t.card.group as Group)) : live;
      await getOpenAI()
        .chat.completions.create({
          model,
          ...brainOptions(model),
          messages: [
            { role: "system", content: systemPrompt(actor, new Date(), null, [], shown, "", false, { words: [], short: way !== "all", more: groups ? moreToolsPrompt(groups) : "" }) },
            { role: "user", content: "Hello." },
          ],
          tools: groups ? fittedDefs(shown, groups) : openAiToolsFor(live),
          tool_choice: "auto",
          max_completion_tokens: 16,
        })
        .catch(() => null);
    }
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

// ── the tool test ─────────────────────────────────────────────────────────────

export interface ToolTestRun {
  at: string;
  model: string;
  rows: ToolTestRow[];
}

export type ToolTestEvent = { t: "start"; model: string; asks: number } | { t: "row"; row: ToolTestRow } | { t: "done"; run: ToolTestRun } | { t: "error"; error: string };

/** One sentence, one way: the model's first step. Nothing is run — not a look-up, not a change. Never throws. */
async function pickOnce(actor: AssistantActor, say: string, expect: string, way: OperatorTools, model: string, all: readonly AnyTool[]): Promise<ToolTestRow> {
  const now = new Date();
  let groups: Group[] | null = way === "fit" ? fitGroups(say) : null;
  const shownFor = (g: Group[] | null) => (g ? all.filter((t) => g.includes(t.card.group as Group)) : all);
  const row: ToolTestRow = { say, expect, way, got: [], more: false, shown: shownFor(groups).length, right: false, note: null };
  try {
    const client = getOpenAI();
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: "" },
      { role: "user", content: say },
    ];
    // At most two steps: the first, and — when it asked for more tools — the one after.
    for (let step = 0; step < 2; step++) {
      const shown = shownFor(groups);
      messages[0] = { role: "system", content: systemPrompt(actor, now, null, [], shown, "", false, { words: [], short: false, more: groups ? moreToolsPrompt(groups) : "" }) };
      const done = await client.chat.completions.create({ model, ...brainOptions(model), messages, tools: groups ? fittedDefs(shown, groups) : openAiToolsFor(all), tool_choice: "auto", parallel_tool_calls: false });
      const msg = done.choices[0]?.message;
      const calls = (msg?.tool_calls ?? []).filter((c) => c.type === "function");
      const more = calls.find((c) => c.function.name === MORE_TOOLS);
      if (!more || !groups) {
        row.got = calls.map((c) => c.function.name);
        break;
      }
      row.more = true;
      let asked: Group[];
      try {
        asked = groupsAsked(JSON.parse(more.function.arguments || "{}"));
      } catch {
        asked = [...GROUPS];
      }
      const before: readonly Group[] = groups;
      groups = widen(before, asked, false);
      messages.push({ role: "assistant", content: msg?.content ?? null, tool_calls: [more] });
      messages.push({ role: "tool", tool_call_id: more.id, content: JSON.stringify({ shown: shownFor(groups).filter((t) => !before.includes(t.card.group as Group)).map((t) => t.name), note: "These tools are shown now. Call the one that does what was asked." }) });
    }
    row.right = row.got.includes(expect);
  } catch (err) {
    row.note = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  }
  return row;
}

/**
 * Every live tool's example sentences, each asked both ways, a few at a time; told a row at a time. The sentences
 * are the cards' own (ours, not anyone's words), so they and the tools picked are kept with the run.
 */
export async function runToolTest(actor: AssistantActor, tell: (ev: ToolTestEvent) => void): Promise<ToolTestRun> {
  if (!isOpenAIEnabled()) throw new Error("There is no AI key on this server.");
  const [model, live] = await Promise.all([testModel(), modelTools()]);
  const asks = live.flatMap((t) => t.card.samples.map((smp) => ({ say: smp.say, expect: t.name }))).flatMap((a) => (["all", "fit"] as const).map((way) => ({ ...a, way })));
  tell({ t: "start", model, asks: asks.length });
  const rows: ToolTestRow[] = [];
  let next = 0;
  const worker = async () => {
    while (next < asks.length) {
      const a = asks[next++];
      const row = await pickOnce(actor, a.say, a.expect, a.way, model, live);
      rows.push(row);
      tell({ t: "row", row });
    }
  };
  await Promise.all(Array.from({ length: TOOL_TEST_AT_ONCE }, worker));
  const run: ToolTestRun = { at: new Date().toISOString(), model, rows };
  const cursor = JSON.stringify(run);
  await db.syncState.upsert({ where: { key: TOOL_TEST_KEY }, create: { key: TOOL_TEST_KEY, cursor }, update: { cursor } }).catch(() => null);
  return run;
}

export async function lastToolTest(): Promise<ToolTestRun | null> {
  try {
    const row = await db.syncState.findUnique({ where: { key: TOOL_TEST_KEY }, select: { cursor: true } });
    if (!row?.cursor) return null;
    const v = JSON.parse(row.cursor) as Partial<ToolTestRun>;
    return typeof v.at === "string" && typeof v.model === "string" && Array.isArray(v.rows) ? { at: v.at, model: v.model, rows: v.rows as ToolTestRow[] } : null;
  } catch {
    return null;
  }
}
