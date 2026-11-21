"use client";
// What the pencil shows while it draws (2026-11-16, redone): the line so far in the area's colour (it follows the
// pointer — there is no rubber band to it), the way back to the start dashed, the area it would make lightly filled,
// the start a white dot that grows when the pointer comes back near it, the square feet by the line's end, and a bar
// that says how to finish: double-click (or come back to the start), Escape to cancel. Over either map; never in the
// way of a press. With a pencil in hand the bar also carries the way it draws — Free hand, or Straight sides (each
// click a corner; 2026-11-20) — and with Straight sides the line stretches from the last corner to the pointer.
import * as React from "react";
import s from "./lawn.module.css";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import type { PencilMode, PencilState, Projection } from "./use-pencil";
import { KIND_TOOL, PENCIL_INK, SHAPE_STYLE } from "./shape-style";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** The overlay's words, when the host speaks another language (the lawn estimator's EN / ES). */
export type OverlayWords = {
  tool: Record<"lawn" | "bed" | "cut" | "clear", string>;
  sqft: string;
  finish: string;
  cancel: string;
  lot: string;
  atStart: string;
  reshaping: string;
  reshapeHint: string;
  done: string;
  /** The two ways the pencil draws, and how a straight-sided area is finished. */
  free?: string;
  straight?: string;
  finishStraight?: string;
  how?: string;
};
const EN_WORDS: OverlayWords = {
  tool: KIND_TOOL,
  sqft: "sq ft",
  finish: "Double-click to finish · Esc cancels",
  cancel: "Cancel",
  lot: "Lot line",
  atStart: "Back at the start — it closes",
  reshaping: "Reshaping",
  reshapeHint: "Click its edge, run the line out or in, back to the edge",
  done: "Done",
  free: "Free hand",
  straight: "Straight sides",
  finishStraight: "Click each corner · double-click to finish",
  how: "How the pencil draws",
};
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
  straight = false,
  onStraight,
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
  /** Straight sides is picked; with `onStraight` the bar offers the choice. */
  straight?: boolean;
  onStraight?: (straight: boolean) => void;
}) {
  void view;
  const t = { ...EN_WORDS, ...(words ?? {}) };
  const toPx = (ll: LatLng) => proj?.toPx(ll) ?? null;
  const line = state.draft.map(toPx).filter((q): q is Pt => !!q);
  const ink = mode ? PENCIL_INK[mode] : "#ffffff";
  const kindMode = mode && mode !== "lot" && mode !== "reshape" ? mode : null;
  const fill = kindMode ? SHAPE_STYLE[kindMode].fill : "#ffffff";
  const first = line[0];
  const last = line[line.length - 1];
  const areaMode = !!kindMode || mode === "lot";
  const drawing = line.length > 0;
  // Straight sides: the stretch from the last corner to the pointer, and the area as it would close from there.
  const hover = state.hover ? toPx(state.hover) : null;
  const round = hover ? [...line, hover] : line;
  const tip = hover ?? last;
  return (
    <>
      <svg className={s.pencilSvg} aria-hidden="true" data-lawn-pencil-line={line.length}>
        {round.length >= 3 && mode !== "reshape" ? <polygon points={pts(round)} fill={fill} fillOpacity={0.22} stroke="none" /> : null}
        {first && tip && round.length >= 3 && mode !== "reshape" ? <line x1={tip.x} y1={tip.y} x2={first.x} y2={first.y} stroke="#ffffff" strokeOpacity={0.75} strokeWidth={1.5} strokeDasharray="3 5" /> : null}
        {last && hover ? (
          <>
            <line x1={last.x} y1={last.y} x2={hover.x} y2={hover.y} stroke="#0f172a" strokeOpacity={0.55} strokeWidth={6} strokeLinecap="round" />
            <line x1={last.x} y1={last.y} x2={hover.x} y2={hover.y} stroke={ink} strokeWidth={3} strokeLinecap="round" data-lawn-pencil-stretch />
          </>
        ) : null}
        {line.length >= 2 ? (
          <>
            <polyline points={pts(line)} fill="none" stroke="#0f172a" strokeOpacity={0.55} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={pts(line)} fill="none" stroke={ink} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : null}
        {first ? <circle cx={first.x} cy={first.y} r={state.nearStart ? 11 : 6} fill="#ffffff" stroke="#0f172a" strokeWidth={2} data-lawn-pencil-start={`${first.x.toFixed(1)},${first.y.toFixed(1)}`} /> : null}
        {last && line.length > 1 ? <circle cx={last.x} cy={last.y} r={4} fill={ink} stroke="#0f172a" strokeWidth={1.5} /> : null}
        {/* Straight sides: every corner set so far is a small square, so it is plain where the sides turn. */}
        {straight && mode !== "reshape" ? line.slice(1).map((q, i) => <rect key={i} x={q.x - 3.5} y={q.y - 3.5} width={7} height={7} fill="#ffffff" stroke="#0f172a" strokeWidth={1.5} />) : null}
      </svg>
      {tip && state.sqft ? (
        <div className={s.drawChip} style={{ left: tip.x + 14, top: tip.y + 14 }} data-lawn-pencil-chip>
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
      ) : areaMode && (drawing || (onStraight && kindMode)) ? (
        <div className={s.drawBar} data-lawn-draw-bar={drawing ? "" : undefined} data-lawn-pencil-bar data-pencil-skip>
          <span className={s.drawBarWords}>
            <i className={s.drawDot} style={{ background: mode === "lot" ? PENCIL_INK.lot : fill }} />
            {mode === "lot" ? t.lot : t.tool[mode as "lawn" | "bed" | "cut" | "clear"]}
            {state.sqft ? <b className={s.drawBarNum}> · {fmt(state.sqft)} {t.sqft}</b> : null}
            {drawing ? <span className={s.drawBarHint}>{straight ? t.finishStraight : t.finish}</span> : null}
          </span>
          {onStraight && kindMode ? (
            <span className={s.drawHow} role="group" aria-label={t.how} data-lawn-draw-how={straight ? "straight" : "free"}>
              <button type="button" className={!straight ? s.drawHowOn : ""} aria-pressed={!straight} onClick={() => onStraight(false)} data-lawn-draw-free>
                <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 9c2-7 4-7 5-3s3 4 4 0 3-4 5-1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                {t.free}
              </button>
              <button type="button" className={straight ? s.drawHowOn : ""} aria-pressed={straight} onClick={() => onStraight(true)} data-lawn-draw-straight>
                <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M2 10 4 2h9l1 8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" /></svg>
                {t.straight}
              </button>
            </span>
          ) : null}
          {drawing ? (
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={onCancel} data-lawn-draw-cancel>
              {t.cancel}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
