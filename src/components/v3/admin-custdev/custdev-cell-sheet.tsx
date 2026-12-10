"use client";

// CUSTOMER DEVELOPMENT · THE COMPANIES BEHIND A FIGURE (owner, 2026-12-09)
//
// A click on any figure of a segment table opens this drawer — on the right of a desk, the whole screen of a phone:
// "<segment> · <column> · N", exactly the companies the figure is counted from (lib/custDev/model cellPick, the
// rule the table counts by; the page hands each company's bits over as `view.cells`). A rate lists its whole base,
// each company marked yes / no. A company opens its days from the sign-up to today, in the same drawer.
// The details are read only on the click (actions/custDevCells) and kept for the visit. Nothing about a contractor's
// own clients is shown — counts and sums only.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import type { CellOrg } from "@/lib/custDev/read";
import { CELL_IS_RATE, CELL_LABEL, pct, rate, type CellKey } from "@/lib/custDev/model";
import {
  LEFT_HOW_WORDS,
  LEFT_WHEN_WORDS,
  QUIET_DAYS,
  isQuiet,
  leftHow,
  leftWhen,
  monthsPaid,
  toolSplit,
  totalEstimates,
  type CompanyRow,
  type CompanyTimeline,
} from "@/lib/custDev/companies";
import { custDevCellCompanies, custDevCompanyTimeline } from "@/actions/custDevCells";
import { Chip, Empty, Sheet, cx, useMdl, type Tone } from "@/components/v3/admin-influencers/admin-ui";
import { dateWords, hours, shortWords } from "./custdev-parts";
import { cellIds, type CellPickState } from "./custdev-cell-param";
import s from "./custdev.module.css";

const DAY = 86_400_000;
const usd = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const ago = (t: number | null, now: number) => {
  if (t === null) return "Never";
  const d = Math.floor((now - t) / DAY);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
};
const STATUS_TONE: Record<string, Tone> = { ACTIVE: "ok", TRIALING: "bp", PAST_DUE: "bad", UNPAID: "bad", CANCELED: "mute", EXPIRED: "mute", TRIAL_ENDED: "mute", FREE: "mute" };
const statusWords = (st: string) => st.toLowerCase().replace(/_/g, " ");

type Sort = "default" | "name" | "signup" | "seen";

export function CellSheet({
  cells,
  pick,
  org,
  onOrg,
  onClose,
}: {
  cells: readonly CellOrg[];
  pick: CellPickState | null;
  org: string | null;
  onOrg: (id: string | null) => void;
  onClose: () => void;
}) {
  const sheet = useMdl();
  const { open, close, isOpen } = sheet;
  // What was read, kept for the visit: a figure's companies by its key, a company's days by its id.
  const [lists, setLists] = useState<Record<string, CompanyRow[]>>({});
  const [daysOf, setDaysOf] = useState<Record<string, CompanyTimeline>>({});
  const [failed, setFailed] = useState<{ key: string; error: string } | null>(null);
  const asked = useRef(new Set<string>());
  // Search and sort belong to the figure they were set on.
  const [tools, setTools] = useState<{ key: string; q: string; sort: Sort }>({ key: "", q: "", sort: "default" });
  // The clock "3 days ago" is drawn from — once per visit of the page.
  const [now] = useState(() => Date.now());

  const members = useMemo(() => (pick ? cellIds(cells, pick) : []), [cells, pick]);
  const hitOf = useMemo(() => new Map(members.map((m) => [m.id, m.hit])), [members]);
  const isRate = pick ? CELL_IS_RATE[pick.cell] : false;
  const count = rate(members.filter((m) => m.hit).length, members.length);
  const pickKey = pick ? `${pick.dim}|${pick.seg}|${pick.cell}` : "";
  const rows = pick ? (lists[pickKey] ?? null) : null;
  const timeline = org ? (daysOf[org] ?? null) : null;
  const error = failed && (failed.key === (org ? `org:${org}` : `cell:${pickKey}`)) ? failed.error : null;
  const q = tools.key === pickKey ? tools.q : "";
  const sort = tools.key === pickKey ? tools.sort : "default";
  const setQ = (v: string) => setTools({ key: pickKey, q: v, sort });
  const setSort = (v: Sort) => setTools({ key: pickKey, q, sort: v });

  // Open with a pick or a company; closing hands the address back to the page.
  useEffect(() => {
    if ((pick || org) && !isOpen) open();
    if (!pick && !org && isOpen) close();
  }, [pick, org, isOpen, open, close]);

  // The list: read once per figure for the visit.
  useEffect(() => {
    if (!pick || asked.current.has(`cell:${pickKey}`)) return;
    asked.current.add(`cell:${pickKey}`);
    void custDevCellCompanies(members.map((m) => m.id)).then((r) => {
      if (!r.ok) {
        asked.current.delete(`cell:${pickKey}`);
        return setFailed({ key: `cell:${pickKey}`, error: r.error });
      }
      // The days in the app are the page's own count (the list does not read every page view again).
      const seen = new Map(cells.map((c) => [c.id, c]));
      const rows = r.rows.map((row) => (row.activeDays === null ? { ...row, activeDays: seen.get(row.id)?.d ?? 0 } : row));
      setLists((all) => ({ ...all, [pickKey]: rows }));
    });
  }, [pick, pickKey, members, cells]);

  // One company's days.
  useEffect(() => {
    if (!org || asked.current.has(`org:${org}`)) return;
    asked.current.add(`org:${org}`);
    void custDevCompanyTimeline(org).then((r) => {
      if (!r.ok) {
        asked.current.delete(`org:${org}`);
        return setFailed({ key: `org:${org}`, error: r.error });
      }
      setDaysOf((all) => ({ ...all, [org]: r.timeline }));
    });
  }, [org]);

  const shown = useMemo(() => {
    if (!rows || !pick) return [];
    const term = q.trim().toLowerCase();
    const list = rows.filter((r) => !term || r.name.toLowerCase().includes(term) || (r.owner?.name ?? "").toLowerCase().includes(term) || (r.owner?.email ?? "").toLowerCase().includes(term));
    const hitFirst = (a: CompanyRow, b: CompanyRow) => Number(hitOf.get(b.id)) - Number(hitOf.get(a.id));
    const by: Record<Sort, (a: CompanyRow, b: CompanyRow) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      signup: (a, b) => b.createdAt - a.createdAt,
      seen: (a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0),
      default:
        pick.cell === "payingNow"
          ? (a, b) => Number(isQuiet(b, now)) - Number(isQuiet(a, now)) || (b.monthlyCents ?? 0) - (a.monthlyCents ?? 0)
          : pick.cell === "left"
            ? (a, b) => (b.canceledAt ?? b.trialEndsAt ?? 0) - (a.canceledAt ?? a.trialEndsAt ?? 0)
            : pick.cell === "firstValue"
              ? (a, b) => hitFirst(a, b) || (a.first ? a.first.at - a.createdAt : Infinity) - (b.first ? b.first.at - b.createdAt : Infinity)
              : isRate
                ? (a, b) => hitFirst(a, b) || b.createdAt - a.createdAt
                : (a, b) => b.createdAt - a.createdAt,
    };
    return [...list].sort(by[sort]);
  }, [rows, pick, q, sort, hitOf, isRate, now]);

  const title = timeline
    ? timeline.company.name
    : pick
      ? `${pick.seg} · ${CELL_LABEL[pick.cell]} · ${isRate ? `${pct(count)} of ${count.of}` : count.n}`
      : "Company";
  const closeAll = useCallback(() => {
    close();
    onClose();
  }, [close, onClose]);

  return (
    <Sheet mdlRef={sheet.ref} title={title} titleId="cdCellT" size="drawer" onClose={closeAll} boxClassName={s.cellBox}>
      <div className={s.cellSheet} data-custdev-cell={pick ? `${pick.seg}|${pick.cell}` : undefined}>
        {error ? <p className={s.err}>{error}</p> : null}
        {org ? (
          <>
            {pick ? (
              <button type="button" className={cx("btn btn-ghost", s.cellBack)} onClick={() => onOrg(null)}>
                ← {pick.seg} · {CELL_LABEL[pick.cell]}
              </button>
            ) : null}
            {timeline ? <Days t={timeline} now={now} /> : error ? null : <p className={s.cellLoading}>Reading the company&apos;s days…</p>}
          </>
        ) : pick ? (
          <>
            <p className={s.cellCount} data-cell-count={isRate ? count.of : count.n}>
              {isRate ? (
                <>
                  <b>{count.n}</b> of <b>{count.of}</b> {pick.cell === "firstValue" ? "made an estimate or proposal" : "counted"} — every company of the {count.of} is listed, marked yes or no.
                </>
              ) : (
                <>
                  <b>{count.n}</b> {count.n === 1 ? "company" : "companies"}
                  {pick.cell === "payingNow" ? ` — no sign-in for ${QUIET_DAYS}+ days first` : ""}.
                </>
              )}
            </p>
            <div className={s.cellTools}>
              <label className={s.cellSearch}>
                <span className={s.mono}>Search</span>
                <input className="mf-in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, owner or email" aria-label="Search by company" />
              </label>
              <label className={s.cellSearch}>
                <span className={s.mono}>Sort</span>
                <select className="mf-in" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort the companies">
                  <option value="default">{pick.cell === "payingNow" ? "At risk first" : pick.cell === "left" ? "Left most recently" : isRate ? "Yes first" : "Newest first"}</option>
                  <option value="name">Name A–Z</option>
                  <option value="signup">Signed up, newest</option>
                  <option value="seen">Last seen, latest</option>
                </select>
              </label>
            </div>
            {rows === null ? (
              error ? null : <p className={s.cellLoading}>Reading {members.length} {members.length === 1 ? "company" : "companies"}…</p>
            ) : shown.length === 0 ? (
              <Empty>{q ? "No company matches." : "No companies behind this figure."}</Empty>
            ) : (
              <ul className={s.cellList} data-cell-rows={rows.length}>
                {shown.map((r) => (
                  <li key={r.id}>
                    <CompanyLine r={r} cell={pick.cell} hit={isRate ? (hitOf.get(r.id) ?? false) : null} now={now} onOpen={() => onOrg(r.id)} />
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </Sheet>
  );
}

/* ── one company in the list ─────────────────────────────────────────────────────────────────────────────────── */

function CompanyLine({ r, cell, hit, now, onOpen }: { r: CompanyRow; cell: CellKey; hit: boolean | null; now: number; onOpen: () => void }) {
  const quiet = cell === "payingNow" && isQuiet(r, now);
  const est = totalEstimates(r.estimates);
  return (
    <button type="button" className={s.cellRow} onClick={onOpen} data-company={r.id} data-hit={hit === null ? undefined : hit ? "yes" : "no"}>
      <span className={s.cellMain}>
        <span className={s.cellName}>
          {hit !== null ? <Chip tone={hit ? "ok" : "mute"}>{hit ? "Yes" : "No"}</Chip> : null}
          {quiet ? <Chip tone="bad">Quiet {r.lastSeenAt ? `${Math.floor((now - r.lastSeenAt) / DAY)}d` : "— never"}</Chip> : null}
          <b>{r.name}</b>
        </span>
        <span className={s.cellSub}>{r.owner ? [r.owner.name, r.owner.email].filter(Boolean).join(" · ") : "No owner"}</span>
      </span>
      <span className={s.cellFact}>
        <span className={s.cellLbl}>Signed up</span>
        {dateWords(r.createdAt)}
        <small>{r.source.fromAd ? `Ad · ${r.source.label}` : r.source.label === "Untagged" ? "Organic / untagged" : r.source.label}{r.source.campaign ? ` · ${r.source.campaign}` : ""}</small>
      </span>
      <span className={s.cellFact}>
        <span className={s.cellLbl}>Plan</span>
        <span className={s.cellPlan}>
          <Chip tone={STATUS_TONE[r.status.toUpperCase()] ?? "mute"}>{statusWords(r.status)}</Chip>
        </span>
        <small>{r.plan ?? "No plan"}{r.monthlyCents ? ` · ${usd(r.monthlyCents)}/mo` : ""}</small>
      </span>
      <span className={s.cellFact}>
        <span className={s.cellLbl}>Last seen</span>
        {ago(r.lastSeenAt, now)}
        <small>{r.activeDays} {r.activeDays === 1 ? "day" : "days"} in the app</small>
      </span>
      <span className={cx(s.cellFact, s.cellWide)}>
        <span className={s.cellLbl}>Activity</span>
        {r.sent} sent · {r.accepted} accepted · {r.clients} clients · {r.projects} projects
        <small>{est ? `${est} estimates: ${toolSplit(r.estimates)}` : "No estimates"}</small>
      </span>
      <CellFacts r={r} cell={cell} hit={hit} now={now} />
    </button>
  );
}

/** What this column is about, for this company. */
function CellFacts({ r, cell, hit, now }: { r: CompanyRow; cell: CellKey; hit: boolean | null; now: number }) {
  const lines: Array<[string, string, Tone?]> = [];
  if (cell === "payingNow") {
    const m = monthsPaid(r, now);
    lines.push(["Paying", `${m === null ? "Months not known" : `${m} ${m === 1 ? "month" : "months"}`} · ${r.paid ? `${usd(r.paid.cents - r.paid.refundedCents)} paid in all` : "no paid bills in Revenue's last saved read"}`]);
    lines.push(["Last 30 days", `${r.last30.activeDays} days in · ${r.last30.sent} sent · ${r.last30.accepted} accepted · ${r.last30.invoicesPaid} client invoices paid${r.last30.invoicesPaidCents ? ` (${usd(r.last30.invoicesPaidCents)})` : ""}`]);
  } else if (cell === "left") {
    const when = leftWhen(r, r.everPaid);
    const m = when === "after-paying" ? monthsPaid(r, now) : null;
    const how = leftHow(r);
    lines.push(["Left", `${LEFT_WHEN_WORDS[when]}${m ? ` · ${m} ${m === 1 ? "month" : "months"}` : ""} · ${r.canceledAt ? dateWords(r.canceledAt) : r.trialEndsAt ? dateWords(r.trialEndsAt) : "—"}`, "bad"]);
    lines.push(["How", `${LEFT_HOW_WORDS[how]}${how === "cancel-tree" && r.cancel ? ` — ${r.cancel.branch}${r.cancel.summary ? `: ${r.cancel.summary}` : ""}` : ""}${how === "failed-payment" ? (r.failed ? ` — ${r.failed.count}× ${r.failed.code ?? "declined"}` : ` — ${statusWords(r.status)}, no failure on record`) : ""}`]);
    if (r.cancel?.text) lines.push(["Their words", `“${r.cancel.text}”`]);
    if (r.cancel && !r.cancel.byAdmin) lines.push(["Follow-up", r.cancel.emailMe ? "Asked to be emailed when it's fixed" : "No follow-up asked (the questions offer email only, no call)"]);
    lines.push(["Paid in all", r.paid ? usd(r.paid.cents - r.paid.refundedCents) : "$0"]);
    lines.push(["Before leaving", `${r.activeDays} ${r.activeDays === 1 ? "day" : "days"} in · ${r.proposals} proposals · ${r.sent} sent · last seen ${r.lastSeenAt ? dateWords(r.lastSeenAt) : "never"}`]);
    lines.push(["Came back", r.cameBack ? `${r.cameBack.name} · ${dateWords(r.cameBack.createdAt)} · ${statusWords(r.cameBack.status)} (${r.cameBack.why})` : "No", r.cameBack ? "ok" : undefined]);
  } else if (cell === "trialToPaid") {
    const paidAt = r.paid?.firstAt ?? null;
    lines.push(["Paid", hit ? `Yes${paidAt ? ` · first payment ${dateWords(paidAt)} · ${Math.round((paidAt - r.createdAt) / DAY)} days after sign-up` : ""}` : "No", hit ? "ok" : undefined]);
  } else if (cell === "activation" || cell === "sentProposal" || cell === "firstValue") {
    lines.push(["First", r.first ? `${r.first.what} · ${dateWords(r.first.at)} · ${hours((r.first.at - r.createdAt) / 3_600_000)} after sign-up` : "Nothing made yet"]);
    if (cell === "sentProposal" || r.firstSentAt) lines.push(["First sent", r.firstSentAt ? `${dateWords(r.firstSentAt)} · ${hours((r.firstSentAt - r.createdAt) / 3_600_000)} after sign-up` : "Never sent"]);
  }
  if (!lines.length) return null;
  return (
    <span className={s.cellMore}>
      {lines.map(([k, v, tone]) => (
        <span key={k} className={s.cellMoreLine} data-tone={tone}>
          <i>{k}</i>
          {v}
        </span>
      ))}
    </span>
  );
}

/* ── one company's days ──────────────────────────────────────────────────────────────────────────────────────── */

function Days({ t, now }: { t: CompanyTimeline; now: number }) {
  const c = t.company;
  return (
    <div className={s.days} data-company-days={c.id}>
      <div className={s.daysHead}>
        <span className={s.cellSub}>{c.owner ? [c.owner.name, c.owner.email].filter(Boolean).join(" · ") : "No owner"}</span>
        <span className={s.daysFacts}>
          <Chip tone={STATUS_TONE[c.status.toUpperCase()] ?? "mute"}>{statusWords(c.status)}</Chip>
          <span>{c.plan ?? "No plan"}{c.monthlyCents ? ` · ${usd(c.monthlyCents)}/mo` : ""}</span>
          <span>Signed up {dateWords(c.createdAt)} · {t.signup.path}</span>
          <span>{t.signup.card}</span>
          <span>{t.signup.email}</span>
          <span>Last seen {ago(c.lastSeenAt, now).toLowerCase()}</span>
        </span>
        <span className={s.daysLinks}>
          {t.links.activity ? (
            <Link className="btn btn-ghost" href={t.links.activity as Route} target="_blank">
              User activity
            </Link>
          ) : null}
          <Link className="btn btn-ghost" href={t.links.subscribers as Route} target="_blank">
            Subscribers
          </Link>
        </span>
      </div>
      <div className={s.secL}>Totals</div>
      <div className={s.totals} role="table" aria-label="Totals by section">
        {t.totals.map((x) => (
          <div key={x.key} className={s.total} role="row" data-total={x.key}>
            <span role="cell">{x.label}</span>
            <b role="cell">{x.count}</b>
            <small role="cell">{x.first ? (x.first === x.last ? shortWords(x.first) : `${shortWords(x.first)} – ${shortWords(x.last as number)}`) : "—"}</small>
          </div>
        ))}
      </div>
      <div className={s.secL}>Day by day</div>
      <ol className={s.dayList}>
        {t.days.map((d) => (
          <li key={d.day} className={s.day}>
            <div className={s.dayHead}>
              <b>Day {d.nth}</b>
              <span>{dateWords(Date.parse(`${d.day}T12:00:00Z`))}</span>
            </div>
            <ul>
              {d.items.map((it, i) => (
                <li key={i} className={s.dayItem} data-tone={it.tone} data-kind={it.kind}>
                  {it.n && it.n > 1 ? <b>{it.n}× </b> : null}
                  {it.text}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {t.notes.length ? (
        <ul className={s.daysNotes}>
          {t.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
