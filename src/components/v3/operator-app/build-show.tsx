"use client";
// THE BOARD SHOWS WHAT IT BUILT (2026-12-07). The owner, after his first roof estimates by voice on the Operator's
// board: "for roof estimate need to show roof when found at AI Operator and when building deck need show at AI
// Operator — make smart show, interactivity, agentic."
//
// The phone's sheet has drawn these since November (../assistant/operator-sheet: the deck's own plan drawn on in its
// build order, a fence on its lot, a roof from the air); the board, which is newer, showed words only. This is the
// same picture in the board's own look, from the same routes — nothing about the picture is new:
//  · a DECK: the Deck Studio's plan (api/assistant/drawing → lib/deck/iso), its lines drawn on in the order the deck
//    is really built — footings, posts, beams, joists, boards, rail;
//  · a FENCE: the lot, the house, then the fence line and its gates, north up;
//  · a ROOF: the photo from the air with the pin on the roof, the squares and the pitch on it (never an outline) —
//    and, WHILE it is still being measured, the house from the air by the address alone (api/assistant/aerial), with
//    a line sweeping over it: the picture is there the moment the address is found, the numbers follow.
// Which picture a card may ask for is decided in lib/assistant/board (showFor), which is pure and checked; this only
// draws. A picture that cannot be had (no key here, no drawing kept with the proposal) shows nothing — a card is
// never left with an empty frame.
import { useEffect, useRef, useState } from "react";
import type { BoardShow } from "@/lib/assistant/board";

type Pt = { x: number; y: number };
type DeckDrawing = { kind?: undefined; viewBox: string; faces: { d: string; rank: number; layer: string }[] };
type FenceDrawing = { kind: "fence"; lots: Pt[][]; houses: { ring: Pt[]; subject: boolean }[]; fence: (Pt & { gap?: boolean })[]; gates: { x: number; y: number; widthFt: number }[] };
type RoofDrawing = { kind: "roof"; photo: string | null; squares: number | null; pitch: string | null };
export type Drawing = DeckDrawing | FenceDrawing | RoofDrawing;

// One read of a proposal's drawing for the whole visit: the card and its sheet show the same one, and a board that
// redraws as requests move on never asks twice. "No drawing" (404) is an answer and is kept; a failed read is not.
const got = new Map<string, Drawing | null>();
const asked = new Map<string, Promise<Drawing | null>>();

function ask(id: string): Promise<Drawing | null> {
  let p = asked.get(id);
  if (!p) {
    p = fetch(`/api/assistant/drawing/${id}`)
      .then(async (r) => {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as Drawing;
      })
      .then((d) => {
        got.set(id, d);
        return d;
      })
      .catch(() => {
        asked.delete(id);
        return null;
      });
    asked.set(id, p);
  }
  return p;
}

/** A proposal's drawing: undefined while it is being read, null when there is none. */
export function useDrawing(id: string | null): Drawing | null | undefined {
  const [read, setRead] = useState<{ id: string; d: Drawing | null } | null>(null);
  useEffect(() => {
    if (!id || got.has(id)) return;
    let on = true;
    void ask(id).then((d) => {
      if (on) setRead({ id, d });
    });
    return () => {
      on = false;
    };
  }, [id]);
  if (!id) return null;
  if (got.has(id)) return got.get(id) ?? null;
  return read?.id === id ? read.d : undefined;
}

const WAIT_WORD: Record<NonNullable<BoardShow["hint"]>, string> = { deck: "Drawing the deck", roof: "Getting the roof from the air", fence: "Drawing the fence on its lot" };

/** The picture of what a card built or found. `size`: on the card's face — where the whole picture is one button
 *  that opens the card (`onOpen`) — or large in its sheet, where a touch plays the drawing again or brings the roof
 *  closer. Nothing at all when there is no picture: the card keeps no empty strip for it. */
export function BuildShow({ show, size, onOpen }: { show: BoardShow; size: "card" | "sheet"; onOpen?: () => void }) {
  const d = useDrawing(show.proposalId);
  const [gone, setGone] = useState(false);
  const lost = () => setGone(true);
  let pic: React.ReactNode = null;
  if (show.aerial) pic = <Looking id={show.aerial} size={size} onLost={lost} />;
  else if (d === undefined)
    pic = show.hint ? (
      <div className="opb-show" data-size={size} data-kind={show.hint} data-state="loading" data-opb-show="loading">
        <span className="opb-show-cap">
          <b>{WAIT_WORD[show.hint]}</b>
        </span>
      </div>
    ) : null;
  else if (!d) pic = null;
  else if (d.kind === "roof") pic = d.photo ? <RoofShot d={d} size={size} onLost={lost} /> : null;
  else if (d.kind === "fence") pic = d.lots.length + d.houses.length + d.fence.length ? <FencePlan d={d} size={size} tags={show.tags} /> : null;
  else pic = d.faces.length ? <DeckPlan d={d} size={size} tags={show.tags} /> : null;
  if (!pic || gone) return null;
  if (size === "sheet" || !onOpen) return pic;
  return (
    <button type="button" className="opb-show-b" onClick={onOpen} aria-label="See it larger" data-opb-show-open>
      {pic}
    </button>
  );
}

/** Draw the paths on in rank order, each line from nothing to its length (all there at once under reduced motion). */
function useDrawOn(ref: React.RefObject<SVGSVGElement | null>, key: unknown, turn: number) {
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
    const ranks = [...new Set(paths.map((p) => Number(p.dataset.rank)))].sort((a, b) => a - b);
    // The whole drawing in about three seconds, however many steps the build has.
    const gap = Math.min(320, 2600 / Math.max(1, ranks.length));
    for (const p of paths) {
      const L = p.getTotalLength();
      p.style.transition = "none";
      p.style.strokeDasharray = `${L}`;
      p.style.strokeDashoffset = `${L}`;
      p.style.fillOpacity = "0";
    }
    void svg.getBoundingClientRect();
    for (const p of paths) {
      const r = Math.max(0, ranks.indexOf(Number(p.dataset.rank)));
      p.style.transition = still ? "none" : `stroke-dashoffset 420ms linear ${r * gap}ms, fill-opacity 380ms ease ${r * gap + 260}ms`;
      p.style.strokeDashoffset = "0";
      p.style.fillOpacity = "1";
    }
  }, [ref, key, turn]);
}

function Tags({ tags }: { tags: readonly string[] }) {
  if (!tags.length) return null;
  return (
    <span className="opb-show-tags">
      {tags.slice(0, 3).map((t) => (
        <b key={t}>{t}</b>
      ))}
    </span>
  );
}

/** The deck's own plan, its lines drawn on in the real build order (the ranks the Deck Studio builds in). */
function DeckPlan({ d, size, tags }: { d: DeckDrawing; size: "card" | "sheet"; tags: readonly string[] }) {
  const ref = useRef<SVGSVGElement>(null);
  const [turn, setTurn] = useState(0);
  useDrawOn(ref, d, turn);
  const svg = (
    <svg ref={ref} viewBox={d.viewBox} role="img" aria-label="The deck's drawing">
      {d.faces.map((f, i) => (
        <path key={i} d={f.d} data-rank={f.rank} data-layer={f.layer} />
      ))}
    </svg>
  );
  return (
    <div className="opb-show" data-size={size} data-kind="deck" data-state="ok" data-opb-show="deck">
      <span className="opb-show-cap">
        <b>Deck Studio · plan</b>
      </span>
      {size === "sheet" ? (
        <button type="button" className="opb-show-touch" aria-label="Draw it again" onClick={() => setTurn((n) => n + 1)} data-opb-show-again>
          {svg}
        </button>
      ) : (
        svg
      )}
      <Tags tags={tags} />
    </div>
  );
}

/** The fence on its lot (feet, north up): the lot lines, the house, then the fence and its gates, drawn on in that order. */
function FencePlan({ d, size, tags }: { d: FenceDrawing; size: "card" | "sheet"; tags: readonly string[] }) {
  const ref = useRef<SVGSVGElement>(null);
  const [turn, setTurn] = useState(0);
  useDrawOn(ref, d, turn);
  const all = [...d.lots.flat(), ...d.houses.flatMap((h) => h.ring), ...d.fence];
  if (!all.length) return null;
  const minX = Math.min(...all.map((p) => p.x)) - 8;
  const maxX = Math.max(...all.map((p) => p.x)) + 8;
  const minY = Math.min(...all.map((p) => p.y)) - 8;
  const maxY = Math.max(...all.map((p) => p.y)) + 8;
  const X = (x: number) => (x - minX).toFixed(1);
  const Y = (y: number) => (maxY - y).toFixed(1);
  const ring = (pts: Pt[]) => `M ${pts.map((p) => `${X(p.x)} ${Y(p.y)}`).join(" L ")} Z`;
  const line = (pts: (Pt & { gap?: boolean })[]) => pts.map((p, i) => `${i === 0 || p.gap ? "M" : "L"} ${X(p.x)} ${Y(p.y)}`).join(" ");
  const svg = (
    <svg ref={ref} viewBox={`0 0 ${(maxX - minX).toFixed(1)} ${(maxY - minY).toFixed(1)}`} role="img" aria-label="The fence on its lot">
      {d.lots.map((lot, i) => (
        <path key={`l${i}`} className="lot" d={ring(lot)} data-rank={0} />
      ))}
      {d.houses.map((h, i) => (
        <path key={`h${i}`} className={h.subject ? "house" : "neighbor"} d={ring(h.ring)} data-rank={1} />
      ))}
      <path className="run" d={line(d.fence)} data-rank={2} />
      {d.gates.map((g, i) => (
        <path key={`g${i}`} className="gate" d={`M ${(g.x - minX - g.widthFt / 2).toFixed(1)} ${Y(g.y)} l ${g.widthFt.toFixed(1)} 0`} data-rank={3} />
      ))}
    </svg>
  );
  return (
    <div className="opb-show" data-size={size} data-kind="fence" data-state="ok" data-opb-show="fence">
      <span className="opb-show-cap">
        <b>Fence · on the lot</b>
      </span>
      {size === "sheet" ? (
        <button type="button" className="opb-show-touch" aria-label="Draw it again" onClick={() => setTurn((n) => n + 1)} data-opb-show-again>
          {svg}
        </button>
      ) : (
        svg
      )}
      <Tags tags={tags} />
    </div>
  );
}

/** The roof from the air: the photo centred on the measurement's pin, the pin on it, the squares and the pitch. In
 *  the sheet a touch brings it closer and back. No photo (no key here, no pin): nothing is shown. */
function RoofShot({ d, size, onLost }: { d: RoofDrawing; size: "card" | "sheet"; onLost: () => void }) {
  const [got, setGot] = useState<"loading" | "ok" | "bad">("loading");
  const [near, setNear] = useState(false);
  if (!d.photo || got === "bad") return null;
  const tags = [d.squares ? `${d.squares} squares` : "", d.pitch ? `${d.pitch} pitch` : ""].filter(Boolean);
  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- a same-origin picture streamed by the photo route, not an optimisable asset
    <img
      src={d.photo}
      alt="The roof from the air, the pin on it"
      draggable={false}
      onLoad={() => setGot("ok")}
      onError={() => {
        setGot("bad");
        onLost();
      }}
    />
  );
  return (
    <div className="opb-show" data-size={size} data-kind="roof" data-state={got} data-near={near || undefined} data-opb-show="roof">
      <span className="opb-show-cap">
        <b>{got === "ok" ? "Roof · from the air" : WAIT_WORD.roof}</b>
      </span>
      {size === "sheet" ? (
        <button type="button" className="opb-show-touch" aria-label={near ? "Step back" : "Come closer"} aria-pressed={near} onClick={() => setNear((n) => !n)} data-opb-show-near>
          {img}
          <i className="opb-show-pin" aria-hidden />
        </button>
      ) : (
        <>
          {img}
          <i className="opb-show-pin" aria-hidden />
        </>
      )}
      {got === "ok" ? <Tags tags={tags} /> : null}
    </div>
  );
}

/** A roof being measured: the house from the air by its address, a line sweeping over it until the numbers are in. */
function Looking({ id, size, onLost }: { id: string; size: "card" | "sheet"; onLost: () => void }) {
  const [got, setGot] = useState<"loading" | "ok" | "bad">("loading");
  if (got === "bad") return null;
  return (
    <div className="opb-show" data-size={size} data-kind="roof" data-state={got} data-looking="" data-opb-show="aerial">
      <span className="opb-show-cap">
        <b>{got === "ok" ? "Found it · measuring the roof" : "Finding the house from the air"}</b>
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a same-origin picture streamed by the aerial route */}
      <img
        src={`/api/assistant/aerial/${id}`}
        alt="The house from the air"
        draggable={false}
        onLoad={() => setGot("ok")}
        onError={() => {
          setGot("bad");
          onLost();
        }}
      />
      {got === "ok" ? <i className="opb-scan" aria-hidden /> : null}
    </div>
  );
}
