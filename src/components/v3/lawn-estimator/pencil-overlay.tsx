"use client";
// What the pencil shows while it draws (2026-11-16): the line so far in the area's colour, the side to the pointer and
// the way back to the start dashed, the area it would make lightly filled, a ring where the line goes onto another
// edge, the start ready to close on, the feet and square feet by the pointer, and a bar with Lock, Back a stroke and
// Cancel. Over either map; never in the way of a press.
import * as React from "react";
import s from "./lawn.module.css";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import { PENCIL } from "@/lib/lawn/pencil";
import type { PencilMode, PencilState, Projection } from "./use-pencil";
import { KIND_TOOL, PENCIL_INK, SHAPE_STYLE } from "./shape-style";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const pts = (p: Pt[]) => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");

export function PencilOverlay({
  state,
  proj,
  mode,
  view,
  targetName,
  onLock,
  onBack,
  onCancel,
  onDoneReshape,
}: {
  state: PencilState;
  proj: Projection | null;
  mode: PencilMode | null;
  /** The map's view counter: a move redraws the line where it now is. */
  view: number;
  targetName?: string;
  onLock: () => void;
  onBack: () => void;
  onCancel: () => void;
  onDoneReshape: () => void;
}) {
  void view;
  const p = proj;
  const toPx = (ll: LatLng) => p?.toPx(ll) ?? null;
  const line = state.draft.map(toPx).filter((q): q is Pt => !!q);
  const cur = state.cursor ? toPx(state.cursor) : null;
  const ink = mode ? PENCIL_INK[mode] : "#ffffff";
  const fill = mode === "lawn" || mode === "bed" || mode === "cut" ? SHAPE_STYLE[mode].fill : "#ffffff";
  const first = line[0];
  const last = line[line.length - 1];
  const closable = !!(first && cur && line.length >= 3 && Math.hypot(cur.x - first.x, cur.y - first.y) <= PENCIL.closePx);
  const preview = cur && !state.down ? [...line, cur] : line;
  const areaMode = mode === "lawn" || mode === "bed" || mode === "cut" || mode === "lot";
  return (
    <>
      <svg className={s.pencilSvg} aria-hidden="true">
        {preview.length >= 3 && mode !== "reshape" ? <polygon points={pts(preview)} fill={fill} fillOpacity={0.22} stroke="none" /> : null}
        {line.length >= 2 ? (
          <>
            <polyline points={pts(line)} fill="none" stroke="#0f172a" strokeOpacity={0.55} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={pts(line)} fill="none" stroke={ink} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : null}
        {last && cur && !state.down ? <line x1={last.x} y1={last.y} x2={cur.x} y2={cur.y} stroke={ink} strokeWidth={2} strokeDasharray="6 5" /> : null}
        {first && line.length >= 3 && mode !== "reshape" ? (
          <line x1={(cur && !state.down ? cur : last).x} y1={(cur && !state.down ? cur : last).y} x2={first.x} y2={first.y} stroke="#ffffff" strokeOpacity={0.7} strokeWidth={1.5} strokeDasharray="3 5" />
        ) : null}
        {first && mode !== "reshape" ? <circle cx={first.x} cy={first.y} r={closable ? 9 : 6} fill="#ffffff" stroke="#0f172a" strokeWidth={2} /> : null}
        {cur && state.snapped ? <circle cx={cur.x} cy={cur.y} r={7} fill="none" stroke="#22d3ee" strokeWidth={3} /> : null}
      </svg>
      {cur && line.length && !state.down ? (
        <div className={s.drawChip} style={{ left: cur.x + 14, top: cur.y + 14 }} data-lawn-pencil-chip>
          {closable ? "Lift here to lock · " : ""}
          {fmt(state.sideFt)} ft{state.sqft ? ` · ${fmt(state.sqft)} sq ft` : ""}
        </div>
      ) : null}
      {mode === "reshape" ? (
        <div className={s.drawBar} data-lawn-reshape-bar data-pencil-skip>
          <span className={s.drawBarWords}>
            Reshaping <b>{targetName}</b>
            <span className={s.drawBarHint}>Draw from its edge, out or in, back to its edge</span>
          </span>
          <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={onDoneReshape} data-lawn-reshape-done>
            Done
          </button>
        </div>
      ) : areaMode && line.length ? (
        <div className={s.drawBar} data-lawn-draw-bar data-pencil-skip>
          <span className={s.drawBarWords}>
            <i className={s.drawDot} style={{ background: mode === "lot" ? PENCIL_INK.lot : fill }} />
            {mode === "lot" ? "Lot line" : KIND_TOOL[mode as "lawn" | "bed" | "cut"]}
            {state.sqft || line.length >= 3 ? <b className={s.drawBarNum}> · {fmt(state.sqft)} sq ft</b> : null}
            <span className={s.drawBarHint}>{line.length >= 3 ? "Double-click to lock" : "Keep drawing round it"}</span>
          </span>
          <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={onLock} disabled={line.length < 3} data-lawn-draw-finish>
            Lock it
          </button>
          <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={onBack} data-lawn-draw-back>
            Back a stroke
          </button>
          <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={onCancel} data-lawn-draw-cancel>
            Cancel
          </button>
        </div>
      ) : null}
    </>
  );
}
