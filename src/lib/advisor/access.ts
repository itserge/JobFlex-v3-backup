import "server-only";
// BUSINESS ADVISOR · WHO MAY USE IT, AND WHERE THE LOCK IS KEPT (2026-11-23, stage 2; the rule is ./gate `allowed`).
// Three SyncState rows, no table of their own:
//   advisor:enabled   "1" = on; no row = OFF (the kill switch is deleting the row)
//   advisor:testers   the list — person + company pairs, with who added each and when
//   advisor:log       the last hundred changes to the two above
// Everything fails CLOSED: a read that errors, a row that will not parse, a missing id — the answer is "no".
// The menu row, the page, and every server action of the Advisor ask `canUseAdvisor`; nothing else decides.
// The AI Operator's own switch (assistant:open) is another thing entirely and opens nothing here.
import { db } from "@/lib/db";
import { allowed, cleanLog, cleanTesters, pushLog, switchOn, withTester, withoutTester, type AdvisorGate, type AdvisorLogRow, type AdvisorTester } from "./gate";

const ON_KEY = "advisor:enabled";
const TESTERS_KEY = "advisor:testers";
const LOG_KEY = "advisor:log";

async function readJson(key: string): Promise<unknown> {
  const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  if (!row?.cursor) return null;
  try {
    return JSON.parse(row.cursor);
  } catch {
    return null;
  }
}
const writeJson = (key: string, value: unknown) => db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(value) }, update: { cursor: JSON.stringify(value) } });

/** The switch and the list. Any failure reads as off and empty. */
export async function readAdvisorGate(): Promise<AdvisorGate> {
  try {
    const [on, testers] = await Promise.all([db.syncState.findUnique({ where: { key: ON_KEY }, select: { cursor: true } }), readJson(TESTERS_KEY)]);
    return { on: switchOn(on?.cursor), testers: cleanTesters(testers) };
  } catch {
    return { on: false, testers: [] };
  }
}

/** May this person, in this company, use the Business Advisor now? */
export async function canUseAdvisor(user: { id: string } | null | undefined, organizationId: string | null | undefined): Promise<boolean> {
  if (!user?.id || !organizationId) return false;
  return allowed(await readAdvisorGate(), user.id, organizationId);
}

export async function readAdvisorLog(): Promise<AdvisorLogRow[]> {
  return cleanLog(await readJson(LOG_KEY).catch(() => null));
}

/** A line for the Advisor's log from another part of it (the spending limit). */
export const logAdvisorChange = (by: string | null, what: string): Promise<void> => log(by, what);

async function log(by: string | null, what: string): Promise<void> {
  const rows = await readAdvisorLog();
  await writeJson(LOG_KEY, pushLog(rows, { at: new Date().toISOString(), by, what })).catch(() => {});
}

/** On, or off. Off deletes the row, so "no row" and "off" are one state. */
export async function setAdvisorSwitch(on: boolean, by: string | null): Promise<void> {
  if (on) await db.syncState.upsert({ where: { key: ON_KEY }, create: { key: ON_KEY, cursor: "1" }, update: { cursor: "1" } });
  else await db.syncState.deleteMany({ where: { key: ON_KEY } });
  await log(by, on ? "Turned the Advisor ON for the testers" : "Turned the Advisor OFF");
}

export type TesterNamed = AdvisorTester & { name: string; email: string | null; company: string; gone: boolean };

/** The list with the names a person reads. A tester whose account, seat or company is gone is marked, not hidden. */
export async function advisorTestersNamed(testers: AdvisorTester[]): Promise<TesterNamed[]> {
  if (!testers.length) return [];
  const [users, orgs, seats] = await Promise.all([
    db.user.findMany({ where: { id: { in: testers.map((t) => t.userId) } }, select: { id: true, name: true, email: true } }),
    db.organization.findMany({ where: { id: { in: testers.map((t) => t.organizationId) } }, select: { id: true, name: true, deletedAt: true } }),
    db.membership.findMany({ where: { userId: { in: testers.map((t) => t.userId) } }, select: { userId: true, organizationId: true } }),
  ]);
  return testers.map((t) => {
    const u = users.find((x) => x.id === t.userId);
    const o = orgs.find((x) => x.id === t.organizationId);
    const seat = seats.some((m) => m.userId === t.userId && m.organizationId === t.organizationId);
    return { ...t, name: u?.name?.trim() || u?.email || "An account that no longer exists", email: u?.email ?? null, company: o?.name ?? "A company that no longer exists", gone: !u || !o || !!o.deletedAt || !seat };
  });
}

export async function addAdvisorTester(add: { userId: string; organizationId: string }, names: { who: string; company: string }, by: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const testers = cleanTesters(await readJson(TESTERS_KEY).catch(() => null));
  const next = withTester(testers, add, by, new Date().toISOString());
  if (!next.ok) return next;
  await writeJson(TESTERS_KEY, next.testers);
  await log(by, `Added a tester: ${names.who} at ${names.company}`);
  return { ok: true };
}

export async function removeAdvisorTester(userId: string, organizationId: string, by: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const testers = cleanTesters(await readJson(TESTERS_KEY).catch(() => null));
  const next = withoutTester(testers, userId, organizationId);
  if (!next.ok) return next;
  const [named] = await advisorTestersNamed(testers.filter((t) => t.userId === userId && t.organizationId === organizationId)).catch(() => []);
  await writeJson(TESTERS_KEY, next.testers);
  await log(by, `Removed a tester: ${named ? `${named.name} at ${named.company}` : "an account"}`);
  return { ok: true };
}
