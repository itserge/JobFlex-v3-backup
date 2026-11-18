"use client";

// ROOF DIAGRAM · ADMIN PREVIEW — the roof estimator's card for platform admins (owner, 2026-11-12: "add to roof
// estimator diagram … will see how it will be, but only at admin account").
//
// The diagram is its own step, apart from the estimate (owner, 2026-11-17: "price the roof like it's working right
// now … everything keep it as is, but … make it separately after the estimate ready and measured, and then you take
// that picture in the separate place and you say waiting for the diagram, preparing the diagram … carefully zoom in
// and running each line"). Once a roof is measured the card asks the server for the drawing (the whole roof, then
// close-ups part by part, then every inside line on a picture of its own — lib/roofTrace/job) and waits, saying
// where it is; the drawing goes on on the server whether this page stays open or not. When it is done the lines are
// shown on the photo; an admin can correct them in the tracing tool, or have them drawn again. A drawing already on
// file (the newer of a person's saved one and the last automatic one) is shown at once, and nothing is started.
//
// The height-map drawing this card used to open with (lib/roofFacets) and the roof report links are kept under
// "More" — the page decides who gets the card (page.tsx asks requirePlatformAdmin); the routes and actions behind it
// refuse everyone else on their own.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { drawRoofLab } from "@/actions/adminRoofLab";
import { getRoofTrace } from "@/actions/adminRoofTrace";
import type { FacetEdgeType } from "@/lib/roofFacets/model";
import type { RoofLabDrawing } from "@/lib/roofFacets/server";
import type { AutoDrawReport } from "@/lib/roofTrace/autoRun";
import { NO_JOB, clock, stepShare, stepWords, type JobStatus } from "@/lib/roofTrace/jobState";
import { TRACE_TYPES, toWindow, type RoofTraceBody } from "@/lib/roofTrace/trace";
import { EDGE_COLOR, EDGE_DASH } from "./edge-style";
import { RoofLabStage } from "./roof-lab-content";
import { RoofTraceEditor } from "./roof-trace-editor";
import r from "./roof-lab.module.css";

type Drawn = { ok: true; drawing: RoofLabDrawing } | { ok: false; error: string };
type Lines = { body: RoofTraceBody; from: "saved" | "auto"; when: string; by: string | null; report: AutoDrawReport | null; /** an older drawing a person saved is on file too (the roof report still uses it until this one is saved) */ alsoSaved: string | null };
type State = { status: JobStatus; hasDraft: boolean; saved: boolean };

const MANY: Record<FacetEdgeType, string> = { EAVE: "Eaves", RAKE: "Rakes", RIDGE: "Ridges", HIP: "Hips", VALLEY: "Valleys", STEP: "Step flashing", WALL: "Wall flashing", BREAK: "Pitch changes" };
const POLL_MS = 4000;

const dateWords = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

async function ask(path: string, init?: RequestInit): Promise<({ ok: true } & State & { started?: boolean }) | { ok: false; error: string }> {
  try {
    const res = await fetch(path, { ...init, cache: "no-store", headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    const j = (await res.json().catch(() => null)) as ({ ok: true } & State & { started?: boolean }) | { ok: false; error?: string } | null;
    if (j?.ok) return j;
    return { ok: false, error: (j && "error" in j && j.error) || "The diagram's status could not be read just now." };
  } catch {
    return { ok: false, error: "The connection dropped. The drawing goes on on the server — this card will pick it up." };
  }
}

export function RoofDiagramPreview({ measurementId }: { measurementId: string }) {
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [lines, setLines] = useState<Lines | null | "none">(null);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [again, setAgain] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // the clock while it draws: the server's count when last heard from, and this page's own time since
  const [heard, setHeard] = useState<{ seconds: number; at: number }>({ seconds: 0, at: 0 });
  const [now, setNow] = useState(0);

  const take = useCallback((s: State) => {
    setHeard({ seconds: s.status.seconds, at: Date.now() });
    setState(s);
  }, []);

  const loadLines = useCallback(async () => {
    const res = await getRoofTrace(measurementId).catch(() => null);
    if (!res || !res.ok) { setNote(res && !res.ok ? res.error : "The drawing could not be read just now. Open the roof again to retry."); return; }
    // the newer of the two is the one shown: a person's saved drawing, or an automatic one drawn after it
    const autoNewer = !!res.auto && (!res.trace || Date.parse(res.auto.report.at) > Date.parse(res.trace.savedAt));
    if (res.auto && autoNewer) setLines({ body: res.auto.body, from: "auto", when: res.auto.report.at, by: null, report: res.auto.report, alsoSaved: res.trace ? res.trace.savedAt : null });
    else if (res.trace) setLines({ body: res.trace, from: "saved", when: res.trace.savedAt, by: res.trace.savedBy, report: res.auto?.report ?? null, alsoSaved: null });
    else setLines("none");
  }, [measurementId]);

  // the roof's frame and photo (the height-map engine's own drawing comes with it, shown under "More"); then the
  // diagram: asked for once — the server starts it only when none is on file and none is running
  useEffect(() => {
    let on = true;
    (async () => {
      const res = await drawRoofLab(measurementId).catch(() => ({ ok: false as const, error: "The roof's picture could not be read just now. Open the roof again to retry." }));
      if (!on) return;
      setDrawn(res);
      if (!res.ok) return;
      const s = res.drawing.photo ? await ask("/api/admin/roof-diagram/start", { method: "POST", body: JSON.stringify({ id: measurementId }) }) : await ask(`/api/admin/roof-diagram/status?id=${encodeURIComponent(measurementId)}`);
      if (!on) return;
      if (!s.ok) { setNote(s.error); setState({ status: NO_JOB, hasDraft: false, saved: false }); return; }
      take(s);
      if (s.status.state !== "running" && (s.saved || s.hasDraft)) await loadLines();
    })();
    return () => { on = false; };
  }, [measurementId, take, loadLines]);

  // while it draws: where it is, every few seconds; the lines when it is done
  const running = state?.status.state === "running";
  useEffect(() => {
    if (!running) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const s = await ask(`/api/admin/roof-diagram/status?id=${encodeURIComponent(measurementId)}`);
      if (!on) return;
      if (s.ok) {
        take(s);
        if (s.status.state !== "running") { if (s.hasDraft || s.saved) await loadLines(); return; }
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { on = false; clearTimeout(timer); clearInterval(tick); };
  }, [running, measurementId, take, loadLines]);

  const drawAgain = async () => {
    setAgain(false);
    setNote(null);
    const s = await ask("/api/admin/roof-diagram/start", { method: "POST", body: JSON.stringify({ id: measurementId, again: true }) });
    if (!s.ok) { setNote(s.error); return; }
    setMode("view");
    take(s);
  };

  const status = state?.status ?? NO_JOB;
  const seconds = running ? heard.seconds + Math.max(0, Math.round((Math.max(now, heard.at) - heard.at) / 1000)) : status.seconds;
  const drawing = drawn?.ok ? drawn.drawing : null;
  const shown = lines && lines !== "none" ? lines : null;

  return (
    <div className="card" data-roof-diagram-preview data-roof-diagram-state={!drawn || !state ? "opening" : running ? "running" : shown ? "ready" : status.state}>
      <div className="card-head">
        <div className="card-title">Roof diagram</div>
        <span className="chip wait">Admin preview</span>
      </div>
      <p className={r.note} style={{ margin: "0 0 14px" }}>
        Only platform admins see this card. The estimate above is priced from the measurement and does not wait for this: the diagram is drawn separately, on the roof&apos;s photo, line by line.
      </p>
      {!drawn ? <p className={r.busy} role="status">Getting the roof&apos;s photo…</p> : null}
      {drawn && !drawn.ok ? (
        <p className={r.fail} role="alert" data-roof-diagram-error>
          {drawn.error}
        </p>
      ) : null}

      {drawing && running ? <Waiting id={measurementId} drawing={drawing} status={status} seconds={seconds} /> : null}

      {drawing && state && !running && mode === "view" ? (
        <>
          {shown ? (
            <DiagramView id={measurementId} drawing={drawing} lines={shown} />
          ) : status.state === "failed" ? (
            <p className={r.fail} role="alert" data-roof-diagram-failed>
              The diagram was not finished: {status.error}
            </p>
          ) : !drawing.photo ? (
            <p className={r.note} data-roof-diagram-nophoto>There is no aerial photo of this roof to draw on, so the diagram cannot be drawn. The estimate is not affected.</p>
          ) : lines === "none" || !state.hasDraft ? (
            <p className={r.note}>No diagram is on file for this roof yet.</p>
          ) : (
            <p className={r.busy} role="status">Opening the diagram…</p>
          )}
          <div className={r.traceFoot}>
            <span className={r.traceStatus} data-roof-diagram-from>
              {shown
                ? shown.from === "saved"
                  ? `Corrected by hand · saved ${dateWords(shown.when)}${shown.by ? ` by ${shown.by}` : ""} · ${shown.body.lines.length} lines`
                  : `Drawn automatically ${dateWords(shown.when)} · ${shown.body.lines.length} lines${shown.report ? ` · took ${clock(shown.report.seconds)}` : ""}${shown.alsoSaved ? ` · the drawing saved ${dateWords(shown.alsoSaved)} is kept until this one is saved` : ""}`
                : ""}
            </span>
            <div className={r.traceActions}>
              {again ? (
                <>
                  <span className={r.traceStatus}>Draw it again? About 3–5 minutes and 50¢–$1 of AI.</span>
                  <button type="button" className="btn btn-primary btn--sm" onClick={drawAgain} data-roof-diagram-again-yes>Draw</button>
                  <button type="button" className="btn btn-ghost btn--sm" onClick={() => setAgain(false)}>Cancel</button>
                </>
              ) : (
                <>
                  {shown ? (
                    <button type="button" className="btn btn-ghost btn--sm" onClick={() => setMode("edit")} data-roof-diagram-edit>
                      Correct the lines
                    </button>
                  ) : null}
                  {drawing.photo ? (
                    <button type="button" className="btn btn-ghost btn--sm" onClick={() => (shown ? setAgain(true) : drawAgain())} data-roof-diagram-again>
                      {shown ? "Draw it again" : status.state === "failed" ? "Try again" : "Draw the diagram"}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
          {shown?.report && shown.from === "auto" ? <HowDrawn report={shown.report} /> : null}
        </>
      ) : null}

      {drawing && state && !running && mode === "edit" ? (
        <div data-roof-diagram-editing>
          <div className={r.tools}>
            <button type="button" className="btn btn-ghost btn--sm" onClick={async () => { await loadLines(); setMode("view"); }} data-roof-diagram-back>
              ← Back to the diagram
            </button>
            <span className={r.caption}>Fix what is off, then Save · the saved drawing is the one shown</span>
          </div>
          <RoofTraceEditor id={measurementId} drawing={drawing} preferAuto />
        </div>
      ) : null}

      {note ? <p className={r.fail} role="alert" style={{ marginTop: 10 }} data-roof-diagram-note>{note}</p> : null}

      {drawing ? (
        <details className={r.notes} data-roof-diagram-more>
          <summary>More: the height-map drawing, the facets table and the roof report (test)</summary>
          <div style={{ marginTop: 14 }}>
            <RoofLabStage id={measurementId} drawing={drawing} startView="facets" />
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** While the server draws: the roof's photo, taken aside, with where the drawing is. */
function Waiting({ id, drawing, status, seconds }: { id: string; drawing: RoofLabDrawing; status: JobStatus; seconds: number }) {
  const win = drawing.window;
  const share = Math.max(0.02, Math.min(1, stepShare(status.step)));
  return (
    <div data-roof-diagram-waiting>
      <div className={r.diagWait} role="status" aria-live="polite">
        <div className={r.diagWaitHead}>
          <span className={r.caption}>Preparing the diagram</span>
          <span className={r.diagClock} data-roof-diagram-clock>{clock(seconds)}</span>
        </div>
        <p className={r.diagStep} data-roof-diagram-step>{stepWords(status.step)}</p>
        <div className={r.diagBar} aria-hidden="true">
          <span style={{ width: `${Math.round(share * 100)}%` }} />
        </div>
        <p className={r.autoParts}>
          The estimate above is ready to use. The diagram is drawn on its own: the whole roof first, then each part close up, then every hip, valley and ridge one by one. It takes about 3 to 5 minutes. You can keep working or leave this page — it goes on, and the diagram shows here when it is done.
        </p>
      </div>
      {drawing.photo ? (
        <div className={`${r.traceStage} ${r.diagDim}`} style={{ aspectRatio: `${win.widthM} / ${win.heightM}`, marginTop: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrlOf(id, drawing)} alt="The roof's aerial photo, waiting for its lines" className={r.sheet} />
        </div>
      ) : null}
    </div>
  );
}

const photoUrlOf = (id: string, drawing: RoofLabDrawing) =>
  drawing.photo ? `/api/admin/roof-lab/picture?id=${encodeURIComponent(id)}&kind=photo${drawing.photoFrom ? `&from=${drawing.photoFrom}` : ""}` : `/api/admin/roof-lab/picture?id=${encodeURIComponent(id)}&kind=relief`;

interface Box { x: number; y: number; w: number; h: number }

/** The finished diagram: the lines on the photo, to look at — zoom and drag, nothing to change here. */
function DiagramView({ id, drawing, lines }: { id: string; drawing: RoofLabDrawing; lines: Lines }) {
  const win = drawing.window;
  const full: Box = useMemo(() => ({ x: 0, y: 0, w: win.widthM, h: win.heightM }), [win.widthM, win.heightM]);
  const [box, setBox] = useState<Box>(full);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ sx: number; sy: number; from: Box } | null>(null);
  const pts = useMemo(() => lines.body.points.map((p) => toWindow(p, win)), [lines, win]);
  const kinds = TRACE_TYPES.filter((t) => lines.body.lines.some((l) => l.type === t));
  const zoom = (f: number) =>
    setBox((v) => {
      const w = Math.min(full.w, Math.max(full.w / 12, v.w * f)), h = (w * full.h) / full.w;
      const cx = v.x + v.w / 2, cy = v.y + v.h / 2;
      return { x: Math.min(Math.max(cx - w / 2, 0), full.w - w), y: Math.min(Math.max(cy - h / 2, 0), full.h - h), w, h };
    });
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, sy: e.clientY, from: box };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current, el = svgRef.current;
    if (!d || !el) return;
    const k = d.from.w / Math.max(1, el.getBoundingClientRect().width);
    setBox({ ...d.from, x: Math.min(Math.max(d.from.x - (e.clientX - d.sx) * k, 0), full.w - d.from.w), y: Math.min(Math.max(d.from.y - (e.clientY - d.sy) * k, 0), full.h - d.from.h) });
  };
  const onUp = () => { drag.current = null; };

  return (
    <div data-roof-diagram-view data-roof-diagram-lines={lines.body.lines.length} data-roof-diagram-source={lines.from}>
      <div className={r.tools}>
        <div className={r.seg} role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoom(1 / 1.6)} aria-label="Zoom in">+</button>
          <button type="button" onClick={() => zoom(1.6)} aria-label="Zoom out">−</button>
          <button type="button" onClick={() => setBox(full)}>Fit</button>
        </div>
        <span className={r.caption}>The roof&apos;s lines on its photo · drag to move around</span>
      </div>
      <div className={r.traceStage} style={{ aspectRatio: `${win.widthM} / ${win.heightM}` }}>
        <svg ref={svgRef} className={`${r.traceSvg} ${r.diagSvg}`} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} role="img" aria-label={`The roof's aerial photo with its ${lines.body.lines.length} lines`}>
          <image href={photoUrlOf(id, drawing)} x={0} y={0} width={win.widthM} height={win.heightM} preserveAspectRatio="none" />
          {lines.body.lines.map((l, i) => {
            const a = pts[l.a], b = pts[l.b];
            return <line key={`u${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={l.eave ? EDGE_COLOR.EAVE : "#ffffff"} strokeOpacity={0.92} strokeWidth={l.eave ? 8 : 6} strokeLinecap="round" vectorEffect="non-scaling-stroke" />;
          })}
          {lines.body.lines.map((l, i) => {
            const a = pts[l.a], b = pts[l.b];
            return <line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={EDGE_COLOR[l.type]} strokeWidth={3.2} strokeLinecap="round" strokeDasharray={EDGE_DASH[l.type]} vectorEffect="non-scaling-stroke" data-roof-diagram-line={l.type} />;
          })}
        </svg>
      </div>
      <ul className={r.legend} aria-label="What each line is">
        {kinds.map((t) => (
          <li key={t}>
            <svg className={r.key} viewBox="0 0 30 6" aria-hidden="true">
              <line x1={1} y1={3} x2={29} y2={3} stroke={EDGE_COLOR[t]} strokeWidth={3.2} strokeLinecap="round" strokeDasharray={EDGE_DASH[t]} />
            </svg>
            {MANY[t]}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the automatic drawing took (for the admin testing it). */
function HowDrawn({ report: p }: { report: AutoDrawReport }) {
  const parts = [
    p.model,
    `${p.rounds} whole-roof pass${p.rounds === 1 ? "" : "es"}`,
    p.closeUps ? `${p.closeUpsUsed ?? 0} of ${p.closeUps} close-ups used` : "no close-ups",
    p.lineChecks ? `${p.lineChecksUsed ?? 0} of ${p.lineChecks} lines run one by one (${p.linesMoved ?? 0} moved, ${p.linesDropped ?? 0} taken out, ${p.linesRetyped ?? 0} renamed)` : "lines not run one by one",
    `${clock(p.seconds)}`,
    `${Math.round((p.tokensIn + p.tokensOut) / 1000)}k tokens ≈ ${p.cents < 1 ? "<1" : Math.round(p.cents)}¢`,
    `${p.photoFrom === "eagleview" ? "EagleView" : "Google"} photo`,
  ];
  return (
    <details className={r.notes} data-roof-diagram-how>
      <summary>How it was drawn</summary>
      <p className={r.autoParts} style={{ marginTop: 8 }}>{parts.join(" · ")}</p>
      {p.notes.length ? <p className={r.autoParts}>Notes: {p.notes.join(" · ")}</p> : null}
      {p.notRoof.length ? <p className={r.autoParts}>Left out as not roof: {p.notRoof.join("; ")}</p> : null}
    </details>
  );
}
