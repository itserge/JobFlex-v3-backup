"use client";
// THE YARD, DRAWN ON THE USDA PHOTO (2026-11-16). Where Google's satellite map can't load — no key, a key Google
// refuses, a network that blocks it — the contractor still draws: the USDA aerial the yard was read from, the lot line
// over it, the areas in their colours with their names and square feet, and the same pencil (use-pencil). The wheel or
// + / − zooms about the pointer, the hand (or Space held) moves the photo, a tap selects an area, and "Outline a piece"
// traces the lawn or bed under a tap.
import * as React from "react";
import s from "./lawn.module.css";
import { fromPx, toPx, type Grid, type LatLng, type Pt } from "@/lib/lawn/geo";
import { labelPoint, ringSqft } from "@/lib/lawn/shapes";
import { hostZoom, localPoint, usePencil, type Projection } from "./use-pencil";
import { PencilOverlay } from "./pencil-overlay";
import { AreaTools } from "./area-tools";
import { SHAPE_STYLE } from "./shape-style";
import { areaAt, LABEL_CLASS, type DrawMapProps } from "./lawn-draw-map";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const ORDER = { lawn: 0, cut: 1, bed: 2, clear: 3, gravel: 4, wash: 5, roof: 6 } as const;

type View = { k: number; x: number; y: number };

export function PhotoDrawMap(props: DrawMapProps & { grid: Grid; photoUrl: string }) {
  const { grid: g, photoUrl, lotRing, frame, shapes, sqftOf, selected, pencil, wand, snapRings } = props;
  const stageRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);
  // The view the contractor moved to; until then, the frame (the yard, or the lot) filling the stage.
  const [moved, setV] = React.useState<View | null>(null);
  const live = React.useRef(props);
  React.useEffect(() => {
    live.current = props;
  });

  // The stage's size (the observer reports it once at the start, then on every change).
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = React.useMemo<View | null>(() => {
    if (!size) return null;
    const box = frame
      ? (() => {
          const a = toPx(g, { lat: frame.north, lng: frame.west });
          const b = toPx(g, { lat: frame.south, lng: frame.east });
          return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
        })()
      : { x0: 0, y0: 0, x1: g.w, y1: g.h };
    const bw = Math.max(1, box.x1 - box.x0);
    const bh = Math.max(1, box.y1 - box.y0);
    const k = Math.min(size.w / bw, size.h / bh) * 0.95;
    return { k, x: size.w / 2 - ((box.x0 + box.x1) / 2) * k, y: size.h / 2 - ((box.y0 + box.y1) / 2) * k };
  }, [size, frame, g]);
  const v = moved ?? fit;
  // A number that changes whenever the view does, for the pencil's cached screen positions.
  const view = v ? v.k * 1e4 + v.x * 31 + v.y * 17 : 0;

  const proj = React.useMemo<Projection | null>(
    () =>
      v
        ? {
            toPx: (ll: LatLng) => {
              const q = toPx(g, ll);
              return { x: q.x * v.k + v.x, y: q.y * v.k + v.y };
            },
            toLL: (p: Pt) => fromPx(g, { x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k }),
          }
        : null,
    [v, g],
  );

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
  const panning = !pencil || pen.state.panning;

  /** Zoom by `f` about a point on the stage. */
  const zoomAt = React.useCallback(
    (f: number, at?: Pt) => {
      setV((was) => {
        const cur = was ?? fit;
        if (!cur || !size) return was;
        const whole = Math.min(size.w / g.w, size.h / g.h);
        const k = Math.max(whole * 0.6, Math.min(cur.k * f, 24));
        const c = at ?? { x: size.w / 2, y: size.h / 2 };
        return { k, x: c.x - ((c.x - cur.x) * k) / cur.k, y: c.y - ((c.y - cur.y) * k) / cur.k };
      });
    },
    [size, g, fit],
  );

  // The wheel zooms (a listener that may stop the page scrolling); a drag with the hand moves the photo; a tap selects.
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0022), localPoint(el, e, hostZoom(el)));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  // The dashboard shell scales the page (CSS zoom): window pixels are divided by it to be the photo's own.
  const drag = React.useRef<{ id: number; x: number; y: number; moved: boolean; z: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("[data-pencil-skip]")) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, z: hostZoom(e.currentTarget as HTMLElement) };
    if (panning) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = (e.clientX - d.x) / d.z;
    const dy = (e.clientY - d.y) / d.z;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (!panning) return;
    d.x = e.clientX;
    d.y = e.clientY;
    setV((was) => {
      const cur = was ?? fit;
      return cur ? { ...cur, x: cur.x + dx, y: cur.y + dy } : was;
    });
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || !proj || pencil) return;
    const p = localPoint(e.currentTarget as HTMLElement, e, d.z);
    const at = proj.toLL(p);
    if (props.erase) {
      const id = areaAt(p, shapes, null, proj.toPx);
      if (id) live.current.onErase?.(id);
      return;
    }
    if (wand && at) return live.current.onWand(at);
    live.current.onSelect(areaAt(p, shapes, selected, proj.toPx));
  };

  const ring = (r: LatLng[]) => (proj ? r.map((q) => proj.toPx(q)!).map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ") : "");
  const lot = ring(lotRing);
  const drawOrder = [...shapes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.id === selected ? 1 : 0) - (b.id === selected ? 1 : 0));
  // Labels: the bigger first; one that would sit on a label already placed is left off at this zoom.
  const labels = React.useMemo(() => {
    if (!proj) return [];
    return shapes
      .map((sh) => {
        const holes = sh.kind === "lawn" ? shapes.filter((x) => x.kind !== "lawn").map((x) => x.ring) : [];
        const at = proj.toPx(labelPoint(sh.ring, holes))!;
        const text = `${sh.name} · ${fmt(sqftOf[sh.id] ?? ringSqft(sh.ring))} sq ft`;
        return { sh, at, text, sqft: sqftOf[sh.id] ?? 0 };
      })
      .sort((a, b) => b.sqft - a.sqft)
      .filter((l, i, all) => {
        const w = l.text.length * 7 + 22;
        return !all.slice(0, i).some((o) => Math.abs(o.at.x - l.at.x) < (w + o.text.length * 7 + 22) / 2 && Math.abs(o.at.y - l.at.y) < 24);
      });
  }, [shapes, sqftOf, proj]);

  return (
    <div className={s.drawWrap} data-lawn-draw-map data-lawn-map-kind="photo">
      <div
        ref={stageRef}
        className={`${s.drawStage} ${s.drawMap} ${s.photoStage}`}
        style={{ touchAction: "none", cursor: pencil && !pen.state.panning ? "crosshair" : wand || props.erase ? "pointer" : "grab" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        data-pencil={pencil ?? "none"}
      >
        {v && photoUrl ? (
          // Sized, not scaled: the browser then smooths the photo instead of blowing up its pixels.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="" draggable={false} className={s.photoImg} style={{ width: g.w * v.k, height: g.h * v.k, transform: `translate(${v.x}px, ${v.y}px)` }} />
        ) : null}
        <svg className={s.pencilSvg} aria-hidden="true">
          {lot ? (
            <>
              <polygon points={lot} fill="none" stroke="#000000" strokeOpacity={0.45} strokeWidth={4} />
              <polygon points={lot} fill="none" stroke="#fbcfe8" strokeWidth={2} strokeDasharray="6 5" />
            </>
          ) : null}
          {drawOrder.map((sh) => {
            const st = SHAPE_STYLE[sh.kind];
            const on = sh.id === selected;
            return (
              <polygon
                key={sh.id}
                points={ring(sh.ring)}
                fill={st.fill}
                fillOpacity={on ? st.fillOpacity + 0.12 : st.fillOpacity}
                stroke={on ? "#ffffff" : st.line}
                strokeWidth={on ? 3 : 2}
                strokeDasharray={st.dash ? "6 4" : undefined}
                strokeLinejoin="round"
                data-lawn-area-shape={sh.id}
              />
            );
          })}
        </svg>
        {labels.map((l) => (
          <div
            key={l.sh.id}
            className={`${s.mapLabel} ${LABEL_CLASS[l.sh.kind] ?? ""} ${l.sh.id === selected ? s.mapLabelOn : ""}`}
            style={{ transform: `translate(${l.at.x}px, ${l.at.y}px) translate(-50%, -50%)`, pointerEvents: "none" }}
          >
            {l.text}
          </div>
        ))}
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
        <div className={s.zoomBtns} data-pencil-skip>
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.4)} data-lawn-zoom-in>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.4)}>
            −
          </button>
        </div>
      </div>
      <div className={s.mapAttr}>USDA NAIP aerial photo</div>
    </div>
  );
}
