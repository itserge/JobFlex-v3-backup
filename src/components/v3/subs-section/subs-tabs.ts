// THE SECTION'S TABS (2026-11-08, the subcontractors plan, part 1; Compare and Budget in part 2; Find in part 3;
// Contracts in part 4; Invoices and Payments in part 5a) — a
// plain module, so the server pages can read `?tab=` with the same words the client component draws.

export type SubsTab = "overview" | "find" | "subs" | "requests" | "quotes" | "compare" | "contracts" | "invoices" | "payments" | "budget" | "history";

// 2026-11-18 (owner: "not really understandable and confusing"): the strip reads as the PATH a sub's work takes —
// the numbered steps, in order — with the lists a person looks things up in set apart at the end (`side`). The keys
// are the old ones: every `?tab=` link still lands.
export const SUBS_TABS: ReadonlyArray<{ key: SubsTab; label: string; step?: number; side?: boolean }> = [
  { key: "overview", label: "Overview" },
  { key: "find", label: "Find subs", step: 1 },
  { key: "requests", label: "Requests", step: 2 },
  { key: "quotes", label: "Quotes", step: 3 },
  { key: "compare", label: "Compare", step: 4 },
  { key: "contracts", label: "Contracts", step: 5 },
  { key: "invoices", label: "Invoices", step: 6 },
  { key: "payments", label: "Payments", step: 7 },
  { key: "subs", label: "My subs", side: true },
  { key: "budget", label: "Budget", side: true },
  { key: "history", label: "History", side: true },
];

export const tabOf = (s: string | undefined): SubsTab => (SUBS_TABS.some((t) => t.key === s) ? (s as SubsTab) : "overview");
