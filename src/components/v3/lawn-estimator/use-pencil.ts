"use client";
// THE PENCIL ON THE MAP (2026-11-16; redone the same day — owner, after the first try: "when I click where I want to
// start, it starts somewhere else on the side. I just want to click that spot and run with the fingers, that's where
// it should go, and when I stop, double-click, it stops and disconnects. Make it smart.").
//   Click where the area starts: the line starts THERE. Then just move — on a trackpad no button needs holding — and the
//   line follows the pointer. Double-click: the area closes back to its start, locks, and the line lets go of the
//   pointer. Coming back to the start closes and locks it too. Holding the button and dragging draws the same way; on a
//   touch screen the finger draws while it's down. A line run along another area's edge or the lot line goes onto it.
//   Reshape: click on the area's edge, run the line out (or in), and when it comes back to the edge that stretch is
//   redrawn. Escape drops the drawing, Backspace takes the last bit of line back, Space held moves the map.
//   STRAIGHT SIDES (2026-11-20 — owner: "make drawing tool work better"): for a driveway or a roof, whose sides are
//   straight — with "Straight sides" picked on the map's bar (or Shift held), the line no longer follows every move of
//   the hand: it stretches straight from the last corner to the pointer, each click sets a corner, and a double-click
//   — or a click back on the start — closes and locks it. Free hand stays the pencil's own way.
// The dashboard shell scales the whole page with CSS `zoom` (window width / 1728): a pointer's window position is in
// the scaled space, the map's pixels in its own — so every position is divided by the host's zoom (FenceDrawMap does
// the same). Works over any map that can say where a point is on the screen (`proj`): Google's satellite or the USDA
// photo. The pointer is taken in the capture phase on the surface, so the map under it never starts a drag while
// drawing.
import * as React from "react";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import { areaPx, closesAt, nearestOnRing, PENCIL, reshapeRing, snapPoint, tidyRing } from "@/lib/lawn/pencil";
import { ringSqft } from "@/lib/lawn/shapes";

export type Projection = { toPx: (ll: LatLng) => Pt | null; toLL: (p: Pt) => LatLng | null };
/** What the pencil draws: an area of a kind, the lot line, or a reshape of the selected area. */
export type PencilMode = "lawn" | "bed" | "cut" | "clear" | "gravel" | "wash" | "roof" | "lot" | "reshape";

/** The CSS zoom over an element (nested zooms multiply), to turn window pixels into its own. */
export function hostZoom(el: HTMLElement | null): number {
  let z = 1;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const v = parseFloat(getComputedStyle(n).zoom);
    if (isFinite(v) && v > 0) z *= v;
  }
  return z > 0 ? z : 1;
}

/** A pointer's place on an element, in the element's own pixels. */
export function localPoint(el: HTMLElement, e: { clientX: number; clientY: number }, zoom: number): Pt {
  const r = el.getBoundingClientRect();
  return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
}

type Opts = {
  /** The element the map fills; positions are measured in its own pixels, which are the projection's. */
  surface: React.RefObject<HTMLDivElement | null>;
  mode: PencilMode | null;
  proj: Projection | null;
  /** Changes whenever the view moves, so cached screen positions are recomputed. */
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
  /** Straight sides: each click a corner, a straight line between them (Shift held does the same for a stretch). */
  straight?: boolean;
};

export type PencilState = {
  /** The line so far (map positions). */
  draft: LatLng[];
  /** The pointer is near the start: a little further and the area closes. */
  nearStart: boolean;
  /** Square feet of the area the line would close. */
  sqft: number;
  /** Space held: the map moves instead. */
  panning: boolean;
  /** Straight sides: where the pointer is — the line stretches to it from the last corner. */
  hover: LatLng | null;
};

const EMPTY: PencilState = { draft: [], nearStart: false, sqft: 0, panning: false, hover: null };
/** What is built — drawn free hand, more of the hand's wander is taken out of its sides. */
const BUILT = new Set<PencilMode>(["gravel", "wash", "roof"]);
/** A line's point this close to another area's edge goes onto it (gentler than a click's snap: the line follows the hand). */
const FOLLOW_SNAP_EDGE = 6;
const FOLLOW_SNAP_CORNER = 8;
/** Backspace takes this much line back. */
const BACK_PX = 60;

export function usePencil(o: Opts) {
  const live = React.useRef(o);
  React.useEffect(() => {
    live.current = o;
  });
  const [st, setSt] = React.useState<PencilState>(EMPTY);
  // The drawing: its points (map positions), whether it is open (the line follows the pointer), the press under way,
  // and for a reshape how far the line has gone from the edge.
  const draft = React.useRef<LatLng[]>([]);
  const open = React.useRef(false);
  const press = React.useRef<{ id: number } | null>(null);
  const awayPx = React.useRef(0);
  const space = React.useRef(false);
  const zoom = React.useRef(1);
  const cache = React.useRef<{ key: string; rings: Pt[][] } | null>(null);

  const px = (ll: LatLng) => live.current.proj?.toPx(ll) ?? null;
  const ll = (p: Pt) => live.current.proj?.toLL(p) ?? null;
  const ringsPx = () => {
    const key = `${live.current.view}:${live.current.snapRings.length}`;
    if (cache.current?.key === key) return cache.current.rings;
    const rings = live.current.snapRings.map((r) => r.map(px).filter((p): p is Pt => !!p));
    cache.current = { key, rings };
    return rings;
  };
  const targetPx = () => (live.current.target ?? []).map(px).filter((p): p is Pt => !!p);
  const draftPx = () => draft.current.map(px).filter((p): p is Pt => !!p);
  React.useEffect(() => {
    cache.current = null;
  }, [o.snapRings, o.view]);

  const publish = (nearStart = false, hover: LatLng | null = null) => {
    const d = draft.current;
    const round = hover ? [...d, hover] : d;
    setSt({ draft: d.slice(), nearStart, sqft: round.length >= 3 ? ringSqft(round) : 0, panning: space.current, hover });
  };
  const clear = () => {
    draft.current = [];
    open.current = false;
    press.current = null;
    awayPx.current = 0;
    publish();
  };

  /** Close the area back to its start and lock it. */
  const lock = () => {
    const m = live.current.mode;
    if (!m || m === "reshape") return clear();
    const pts = draftPx();
    if (pts.length < 3) {
      if (pts.length) live.current.onNote("Run the line round the area, then double-click to lock it.");
      return clear();
    }
    // Corners clicked are kept as clicked; a free line loses the hand's wobble — more of it round something built.
    const ring = tidyRing(pts, live.current.straight ? 0.6 : BUILT.has(m) ? PENCIL.tolBuiltPx : PENCIL.tolPx);
    if (ring.length < 3 || areaPx(ring) < 60) {
      live.current.onNote("That's too small to count — run the line round the whole area.");
      return clear();
    }
    const out = ring.map(ll).filter((x): x is LatLng => !!x);
    clear();
    if (out.length >= 3) live.current.onLock(out);
  };

  /** A reshape's line back on the edge: that stretch of the outline redrawn. */
  const finishReshape = (quiet = false) => {
    const out = reshapeRing(targetPx(), draftPx());
    if (out) {
      const ring = out.map(ll).filter((x): x is LatLng => !!x);
      clear();
      if (ring.length >= 3) live.current.onReshape(ring);
      return true;
    }
    if (!quiet) {
      live.current.onNote("End the line back on the area's edge to reshape it — out past it takes more in, in from it leaves some out.");
      clear();
    }
    return false;
  };

  const back = () => {
    const pts = draftPx();
    if (pts.length <= 1) return clear();
    let gone = 0;
    let n = pts.length;
    while (n > 1 && gone < BACK_PX) {
      gone += Math.hypot(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y);
      n--;
    }
    draft.current = draft.current.slice(0, n);
    publish();
  };

  // The pointer on the surface, taken before the map sees it.
  React.useEffect(() => {
    const el = o.surface.current;
    if (!el) return;
    zoom.current = hostZoom(el);
    const rezoom = () => {
      zoom.current = hostZoom(el);
    };
    const at = (e: { clientX: number; clientY: number }) => localPoint(el, e, zoom.current);
    const active = () => !!live.current.mode && !space.current;
    // The pencil's own bar (Cancel) sits on the map; a press there is a press of a button, and the line never runs
    // over it.
    const onUi = (e: Event) => !!(e.target as Element | null)?.closest?.("[data-pencil-skip]");
    const reshaping = () => live.current.mode === "reshape";

    /** One more point of line: onto a nearby edge, and not before the pointer has moved a little. */
    const add = (p: Pt, snap: boolean) => {
      const q = snap && !reshaping() ? snapPoint(p, ringsPx(), FOLLOW_SNAP_EDGE, FOLLOW_SNAP_CORNER).p : p;
      const last = draft.current[draft.current.length - 1];
      const lp = last ? px(last) : null;
      if (lp && Math.hypot(lp.x - q.x, lp.y - q.y) < PENCIL.stepPx) return false;
      const m = ll(q);
      if (!m) return false;
      draft.current = [...draft.current, m];
      return true;
    };

    const down = (e: PointerEvent) => {
      if (!active() || e.button !== 0 || !e.isPrimary || onUi(e)) return;
      e.preventDefault();
      e.stopPropagation();
      rezoom();
      el.setPointerCapture?.(e.pointerId);
      press.current = { id: e.pointerId };
      const p = at(e);
      if (!open.current) {
        // The start: exactly where the click is (on the area's edge for a reshape).
        let start = p;
        if (reshaping()) {
          const n = nearestOnRing(p, targetPx());
          if (!n || n.d > PENCIL.attachPx) {
            live.current.onNote("Click on the area's edge to start the reshape, then run the line out (or in) and back to the edge.");
            press.current = null;
            return;
          }
          start = { x: n.x, y: n.y };
        }
        const m = ll(start);
        if (!m) return;
        draft.current = [m];
        open.current = true;
        awayPx.current = 0;
        publish();
        return;
      }
      // Straight sides: a click back on the start closes it; any other click is a corner (onto a nearby edge).
      const straight = (live.current.straight || e.shiftKey) && !reshaping();
      if (straight) {
        const pts = draftPx();
        if (pts.length >= 3 && Math.hypot(pts[0].x - p.x, pts[0].y - p.y) <= PENCIL.closePx) {
          lock();
          return;
        }
      }
      // A click while drawing: a point here (the line was following anyway).
      add(p, straight);
      publish();
    };

    const move = (e: PointerEvent) => {
      const pressed = !!press.current && e.pointerId === press.current.id;
      if (pressed) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (!open.current || !active() || onUi(e)) return;
      // A finger on a touch screen draws only while it's down (it has no hover).
      if (e.pointerType === "touch" && !pressed) return;
      const p = at(e);
      if ((live.current.straight || e.shiftKey) && !reshaping()) {
        // Straight sides: nothing is added by moving — the line only stretches to the pointer (onto a nearby edge).
        const q = snapPoint(p, ringsPx(), FOLLOW_SNAP_EDGE, FOLLOW_SNAP_CORNER).p;
        const first = draftPx()[0];
        publish(!!first && draft.current.length >= 3 && Math.hypot(first.x - p.x, first.y - p.y) <= PENCIL.closePx, ll(q));
        return;
      }
      if (!add(p, true)) return;
      const pts = draftPx();
      if (reshaping()) {
        // Away from the edge, then back onto it: the stretch is redrawn.
        const n = nearestOnRing(p, targetPx());
        if (n) awayPx.current = Math.max(awayPx.current, n.d);
        if (n && n.d <= 6 && awayPx.current >= 10 && finishReshape(true)) return;
        publish();
        return;
      }
      // Back where it started, after going round: closed and locked.
      if (closesAt(pts.slice(0, -1), p)) {
        lock();
        return;
      }
      const first = pts[0];
      publish(!!first && pts.length > 3 && Math.hypot(first.x - p.x, first.y - p.y) <= PENCIL.closePx * 2);
    };

    const up = (e: PointerEvent) => {
      if (!press.current || e.pointerId !== press.current.id) return;
      e.preventDefault();
      e.stopPropagation();
      el.releasePointerCapture?.(e.pointerId);
      press.current = null;
    };

    const dbl = (e: MouseEvent) => {
      if (!active() || onUi(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!open.current) return;
      if (reshaping()) finishReshape();
      else lock();
    };
    // The map's own click (a selection, a drag that ends) never sees a pencil's press.
    const swallow = (e: Event) => {
      if (active() && !onUi(e)) e.stopPropagation();
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", up, true);
    el.addEventListener("dblclick", dbl, true);
    el.addEventListener("click", swallow, true);
    el.addEventListener("mousedown", swallow, true);
    el.addEventListener("touchstart", swallow, true);
    el.addEventListener("pointerenter", rezoom);
    window.addEventListener("resize", rezoom);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", up, true);
      el.removeEventListener("pointercancel", up, true);
      el.removeEventListener("dblclick", dbl, true);
      el.removeEventListener("click", swallow, true);
      el.removeEventListener("mousedown", swallow, true);
      el.removeEventListener("touchstart", swallow, true);
      el.removeEventListener("pointerenter", rezoom);
      window.removeEventListener("resize", rezoom);
    };
    // Attached once per surface; everything else is read from `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.surface]);

  // Keys: Enter locks, Escape drops the drawing (or puts the pencil down), Backspace / ⌘Z takes the last bit of line
  // back, Space held moves the map.
  React.useEffect(() => {
    const typing = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    };
    const kd = (e: KeyboardEvent) => {
      if (!live.current.mode || typing(e.target)) return;
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) {
          space.current = true;
          publish();
        }
      } else if (e.key === "Enter" && open.current) {
        e.preventDefault();
        if (live.current.mode === "reshape") finishReshape();
        else lock();
      } else if (e.key === "Escape") {
        if (open.current) clear();
        else live.current.onPutDown();
      } else if ((e.key === "Backspace" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")) && open.current) {
        e.preventDefault();
        e.stopPropagation();
        back();
      }
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key === " " && space.current) {
        space.current = false;
        publish();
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
    open.current = false;
    press.current = null;
    awayPx.current = 0;
  }, [o.mode]);

  return { state: st, lock, back, cancel: clear };
}
