"use client";
// THE SITE PLAN, DRAWN (2026-10-20) — lib/deck/sitePlan's layout at a true
// engineering scale (1" = 10', 20', 30' …), so a reviewer can put a scale on
// the paper: the street, the property lines with their lengths, the house,
// the new deck, its stairs and roof, the distance to every lot line, north,
// the graphic scale. Feet in the SVG's own units, Y flipped.
//
// THE DECK MOVES BY HAND (2026-11-18 — a contractor: "is there a way to be able to move the deck location on the site
// map"). With `onMoveDeck`, the deck (its levels, stairs and roof) is dragged on the sheet itself, mouse, pen or
// finger: it follows the pointer while held (the distances hide until it is let go, since they are measured from where
// it stands), and the shift in feet goes to the page, which keeps it and lines an attached deck up against a wall it
// is let go near (lib/deck/sitePlan snapDeck) — unless Alt (Option) is held. Clicked, the arrow keys move it a foot,
// with Shift five. The page passes none while the plan set is being edited, and the print never shows a handle.
//
// SO DO THE HOUSE AND THE PROPERTY LINES (2026-11-19 — owner: "make the existing house on the site map movable as
// well … and boundary lines, if somebody knows exact boundary lines"). `onMoveHouse`: the house is dragged the same
// way, the deck with it. `onLotRing`: a round handle on every corner of the lot drags it (double-click or Delete takes
// it away), a small one in the middle of every line drags out a new corner (Enter adds it there); the lines' lengths
// follow the pointer while held. Feet per screen pixel are read from the drawing as shown, so the sheets' zoom does
// not matter.
import * as React from "react";
import { addLotCorner, moveLotCorner, removeLotCorner, type SiteLayout, type SitePlan, type XY } from "@/lib/deck/sitePlan";
import { ftIn } from "@/lib/deck/codeTables";
import s from "./deck-permit.module.css";

const ft = (n: number) => ftIn(Math.round(n * 12));
const pts = (ring: readonly XY[]) => ring.map(([x, y]) => `${x},${-y}`).join(" ");

type What = "deck" | "house" | "corner" | "mid";
type Drag = { what: What; i: number; id: number; x0: number; y0: number; ftPerPx: number; dx: number; dy: number };
const r1 = (n: number) => Math.round(n * 10) / 10;
const KEY_STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/** "12′ →  3′ ↑": how far a piece has been dragged. */
function shiftWords(dx: number, dy: number): string {
  const x = Math.abs(dx) >= 0.5 ? `${Math.round(Math.abs(dx))}′ ${dx > 0 ? "→" : "←"}` : "";
  const y = Math.abs(dy) >= 0.5 ? `${Math.round(Math.abs(dy))}′ ${dy > 0 ? "↑" : "↓"}` : "";
  return [x, y].filter(Boolean).join("  ");
}

export function SitePlanSvg({ layout, plan, scaleFtPerIn, storeys, label, onMoveDeck, onMoveHouse, onLotRing }: {
  layout: SiteLayout;
  plan: SitePlan;
  scaleFtPerIn: number;
  storeys: 1 | 2;
  label: string;
  /** The deck moved by hand: feet in the site frame (X right, Y toward the back); `snap` — let go, and may be lined up against a wall. */
  onMoveDeck?: (dxFt: number, dyFt: number, snap: boolean) => void;
  /** The house moved by hand (the deck goes with it). */
  onMoveHouse?: (dxFt: number, dyFt: number) => void;
  /** The lot's outline drawn by hand: its corners, counter-clockwise, in the site frame. */
  onLotRing?: (ring: XY[]) => void;
}) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [focus, setFocus] = React.useState<string | null>(null);
  const b = layout.bounds;
  const pad = scaleFtPerIn * 0.35;
  // Type a reviewer can read at any scale: ~7.5 pt on paper.
  const F = scaleFtPerIn * 0.105;
  // The street runs below the lot's lowest point (a corner moved toward the street takes it down with it).
  const lowY = Math.min(0, ...layout.lot.map((p) => p[1]));
  // Room below the front line for the street and the graphic scale, and beside the lot for north.
  const x0 = b.x0 - pad;
  const y0 = Math.min(b.y0, lowY - F * 9.6) - pad;
  const w = b.x1 + F * 5 - b.x0 + pad * 2;
  const h = b.y1 - y0 + pad;
  const lw = scaleFtPerIn * 0.012;
  const centre = (ring: readonly XY[]): XY => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
  const deckC = centre(layout.deck.flat());
  const houseC = centre(layout.house);
  const north: XY = [b.x1 + F * 2.6, b.y1 - F * 2.2];
  const unit = scaleFtPerIn;

  // ── what is being dragged, and the lot as it would be let go ──
  const ring = React.useMemo<XY[]>(() => {
    if (drag?.what === "corner") return moveLotCorner(layout.lot, drag.i, drag.dx, drag.dy);
    if (drag?.what === "mid") {
      const a = layout.lot[drag.i];
      const c = layout.lot[(drag.i + 1) % layout.lot.length];
      return addLotCorner(layout.lot, drag.i, [(a[0] + c[0]) / 2 + drag.dx, (a[1] + c[1]) / 2 + drag.dy]);
    }
    return layout.lot;
  }, [drag, layout.lot]);
  const lotBox = { x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])) };
  const edges = ring.map((a, i) => {
    const c = ring[(i + 1) % ring.length];
    return { a, b: c, ft: Math.hypot(c[0] - a[0], c[1] - a[1]) };
  });
  const handler = (what: What, i: number) => (e: React.PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    // Feet per screen pixel, measured as drawn — whatever the sheets' zoom.
    setDrag({ what, i, id: e.pointerId, x0: e.clientX, y0: e.clientY, ftPerPx: w / r.width, dx: 0, dy: 0 });
  };
  const onDragMove = (e: React.PointerEvent<SVGElement>) => {
    if (!drag || e.pointerId !== drag.id) return;
    setDrag({ ...drag, dx: (e.clientX - drag.x0) * drag.ftPerPx, dy: -(e.clientY - drag.y0) * drag.ftPerPx });
  };
  const onUp = (e: React.PointerEvent<SVGElement>) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    setDrag(null);
    if (Math.hypot(d.dx, d.dy) < 0.3) return;
    const dx = r1(d.dx);
    const dy = r1(d.dy);
    if (d.what === "deck") onMoveDeck?.(dx, dy, !e.altKey);
    else if (d.what === "house") onMoveHouse?.(dx, dy);
    else if (d.what === "corner") onLotRing?.(moveLotCorner(layout.lot, d.i, dx, dy));
    else {
      const a = layout.lot[d.i];
      const c = layout.lot[(d.i + 1) % layout.lot.length];
      onLotRing?.(addLotCorner(layout.lot, d.i, [(a[0] + c[0]) / 2 + dx, (a[1] + c[1]) / 2 + dy]));
    }
  };
  const common = (what: What, i: number, label: string, key: (e: React.KeyboardEvent<SVGElement>) => void) => ({
    tabIndex: 0,
    role: "button",
    "aria-label": label,
    onPointerDown: handler(what, i),
    onPointerMove: onDragMove,
    onPointerUp: onUp,
    onPointerCancel: () => setDrag(null),
    onLostPointerCapture: () => setDrag(null),
    onKeyDown: key,
    onFocus: () => setFocus(`${what}:${i}`),
    onBlur: () => setFocus(null),
    style: { touchAction: "none" as const },
  });
  const arrows = (e: React.KeyboardEvent<SVGElement>, act: (dx: number, dy: number) => void) => {
    const m = KEY_STEP[e.key];
    if (!m) return false;
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    act(m[0] * step, m[1] * step);
    return true;
  };

  const shifting = drag?.what === "deck" || drag?.what === "house";
  const moving = !!drag;
  const deckShift = drag && (drag.what === "deck" || drag.what === "house") ? `translate(${drag.dx} ${-drag.dy})` : undefined;
  const houseShift = drag?.what === "house" ? `translate(${drag.dx} ${-drag.dy})` : undefined;
  const dBox = layout.deckBox;
  const hBox = layout.houseBox;
  const deckHandle = onMoveDeck
    ? {
        ...common("deck", 0, "The new deck. Drag it to where it will be built. Arrow keys move it a foot; with Shift, five feet.", (e) => {
          arrows(e, (dx, dy) => onMoveDeck(dx, dy, false));
        }),
        "aria-roledescription": "movable deck",
        className: `${s.siteDeckMove} ${drag?.what === "deck" ? s.siteDeckMoving : ""}`,
        "data-site-deck": "",
      }
    : { "data-site-deck": "" };
  const houseHandle = onMoveHouse
    ? {
        ...common("house", 0, "The existing house. Drag it to where it stands on the lot; the deck moves with it. Arrow keys move it a foot; with Shift, five feet.", (e) => {
          arrows(e, (dx, dy) => onMoveHouse(dx, dy));
        }),
        "aria-roledescription": "movable house",
        className: `${s.siteHouseMove} ${drag?.what === "house" ? s.siteDeckMoving : ""}`,
        "data-site-house": "",
      }
    : { "data-site-house": "" };
  const focusBox = (bx: { x0: number; y0: number; x1: number; y1: number }) => (
    <rect x={bx.x0 - F * 0.5} y={-bx.y1 - F * 0.5} width={bx.x1 - bx.x0 + F} height={bx.y1 - bx.y0 + F} className={s.siteDeckFocus} strokeWidth={lw * 1.4} strokeDasharray={`${F * 0.5} ${F * 0.3}`} />
  );
  // A handle a finger or a mouse can take hold of: about 8 px across at full size, whatever the scale.
  const R = F * 0.8;

  return (
    <svg ref={svgRef} className={s.siteSvg} width={`${w / scaleFtPerIn}in`} height={`${h / scaleFtPerIn}in`} viewBox={`${x0} ${-(y0 + h)} ${w} ${h}`} role="img" aria-label={label}>
      <defs>
        <pattern id="siteHatch" width={F * 0.9} height={F * 0.9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={F * 0.9} stroke="#9a9690" strokeWidth={lw * 0.8} />
        </pattern>
      </defs>
      {/* The street */}
      <rect x={lotBox.x0 - F * 3} y={-lowY + F * 1.2} width={lotBox.x1 - lotBox.x0 + F * 6} height={F * 3.2} className={s.siteStreet} />
      <text x={(lotBox.x0 + lotBox.x1) / 2} y={-lowY + F * 3.2} fontSize={F * 1.05} textAnchor="middle" className={s.siteStreetText}>{(plan.street || "STREET").toUpperCase()}</text>
      {/* The lot (as it would be let go, while a corner is held) */}
      <polygon points={pts(ring)} className={s.siteLot} strokeWidth={lw * 2.2} strokeDasharray={`${F * 1.6} ${F * 0.4} ${F * 0.25} ${F * 0.4}`} data-site-lot />
      {edges.map((e, i) => {
        const mx = (e.a[0] + e.b[0]) / 2;
        const my = (e.a[1] + e.b[1]) / 2;
        // Outward of a counter-clockwise ring is to the right of the edge.
        const len = e.ft || 1;
        const nx = (e.b[1] - e.a[1]) / len;
        const ny = -(e.b[0] - e.a[0]) / len;
        const front = Math.abs(ny) >= Math.abs(nx) && ny < 0;
        let ang = (Math.atan2(-(e.b[1] - e.a[1]), e.b[0] - e.a[0]) * 180) / Math.PI;
        if (ang > 90) ang -= 180;
        if (ang < -90) ang += 180;
        const tx = mx + nx * F * (front ? 0.6 : 0.9);
        const ty = my + ny * F * (front ? 0.6 : 0.9);
        return (
          <text key={i} x={tx} y={-ty} fontSize={F * 0.85} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${ang} ${tx} ${-ty})`} className={s.siteEdge} data-site-edge={i}>
            {`${ft(e.ft)} P.L.`}
          </text>
        );
      })}
      {/* The house — one piece, moved by hand on screen */}
      <g {...houseHandle} transform={houseShift}>
        {onMoveHouse && (focus === "house:0" || drag?.what === "house") ? focusBox(hBox) : null}
        <polygon points={pts(layout.house)} fill="url(#siteHatch)" className={s.siteHouse} strokeWidth={lw * 1.6} />
        <text x={houseC[0]} y={-houseC[1] + F * 0.2} fontSize={F * 1.05} textAnchor="middle" className={s.siteLabel}>EXISTING HOUSE</text>
        <text x={houseC[0]} y={-houseC[1] + F * 1.45} fontSize={F * 0.8} textAnchor="middle" className={s.siteNote}>{storeys === 2 ? "two stories" : "one story"}</text>
        {drag?.what === "house" ? (
          <text x={houseC[0]} y={-hBox.y0 + F * 1.6} fontSize={F * 0.95} textAnchor="middle" className={s.siteDimText} data-site-drag-read>{shiftWords(drag.dx, drag.dy)}</text>
        ) : null}
      </g>
      {/* The deck: the roof over it, its levels and stairs, its name — one piece, moved by hand on screen (and with the house) */}
      <g {...deckHandle} transform={deckShift}>
        {onMoveDeck && (focus === "deck:0" || drag?.what === "deck") ? focusBox(dBox) : null}
        {layout.roof ? <polygon points={pts(layout.roof)} className={s.siteRoof} strokeWidth={lw * 1.2} strokeDasharray={`${F * 0.6} ${F * 0.35}`} /> : null}
        {layout.deck.map((r, i) => (
          <polygon key={`d${i}`} points={pts(r)} className={s.siteDeck} strokeWidth={lw * 2} />
        ))}
        {layout.stairs.map((r, i) => (
          <polygon key={`s${i}`} points={pts(r)} className={s.siteStair} strokeWidth={lw * 1.2} />
        ))}
        <text x={deckC[0]} y={-deckC[1] + F * 0.1} fontSize={F * 1.05} textAnchor="middle" className={s.siteLabel}>NEW DECK</text>
        <text x={deckC[0]} y={-deckC[1] + F * 1.3} fontSize={F * 0.8} textAnchor="middle" className={s.siteNote}>{layout.deckWords}{layout.roof ? " · roof over" : ""}</text>
        {drag?.what === "deck" ? (
          <text x={deckC[0]} y={-dBox.y1 - F * 1.1} fontSize={F * 0.95} textAnchor="middle" className={s.siteDimText} data-site-drag-read>{shiftWords(drag.dx, drag.dy)}</text>
        ) : null}
      </g>
      {/* The distances to the lot lines (hidden while anything is being moved: they are measured from where it stands) */}
      {moving ? null : layout.distances.map((dd, i) => {
        const mx = (dd.from[0] + dd.to[0]) / 2;
        const my = (dd.from[1] + dd.to[1]) / 2;
        const vertical = Math.abs(dd.to[1] - dd.from[1]) > Math.abs(dd.to[0] - dd.from[0]);
        return (
          <g key={`dist${i}`} className={s.siteDim}>
            <line x1={dd.from[0]} y1={-dd.from[1]} x2={dd.to[0]} y2={-dd.to[1]} strokeWidth={lw} />
            <circle cx={dd.from[0]} cy={-dd.from[1]} r={F * 0.18} />
            <circle cx={dd.to[0]} cy={-dd.to[1]} r={F * 0.18} />
            <text x={mx + (vertical ? F * 0.5 : 0)} y={-my - (vertical ? 0 : F * 0.45)} fontSize={F * 0.85} textAnchor={vertical ? "start" : "middle"} className={s.siteDimText}>{ft(dd.ft)}</text>
          </g>
        );
      })}
      {/* The house to the front line (not for a deck in front: the deck's own distance says it) */}
      <g className={s.siteDim} display={layout.deckSide === "front" || moving ? "none" : undefined}>
        <line x1={houseC[0]} y1={-layout.houseBox.y0} x2={houseC[0]} y2={0} strokeWidth={lw} strokeDasharray={`${F * 0.4} ${F * 0.25}`} />
        <text x={houseC[0] + F * 0.5} y={-layout.houseBox.y0 / 2} fontSize={F * 0.85} className={s.siteDimText}>{`${ft(layout.houseFrontFt)} TO FRONT P.L.`}</text>
      </g>
      {/* North */}
      <g transform={`translate(${north[0]} ${-north[1]}) rotate(${plan.northDeg})`} className={s.siteNorth}>
        <circle r={F * 1.3} fill="none" strokeWidth={lw * 1.2} />
        <polygon points={`0,${-F * 1.25} ${F * 0.5},${F * 0.6} 0,${F * 0.25} ${-F * 0.5},${F * 0.6}`} />
        <text y={-F * 1.55} fontSize={F * 1.05} textAnchor="middle">N</text>
      </g>
      {/* The graphic scale */}
      <g className={s.siteScale} transform={`translate(${lotBox.x0} ${-lowY + F * 6.8})`}>
        <rect x={0} y={0} width={unit} height={F * 0.35} fill="#0a0a0a" />
        <rect x={unit} y={0} width={unit} height={F * 0.35} fill="#fff" stroke="#0a0a0a" strokeWidth={lw} />
        <text x={0} y={F * 1.3} fontSize={F * 0.75} textAnchor="middle">0</text>
        <text x={unit} y={F * 1.3} fontSize={F * 0.75} textAnchor="middle">{unit}&apos;</text>
        <text x={unit * 2} y={F * 1.3} fontSize={F * 0.75} textAnchor="middle">{unit * 2}&apos;</text>
      </g>
      {/* The lot's handles, on screen only: a corner to drag, a line's middle to drag a new corner out of */}
      {onLotRing && !shifting ? (
        <g className={s.siteLotHandles} data-site-lot-handles>
          {layout.lot.map((a, i) => {
            const c = layout.lot[(i + 1) % layout.lot.length];
            const m: XY = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
            const held = drag?.what === "mid" && drag.i === i;
            if (drag && !held) return null;
            const at: XY = held ? [m[0] + drag.dx, m[1] + drag.dy] : m;
            return (
              <g
                key={`m${i}`}
                {...common("mid", i, `Add a corner on line ${i + 1} of the lot: drag it out, or press Enter to add it in the middle.`, (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onLotRing(addLotCorner(layout.lot, i, m));
                  }
                })}
                className={s.siteMid}
                data-site-mid={i}
              >
                <circle cx={at[0]} cy={-at[1]} r={R * 1.3} className={s.siteHit} />
                <circle cx={at[0]} cy={-at[1]} r={R * 0.6} strokeWidth={lw * 1.4} />
              </g>
            );
          })}
          {layout.lot.map((p, i) => {
            const held = drag?.what === "corner" && drag.i === i;
            if (drag && !held) return null;
            const at: XY = held ? [p[0] + drag.dx, p[1] + drag.dy] : p;
            return (
              <g
                key={`c${i}`}
                {...common("corner", i, `Corner ${i + 1} of the lot: drag it to the property line's true corner. Arrow keys move it a foot; Delete takes it away.`, (e) => {
                  if (arrows(e, (dx, dy) => onLotRing(moveLotCorner(layout.lot, i, dx, dy)))) return;
                  if (e.key === "Delete" || e.key === "Backspace") {
                    e.preventDefault();
                    const less = removeLotCorner(layout.lot, i);
                    if (less) onLotRing(less);
                  }
                })}
                onDoubleClick={() => {
                  const less = removeLotCorner(layout.lot, i);
                  if (less) onLotRing(less);
                }}
                className={`${s.siteCorner} ${focus === `corner:${i}` || held ? s.siteCornerOn : ""}`}
                data-site-corner={i}
              >
                <circle cx={at[0]} cy={-at[1]} r={R * 1.6} className={s.siteHit} />
                <circle cx={at[0]} cy={-at[1]} r={R} strokeWidth={lw * 1.8} />
              </g>
            );
          })}
        </g>
      ) : null}
    </svg>
  );
}
