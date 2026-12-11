// THE OPERATOR'S ANSWERS AS CARDS (owner, 2026-12-08, on the desk's conversation: "I don't like that he just answered
// me in text, plain text … we'll have this individual square where it shows the things I ask, for example proposal,
// the price to accept a proposal, or a client, or it shows like a mini version card of it. And I do not want to see
// those little link texts like open proposal").
//
// What each look-up already returned, as small square cards under the answer: a proposal with its price and where it
// stands, a client with their phone, a visit with its day, the month's money as figures. Pure: read on the server the
// moment a look-up runs (engine noteResult → `cardsFrom`), kept with the reply in its notes (shared packMeta, at most
// CARDS_KEPT, `cleanCards` on the way in and out), picked for a request by `cardsFor` (lib/assistant/board), drawn by
// the Operator's own screen (components/v3/operator-app). A card says only what its look-up said — never a second read
// of the database, never a figure the tool did not return — and the whole card is the way to its record's page.
// Which tool answers which question, and what its rows hold, was surveyed tool by tool on 2026-12-08 (103 tools):
// the read tools with records or figures have a builder here; a change's card is its record (`recordCard`).

import type { FeedAction, WorkItem, WorkKind } from "@/lib/assistant/shared";

export type CardKind = WorkKind | "money" | "reminder" | "quote" | "invoice" | "todo" | "time" | "sub";
/** The screen's own stamp colours (operator-app.css `.opx-stamp[data-tone]`). */
export type CardTone = "ok" | "info" | "warn" | "bad";

export interface MiniCard {
  kind: CardKind;
  /** The record's id when the look-up gave one: what makes two cards the same card. */
  id: string | null;
  title: string;
  /** The one line under it: the client, the address, who. */
  sub: string | null;
  /** A money figure as the tool wrote it ("$18,400"). */
  amount: string | null;
  /** What that figure is, when it is not the record's own price ("profit", "left to pay"). */
  of: string | null;
  status: string | null;
  tone: CardTone | null;
  /** The small last line: a day, a phone number, the crew. */
  foot: string | null;
  /** The JobFlex page the whole card opens; null when the record has none. Always a /dashboard/ path. */
  href: string | null;
  /** A money card's figures, at most four ("Collected" · "$12,400"); null on a record's card. */
  figures: { k: string; v: string }[] | null;
  /** A search's hit (`find`, `open_proposals`, open_record's other candidates), not a list's row: shown only when the
   *  answer is about it, or when the answer names none of them (`cardsFor`). Left off when false. */
  found?: true;
}

/** Kept with one reply. */
export const CARDS_KEPT = 8;
/** Shown under one answer. */
export const CARDS_SHOWN = 6;

export const CARD_WORD: Record<CardKind, string> = {
  proposal: "Proposal",
  client: "Client",
  lead: "Lead",
  job: "Job",
  visit: "Visit",
  worker: "Crew",
  project: "Project",
  money: "Money",
  reminder: "Reminder",
  quote: "Quote",
  invoice: "Sub invoice",
  todo: "To do",
  time: "Open time",
  sub: "Subcontractor",
};
const KINDS = Object.keys(CARD_WORD) as CardKind[];

/** Where one record of each kind opens. A client's record is /dashboard/client-detail (the page the app's own lists
 *  open — lib/roleRoutes); a crew member, their own /dashboard/workers/<id>. */
export const RECORD_HREF: Record<WorkKind, (id: string) => string> = {
  proposal: (id) => `/dashboard/proposals/${id}`,
  client: (id) => `/dashboard/client-detail?client=${encodeURIComponent(id)}`,
  lead: (id) => `/dashboard/leads/${id}`,
  job: (id) => `/dashboard/jobs/${id}`,
  visit: (id) => `/dashboard/visits/${id}`,
  project: (id) => `/dashboard/projects/${id}`,
  worker: (id) => `/dashboard/workers/${encodeURIComponent(id)}`,
};

// ── reading a tool's rows ────────────────────────────────────────────────────

type Row = Record<string, unknown>;

const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);
const rows = (v: unknown, max = 12): Row[] => (Array.isArray(v) ? v.map(obj).filter((r): r is Row => r !== null).slice(0, max) : []);
const text = (v: unknown, max = 90): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const idOf = (v: unknown): string | null => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);
const usd = (n: number): string => {
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(n);
  } catch {
    return `$${n.toFixed(whole ? 0 : 2)}`;
  }
};
/** A money figure as the tool gave it: a number in dollars, words only when they carry a figure ("not measured yet"
 *  is no figure). `zero`: a nought is worth showing (what is owed today), else it is left off (a to-do's amount). */
const cash = (v: unknown, zero = true): string | null => {
  if (typeof v === "number") return Number.isFinite(v) && (zero || Math.abs(v) >= 0.005) ? usd(v) : null;
  const t = text(v, 28);
  return t && /\d/.test(t) && (zero || /[1-9]/.test(t)) ? t : null;
};
const names = (v: unknown, max = 3): string | null => {
  if (!Array.isArray(v)) return null;
  const all = v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
  if (!all.length) return null;
  return text(`${all.slice(0, max).join(", ")}${all.length > max ? ` +${all.length - max}` : ""}`);
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A month as the money tool names it ("Dec", "Dec 2026") in full; any other period as it was. */
const monthWord = (v: string | null): string | null => {
  const m = v ? /^([A-Z][a-z]{2})\b(.*)$/.exec(v) : null;
  const full = m ? MONTHS.find((x) => x.startsWith(m[1])) : undefined;
  return full && m ? `${full}${m[2]}` : v;
};
const both = (a: string | null, b: string | null): string | null => [a, b].filter(Boolean).join(" · ") || null;
const cap = (s: string | null): string | null => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null);
function phone(v: unknown): string | null {
  const t = text(v, 24);
  if (!t) return null;
  const d = t.replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : t;
}

// ── where a record stands ────────────────────────────────────────────────────

const STATUS_WORD: Record<string, string> = { VIEWED: "Opened", NEEDS_REPLY: "Needs reply", IN_PROGRESS: "In progress", ON_HOLD: "On hold", NO_SHOW: "No-show", CANCELED: "Cancelled" };

/** The colour a status is stamped in, from its words: a "not" is no colour; then what went wrong, what waits on
 *  someone, what is settled, what is simply under way. */
export function toneOf(words: string): CardTone | null {
  const w = words.toLowerCase();
  if (/\bnot\b/.test(w)) return null;
  if (/\b(declined|lost|cancell?ed|rejected|void|no-show|stopped)\b/.test(w)) return "bad";
  if (/\b(overdue|late|behind|on hold|disputed|expired|needs|waiting|to review|over budget|stuck)\b/.test(w)) return "warn";
  if (/\b(paid|signed|accepted|approved|done|won|funded|completed|kept|closed)\b/.test(w)) return "ok";
  if (/\b(sent|opened|scheduled|on site|new|active|set|open|in progress|contacted|qualified|booked|asked)\b/.test(w)) return "info";
  return null;
}

/** A stored status ("VIEWED", "IN_PROGRESS") or one already in words ("To review"), as the stamp says it. */
export function statusOf(v: unknown): { status: string; tone: CardTone | null } | null {
  const t = text(v, 32);
  if (!t) return null;
  const code = /^[A-Z][A-Z_]*$/.test(t);
  const status = code ? (STATUS_WORD[t] ?? `${t.charAt(0)}${t.slice(1).toLowerCase().replace(/_/g, " ")}`) : (cap(t) as string);
  return { status, tone: toneOf(status) };
}

// ── one card ─────────────────────────────────────────────────────────────────

type Parts = Partial<Omit<MiniCard, "kind" | "id" | "title">>;

function card(kind: CardKind, id: string | null, title: string | null, p: Parts = {}): MiniCard | null {
  if (!title) return null;
  return { kind, id, title, sub: p.sub ?? null, amount: p.amount ?? null, of: p.amount ? (p.of ?? null) : null, status: p.status ?? null, tone: p.status ? (p.tone ?? null) : null, foot: p.foot ?? null, href: p.href ?? null, figures: p.figures?.length ? p.figures.slice(0, 4) : null };
}

const opened = (v: unknown): { status: string; tone: CardTone | null } | null => {
  const t = text(v, 60);
  if (!t) return null;
  return /^opened/i.test(t) ? { status: "Opened", tone: "info" } : { status: "Not opened", tone: null };
};

function proposalCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  const sent = text(r.sent, 30);
  const made = text(r.created, 30);
  // (open_proposals has no status: every row is sent and not signed, and only `opened` says which)
  const st = statusOf(r.status) ?? opened(r.opened);
  return card("proposal", id, text(r.title), { sub: text(r.client) ?? text(r.address), amount: cash(r.total), ...st, foot: sent ? `Sent ${sent}` : made ? `Made ${made}` : null, href: id ? RECORD_HREF.proposal(id) : "/dashboard/proposals" });
}

function clientCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  return card("client", id, text(r.name), { sub: text(r.address) ?? text(r.email), foot: phone(r.phone), href: id ? RECORD_HREF.client(id) : "/dashboard/clients" });
}

function leadCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  const from = text(r.source, 30);
  const came = text(r.came, 30);
  return card("lead", id, text(r.name), { sub: text(r.address) ?? text(r.projectType), ...statusOf(r.status), foot: both(from ? `From ${cap(from)}` : null, came ? `Came ${came}` : null), href: id ? RECORD_HREF.lead(id) : "/dashboard/leads" });
}

function jobCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  const profit = cash(r.profit);
  const sold = cash(r.revenue);
  return card("job", id, text(r.title), {
    sub: text(r.client),
    ...statusOf(r.status),
    amount: profit,
    of: profit ? "profit" : null,
    foot: text(r.scheduled) ?? (sold ? `Sold ${sold}` : names(r.crew)),
    href: id ? RECORD_HREF.job(id) : "/dashboard/jobs",
  });
}

function visitCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  return card("visit", id, text(r.title), { sub: text(r.with) ?? text(r.client), foot: both(text(r.when), names(r.crew, 2)), href: id ? RECORD_HREF.visit(id) : "/dashboard/calendar" });
}

function projectCard(r: Row, idKey = "id"): MiniCard | null {
  const id = idOf(r[idKey]);
  const n = typeof r.number === "number" || typeof r.number === "string" ? `#${String(r.number).replace(/^#/, "")}` : null;
  return card("project", id, text(r.name) ?? text(r.project), { sub: text(r.client), ...statusOf(r.status), foot: n, href: id ? RECORD_HREF.project(id) : "/dashboard/projects" });
}

function workerCard(r: Row): MiniCard | null {
  const id = idOf(r.id);
  return card("worker", id, text(r.name), { sub: names(r.specialties), foot: r.texts === true ? "Gets texts" : null, href: id ? RECORD_HREF.worker(id) : "/dashboard/workers" });
}

function moneyCard(title: string | null, figures: { k: string; v: string | null }[], p: Parts = {}): MiniCard | null {
  const shown = figures.filter((f): f is { k: string; v: string } => Boolean(f.v));
  return shown.length ? card("money", null, title, { ...p, figures: shown }) : null;
}

/** open_record's other candidates are words only — "Roof — Metal, 30 squares for Kim — $21,900, Fri, Nov 27" — with
 *  no id: a card of what they say, on the proposals page. */
function alsoMatch(v: unknown): MiniCard | null {
  const t = text(v, 200);
  const m = t ? /^(.*) — (\$[\d,]+(?:\.\d{2})?), ([^—]+)$/.exec(t) : null;
  if (!m) return null;
  const who = /^(.*) for ([^—]+)$/.exec(m[1]);
  const c = card("proposal", null, text(who ? who[1] : m[1]), { sub: who ? text(who[2]) : null, amount: m[2], foot: `Made ${m[3].trim()}`, href: "/dashboard/proposals" });
  return c ? { ...c, found: true } : null;
}

// ── each look-up ─────────────────────────────────────────────────────────────

const BUILDERS: Record<string, (d: Row) => (MiniCard | null)[]> = {
  find: (d) => [
    ...rows(d.proposals).map((r) => proposalCard(r)),
    ...rows(d.clients).map((r) => clientCard(r)),
    ...rows(d.leads).map((r) => leadCard(r)),
    ...rows(d.jobs).map((r) => jobCard(r)),
    ...rows(d.visits).map((r) => visitCard(r)),
    ...rows(d.projects).map((r) => projectCard(r)),
    ...rows(d.workers).map(workerCard),
  ],
  open_record: (d) => {
    if (d.opened === true) {
      if (idOf(d.proposalId)) return [proposalCard(d, "proposalId"), ...(Array.isArray(d.alsoMatches) ? d.alsoMatches.slice(0, 4).map(alsoMatch) : [])];
      if (idOf(d.clientId)) return [clientCard(d, "clientId")];
      if (idOf(d.leadId)) return [leadCard(d, "leadId")];
      if (idOf(d.jobId)) return [jobCard(d, "jobId")];
      if (idOf(d.projectId)) return [projectCard(d, "projectId")];
      return [];
    }
    return [...rows(d.clients).map((r) => clientCard(r)), ...rows(d.leads).map((r) => leadCard(r)), ...rows(d.jobs).map((r) => jobCard(r)), ...rows(d.projects).map((r) => projectCard(r))];
  },
  open_proposals: (d) => rows(d.proposals, 15).map((r) => proposalCard(r)),
  schedule: (d) =>
    rows(d.items, 20).map((r) =>
      r.kind === "visit"
        ? visitCard({ id: r.visitId, title: r.title, with: r.client, when: r.when, crew: r.crew })
        : jobCard({ id: r.jobId, title: r.title, client: r.client, scheduled: both(text(r.when), names(r.crew, 2)) }),
    ),
  today: (d) => {
    const owed = obj(d.owed);
    const paid = obj(d.paidToday);
    return [
      ...rows(d.checks, 6).map((r) => card("todo", null, text(r.title), { sub: text(r.why, 120), amount: cash(r.amount, false), href: "/dashboard/crm" })),
      ...rows(d.onSiteNow, 4).map((r) => card("job", null, text(r.title), { sub: text(r.client), status: "On site", tone: "info", foot: names(r.crew), href: "/dashboard/calendar" })),
      moneyCard("Money today", [
        { k: "Owed", v: owed ? cash(owed.total) : null },
        { k: "Overdue", v: owed ? cash(owed.overdue) : null },
        { k: "Paid today", v: paid ? cash(paid.amount) : null },
      ], { href: "/dashboard/financials" }),
    ];
  },
  money: (d) => {
    const last = obj(d.lastMonth);
    const margin = typeof d.marginPct === "number" && Number.isFinite(d.marginPct) ? `${Math.round(d.marginPct)}%` : null;
    return [
      moneyCard(cap(monthWord(text(d.period, 40))) ?? "Money", [
        { k: "Collected", v: cash(d.collected) },
        { k: "Expenses", v: cash(d.expenses) },
        { k: "Profit", v: cash(d.profit) },
        margin ? { k: "Margin", v: margin } : { k: "Open proposals", v: cash(d.openPipeline) },
      ], { sub: last && text(last.period, 30) && cash(last.collected) ? `${monthWord(text(last.period, 30))}: ${cash(last.collected)} collected` : null, href: "/dashboard/financials" }),
    ];
  },
  jobs_money: (d) => rows(d.jobs).map((r) => jobCard({ ...r, scheduled: null }, "jobId")),
  spending: (d) => [
    moneyCard(text(d.category, 40) ? `${cap(text(d.category, 40))} · ${text(d.period, 30) ?? ""}`.replace(/ · $/, "") : `Spending${text(d.period, 30) ? ` · ${text(d.period, 30)}` : ""}`, [
      { k: "Total", v: cash(d.total) },
      ...rows(d.byCategory, 3).map((r) => ({ k: text(r.category, 24) ?? "Other", v: cash(r.amount) })),
    ], { href: "/dashboard/financials" }),
  ],
  client_story: (d) => {
    const c = obj(d.client);
    return c ? [clientCard(c)] : [];
  },
  crew: (d) => rows(d.workers).map(workerCard),
  // (and `later`: the AI desk's calls and the texts or emails set for a later time — lib/assistant/remind)
  reminders: (d) => [...rows(d.reminders), ...rows(d.later)].map((r) => card("reminder", idOf(r.id), text(r.what), { status: "Set", tone: "info", foot: text(r.when, 40) })),
  // "How's my business?": the last thirty days as the overview says them ("collected $X, expenses $Y, profit $Z (N% margin)").
  business_overview: (d) => {
    const m = /^collected (.+?), expenses (.+?), profit (.+?)(?: \((-?\d+)% margin\))?$/.exec(text(d.last30Days, 200) ?? "");
    return m ? [moneyCard("Last 30 days", [{ k: "Collected", v: m[1] }, { k: "Expenses", v: m[2] }, { k: "Profit", v: m[3] }, { k: "Margin", v: m[4] ? `${m[4]}%` : null }], { href: "/dashboard/financials" })] : [];
  },
  project_status: (d) => {
    if (Array.isArray(d.several)) return rows(d.several, 6).map((r) => projectCard(r));
    const m = obj(d.money);
    const owed = m ? cash(m.owed, false) : null;
    const p = projectCard(d);
    const now = text(d.stageNow, 40);
    return p ? [{ ...p, sub: both(p.sub, now), amount: owed, of: owed ? "owed" : null, ...(Array.isArray(d.late) && d.late.length > 0 ? { status: "Late", tone: "warn" as const } : {}) }] : [];
  },
  project_overview: (d) => {
    const p = projectCard({ id: d.projectId, name: d.project, status: d.status }, "id");
    return p ? [{ ...p, sub: text(d.line, 80) ?? text(d.where, 80) }] : [];
  },
  projects_overview: (d) =>
    rows(d.projects, 8).map((r) =>
      card("project", null, text(r.project), {
        sub: text(r.where, 80),
        ...(r.behind && r.behind !== "0" ? { status: "Behind", tone: "warn" as const } : r.overBudget ? { status: "Over budget", tone: "bad" as const } : statusOf(r.status)),
        href: "/dashboard/projects",
      }),
    ),
  who_is_on_site: (d) => rows(d.onSite, 8).map((r) => card("job", null, text(r.job), { sub: text(r.client) ?? text(r.project), ...statusOf(r.state), foot: names(r.crew), href: "/dashboard/calendar" })),
  open_times: (d) => rows(d.times, 6).map((r) => card("time", null, text(r.words, 60), { sub: text(r.who), href: "/dashboard/calendar" })),
  quotes: (d) => rows(d.quotes).map((r) => card("quote", null, text(r.contractor), { sub: both(text(r.trade, 30), text(r.stage, 30)), amount: cash(r.amount), ...statusOf(r.status), foot: text(r.replyBy, 30) ? `Reply by ${text(r.replyBy, 30)}` : null, href: "/dashboard/quotes" })),
  sub_invoices: (d) =>
    rows(d.invoices).map((r) => {
      const left = cash(r.leftToPay, false);
      return card("invoice", null, text(r.sub), { sub: both(text(r.invoice, 30), text(r.project, 40)), amount: left ?? cash(r.amount), of: left ? "left to pay" : null, ...statusOf(r.status), foot: text(r.due, 30) ? `Due ${text(r.due, 30)}` : null, href: "/dashboard/subcontractors" });
    }),
  contractors: (d) => rows(d.contractors).map((r) => card("sub", idOf(r.id), text(r.name), { sub: both(text(r.company, 40), text(r.trade, 30)), foot: phone(r.phone), href: "/dashboard/subcontractors" })),
  inbox: (d) => (text(d.client) ? [card("client", null, text(d.client), { ...statusOf(d.status), foot: Array.isArray(d.messages) && d.messages.length ? `${d.messages.length} message${d.messages.length === 1 ? "" : "s"}` : null, href: "/dashboard/inbox" })] : []),
};

/** The tools whose answers have cards of their own. */
export const CARD_TOOLS: readonly string[] = Object.keys(BUILDERS);
/** The look-ups that SEARCH ("Smith", "unsigned"), whose rows are candidates rather than a list asked for. */
const SEARCH_TOOLS = new Set(["find", "open_proposals"]);

/** What one look-up's result shows as cards — nothing for a refusal, an error or a tool with no builder. Never
 *  throws: a shape it does not know gives fewer cards, not a broken answer. */
export function cardsFrom(tool: string, data: unknown): MiniCard[] {
  const d = obj(data);
  const make = BUILDERS[tool];
  if (!d || !make || d.error || d.notAllowed || d.notFound) return [];
  try {
    const found = SEARCH_TOOLS.has(tool);
    return make(d)
      .filter((c): c is MiniCard => c !== null)
      .map((c) => (found ? { ...c, found: true as const } : c));
  } catch {
    return [];
  }
}

export const cardKey = (c: Pick<MiniCard, "kind" | "id" | "title" | "sub">): string => (c.id ? `${c.kind}:${c.id}` : `${c.kind}:${c.title}:${c.sub ?? ""}`.toLowerCase());

/** Each card once — a record two look-ups both returned keeps what either knew of it — at most `keep`. */
export function mergeCards(cards: readonly MiniCard[], keep = CARDS_KEPT): MiniCard[] {
  const out: MiniCard[] = [];
  const at = new Map<string, number>();
  for (const c of cards) {
    const k = cardKey(c);
    const i = at.get(k);
    if (i === undefined) {
      if (out.length >= keep) continue;
      at.set(k, out.length);
      out.push(c);
      continue;
    }
    const was = out[i];
    const merged: MiniCard = {
      ...was,
      sub: was.sub ?? c.sub,
      amount: was.amount ?? c.amount,
      of: was.amount ? was.of : c.of,
      status: was.status ?? c.status,
      tone: was.status ? was.tone : c.tone,
      foot: was.foot ?? c.foot,
      href: was.href ?? c.href,
      figures: was.figures ?? c.figures,
    };
    // (a hit only while every look-up that returned it searched: a list's row stays)
    if (!c.found) delete merged.found;
    out[i] = merged;
  }
  return out;
}

/** A record named by a change (or by a reply whose look-up has no cards), as a card of its name alone. */
export function recordCard(r: Pick<WorkItem, "kind" | "id" | "label">): MiniCard | null {
  const id = idOf(r.id);
  const c = id ? card(r.kind, id, text(r.label)) : null;
  return c && id ? { ...c, href: RECORD_HREF[r.kind](id) } : null;
}

/** The proposal a build made, from the build's own words ("Built \"Pool deck\" for The Brooks Family: $52,300 …"):
 *  no look-up returned it, so without this a change that made a proposal would show nothing to open it by. */
function builtCard(words: string | null, id: string): MiniCard | null {
  // (the title may hold its own inches — 12'-6" × 16 ft deck — so it ends at the quote that " for …" or ": $…" follows)
  const m = words ? /^(Built|Changed) "(.{1,200}?)"(?: for ([^:]{1,120}))?: (\$[\d,]+(?:\.\d{2})?)/.exec(words.trim()) : null;
  const c = m ? card("proposal", id, text(m[2]), { sub: text(m[3]), amount: m[4], foot: m[1] === "Changed" ? "Changed by the Operator" : "Built by the Operator" }) : null;
  return c ? { ...c, href: RECORD_HREF.proposal(id) } : null;
}

const PERSON_KINDS: ReadonlySet<CardKind> = new Set<CardKind>(["client", "lead", "worker", "sub"]);

/** How plainly a reply names a card: 0 by its name (a person's, a thing's of more than one word, or a one-word title
 *  beside who it is for), 1 by who it is for, 2 by a one-word title alone ("Deck", "Roof" — a trade as often as a
 *  name), 3 not at all. Whole words only: "Roof" is not named by "roofing", "Job 1" not by "Job 12". */
function rankIn(reply: string | null): (c: MiniCard) => number {
  const said = (reply ?? "").toLowerCase();
  const edge = (i: number) => i < 0 || i >= said.length || !/[\p{L}\p{N}]/u.test(said[i]);
  const hit = (w: string | null) => {
    const x = w?.trim().toLowerCase() ?? "";
    if (x.length < 3) return false;
    for (let i = said.indexOf(x); i >= 0; i = said.indexOf(x, i + 1)) if (edge(i - 1) && edge(i + x.length)) return true;
    return false;
  };
  const named = (c: MiniCard) => PERSON_KINDS.has(c.kind) || /\s/.test(c.title.trim());
  // Named in the reply's own words (owner, 2026-12-10: "when I asked to show last accepted proposal it showed all cards
  // of proposal instead of the certain one" — "the Patel roof" is "Patel Residence — Roof Replacement"): its price, or
  // two of its own words, as plainly as its whole name; one of them, more plainly than nothing.
  const said2 = new Set(wordsOf(said));
  const priced = (c: MiniCard) => Boolean(c.amount && /\d/.test(c.amount) && hit(c.amount));
  const shared = (c: MiniCard) => new Set([...wordsOf(c.title), ...wordsOf(c.sub ?? "")].filter((w) => said2.has(w))).size;
  return (c) => {
    const t = hit(c.title);
    const s = hit(c.sub);
    if (t && (s || named(c))) return 0;
    const n = shared(c);
    return s || priced(c) || n >= 2 ? 1 : t || n === 1 ? 2 : 3;
  };
}

/** Words that tell nothing about WHICH record ("proposal", "roof replacement" is about the roof). */
const PLAIN_WORDS = new Set(["the", "and", "for", "with", "your", "you", "was", "are", "has", "have", "this", "that", "last", "latest", "newest", "most", "recent", "proposal", "proposals", "estimate", "estimates", "quote", "quotes", "job", "jobs", "project", "projects", "residence", "house", "home", "install", "installation", "replacement", "repair", "new", "accepted", "signed", "sent", "opened", "client", "lead"]);
const wordsOf = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !PLAIN_WORDS.has(w));

/** A request for ONE record — "show the last accepted proposal", "my newest estimate" — and not "my last three". */
export function asksForOne(asked: string | null | undefined): boolean {
  const a = (asked ?? "").toLowerCase();
  if (/\b(last|latest|newest|recent)\s+(\d+|two|three|four|five|six|few|several|couple)\b/.test(a)) return false;
  return /\b(last|latest|newest|most recent|recent)\s+(?:[a-z-]+\s+){0,2}(proposal|estimate|quote|job|client|lead|visit|invoice|project)\b(?!s)/.test(a);
}

/** The cards kept with one reply: each once, at most CARDS_KEPT. When the look-ups returned more (fifteen unsigned
 *  proposals), the ones the reply names are kept first — the one the answer is about must never be cut before the
 *  answer is known — then the look-ups' own order. */
export function keepCards(cards: readonly MiniCard[], reply: string): MiniCard[] {
  const all = mergeCards(cards, Number.POSITIVE_INFINITY);
  if (all.length <= CARDS_KEPT) return all;
  const rank = rankIn(reply);
  return all
    .map((c, i) => ({ c, i }))
    .sort((x, y) => rank(x.c) - rank(y.c) || x.i - y.i)
    .slice(0, CARDS_KEPT)
    .sort((x, y) => x.i - y.i)
    .map((x) => x.c);
}

/** cancel_reminder's result restamps the card of what it called off — `reminders` returned it, "Set", earlier in the
 *  same request, and a card that still said Set would contradict the answer. */
export function calledOff(cards: readonly MiniCard[], data: unknown): MiniCard[] {
  const d = obj(data);
  const id = d && d.cancelled === true ? idOf(d.reminderId) : null;
  return id ? cards.map((c) => (c.kind === "reminder" && c.id === id ? { ...c, status: "Cancelled", tone: "bad" as const } : c)) : [...cards];
}

/** The cards one request shows, a few at most.
 *  A change: the records it is about (what it made, sends or moves), richest first — never the other candidates a
 *  look-up before it found ("send the Smith proposal" found three; the card is the one being sent); a proposal it
 *  built, from its own words when no look-up returned it.
 *  An answer: what its look-ups returned, in their own order. A list's rows all stay (today's to-dos, the week's
 *  visits, the money) — the words may say them in their own way. A search's hits stay only when the words are about
 *  them: those named by their title, else those named by who they are for ("Dana's phone?" shows Dana, not her six
 *  proposals); all of them when the words name none ("here are your newest three"). When there are more than fit,
 *  the ones the words name are the ones kept. With no card at all, the records the reply touched, by name. */
export function cardsFor(t: {
  cards: readonly MiniCard[];
  records: readonly WorkItem[];
  action: FeedAction | null;
  text: string | null;
  /** What a build of this request made, with its own words — the send it offered is the request's action by then. */
  built?: { id: string; words: string } | null;
  /** Their own words: a request for ONE record ("the last accepted proposal") shows one, however many a search found. */
  asked?: string | null;
}): MiniCard[] {
  const all = mergeCards(t.cards, CARDS_KEPT * 2);
  const a = t.action;
  if (a) {
    // (a change's own records often carry no name — a build's result is only its id — the request's records may)
    const own = (a.records ?? []).map((r) => (r.label ? r : (t.records.find((x) => x.kind === r.kind && x.id === r.id && x.label) ?? r)));
    const ids = new Set(own.map((r) => `${r.kind}:${r.id}`));
    const made = a.link ? (/\/dashboard\/proposals\/([A-Za-z0-9_-]+)/.exec(a.link)?.[1] ?? null) : null;
    if (made) ids.add(`proposal:${made}`);
    const rich = all.filter((c) => c.id && ids.has(`${c.kind}:${c.id}`));
    const have = new Set(rich.map(cardKey));
    const b = t.built && ids.has(`proposal:${t.built.id}`) ? t.built : made && a.result ? { id: made, words: a.result } : null;
    const built = b && !have.has(`proposal:${b.id}`) ? builtCard(b.words, b.id) : null;
    const plain = own
      .filter((r) => !have.has(`${r.kind}:${r.id}`) && !(built && r.kind === "proposal" && r.id === built.id))
      .map(recordCard)
      .filter((c): c is MiniCard => c !== null);
    return mergeCards([...(built ? [built] : []), ...rich, ...plain], 3);
  }
  if (!all.length) return t.records.map(recordCard).filter((c): c is MiniCard => c !== null).slice(0, 4);
  const rank = rankIn(t.text);
  const hits = all.filter((c) => c.found);
  const best = hits.length ? Math.min(...hits.map(rank)) : 3;
  const one = asksForOne(t.asked) && hits.length > 1 ? (hits.find((c) => rank(c) === best) ?? null) : null;
  const kept = all.filter((c) => !c.found || (one ? c === one : rank(c) <= best));
  return kept
    .map((c, i) => ({ c, i }))
    .sort((x, y) => rank(x.c) - rank(y.c) || x.i - y.i)
    .slice(0, CARDS_SHOWN)
    .sort((x, y) => x.i - y.i)
    .map((x) => x.c);
}

// ── kept with a reply ────────────────────────────────────────────────────────

const short = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Cards as they are kept and read back: anything not of the shape is left out (never thrown on); a page is only ever
 *  a /dashboard/ path of this app. */
export function cleanCards(raw: unknown): MiniCard[] {
  if (!Array.isArray(raw)) return [];
  const out: MiniCard[] = [];
  for (const x of raw.slice(0, CARDS_KEPT)) {
    const o = obj(x);
    if (!o || typeof o.kind !== "string" || !KINDS.includes(o.kind as CardKind)) continue;
    const title = short(o.title, 90);
    if (!title) continue;
    const href = short(o.href, 200);
    const tone = o.tone === "ok" || o.tone === "info" || o.tone === "warn" || o.tone === "bad" ? o.tone : null;
    const figures = rows(o.figures, 4)
      .map((f) => ({ k: short(f.k, 30), v: short(f.v, 30) }))
      .filter((f): f is { k: string; v: string } => Boolean(f.k && f.v));
    out.push({
      kind: o.kind as CardKind,
      id: idOf(o.id),
      title,
      sub: short(o.sub, 120),
      amount: short(o.amount, 30),
      of: short(o.of, 24),
      status: short(o.status, 32),
      tone,
      foot: short(o.foot, 90),
      href: href && /^\/dashboard\/[A-Za-z0-9/_?=&%.-]*$/.test(href) ? href : null,
      figures: figures.length ? figures : null,
      ...(o.found === true ? { found: true as const } : {}),
    });
  }
  return out;
}
