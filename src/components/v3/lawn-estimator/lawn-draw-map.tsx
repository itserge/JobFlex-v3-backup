"use client";
// THE YARD, DRAWN (lawn estimator, 2026-10-19 — owner: "let's just have a good pic and the contractor can draw lines
// and get the sq ft to cut — make it smart"; the pencil, 2026-11-16 — "click that spot and run with the fingers, that's
// where it should go, and when I stop, double-click, it stops"). Google's satellite photo — the sharpest aerial there
// is — with the lot line over it and the contractor's areas: grass, bark and beds, and what isn't mowed. The pencil
// (use-pencil) draws them; a locked area is labelled with its name and square feet, taps to select, and keeps its shape
// unless it is reshaped with the pencil. With "Outline a piece" one tap traces a lawn or bed from the USDA photo's
// reading; the USDA photo itself can be laid over the satellite where Google's is out of date. Google Maps' own terms
// apply: the photo is shown, never read by the app — the reading is the USDA photo's. When Google's map can't load (no
// key, a refused key) the host draws on the USDA photo instead (photo-draw-map).
// Taps are hit-tested here, not by Google: the dashboard shell scales the page with CSS `zoom`, and Google's own click
// position is then short of the pointer by the zoom (see use-pencil / FenceDrawMap) — so a tap is measured in the map's
// own pixels and turned into a position through the overlay's projection.
// And never through Google's "container" pixels (owner, 2026-11-17, browser zoom not 100%: "when I circle it and it
// finishes, it shows that part somewhere in the bushes"): Google measures its box with getBoundingClientRect — the
// scaled size — and centres the map on that, so its container pixels sit half the difference in from the map's corner
// (at a 1.25 zoom on a 900 × 600 map, 141 px left and 94 px up on the screen). The line followed the pointer, the area
// landed up and to the left. Every position goes through the overlay pane instead — where it really sits on the stage,
// measured — and Google's own div pixels, which are the ones it draws the areas in.
import * as React from "react";
import s from "./lawn.module.css";
import { loadMapsLibrary, isMapsBrowserEnabled } from "@/lib/googleMaps";
import type { LatLng, Pt } from "@/lib/lawn/geo";
import { labelPoint, ringSqft, type LawnShape, type ShapeKind } from "@/lib/lawn/shapes";
import { hostZoom, localPoint, usePencil, type PencilMode, type Projection } from "./use-pencil";
import { PencilOverlay, type OverlayWords } from "./pencil-overlay";
import { AreaTools, type AreaToolWords, type TreeMark } from "./area-tools";
import { SHAPE_STYLE } from "./shape-style";

export { SHAPE_STYLE } from "./shape-style";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GMaps = any;
export type Bounds = { south: number; west: number; north: number; east: number };

const Z = { lot: 5, lawn: 10, cut: 12, bed: 14, clear: 15, gravel: 16, wash: 17, roof: 18, selected: 20 };
const ORDER = { lawn: 0, cut: 1, bed: 2, clear: 3, gravel: 4, wash: 5, roof: 6 } as const;
/** The label's border in the area's colour (grass is the label's own). */
export const LABEL_CLASS: Partial<Record<ShapeKind, string>> = { bed: s.mapLabelBed, cut: s.mapLabelCut, clear: s.mapLabelClear, gravel: s.mapLabelGravel, wash: s.mapLabelWash, roof: s.mapLabelRoof };

export type DrawMapProps = {
  center: LatLng;
  lotRing: LatLng[];
  /** Where the map opens. */
  frame: Bounds | null;
  /** The USDA photo, to lay over the satellite. */
  usda: { url: string; bounds: Bounds } | null;
  imagery: "google" | "usda";
  shapes: LawnShape[];
  /** Each shape's area for its label. */
  sqftOf: Record<string, number>;
  selected: string | null;
  /** What the pencil draws, if it's in hand. */
  pencil: PencilMode | null;
  /** "Outline a piece": a tap traces the lawn or bed under it. */
  wand: boolean;
  /** The other areas and the lot line, for the pencil's line to go onto. */
  snapRings: LatLng[][];
  onLock: (ring: LatLng[]) => void;
  onReshape: (ring: LatLng[]) => void;
  onWand: (at: LatLng) => void;
  onSelect: (id: string | null) => void;
  onNote: (words: string) => void;
  onPutDown: () => void;
  /** The map couldn't load (no key, blocked, refused): the host shows the USDA photo instead. */
  onUnavailable: () => void;
  /** The drawing bar's words, when the host isn't in English. */
  words?: OverlayWords;
  /** Straight sides instead of free hand (each click a corner), and the switch on the pencil's bar. */
  straight?: boolean;
  onStraight?: (straight: boolean) => void;
  /** The eraser is in hand: a tap on an area deletes it. */
  erase?: boolean;
  onErase?: (id: string) => void;
  /** The picked area, on the map: dragged to a new place, deleted, its edge fixed (area-tools). */
  onMoveArea?: (id: string, ring: LatLng[]) => void;
  onDeleteArea?: (id: string) => void;
  onFixArea?: (id: string) => void;
  /** The trees the photo found on ground drawn to clear, marked where they stand. */
  trees?: TreeMark[];
  areaWords?: Partial<AreaToolWords>;
};

/** Inside a polygon (screen pixels). */
export function insidePx(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].y > p.y !== r[j].y > p.y && p.x < ((r[j].x - r[i].x) * (p.y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c;
  return c;
}
/** The area on top under a tap: beds over what isn't mowed over grass, the selected one first. */
export function areaAt(p: Pt, shapes: LawnShape[], selected: string | null, toPx: (ll: LatLng) => Pt | null): string | null {
  const hit = [...shapes]
    .sort((a, b) => (b.id === selected ? 1 : 0) - (a.id === selected ? 1 : 0) || ORDER[b.kind] - ORDER[a.kind])
    .find((sh) => {
      const r = sh.ring.map(toPx).filter((q): q is Pt => !!q);
      return r.length >= 3 && insidePx(p, r);
    });
  return hit ? hit.id : null;
}

type Api = { overlay: GMaps; LatLng: GMaps; Point: GMaps; labelHost: HTMLDivElement | null } | null;

/** A map position's place on the stage and back, in the stage's own pixels (the pencil's and the taps'): Google's div
 *  pixels plus where its overlay pane sits on the stage. The pane's place is measured once per run of the code (it
 *  only moves between frames), so a long line costs one measurement. Null before the map has drawn. */
export function placer(getApi: () => Api, getStage: () => HTMLElement | null): Projection {
  let memo: Pt | null = null;
  const pane = (): Pt | null => {
    if (memo) return memo;
    const host = getApi()?.labelHost;
    const st = getStage();
    if (!host || !st || !host.isConnected) return null;
    const s = st.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const z = hostZoom(st);
    memo = { x: (h.left - s.left) / z, y: (h.top - s.top) / z };
    queueMicrotask(() => {
      memo = null;
    });
    return memo;
  };
  return {
    toPx: (ll) => {
      const a = getApi();
      const pr = a?.overlay.getProjection?.();
      const o = pane();
      if (!a || !pr || !o) return null;
      const q = pr.fromLatLngToDivPixel(new a.LatLng(ll.lat, ll.lng));
      return q ? { x: q.x + o.x, y: q.y + o.y } : null;
    },
    toLL: (p) => {
      const a = getApi();
      const pr = a?.overlay.getProjection?.();
      const o = pane();
      if (!a || !pr || !o) return null;
      const q = pr.fromDivPixelToLatLng(new a.Point(p.x - o.x, p.y - o.y));
      return q ? { lat: q.lat(), lng: q.lng() } : null;
    },
  };
}

type Label = { id: string; at: LatLng; el: HTMLDivElement; sqft: number };
/** The labels at their shapes: the bigger first, and one that would sit on a label already placed is left off at this
 *  zoom. */
function placeLabels(a: Api, labels: Label[]) {
  const p = a?.overlay.getProjection?.();
  if (!a || !p) return;
  const taken: Array<[number, number, number, number]> = [];
  for (const l of [...labels].sort((x, y) => y.sqft - x.sqft)) {
    const q = p.fromLatLngToDivPixel(new a.LatLng(l.at.lat, l.at.lng));
    if (!q) continue;
    l.el.style.transform = `translate(${q.x}px, ${q.y}px) translate(-50%, -50%)`;
    l.el.style.display = "";
    const w = l.el.offsetWidth;
    const h = l.el.offsetHeight;
    const box: [number, number, number, number] = [q.x - w / 2, q.y - h / 2, q.x + w / 2, q.y + h / 2];
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) l.el.style.display = "none";
    else taken.push(box);
  }
}

const sameRing = (a: LatLng[], b: LatLng[]) => a.length === b.length && a.every((p, i) => Math.abs(p.lat - b[i].lat) < 1e-10 && Math.abs(p.lng - b[i].lng) < 1e-10);
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function LawnDrawMap(props: DrawMapProps) {
  const { center, lotRing, frame, usda, imagery, shapes, sqftOf, selected, pencil, wand, snapRings } = props;
  const stageRef = React.useRef<HTMLDivElement>(null);
  const mountRef = React.useRef<HTMLDivElement>(null);
  const api = React.useRef<{
    maps: GMaps;
    map: GMaps;
    LatLng: GMaps;
    Point: GMaps;
    overlay: GMaps;
    ground: GMaps | null;
    labelHost: HTMLDivElement | null;
    polys: Map<string, GMaps>;
  } | null>(null);
  const [ready, setReady] = React.useState(false);
  // The label pane exists once the map has added its overlay — a moment after the map itself.
  const [labelPane, setLabelPane] = React.useState(false);
  // How a map position becomes a place on the screen and back: the overlay's projection, read at call time.
  const [proj, setProj] = React.useState<Projection | null>(null);
  const [view, setView] = React.useState(0);
  // The latest props for the map's own listeners, which are attached once.
  const live = React.useRef(props);
  React.useEffect(() => {
    live.current = props;
  });
  const labels = React.useRef<Label[]>([]);

  const target = pencil === "reshape" ? (shapes.find((x) => x.id === selected) ?? null) : null;
  const pen = usePencil({
    surface: stageRef,
    mode: pencil,
    proj,
    view,
    snapRings,
    target: target?.ring ?? null,
    onLock: (r) => live.current.onLock(r),
    onReshape: (r) => live.current.onReshape(r),
    onNote: (w) => live.current.onNote(w),
    onPutDown: () => live.current.onPutDown(),
    straight: props.straight,
  });

  // The map, once.
  React.useEffect(() => {
    if (!isMapsBrowserEnabled()) {
      live.current.onUnavailable();
      return;
    }
    let cancelled = false;
    const cleanups: Array<() => void> = [];
    // A key Google refuses still loads the script; it calls this instead of drawing the photo.
    const w = window as unknown as { gm_authFailure?: () => void };
    const before = w.gm_authFailure;
    w.gm_authFailure = () => {
      before?.();
      if (!cancelled) live.current.onUnavailable();
    };
    (async () => {
      try {
        const [maps, core] = await Promise.all([loadMapsLibrary<GMaps>("maps"), loadMapsLibrary<GMaps>("core")]);
        if (cancelled || !mountRef.current) return;
        const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
        const map = new maps.Map(mountRef.current, {
          center,
          zoom: 20,
          maxZoom: 22,
          mapTypeId: "satellite",
          tilt: 0,
          heading: 0,
          rotateControl: false,
          // On a phone one finger scrolls the page (or draws, with the pencil); two fingers move the map.
          gestureHandling: coarse ? "cooperative" : "greedy",
          disableDefaultUI: true,
          zoomControl: true,
          // Full screen is the host's (the tools go with the map).
          fullscreenControl: false,
          keyboardShortcuts: false,
          // A double-click finishes an area here; Google's double-click zoom would fight it.
          disableDoubleClickZoom: true,
          clickableIcons: false,
        });
        if (frame) map.fitBounds(frame, 24);
        // The lot line: a dark casing and a dashed light line, never in the way of a click.
        const lot = [...lotRing, lotRing[0]].filter(Boolean);
        new maps.Polyline({ map, path: lot, clickable: false, strokeColor: "#000000", strokeOpacity: 0.45, strokeWeight: 4, zIndex: Z.lot });
        new maps.Polyline({ map, path: lot, clickable: false, strokeOpacity: 0, zIndex: Z.lot + 1, icons: [{ icon: { path: "M 0,-1 0,1", strokeColor: "#fbcfe8", strokeOpacity: 1, strokeWeight: 2, scale: 3 }, offset: "0", repeat: "11px" }] });
        // A projection for the pencil and the taps, and a pane for the labels.
        const overlay = new maps.OverlayView();
        overlay.onAdd = () => {
          const host = document.createElement("div");
          host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none";
          overlay.getPanes()?.floatPane?.appendChild(host);
          if (api.current) api.current.labelHost = host;
          setLabelPane(true);
          setProj(placer(() => api.current, () => stageRef.current));
          overlay.draw();
        };
        overlay.draw = () => {
          placeLabels(api.current, labels.current);
          setView((v) => v + 1);
        };
        overlay.onRemove = () => api.current?.labelHost?.remove();
        api.current = { maps, map, LatLng: core.LatLng, Point: core.Point, overlay, ground: null, labelHost: null, polys: new Map() };
        overlay.setMap(map);
        // The view moved: the pencil's line and its snapping follow (once a frame). Each listener is removed through
        // itself (a bare `.remove` loses its `this` and throws).
        let raf = 0;
        const moved = map.addListener("bounds_changed", () => {
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0;
            setView((v) => v + 1);
          });
        });
        cleanups.push(
          () => moved.remove(),
          () => cancelAnimationFrame(raf),
        );
        setReady(true);
      } catch {
        if (!cancelled) live.current.onUnavailable();
      }
    })();
    return () => {
      cancelled = true;
      w.gm_authFailure = before;
      // Taking the map down never takes the page with it (a map Google refused can throw on the way out).
      const safe = (f: () => void) => {
        try {
          f();
        } catch {
          /* the map is gone already */
        }
      };
      for (const c of cleanups) safe(c);
      const a = api.current;
      if (a) {
        for (const p of a.polys.values()) safe(() => p.setMap(null));
        safe(() => a.overlay.setMap(null));
      }
      api.current = null;
    };
    // The map is built once per property (the host keys it by the read); the rest follows in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tap with the hand selects the area under it (or none); with "Outline a piece" it traces the piece under it. A
  // press that moves is the map being dragged, not a tap.
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let downAt: { x: number; y: number } | null = null;
    const where = placer(() => api.current, () => el);
    const down = (e: PointerEvent) => {
      downAt = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: PointerEvent) => {
      const d = downAt;
      downAt = null;
      const L = live.current;
      if (!d || L.pencil || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      if ((e.target as Element | null)?.closest?.("[data-pencil-skip]")) return;
      if (!api.current) return;
      const p = localPoint(el, e, hostZoom(el));
      if (L.erase) {
        const id = areaAt(p, L.shapes, null, where.toPx);
        if (id) L.onErase?.(id);
        return;
      }
      if (L.wand) {
        const at = where.toLL(p);
        if (at) L.onWand(at);
        return;
      }
      L.onSelect(areaAt(p, L.shapes, L.selected, where.toPx));
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointerup", up, true);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointerup", up, true);
    };
  }, []);

  // The labels: each shape's name and size at the point inside it farthest from its edges.
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !labelPane || !a?.labelHost) return;
    const host = a.labelHost;
    host.textContent = "";
    labels.current = shapes.map((sh) => {
      const el = document.createElement("div");
      el.className = `${s.mapLabel} ${LABEL_CLASS[sh.kind] ?? ""} ${sh.id === selected ? s.mapLabelOn : ""}`;
      el.textContent = `${sh.name} · ${fmt(sqftOf[sh.id] ?? ringSqft(sh.ring))} sq ft`;
      host.appendChild(el);
      // A lawn's label keeps clear of the beds and cut-outs drawn in it.
      const holes = sh.kind === "lawn" ? shapes.filter((x) => x.kind !== "lawn").map((x) => x.ring) : [];
      return { id: sh.id, at: labelPoint(sh.ring, holes), el, sqft: sqftOf[sh.id] ?? 0 };
    });
    placeLabels(a, labels.current);
  }, [ready, labelPane, shapes, sqftOf, selected]);

  // The areas: one polygon each, kept in step with the list — locked (never dragged by Google; taps are ours).
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !a) return;
    const seen = new Set<string>();
    for (const sh of shapes) {
      seen.add(sh.id);
      const st = SHAPE_STYLE[sh.kind];
      const on = sh.id === selected;
      const opts = {
        fillColor: st.fill,
        fillOpacity: on ? st.fillOpacity + 0.12 : st.fillOpacity,
        strokeColor: on ? "#ffffff" : st.line,
        strokeOpacity: 1,
        strokeWeight: on ? 3 : 2,
        zIndex: on ? Z.selected : Z[sh.kind],
        clickable: false,
        editable: false,
      };
      const poly = a.polys.get(sh.id);
      if (!poly) {
        a.polys.set(sh.id, new a.maps.Polygon({ map: a.map, paths: sh.ring, ...opts }));
        continue;
      }
      const path = poly.getPath();
      const cur: LatLng[] = [];
      for (let i = 0; i < path.getLength(); i++) cur.push({ lat: path.getAt(i).lat(), lng: path.getAt(i).lng() });
      if (!sameRing(cur, sh.ring)) poly.setPath(sh.ring);
      poly.setOptions(opts);
    }
    for (const [id, poly] of a.polys) {
      if (seen.has(id)) continue;
      poly.setMap(null);
      a.polys.delete(id);
    }
  }, [ready, shapes, selected]);

  // The pointer: a pencil's crosshair, a hand to move the map (Space held too), a pointer to tap with "Outline a piece".
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !a) return;
    a.map.setOptions({ draggableCursor: pencil && !pen.state.panning ? "crosshair" : wand || props.erase ? "pointer" : null });
  }, [ready, pencil, wand, props.erase, pen.state.panning]);

  // The USDA photo over the satellite, on request.
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !a || !usda) return;
    if (!a.ground) a.ground = new a.maps.GroundOverlay(usda.url, usda.bounds, { clickable: false, opacity: 1 });
    a.ground.setMap(imagery === "usda" ? a.map : null);
  }, [ready, imagery, usda]);

  return (
    <div className={s.drawWrap} data-lawn-draw-map data-lawn-map-kind="google">
      <div ref={stageRef} className={s.drawStage} style={{ touchAction: pencil ? "none" : undefined }} data-pencil={pencil ?? "none"}>
        <div ref={mountRef} className={s.drawMap} />
        <AreaTools
          surface={stageRef}
          proj={proj}
          view={view}
          active={!pencil && !wand && !props.erase}
          shape={shapes.find((x) => x.id === selected) ?? null}
          sqft={selected ? (sqftOf[selected] ?? 0) : 0}
          trees={props.trees ?? []}
          onMove={props.onMoveArea}
          onDelete={props.onDeleteArea}
          onFix={props.onFixArea}
          words={props.areaWords}
        />
        <PencilOverlay state={pen.state} proj={proj} mode={pencil} view={view} targetName={target?.name} onCancel={pen.cancel} onDoneReshape={() => props.onPutDown()} words={props.words} straight={props.straight} onStraight={props.onStraight} />
      </div>
      {!ready ? <div className={s.mapAttr} style={{ left: 6, right: "auto", top: 6, bottom: "auto" }}>Loading the satellite photo…</div> : null}
      {imagery === "usda" ? <div className={s.mapAttr}>USDA NAIP aerial over Google</div> : null}
    </div>
  );
}
