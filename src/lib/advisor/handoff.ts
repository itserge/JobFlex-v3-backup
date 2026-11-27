// BUSINESS ADVISOR · HANDING ADVICE TO THE AI OPERATOR (2026-11-27, stage 18 — the prompt's "Advisor analyzes/
// recommends; Operator executes supported actions only through existing confirmation and permissions. If an action is
// requested from Advisor, offer a clear preview and handoff, never execute invisibly"; "Any real-world write, message,
// payment request, schedule edit or operator handoff needs the existing permission/confirmation workflow. A `Yes` in
// casual dialogue is not blanket authorization"; "Operator and Advisor can exchange structured task results through
// orchestration, not autonomous unlogged agent-to-agent loops"). Pure: no model, no database.
//
// The founder's choices (2026-11-27): the hand-off fills the AI Operator's box with a LOOK-UP, never an action — he
// sees the list and asks the Operator to act himself, and the Operator reads back and asks its own Yes; a button only
// where one of the Operator's tools fits, from this fixed list; handing over is noted, and never changes his mark.
//
// The rules:
//   · THE REQUEST IS CODE'S, NOT THE AI'S: one of the sentences below, matched by the facts the advice stood on. No
//     words of the advice, no figure and no name go to the Operator.
//   · A LOOK-UP ONLY: each request is answered by one of the Operator's read tools (named beside it). Acting — a
//     reminder, a follow-up — is the owner's next sentence to the Operator, and its own read-back and Yes.

export type Handoff = { id: "owed" | "proposals" | "leads" | "sources"; request: string; tool: string; ids: RegExp };

/** In order: the first that fits a piece of advice is its hand-off. The tool is the AI Operator's read tool that answers the request. */
export const HANDOFFS: readonly Handoff[] = [
  { id: "owed", request: "Who owes me money?", tool: "today", ids: /^n\.owed$/ },
  { id: "proposals", request: "Which proposals aren't signed yet?", tool: "open_proposals", ids: /^(?:n|u)\.winRate$|^r\.proposals$/ },
  { id: "leads", request: "Who's waiting for an answer?", tool: "inbox", ids: /^(?:n|u)\.replySpeed$|^(?:t\.q|u)\.reply$|^r\.leads$/ },
  { id: "sources", request: "Which lead source is best?", tool: "lead_sources", ids: /^t\.leadSources$/ },
];

/** The hand-off for a piece of advice, by the facts it stood on — or none, when no tool of the Operator's fits. */
export function handoffFor(basedOn: readonly string[]): Handoff | null {
  return HANDOFFS.find((h) => basedOn.some((id) => h.ids.test(id))) ?? null;
}

export const HANDOFF_NOTE = "Opens the AI Operator with this question in its box. Nothing is sent or changed until you send it — and anything the Operator would then do, it reads back and asks your Yes first.";
