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

/** The investor link a guest came through — its own page, or null for anything that is not one. */
export function demoBackPath(raw: unknown): string | null {
  return typeof raw === "string" && LINK_PATH.test(raw) ? raw : null;
}
/** The link's token, off that path. */
export function demoBackToken(raw: unknown): string | null {
  const path = demoBackPath(raw);
  return path ? path.slice("/investors/".length) : null;
}

export type DemoVisit = "open" | "closed" | "ended";

/** A guest's visit, now: open; closed (the door was shut, the link was closed, or this is not the guest the door
 *  knows); ended (its hours are up — the link opens another). */
export function demoVisitState(v: { demo: InvestorDemo; userId: string; until: number | null | undefined; linkOpen: boolean; now: number }): DemoVisit {
  if (!v.demo.on || v.demo.userId !== v.userId || !v.linkOpen) return "closed";
  if (typeof v.until !== "number" || v.now > v.until) return "ended";
  return "open";
}

/** Where a visit that is over is sent: the link's own platform page, which says why. */
export function demoOverPath(back: unknown, state: Exclude<DemoVisit, "open">): string {
  const path = demoBackPath(back);
  return path ? `${path}/platform?visit=${state}` : "/";
}
