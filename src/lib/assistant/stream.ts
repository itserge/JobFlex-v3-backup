// THE OPERATOR ANSWERS AS IT WORKS — THE PURE PART (2026-11-22). Owner, with a competitor's ad of an AI on a live call:
// "the AI operator is so slow … make it work beautiful and responsive as it shows on this video … when you ask
// something to do in the account, it should respond real fast."
//
// What was slow to the eye and the ear: a turn was one long silence. The request went out, the model looked things up
// (one round trip per look-up, 1.5 s each on a good day), wrote its answer, the conversation was read again — and only
// then did anything show or sound. The AI in the ad is no faster at the work (its look-ups take 5–8 s); it says
// "One sec." at once, shows "Checking the address", and its words appear as they are said.
//
// So a turn is now told as it happens: each look-up as it STARTS ("Checking · Projects overview") and as it ends, the
// answer's words as the model writes them, a change's read-back the moment it is planned — and the reply itself
// before the conversation is read again, so the voice starts sooner. Pure, browser-safe: the events, the model's
// streamed message put back together, and the lines the page and the route share.

import type { FeedAction } from "@/lib/assistant/shared";

/** What a step does: look something up, get a change ready (read back before it is done), or start a build. */
export type StepKind = "read" | "write" | "build";

/** One thing a turn says while it runs. `id` names a step within its turn. */
export type TurnEvent =
  | { t: "step"; id: string; tool: string; label: string; kind: StepKind }
  | { t: "stepDone"; id: string }
  /** A step shown the moment the model named it that then was not taken (the same change asked for twice): it goes. */
  | { t: "stepGone"; id: string }
  /** The answer so far (the whole of it each time, never a piece: a lost line loses nothing). */
  | { t: "words"; text: string }
  /** Those words were not the answer after all (the model went on to a tool): they go. */
  | { t: "clear" }
  /** A change read back and waiting for a yes, or a build's card — on the screen as soon as it exists. */
  | { t: "card"; action: FeedAction }
  /** The request's own message was kept, and this is its id (2026-12-07, the Operator's board: several requests are
   *  out at once, and the page ties each to its line of the conversation). Nothing to show. */
  | { t: "kept"; id: string };

/** A step as the page shows it. */
export interface LiveStep {
  id: string;
  label: string;
  kind: StepKind;
  done: boolean;
  /** The tool's own name (2026-12-03): the Operator's board tells what kind of thing a request is by it. */
  tool?: string;
}

/** A turn in progress, as the page shows it under the person's own words. */
export interface LiveTurn {
  steps: LiveStep[];
  words: string;
  cards: FeedAction[];
}

export const EMPTY_TURN: LiveTurn = { steps: [], words: "", cards: [] };

/** The turn after one more event (a new object: React state). */
export function takeEvent(turn: LiveTurn, ev: TurnEvent): LiveTurn {
  switch (ev.t) {
    case "step":
      return turn.steps.some((s) => s.id === ev.id) ? turn : { ...turn, steps: [...turn.steps, { id: ev.id, label: ev.label, kind: ev.kind, done: false, tool: ev.tool }] };
    case "stepDone":
      return { ...turn, steps: turn.steps.map((s) => (s.id === ev.id ? { ...s, done: true } : s)) };
    case "stepGone":
      return { ...turn, steps: turn.steps.filter((s) => s.id !== ev.id) };
    case "words":
      return { ...turn, words: ev.text };
    case "clear":
      return turn.words ? { ...turn, words: "" } : turn;
    case "card":
      return turn.cards.some((c) => c.id === ev.action.id) ? turn : { ...turn, cards: [...turn.cards, ev.action] };
    case "kept":
      return turn;
  }
}

/** A step's line: what is being done, in the tool's own short name ("Checking · Projects overview"). */
export function stepLine(step: Pick<LiveStep, "label" | "kind" | "done">): string {
  if (step.kind === "build") return `${step.done ? "Started" : "Starting"} · ${step.label}`;
  if (step.kind === "write") return `${step.done ? "Ready to read back" : "Getting it ready"} · ${step.label}`;
  return `${step.done ? "Checked" : "Checking"} · ${step.label}`;
}

/** What it says aloud the moment a look-up starts on a spoken turn, so the wait is never silent. English only: a
 *  person who speaks to it in another language sees the steps and hears the answer. */
export const ACK_LINES = ["One sec.", "Let me check.", "Checking."] as const;

/** Whether a spoken turn's first step earns a spoken "One sec.": a look-up does (another round follows it for sure);
 *  a change's read-back and a build's "On it" are themselves the next thing said. */
export function wantsAck(ev: TurnEvent, lang: string): boolean {
  return ev.t === "step" && ev.kind === "read" && /^en\b/i.test(lang);
}

// ── the model's streamed message, put back together ─────────────────────────

export interface StreamedCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface StreamedMessage {
  content: string | null;
  tool_calls: StreamedCall[];
  /** Each call's place in the stream (what `onCall` was told), beside `tool_calls`. */
  indexes: number[];
  usage: { prompt_tokens: number; cached_tokens: number } | null;
}

/** A piece of a streamed chat completion, as far as this reads it. */
export interface StreamChunk {
  choices?: ReadonlyArray<{
    delta?: {
      content?: string | null;
      tool_calls?: ReadonlyArray<{ index?: number; id?: string | null; type?: string | null; function?: { name?: string | null; arguments?: string | null } | null }> | null;
    } | null;
  }> | null;
  usage?: { prompt_tokens?: number | null; prompt_tokens_details?: { cached_tokens?: number | null } | null } | null;
}

export interface AssemblerHooks {
  /** A tool call's name is known (its arguments are still being written): the look-up can be shown now. */
  onCall?: (index: number, name: string) => void;
  /** The answer so far. */
  onWords?: (soFar: string) => void;
  /** Words came first and a tool call after them: they were not the answer. */
  onClear?: () => void;
}

/** Puts a streamed completion's pieces back into one message, saying what it sees as it goes. */
export function newAssembler(hooks: AssemblerHooks = {}) {
  const calls: Array<{ id: string; name: string; args: string; told: boolean }> = [];
  let content = "";
  let saidWords = false;
  let usage: StreamedMessage["usage"] = null;
  return {
    push(chunk: StreamChunk): void {
      if (chunk.usage) usage = { prompt_tokens: chunk.usage.prompt_tokens ?? 0, cached_tokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0 };
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) return;
      for (const piece of delta.tool_calls ?? []) {
        const i = typeof piece.index === "number" ? piece.index : calls.length ? calls.length - 1 : 0;
        const call = (calls[i] ??= { id: "", name: "", args: "", told: false });
        if (piece.id) call.id = piece.id;
        if (piece.function?.name) call.name += piece.function.name;
        if (piece.function?.arguments) call.args += piece.function.arguments;
        // Told once, when the arguments begin (the name is whole by then) — or with the id, when the name came with it.
        if (!call.told && call.name && (call.args || piece.id)) {
          call.told = true;
          if (saidWords) {
            saidWords = false;
            hooks.onClear?.();
          }
          hooks.onCall?.(i, call.name);
        }
      }
      if (typeof delta.content === "string" && delta.content) {
        content += delta.content;
        // Words after a tool call are a note beside it, not the answer: kept, never shown.
        if (!calls.length) {
          saidWords = true;
          hooks.onWords?.(content);
        }
      }
    },
    done(): StreamedMessage {
      const tool_calls: StreamedCall[] = [];
      const indexes: number[] = [];
      calls.forEach((c, i) => {
        if (!c || !c.name) return;
        if (!c.told) hooks.onCall?.(i, c.name);
        tool_calls.push({ id: c.id || `call_${i}`, type: "function", function: { name: c.name, arguments: c.args } });
        indexes.push(i);
      });
      return { content: content || null, tool_calls, indexes, usage };
    },
  };
}

// ── the wire: one JSON object a line ────────────────────────────────────────

/** Reads a response body of JSON lines, one object at a time, whatever the pieces it arrives in. */
export async function readLines(body: ReadableStream<Uint8Array>, onLine: (value: unknown) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  const take = (line: string) => {
    const t = line.trim();
    if (!t) return;
    try {
      onLine(JSON.parse(t));
    } catch {
      /* a broken line is skipped: the last line carries the whole answer */
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (value) {
      rest += decoder.decode(value, { stream: true });
      let at = rest.indexOf("\n");
      while (at >= 0) {
        take(rest.slice(0, at));
        rest = rest.slice(at + 1);
        at = rest.indexOf("\n");
      }
    }
    if (done) break;
  }
  take(rest + decoder.decode());
}
