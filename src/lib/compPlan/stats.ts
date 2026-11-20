// THE COMPLIMENTARY PLAN AND THE STATISTICS (owner, 2026-11-19: "Do not count a complimentary accounts into the
// statistic. And into the investors link. It should be separate totally. Only we will add and count when somebody
// sign up for any paid tools. And then you add to statistic and to cost per customer.")
//
// THE RULE, in one place:
//   · a company on the complimentary plan that has bought nothing is in NO statistic — not a sign-up, not a trial, not
//     a user of the app, not on the investors' pages. It is counted on its own (./numbers; Admin → Trials);
//   · the day it starts a paid plan it becomes a sign-up OF THAT DAY — a trial that began then, a customer when it
//     pays — not of the day it took the free plan weeks before. Every date a statistic keeps for it is that moment
//     (the mark's `paidAt`, written once by ./server markCompPaidStart).
//
// HOW A STATISTIC FOLLOWS IT:
//   · lib/statsHidden `countedOrgs()` already leaves the complimentary-only companies out (in the query itself — a
//     list of their ids would grow with the giveaway);
//   · a statistic that reads the sign-ups OF A PERIOD asks `signupsBetween()` instead of filtering on createdAt, and
//     dates each row with `signupAt()`;
//   · a statistic over activity rows (page views, events, estimates) leaves the companies' ids out — `compOnlyIds()`
//     here, or ./server compOnlyOrgIds (the page-view and estimate tables have no link to ask the row through).
import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { COMP_ONLY_ORG } from "./shared";
import { compOnlyOrgIds, readCompRecords } from "./server";

/**
 * The complimentary companies that bought a plan since, and the moment each did — the day the statistics count it
 * from. One read a request (the marks). Never throws: unreadable = nobody moved (each is then dated as it was made).
 */
export const compCountedFrom = cache(async (): Promise<Map<string, Date>> => {
  const out = new Map<string, Date>();
  try {
    for (const [orgId, rec] of await readCompRecords()) if (rec.paidAt) out.set(orgId, new Date(rec.paidAt));
  } catch (err) {
    console.warn("[comp-plan] paid starts not read:", err);
  }
  return out;
});

/** The complimentary-only companies' ids, once a request — for a statistic that sorts rows it already holds. */
export const compOnlyIds = cache(async (): Promise<Set<string>> => new Set(await compOnlyOrgIds()));

/** The day a statistic gives an account: the day it was made — for a complimentary company that bought a plan, the
 *  moment it bought it. */
export function signupAt(countedFrom: ReadonlyMap<string, Date>, org: { id: string; createdAt: Date }): Date {
  return countedFrom.get(org.id) ?? org.createdAt;
}

/**
 * THE SIGN-UPS OF A PERIOD, as the statistics date them (Prisma `where` for Organization): the accounts made in it —
 * hidden, deleted and complimentary-only ones out — with a complimentary company that bought a plan placed on the day
 * it bought it: in, when that day is inside the period; out of the period it was made in.
 */
export function signupsBetween(hidden: readonly string[], countedFrom: ReadonlyMap<string, Date>, from: Date, to?: Date | null): Prisma.OrganizationWhereInput {
  const skip = new Set(hidden);
  const moved = [...countedFrom.keys()];
  const here = moved.filter((id) => {
    const at = (countedFrom.get(id) as Date).getTime();
    return !skip.has(id) && at >= from.getTime() && (!to || at < to.getTime());
  });
  const out = [...new Set([...hidden, ...moved])];
  const made: Prisma.OrganizationWhereInput = { createdAt: { gte: from, ...(to ? { lt: to } : {}) }, ...(out.length ? { id: { notIn: out } } : {}) };
  return { deletedAt: null, NOT: COMP_ONLY_ORG, OR: here.length ? [made, { id: { in: here } }] : [made] };
}
