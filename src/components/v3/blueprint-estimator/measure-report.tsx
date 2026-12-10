"use client";
// SIZES & MEASUREMENTS, ON THE SCREEN (2026-10-21) — the report lib/plans/measureReport makes from every sheet read,
// on the desk page and the phone page alike: the headline figures, a find box, what was asked, every room by floor,
// then each part of the house — each figure with where it came from and a link to its sheet. Download PDF (built in
// the browser, measure-pdf) and the spreadsheet.
import { useMemo, useState } from "react";
import s from "./measure-report.module.css";
import { filterReport, MEASURE_SOURCE_WORD, reportCsv, withFirst, type MeasureRow, type RoomRow } from "@/lib/plans/measureReport";
import { downloadText } from "@/lib/plans/csv";
import { CLOSET_KIND_WORD, closetWallFt, closetWhere, feetInches, type Closet } from "@/lib/plans/closets";
import { closetDrawing } from "@/lib/plans/closetDrawing";
import type { Sizes } from "./use-blueprint-estimator";
import { toast } from "@/components/ui/Toast";

type Props = {
  sizes: Sizes;
  plan: { name: string | null; address: string | null; file: string };
  onPage: (page: number) => void;
  /** Back to the question, to ask for another size. */
  onAsk: () => void;
  /** Price a job from the same plans. */
  onEstimate: () => void;
};

function Pages({ pages, onPage }: { pages: number[]; onPage: (p: number) => void }) {
  if (!pages.length) return <span className={s.none}>—</span>;
  return (
    <span className={s.pages}>
      {pages.slice(0, 4).map((p) => (
        <button key={p} type="button" className={s.page} onClick={() => onPage(p)} aria-label={`Open sheet ${p}`}>
          p.{p}
        </button>
      ))}
      {pages.length > 4 ? <span className={s.none}>+{pages.length - 4}</span> : null}
    </span>
  );
}

function Rows({ rows, onPage }: { rows: MeasureRow[]; onPage: (p: number) => void }) {
  return (
    <div className={s.table} role="table">
      <div className={`${s.row} ${s.rowHead}`} role="row">
        <span role="columnheader">Item</span>
        <span role="columnheader">Measurement</span>
        <span role="columnheader">Source</span>
        <span role="columnheader" className={s.right}>
          Sheet
        </span>
      </div>
      {rows.map((r, i) => (
        <div key={`${r.label}-${i}`} className={s.row} role="row" data-measure-row>
          <span className={s.item} role="cell">
            <b>{r.label}</b>
            {r.note ? <small>{r.note}</small> : null}
          </span>
          <span className={s.value} role="cell">
            {r.value}
          </span>
          <span className={`${s.src} ${r.source === "rule" ? s.srcAssumed : r.source === "measured" ? s.srcMeasured : ""}`} role="cell">
            {MEASURE_SOURCE_WORD[r.source]}
          </span>
          <span className={s.right} role="cell">
            <Pages pages={r.pages} onPage={onPage} />
          </span>
        </div>
      ))}
    </div>
  );
}

function Rooms({ rooms, onPage }: { rooms: RoomRow[]; onPage: (p: number) => void }) {
  const levels = Array.from(new Set(rooms.map((r) => r.level)));
  return (
    <>
      {levels.map((lv) => {
        const list = rooms.filter((r) => r.level === lv);
        const area = list.reduce((a, r) => a + (r.areaSqFt ?? 0), 0);
        return (
          <div key={lv} className={s.level}>
            <h3 className={s.h3}>
              {lv} floor <span>· {list.length} room{list.length === 1 ? "" : "s"} · {area.toLocaleString("en-US")} sq ft inside the walls</span>
            </h3>
            <div className={s.table} role="table">
              <div className={`${s.room} ${s.rowHead}`} role="row">
                <span role="columnheader">Room</span>
                <span role="columnheader">Size</span>
                <span role="columnheader" className={s.right}>
                  Sq ft
                </span>
                <span role="columnheader">Ceiling</span>
                <span role="columnheader">Floor</span>
                <span role="columnheader" className={s.right}>
                  Sheet
                </span>
              </div>
              {list.map((r, i) => (
                <div key={`${r.name}-${i}`} className={s.room} role="row" data-measure-room>
                  <span className={s.item} role="cell">
                    <b>{r.name}</b>
                  </span>
                  <span role="cell">{r.size ?? <span className={s.none}>no size on the plans</span>}</span>
                  <span className={`${s.value} ${s.right}`} role="cell">
                    {r.areaSqFt != null ? r.areaSqFt.toLocaleString("en-US") : "—"}
                    {r.estimated ? (
                      <em className={s.est} title="No size on the plans — shared out from the floor's area. Measure on site.">
                        est.
                      </em>
                    ) : null}
                  </span>
                  <span role="cell">{r.ceiling ?? <span className={s.none}>—</span>}</span>
                  <span role="cell">{r.floor ?? <span className={s.none}>—</span>}</span>
                  <span className={s.right} role="cell">
                    <Pages pages={r.pages} onPage={onPage} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** One closet drawn on its own: its walls with their lengths, its door openings as breaks with their widths. */
function ClosetPlan({ closet }: { closet: Closet }) {
  if (!closet.outline) return null;
  const d = closetDrawing(closet.outline, closet.doors);
  return (
    <svg className={s.closetPlan} viewBox={`0 0 ${d.w} ${d.h}`} style={{ maxWidth: Math.round((340 * d.w) / d.h) }} role="img" aria-label={`${closet.name}: plan with its wall lengths`} data-closet-plan>
      <polygon points={d.points} className={s.closetWalls} />
      {d.doors.map((o, i) => (
        <g key={i}>
          <line x1={o.x0} y1={o.y0} x2={o.x1} y2={o.y1} className={s.closetGap} />
          <line x1={o.x0} y1={o.y0} x2={o.x1} y2={o.y1} className={s.closetDoor} />
          <text x={o.label.x} y={o.label.y} transform={`rotate(${o.label.rotate} ${o.label.x} ${o.label.y})`} className={s.closetDoorText} textAnchor="middle" dominantBaseline="middle">
            {o.label.text}
          </text>
        </g>
      ))}
      {d.walls.map((w, i) => (
        <text key={i} x={w.x} y={w.y} transform={`rotate(${w.rotate} ${w.x} ${w.y})`} className={s.closetText} textAnchor="middle" dominantBaseline="middle">
          {w.text}
        </text>
      ))}
    </svg>
  );
}

/** Where it is on the sheet: the plan itself, with what was measured outlined on it — to check by eye. */
function ClosetOnSheet({ closet }: { closet: Closet }) {
  if (!closet.picture || !closet.pictureSize) return null;
  const [w, h] = closet.pictureSize;
  return (
    <div className={s.closetSheet} style={{ aspectRatio: `${w} / ${h}`, maxWidth: Math.round((340 * w) / h) }} data-closet-sheet>
      {/* A data URL made in the browser from the contractor's own sheet: nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={closet.picture} alt={`${closet.name} on sheet ${closet.page}`} width={w} height={h} />
      <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <polygon points={closet.pictureOutline.map((p) => p.map((v) => Math.round(v * 10) / 10).join(",")).join(" ")} />
      </svg>
    </div>
  );
}

function Closets({ closets, onPage }: { closets: Closet[]; onPage: (p: number) => void }) {
  const measured = closets.filter((c) => c.outline);
  const floor = measured.reduce((a, c) => a + (c.outline?.areaSqFt ?? 0), 0);
  const wall = measured.reduce((a, c) => a + closetWallFt(c), 0);
  return (
    <>
      {measured.length ? (
        <p className={s.p}>
          {measured.length} closet{measured.length === 1 ? "" : "s"} measured · {Math.round(floor).toLocaleString("en-US")} sq ft of floor · {feetInches(wall)} of wall to hang on (the openings — doors and windows — taken out). Each is scaled off the drawing at the
          scale written under it, wall face to wall face as drawn.
        </p>
      ) : null}
      <div className={s.closets}>
        {closets.map((c) => {
          const o = c.outline;
          const where = closetWhere(c);
          return (
            <article key={c.id} className={s.closet} data-closet={c.kind}>
              <header className={s.closetHead}>
                <div className={s.item}>
                  <b>{c.name}</b>
                  <small>{[CLOSET_KIND_WORD[c.kind] !== c.name ? CLOSET_KIND_WORD[c.kind] : null, where || null].filter(Boolean).join(" · ") || "On the floor plan"}</small>
                </div>
                <Pages pages={[c.page]} onPage={onPage} />
              </header>
              {o ? (
                <>
                  <div className={s.closetBody}>
                    <ClosetPlan closet={c} />
                    <ClosetOnSheet closet={c} />
                  </div>
                  <dl className={s.closetFacts}>
                    <div>
                      <dt>Overall</dt>
                      <dd>
                        {feetInches(o.widthFt)} × {feetInches(o.depthFt)}
                      </dd>
                    </div>
                    <div>
                      <dt>Floor</dt>
                      <dd>{(Math.round(o.areaSqFt * 10) / 10).toLocaleString("en-US")} sq ft</dd>
                    </div>
                    <div>
                      <dt>Perimeter</dt>
                      <dd>{feetInches(o.perimeterFt)}</dd>
                    </div>
                    <div>
                      <dt>Wall to hang on</dt>
                      <dd>{feetInches(closetWallFt(c))}</dd>
                    </div>
                  </dl>
                  <p className={s.closetNote}>
                    <b>Walls:</b> {o.edges.filter((e) => e.lengthFt >= 0.33).map((e) => feetInches(e.lengthFt)).join(" · ")}
                    {c.doors.length ? (
                      <>
                        {" "}
                        · <b>Openings:</b> {c.doors.map((d) => `${feetInches(d.widthFt)}${d.tag ? ` (door tagged ${d.tag})` : ""}`).join(" · ")}
                      </>
                    ) : null}
                    {o.rectangular ? "" : " · not a plain rectangle — see the drawing"}
                  </p>
                  <p className={s.closetSrc}>
                    {MEASURE_SOURCE_WORD.scaled}
                    {c.scale ? ` at ${c.scale}${c.scaleRead ? " (the scale as read off the sheet)" : ""}` : ""} · {c.scaleChecked ? `scale checked against ${c.scaleChecked} tagged door${c.scaleChecked === 1 ? "" : "s"}` : "scale not checked (no tagged door to check it by)"} ·{" "}
                    {c.foundBy === "label" ? "lettered on the sheet" : c.foundBy === "doors" ? "found by its door's tag" : "found by reading the plan"}
                  </p>
                </>
              ) : (
                <p className={s.closetNote}>Found on the plan, not measured: {c.why ?? "its walls could not be made out"}. Measure it on site.</p>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}

export function MeasureReportView({ sizes, plan, onPage, onAsk, onEstimate }: Props) {
  const [find, setFind] = useState("");
  const [making, setMaking] = useState(false);
  const report = useMemo(() => filterReport(withFirst(sizes.report, sizes.focus), find), [sizes, find]);
  const full = sizes.report;
  const focusFirst = sizes.focus && sizes.focus !== "rooms" ? report.sections.filter((x) => x.key === sizes.focus) : [];
  const rest = report.sections.filter((x) => !focusFirst.includes(x));
  const nothing = find.trim() && !report.rooms.length && !report.closets.length && !report.sections.length && !(report.asked?.rows.length ?? 0);
  // Closets were asked for (the chip, or the words): their card comes first, and says so when the plans show none.
  const closetsAsked = sizes.focus === "closets";
  const closetsCard =
    report.closets.length || (closetsAsked && !find.trim()) ? (
      <section className={`${s.card} ${closetsAsked ? s.asked : ""}`} data-measure-section="closets">
        <h2 className={s.h2}>Closets{sizes.request && closetsAsked ? ` · you asked: ${sizes.request}` : ""}</h2>
        {report.closets.length ? (
          <Closets closets={report.closets} onPage={onPage} />
        ) : (
          <p className={s.p}>No closet could be found and measured on these floor plans. If the plans show one, open its sheet and check that the floor plan and its scale are on it.</p>
        )}
      </section>
    ) : null;

  const downloadPdf = async () => {
    setMaking(true);
    try {
      const { downloadMeasurePdf } = await import("./measure-pdf");
      await downloadMeasurePdf(full, plan);
    } catch (err) {
      console.error("[measure-pdf]", err);
      toast.error("The PDF could not be made", err instanceof Error ? err.message : "Try again.");
    } finally {
      setMaking(false);
    }
  };
  const name = (plan.name || plan.file.replace(/\.pdf$/i, "") || "Plans").trim();

  const section = (x: (typeof report.sections)[number]) => (
    <section key={x.key} className={s.card} data-measure-section={x.key}>
      <h2 className={s.h2}>{x.title}</h2>
      <Rows rows={x.rows} onPage={onPage} />
    </section>
  );

  return (
    <div className={s.mr} data-measure-report>
      <div className={s.top}>
        <div className={s.titles}>
          <div className={s.kicker}>Sizes & measurements · {full.sheets} sheet{full.sheets === 1 ? "" : "s"} read</div>
          <h1 className={s.title}>{name}</h1>
          {plan.address ? <p className={s.sub}>{plan.address}</p> : null}
        </div>
        <div className={s.actions}>
          <button type="button" className={s.btnPrimary} onClick={() => void downloadPdf()} disabled={making} data-measure-pdf>
            {making ? "Making the PDF…" : "Download PDF"}
          </button>
          <button type="button" className={s.btnGhost} onClick={() => downloadText(`${name} — sizes and measurements.csv`, reportCsv(full), "text/csv;charset=utf-8")} data-measure-csv>
            Spreadsheet
          </button>
        </div>
      </div>

      <dl className={s.summary}>
        {full.summary.map((x) => (
          <div key={x.label}>
            <dt>{x.label}</dt>
            <dd>{x.value}</dd>
          </div>
        ))}
      </dl>

      <div className={s.findBar}>
        <label className={s.find}>
          <span className={s.srOnly}>Find a size</span>
          <input id="measure-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a size — kitchen, closet, window, roof, baseboard…" data-measure-find />
        </label>
        <button type="button" className={s.btnGhost} onClick={onAsk}>
          Measure something else
        </button>
        <button type="button" className={s.btnGhost} onClick={onEstimate}>
          Estimate a job
        </button>
      </div>

      {nothing ? <p className={s.empty}>Nothing on these plans matches “{find.trim()}”. Try another word, or ask for it to be measured.</p> : null}

      {report.asked ? (
        <section className={`${s.card} ${s.asked}`} data-measure-asked>
          <h2 className={s.h2}>You asked: {report.asked.request}</h2>
          {report.asked.rows.length ? <Rows rows={report.asked.rows} onPage={onPage} /> : <p className={s.p}>Nothing was measured for that on the sheets — look for it in the tables below, or say it another way.</p>}
        </section>
      ) : null}

      {closetsCard}

      {focusFirst.map(section)}

      {report.rooms.length ? (
        <section className={s.card} data-measure-section="rooms">
          <h2 className={s.h2}>Rooms</h2>
          <Rooms rooms={report.rooms} onPage={onPage} />
        </section>
      ) : null}

      {rest.map(section)}

      {full.checks.length && !find.trim() ? (
        <section className={`${s.card} ${s.checks}`}>
          <h2 className={s.h2}>To check on site</h2>
          <ul>
            {full.checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className={s.fine}>Read from the plans by JobFlex. &ldquo;On the plans&rdquo; is written on a sheet; &ldquo;worked out&rdquo; is figured from what is; &ldquo;assumed&rdquo; is a builder&apos;s rule where the plans are silent. Verify critical sizes on site before ordering.</p>
    </div>
  );
}
