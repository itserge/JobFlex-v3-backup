// THE CRM SHEET — where the person is on it, and where Overview's shortcuts lead (audit brief 02, 2026-11-29).
//
// What the usability audit found on /dashboard/crm, checked against the code:
//  · WORK-003 / WORK-008 — Win back → Inbox → Back, and Customers → a profile → Back, both landed on Today: the chosen
//    tab lived only in the page's memory. It rides in the address now (`?tab=winback`, replaceState — the Leads
//    list's way, audit brief 01), with the Customers status chips (`cb`) and the queue's filter (`q`). A fresh CRM
//    (the sidebar) carries none of them and still opens on Today.
//  · WORK-012 — "N conversations · Open the shared inbox" counted every team chat in the company (the ones this
//    person is not in too) and opened crew Messages, while "Inbox" on this sheet means the clients' threads. Two
//    rows now, each naming whose conversations it counts: clients waiting for an answer → the Inbox on that filter;
//    the person's own team chats → Messages.
//  · WORK-013 — "Push them forward in the kanban" opened Leads on whichever view was last, the table as often as
//    not. It opens the board (the Leads page reads `?view=board`).
//
// Pure: no database, no window. The page and the phone hand the numbers in; qa/tests/logic/crm-sheet.check.ts.

/** The tabs that are panels of the sheet itself (Inbox and Pipeline are pages of their own). */
export const CRM_TABS = ["today", "customers", "office", "winback", "overview", "workflows", "queue"] as const;
export type CrmTab = (typeof CRM_TABS)[number];
export type QueueTab = "ALL" | "DUE" | "SCHEDULED";

/** Where the person is on the sheet: the tab, the Customers status chips, the queue's filter. */
export interface CrmPlace {
  tab: CrmTab;
  cb: string[];
  q: QueueTab;
}

export const CRM_PATH = "/dashboard/crm";
const PLACE_PARAMS = ["tab", "cb", "q"] as const;
const STATUS_WORD = /^[A-Z_]{2,24}$/;

/** Read the place out of an address's query. Anything it doesn't know is the fresh sheet's value — an old or a
 *  mistyped link opens on Today, never on a blank panel. */
export function readCrmPlace(search: string): CrmPlace {
  const p = new URLSearchParams(search);
  const tab = p.get("tab");
  const q = p.get("q");
  const cb = (p.get("cb") ?? "").split(",").filter((s) => STATUS_WORD.test(s));
  return {
    tab: (CRM_TABS as readonly string[]).includes(tab ?? "") ? (tab as CrmTab) : "today",
    cb: Array.from(new Set(cb)).slice(0, 12),
    q: q === "DUE" || q === "SCHEDULED" ? q : "ALL",
  };
}

/** The query that says this place: only what differs from a fresh sheet is written, and every other parameter the
 *  address carries is left as it is. */
export function crmPlaceSearch(search: string, place: CrmPlace): string {
  const p = new URLSearchParams(search);
  PLACE_PARAMS.forEach((k) => p.delete(k));
  if (place.tab !== "today") p.set("tab", place.tab);
  if (place.cb.length) p.set("cb", place.cb.join(","));
  if (place.q !== "ALL") p.set("q", place.q);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** The phone CRM names three tabs differently (Book, Rules, and its Win back key). One address serves both editions,
 *  so it always carries the desk's names. */
const PHONE_KEY: Record<CrmTab, string> = { today: "today", customers: "book", office: "office", winback: "back", overview: "overview", workflows: "rules", queue: "queue" };
export function phoneTabOf(tab: CrmTab): string {
  return PHONE_KEY[tab];
}
export function deskTabOf(phoneKey: string): CrmTab {
  return CRM_TABS.find((t) => PHONE_KEY[t] === phoneKey) ?? "today";
}

// ── Overview: "What needs you" ───────────────────────────────────────────────

export interface OverviewCounts {
  /** Follow-ups whose time has come. */
  due: number;
  /** Leads not yet won or lost. */
  active: number;
  /** Client threads waiting for the company's answer (the Inbox's "Needs answer"). Null = no Inbox on this plan. */
  needsAnswer: number | null;
  /** Team chats THIS person is in — what Messages shows them. */
  teamChats: number;
}

export interface OverviewRow {
  key: "queue" | "leads" | "inbox" | "chats" | "rules";
  tone: "danger" | "accent" | "";
  icon: string;
  title: string;
  hint: string;
  /** A tab of this sheet… */
  go: CrmTab | null;
  /** …or another page. */
  nav: string | null;
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The Inbox page's own filter key for "Needs answer" (lib/inbox/shared INBOX_FILTERS). */
export const INBOX_NEEDS_ANSWER = "/dashboard/inbox?f=needs";
export const LEADS_BOARD = "/dashboard/leads?view=board";

/**
 * The shortcut rows, in order. `board` = this edition's Leads page has the stage board to open (the desk; the phone
 * folds its views into one strip and opens on its list).
 */
export function overviewRows(c: OverviewCounts, opts: { board: boolean } = { board: true }): OverviewRow[] {
  const rows: OverviewRow[] = [];
  if (c.due > 0) rows.push({ key: "queue", tone: "danger", icon: "i-cal", title: `${n(c.due, "follow-up")} overdue`, hint: "Run or mark done in the queue", go: "queue", nav: null });
  if (c.active > 0) {
    rows.push({
      key: "leads",
      tone: "accent",
      icon: "i-target",
      title: `${n(c.active, "lead")} still in motion`,
      hint: opts.board ? "Move them along on the Leads board" : "Open your leads and move them along",
      go: null,
      nav: opts.board ? LEADS_BOARD : "/dashboard/leads",
    });
  }
  if (c.needsAnswer !== null && c.needsAnswer > 0) {
    rows.push({ key: "inbox", tone: "accent", icon: "i-msg", title: `${n(c.needsAnswer, "client")} waiting for an answer`, hint: "Open the client Inbox on Needs answer", go: null, nav: INBOX_NEEDS_ANSWER });
  }
  if (c.teamChats > 0) rows.push({ key: "chats", tone: "", icon: "i-msg", title: n(c.teamChats, "team chat"), hint: "Open Messages — your crew and office chats", go: null, nav: "/dashboard/messages" });
  rows.push({ key: "rules", tone: "", icon: "i-chart", title: "Quote → close optimization", hint: "Tighten your follow-up workflow rules", go: "workflows", nav: null });
  return rows;
}

/** The fourth figure on Overview, where "Shared inbox" used to show the company's team chats: clients waiting for an
 *  answer where the plan has the Inbox, the person's own team chats where it doesn't. */
export function talkTile(c: Pick<OverviewCounts, "needsAnswer" | "teamChats">): { label: string; value: number } {
  return c.needsAnswer !== null ? { label: "Clients to answer", value: c.needsAnswer } : { label: "Team chats", value: c.teamChats };
}

// ── Today: the cards behind "N can't wait" (WORK-020) ─────────────────────────

// The top line said "9 things to check · 3 can't wait" as plain text, and on a big screen all three were below the
// first screen. The count is a button now: one press shows the cards it counts — the cards themselves, under their
// own groups, with their reason, their action and their record links. The choice rides in the address (`?urgent=1`)
// like the tab, so opening an invoice from a card and pressing Back returns to the same short list; a fresh CRM
// shows everything.
const URGENT_PARAM = "urgent";
export function readUrgentOnly(search: string): boolean {
  return new URLSearchParams(search).get(URGENT_PARAM) === "1";
}
export function urgentSearch(search: string, on: boolean): string {
  const p = new URLSearchParams(search);
  if (on) p.set(URGENT_PARAM, "1");
  else p.delete(URGENT_PARAM);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** A Today card as the count sees it. */
export interface UrgencyCard {
  key: string;
  tone: string;
}

/** How many cards can't wait and are still open — the number the top line says. */
export function urgentOpen(cards: UrgencyCard[], done: ReadonlySet<string>): number {
  return cards.filter((c) => c.tone === "danger" && !done.has(c.key)).length;
}

/** The cards shown while "can't wait" is the only thing asked for: every card of that kind, ticked or not — ticking
 *  one must not make it jump away under the finger, and opening one never changes its tick. */
export function urgentOnly<T extends UrgencyCard>(cards: T[]): T[] {
  return cards.filter((c) => c.tone === "danger");
}
