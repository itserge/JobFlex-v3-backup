"use client";
// What the pencil shows while it draws (2026-11-16, redone): the line so far in the area's colour (it follows the
// pointer — there is no rubber band to it), the way back to the start dashed, the area it would make lightly filled,
// the start a white dot that grows when the pointer comes back near it, the square feet by the line's end, and a bar
// that says how to finish: double-click (or come back to the start), Escape to cancel. Over either map; never in the
// way of a press.
import * as React from "react";
import s from "./lawn.module.css";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import type { PencilMode, PencilState, Projection } from "./use-pencil";
import { KIND_TOOL, PENCIL_INK, SHAPE_STYLE } from "./shape-style";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** The overlay's words, when the host speaks another language (the lawn estimator's EN / ES). */
export type OverlayWords = { tool: Record<"lawn" | "bed" | "cut" | "clear", string>; sqft: string; finish: string; cancel: string; lot: string; atStart: string; reshaping: string; reshapeHint: string; done: string };
const EN_WORDS: OverlayWords = { tool: KIND_TOOL, sqft: "sq ft", finish: "Double-click to finish · Esc cancels", cancel: "Cancel", lot: "Lot line", atStart: "Back at the start — it closes", reshaping: "Reshaping", reshapeHint: "Click its edge, run the line out or in, back to the edge", done: "Done" };
const pts = (p: Pt[]) => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");

export function PencilOverlay({
  state,
  proj,
  mode,
  view,
  targetName,
  onCancel,
  onDoneReshape,
  words,
}: {
  state: PencilState;
  proj: Projection | null;
  mode: PencilMode | null;
  /** The map's view: a move redraws the line where it now is. */
  view: number;
  targetName?: string;
  onCancel: () => void;
  onDoneReshape: () => void;
  words?: OverlayWords;
}) {
  void view;
  const t = words ?? EN_WORDS;
  const toPx = (ll: LatLng) => proj?.toPx(ll) ?? null;
  const line = state.draft.map(toPx).filter((q): q is Pt => !!q);
  const ink = mode ? PENCIL_INK[mode] : "#ffffff";
  const fill = mode === "lawn" || mode === "bed" || mode === "cut" || mode === "clear" ? SHAPE_STYLE[mode].fill : "#ffffff";
  const first = line[0];
  const last = line[line.length - 1];
  const areaMode = mode === "lawn" || mode === "bed" || mode === "cut" || mode === "clear" || mode === "lot";
  const drawing = line.length > 0;
  return (
    <>
      <svg className={s.pencilSvg} aria-hidden="true" data-lawn-pencil-line={line.length}>
        {line.length >= 3 && mode !== "reshape" ? <polygon points={pts(line)} fill={fill} fillOpacity={0.22} stroke="none" /> : null}
        {first && last && line.length >= 3 && mode !== "reshape" ? <line x1={last.x} y1={last.y} x2={first.x} y2={first.y} stroke="#ffffff" strokeOpacity={0.75} strokeWidth={1.5} strokeDasharray="3 5" /> : null}
        {line.length >= 2 ? (
          <>
            <polyline points={pts(line)} fill="none" stroke="#0f172a" strokeOpacity={0.55} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={pts(line)} fill="none" stroke={ink} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : null}
        {first ? <circle cx={first.x} cy={first.y} r={state.nearStart ? 11 : 6} fill="#ffffff" stroke="#0f172a" strokeWidth={2} data-lawn-pencil-start={`${first.x.toFixed(1)},${first.y.toFixed(1)}`} /> : null}
        {last && line.length > 1 ? <circle cx={last.x} cy={last.y} r={4} fill={ink} stroke="#0f172a" strokeWidth={1.5} /> : null}
      </svg>
      {last && state.sqft ? (
        <div className={s.drawChip} style={{ left: last.x + 14, top: last.y + 14 }} data-lawn-pencil-chip>
          {state.nearStart ? `${t.atStart} · ` : ""}
          {fmt(state.sqft)} {t.sqft}
        </div>
      ) : null}
      {mode === "reshape" ? (
        <div className={s.drawBar} data-lawn-reshape-bar data-pencil-skip>
          <span className={s.drawBarWords}>
            {t.reshaping} <b>{targetName}</b>
            <span className={s.drawBarHint}>{t.reshapeHint}</span>
          </span>
          <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={onDoneReshape} data-lawn-reshape-done>
            {t.done}
          </button>
        </div>
      ) : areaMode && drawing ? (
        <div className={s.drawBar} data-lawn-draw-bar data-pencil-skip>
          <span className={s.drawBarWords}>
            <i className={s.drawDot} style={{ background: mode === "lot" ? PENCIL_INK.lot : fill }} />
            {mode === "lot" ? t.lot : t.tool[mode as "lawn" | "bed" | "cut" | "clear"]}
            {state.sqft ? <b className={s.drawBarNum}> · {fmt(state.sqft)} {t.sqft}</b> : null}
            <span className={s.drawBarHint}>{t.finish}</span>
          </span>
          <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={onCancel} data-lawn-draw-cancel>
            {t.cancel}
          </button>
        </div>
      ) : null}
    </>
  );
}
