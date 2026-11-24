// QUICKBOOKS ONLINE — THE RULES BOTH SIDES SHARE (2026-11-24, plan part 1: "Connect QuickBooks").
//
// The owner asked for a QuickBooks integration for shops. The plan (Claude Doc "QuickBooks connection plan") sends
// JobFlex's money work one way into the shop's QuickBooks Online books: clients and invoices (part 2), payments
// (part 3), sub bills (part 4), then every shop (part 5). Part 1 is only the connection: the shop signs in to Intuit,
// picks its company, and answers the setup questions. Nothing is sent to QuickBooks yet.
//
// Intuit's rules that shape this file (developer.intuit.com, read 2026-11-24):
//   · writes into QuickBooks are free; READS are metered — 500,000 a month across every connected shop on the free
//     Builder tier, then refused until the 1st. So JobFlex counts every read it makes;
//   · until Intuit approves the app, only the sandbox works — and then only JobFlex's own staff see the card;
//   · no AI on QuickBooks data: nothing read from QuickBooks is handed to any AI service.
// Pure: no I/O, safe on both sides.

export type QboEnvName = "sandbox" | "production";

/** The one permission JobFlex asks for. Intuit lets an app add permissions later but never take one away. */
export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
/** Intuit ignores minor versions below 75 since August 1, 2025. */
export const QBO_MINOR_VERSION = "75";
/** Reads included free each month on Intuit's Builder tier, counted across every shop. */
export const QBO_FREE_READS = 500_000;
/** Warn JobFlex staff once this share of the free reads is used. */
export const QBO_READ_WARN_SHARE = 0.6;
/** The product/service JobFlex makes when the shop has none to pick. */
export const QBO_NEW_ITEM_NAME = "JobFlex work";
/** Access tokens last an hour; renew a few minutes early. */
export const QBO_REFRESH_AHEAD_MS = 5 * 60_000;

/** The setup questions' answers (part 1). Names are kept only to show them back; they go with the connection. */
export interface QboSetup {
  /** The QuickBooks product/service every JobFlex invoice line uses. */
  itemId: string;
  itemName: string;
  /** The income account that item books to (read from QuickBooks, shown, never changed by JobFlex). */
  incomeAccountName: string;
  /** Invoices JobFlex sends from this day on go to QuickBooks (YYYY-MM-DD, the company's day). */
  startDate: string;
  savedAt: string;
  savedById: string;
}

/** What the Integrations card shows. */
export interface QboView {
  /** The platform has an Intuit app and the secret box: the card can connect. */
  enabled: boolean;
  /** Which Intuit side the app talks to; null when there is no app. */
  env: QboEnvName | null;
  /** The person looking may see the card at all (sandbox = JobFlex staff only). */
  visible: boolean;
  connected: boolean;
  companyName: string;
  connectedAt: string | null;
  lastError: string | null;
  setup: QboSetup | null;
  /** Reads JobFlex made this month across every shop — shown to JobFlex staff only, else null. */
  readsThisMonth: number | null;
  connectHref: string;
}

/** A product/service the shop can pick, and an income account for a new one. Read live, never stored. */
export interface QboChoiceItem {
  id: string;
  name: string;
  incomeAccountName: string;
}
export interface QboChoiceAccount {
  id: string;
  name: string;
}
export interface QboChoices {
  items: QboChoiceItem[];
  accounts: QboChoiceAccount[];
}

/** Who sees the card: everyone once the app is live; only JobFlex staff while it is on Intuit's practice side. */
export function qboOpenTo(env: QboEnvName | null, isPlatformAdmin: boolean): boolean {
  if (!env) return isPlatformAdmin;
  return env === "production" || isPlatformAdmin;
}

/** The month Intuit counts reads in (it resets on the 1st; UTC here — the count is a warning, not a bill). */
export function qboMonthKey(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function qboReadsLevel(count: number): "ok" | "warn" | "over" {
  if (count >= QBO_FREE_READS) return "over";
  if (count >= QBO_FREE_READS * QBO_READ_WARN_SHARE) return "warn";
  return "ok";
}

export function qboReadsWords(count: number): string {
  const share = Math.min(100, Math.round((count / QBO_FREE_READS) * 100));
  return `${count.toLocaleString("en-US")} of ${QBO_FREE_READS.toLocaleString("en-US")} free QuickBooks reads used this month (${share}%), across every connected shop`;
}

/** Renew the access token now? */
export function qboNeedsRefresh(expiresAt: number, now: number): boolean {
  return expiresAt - now < QBO_REFRESH_AHEAD_MS;
}

const DAY_MS = 86_400_000;

/** A start date the office may pick: a real YYYY-MM-DD from a year back to a year ahead of `today` (also YYYY-MM-DD). */
export function qboStartDateOk(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(at) || !Number.isFinite(now)) return false;
  // Date.parse rolls Feb 30 into March: insist the day reads back the same.
  if (new Date(at).toISOString().slice(0, 10) !== value) return false;
  return at >= now - 366 * DAY_MS && at <= now + 366 * DAY_MS;
}

/** Today as YYYY-MM-DD in the company's time zone (a bad zone falls back to UTC). */
export function qboTodayIn(timeZone: string | null | undefined, at: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

/** "Nov 24, 2026" for a YYYY-MM-DD, read as that calendar day (no time-zone drift). */
export function qboDayWords(value: string): string {
  const at = Date.parse(`${value}T12:00:00Z`);
  if (!Number.isFinite(at)) return value;
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Intuit's error body (`{"Fault":{"Error":[{"Message","Detail","code"}]}}`) in words for the office. Never echoes tokens. */
export function qboFaultWords(status: number, body: string | null | undefined): string {
  if (status === 401) return "QuickBooks signed JobFlex out. Connect again.";
  if (status === 403) return "This QuickBooks sign-in isn't allowed to do that. Connect again as the company's admin.";
  if (status === 429) return "QuickBooks is busy. Try again in a minute.";
  let message = "";
  let code = "";
  try {
    const parsed = JSON.parse(body ?? "") as { Fault?: { Error?: Array<{ Message?: string; Detail?: string; code?: string }> } };
    const first = parsed.Fault?.Error?.[0];
    message = (first?.Message ?? "").trim();
    code = String(first?.code ?? "").trim();
  } catch {
    /* not JSON */
  }
  if (code === "6240") return "QuickBooks already has a product or service with that name.";
  if (status >= 500) return "QuickBooks didn't answer. Try again in a minute.";
  return message ? `QuickBooks said: ${message.slice(0, 160)}` : `QuickBooks refused the request (${status}).`;
}
