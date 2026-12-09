import "server-only";
// THE BUSINESS IN ONE BREATH, FOR THE OPERATOR (owner, 2026-12-08: "teach him how to give user quick overview of his
// business, make him talk smart") — businessOverviewShared has the why and the shape. This file only gathers: the
// CRM's own sheet (lib/crm/briefServer, scoped by role exactly as the dashboard scopes it), this week's pulse, the
// Financials' 30 days, the inbox and the follow-ups waiting, and the desk's calls today — read together, so the
// whole answer costs one look-up. The office sees the money; a sales rep or an estimator gets their own Today line
// and what waits on them, and no company figure.
import { z } from "zod";
import { db } from "@/lib/db";
import type { ReadTool } from "@/lib/assistant/tools";
import { dayOf, dayRange, nowWords } from "@/lib/assistant/shared";
import { ownProposalsOnly, roleAllows } from "@/lib/assistant/roles";
import { businessOverview as overviewOf, OVERVIEW_HOW } from "@/lib/assistant/businessOverviewShared";
import { readCrmBrief } from "@/lib/crm/briefServer";
import { getFinancialsRollup } from "@/actions/financials";
import { readPulse } from "@/lib/pulse/server";
import { pulseLine } from "@/lib/pulse/shared";
import { readWaitingFollowUps } from "@/lib/followUps/server";

const businessOverview: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "business_overview",
  need: "today",
  card: {
    label: "Business overview",
    purpose: "The whole business in one look: money collected and owed and which way it is moving, what is out for a decision, what is happening right now, the one thing to do first, and what waits on you.",
    when: `'How's my business', 'give me a quick overview', 'where do we stand', 'how's the company doing', 'give me the rundown', 'brief me': business_overview. ${OVERVIEW_HOW} One day's to-do list is today; one period's detail (win rate, reply speed) is company_pulse.`,
    objects: ["money", "proposal", "lead", "job", "calendar"],
    effect: "read",
    group: "lookups",
    version: 1,
    since: "2026-12-08",
    samples: [
      { say: "give me a quick overview of my business", args: {} },
      { say: "how's the business doing?", args: {} },
    ],
  },
  description:
    "The business overview, from the CRM's own sheet: the opening sentence written from the numbers (collected this month and how it moved, still owed and overdue, out for a decision), what is happening right now (crews, visits, money in today), every headline number with its change against the period before, what got better and what slipped, the ONE thing to do first and what else is open (worst first), what waits on this person (conversations to answer, follow-ups to approve), this week in a sentence, the last 30 days' collected / expenses / profit, the next 7 days on the calendar, and the AI desk's calls today. Money and company-wide figures are the office's: other roles get their own list.",
  params: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  async run({ actor, now }) {
    const org = actor.organizationId;
    const tz = actor.timezone;
    const office = roleAllows(actor.role, "money.read");
    const clients = roleAllows(actor.role, "clients.read");
    const today = dayRange(dayOf(now, tz), tz);
    const [b, pulse, rollup, inboxWaiting, inboxUrgent, held, deskRows] = await Promise.all([
      readCrmBrief({ organizationId: org, userId: actor.userId, role: actor.role, now }),
      office ? readPulse(org, { period: "week", now, tz }).catch(() => null) : null,
      office ? getFinancialsRollup(org).catch(() => null) : null,
      clients ? db.clientThread.count({ where: { organizationId: org, status: "NEEDS_REPLY" } }).catch(() => null) : null,
      clients ? db.clientThread.count({ where: { organizationId: org, urgent: true, status: { not: "CLOSED" } } }).catch(() => null) : null,
      clients ? readWaitingFollowUps(org, { userId: actor.userId, ownOnly: ownProposalsOnly(actor.role) }, 40).catch(() => null) : null,
      office && today ? db.aiPhoneCall.findMany({ where: { organizationId: org, startedAt: { gte: today.from } }, select: { direction: true }, take: 500 }).catch(() => null) : null,
    ]);
    return overviewOf(b, {
      asOf: nowWords(now, tz),
      week: pulse && !pulse.quiet ? pulseLine(pulse) : null,
      last30: rollup ? { collected: rollup.revenue30d, expenses: rollup.expenses30d, profit: rollup.profit30d } : null,
      inbox: inboxWaiting === null ? null : { waiting: inboxWaiting, urgent: inboxUrgent ?? 0 },
      followUps: held ? held.length : null,
      desk: deskRows ? { placed: deskRows.filter((r) => r.direction === "OUTBOUND").length, answered: deskRows.filter((r) => r.direction === "INBOUND").length } : null,
    });
  },
};

export const BUSINESS_OVERVIEW_TOOLS = [businessOverview] as const;
