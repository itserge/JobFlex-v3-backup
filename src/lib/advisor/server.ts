import "server-only";
// BUSINESS ADVISOR · WHAT THE PAGE READS AND KEEPS (2026-11-23, stage 3). The company's focus is the one thing the
// Advisor writes: one SyncState row per company —
//   advisor:focus:<org>     the primary focus, up to two more, and the history of changes (./focus FocusRecord)
// Everything else here is READ from the company's own records, by its id, and counted — never changed. The caller has
// already asked ./access canUseAdvisor; these functions are given the company's id and read nothing outside it.
import { db } from "@/lib/db";
import { parseTradeTypes } from "@/lib/tradeTypes";
import { cleanFocus, type FocusRecord } from "./focus";
import { asOfLabel, dataState, knownFacts, knownTiles, placeOf, ASK_YOU, type DataState, type KnownFact, type KnownRaw } from "./known";
import { WINDOW_LABEL, aging, metrics, type Aging, type Metric, type NumbersRaw, type WindowDays } from "./numbers";
import { readNumbers } from "./numbersServer";
import { readDraft, savedFacts, type SavedFact } from "./profile";
import { draftView, type Draft, type DraftView } from "./understand";

const focusKey = (org: string) => `advisor:focus:${org}`;
const FIELD_ROLES = ["INSTALLER", "WORKER"];
/** A proposal that has left the office: sent, seen, or decided. */
const SENT = ["SENT", "VIEWED", "ACCEPTED", "DECLINED", "PAID"];

export async function readFocus(org: string): Promise<FocusRecord> {
  const row = await db.syncState.findUnique({ where: { key: focusKey(org) }, select: { cursor: true } }).catch(() => null);
  if (!row?.cursor) return cleanFocus(null);
  try {
    return cleanFocus(JSON.parse(row.cursor));
  } catch {
    return cleanFocus(null);
  }
}

export async function writeFocus(org: string, rec: FocusRecord): Promise<void> {
  const cursor = JSON.stringify(cleanFocus(rec));
  await db.syncState.upsert({ where: { key: focusKey(org) }, create: { key: focusKey(org), cursor }, update: { cursor } });
}

/** The company's own records, counted. Null when the company is gone. No amount of money is read here. */
export async function readKnown(org: string, now = new Date()): Promise<KnownRaw | null> {
  const o = await db.organization.findFirst({ where: { id: org, deletedAt: null }, select: { name: true, address: true, timezone: true, tradeTypesJson: true, otherTrade: true, serviceRadiusMiles: true, createdAt: true } });
  if (!o) return null;
  const by = { organizationId: org };
  const [seats, workers, clients, leads, proposals, proposalsSent, proposalsAccepted, jobs, projects, invoices, paymentsReceived] = await Promise.all([
    db.membership.findMany({ where: by, select: { role: true } }),
    db.workerProfile.count({ where: by }),
    db.client.count({ where: { ...by, deletedAt: null } }),
    db.lead.count({ where: by }),
    db.proposal.count({ where: by }),
    db.proposal.count({ where: { ...by, OR: [{ sentAt: { not: null } }, { status: { in: SENT } }] } }),
    db.proposal.count({ where: { ...by, acceptedAt: { not: null } } }),
    db.job.count({ where: by }),
    db.project.count({ where: by }),
    db.invoice.count({ where: by }),
    db.payment.count({ where: { ...by, status: { in: ["PAID", "PARTIAL"] } } }),
  ]);
  const field = seats.filter((m) => FIELD_ROLES.includes(m.role)).length;
  return {
    asOf: now.toISOString(),
    company: { name: o.name, address: o.address, timezone: o.timezone, trades: parseTradeTypes(o.tradeTypesJson), otherTrade: o.otherTrade, serviceRadiusMiles: o.serviceRadiusMiles, createdAt: o.createdAt.toISOString() },
    team: { members: seats.length, office: seats.length - field, field, workers },
    counts: { clients, leads, proposals, proposalsSent, proposalsAccepted, jobs, projects, invoices, paymentsReceived },
  };
}

export type AdvisorView = {
  focus: FocusRecord;
  company: string;
  place: string | null;
  asOf: string;
  /** The same moment, written out on the company's clock (made on the server, so the page never re-formats it). */
  asOfLabel: string;
  state: DataState;
  tiles: { label: string; value: string; note: string }[];
  facts: KnownFact[];
  askYou: string[];
  /** The numbers for one period (./numbers): each a single meaning, with where it comes from and what it leaves out. */
  numbers: { windowDays: WindowDays; windowLabel: string; metrics: Metric[]; aging: Aging };
  /** What the owner told the Advisor and confirmed (its own notes), and what it understood but has not been told to keep. */
  told: SavedFact[];
  draft: DraftView;
};

export function viewOf(focus: FocusRecord, raw: KnownRaw, nums: NumbersRaw, told: SavedFact[], draft: Draft): AdvisorView {
  return { focus, company: raw.company.name, place: placeOf(raw.company.address), asOf: raw.asOf, asOfLabel: asOfLabel(raw), state: dataState(raw), tiles: knownTiles(raw), facts: knownFacts(raw), askYou: [...ASK_YOU], numbers: { windowDays: nums.windowDays, windowLabel: WINDOW_LABEL[nums.windowDays], metrics: metrics(nums), aging: aging(nums) }, told, draft: draftView(draft) };
}

/** Everything the Advisor page shows for a company, or null when the company is gone. */
export async function loadAdvisor(org: string, userId: string, windowDays: WindowDays): Promise<AdvisorView | null> {
  const now = new Date();
  const [focus, raw] = await Promise.all([readFocus(org), readKnown(org, now)]);
  if (!raw) return null;
  const [nums, told, draft] = await Promise.all([readNumbers(org, windowDays, now), savedFacts(org), readDraft(org, userId)]);
  return viewOf(focus, raw, nums, told, draft);
}
