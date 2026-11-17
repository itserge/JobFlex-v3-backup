"use client";
// THE YARD, DRAWN (lawn estimator, 2026-10-19 — owner: "let's just have a good pic and the contractor can draw lines
// and get the sq ft to cut — make it smart"; the pencil, 2026-11-16 — "draw it like a pencil where you see the grass
// needs to be cut, then double-click it and lock it"). Google's satellite photo — the sharpest aerial there is — with
// the lot line over it and the contractor's areas: grass, bark and beds, and what isn't mowed. The pencil (use-pencil)
// draws them; a locked area is labelled with its name and square feet, taps to select, and keeps its shape unless it is
// reshaped with the pencil or its corners are let loose ("Move corners"). With "Outline a piece" one tap traces a lawn
// or bed from the USDA photo's reading; the USDA photo itself can be laid over the satellite where Google's is out of
// date. Google Maps' own terms apply: the photo is shown, never read by the app — the reading is the USDA photo's. When
// Google's map can't load (no key, a refused key) the host draws on the USDA photo instead (photo-draw-map).
import * as React from "react";
import s from "./lawn.module.css";
import { loadMapsLibrary, isMapsBrowserEnabled } from "@/lib/googleMaps";
import type { LatLng } from "@/lib/lawn/geo";
import { labelPoint, ringSqft, type LawnShape, type ShapeKind } from "@/lib/lawn/shapes";
import { usePencil, type PencilMode, type Projection } from "./use-pencil";
import { PencilOverlay } from "./pencil-overlay";
import { SHAPE_STYLE } from "./shape-style";

export { SHAPE_STYLE } from "./shape-style";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GMaps = any;
export type Bounds = { south: number; west: number; north: number; east: number };

const Z = { lot: 5, lawn: 10, cut: 12, bed: 14, selected: 20 };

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
  /** The selected area whose corners are let loose to drag. */
  corners: string | null;
  /** The other areas and the lot line, for the pencil's line to go onto. */
  snapRings: LatLng[][];
  onLock: (ring: LatLng[]) => void;
  onReshape: (ring: LatLng[]) => void;
  onWand: (at: LatLng) => void;
  onEdit: (id: string, ring: LatLng[]) => void;
  onSelect: (id: string | null) => void;
  onNote: (words: string) => void;
  onPutDown: () => void;
  /** The map couldn't load (no key, blocked, refused): the host shows the USDA photo instead. */
  onUnavailable: () => void;
};

type Api = { overlay: GMaps; LatLng: GMaps; Point: GMaps } | null;
/** A point's place on the screen, through the map's projection (null before the map has drawn). */
function pxOf(a: Api, ll: LatLng): { x: number; y: number } | null {
  const p = a?.overlay.getProjection?.();
  if (!a || !p) return null;
  const q = p.fromLatLngToContainerPixel(new a.LatLng(ll.lat, ll.lng));
  return q ? { x: q.x, y: q.y } : null;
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
  const { center, lotRing, frame, usda, imagery, shapes, sqftOf, selected, pencil, wand, corners, snapRings } = props;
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
    polys: Map<string, { poly: GMaps; kind: ShapeKind; listeners: GMaps[] }>;
  } | null>(null);
  const [ready, setReady] = React.useState(false);
  // The label pane exists once the map has added its overlay — a moment after the map itself.
  const [labelPane, setLabelPane] = React.useState(false);
  // How the pencil turns a map position into a place on the screen and back: the overlay's projection, read at call time.
  const [proj, setProj] = React.useState<Projection | null>(null);
  const [view, setView] = React.useState(0);
  // The latest props for the map's own listeners, which are attached once.
  const live = React.useRef(props);
  React.useEffect(() => {
    live.current = props;
  });
  const syncing = React.useRef(false);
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
          // A double-click locks an area here; Google's double-click zoom would fight it.
          disableDoubleClickZoom: true,
          clickableIcons: false,
        });
        if (frame) map.fitBounds(frame, 24);
        // The lot line: a dark casing and a dashed light line, never in the way of a click.
        const lot = [...lotRing, lotRing[0]].filter(Boolean);
        new maps.Polyline({ map, path: lot, clickable: false, strokeColor: "#000000", strokeOpacity: 0.45, strokeWeight: 4, zIndex: Z.lot });
        new maps.Polyline({ map, path: lot, clickable: false, strokeOpacity: 0, zIndex: Z.lot + 1, icons: [{ icon: { path: "M 0,-1 0,1", strokeColor: "#fbcfe8", strokeOpacity: 1, strokeWeight: 2, scale: 3 }, offset: "0", repeat: "11px" }] });
        // A projection for the pencil and a pane for the labels.
        const overlay = new maps.OverlayView();
        overlay.onAdd = () => {
          const host = document.createElement("div");
          host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none";
          overlay.getPanes()?.floatPane?.appendChild(host);
          if (api.current) api.current.labelHost = host;
          setLabelPane(true);
          setProj({
            toPx: (ll) => pxOf(api.current, ll),
            toLL: (p) => {
              const a = api.current;
              const pr = a?.overlay.getProjection?.();
              const q = a && pr ? pr.fromContainerPixelToLatLng(new a.Point(p.x, p.y)) : null;
              return q ? { lat: q.lat(), lng: q.lng() } : null;
            },
          });
          overlay.draw();
        };
        overlay.draw = () => {
          placeLabels(api.current, labels.current);
          setView((v) => v + 1);
        };
        overlay.onRemove = () => api.current?.labelHost?.remove();
        api.current = { maps, map, LatLng: core.LatLng, Point: core.Point, overlay, ground: null, labelHost: null, polys: new Map() };
        overlay.setMap(map);
        const ll = (e: GMaps): LatLng => ({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        // The view moved: the pencil's line and its snapping follow (once a frame).
        let raf = 0;
        // Each listener removed through itself (a bare `.remove` loses its `this` and throws).
        const moved = map.addListener("bounds_changed", () => {
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0;
            setView((v) => v + 1);
          });
        });
        const clicked = map.addListener("click", (e: GMaps) => {
          if (live.current.wand) live.current.onWand(ll(e));
          else if (!live.current.pencil) live.current.onSelect(null);
        });
        cleanups.push(
          () => moved.remove(),
          () => clicked.remove(),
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
        for (const p of a.polys.values()) safe(() => p.poly.setMap(null));
        safe(() => a.overlay.setMap(null));
      }
      api.current = null;
    };
    // The map is built once per property (the host keys it by the read); the rest follows in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The labels: each shape's name and size at the point inside it farthest from its edges.
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !labelPane || !a?.labelHost) return;
    const host = a.labelHost;
    host.textContent = "";
    labels.current = shapes.map((sh) => {
      const el = document.createElement("div");
      el.className = `${s.mapLabel} ${sh.kind === "bed" ? s.mapLabelBed : sh.kind === "cut" ? s.mapLabelCut : ""} ${sh.id === selected ? s.mapLabelOn : ""}`;
      el.textContent = `${sh.name} · ${fmt(sqftOf[sh.id] ?? ringSqft(sh.ring))} sq ft`;
      host.appendChild(el);
      // A lawn's label keeps clear of the beds and cut-outs drawn in it.
      const holes = sh.kind === "lawn" ? shapes.filter((x) => x.kind !== "lawn").map((x) => x.ring) : [];
      return { id: sh.id, at: labelPoint(sh.ring, holes), el, sqft: sqftOf[sh.id] ?? 0 };
    });
    placeLabels(a, labels.current);
  }, [ready, labelPane, shapes, sqftOf, selected]);

  // The shapes: one polygon each, kept in step with the list. Locked: a tap selects; only "Move corners" lets the
  // selected one's corners be dragged.
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !a) return;
    const seen = new Set<string>();
    syncing.current = true;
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
        clickable: !pencil && !wand,
        editable: on && corners === sh.id && !pencil,
      };
      let rec = a.polys.get(sh.id);
      if (!rec) {
        const poly = new a.maps.Polygon({ map: a.map, paths: sh.ring, ...opts });
        const id = sh.id;
        const emit = () => {
          if (syncing.current) return;
          const path = poly.getPath();
          const ring: LatLng[] = [];
          for (let i = 0; i < path.getLength(); i++) {
            const q = path.getAt(i);
            ring.push({ lat: q.lat(), lng: q.lng() });
          }
          live.current.onEdit(id, ring);
        };
        const path = poly.getPath();
        const listeners = [
          poly.addListener("click", () => live.current.onSelect(id)),
          poly.addListener("rightclick", (e: GMaps) => {
            const p = poly.getPath();
            if (e.vertex != null && p.getLength() > 3) p.removeAt(e.vertex);
          }),
          path.addListener("set_at", emit),
          path.addListener("insert_at", emit),
          path.addListener("remove_at", emit),
        ];
        rec = { poly, kind: sh.kind, listeners };
        a.polys.set(sh.id, rec);
      } else {
        const path = rec.poly.getPath();
        const cur: LatLng[] = [];
        for (let i = 0; i < path.getLength(); i++) cur.push({ lat: path.getAt(i).lat(), lng: path.getAt(i).lng() });
        if (!sameRing(cur, sh.ring)) {
          // A new path object: the old one's listeners go with it, so they're re-attached.
          for (const l of rec.listeners.slice(2)) l.remove();
          rec.poly.setPath(sh.ring);
          const np = rec.poly.getPath();
          const id = sh.id;
          const emit = () => {
            if (syncing.current) return;
            const ring: LatLng[] = [];
            for (let i = 0; i < np.getLength(); i++) ring.push({ lat: np.getAt(i).lat(), lng: np.getAt(i).lng() });
            live.current.onEdit(id, ring);
          };
          rec.listeners = [rec.listeners[0], rec.listeners[1], np.addListener("set_at", emit), np.addListener("insert_at", emit), np.addListener("remove_at", emit)];
        }
        rec.kind = sh.kind;
        rec.poly.setOptions(opts);
      }
    }
    for (const [id, rec] of a.polys) {
      if (seen.has(id)) continue;
      for (const l of rec.listeners) l.remove();
      rec.poly.setMap(null);
      a.polys.delete(id);
    }
    syncing.current = false;
  }, [ready, shapes, selected, pencil, wand, corners]);

  // The pointer: a pencil's crosshair, a hand to move the map (Space held too), a pointer to tap with "Outline a piece".
  React.useEffect(() => {
    const a = api.current;
    if (!ready || !a) return;
    a.map.setOptions({ draggableCursor: pencil && !pen.state.panning ? "crosshair" : wand ? "pointer" : null });
  }, [ready, pencil, wand, pen.state.panning]);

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
        <PencilOverlay
          state={pen.state}
          proj={proj}
          mode={pencil}
          view={view}
          targetName={target?.name}
          onLock={pen.lock}
          onBack={pen.back}
          onCancel={pen.cancel}
          onDoneReshape={() => props.onPutDown()}
        />
      </div>
      {!ready ? <div className={s.mapAttr} style={{ left: 6, right: "auto", top: 6, bottom: "auto" }}>Loading the satellite photo…</div> : null}
      {imagery === "usda" ? <div className={s.mapAttr}>USDA NAIP aerial over Google</div> : null}
    </div>
  );
}
