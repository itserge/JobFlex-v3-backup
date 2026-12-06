// THE CARD'S PICTURE (owner, 2026-12-05 — "image specifically aren't supposed to
// be icons … something a bit more specific, realistic, so it wouldn't look like
// scribbles"). The New estimate picker's cards wear a drawing again, on a plate
// as they did before 2026-12-03 — but each one is now a picture of
// the thing the estimator works on, built from SOLID shapes: a shingled roof on
// its house, a fence with its gate, a deck on its posts, a condenser on its pad.
// The plates that were taken off that day were thin line-work with dimension
// ticks and sheet numbers, and at card size eleven of them read as the same
// blue noise. So: no annotation text, no dimension strings, no hatching.
//
// The plate is the tool's own colour (owner, 2026-12-05 — no longer one blueprint
// blue for every card). The palette, in estimators-global.css (.estp-dia):
//   a   the lit face, solid paper          k    an opening, cut back to the plate's colour
//   b   a face in half light               ln   a paper outline (the ground line, a rail)
//   c   a face in shade                    th   a thin paper line (siding, balusters)
//   ik  a plate-coloured line ON a paper face (a shingle course, a board seam)
//   ikb the same, heavier (a wall on a plan, a gate's brace)
//   ms  a dashed paper outline (an area being measured)
// Same 164×72 box for every drawing, so the plates line up across the grid.
//
// Keyed by the engine's id (estimators-data). An engine without a drawing gets
// the estimate sheet — a new estimator is never a blank plate.

import type { ReactNode } from "react";

const SHEET: ReactNode = (
  <>
    <rect className="a" x="46" y="5" width="58" height="62" />
    <rect className="k" x="53" y="12" width="24" height="6" />
    <path className="ik" d="M53 27 H83 M53 35 H79 M53 43 H85 M53 51 H75" />
    <path className="ik" d="M90 27 H97 M90 35 H97 M90 43 H97 M90 51 H97" />
    <path className="ikb" d="M53 57.5 H97" />
    <rect className="k" x="85" y="60.5" width="12" height="3.5" />
    {/* the pencil it is written with */}
    <path className="b" d="M143 6 L151 12 L124 49 L116 43 Z" />
    <path className="a" d="M116 43 L124 49 L112 56 Z" />
    <path className="c" d="M143 6 L151 12 L154 8 L146 2 Z" />
  </>
);

const ART: Record<string, ReactNode> = {
  // MANUAL — line items: an estimate sheet with its rows, amounts and total.
  manual: SHEET,

  // SMART PROPOSAL — describe it: what was said, and the proposal it becomes.
  smart: (
    <>
      <path className="a" d="M12 10 H72 V44 H36 L25 55 V44 H12 Z" />
      <path className="ik" d="M21 20 H63 M21 27 H57 M21 34 H47" />
      <path className="ln" d="M82 33 H100 M94 27 L100 33 L94 39" />
      <rect className="a" x="110" y="6" width="42" height="60" />
      <rect className="k" x="116" y="12" width="17" height="5" />
      <path className="ik" d="M116 25 H146 M116 32 H146 M116 39 H146 M116 46 H146" />
      <path className="ikb" d="M116 53 H146" />
      <rect className="k" x="134" y="57" width="12" height="4" />
    </>
  ),

  // BLUEPRINT — read the plans: a plan sheet, its walls, a door, the title block.
  blueprint: (
    <>
      <rect className="a" x="24" y="6" width="116" height="60" />
      <path className="ikb" d="M34 14 H98 V58 H34 Z M64 14 V30 M64 42 V58 M34 36 H48 M57 36 H64" />
      <path className="ik" d="M64 30 H75 M75 30 A11 11 0 0 1 64 41" />
      <path className="ik" d="M76 17 H90 M37 44 V54" />
      <rect className="k" x="108" y="46" width="24" height="12" />
      <path className="ik" d="M108 16 H132 M108 23 H132 M108 30 H124" />
    </>
  ),

  // DESIGN STUDIO — design the room: a room with its window, sofa, lamp and plant.
  design: (
    <>
      <rect className="c" x="50" y="8" width="64" height="38" />
      <path className="b" d="M50 46 H114 L150 70 H14 Z" />
      <path className="th" d="M50 8 L24 0 M114 8 L140 0" />
      <rect className="k" x="57" y="14" width="22" height="18" />
      <path className="th" d="M57 14 H79 V32 H57 Z M68 14 V32 M57 23 H79" />
      <rect className="a" x="92" y="15" width="14" height="10" />
      <rect className="a" x="62" y="36" width="44" height="9" />
      <rect className="a" x="58" y="43" width="52" height="11" />
      <path className="ik" d="M84 45 V54 M62 45 H106" />
      <path className="ln" d="M62 54 V58 M106 54 V58" />
      <path className="ln" d="M36 60 V28 M31 60 H41" />
      <path className="a" d="M30 28 H42 L39 18 H33 Z" />
      <path className="a" d="M124 58 H134 L132 66 H126 Z" />
      <path className="ln" d="M129 58 V46 M129 52 L123 46 M129 50 L135 44" />
    </>
  ),

  // WOOD STUDIO — cut list, build plan: a table of boards, and the stock beside it.
  wood: (
    <>
      <path className="ln" d="M6 64 H158" />
      <path className="a" d="M40 22 H104 L116 32 H28 Z" />
      <path className="ik" d="M36 25.3 H108 M32 28.7 H112" />
      <rect className="b" x="30" y="32" width="84" height="6" />
      <rect className="c" x="46" y="38" width="5" height="20" />
      <rect className="c" x="93" y="38" width="5" height="20" />
      <rect className="b" x="32" y="38" width="7" height="26" />
      <rect className="b" x="105" y="38" width="7" height="26" />
      <rect className="a" x="124" y="57" width="30" height="7" />
      <rect className="b" x="127" y="50" width="26" height="7" />
      <rect className="a" x="130" y="43" width="20" height="7" />
      <path className="ik" d="M128 60.5 H135 M141 60.5 H149 M134 46.5 H145" />
    </>
  ),

  // YARD AND LAWN WORKS — measure from the air: the lot from above, its mown
  // lawn, the house's L-shaped roof with its ridges and chimney, the drive, the
  // trees, and one area being measured.
  lawn: (
    <>
      <rect className="c" x="20" y="5" width="124" height="62" />
      <path className="c" d="M20 5 H144 V13 H20 Z M20 21 H144 V29 H20 Z M20 37 H144 V45 H20 Z M20 53 H144 V61 H20 Z" />
      <rect className="b" x="86" y="44" width="16" height="23" />
      <path className="a" d="M54 12 H104 V44 H84 V32 H54 Z" />
      <path className="ik" d="M54 22 H94 V44 M84 32 L94 22 L104 12" />
      <rect className="k" x="62" y="15" width="5" height="4" />
      <circle className="a" cx="35" cy="18" r="8" />
      <circle className="k" cx="35" cy="18" r="1.6" />
      <circle className="b" cx="132" cy="17" r="6" />
      <circle className="a" cx="126" cy="52" r="7" />
      <circle className="k" cx="126" cy="52" r="1.5" />
      <path className="ms" d="M36 50 H76 V62 H36 Z" />
      <path className="a" d="M34 48 h4 v4 h-4 Z M74 48 h4 v4 h-4 Z M74 60 h4 v4 h-4 Z M34 60 h4 v4 h-4 Z" />
    </>
  ),

  // ROOF — satellite trace: a house under its shingled roof, chimney behind.
  roof: (
    <>
      <path className="ln" d="M6 63 H158" />
      <rect className="b" x="100" y="5" width="10" height="14" />
      <path className="a" d="M54 11 H110 L132 37 H32 Z" />
      <path className="ik" d="M48.5 17.5 H115.5 M43 24 H121 M37.5 30.5 H126.5" />
      <path
        className="ik"
        d="M62 11 V17.5 M78 11 V17.5 M94 11 V17.5 M56 17.5 V24 M70 17.5 V24 M86 17.5 V24 M102 17.5 V24 M48 24 V30.5 M62 24 V30.5 M78 24 V30.5 M94 24 V30.5 M110 24 V30.5 M42 30.5 V37 M56 30.5 V37 M70 30.5 V37 M86 30.5 V37 M102 30.5 V37 M118 30.5 V37"
      />
      <rect className="c" x="40" y="37" width="84" height="26" />
      <rect className="a" x="76" y="45" width="12" height="18" />
      <rect className="k" x="50" y="43" width="16" height="12" />
      <rect className="k" x="98" y="43" width="16" height="12" />
      <path className="th" d="M50 43 H66 V55 H50 Z M58 43 V55 M98 43 H114 V55 H98 Z M106 43 V55" />
    </>
  ),

  // FENCE — map trace: two runs of boards between capped posts, the gate between them.
  fence: (
    <>
      <path className="ln" d="M6 63 H158" />
      <rect className="b" x="18" y="20" width="40" height="40" />
      <rect className="a" x="64" y="20" width="36" height="40" />
      <rect className="b" x="106" y="20" width="40" height="40" />
      <path
        className="ik"
        d="M24.7 20 V60 M31.3 20 V60 M38 20 V60 M44.7 20 V60 M51.3 20 V60 M112.7 20 V60 M119.3 20 V60 M126 20 V60 M132.7 20 V60 M139.3 20 V60"
      />
      <path className="ik" d="M70 20 V60 M76 20 V60 M82 20 V60 M88 20 V60 M94 20 V60" />
      <path className="ikb" d="M64 26 H100 M64 54 H100 M64 54 L100 26" />
      <path
        className="a"
        d="M12 14 H18 V63 H12 Z M58 14 H64 V63 H58 Z M100 14 H106 V63 H100 Z M146 14 H152 V63 H146 Z M10.5 11.5 H19.5 V14 H10.5 Z M56.5 11.5 H65.5 V14 H56.5 Z M98.5 11.5 H107.5 V14 H98.5 Z M144.5 11.5 H153.5 V14 H144.5 Z"
      />
    </>
  ),

  // VIDEO — walk it on video: a phone on its side, the house in its viewfinder, recording.
  video: (
    <>
      <rect className="a" x="36" y="7" width="92" height="58" rx="6" />
      <rect className="k" x="44" y="12" width="70" height="48" />
      <circle className="k" cx="121" cy="36" r="2.4" />
      <rect className="b" x="64" y="36" width="30" height="18" />
      <path className="a" d="M59 37 L79 22 L99 37 Z" />
      <rect className="k" x="75" y="43" width="8" height="11" />
      <path className="ln" d="M49 23 V17 H55 M103 17 H109 V23 M109 49 V55 H103 M55 55 H49 V49" />
      <circle className="a" cx="58" cy="22.5" r="2.2" />
    </>
  ),

  // HVAC — measure the house: the outdoor unit on its pad, fan on top, piped into the wall.
  hvac: (
    <>
      <path className="ln" d="M6 63 H158" />
      <rect className="c" x="112" y="4" width="46" height="59" />
      <path className="th" d="M112 13 H158 M112 22 H158 M112 31 H158 M112 40 H158 M112 49 H158 M112 58 H158" />
      <rect className="k" x="126" y="10" width="20" height="16" />
      <path className="th" d="M126 10 H146 V26 H126 Z M136 10 V26" />
      <rect className="b" x="34" y="59" width="70" height="4" />
      <rect className="b" x="40" y="26" width="50" height="33" />
      <path className="ik" d="M45 32 H85 M45 37.5 H85 M45 43 H85 M45 48.5 H85 M45 54 H85" />
      <path className="c" d="M90 26 L100 17 V50 L90 59 Z" />
      <path className="a" d="M40 26 L50 17 H100 L90 26 Z" />
      <ellipse className="k" cx="70" cy="21.5" rx="15" ry="3.2" />
      <path className="th" d="M55 21.5 H85 M70 18.3 V24.7" />
      <path className="ln" d="M100 44 H112" />
      <path className="th" d="M100 48 H112" />
      <path className="ln" d="M60 12 V5 M57 8 L60 5 L63 8 M70 12 V5 M67 8 L70 5 L73 8 M80 12 V5 M77 8 L80 5 L83 8" />
    </>
  ),

  // DECK STUDIO — design it on the house: the deck on its posts against the wall,
  // the railing and its balusters, the stair down to the ground.
  deck: (
    <>
      <path className="ln" d="M6 64 H158" />
      <rect className="c" x="8" y="3" width="28" height="61" />
      <path className="th" d="M8 11 H36 M8 19 H36 M8 27 H36 M8 35 H36 M8 43 H36 M8 51 H36 M8 59 H36" />
      <rect className="k" x="14" y="9" width="14" height="14" />
      <path className="th" d="M14 9 H28 V23 H14 Z M21 9 V23" />
      <rect className="a" x="36" y="34" width="82" height="5" />
      <rect className="b" x="36" y="39" width="82" height="3" />
      <path className="b" d="M58 42 H62 V64 H58 Z M88 42 H92 V64 H88 Z M112 42 H116 V64 H112 Z" />
      <rect className="a" x="36" y="19" width="82" height="2.6" />
      <rect className="a" x="115.4" y="19" width="2.6" height="15" />
      <path
        className="th"
        d="M41.5 21.6 V34 M47 21.6 V34 M52.5 21.6 V34 M58 21.6 V34 M63.5 21.6 V34 M69 21.6 V34 M74.5 21.6 V34 M80 21.6 V34 M85.5 21.6 V34 M91 21.6 V34 M96.5 21.6 V34 M102 21.6 V34 M107.5 21.6 V34 M113 21.6 V34"
      />
      <path className="b" d="M118 34 h7.5 v7.5 h7.5 v7.5 h7.5 v7.5 h7.5 v7.5 h-30 Z" />
      <path className="ln" d="M118 20 L148 50 V64" />
    </>
  ),
};

/** The drawing on an estimator's card. Decoration: the card's name says what it is. */
export function EstimatorArt({ id }: { id: string }) {
  return (
    <svg className="estp-dia" viewBox="0 0 164 72" aria-hidden="true" focusable="false">
      {ART[id] ?? SHEET}
    </svg>
  );
}
