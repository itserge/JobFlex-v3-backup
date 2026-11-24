// BUSINESS ADVISOR · THE PAGES THE FLOATING BUTTON CAN READ (2026-11-24, stage 12 part 2 — the prompt's FLOAT-01
// "from a permitted invoice/job screen … a permission-scoped, evidence-based answer", FLOAT-08 "when a record is not
// accessible, say it cannot verify the context rather than hallucinating", and guardrail 2: "only verified context
// adapters for the pages actually audited and approved … never imply universal screen-reading"). Pure.
//
// Two pages, audited: a JOB (/dashboard/jobs/<id>) and a PROPOSAL (the builder, /dashboard/manual-blueprint?proposal=
// <id>; /dashboard/proposals/<id> only redirects there). JobFlex has no invoice page of its own under /dashboard yet.
//   · The button only OFFERS the page ("Ask about this job"); nothing is read until the person ticks it and asks.
//   · The server reads that one record by its id INSIDE the person's company (pageServer) — another company's id, or
//     one that is gone, is "I can't read this", never a guess.
//   · What goes to the model is the record's status, dates and money, as numbered facts labelled JobFlex-recorded:
//     never the client's name, the address, the title or any text typed on it. A profit or margin is never worked
//     out from a price and a cost (the profit rule stands).

import type { SnapFact } from "./snapshot";

export type PageKind = "job" | "proposal";
export type PageRef = { kind: PageKind; id: string };

const ID = /^[a-z0-9]{20,40}$/;
export const PAGE_NAME: Record<PageKind, string> = { job: "job", proposal: "proposal" };

/** Which audited page an address is, if any. */
export function pageOf(pathname: string, search = ""): PageRef | null {
  const job = /^\/dashboard\/jobs\/([a-z0-9]+)\/?$/.exec(pathname);
  if (job && ID.test(job[1])) return { kind: "job", id: job[1] };
  if (pathname === "/dashboard/manual-blueprint" || pathname === "/dashboard/manual-blueprint/") {
    const id = new URLSearchParams(search).get("proposal") ?? "";
    if (ID.test(id)) return { kind: "proposal", id };
  }
  return null;
}

/** A page reference from the browser, checked: anything else is no page. */
export function cleanPage(raw: unknown): PageRef | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { kind?: unknown; id?: unknown };
  return (r.kind === "job" || r.kind === "proposal") && typeof r.id === "string" && ID.test(r.id) ? { kind: r.kind, id: r.id } : null;
}

export const PAGE_UNREADABLE = (kind: PageKind) => `I can't read this ${PAGE_NAME[kind]} from JobFlex, so I won't guess anything about it. Untick it to ask a general question.`;
export const PAGE_OFFER = (kind: PageKind) => `You are on a ${PAGE_NAME[kind]}. Tick below and I will read it from JobFlex when you ask — its status, dates and money, never the client's name or address.`;

// ── the record, as JobFlex holds it, turned into facts ───────────────────────

const STATUS_WORD: Record<string, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELED: "Canceled",
  CANCELLED: "Canceled",
  ON_HOLD: "On hold",
  DRAFT: "Draft — not sent",
  SENT: "Sent",
  VIEWED: "Opened by the client",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  PAID: "Paid",
  EXPIRED: "Expired",
};
const statusWord = (s: string) => STATUS_WORD[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export type JobRaw = {
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  price: { total: number; status: string } | null;
  changes: { approved: number; approvedTotal: number; waiting: number; waitingTotal: number };
  costs: { total: number; n: number; byKind: { kind: string; amount: number }[]; pending: number };
  billed: { invoiced: number; invoices: number; collected: number; owed: number; late: number } | null;
};
export type ProposalRaw = {
  status: string;
  total: number;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  sentAt: string | null;
  viewedAt: string | null;
  viewCount: number;
  acceptedAt: string | null;
  declinedAt: string | null;
  validUntil: string | null;
  markups: { materials: number; labor: number; overhead: number };
  items: number;
};

/** Days between two moments, whole, for words like "12 days ago". */
const daysBetween = (from: string, to: Date): number => Math.round((to.getTime() - new Date(from).getTime()) / 86_400_000);
const ago = (iso: string, now: Date): string => {
  const d = daysBetween(iso, now);
  return d <= 0 ? (d === 0 ? "today" : `in ${-d} ${-d === 1 ? "day" : "days"}`) : `${d} ${d === 1 ? "day" : "days"} ago`;
};
const fact = (id: string, name: string, text: string, note?: string): SnapFact => ({ id: `p.${id}`, label: "recorded", name, text, ...(note ? { note } : {}) });

/** A job's facts: what JobFlex holds on it — status, dates, price, change orders, costs entered, invoiced, collected. */
export function jobFacts(r: JobRaw, money: (n: number) => string, now: Date): SnapFact[] {
  const out: SnapFact[] = [fact("kind", "The page this was asked from", "A job in JobFlex (read from JobFlex just now)")];
  out.push(fact("status", "This job's status", statusWord(r.status)));
  const when = (iso: string, past: string, coming: string) => `${daysBetween(iso, now) > 0 ? past : coming} ${ago(iso, now)}`;
  if (r.startsAt || r.endsAt) out.push(fact("dates", "This job's dates", [r.startsAt ? when(r.startsAt, "Started", "Starts") : null, r.endsAt ? when(r.endsAt, "ended", "ends") : null].filter(Boolean).join("; ")));
  else out.push(fact("dates", "This job's dates", "No dates are set on it"));
  out.push(
    r.price
      ? fact("price", "This job's price", `${money(r.price.total)} on its proposal (${statusWord(r.price.status).toLowerCase()})`, "The proposal's total, with tax.")
      : fact("price", "This job's price", "No proposal is linked to it, so JobFlex does not hold its price"),
  );
  const c = r.changes;
  out.push(fact("changes", "Change orders on this job", c.approved || c.waiting ? `${c.approved} approved, adding ${money(c.approvedTotal)}; ${c.waiting} waiting for the client, ${money(c.waitingTotal)}` : "None"));
  out.push(
    r.costs.n
      ? fact("costs", "Costs entered on this job", `${money(r.costs.total)} on ${r.costs.n} ${r.costs.n === 1 ? "entry" : "entries"}${r.costs.byKind.length ? ` (${r.costs.byKind.map((k) => `${k.kind.toLowerCase()} ${money(k.amount)}`).join(", ")})` : ""}`, `Only what was entered in JobFlex. Crew pay or bills not entered are missing${r.costs.pending ? `; ${r.costs.pending} more waiting for review are not counted` : ""}.`)
      : fact("costs", "Costs entered on this job", "No cost has been entered on this job", "So what it cost is not known from JobFlex."),
  );
  if (r.billed) {
    const b = r.billed;
    out.push(fact("billed", "Invoiced and collected for this job", b.invoices ? `Invoiced ${money(b.invoiced)} on ${b.invoices} ${b.invoices === 1 ? "invoice" : "invoices"}; collected ${money(b.collected)}; still owed ${money(b.owed)}${b.late ? `, of which ${money(b.late)} is past its due date` : ""}` : "Nothing has been invoiced for it yet"));
  }
  return out;
}

/** A proposal's facts: its status, total, when it was sent and opened, how long it is good for, its markups. */
export function proposalFacts(r: ProposalRaw, money: (n: number) => string, now: Date): SnapFact[] {
  const out: SnapFact[] = [fact("kind", "The page this was asked from", "A proposal (an estimate) in JobFlex (read from JobFlex just now)")];
  out.push(fact("status", "This proposal's status", statusWord(r.status)));
  out.push(fact("total", "This proposal's total", `${money(r.total)}${r.taxTotal ? ` with ${money(r.taxTotal)} tax` : ""}${r.discountTotal ? `, after a ${money(r.discountTotal)} discount` : ""}`, `${r.items} ${r.items === 1 ? "line" : "lines"} on it.`));
  out.push(fact("sent", "When it was sent and opened", r.sentAt ? `Sent ${ago(r.sentAt, now)}; ${r.viewCount ? `opened by the client ${r.viewCount} ${r.viewCount === 1 ? "time" : "times"}${r.viewedAt ? `, last ${ago(r.viewedAt, now)}` : ""}` : "not opened by the client yet"}` : "Not sent yet"));
  if (r.acceptedAt) out.push(fact("decided", "The client's answer", `Accepted ${ago(r.acceptedAt, now)}`));
  else if (r.declinedAt) out.push(fact("decided", "The client's answer", `Declined ${ago(r.declinedAt, now)}`));
  if (r.validUntil) out.push(fact("valid", "How long it is good for", daysBetween(r.validUntil, now) > 0 ? `Expired ${ago(r.validUntil, now)}` : `Expires ${ago(r.validUntil, now)}`));
  const m = r.markups;
  if (m.materials || m.labor || m.overhead) out.push(fact("markups", "Markups set on it", [m.materials ? `materials ${m.materials}%` : null, m.labor ? `labor ${m.labor}%` : null, m.overhead ? `overhead ${m.overhead}%` : null].filter(Boolean).join(", "), "Markups on cost, as set in the builder. A markup on cost is not a margin on the price."));
  return out;
}

/** The page a fact list was asked from, read back from its first fact; null for none. */
export function pageKindIn(facts: readonly SnapFact[]): PageKind | null {
  const f = facts.find((x) => x.id === "p.kind");
  return f ? (/proposal/i.test(f.text) ? "proposal" : "job") : null;
}
