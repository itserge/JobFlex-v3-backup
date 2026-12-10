// Closets from the plans (owner, 2026-12-09: "extract the size and perimeter of closets per plan and draw each
// separately with its sizes — make it smart"). A closet is measured off the DRAWING at its scale, not read from the
// dimension strings (a floor plan writes none for a closet). These drawings are made here, the way a CAD sheet draws
// them at 1/4" = 1'-0" and 288 pixels an inch: walls as two heavy face lines closed at their ends, doors as gaps,
// lighter lines for everything that is not a wall. No customer's sheet is in the repository.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/plans-closets.check.ts
import { cellAt, outlineOf, traceSpaces, type Gray, type Lettering } from "../../../src/lib/plans/spaceTrace";
import { cleanClosetHints, closetContents, closetLabel, closetSizeRow, closetSized, closetsOnly, closetWallFt, closetWhere, doorTagWidth, feetInches, fitsKind, kindFromShape, otherRoom, parseScale, reachInShaped, roomName, CLOSET_ASK, type Closet } from "../../../src/lib/plans/closets";
import { closetDrawing } from "../../../src/lib/plans/closetDrawing";
import { filterReport, measureReport, reportCsv } from "../../../src/lib/plans/measureReport";
import { computeTakeoff } from "../../../src/lib/plans/takeoff";
import { cleanSheetRead } from "../../../src/lib/plans/sheet";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── a sheet drawn here ──────────────────────────────────────────────────────
const PPF = 72; // 1/4" = 1'-0" at 288 px an inch
const PPI = 288;
const T = 0.45; // a wall's thickness, ft
const PEN = 7; // the wall pen, px

type Rect = [number, number, number, number]; // x0, y0, x1, y1 in feet

/** Walls as CAD plots them: the union of the wall bars, outlined with the heavy pen, hollow inside — or, `solid`, filled black. */
function drawing(wFt: number, hFt: number, walls: Rect[], solidWalls = false): Gray & { px: Uint8Array } {
  const w = Math.round(wFt * PPF);
  const h = Math.round(hFt * PPF);
  const solid = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of walls) {
    for (let y = Math.round(y0 * PPF); y < Math.round(y1 * PPF); y++) for (let x = Math.round(x0 * PPF); x < Math.round(x1 * PPF); x++) if (x >= 0 && y >= 0 && x < w && y < h) solid[y * w + x] = 1;
  }
  // The inside of the bars: what is left when the pen's width is taken off every edge.
  const rowMin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let all = 1;
      for (let k = -PEN; k <= PEN && all; k++) if (x + k < 0 || x + k >= w || !solid[y * w + x + k]) all = 0;
      rowMin[y * w + x] = all;
    }
  }
  const px = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!solid[y * w + x]) continue;
      let all = 1;
      for (let k = -PEN; k <= PEN && all; k++) if (y + k < 0 || y + k >= h || !rowMin[(y + k) * w + x]) all = 0;
      if (!all || solidWalls) px[y * w + x] = 0;
    }
  }
  return { w, h, px };
}

/** A line in a lighter pen (a dimension line, a door leaf, a shelf). */
function lightLine(g: Gray & { px: Uint8Array }, x0: number, y0: number, x1: number, y1: number, widthPx: number) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * PPF * 2);
  const r = (widthPx - 1) / 2;
  for (let k = 0; k <= n; k++) {
    const cx = (x0 + ((x1 - x0) * k) / n) * PPF;
    const cy = (y0 + ((y1 - y0) * k) / n) * PPF;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const x = Math.round(cx + dx);
      const y = Math.round(cy + dy);
      if (x >= 0 && y >= 0 && x < g.w && y < g.h) g.px[y * g.w + x] = 60;
    }
  }
}

/** A white patch (what a dimension's text mask does to the wall under it). */
function whiteOut(g: Gray & { px: Uint8Array }, r: Rect) {
  for (let y = Math.round(r[1] * PPF); y < Math.round(r[3] * PPF); y++) for (let x = Math.round(r[0] * PPF); x < Math.round(r[2] * PPF); x++) g.px[y * g.w + x] = 255;
}

// The house's outer walls: a 13 × 11 ft room inside a 14 × 12 ft picture.
const OUTER: Rect[] = [
  [0.5 - T / 2, 0.5 - T / 2, 13.5 + T / 2, 0.5 + T / 2],
  [0.5 - T / 2, 11.5 - T / 2, 13.5 + T / 2, 11.5 + T / 2],
  [0.5 - T / 2, 0.5 - T / 2, 0.5 + T / 2, 11.5 + T / 2],
  [13.5 - T / 2, 0.5 - T / 2, 13.5 + T / 2, 11.5 + T / 2],
];
const IN = 0.5 + T / 2; // the outer walls' inside face

// ── A · a walk-in: 6 ft × 5 ft in the corner, a 2'-6" door in its bottom wall ──
const A_RIGHT = IN + 6; // its right wall's inside face
const A_BOT = IN + 5;
const WALKIN: Rect[] = [...OUTER, [A_RIGHT, IN - 0.1, A_RIGHT + T, A_BOT + T], [IN - 0.1, A_BOT, IN + 2, A_BOT + T], [IN + 4.5, A_BOT, A_RIGHT + T, A_BOT + T]];
const trace = (g: Gray, lettering?: Lettering[]) => traceSpaces(g, { pxPerFt: PPF, pxPerInch: PPI, lettering });
const at = (t: ReturnType<typeof trace>, xFt: number, yFt: number) => outlineOf(t, [cellAt(t, xFt * PPF, yFt * PPF)]);

console.log("── a walk-in closet, measured off the drawing");
{
  const g = drawing(14, 12, WALKIN);
  const t = trace(g);
  const o = at(t, IN + 3, IN + 2.5);
  check("the closet is a closed space of its own", o.ok, o.why ?? "");
  check("6'-0\" × 5'-0\" to the wall faces, within an inch", near(o.widthFt, 6, 0.09) && near(o.depthFt, 5, 0.09), `${feetInches(o.widthFt)} × ${feetInches(o.depthFt)}`);
  check("30 sq ft of floor, 22 ft round", near(o.areaSqFt, 30, 0.8) && near(o.perimeterFt, 22, 0.35), `${o.areaSqFt.toFixed(1)} sq ft, ${feetInches(o.perimeterFt)}`);
  check("four square corners", o.rectangular && o.edges.length === 4, `${o.edges.length} walls: ${o.edges.map((e) => feetInches(e.lengthFt)).join(", ")}`);
  check("its one door opening is 2'-6\"", o.openings.length === 1 && near(o.openings[0].widthFt, 2.5, 0.12), o.openings.map((d) => feetInches(d.widthFt)).join(", "));
  check("the room beside it is a different space, far bigger", (() => {
    const room = at(t, 10, 8);
    return room.ok && room.areaSqFt > 90;
  })());
  check("closet-sized; a walk-in by its shape", closetSized(o) && kindFromShape("closet", o) === "walk-in");
  check("…and too deep to be taken for a closet by its door alone (a bathroom is this size)", !reachInShaped(o));
  check("the room beside it is no reach-in, whatever a reader's point says", !fitsKind(at(t, 10, 8), "reach-in") && fitsKind(o, "walk-in"));

  console.log("── walls drawn solid black");
  const os = at(trace(drawing(14, 12, WALKIN, true)), IN + 3, IN + 2.5);
  check("the same closet between solid walls is the same size: to the wall's edge, no half line added", os.ok && near(os.widthFt, 6, 0.09) && near(os.depthFt, 5, 0.09) && near(os.areaSqFt, 30, 0.8), os.ok ? `${feetInches(os.widthFt)} × ${feetInches(os.depthFt)}, ${os.areaSqFt.toFixed(1)} sq ft` : os.why ?? "");
  check("…and its door is still 2'-6\"", os.openings.length === 1 && near(os.openings[0].widthFt, 2.5, 0.12), os.openings.map((d) => (d.widthFt * 12).toFixed(1) + '"').join(", "));

  console.log("── the lighter pens are not walls");
  const busy = drawing(14, 12, WALKIN);
  lightLine(busy, 1.5, IN + 1.2, 6.5, IN + 1.2, 2); // a dimension line through the closet
  lightLine(busy, IN + 0.2, IN + 1, A_RIGHT - 0.2, IN + 1, 2); // shelf and rod
  lightLine(busy, IN + 2, A_BOT, IN + 2, A_BOT - 2.4, 3); // the door's leaf, open into the closet
  const ob = at(trace(busy), IN + 3, IN + 3);
  check("a dimension line, a shelf line and a door leaf change nothing", ob.ok && near(ob.areaSqFt, 30, 0.8) && ob.openings.length === 1, `${ob.areaSqFt.toFixed(1)} sq ft, ${ob.openings.length} opening(s)`);

  console.log("── text laid over a wall hides a little of it");
  const broken = drawing(14, 12, WALKIN);
  whiteOut(broken, [A_RIGHT - 0.1, IN + 2, A_RIGHT + T + 0.1, IN + 2.55]);
  const ok = at(trace(broken), IN + 3, IN + 2.5);
  check("a 6½\" break in a wall is still that wall: the closet stays closed and the same size", ok.ok && near(ok.areaSqFt, 30, 0.9) && near(ok.widthFt, 6, 0.1), `${ok.areaSqFt.toFixed(1)} sq ft, ${feetInches(ok.widthFt)} wide`);
  check("…and the break is not counted as a door", ok.openings.length === 1, `${ok.openings.length} openings`);

  console.log("── a bold room name is not a wall");
  const named = drawing(14, 12, WALKIN);
  // "CLO" as heavy strokes: three bars the width of the wall pen.
  for (const x of [IN + 2.5, IN + 2.9, IN + 3.3]) lightLine(named, x, IN + 2.3, x, IN + 2.9, 7);
  for (const i of Array.from({ length: named.px.length }, (_, k) => k)) if (named.px[i] === 60) named.px[i] = 0;
  const box: Lettering = { cx: (IN + 2.9) * PPF, cy: (IN + 2.6) * PPF, dx: 1, dy: 0, halfLong: 0.55 * PPF, halfHigh: 0.32 * PPF };
  const on = at(trace(named, [box]), IN + 1, IN + 1);
  check("with the sheet's lettering known, the letters come off the walls", on.ok && near(on.areaSqFt, 30, 0.8), `${on.areaSqFt.toFixed(1)} sq ft`);
}

// ── B · a reach-in: 2 ft deep, 8 ft long, two openings with a post between them ──
console.log("── a reach-in behind two pairs of doors");
{
  const frontX = IN + 2; // the front wall's inside face
  const botY = IN + 8;
  const REACH: Rect[] = [
    ...OUTER,
    [IN - 0.1, botY, frontX + T, botY + T], // its end wall
    [frontX, IN - 0.1, frontX + T, IN + 0.5], // a stub off the top wall
    [frontX, IN + 3.75, frontX + T, IN + 4.25], // the post
    [frontX, botY - 0.6, frontX + T, botY + T], // a stub off the end wall
  ];
  const t = trace(drawing(14, 12, REACH));
  const o = at(t, IN + 1, IN + 4);
  check("closed off across both openings", o.ok, o.why ?? "");
  check("2'-0\" deep × 8'-0\" long", near(o.widthFt, 2, 0.1) && near(o.depthFt, 8, 0.1), `${feetInches(o.widthFt)} × ${feetInches(o.depthFt)}`);
  check("16 sq ft", near(o.areaSqFt, 16, 0.6), o.areaSqFt.toFixed(1));
  check("two openings, 3'-3\" and 3'-2\" (the stubs and the post taken out)", o.openings.length === 2 && o.openings.every((d) => near(d.widthFt, 3.2, 0.2)), o.openings.map((d) => feetInches(d.widthFt)).join(", "));
  check("a reach-in by its shape", kindFromShape("closet", o) === "reach-in");
  check("known as a closet by its doors alone: shallow, small, every opening along the one side", reachInShaped(o) && fitsKind(o, "reach-in"));
  const c: Pick<Closet, "outline" | "doors"> = { outline: o, doors: o.openings.map((d) => ({ widthFt: d.widthFt, tag: null, x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 })) };
  check("wall to hang on: the perimeter less the openings", near(closetWallFt(c), o.perimeterFt - o.openings.reduce((a, d) => a + d.widthFt, 0), 0.01) && closetWallFt(c) < o.perimeterFt - 6);

  console.log("── drawn on its own");
  const d = closetDrawing(o, c.doors);
  check("every wall carries its length", d.walls.length === o.edges.filter((e) => e.lengthFt >= 0.33).length && d.walls.some((w) => w.text === feetInches(o.depthFt)), d.walls.map((w) => w.text).join(" · "));
  check("both openings are breaks in the outline with their widths", d.doors.length === 2 && d.doors.every((x) => /^\d+'-\d+"$/.test(x.label.text)));
  check("it fits its frame", d.corners.every(([x, y]) => x >= 0 && y >= 0 && x <= d.w && y <= d.h));
}

// ── C · a closet whose side wall simply stops (no return): the opening runs to the end of the other wall ──
console.log("── a front that is no wall at all");
{
  const NOFRONT: Rect[] = [...OUTER, [IN + 3, IN - 0.1, IN + 3 + T, IN + 2.6], [IN - 0.1, IN + 2.6 - T, IN + 0.6, IN + 2.6]];
  const t = trace(drawing(14, 12, NOFRONT));
  const o = at(t, IN + 1.5, IN + 1);
  check("closed from the end of the side wall across to the short return", o.ok && near(o.widthFt, 3, 0.12), o.ok ? `${feetInches(o.widthFt)} × ${feetInches(o.depthFt)}, ${o.areaSqFt.toFixed(1)} sq ft` : o.why ?? "");
  check("about 3 ft × 2 ft", o.ok && o.areaSqFt > 5.5 && o.areaSqFt < 8.5, o.areaSqFt.toFixed(1));
}

// ── a space the drawing does not close is not passed off as measured ──
console.log("── what is not closed is not measured");
{
  const t = trace(drawing(14, 12, [...OUTER.slice(0, 3)])); // the house's right wall missing: the room runs off
  const o = at(t, 7, 6);
  check("a room that runs off the picture is refused, with the reason", !o.ok && /runs off/.test(o.why ?? ""), o.why ?? "");
}

// ── the words ───────────────────────────────────────────────────────────────
console.log("── labels, scales, door tags");
check("CLO, CLOSET, W.I.C., LINEN, PANTRY, COATS, STOR. are closets", ["CLO", "CLOSET", "W.I.C.", "W. I. C.", "LINEN", "PANTRY", "COATS", "STOR.", "Walk-in Closet", "CLO 2"].every((x) => closetLabel(x) !== null));
check("W.I.C. is a walk-in however it is spaced, LINEN a linen closet, CLO 2 and CLOSET B keep their mark", closetLabel("W.I.C.")?.kind === "walk-in" && closetLabel("W. I. C.")?.name === "Walk-in closet" && closetLabel("LINEN")?.kind === "linen" && closetLabel("CLO 2")?.name === "Closet 2" && closetLabel("CLOSET B")?.name === "Closet B");
check("a centre line (CL), linoleum (LIN), a drain pan (PAN) are not closets", ["CL", "C.L.", "LIN", "LIN.", "PAN", "STO"].every((x) => closetLabel(x) === null));
check("a room that is not a closet is known by its lettering", ["BATH", "BATH 2", "M. BATH", "BEDROOM 2", "POWDER", "KITCHEN", "HALL", "ENTRY", "Living Room", "BEDROOM 2-A"].every((x) => otherRoom(x) !== null) && ["CLO", "MASTER CLOSET", "SHELF & ROD", "W/D", "WH", "5 SHELVES", "PANTRY", "LINEN"].every((x) => otherRoom(x) === null));
check("a room that is not a closet, and a note that mentions closets, are not", [`BEDROOM 1`, "BATH", "W/D", "HEATERS INSTALLED IN CLOSETS SHALL HAVE", "CLOSETS SHALL BE LOUVERED", "KITCHEN"].every((x) => closetLabel(x) === null));
check("1/4\" = 1'-0\" is a quarter inch to the foot", parseScale(`1/4" = 1'-0"`) === 0.25 && parseScale(`1/8" = 1'-0"`) === 0.125 && parseScale(`3/16" = 1'-0"`) === 0.1875 && parseScale(`SCALE: 1/4" = 1'-0"`) === 0.25);
check("a site plan's and a detail's scales, NTS and plain words are not a floor plan's", [`1" = 20'-0"`, `3" = 1'-0"`, "NTS", "SECOND FLOOR", `1 1/2" = 1'-0"`].every((x) => parseScale(x) === null));
check("2'-6\"X6'-8\" is a 2'-6\" door; a pair is twice a leaf; a room's size is not a door", doorTagWidth(`2'-6"X6'-8"`) === 2.5 && doorTagWidth(`PR 2'-0"X6'-8"`) === 4 && doorTagWidth(`3'-0" x 8'-0"`) === 3 && doorTagWidth(`12'-0" x 10'-6"`) === null && doorTagWidth(`12'-0" x 9'-0"`) === null && doorTagWidth("5' - 11\"") === null);
check("W/D inside is a laundry closet, WH a mechanical one; a room's name is neither", closetContents("W/D") === "laundry" && closetContents("WH") === "mechanical" && closetContents("BATH") === null);
check("a room's name is a name: not a size, a tag, a scale, a unit or a closet", roomName("BEDROOM 2") === "BEDROOM 2" && roomName("ENTRY") === "ENTRY" && [`2'-6"X6'-8"`, `13' - 0"`, `1/4" = 1'-0"`, "UNIT B", "CLO", "W/D", "CLR", "38", "SECOND FLOOR", "LEVEL 2", "MAIN FLOOR PLAN", "S/CO"].every((x) => roomName(x) === null));
check("the words that ask for closets", ["need all spaces sizes for all closets", "the master closet and the baseboard", "W.I.C. size", "wardrobe sizes"].every((x) => CLOSET_ASK.test(x)));
check("…and the ones that only sound like it", ["baseboard in the bedrooms", "close the gable", "walk-in shower tile area", "kitchen and pantry cabinets in linear feet", "linen cabinet and vanity sizes", "reach-in cooler opening"].every((x) => !CLOSET_ASK.test(x)));
check("a request for the closets alone ends with the closets", ["need all spaces sizes for all closets", "closets", "size and perimeter of each closet, drawn separately", "all the walk-in closets", "W.I.C. sizes please"].every(closetsOnly));
check("a request for more is still measured for the rest", ["The master bedroom and its closet, the baseboard in linear feet, the kitchen counters", "paint the closets and bedroom walls", "closet doors count", "closet shelving and baseboard"].every((x) => !closetsOnly(x)) && !closetsOnly("baseboard"));
check("the old measuring's row for a closet's own size is the one left out beside the closets card", closetSizeRow("Closet floor area by room") && closetSizeRow("Master closet size") && !closetSizeRow("Closet doors") && !closetSizeRow("Baseboard in the bedrooms") && !closetSizeRow("Kitchen floor area"));
check("feet and inches, to the inch", feetInches(10.08) === `10'-1"` && feetInches(1.99) === `2'-0"` && feetInches(0.5) === `0'-6"`);

console.log("── the reader's find, cleaned");
{
  const found = cleanClosetHints({
    closets: [
      { name: "Bedroom 2 closet", kind: "reach-in", level: "SECOND FLOOR", unit: "UNIT A", room: "BEDROOM 2", x: 0.41, y: 0.83, label: null, doors: [`4'-0"X6'-8"`, `4'-0"X6'-8"`] },
      { name: "CLO", kind: "walk-in", level: "SECOND FLOOR", unit: "UNIT B", x: 0.47, y: 0.68, label: "CLO" },
      { name: "off the sheet", kind: "closet", x: 1.4, y: 0.2 },
      { name: "no place", kind: "closet" },
      "junk",
    ],
    scale: `1/4" = 1'-0"`,
  });
  check("two closets kept; one off the sheet and one with no place dropped", found.closets.length === 2 && found.scale === `1/4" = 1'-0"`);
  check("a place that is null, empty or the sheet's very corner is no place", cleanClosetHints({ closets: [{ name: "a", x: null, y: null }, { name: "b", x: "", y: "" }, { name: "c", x: 0, y: 0 }, { name: "d", x: "0.4", y: 0.5 }] }).closets.map((c) => c.name).join() === "d");
  check("a kind it does not know is a closet; nothing thrown on junk", cleanClosetHints({ closets: [{ name: "x", kind: "cupboard", x: 0.5, y: 0.5 }] }).closets[0]?.kind === "closet" && cleanClosetHints(null).closets.length === 0 && cleanClosetHints("no").closets.length === 0);
  check("where it is: Second Floor · Unit A · off Bedroom 2", closetWhere(found.closets[0]) === "Second Floor · Unit A · off Bedroom 2", closetWhere(found.closets[0]));
}

// ── in the report ───────────────────────────────────────────────────────────
console.log("── in the sizes report");
{
  const g = drawing(14, 12, WALKIN);
  const o = at(trace(g), IN + 3, IN + 2.5);
  const closet: Closet = { id: "p8-1", page: 8, name: "Walk-in closet", kind: "walk-in", level: "SECOND FLOOR", unit: "UNIT B", room: null, foundBy: "label", scale: `1/4" = 1'-0"`, scaleChecked: 2, scaleRead: false, outline: o, doors: o.openings.map((d) => ({ widthFt: d.widthFt, tag: `2'-6"X6'-8"`, x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 })), why: null, picture: null, pictureSize: null, pictureOutline: [] };
  const lost: Closet = { ...closet, id: "p8-2", name: "Linen closet", kind: "linen", outline: null, doors: [], why: "its walls are not closed off on the drawing" };
  const sheets = [cleanSheetRead(8, { kind: "floor", title: "FLOOR PLANS", level: "Main", rooms: [{ name: "Bedroom", widthFt: 12, lengthFt: 11 }], stated: { livingSqFt: 900 } })];
  const unchecked: Closet = { ...closet, id: "p8-3", name: "Coat closet", kind: "coat", scaleChecked: 0 };
  const r = measureReport(computeTakeoff(sheets), sheets, null, [closet, lost], ["Sheet 8: the plan reader could not look for closets nobody lettered (it timed out)."]);
  check("the closets are in the report and counted up top", r.closets.length === 2 && r.summary.some((x) => x.label === "Closets" && x.value === "2"));
  check("what could not be measured is said, with its sheet", r.checks.some((c) => /Linen closet, p\. 8/.test(c) && /could not be measured/.test(c)));
  check("…and that the sizes are scaled off the drawing, to be checked on site", r.checks.some((c) => /scaled off the drawing/.test(c)));
  check("a look that failed is said, not passed off as no closets", r.checks.some((c) => /could not look/.test(c)));
  check("a scale nothing could be checked against is said so", !r.checks.some((c) => /could not be checked/.test(c)) && measureReport(computeTakeoff(sheets), sheets, null, [unchecked]).checks.some((c) => /could not be checked against a tagged door/.test(c)));
  const csv = reportCsv(r);
  check("the spreadsheet has a row a closet, with its size, area and openings", /Closets,Walk-in closet — Second Floor · Unit B,/.test(csv) && /checked against the door tags/.test(csv) && /Scaled off the drawing/.test(csv) && /tagged 2'-6""X6'-8""/.test(csv) && /Found, not measured/.test(csv));
  check("\"closet\" in the find box keeps them all; \"linen\" keeps one", filterReport(r, "closet").closets.length === 2 && filterReport(r, "linen").closets.length === 1 && filterReport(r, "roof").closets.length === 0);
  check("a report with no closets asked for has none", measureReport(computeTakeoff(sheets), sheets).closets.length === 0);
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
