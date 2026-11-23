// BUSINESS ADVISOR · THE NUMBERS, EACH MEANING ONE THING (2026-11-23, stage 4; the prompt's metric governance —
// "never equate revenue, booked jobs, invoices, payments, gross profit, net profit or cash flow"). Pure: the page and
// the checks read one dictionary; the server (./numbersServer) only fetches and counts.
//
// The rules every number here follows:
//   · ONE MEANING. Sold is proposals the client accepted. Invoiced is what was asked for on invoices. Collected is
//     money received. They are three numbers and are never added together or shown in each other's place.
//   · RECORDED, NOT CHECKED. Each is read from the company's JobFlex records for a stated period. It is what JobFlex
//     holds, not reconciled accounting; what happened outside JobFlex is not in it, and the card says so.
//   · UNKNOWN IS NOT ZERO. A company that has never recorded a kind of record gets "Unknown" with the reason. A zero is
//     shown only when that kind of record exists and none falls in the period.
//   · NO PROFIT WITHOUT COSTS. Profit is not calculated here at all; the card says what is missing.
//   · ARITHMETIC IS CODE. Every figure is computed below, never by a model.

export const WINDOWS = [30, 90, 365] as const;
export type WindowDays = (typeof WINDOWS)[number];
export const WINDOW_LABEL: Record<WindowDays, string> = { 30: "Last 30 days", 90: "Last 90 days", 365: "Last 12 months" };
export const DEFAULT_WINDOW: WindowDays = 90;
export const cleanWindow = (v: unknown): WindowDays => {
  const n = typeof v === "string" ? Number(v) : v;
  return (WINDOWS as readonly unknown[]).includes(n) ? (n as WindowDays) : DEFAULT_WINDOW;
};

/** The fewest decided proposals a win rate needs before it is called a pattern. Said on the card. */
export const WIN_RATE_MIN = 10;

export type NumbersRaw = {
  asOf: string;
  windowDays: WindowDays;
  /** Has the company EVER recorded this kind of record? Decides "unknown" against "zero". */
  ever: { proposalsSent: number; invoices: number; payments: number; leads: number; costs: number };
  /** Proposals the client accepted in the period: the price before tax, and the tax. */
  accepted: { n: number; beforeTax: number; tax: number };
  /** Change orders the client approved in the period, before tax (a negative one lowers it). */
  changeOrders: { n: number; beforeTax: number };
  /** Invoices made in the period: what was asked for. */
  invoiced: { n: number; asked: number };
  /** Payments received in the period, and what was later refunded out of them. */
  collected: { n: number; gross: number; refunded: number };
  /** Every invoice not marked paid, whenever it was made. */
  openInvoices: { amount: number; dueDate: string | null }[];
  /** Proposals decided in the period, and those sent and still open now. */
  decided: { accepted: number; declined: number };
  stillOpen: number;
  /** Leads that came in during the period: minutes to the first recorded reply, and how many have none. */
  replies: { leads: number; minutes: number[]; waiting: number };
  /** Costs recorded in the period, by where they are kept. */
  costs: { receipts: number; crewPay: number; project: number; onReview: number; jobsStarted: number; jobsWithCost: number };
};

export type NumberLabel = "recorded" | "calculated" | "unknown";
export const LABEL_WORD: Record<NumberLabel, string> = { recorded: "JobFlex-recorded", calculated: "Calculated", unknown: "Unknown" };

export type Metric = {
  id: "sold" | "invoiced" | "collected" | "winRate" | "replySpeed" | "costs" | "profit";
  title: string;
  /** Null = unknown. */
  value: string | null;
  /** A short second line beside the value ("6 proposals"). */
  count: string | null;
  /** What this number is, in one plain sentence. */
  what: string;
  /** Which records, and which period. */
  from: string;
  caveats: string[];
  label: NumberLabel;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** "$12,340" — cents only under $100, where they matter. Never a rounded-up guess: the sum is exact to the cent first. */
export function money(n: number): string {
  const v = round2(n);
  const abs = Math.abs(v);
  const s = abs.toLocaleString("en-US", { minimumFractionDigits: abs < 100 && abs % 1 !== 0 ? 2 : 0, maximumFractionDigits: abs < 100 ? 2 : 0 });
  return `${v < 0 ? "−" : ""}$${s}`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** "12 min", "3 h 20 min", "2 days" — a waiting time a person reads at a glance. */
export function waitWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h} h ${rest} min` : `${h} h`;
  }
  const d = Math.round((m / (24 * 60)) * 10) / 10;
  return `${d % 1 ? d.toFixed(1) : d} ${d === 1 ? "day" : "days"}`;
}

export function metrics(raw: NumbersRaw): Metric[] {
  const period = WINDOW_LABEL[raw.windowDays].toLowerCase();
  const out: Metric[] = [];

  // SOLD — what clients said yes to.
  if (raw.ever.proposalsSent === 0) {
    out.push({ id: "sold", title: "Sold", value: null, count: null, what: "The price of the proposals your clients accepted, before tax.", from: "Proposals", caveats: ["No proposal has been sent from JobFlex, so I cannot see what you sold."], label: "unknown" });
  } else {
    const caveats = ["Sold is not money in the bank: it is what clients agreed to."];
    if (raw.changeOrders.n) caveats.push(`${plural(raw.changeOrders.n, "approved change order")} in this period ${raw.changeOrders.beforeTax >= 0 ? "added" : "took off"} ${money(Math.abs(raw.changeOrders.beforeTax))}. That is not in the number above.`);
    if (raw.accepted.tax > 0) caveats.push(`Sales tax of ${money(raw.accepted.tax)} on those proposals is left out.`);
    out.push({ id: "sold", title: "Sold", value: money(raw.accepted.beforeTax), count: plural(raw.accepted.n, "proposal") + " accepted", what: "The price of the proposals your clients accepted, before tax.", from: `Proposals accepted in the ${period}`, caveats, label: "recorded" });
  }

  // INVOICED — what was asked for.
  if (raw.ever.invoices === 0) {
    out.push({ id: "invoiced", title: "Invoiced", value: null, count: null, what: "What you asked clients to pay on invoices.", from: "Invoices", caveats: ["No invoice has been made in JobFlex."], label: "unknown" });
  } else {
    out.push({ id: "invoiced", title: "Invoiced", value: money(raw.invoiced.asked), count: plural(raw.invoiced.n, "invoice"), what: "What you asked clients to pay on invoices.", from: `Invoices made in the ${period}`, caveats: ["An invoice is a request. It is not counted as collected until a payment is recorded."], label: "recorded" });
  }

  // COLLECTED — money received.
  if (raw.ever.payments === 0) {
    out.push({ id: "collected", title: "Collected", value: null, count: null, what: "Money you actually received.", from: "Payments", caveats: ["No payment is recorded in JobFlex. Money taken outside JobFlex is not seen here."], label: "unknown" });
  } else {
    const caveats = ["Only payments recorded in JobFlex. Cash or a check you did not enter is not in it."];
    if (raw.collected.refunded > 0) caveats.unshift(`Refunds of ${money(raw.collected.refunded)} are taken off. The Financials page shows the amount before refunds.`);
    out.push({ id: "collected", title: "Collected", value: money(raw.collected.gross - raw.collected.refunded), count: plural(raw.collected.n, "payment"), what: "Money you actually received.", from: `Payments received in the ${period}`, caveats, label: raw.collected.refunded > 0 ? "calculated" : "recorded" });
  }

  // WIN RATE — of the proposals that got an answer.
  const decided = raw.decided.accepted + raw.decided.declined;
  if (decided === 0) {
    out.push({ id: "winRate", title: "Win rate", value: null, count: null, what: "Of the proposals that got an answer, the share your clients accepted.", from: `Proposals accepted or declined in the ${period}`, caveats: [raw.ever.proposalsSent === 0 ? "No proposal has been sent from JobFlex." : "No proposal was accepted or declined in this period.", ...(raw.stillOpen ? [`${plural(raw.stillOpen, "proposal")} sent and still waiting for an answer.`] : [])], label: "unknown" });
  } else {
    const caveats: string[] = [];
    if (decided < WIN_RATE_MIN) caveats.push(`Only ${decided} got an answer. That is too few to call a pattern (I look for ${WIN_RATE_MIN}).`);
    if (raw.stillOpen) caveats.push(`${plural(raw.stillOpen, "proposal")} sent and still waiting for an answer. ${raw.stillOpen === 1 ? "It is" : "They are"} not counted as lost.`);
    out.push({ id: "winRate", title: "Win rate", value: `${Math.round((raw.decided.accepted / decided) * 100)}%`, count: `${raw.decided.accepted} of ${decided} answered`, what: "Of the proposals that got an answer, the share your clients accepted.", from: `Proposals accepted or declined in the ${period}`, caveats, label: "calculated" });
  }

  // REPLY SPEED — how long a new lead waits.
  const mid = median(raw.replies.minutes);
  if (raw.replies.leads === 0 || mid === null) {
    out.push({ id: "replySpeed", title: "Reply speed", value: null, count: null, what: "How long a new lead waits for the first reply, in the middle case.", from: `Leads that came in during the ${period}`, caveats: [raw.ever.leads === 0 ? "No lead is recorded in JobFlex." : raw.replies.leads === 0 ? "No lead came in during this period." : `${plural(raw.replies.leads, "lead")} came in and none has a reply recorded in JobFlex.`, "A call or a text made outside JobFlex is not seen here."], label: "unknown" });
  } else {
    const caveats = ["Counts the first reply recorded in JobFlex. A call or a text made outside JobFlex is not seen."];
    if (raw.replies.waiting) caveats.unshift(`${plural(raw.replies.waiting, "lead")} from this period ${raw.replies.waiting === 1 ? "has" : "have"} no reply recorded.`);
    out.push({ id: "replySpeed", title: "Reply speed", value: waitWords(mid), count: `middle of ${plural(raw.replies.minutes.length, "reply", "replies")}`, what: "How long a new lead waits for the first reply, in the middle case.", from: `Leads that came in during the ${period}`, caveats, label: "calculated" });
  }

  // COSTS — what is recorded, and how much of the work it covers.
  const costs = raw.costs.receipts + raw.costs.crewPay + raw.costs.project;
  const cover = raw.costs.jobsStarted ? `Costs are recorded on ${raw.costs.jobsWithCost} of ${plural(raw.costs.jobsStarted, "job")} started in this period.` : "No job started in this period.";
  if (raw.ever.costs === 0) {
    out.push({ id: "costs", title: "Costs recorded", value: null, count: null, what: "Receipts, crew pay and project expenses entered in JobFlex.", from: "Expenses · Crew pay · Project expenses", caveats: ["No cost has been entered in JobFlex, so I cannot see what your jobs cost."], label: "unknown" });
  } else {
    const parts = [raw.costs.receipts ? `receipts ${money(raw.costs.receipts)}` : null, raw.costs.crewPay ? `crew pay ${money(raw.costs.crewPay)}` : null, raw.costs.project ? `project expenses ${money(raw.costs.project)}` : null].filter(Boolean);
    const caveats = [cover, "Overhead is not in it: rent, insurance, trucks, your own pay."];
    if (raw.costs.onReview > 0) caveats.push(`Receipts of ${money(raw.costs.onReview)} are waiting for review and are not counted yet.`);
    out.push({ id: "costs", title: "Costs recorded", value: money(costs), count: parts.length ? parts.join(" · ") : null, what: "Receipts, crew pay and project expenses entered in JobFlex.", from: `Costs dated in the ${period}`, caveats, label: "calculated" });
  }

  // PROFIT — not here. Said plainly.
  out.push({
    id: "profit",
    title: "What you kept (profit)",
    value: null,
    count: null,
    what: "What is left of a job's price after everything it cost.",
    from: "Not calculated",
    caveats: [raw.ever.costs === 0 ? "I cannot work this out: no costs are recorded." : `I do not work this out yet. ${cover} Without the cost of every job, and without overhead, a profit figure would be a guess.`, "Sold minus costs is not profit: they are different jobs and different dates."],
    label: "unknown",
  });
  return out;
}

// ── who owes you: unpaid invoices by how late they are ───────────────────────

export type AgeBucket = { key: "notDue" | "d30" | "d60" | "d90" | "over90" | "noDate"; label: string; n: number; amount: number };
export type Aging = { known: boolean; total: number; n: number; late: number; buckets: AgeBucket[]; note: string };

const DAY = 86_400_000;

export function aging(raw: Pick<NumbersRaw, "asOf" | "openInvoices" | "ever">): Aging {
  const now = Date.parse(raw.asOf);
  const buckets: AgeBucket[] = [
    { key: "notDue", label: "Not due yet", n: 0, amount: 0 },
    { key: "d30", label: "1–30 days late", n: 0, amount: 0 },
    { key: "d60", label: "31–60 days late", n: 0, amount: 0 },
    { key: "d90", label: "61–90 days late", n: 0, amount: 0 },
    { key: "over90", label: "Over 90 days late", n: 0, amount: 0 },
    { key: "noDate", label: "No due date", n: 0, amount: 0 },
  ];
  const put = (i: number, amount: number) => {
    buckets[i].n++;
    buckets[i].amount = round2(buckets[i].amount + amount);
  };
  for (const inv of raw.openInvoices) {
    const amount = Number.isFinite(inv.amount) ? inv.amount : 0;
    const due = inv.dueDate ? Date.parse(inv.dueDate) : NaN;
    if (Number.isNaN(due)) put(5, amount);
    else {
      // Whole days past the due date: due today is not late yet.
      const late = Math.floor((now - due) / DAY);
      put(late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4, amount);
    }
  }
  const total = round2(buckets.reduce((s, b) => s + b.amount, 0));
  const late = round2(buckets[1].amount + buckets[2].amount + buckets[3].amount + buckets[4].amount);
  const known = raw.ever.invoices > 0;
  return {
    known,
    total,
    n: raw.openInvoices.length,
    late,
    buckets,
    note: !known ? "No invoice has been made in JobFlex, so I cannot see who owes you." : "Invoices made in JobFlex and not marked paid. If a client paid you outside JobFlex and it was not entered, it still shows here. Money owed on accepted proposals that were never invoiced is not counted.",
  };
}
