// THE LIVE PLATFORM FOR THE INVESTOR LINK'S READERS — the rules, pure (owner, 2026-12-10; lib/investorDemo reads and
// writes, lib/demoLock keeps a guest look-only). What is kept (one SyncState row, `investorDemo`): whether the door is
// open, the demo company and the guest who stands for every reader. And when a guest's visit is over.

/** The SyncState row. */
export const INVESTOR_DEMO_KEY = "investorDemo";
/** How long one visit lasts: the reader opens the platform again from the link after it. */
export const DEMO_VISIT_MS = 4 * 60 * 60_000;
/** The guest's seat in the demo company: an office seat that opens the tools, and not the owner's. */
export const DEMO_GUEST_ROLE = "MANAGER";
export const DEMO_GUEST_NAME = "Guest";
/** The guest's address: nobody's mailbox, and one of the QA domain (lib/qaEmail — written out, so this file imports
 *  nothing), which keeps the demo company out of every statistic. Any session of this account is look-only. */
export const DEMO_GUEST_EMAIL = "investor-guest@qa.jobflex.test";
/** AN ADMIN'S OWN LOOK (owner, 2026-12-10: "make in admin investors a link to see the platform live as well — there
 *  is no way to look at it, only for those who have links"): Admin → Investors opens the demo for the admin, with no
 *  investor link; this is where that visit goes back to — and how such a visit is told from a reader's. */
export const DEMO_ADMIN_BACK = "/admin/investors";
/** The address that ends a visit and puts the browser's own sign-in back (app/api/demo/leave). */
export const DEMO_LEAVE_PATH = "/api/demo/leave";
/** The provider a reader is signed in through (lib/auth). */
export const DEMO_PROVIDER = "investor-guest";

export interface InvestorDemo {
  /** Readers may open the live platform. */
  on: boolean;
  /** The demo company, and the guest account that looks at it — set the first time the door is opened. */
  orgId: string | null;
  userId: string | null;
  /** When it was last switched, and by whom (an admin's email). */
  at: string | null;
  by: string | null;
}

export const DEMO_OFF: InvestorDemo = { on: false, orgId: null, userId: null, at: null, by: null };

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The row as kept, whatever was stored: open only with a company and a guest to open it with. */
export function cleanDemo(raw: unknown): InvestorDemo {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const orgId = text(r.orgId);
  const userId = text(r.userId);
  return { on: r.on === true && !!orgId && !!userId, orgId, userId, at: text(r.at), by: text(r.by) };
}

const LINK_PATH = /^\/investors\/[A-Za-z0-9_-]{16,64}$/;

/** Where a guest came from and goes back to — an investor link's own page, or Admin → Investors for an admin's own
 *  look — or null for anything else. */
export function demoBackPath(raw: unknown): string | null {
  return typeof raw === "string" && (raw === DEMO_ADMIN_BACK || LINK_PATH.test(raw)) ? raw : null;
}
/** True for an admin's own look: it came from Admin → Investors, not through a link. */
export const demoByAdmin = (back: unknown): boolean => back === DEMO_ADMIN_BACK;
/** The link's token, off that path; null for an admin's own look. */
export function demoBackToken(raw: unknown): string | null {
  return typeof raw === "string" && LINK_PATH.test(raw) ? raw.slice("/investors/".length) : null;
}

export type DemoVisit = "open" | "closed" | "ended";

/** A guest's visit, now: open; closed (the door was shut, the link was closed, or this is not the guest the door
 *  knows); ended (its hours are up — the link opens another). An admin's own look needs no open door and no link —
 *  the admin is the one who opens them — only the guest the door knows, and its hours. */
export function demoVisitState(v: { demo: InvestorDemo; userId: string; until: number | null | undefined; linkOpen: boolean; now: number; admin?: boolean }): DemoVisit {
  if (v.demo.userId !== v.userId) return "closed";
  if (!v.admin && (!v.demo.on || !v.linkOpen)) return "closed";
  if (typeof v.until !== "number" || v.now > v.until) return "ended";
  return "open";
}

/** Where a visit that is over is sent: the link's own platform page, which says why; an admin's own look, to the
 *  address that puts the admin's sign-in back. */
export function demoOverPath(back: unknown, state: Exclude<DemoVisit, "open">): string {
  if (demoByAdmin(back)) return DEMO_LEAVE_PATH;
  const path = demoBackPath(back);
  return path ? `${path}/platform?visit=${state}` : "/";
}
