"use client";
// THE PENCIL ON THE MAP (2026-11-16). Hold and draw round the grass (or the bark, or what isn't mowed): the line
// follows the hand. Lift and carry on — the next stroke joins on with a straight side, and a single click is a
// straight side to there, for a drive or a fence. Double-click (or Enter, or Lock) closes the area and locks it; coming
// back to where it started closes it by itself. Lines drawn along another area's edge or the lot line go onto it. With
// Reshape, one stroke from a locked area's edge back to its edge redraws that stretch. Space held = move the map.
// Works over any map that can say where a point is on the screen (`proj`): Google's satellite or the USDA photo. The
// events are taken in the capture phase on the surface, so the map under it never starts a drag while drawing.
import * as React from "react";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import { areaPx, closesAt, lengthPx, PENCIL, reshapeRing, snapPoint, tidyRing } from "@/lib/lawn/pencil";
import { pathFt, ringSqft } from "@/lib/lawn/shapes";

export type Projection = { toPx: (ll: LatLng) => Pt | null; toLL: (p: Pt) => LatLng | null };
/** What the pencil draws: an area of a kind, the lot line, or a reshape of the selected area. */
export type PencilMode = "lawn" | "bed" | "cut" | "lot" | "reshape";

type Opts = {
  /** The element the map fills; pointer positions are measured from its box, which is the projection's. */
  surface: React.RefObject<HTMLDivElement | null>;
  mode: PencilMode | null;
  proj: Projection | null;
  /** Bumped by the map whenever the view moves, so cached screen positions are recomputed. */
  view: number;
  /** The other areas and the lot line, for the line to go onto. */
  snapRings: LatLng[][];
  /** The area being reshaped. */
  target: LatLng[] | null;
  onLock: (ring: LatLng[]) => void;
  onReshape: (ring: LatLng[]) => void;
  onNote: (words: string) => void;
  /** Escape with nothing drawn: put the pencil down. */
  onPutDown: () => void;
};

export type PencilState = {
  draft: LatLng[];
  cursor: LatLng | null;
  snapped: boolean;
  down: boolean;
  /** Square feet and the side being drawn, for the chip. */
  sqft: number;
  sideFt: number;
  /** Space held: the map moves instead. */
  panning: boolean;
};

const EMPTY: PencilState = { draft: [], cursor: null, snapped: false, down: false, sqft: 0, sideFt: 0, panning: false };

export function usePencil(o: Opts) {
  const live = React.useRef(o);
  React.useEffect(() => {
    live.current = o;
  });
  const [st, setSt] = React.useState<PencilState>(EMPTY);
  // The drawing in progress: its points (map positions) and where each stroke began, for "back a stroke".
  const draft = React.useRef<LatLng[]>([]);
  const starts = React.useRef<number[]>([]);
  const stroke = React.useRef<{ id: number; from: Pt; moved: boolean; begin: number } | null>(null);
  const space = React.useRef(false);
  const cache = React.useRef<{ key: string; rings: Pt[][] } | null>(null);

  const px = (ll: LatLng) => live.current.proj?.toPx(ll) ?? null;
  const ll = (p: Pt) => live.current.proj?.toLL(p) ?? null;
  const ringsPx = () => {
    const key = `${live.current.view}:${live.current.snapRings.length}`;
    if (cache.current?.key === key && cache.current.rings.length === live.current.snapRings.length) return cache.current.rings;
    const rings = live.current.snapRings.map((r) => r.map(px).filter((p): p is Pt => !!p));
    cache.current = { key, rings };
    return rings;
  };
  // A changed set of areas (a lock, a delete) or view: snap targets again.
  React.useEffect(() => {
    cache.current = null;
  }, [o.snapRings, o.view]);

  const publish = (cursor: LatLng | null, snapped: boolean) => {
    const d = draft.current;
    const withCursor = cursor ? [...d, cursor] : d;
    setSt({
      draft: d.slice(),
      cursor,
      snapped,
      down: !!stroke.current,
      sqft: withCursor.length >= 3 ? ringSqft(withCursor) : 0,
      sideFt: cursor && d.length ? pathFt([d[d.length - 1], cursor], false) : 0,
      panning: space.current,
    });
  };

  const clear = () => {
    draft.current = [];
    starts.current = [];
    stroke.current = null;
    publish(null, false);
  };

  const lock = () => {
    const m = live.current.mode;
    const pts = draft.current.map(px).filter((p): p is Pt => !!p);
    if (!m || m === "reshape") return clear();
    if (pts.length < 3) {
      if (pts.length) live.current.onNote("Draw round the area — at least three sides — then double-click to lock it.");
      return clear();
    }
    const ring = tidyRing(pts);
    if (ring.length < 3 || areaPx(ring) < 60) {
      live.current.onNote("That's too small to count — draw round the whole area.");
      return clear();
    }
    const out = ring.map(ll).filter((x): x is LatLng => !!x);
    clear();
    if (out.length >= 3) live.current.onLock(out);
  };

  const back = () => {
    if (!starts.current.length) return;
    const at = starts.current.pop()!;
    draft.current = draft.current.slice(0, at);
    publish(null, false);
  };

  // Pointer events on the surface, captured before the map sees them.
  React.useEffect(() => {
    const el = o.surface.current;
    if (!el) return;
    const at = (e: { clientX: number; clientY: number }): Pt => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const active = () => !!live.current.mode && !space.current;
    // The pencil's own bar (Lock, Back a stroke, Cancel) sits on the map; a press there is a press of a button.
    const onUi = (e: Event) => !!(e.target as Element | null)?.closest?.("[data-pencil-skip]");
    // While reshaping, the host leaves the area itself out of `snapRings` (the stroke's ends are matched to it).
    const snapped = (p: Pt) => snapPoint(p, ringsPx());
    const down = (e: PointerEvent) => {
      if (!active() || e.button !== 0 || !e.isPrimary || onUi(e)) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      const reshape = live.current.mode === "reshape";
      const p = snapped(at(e));
      const q = ll(p.p);
      if (!q) return;
      if (reshape) {
        draft.current = [q];
        starts.current = [0];
      } else {
        const last = draft.current[draft.current.length - 1];
        const lastPx = last ? px(last) : null;
        // A second click on the same spot (the double-click) adds nothing.
        if (!lastPx || Math.hypot(lastPx.x - p.p.x, lastPx.y - p.p.y) >= 3) {
          starts.current.push(draft.current.length);
          draft.current = [...draft.current, q];
        }
      }
      stroke.current = { id: e.pointerId, from: p.p, moved: false, begin: draft.current.length - 1 };
      publish(null, p.snapped);
    };
    const move = (e: PointerEvent) => {
      const s = stroke.current;
      if (s && e.pointerId === s.id) {
        e.preventDefault();
        e.stopPropagation();
        const raw = at(e);
        const p = snapped(raw);
        const last = draft.current[draft.current.length - 1];
        const lastPx = last ? px(last) : null;
        if (lastPx && Math.hypot(lastPx.x - p.p.x, lastPx.y - p.p.y) < PENCIL.stepPx) return;
        if (Math.hypot(raw.x - s.from.x, raw.y - s.from.y) > PENCIL.clickPx) s.moved = true;
        const q = ll(p.p);
        if (!q) return;
        draft.current = [...draft.current, q];
        publish(null, p.snapped);
        return;
      }
      if (!active()) return;
      // Hovering with the pencil: where the next side would go.
      const p = snapped(at(e));
      publish(ll(p.p), p.snapped);
    };
    const up = (e: PointerEvent) => {
      const s = stroke.current;
      if (!s || e.pointerId !== s.id) return;
      e.preventDefault();
      e.stopPropagation();
      el.releasePointerCapture?.(e.pointerId);
      stroke.current = null;
      const m = live.current.mode;
      if (m === "reshape") {
        const pts = draft.current.map(px).filter((p): p is Pt => !!p);
        const ringPx = (live.current.target ?? []).map(px).filter((p): p is Pt => !!p);
        const out = s.moved && lengthPx(pts) > PENCIL.attachPx ? reshapeRing(ringPx, pts) : null;
        clear();
        if (out) {
          const ring = out.map(ll).filter((x): x is LatLng => !!x);
          if (ring.length >= 3) live.current.onReshape(ring);
        } else if (s.moved) live.current.onNote("Start the stroke on the area's edge and end it on the edge — out to take more in, in to leave some out.");
        return;
      }
      // Back where it started, after going round: closed and locked.
      const pts = draft.current.map(px).filter((p): p is Pt => !!p);
      const end = pts[pts.length - 1];
      if (s.moved && end && closesAt(pts.slice(0, -1), end)) {
        lock();
        return;
      }
      publish(null, false);
    };
    const dbl = (e: MouseEvent) => {
      if (!active() || onUi(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (live.current.mode !== "reshape") lock();
    };
    // The map's own click (a selection, a drag that ends) never sees a pencil's press.
    const swallow = (e: Event) => {
      if (active() && !onUi(e)) e.stopPropagation();
    };
    const leave = () => {
      if (!stroke.current) publish(null, false);
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", up, true);
    el.addEventListener("dblclick", dbl, true);
    el.addEventListener("click", swallow, true);
    el.addEventListener("mousedown", swallow, true);
    el.addEventListener("touchstart", swallow, true);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", up, true);
      el.removeEventListener("pointercancel", up, true);
      el.removeEventListener("dblclick", dbl, true);
      el.removeEventListener("click", swallow, true);
      el.removeEventListener("mousedown", swallow, true);
      el.removeEventListener("touchstart", swallow, true);
      el.removeEventListener("pointerleave", leave);
    };
    // Attached once per surface; everything else is read from `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.surface]);

  // Keys: Enter locks, Escape drops the drawing (or puts the pencil down), Backspace / ⌘Z takes the last stroke back,
  // Space held moves the map.
  React.useEffect(() => {
    const typing = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    };
    const kd = (e: KeyboardEvent) => {
      if (!live.current.mode || typing(e.target)) return;
      if (e.key === " " && !e.repeat) {
        e.preventDefault();
        space.current = true;
        publish(null, false);
      } else if (e.key === " ") e.preventDefault();
      else if (e.key === "Enter" && draft.current.length) {
        e.preventDefault();
        lock();
      } else if (e.key === "Escape") {
        if (draft.current.length) clear();
        else live.current.onPutDown();
      } else if ((e.key === "Backspace" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")) && draft.current.length) {
        e.preventDefault();
        e.stopPropagation();
        back();
      }
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key === " " && space.current) {
        space.current = false;
        publish(null, false);
      }
    };
    window.addEventListener("keydown", kd, true);
    window.addEventListener("keyup", ku);
    return () => {
      window.removeEventListener("keydown", kd, true);
      window.removeEventListener("keyup", ku);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new mode drops whatever was half drawn: the picture at once, the points after.
  const [modeSeen, setModeSeen] = React.useState(o.mode);
  if (modeSeen !== o.mode) {
    setModeSeen(o.mode);
    setSt(EMPTY);
  }
  React.useEffect(() => {
    draft.current = [];
    starts.current = [];
    stroke.current = null;
  }, [o.mode]);

  return { state: st, lock, back, cancel: clear };
}
