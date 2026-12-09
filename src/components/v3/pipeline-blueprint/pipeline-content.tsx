"use client";

// THE PIPELINE — THE PAGE (Smart CRM part 3, 2026-11-08; the approved design's Pipeline artboard).
//
//   TABS      the CRM's own (../crm-blueprint/crm-nav, 2026-12-08).
//   FIGURES   open pipeline value, won this month, high-risk value, the average days from first contact to won.
//   STAGES    a bar over the board with all eight stages, their counts and values — always in view, even when the
//             board is wider than the screen. Drop a card on a stage there, or click one to scroll the board to it.
//             On a phone it is the picker: one stage shows at a time.
//   BOARD     eight columns, New lead → Won / Lost. Cards drag between columns on a desk; every card also opens a
//             stage menu and the expected close (the phone's way, and the keyboard's). A card shows the person, the
//             job, the value, a risk stamp with its reasons, one next step, and a line of facts (the source, the
//             owner, the last contact, "moved by hand"). Won cards carry two more stamps — building and getting paid
//             are not the sale. Lost asks why on the sheet.
//   SOURCES   ?view=sources — each lead source from leads to money collected, with the monthly spend the company
//             types in (cost per job only then).
//
// Writes go through src/actions/pipeline; after each the server view is refreshed.

import { useRef, useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { moveDealCard, setDealCardDetails, setSourceSpend } from "@/actions/pipeline";
import { STAGES, type Stage } from "@/lib/pipeline/shared";
import type { CardView, PipelineView } from "./pipeline-load";
import { CrmNav } from "@/components/v3/crm-blueprint/crm-nav";
import styles from "./pipeline.module.css";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const short = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : usd(n));

/**
 * @param office whether Office and Win back are this person's tabs (lib/crm/brief ViewerKind).
 * @param phone the handheld edition: the stages are a picker and one stage shows at a time.
 */
export function PipelineContent({ view, office, phone = false }: { view: PipelineView; office: boolean; phone?: boolean }) {
  const router = useRouter();
  const base = (o: { view?: string; mine?: boolean; days?: number }) => {
    const v = o.view ?? view.view;
    const mine = o.mine ?? view.mineOnly;
    const days = o.days ?? view.days;
    return `/dashboard/pipeline?view=${v}${mine ? "&mine=1" : ""}${v === "sources" ? `&days=${days}` : ""}` as Route;
  };
  const toggles = (
    <div className={styles.toggles}>
      {view.canSources ? (
        <div className={styles.seg} role="group" aria-label="View">
          <button type="button" aria-pressed={view.view === "board"} className={cx(styles.segBtn, view.view === "board" && styles.segOn)} onClick={() => router.push(base({ view: "board" }))}>
            Board
          </button>
          <button type="button" aria-pressed={view.view === "sources"} className={cx(styles.segBtn, view.view === "sources" && styles.segOn)} onClick={() => router.push(base({ view: "sources" }))} data-pipeline-sources>
            Lead sources
          </button>
        </div>
      ) : null}
      {view.view === "board" ? (
        <button type="button" aria-pressed={view.mineOnly} className={cx(styles.chip, view.mineOnly && styles.chipOn)} onClick={() => router.push(base({ mine: !view.mineOnly }))}>
          Mine only
        </button>
      ) : null}
    </div>
  );
  return (
    <div className={cx(styles.page, phone && styles.phone)} data-pipeline={view.view}>
      <div className={cx("page-head", styles.head)}>
        <h1 className="page-title">Pipeline</h1>
        {phone ? null : toggles}
      </div>

      <CrmNav here="pipeline" office={office} phone={phone} />
      {/* On a phone only the title stands over the tabs, so the bar is where the last tab left it. */}
      {phone ? toggles : null}

      <div className={cx(styles.plate, styles.figures)}>
        <div className={styles.fig}>
          <div className={styles.figLabel}>Open pipeline</div>
          <div className={styles.figVal}>{usd(view.figures.openValue)}</div>
        </div>
        <div className={styles.fig}>
          <div className={styles.figLabel}>Won this month</div>
          <div className={cx(styles.figVal, view.figures.wonMonth > 0 && styles.figGood)}>{usd(view.figures.wonMonth)}</div>
        </div>
        <div className={styles.fig}>
          <div className={styles.figLabel}>High risk</div>
          <div className={cx(styles.figVal, view.figures.atRisk > 0 && styles.figBad)}>{usd(view.figures.atRisk)}</div>
        </div>
        <div className={styles.fig}>
          <div className={styles.figLabel}>Lead to won, average</div>
          <div className={styles.figVal}>{view.figures.cycleDays !== null ? `${view.figures.cycleDays} days` : "—"}</div>
        </div>
      </div>

      {view.view === "board" ? <Board view={view} phone={phone} /> : <Sources view={view} onDays={(d) => router.push(base({ days: d }))} />}
    </div>
  );
}

type Moving = { key: string; from: Stage; name: string };

function Board({ view, phone }: { view: PipelineView; phone: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [over, setOver] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Lost asks why, here on the sheet: the card waits where it was until it is answered.
  const [losing, setLosing] = useState<Moving | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  // The phone's one stage: the first with a card in it.
  const [picked, setPicked] = useState<Stage>(() => view.columns.find((c) => c.count > 0)?.key ?? STAGES[0].key);

  const put = (key: string, stage: Stage, lostReason: string | null) =>
    start(async () => {
      const r = await moveDealCard({ key, stage, lostReason });
      if (!r.ok) setError(r.error ?? "Not moved.");
      else setError(null);
      router.refresh();
    });
  const move = (key: string, stage: Stage, from: Stage) => {
    if (stage === from) return;
    if (stage !== "LOST") return put(key, stage, null);
    const card = view.columns.flatMap((c) => c.cards).find((c) => c.key === key);
    setLosing({ key, from, name: card?.name ?? "this one" });
  };
  // A column and its stage on the bar take the same drop.
  const dropOn = (stage: Stage) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(stage);
    },
    onDragLeave: () => setOver((o) => (o === stage ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const [key, from] = e.dataTransfer.getData("text/plain").split("|");
      if (key && from) move(key, stage, from as Stage);
    },
  });
  const shown = phone ? view.columns.filter((c) => c.key === picked) : view.columns;
  return (
    <>
      <div className={cx(styles.plate, styles.rail)} role="group" aria-label="Stages">
        {view.columns.map((col) => (
          <button
            key={col.key}
            type="button"
            className={cx(styles.railStep, over === col.key && styles.railOver, col.count === 0 && styles.railNone, col.key === "WON" && styles.railWon, phone && picked === col.key && styles.railOn)}
            data-rail={col.key}
            aria-pressed={phone ? picked === col.key : undefined}
            title={phone ? undefined : `Show ${col.label} — or drop a card here`}
            onClick={() => (phone ? setPicked(col.key) : boardRef.current?.querySelector(`[data-col="${col.key}"]`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", inline: "start", block: "nearest" }))}
            {...dropOn(col.key)}
          >
            <span className={styles.railLabel}>{col.short}</span>
            <span className={styles.railNum}>{col.count}</span>
            <span className={styles.railVal}>{col.value ? short(col.value) : ""}</span>
          </button>
        ))}
      </div>
      {error ? (
        <p className={styles.err} role="alert">
          {error}
        </p>
      ) : null}
      {losing ? (
        <form
          key={losing.key}
          className={cx(styles.plate, styles.lost)}
          onSubmit={(e) => {
            e.preventDefault();
            const why = String(new FormData(e.currentTarget).get("why") ?? "");
            setLosing(null);
            put(losing.key, "LOST", why);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setLosing(null);
          }}
          data-pipeline-lost
        >
          <label className={styles.lostField}>
            <span>Why was {losing.name} lost?</span>
            <input name="why" type="text" maxLength={200} placeholder="Price, timing, went with someone else" autoFocus />
          </label>
          <div className={styles.lostActs}>
            <button type="submit" className={styles.go}>
              Mark as lost
            </button>
            <button type="button" className={styles.act} onClick={() => setLosing(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      <div className={styles.board} aria-busy={busy} ref={boardRef}>
        {shown.map((col) => (
          <section key={col.key} className={cx(styles.col, over === col.key && styles.colOver)} aria-label={`${col.label}: ${col.count}`} data-col={col.key} {...dropOn(col.key)}>
            <h2 className={styles.colHead}>
              {col.label}
              {col.count ? <span>{col.count}</span> : null}
            </h2>
            {col.cards.length === 0 ? <p className={styles.colEmpty}>{phone ? "Nothing in this stage." : ""}</p> : col.cards.map((c) => <Card key={c.key} c={c} onMove={move} onError={setError} />)}
          </section>
        ))}
      </div>
      <p className={styles.legend}>Cards move by themselves when a proposal is opened, signed or paid, or a visit is booked. Moving one by hand never signs or declines a proposal.</p>
    </>
  );
}

function Card({ c, onMove, onError }: { c: CardView; onMove: (key: string, stage: Stage, from: Stage) => void; onError: (words: string | null) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const facts = [c.source.short, c.owner, c.touched ? `last contact ${c.touched}` : "no contact yet", c.close ? `closes ${c.close}` : null, c.byHand ? "moved by hand" : null].filter(Boolean).join(" · ");
  return (
    <article className={styles.deal} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", `${c.key}|${c.stage}`)} data-deal={c.key}>
      <div className={styles.dealTop}>
        <button type="button" className={styles.dealName} onClick={() => router.push(c.href as Route)}>
          {c.name}
        </button>
        {c.value ? <b className={styles.dealVal}>{usd(c.value)}</b> : null}
      </div>
      <div className={styles.dealTitle}>{c.title}</div>
      {c.risk !== "LOW" || c.build || c.paid ? (
        <div className={styles.stamps}>
          {c.risk !== "LOW" ? <span className={cx(styles.stamp, c.risk === "HIGH" ? styles.bad : styles.warn)}>{c.risk === "HIGH" ? "High risk" : "Medium risk"}</span> : null}
          {c.build ? <span className={cx(styles.stamp, c.build === "Built" ? styles.good : styles.accent)}>Build: {c.build}</span> : null}
          {c.paid ? <span className={cx(styles.stamp, c.paid === "Paid" ? styles.good : styles.warn)}>{c.paid}</span> : null}
        </div>
      ) : null}
      {c.reasons.length ? <div className={styles.why}>{c.reasons.join(" · ")}</div> : null}
      {c.lostReason ? <div className={styles.why}>Lost: {c.lostReason}</div> : null}
      {c.next ? <div className={styles.next}>Next: {c.next}</div> : null}
      <div className={styles.meta}>{facts}</div>
      {/* Moving by menu (the phone's way, and the keyboard's) and the close date: set now and then, so one press away. */}
      <details className={styles.more}>
        <summary>
          Move or set a date<span className={styles.srOnly}> for {c.name}</span>
        </summary>
        <div className={styles.moreIn}>
          <label className={styles.field}>
            <span>Stage</span>
            <select value={c.stage} onChange={(e) => onMove(c.key, e.target.value as Stage, c.stage)} data-move={c.key}>
              {STAGES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Expected close</span>
            <input
              type="date"
              defaultValue={c.closeIso ?? ""}
              disabled={busy}
              onChange={(e) => {
                const day = e.target.value || null;
                start(async () => {
                  const r = await setDealCardDetails({ key: c.key, expectedClose: day });
                  onError(!r.ok && r.error ? r.error : null);
                  router.refresh();
                });
              }}
            />
          </label>
        </div>
      </details>
    </article>
  );
}

function Sources({ view, onDays }: { view: PipelineView; onDays: (d: number) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const save = (key: string, raw: string) => {
    const n = raw.trim() === "" ? null : Number(raw.replace(/[$,]/g, ""));
    if (n !== null && !Number.isFinite(n)) return;
    start(async () => {
      await setSourceSpend(key, n);
      router.refresh();
    });
  };
  return (
    <section className={styles.plate} aria-label="Lead sources" aria-busy={busy}>
      <div className={styles.srcHead}>
        <h2 className={styles.srcTitle}>Which sources turn into paid work</h2>
        <div className={styles.seg} role="group" aria-label="Period">
          {[30, 90, 365].map((d) => (
            <button key={d} type="button" aria-pressed={view.days === d} className={cx(styles.segBtn, view.days === d && styles.segOn)} onClick={() => onDays(d)}>
              {d === 365 ? "Year" : `${d} days`}
            </button>
          ))}
        </div>
      </div>
      {view.sources.length === 0 ? (
        <p className={styles.srcEmpty}>No leads in this period yet.</p>
      ) : (
        <div className={styles.tableBox}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Source</th>
                <th className={styles.num}>Leads</th>
                <th className={styles.num}>Contacted</th>
                <th className={styles.num}>Visits</th>
                <th className={styles.num}>Estimates</th>
                <th className={styles.num}>Won</th>
                <th className={styles.num}>Won value</th>
                <th className={styles.num}>Collected</th>
                <th className={styles.num}>First reply</th>
                <th className={styles.num}>Spend a month</th>
                <th className={styles.num}>Per won job</th>
              </tr>
            </thead>
            <tbody>
              {view.sources.map((r) => (
                <tr key={r.key} data-source-row={r.key}>
                  <td>
                    <span className={styles.dot} style={{ background: r.tone }} />
                    {r.label}
                  </td>
                  <td className={styles.num}>{r.leads}</td>
                  <td className={styles.num}>{r.contacted}</td>
                  <td className={styles.num}>{r.visits}</td>
                  <td className={styles.num}>{r.estimates}</td>
                  <td className={styles.num}>{r.won}</td>
                  <td className={styles.num}>{usd(r.wonValue)}</td>
                  <td className={styles.num}>{usd(r.collected)}</td>
                  <td className={styles.num}>{r.medianReplyMin === null ? "—" : r.medianReplyMin < 60 ? `${r.medianReplyMin} min` : `${Math.round(r.medianReplyMin / 60)} h`}</td>
                  <td className={styles.num}>
                    <input className={styles.spend} defaultValue={r.monthlySpend ?? ""} placeholder="—" inputMode="decimal" aria-label={`Monthly spend on ${r.label}`} onBlur={(e) => save(r.key, e.target.value)} data-spend={r.key} />
                  </td>
                  <td className={styles.num}>{r.costPerJob === null ? "—" : usd(r.costPerJob)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.srcNote}>Type what you spend on a source each month to see what a won job costs you.</p>
    </section>
  );
}
