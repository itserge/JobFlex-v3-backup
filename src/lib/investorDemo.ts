import "server-only";
// THE LIVE PLATFORM FOR THE INVESTOR LINK'S READERS (owner, 2026-12-10: "add to the investors link, when they open
// it, the option with the link to go and look at the platform with no password — it just opens the platform with all
// the tools that we have … just to navigate and see what the platform is about"; chose "Look only").
//
// WHAT A READER GETS. Behind the link's own door (the link live, the reader introduced and — with approvals on —
// approved: app/(portal)/investors/[token]/reader), one more page, "Live platform", with one button. It signs the
// browser in — no password — as the GUEST of the demo company, and the app opens: every page, every tool, the demo
// company's made-up book. The session is look-only (lib/demoLock): nothing is saved, sent or charged.
//
// THE DEMO COMPANY is the one the ad-shoot seed filled with fictional data (scripts/demo/seed-joe.ts; its record is
// the SyncState row `demoSeed:<orgId>`): on the top plan by hand, out of the statistics, its client texts and
// reminders off. Nobody's real customer is in it. THE GUEST is an account of its own with no password to sign in
// with, a seat in that company and nowhere else, and an address of the QA domain — so the company also stays out of
// every count by the rule QA accounts already have (lib/qaOrg), whatever becomes of the hidden list.
//
// THE DOOR IS A SWITCH on Admin → Investors, off until an admin opens it. Opening it the first time makes the guest
// and its seat; closing it ends every visit at its next request (requireUser asks holdDemoOpen each time), and so
// does closing the link the reader came through. A visit lasts DEMO_VISIT_MS; the link opens another.
//
// Kept as ONE SyncState row (`investorDemo`) — no table, no column, nothing to run on production by hand.
import { redirect } from "next/navigation";
import type { Route } from "next";
import { db } from "@/lib/db";
import { investorLinkOpen, readInvestorSettings } from "@/lib/investors";
import { visitorForLink } from "@/lib/investorVisitors";
import { mayRead } from "@/lib/investorGate";
import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/tokens";
import { DEMO_GUEST_EMAIL, DEMO_GUEST_NAME, DEMO_GUEST_ROLE, DEMO_OFF, INVESTOR_DEMO_KEY, cleanDemo, demoBackToken, demoByAdmin, demoOverPath, demoVisitState, type InvestorDemo } from "@/lib/investorDemoShared";

/** The ad-shoot seed's own record: the company it filled is the demo company. */
const SEED_PREFIX = "demoSeed:";

export async function readInvestorDemo(): Promise<InvestorDemo> {
  try {
    const row = await db.syncState.findUnique({ where: { key: INVESTOR_DEMO_KEY }, select: { cursor: true } });
    return row?.cursor ? cleanDemo(JSON.parse(row.cursor)) : DEMO_OFF;
  } catch {
    // Unreadable = closed: a door that cannot be read is not opened.
    return DEMO_OFF;
  }
}

export interface DemoCompany {
  id: string;
  name: string;
  clients: number;
  proposals: number;
  jobs: number;
}

/** The companies the demo seed filled and that still exist — there should be exactly one. */
export async function demoCompanies(): Promise<DemoCompany[]> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: SEED_PREFIX } }, select: { key: true }, take: 20 });
  const ids = rows.map((r) => r.key.slice(SEED_PREFIX.length)).filter(Boolean);
  if (!ids.length) return [];
  const orgs = await db.organization.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  return Promise.all(
    orgs.map(async (o) => {
      const [clients, proposals, jobs] = await Promise.all([
        db.client.count({ where: { organizationId: o.id } }),
        db.proposal.count({ where: { organizationId: o.id } }),
        db.job.count({ where: { organizationId: o.id } }),
      ]);
      return { id: o.id, name: o.name, clients, proposals, jobs };
    }),
  );
}

/** The door, as Admin → Investors shows it. */
export interface InvestorDemoView {
  on: boolean;
  at: string | null;
  by: string | null;
  /** The company readers look at, or why there is none to open. */
  company: Omit<DemoCompany, "id"> | null;
  problem: string | null;
}

export async function investorDemoView(): Promise<InvestorDemoView> {
  const [demo, companies] = await Promise.all([readInvestorDemo(), demoCompanies().catch(() => [] as DemoCompany[])]);
  const kept = demo.orgId ? companies.find((c) => c.id === demo.orgId) : undefined;
  const one = kept ?? (companies.length === 1 ? companies[0] : undefined);
  const problem = one
    ? null
    : companies.length === 0
      ? "There is no demo company on this site yet: the made-up company the ad shoots use has to be filled first."
      : "More than one demo company is on this site, so it is not clear which one readers should see.";
  return { on: demo.on && !!kept, at: demo.at, by: demo.by, company: one ? { name: one.name, clients: one.clients, proposals: one.proposals, jobs: one.jobs } : null, problem };
}

/** Open or close the door. Opening it makes the guest and its seat in the demo company when they are not there. */
export async function setInvestorDemo(on: boolean, by: string | null): Promise<InvestorDemoView> {
  const now = new Date().toISOString();
  const before = await readInvestorDemo();
  if (!on) {
    await writeDemo({ ...before, on: false, at: now, by });
    return investorDemoView();
  }
  const { company, guest } = await ensureGuest(before);
  await writeDemo({ on: true, orgId: company.id, userId: guest.id, at: now, by });
  return investorDemoView();
}

/** The demo company and its guest, made when they are not there: the guest's own account — no password, never an
 *  admin — with one seat, in the demo company. */
async function ensureGuest(before: InvestorDemo): Promise<{ company: DemoCompany; guest: { id: string } }> {
  const companies = await demoCompanies();
  const company = (before.orgId ? companies.find((c) => c.id === before.orgId) : undefined) ?? (companies.length === 1 ? companies[0] : undefined);
  if (!company) throw new Error(companies.length ? "More than one demo company is on this site." : "There is no demo company on this site yet.");
  const guest = await db.user.upsert({
    where: { email: DEMO_GUEST_EMAIL },
    create: { email: DEMO_GUEST_EMAIL, name: DEMO_GUEST_NAME, emailVerified: new Date(), activeOrgId: company.id },
    update: { name: DEMO_GUEST_NAME, activeOrgId: company.id, hashedPassword: null, isPlatformAdmin: false },
    select: { id: true },
  });
  await db.membership.upsert({
    where: { userId_organizationId: { userId: guest.id, organizationId: company.id } },
    create: { userId: guest.id, organizationId: company.id, role: DEMO_GUEST_ROLE },
    update: { role: DEMO_GUEST_ROLE },
  });
  await db.membership.deleteMany({ where: { userId: guest.id, organizationId: { not: company.id } } });
  return { company, guest };
}

// ── an admin's own look (owner, 2026-12-10: "make in admin investors a link to see the platform live as well") ──
//
// Admin → Investors opens the demo for the admin with no investor link: the guest is made if it is not there (the
// door to readers stays as it is), and a ticket is minted that the guest's sign-in (lib/auth) redeems — once, within
// two minutes, kept hashed in the key→string store like the sign-up's ticket (lib/signinTicket).

const TICKET_TTL_MS = 2 * 60_000;
const ticketKey = (raw: string) => `demo-ticket:${hashToken(raw)}`;

/** For an admin's request only (the caller checks): the guest in place, and a ticket to sign in as it. */
export async function openDemoForAdmin(): Promise<string> {
  const before = await readInvestorDemo();
  const { company, guest } = await ensureGuest(before);
  if (before.orgId !== company.id || before.userId !== guest.id) await writeDemo({ ...before, orgId: company.id, userId: guest.id });
  const raw = randomBytes(32).toString("base64url");
  await db.syncState.create({ data: { key: ticketKey(raw), cursor: JSON.stringify({ exp: Date.now() + TICKET_TTL_MS }) } });
  return raw;
}

/** The guest, for a ticket an admin's request minted — or null. The ticket is spent by its first presentation. */
export async function guestForAdminTicket(raw: string): Promise<{ id: string; email: string; name: string | null } | null> {
  if (typeof raw !== "string" || raw.length < 32 || raw.length > 128) return null;
  const key = ticketKey(raw);
  const row = await db.syncState.findUnique({ where: { key } }).catch(() => null);
  if (!row) return null;
  await db.syncState.delete({ where: { key } }).catch(() => {});
  try {
    const rec = JSON.parse(row.cursor) as { exp?: number };
    if (typeof rec.exp !== "number" || Date.now() > rec.exp) return null;
  } catch {
    return null;
  }
  const demo = await readInvestorDemo();
  return demo.userId && demo.orgId ? theGuest(demo.userId, demo.orgId) : null;
}

/** The guest the door knows, and nothing more than a guest: one seat, in the demo company, no admin flag. */
async function theGuest(userId: string, orgId: string): Promise<{ id: string; email: string; name: string | null } | null> {
  const guest = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, isPlatformAdmin: true, memberships: { select: { organizationId: true } } },
  });
  if (!guest || guest.isPlatformAdmin || guest.email !== DEMO_GUEST_EMAIL) return null;
  if (guest.memberships.length !== 1 || guest.memberships[0].organizationId !== orgId) return null;
  return { id: guest.id, email: guest.email, name: guest.name };
}

async function writeDemo(demo: InvestorDemo): Promise<void> {
  const cursor = JSON.stringify(demo);
  await db.syncState.upsert({ where: { key: INVESTOR_DEMO_KEY }, create: { key: INVESTOR_DEMO_KEY, cursor }, update: { cursor } });
}

/** True when the link's readers may open the live platform (the door open, its company and guest in place). */
export async function investorDemoOpen(): Promise<boolean> {
  return (await readInvestorDemo()).on;
}

/**
 * THE SIGN-IN'S OWN CHECK (lib/auth, provider "investor-guest"): the guest, for a browser that is through this link's
 * door — or null. Everything the link's pages ask is asked again here, on the server, from the request's own cookie:
 * the link live, the door open, this reader introduced and (with approvals on) approved.
 */
export async function guestForInvestorLink(token: string): Promise<{ id: string; email: string; name: string | null } | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token) || !(await investorLinkOpen(token))) return null;
  const demo = await readInvestorDemo();
  if (!demo.on || !demo.userId || !demo.orgId) return null;
  const [visitor, settings] = await Promise.all([visitorForLink(token), readInvestorSettings()]);
  if (!visitor || !mayRead(visitor, settings.approveReaders)) return null;
  return theGuest(demo.userId, demo.orgId);
}

/**
 * Asked by requireUser on every request of a guest's session: is the visit still open? A door shut, a link closed or
 * hours that are up send the browser back to the link's platform page, which says why.
 */
export async function holdDemoOpen(user: { id: string; until: number | null | undefined; back: string | null | undefined }): Promise<void> {
  const token = demoBackToken(user.back);
  const [demo, linkOpen] = await Promise.all([readInvestorDemo(), token ? investorLinkOpen(token).catch(() => false) : Promise.resolve(false)]);
  const state = demoVisitState({ demo, userId: user.id, until: user.until, linkOpen, now: Date.now(), admin: demoByAdmin(user.back) });
  if (state !== "open") redirect(demoOverPath(user.back, state) as Route);
}
