// WHAT EACH INTEGRATION IS FOR, AT A GLANCE (audit brief 10, SET-003, 2026-12-01) — pure, proved by
// qa/tests/logic/audit10-settings.check.ts.
//
// Settings → Integrations / Payments holds seven providers, each with its full setup card. Nothing said in one place
// what a provider does, which way data moves, where the result shows up in JobFlex and what the owner does next — so a
// first-time owner could not tell, before connecting anything, where a Meta lead or an unmatched Ramp purchase would
// appear. This is that one glance, drawn above the provider's own card (panes/integration-summary). It restates what
// the cards already promise; it does not connect, sync or change anything.
//
// Four states stay apart on purpose: CONNECTED is not proof data has moved (the "proof" line says what is known),
// NEEDS ATTENTION carries the provider's own words, NOT CONNECTED can be connected now, COMING SOON cannot.

export type IntegrationKey = "gmail" | "meta" | "ramp" | "quickbooks" | "stripe" | "square" | "stax";
export type IntegrationState = "connected" | "attention" | "off" | "soon";

export interface IntegrationFacts {
  /** The provider cannot be connected from this account yet. */
  comingSoon: boolean;
  connected: boolean;
  /** Something the owner has to fix, in the provider's or JobFlex's own words; null when nothing. */
  problem: string | null;
  /** When data last moved through it, already formatted; null when it never has (or the provider doesn't say). */
  lastMoved: string | null;
  /** Meta only: new leads come in by themselves. */
  auto?: boolean;
}

export interface IntegrationSummary {
  key: IntegrationKey;
  name: string;
  /** What it is for, one sentence. */
  does: string;
  /** Which way the data (or the money) moves. */
  moves: string;
  /** Where the result shows up: words, then an optional link into JobFlex. */
  lands: { words: string; link: string | null; href: string | null };
  state: IntegrationState;
  stateWord: string;
  /** What is known about data having really moved — never implied by "Connected" alone. */
  proof: string | null;
  /** The one thing to do next. */
  next: string;
}

export const INTEGRATION_STATE_WORD: Record<IntegrationState, string> = {
  connected: "Connected",
  attention: "Needs attention",
  off: "Not connected",
  soon: "Coming soon",
};

const WHAT: Record<IntegrationKey, Pick<IntegrationSummary, "name" | "does" | "moves" | "lands">> = {
  gmail: {
    name: "Gmail sending",
    does: "Sends your proposals and client emails from your own Gmail address.",
    moves: "Out of JobFlex, to your clients.",
    lands: { words: "In the client's inbox, with your address as the sender.", link: null, href: null },
  },
  meta: {
    name: "Meta business",
    does: "Brings in the people who fill out your Facebook and Instagram lead forms.",
    moves: "Into JobFlex.",
    lands: { words: "Each matched form inquiry becomes a lead in", link: "Leads", href: "/dashboard/leads" },
  },
  ramp: {
    name: "Ramp cards",
    does: "Puts every Ramp card purchase on the job it was for, with the receipt.",
    moves: "Into JobFlex. A vendor bill you make in JobFlex goes out to Ramp to be paid.",
    lands: { words: "On that job's expenses. A purchase with no job waits in", link: "Financials → Expenses → Needs a job", href: "/dashboard/financials?tab=expenses" },
  },
  quickbooks: {
    name: "QuickBooks",
    does: "Copies your invoices, payments, refunds and subcontractor invoices into your QuickBooks, typed once.",
    moves: "Out of JobFlex, one way. It changes nothing else in your books.",
    lands: { words: "In your QuickBooks company. What already goes through Ramp is skipped, so nothing is counted twice.", link: null, href: null },
  },
  stripe: {
    name: "Stripe",
    does: "Lets clients pay your proposals and invoices online.",
    moves: "Money in: from your client to your Stripe account.",
    lands: { words: "The payment is marked on the proposal or invoice it paid, and counts in", link: "Financials", href: "/dashboard/financials" },
  },
  square: {
    name: "Square",
    does: "Lets clients pay your proposals and invoices online.",
    moves: "Money in: from your client to your Square account.",
    lands: { words: "The payment is marked on the proposal or invoice it paid, and counts in", link: "Financials", href: "/dashboard/financials" },
  },
  stax: {
    name: "Stax",
    does: "Lets clients pay your proposals and invoices online.",
    moves: "Money in: from your client to your Stax account.",
    lands: { words: "The payment is marked on the proposal or invoice it paid, and counts in", link: "Financials", href: "/dashboard/financials" },
  },
};

const PAYMENT = new Set<IntegrationKey>(["stripe", "square", "stax"]);

/** The state: a problem outranks "connected" (a connected Ramp still asking for a token is not healthy); a provider
 *  that is connected is never "coming soon"; one that can't be connected yet is "soon", not "not connected". */
export function integrationState(f: IntegrationFacts): IntegrationState {
  if (f.problem) return "attention";
  if (f.connected) return "connected";
  return f.comingSoon ? "soon" : "off";
}

export function integrationSummary(key: IntegrationKey, f: IntegrationFacts): IntegrationSummary {
  const what = WHAT[key];
  const state = integrationState(f);
  let proof: string | null = null;
  let next: string;
  if (state === "soon") {
    next = "Nothing to do yet — it can't be connected from your account for now.";
  } else if (state === "off") {
    next = key === "meta" ? "Connect your Facebook Page below." : key === "ramp" || key === "quickbooks" ? "An owner or manager connects it below." : `Connect ${what.name === "Gmail sending" ? "Gmail" : what.name} below.`;
  } else if (state === "attention") {
    proof = f.problem;
    next = "Fix what the note below says. Until then, don't count on it working.";
  } else {
    next = "Nothing to do.";
    if (key === "quickbooks") {
      proof = "Connected, but nothing has gone to QuickBooks yet — sending starts in a later update.";
    } else if (key === "meta") {
      proof = f.lastMoved ? `Last lead import: ${f.lastMoved}.` : "Connected, but no lead has come in yet.";
      if (!f.auto) next = "Turn on “New leads come in by themselves” below, or import them by hand.";
    } else if (key === "ramp") {
      proof = f.lastMoved ? `Last sync: ${f.lastMoved}.` : "Connected, but nothing has synced yet.";
    } else if (PAYMENT.has(key)) {
      // Stax does not report its last event; say nothing rather than guess.
      proof = f.lastMoved ? `Last payment event: ${f.lastMoved}.` : key === "stax" ? null : "Connected, but no payment has come through yet.";
    }
  }
  return { key, ...what, state, stateWord: INTEGRATION_STATE_WORD[state], proof, next };
}

/** A payment processor's connection state in the owner's words — null when it is simply connected or simply not. */
export function processorProblem(name: string, state: string, lastError: string | null | undefined): string | null {
  const said = (lastError ?? "").trim();
  switch (state) {
    case "restricted":
      return said || `${name} has restricted the account — it needs something from you before it can take payments.`;
    case "mode_mismatch":
      return said || `${name} was connected in the other mode (test or live) — connect it again.`;
    case "revoked":
      return said || `${name}'s access was withdrawn — connect it again.`;
    case "token_expired":
      return said || `${name}'s access has expired — connect it again.`;
    default:
      return null;
  }
}
