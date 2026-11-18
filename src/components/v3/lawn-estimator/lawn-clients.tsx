"use client";
// MY CLIENTS (lawn estimator, 2026-11-17 — owner: "fully adjustable client base, how many clients they have … make
// verbiage very understandable which client is active and paying"). Four tiles say it at a glance — active and
// paying (and what comes in every month), waiting for a yes, who owes, the one-time jobs — and each client is one row
// with one stamp: ACTIVE · PAYING, ACTIVE · LATE, WAITING FOR A YES, NOT SENT YET, STOPPED. The buttons on a row are
// only the ones that row needs; a button that changes something asks "Sure?" on itself first.
import * as React from "react";
import Link from "next/link";
import { Phone } from "lucide-react";
import s from "./lawn.module.css";
import { LawnTabs } from "./lawn-tabs";
import { usd } from "./lawn-job-panel";
import { useLawnWords, type Words } from "./words";
import { loadLawnBoard, setLawnPlanPrice, type LawnBoard, type LawnClientRow, type LawnOtherRow } from "@/actions/lawnEstimator";
import { activateServicePlan, cancelServicePlan, markServicePlanInvoicePaid, sendServicePlan } from "@/actions/servicePlans";
import type { LawnClientState } from "@/lib/lawn/job";

/** "none": the company's clients with no lawn plan yet. */
type Filter = "all" | LawnClientState | "none";
const STATES: LawnClientState[] = ["paying", "late", "waiting", "unsent", "stopped"];

export function LawnClients() {
  const { w, lang, setLang } = useLawnWords();
  const [board, setBoard] = React.useState<LawnBoard | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [busy, setBusy] = React.useState<string | null>(null);
  // The button that asked "Sure?" (its key), and the link that was just copied.
  const [sure, setSure] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");

  const load = React.useCallback(async () => {
    const r = await loadLawnBoard();
    if (!r.ok) return setError(r.error);
    setError(null);
    setBoard(r.board);
  }, []);
  React.useEffect(() => {
    let live = true;
    loadLawnBoard().then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setBoard(r.board);
    });
    return () => {
      live = false;
    };
  }, []);

  /** A row's button: it runs, the board is read again. */
  const run = async (key: string, f: () => Promise<void>) => {
    setSure(null);
    setBusy(key);
    try {
      await f();
      await load();
    } catch {
      setError(w.couldNot);
    }
    setBusy(null);
  };
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(w.locale, { month: "short", day: "numeric", timeZone: board?.timeZone }) : "");
  const count = (f: Filter) => (board ? (f === "all" ? board.stats.total : f === "none" ? board.stats.noPlan : board.clients.filter((c) => c.state === f).length) : 0);
  // The list: the clients on a lawn plan first (late, paying, waiting …), then everyone else the company has.
  const has = (c: { name: string; address: string | null; phone: string | null }) => {
    const t = q.trim().toLowerCase();
    return !t || [c.name, c.address ?? "", c.phone ?? ""].some((x) => x.toLowerCase().includes(t));
  };
  const rows = board ? board.clients.filter((c) => (filter === "all" || c.state === filter) && has(c)) : [];
  const others: LawnOtherRow[] = board && (filter === "all" || filter === "none") ? board.others.filter(has) : [];
  const shown = q.trim() ? others : others.slice(0, 40);
  const st = board?.stats;

  return (
    <div className={s.studio} data-lawn-clients>
      <LawnTabs active="clients" w={w} lang={lang} setLang={setLang} count={board?.stats.total} />
      <header className={s.pageHead}>
        <div>
          <h1 className={s.pageTitle}>{w.clientsTitle}</h1>
          <p className={s.pageSub}>{w.clientsSub}</p>
        </div>
        <Link href="/dashboard/lawn-estimator" className={`${s.btn} ${s.btnLawn}`}>
          + {w.tabEstimate}
        </Link>
      </header>
      {error ? <p className={`${s.note} ${s.noteWarn}`}>{error}</p> : null}
      {st ? (
        <div className={s.tiles} data-lawn-tiles>
          <button type="button" className={`${s.tile} ${s.tileGreen} ${filter === "paying" ? s.tileOn : ""}`} onClick={() => setFilter(filter === "paying" ? "all" : "paying")} data-lawn-tile="paying">
            <span className={s.tileL}>{w.tilePaying}</span>
            <span className={s.tileN}>{st.paying}</span>
            <span className={s.tileS}>{w.tileEveryMonth(usd(st.monthly))}</span>
          </button>
          <button type="button" className={`${s.tile} ${st.waiting ? s.tileAmber : ""} ${filter === "waiting" ? s.tileOn : ""}`} onClick={() => setFilter(filter === "waiting" ? "all" : "waiting")} data-lawn-tile="waiting">
            <span className={s.tileL}>{w.tileWaiting}</span>
            <span className={s.tileN}>{st.waiting}</span>
            <span className={s.tileS}>{w.tileWaitingSub}</span>
          </button>
          <button type="button" className={`${s.tile} ${st.late ? s.tileRed : ""} ${filter === "late" ? s.tileOn : ""}`} onClick={() => setFilter(filter === "late" ? "all" : "late")} data-lawn-tile="late">
            <span className={s.tileL}>{w.tileOwed}</span>
            <span className={s.tileN}>{usd(st.owed)}</span>
            <span className={s.tileS}>
              {st.late ? w.tileOwedSub(st.late) : w.tileOwedNone}
              {st.billed ? ` · ${w.tileBilled(usd(st.billed))}` : ""}
            </span>
          </button>
          <a className={s.tile} href="#lawn-jobs" style={{ textDecoration: "none" }} data-lawn-tile="jobs">
            <span className={s.tileL}>{w.tileJobs}</span>
            <span className={s.tileN}>{st.jobsOpen + st.jobsWon}</span>
            <span className={s.tileS}>{w.tileJobsSub(st.jobsOpen, st.jobsWon)}</span>
          </a>
        </div>
      ) : null}
      {board ? (
        <>
          <div className={s.filters} role="group" aria-label={w.clientsTitle}>
            {(["all", ...STATES, "none"] as Filter[]).map((f) => (
              <button key={f} type="button" className={`${s.filter} ${filter === f ? s.filterOn : ""}`} onClick={() => setFilter(f)} aria-pressed={filter === f} data-lawn-filter={f}>
                {f === "all" ? w.all : f === "none" ? w.noPlan : w.state[f]} <b>{count(f)}</b>
              </button>
            ))}
          </div>
          <input className={s.in} style={{ maxWidth: 420, height: 42 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={w.findOne} aria-label={w.findOne} data-lawn-client-search />
          <div className={s.clientList} data-lawn-client-list>
            {!board.stats.total ? <p className={s.note}>{w.noClientsYet}</p> : !rows.length && !shown.length ? <p className={s.note}>{w.noneInFilter}</p> : null}
            {rows.map((c) => (
              <ClientRow key={c.planId} c={c} w={w} date={date} busy={busy} sure={sure} setSure={setSure} copied={copied} setCopied={setCopied} run={run} />
            ))}
            {shown.map((o) => (
              <div key={o.clientId} className={s.clientRow} data-state="none" data-lawn-other-row={o.clientId}>
                <div className={s.clientWho}>
                  <span className={s.stamp} data-state="unsent" title={w.noPlanHelp}>
                    {w.noPlan}
                  </span>
                  <span className={s.clientName}>{o.name}</span>
                  <span className={s.clientAddr}>{o.address ?? ""}</span>
                </div>
                <div className={s.clientFacts}>
                  <span className={s.mono}>{w.noPlanHelp}</span>
                </div>
                <div className={s.clientActs}>
                  {o.phone ? (
                    <a className={`${s.btn} ${s.btnSm}`} href={`tel:${o.phone}`} title={o.phone}>
                      <Phone size={13} aria-hidden="true" /> {w.call}
                    </a>
                  ) : null}
                  <Link href={{ pathname: "/dashboard/lawn-estimator", query: { client: o.clientId } }} className={`${s.btn} ${s.btnSm} ${s.btnLawn}`} data-lawn-other-estimate>
                    + {w.estimateFor}
                  </Link>
                </div>
              </div>
            ))}
            {!q.trim() && (others.length > shown.length || board.stats.noPlan > board.others.length) ? <p className={s.note}>{w.showingSome(rows.length + shown.length, board.stats.total)}</p> : null}
          </div>
          <section className={s.card} id="lawn-jobs" data-lawn-jobs>
            <div className={s.head}>
              <div className={s.cardTitle}>{w.jobsTitle}</div>
            </div>
            <div className={s.body} style={{ gap: 6 }}>
              {!board.jobs.length ? <p className={s.note}>{w.noJobs}</p> : null}
              {board.jobs.map((j) => (
                <div key={j.id} className={s.jobRow} data-lawn-job-row={j.state}>
                  <Link href={`/dashboard/proposals/${j.id}`} style={{ display: "grid", gap: 1, minWidth: 0, color: "inherit", textDecoration: "none" }}>
                    <b style={{ fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{j.client ?? j.title}</b>
                    <span className={s.clientAddr}>{j.client ? j.title : (j.address ?? "")}</span>
                  </Link>
                  <span className={s.stamp} data-state={j.state}>
                    {w.jobState[j.state]}
                  </span>
                  <b style={{ fontVariantNumeric: "tabular-nums" }}>{usd(j.total)}</b>
                  <span className={s.row}>
                    <span className={s.mono}>{date(j.at)}</span>
                    <Link href={{ pathname: "/dashboard/lawn-estimator", query: { proposal: j.id } }} className={`${s.btn} ${s.btnSm}`} data-lawn-job-edit>
                      {w.editOnMap}
                    </Link>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : !error ? (
        <p className={s.note}>…</p>
      ) : null}
    </div>
  );
}

function ClientRow({ c, w, date, busy, sure, setSure, copied, setCopied, run }: { c: LawnClientRow; w: Words; date: (iso: string | null) => string; busy: string | null; sure: string | null; setSure: (k: string | null) => void; copied: string | null; setCopied: (k: string | null) => void; run: (key: string, f: () => Promise<void>) => Promise<void> }) {
  const key = (a: string) => `${a}:${c.planId}`;
  /** A button that changes something: the first press asks on the button itself, the second runs it. */
  const act = (a: string, label: string, f: () => Promise<void>, cls = "") => {
    const k = key(a);
    return (
      <button type="button" className={`${s.btn} ${s.btnSm} ${sure === k ? s.btnOn : cls}`} disabled={!!busy} onClick={() => (sure === k ? void run(k, f) : setSure(k))} onBlur={() => sure === k && setSure(null)} data-lawn-act={a}>
        {busy === k ? "…" : sure === k ? `${w.sure} ${label}` : label}
      </button>
    );
  };
  const running = c.state === "paying" || c.state === "late";
  // The monthly price, changed in place: the box opens on "Change the price".
  const [price, setPrice] = React.useState<string | null>(null);
  const [priceErr, setPriceErr] = React.useState<string | null>(null);
  const savePrice = () =>
    run(key("price"), async () => {
      const r = await setLawnPlanPrice({ planId: c.planId, monthly: Number((price ?? "").replace(/[^0-9.]/g, "")) });
      if (!r.ok) {
        setPriceErr(r.error);
        return;
      }
      setPriceErr(null);
      setPrice(null);
    });
  return (
    <div className={s.clientRow} data-state={c.state} data-lawn-client-row={c.planId}>
      <div className={s.clientWho}>
        <span className={s.stamp} data-state={c.state} title={w.stateHelp[c.state]}>
          {w.state[c.state]}
        </span>
        <span className={s.clientName}>{c.name}</span>
        <span className={s.clientAddr}>{c.address ?? ""}</span>
      </div>
      <div className={s.clientFacts}>
        {price == null ? (
          <span className={s.clientMoney} data-lawn-client-monthly>
            {w.perMonth(usd(c.monthly))}
          </span>
        ) : (
          <form
            className={s.row}
            onSubmit={(e) => {
              e.preventDefault();
              void savePrice();
            }}
            data-lawn-price-form
          >
            <label className={s.field} style={{ maxWidth: 150 }}>
              <span className={s.lbl}>{w.newPrice}</span>
              <input className={s.in} inputMode="decimal" autoFocus value={price} onChange={(e) => setPrice(e.target.value)} data-lawn-client-price />
            </label>
            <button type="submit" className={`${s.btn} ${s.btnSm} ${s.btnLawn}`} disabled={!!busy} style={{ alignSelf: "flex-end" }} data-lawn-client-price-save>
              {w.save}
            </button>
            <button
              type="button"
              className={`${s.btn} ${s.btnSm}`}
              onClick={() => {
                setPrice(null);
                setPriceErr(null);
              }}
              style={{ alignSelf: "flex-end" }}
            >
              {w.cancel}
            </button>
            <span className={`${s.note} ${priceErr ? s.noteWarn : ""}`} style={{ flex: "1 1 100%" }}>
              {priceErr ?? w.priceFrom}
            </span>
          </form>
        )}
        {c.state === "late" ? <span className={s.factBad}>{w.owes(usd(c.lateOwed), date(c.oldestDue) || null)}</span> : null}
        {c.state === "paying" ? c.owedCount ? <span>{w.billOut(usd(c.owed), date(c.oldestDue) || null)}</span> : <span className={s.factGood}>✓ {w.paidUp}</span> : null}
        {running && c.nextVisit ? <span>{w.nextVisit(date(c.nextVisit.at), c.nextVisit.label)}</span> : null}
        {running ? (
          <span className={s.mono}>
            {w.visitsDone(c.visitsDone, c.visitsTotal)}
            {c.nextBill ? ` · ${w.nextBill(date(c.nextBill))}` : ""}
          </span>
        ) : null}
        {c.state === "waiting" && c.sentAt ? <span>{w.sentOn(date(c.sentAt))}</span> : null}
        {c.state === "waiting" || c.state === "unsent" ? <span className={s.mono}>{w.stateHelp[c.state]}</span> : null}
        {c.state === "stopped" && c.stoppedAt ? <span>{w.stoppedOn(date(c.stoppedAt))}</span> : null}
      </div>
      <div className={s.clientActs}>
        {c.phone ? (
          <a className={`${s.btn} ${s.btnSm}`} href={`tel:${c.phone}`} title={c.phone}>
            <Phone size={13} aria-hidden="true" /> {w.call}
          </a>
        ) : null}
        {c.state !== "stopped" && price == null ? (
          <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setPrice(String(c.monthly))} disabled={!!busy} data-lawn-act="price">
            {w.changePrice}
          </button>
        ) : null}
        {running && c.oldestInvoiceId ? act("paid", w.markPaid, () => markServicePlanInvoicePaid(c.oldestInvoiceId!), s.btnLawn) : null}
        {c.state === "waiting" ? act("send", w.sendAgain, () => sendServicePlan(c.planId)) : null}
        {c.state === "unsent" ? act("send", w.sendToClient, () => sendServicePlan(c.planId), s.btnLawn) : null}
        {c.state === "waiting" || c.state === "unsent" ? act("yes", w.saidYes, () => activateServicePlan(c.planId), c.state === "waiting" ? s.btnLawn : "") : null}
        {c.acceptHref ? (
          <button
            type="button"
            className={`${s.btn} ${s.btnSm}`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${window.location.origin}${c.acceptHref}`);
                setCopied(c.planId);
                setTimeout(() => setCopied(null), 1800);
              } catch {
                window.prompt(w.copyLink, `${window.location.origin}${c.acceptHref}`);
              }
            }}
            data-lawn-act="copy"
          >
            {copied === c.planId ? `✓ ${w.copied}` : w.copyLink}
          </button>
        ) : null}
        {c.state !== "stopped" ? act("stop", w.stopPlan, () => cancelServicePlan(c.planId), s.btnDanger) : null}
      </div>
    </div>
  );
}
