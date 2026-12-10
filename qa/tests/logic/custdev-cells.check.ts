// CUSTOMER DEVELOPMENT · A FIGURE AND ITS COMPANIES (owner, 2026-12-09, lib/custDev/model cellPick): every figure of
// the segment tables is counted by the same rule the drawer lists its companies by, so the number in a cell always
// equals the rows behind it — for a count the companies listed, for a rate the yes-marks of the whole base. Plus the
// address of a figure, the companies the page hands over (cellBits / the drawer's cellIds), and the drawer's rules:
// how a company left, a quiet payer, the days folded.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/custdev-cells.check.ts
import { CELL_KEYS, DAY, cellBits, cellCount, cellMembers, overallRow, segmentsBy, type CellKey, type OrgFact, type SegmentRow } from "../../../src/lib/custDev/model";
import { foldDay, isQuiet, leftHow, leftWhen, monthsPaid, timelineDays, toolSplit, type CompanyRow } from "../../../src/lib/custDev/companies";
import { cellIds, cellParam, parseCellParam } from "../../../src/components/v3/admin-custdev/custdev-cell-param";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
};

const NOW = Date.UTC(2026, 11, 9, 18);
let n = 0;
const TRADES = ["Roofing", "HVAC", "Fencing", "Decking", "Not given"];
const STATUSES = [undefined, "ACTIVE", "TRIALING", "CANCELED", "TRIAL_ENDED", "PAST_DUE", "FREE", "EXPIRED"];
/** A made-up company, its facts spread over every case the rule tells apart. */
function org(seed: number): OrgFact {
  n += 1;
  const r = (k: number) => Math.abs(Math.sin(seed * 9301 + k * 49297)) % 1;
  const createdAt = NOW - Math.floor(r(1) * 120) * DAY - Math.floor(r(2) * DAY);
  const status = STATUSES[Math.floor(r(3) * STATUSES.length)];
  const trialEndsAt = r(4) < 0.85 ? createdAt + 7 * DAY : null;
  const canceled = status === "CANCELED" || status === "TRIAL_ENDED" || (status === "PAST_DUE" && r(5) < 0.5) ? createdAt + Math.floor(r(6) * 90) * DAY : null;
  return {
    id: `c${n}`,
    name: `Company ${n}`,
    createdAt,
    trade: TRADES[Math.floor(r(7) * TRADES.length)],
    region: null,
    channel: r(8) < 0.5 ? "Facebook" : "Untagged",
    fromAd: r(8) < 0.5,
    contact: { name: null, email: null, phone: null },
    sub: status === undefined ? null : { status, plan: "professional", trialEndsAt: status === "TRIALING" ? NOW + Math.floor(r(9) * 6 - 2) * DAY : trialEndsAt, canceledAt: canceled, startedAt: createdAt },
    firstValueAt: r(10) < 0.6 ? createdAt + Math.floor(r(11) * 20 * DAY) : null,
    proposals: Math.floor(r(12) * 4),
    sent: r(13) < 0.4 ? Math.floor(r(14) * 3) : 0,
    accepted: 0,
    estimates: 0,
    activeDays: 0,
    lastSeenAt: null,
  };
}
const orgs = Array.from({ length: 400 }, (_, i) => org(i + 1));

console.log("── every figure = the companies behind it");
const figureOf = (row: SegmentRow, cell: CellKey): { n: number; of: number | null } => {
  switch (cell) {
    case "signups":
      return { n: row.signups, of: null };
    case "activation":
      return { n: row.activation.n, of: row.activation.of };
    case "sentProposal":
      return { n: row.sentProposal.n, of: row.sentProposal.of };
    case "trialToPaid":
      return { n: row.trialToPaid.n, of: row.trialToPaid.of };
    case "payingNow":
      return { n: row.payingNow, of: null };
    case "left":
      return { n: row.left, of: null };
    case "firstValue":
      return { n: -1, of: null };
  }
};
const rows = [...segmentsBy(orgs, NOW, (o) => o.trade), overallRow(orgs, NOW)];
let compared = 0;
for (const row of rows) {
  const list = row.key === "All" ? orgs : orgs.filter((o) => o.trade === row.key);
  // What the page hands the drawer (every company's bits) and what the drawer lists from them (cellIds).
  const handed = orgs.map((o) => ({ id: o.id, trade: o.trade, channel: o.channel, ...cellBits(o, NOW) }));
  for (const cell of CELL_KEYS) {
    const members = cellMembers(list, NOW, cell);
    const c = cellCount(members);
    const fromBits = cellIds(handed, row.key === "All" ? { dim: "all", seg: "All accounts", cell } : { dim: "trade", seg: row.key, cell });
    const hitsFromBits = fromBits.filter((b) => b.hit).length;
    const f = figureOf(row, cell);
    const listed = f.of === null ? c.n : c.of;
    if (cell === "firstValue") {
      // The median is over the companies that made something: those are the yes-marks.
      const hrs = members.filter((m) => m.hit).map((m) => ((m.org.firstValueAt as number) - m.org.createdAt) / 3_600_000).sort((a, b) => a - b);
      const mid = hrs.length ? (hrs.length % 2 ? hrs[(hrs.length - 1) / 2] : (hrs[hrs.length / 2 - 1] + hrs[hrs.length / 2]) / 2) : null;
      check(`${row.key} · To first estimate: the median is of the ${c.n} yes-marks`, mid === row.hoursToFirstValue && fromBits.length === members.length && hitsFromBits === c.n, `${mid} vs ${row.hoursToFirstValue}`);
    } else {
      const ok = c.n === f.n && (f.of === null || c.of === f.of) && fromBits.length === members.length && hitsFromBits === c.n && (f.of !== null || members.every((m) => m.hit));
      check(`${row.key} · ${cell}: figure ${f.of === null ? f.n : `${f.n} of ${f.of}`} = ${listed} rows listed`, ok, `members ${members.length}, hits ${c.n}, bits ${fromBits.length}/${hitsFromBits}`);
    }
    compared++;
  }
}
check("every trade and every column compared", compared === rows.length * CELL_KEYS.length && rows.length >= 4);
const roofing = rows.find((r) => r.key === "Roofing") as SegmentRow;
check("a rate lists its whole base (Week-1 use: of N → N rows)", cellMembers(orgs.filter((o) => o.trade === "Roofing"), NOW, "activation").length === roofing.activation.of);

console.log("── the address of a figure");
check("written and read back", JSON.stringify(parseCellParam(cellParam({ dim: "trade", seg: "Roofing", cell: "payingNow" }))) === JSON.stringify({ dim: "trade", seg: "Roofing", cell: "payingNow" }));
check("a column that is not one is refused", parseCellParam("trade~Roofing~mrr") === null && parseCellParam("x~Roofing~left") === null && parseCellParam(undefined) === null);
check("All accounts", parseCellParam("all~All accounts~left")?.dim === "all");

console.log("── how a company left, and who has gone quiet");
const base: CompanyRow = {
  id: "x", name: "X", owner: null, createdAt: NOW - 90 * DAY, status: "CANCELED", plan: null, monthlyCents: null,
  source: { label: "Untagged", fromAd: false, campaign: null, landing: null }, lastSeenAt: null, activeDays: 0, proposals: 0, sent: 0, accepted: 0,
  clients: 0, leads: 0, projects: 0, estimates: {}, first: null, firstSentAt: null, trialEndsAt: NOW - 83 * DAY, canceledAt: null, everPaid: false,
  paid: null, last30: { activeDays: 0, sent: 0, accepted: 0, invoicesPaid: 0, invoicesPaidCents: 0 }, failed: null, cancel: null, cameBack: null,
};
check("cancelled before the trial's end = during the trial", leftWhen({ ...base, canceledAt: NOW - 86 * DAY }, false) === "trial");
check("never paid, trial over = right after the trial", leftWhen({ ...base, canceledAt: NOW - 80 * DAY }, false) === "after-trial");
check("paid once = after paying, months from the bills", leftWhen(base, true) === "after-paying" && monthsPaid({ ...base, paid: { firstAt: 0, bills: 3, cents: 300, refundedCents: 0 } }, NOW) === 3);
check("months without bills: trial end → cancellation", monthsPaid({ ...base, canceledAt: NOW - 23 * DAY }, NOW) === 2);
check("the cancel questions win; a JobFlex admin is said", leftHow({ ...base, cancel: { at: 0, branch: "Didn't have time", summary: "", text: null, emailMe: false, byAdmin: false } }) === "cancel-tree" && leftHow({ ...base, cancel: { at: 0, branch: "", summary: "", text: null, emailMe: false, byAdmin: true } }) === "admin");
check("past due with no failure on record still reads as a failed payment", leftHow({ ...base, status: "PAST_DUE" }) === "failed-payment");
check("a failed payment not recovered", leftHow({ ...base, failed: { count: 2, lastAt: 0, code: "insufficient_funds", recovered: false, atTrialEnd: true } }) === "failed-payment" && leftHow({ ...base, failed: { count: 1, lastAt: 0, code: null, recovered: true, atTrialEnd: false } }) === "ended");
check("quiet: 14+ days, or never signed in", isQuiet({ lastSeenAt: NOW - 14 * DAY }, NOW) && isQuiet({ lastSeenAt: null }, NOW) && !isQuiet({ lastSeenAt: NOW - 13 * DAY }, NOW));
check("estimates by tool, the most first", toolSplit({ roof: 1, deck: 5, smart: 2 }) === "5 deck · 2 Smart Proposal · 1 roof");

console.log("── one company's days");
const folded = foldDay([
  { at: 3, kind: "client", text: "Client added", tone: "bp" },
  { at: 1, kind: "client", text: "Client added", tone: "bp" },
  { at: 2, kind: "sent", text: "Proposal sent · $10", tone: "bp" },
  { at: 4, kind: "sent", text: "Proposal sent · $10", tone: "bp" },
]);
check("same-kind records of a day fold into one line; sends stay one each", folded.length === 3 && folded[0].n === 2 && folded.filter((x) => x.kind === "sent").length === 2);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const days = timelineDays([{ at: NOW + DAY, kind: "seen", text: "a", tone: "mute" }, { at: NOW, kind: "signup", text: "b", tone: "ok" }], NOW, dayOf);
check("days run from the sign-up, numbered from 1", days.length === 2 && days[0].nth === 1 && days[1].nth === 2 && days[0].items[0].kind === "signup");

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
