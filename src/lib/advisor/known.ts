// BUSINESS ADVISOR · WHAT JOBFLEX ALREADY KNOWS ABOUT THE COMPANY (2026-11-23, stage 3). Pure: it shapes what the
// server read (./server readKnown) into the facts the page shows, so an established company is not asked what its own
// records already say, and a new one is not told its records were "reviewed".
//
// Every fact here is JOBFLEX-RECORDED: read from the company's own records at the time shown, never typed by the
// Advisor and never changed by it. "Recorded" is not "checked accounting" — it only means: this is what JobFlex holds.
// What JobFlex has no place for (crews, typical job size, what holds the owner back) is listed as something to ask.
// No money is read at this stage: counts only. The money, with its sold / invoiced / collected split, is stage 4.

export type KnownRaw = {
  /** When the records were read (ISO). */
  asOf: string;
  company: { name: string; address: string | null; timezone: string | null; trades: string[]; otherTrade: string | null; serviceRadiusMiles: number | null; createdAt: string | null };
  team: { members: number; office: number; field: number; workers: number };
  counts: { clients: number; leads: number; proposals: number; proposalsSent: number; proposalsAccepted: number; jobs: number; projects: number; invoices: number; paymentsReceived: number };
};

export type KnownGroup = "Company" | "Team" | "Records in JobFlex";
export type KnownFact = { id: string; group: KnownGroup; label: string; value: string; recorded: boolean; where: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The city and state out of a one-line address, when it has them ("…, Everett, WA 98201" → "Everett, WA"). */
export function placeOf(address: string | null | undefined): string | null {
  if (!address) return null;
  const s = address.replace(/\s+/g, " ").trim();
  const m = /,\s*([A-Za-z .'-]+?)\s*,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*(?:,?\s*(?:USA|United States))?$/.exec(s);
  return m ? `${m[1].trim()}, ${m[2]}` : null;
}

export function knownFacts(raw: KnownRaw): KnownFact[] {
  const c = raw.company;
  const trades = [...c.trades.filter((t) => t !== "Other"), ...(c.otherTrade?.trim() ? [c.otherTrade.trim()] : c.trades.includes("Other") ? ["Other"] : [])];
  const fact = (id: string, group: KnownGroup, label: string, value: string | null, where: string): KnownFact => ({ id, group, label, value: value ?? "Not set in JobFlex", recorded: value !== null, where });
  return [
    fact("name", "Company", "Company", c.name.trim() || null, "Settings → Company"),
    fact("trades", "Company", "Trades", trades.length ? trades.join(", ") : null, "Settings → Trade and services"),
    fact("address", "Company", "Address", c.address?.trim() || null, "Settings → Company"),
    fact("radius", "Company", "Works within", c.serviceRadiusMiles && c.serviceRadiusMiles > 0 ? `${c.serviceRadiusMiles} miles` : null, "Settings → Trade and services"),
    fact("since", "Company", "On JobFlex since", c.createdAt ? new Date(c.createdAt).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : null, "Your account"),
    fact("members", "Team", "People with a sign-in", raw.team.members ? `${raw.team.members} in all: ${raw.team.office} in the office, ${raw.team.field} in the field` : null, "Team"),
    fact("workers", "Team", "Workers on the crew list", raw.team.workers ? String(raw.team.workers) : null, "Workers"),
    fact("clients", "Records in JobFlex", "Clients", String(raw.counts.clients), "Clients"),
    fact("leads", "Records in JobFlex", "Leads", String(raw.counts.leads), "Leads"),
    fact("proposals", "Records in JobFlex", "Proposals", `${raw.counts.proposals} made, ${raw.counts.proposalsSent} sent, ${raw.counts.proposalsAccepted} accepted`, "Proposals"),
    fact("jobs", "Records in JobFlex", "Jobs and projects", `${plural(raw.counts.jobs, "job")}, ${plural(raw.counts.projects, "project")}`, "Jobs · Projects"),
    fact("money", "Records in JobFlex", "Invoices and payments", `${plural(raw.counts.invoices, "invoice")}, ${plural(raw.counts.paymentsReceived, "payment")} received`, "Financials"),
  ];
}

/** "Nov 23, 2:10 PM PST" — when the records were read, on the company's own clock (UTC when its zone is unknown). */
export function asOfLabel(raw: Pick<KnownRaw, "asOf" | "company">): string {
  const d = new Date(raw.asOf);
  const fmt = (timeZone: string) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" });
  try {
    return fmt(raw.company.timezone || "UTC");
  } catch {
    return fmt("UTC");
  }
}

/** A day written out on the company's clock ("Nov 24, 2026"), made on the server; empty for no date. */
export function dayLabel(iso: string | null, timezone: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const fmt = (timeZone: string) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
  try {
    return fmt(timezone || "UTC");
  } catch {
    return fmt("UTC");
  }
}

/** What JobFlex has no field for. The Advisor asks; it never guesses these from the counts above. */
export const ASK_YOU: readonly string[] = ["How many crews you run", "What a typical job is worth", "Where your leads mostly come from, in your own words", "What holds you back right now"];

// ── new to JobFlex, or established: how the Advisor should start ─────────────

/** The rule, said on the page: enough sent proposals AND enough received payments to read a pattern from. */
export const ESTABLISHED_MIN = { proposalsSent: 10, paymentsReceived: 5 } as const;

export type DataState = { kind: "new" | "some" | "established"; headline: string; line: string };

export function dataState(raw: KnownRaw): DataState {
  const n = raw.counts;
  const any = n.leads + n.proposals + n.jobs + n.projects + n.invoices + n.paymentsReceived;
  if (any === 0) return { kind: "new", headline: "New to JobFlex", line: "There are no leads, proposals, jobs or payments in JobFlex yet, so I will start from what you tell me. I will not pretend to have reviewed records that are not there." };
  if (n.proposalsSent >= ESTABLISHED_MIN.proposalsSent && n.paymentsReceived >= ESTABLISHED_MIN.paymentsReceived)
    return { kind: "established", headline: "Enough history to start from your records", line: `JobFlex holds ${n.proposalsSent} sent proposals and ${plural(n.paymentsReceived, "received payment")}. I can start from those and ask only what they do not show.` };
  return { kind: "some", headline: "Some history in JobFlex", line: `JobFlex holds ${plural(n.proposalsSent, "sent proposal")} and ${plural(n.paymentsReceived, "received payment")}. That is too little to read a pattern from (I look for ${ESTABLISHED_MIN.proposalsSent} and ${ESTABLISHED_MIN.paymentsReceived}), so I will use what is there and ask you for the rest.` };
}

/** Three figures for the top of the card. Counts of records, nothing judged. */
export function knownTiles(raw: KnownRaw): { label: string; value: string; note: string }[] {
  return [
    { label: "Team", value: String(raw.team.members), note: raw.team.members === 1 ? "person with a sign-in" : "people with a sign-in" },
    { label: "Proposals sent", value: String(raw.counts.proposalsSent), note: `${raw.counts.proposalsAccepted} accepted` },
    { label: "Payments", value: String(raw.counts.paymentsReceived), note: "received, all time" },
  ];
}
