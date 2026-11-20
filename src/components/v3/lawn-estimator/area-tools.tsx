"use client";
// WHAT CAN BE DONE TO AN AREA, ON THE MAP ITSELF (2026-11-20 — owner: "make drawing tool work better and make better
// to delete drawings"). Until now an area was deleted two steps away from where it was seen: tap it, find its row
// under the map, open it, Delete. Now, over either map (Google's or the USDA photo):
//   the picked area carries a small bar at its top — its name and size, Fix the edge, Delete — and Delete (or the
//     Delete / Backspace key) takes it off at once; Undo brings it back;
//   the picked area can be DRAGGED to where it belongs (an outline read from the USDA photo can sit a few feet off on
//     Google's picture): press on it, move, let go;
//   with the Eraser in hand every tap on an area deletes it (the maps' own tap handlers call onErase);
//   on ground drawn to clear, every tree the photo found is marked where it stands, ringed by its size — so the count
//     on the price card can be checked against the picture.
// Positions come through the map's own projection (the stage's pixels, the shell's CSS zoom divided out), like the
// pencil's. The press is taken in the capture phase, so the map under it never starts a pan while an area is dragged.
import * as React from "react";
import { Pencil, Trash2 } from "lucide-react";
import s from "./lawn.module.css";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import type { LawnShape } from "@/lib/lawn/shapes";
import { hostZoom, localPoint, type Projection } from "./use-pencil";
import { SHAPE_STYLE } from "./shape-style";

export type AreaToolWords = { fix: string; del: string; sqft: string; dragHint: string; tree: (ft: number) => string };
const EN: AreaToolWords = { fix: "Fix the edge", del: "Delete", sqft: "sq ft", dragHint: "Drag it to move it", tree: (ft) => `About ${ft} ft tall` };

export type TreeMark = { at: LatLng; ft: number };

const inside = (p: Pt, r: Pt[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].y > p.y !== r[j].y > p.y && p.x < ((r[j].x - r[i].x) * (p.y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c;
  return c;
};
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function AreaTools({
  surface,
  proj,
  view,
  active,
  shape,
  sqft,
  trees,
  onMove,
  onDelete,
  onFix,
  words,
}: {
  /** The element the map fills (the pencil's surface). */
  surface: React.RefObject<HTMLDivElement | null>;
  proj: Projection | null;
  /** Changes whenever the map's view does. */
  view: number;
  /** The hand is in hand (no pencil, no eraser, no outline tap): the picked area can be dragged and its bar shows. */
  active: boolean;
  /** The picked area. */
  shape: LawnShape | null;
  sqft: number;
  /** The trees found on ground drawn to clear. */
  trees: TreeMark[];
  onMove?: (id: string, ring: LatLng[]) => void;
  onDelete?: (id: string) => void;
  onFix?: (id: string) => void;
  words?: Partial<AreaToolWords>;
}) {
  void view;
  const t = { ...EN, ...(words ?? {}) };
  const live = React.useRef({ proj, active, shape, onMove });
  React.useEffect(() => {
    live.current = { proj, active, shape, onMove };
  });
  // The drag under way: how far the area has been carried (map degrees), shown as it goes.
  const [carry, setCarry] = React.useState<{ dLat: number; dLng: number } | null>(null);
  const drag = React.useRef<{ id: number; from: Pt; start: LatLng; moved: boolean; z: number } | null>(null);

  React.useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const skip = (e: Event) => !!(e.target as Element | null)?.closest?.("[data-pencil-skip]");
    const down = (e: PointerEvent) => {
      const L = live.current;
      if (!L.active || !L.shape || !L.proj || !L.onMove || e.button !== 0 || !e.isPrimary || skip(e)) return;
      const z = hostZoom(el);
      const p = localPoint(el, e, z);
      const ring = L.shape.ring.map((q) => L.proj!.toPx(q)).filter((q): q is Pt => !!q);
      if (ring.length < 3 || !inside(p, ring)) return;
      const start = L.proj.toLL(p);
      if (!start) return;
      // The area is taken, not the map: the map under it never sees this press.
      e.stopPropagation();
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      drag.current = { id: e.pointerId, from: p, start, moved: false, z };
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      e.stopPropagation();
      e.preventDefault();
      const p = localPoint(el, e, d.z);
      if (!d.moved && Math.hypot(p.x - d.from.x, p.y - d.from.y) < 5) return;
      d.moved = true;
      const at = live.current.proj?.toLL(p);
      if (at) setCarry({ dLat: at.lat - d.start.lat, dLng: at.lng - d.start.lng });
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      el.releasePointerCapture?.(e.pointerId);
      e.stopPropagation();
      const L = live.current;
      const at = d.moved ? L.proj?.toLL(localPoint(el, e, d.z)) : null;
      setCarry(null);
      if (at && L.shape && L.onMove) {
        const dLat = at.lat - d.start.lat;
        const dLng = at.lng - d.start.lng;
        L.onMove(L.shape.id, L.shape.ring.map((q) => ({ lat: q.lat + dLat, lng: q.lng + dLng })));
      }
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    // A press the browser takes back (a phone's own scroll starting, a second finger) moves nothing.
    const cancel = (e: PointerEvent) => {
      if (!drag.current || e.pointerId !== drag.current.id) return;
      drag.current = null;
      setCarry(null);
    };
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", cancel, true);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", up, true);
      el.removeEventListener("pointercancel", cancel, true);
    };
  }, [surface]);

  const toPx = (ll: LatLng) => proj?.toPx(ll) ?? null;
  const ring = shape ? shape.ring.map(toPx).filter((q): q is Pt => !!q) : [];
  const moved = shape && carry ? shape.ring.map((q) => toPx({ lat: q.lat + carry.dLat, lng: q.lng + carry.dLng })).filter((q): q is Pt => !!q) : [];
  // The bar sits over the area's top, kept on the map.
  let bar: { x: number; y: number } | null = null;
  if (active && shape && ring.length >= 3 && !carry) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    for (const q of ring) {
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y);
    }
    const w = surface.current?.clientWidth ?? 0;
    const h = surface.current?.clientHeight ?? 0;
    // Clear of the tool plate — down the map's left at a desk, across its top on a phone — and of the tally and the
    // note along the top: the bar is never under them, where its buttons could not be pressed.
    const phone = w < 560;
    const half = phone ? 150 : 165;
    const left = phone ? half + 4 : 190 + half;
    const top = phone ? 176 : 150;
    if (w && h) bar = { x: Math.max(left, Math.min(Math.max(left, w - half - 4), (x0 + x1) / 2)), y: Math.max(top, Math.min(h - 30, y0 - 12)) };
  }
  const marks = trees.map((m) => ({ m, p: toPx(m.at) })).filter((x): x is { m: TreeMark; p: Pt } => !!x.p);
  return (
    <>
      <svg className={s.pencilSvg} aria-hidden="true" data-lawn-trees={marks.length}>
        {marks.map(({ m, p }, i) => {
          const r = m.ft >= 60 ? 9 : m.ft >= 25 ? 7 : 5;
          return (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={r + 1.5} fill="none" stroke="#0f172a" strokeOpacity={0.6} strokeWidth={3.5} />
              <circle cx={p.x} cy={p.y} r={r} fill="none" stroke="#fecaca" strokeWidth={2} />
              <circle cx={p.x} cy={p.y} r={1.8} fill="#fecaca" />
              <title>{t.tree(m.ft)}</title>
            </g>
          );
        })}
        {moved.length >= 3 && shape ? (
          <polygon points={moved.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ")} fill={SHAPE_STYLE[shape.kind].fill} fillOpacity={0.35} stroke="#ffffff" strokeWidth={2.5} strokeDasharray="6 4" strokeLinejoin="round" data-lawn-area-carry />
        ) : null}
      </svg>
      {bar && shape ? (
        <div className={s.selBar} style={{ left: bar.x, top: bar.y }} data-lawn-sel-bar data-pencil-skip>
          <span className={s.selBarName}>
            <i style={{ background: SHAPE_STYLE[shape.kind].fill }} />
            <b>{shape.name}</b>
            <span>
              {fmt(sqft)} {t.sqft}
            </span>
          </span>
          {onFix ? (
            <button type="button" onClick={() => onFix(shape.id)} title={t.fix} data-lawn-sel-fix>
              <Pencil size={14} aria-hidden="true" /> {t.fix}
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" className={s.selBarDel} onClick={() => onDelete(shape.id)} title={`${t.del} (Delete)`} data-lawn-sel-delete>
              <Trash2 size={14} aria-hidden="true" /> {t.del}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
