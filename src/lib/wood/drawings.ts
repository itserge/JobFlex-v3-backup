// WOOD STUDIO · DRAWINGS AND FILES (2026-11-20). The shop drawings are the 3D's own parts seen square from the top,
// the front and the side (every part's corners projected, its outline drawn), with the overall sizes and the ones a
// maker sets out by: the leg's inset, the apron's height. The cut diagrams draw each board with its parts where the
// cut list puts them, the defects and the checked ends it avoids, and the offcuts it leaves. Files: SVG (the
// diagrams and the views), DXF (each part's outline at full size, in inches, for a CNC or a laser — outlines only,
// never machine code), CSV (the cut list). Pure: strings in, strings out.

import type { Model, Placement, Pt, Vec3 } from "./geometry";
import { partCorners, sweepRings } from "./geometry";
import type { CutPlan, BoardPlan } from "./cutlist";
import { cutRows } from "./cutlist";
import { fmtIn, roundTo } from "./units";
import { speciesName } from "./species";

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

function apply(pl: Placement, p: Vec3): Vec3 {
  const [ux, uy, uz] = pl.u;
  const [vx, vy, vz] = pl.v;
  const w: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  return [pl.c[0] + ux * p[0] + vx * p[1] + w[0] * p[2], pl.c[1] + uy * p[0] + vy * p[1] + w[1] * p[2], pl.c[2] + uz * p[0] + vz * p[1] + w[2] * p[2]];
}

function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: Pt[] = [];
  for (const q of [...p].reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

export type ViewName = "top" | "front" | "side";
type Shape2 = { pts: Pt[]; kind: "wood" | "steel" | "epoxy"; id: string };
type Dim = { a: Pt; b: Pt; text: string; side: "below" | "above" | "left" | "right" };
export type View = { name: ViewName; title: string; shapes: Shape2[]; dims: Dim[]; box: { x0: number; y0: number; x1: number; y1: number } };

const proj = (v: ViewName, p: Vec3): Pt => (v === "top" ? [p[0], p[2]] : v === "front" ? [p[0], -p[1]] : [p[2], -p[1]]);

export function views(model: Model): View[] {
  const out: View[] = [];
  for (const name of ["top", "front", "side"] as ViewName[]) {
    const shapes: Shape2[] = [];
    for (const pn of model.panels) {
      const t = pn.thick / 2;
      const corners: Vec3[] = [];
      for (const [x, z] of pn.outline) for (const dy of [-t, t]) corners.push([pn.c[0] + x, pn.c[1] + dy, pn.c[2] + z]);
      const pts = name === "top" ? pn.outline.map(([x, z]) => [pn.c[0] + x, pn.c[2] + z] as Pt) : hull(corners.map((c) => proj(name, c)));
      shapes.push({ pts, kind: pn.material === "epoxy" ? "epoxy" : "wood", id: pn.id });
    }
    for (const part of model.parts) {
      if (part.panel) continue;
      for (const pl of part.placements) {
        // a swept leg is drawn from its rings (its curve), a mitred piece from its outline: never its blank's box
        const c: Vec3[] = partCorners(part, pl.align).map((q) => apply(pl, q));
        if (part.shape.type === "sweep" && name !== "top") {
          // seen from the front or the side, a curved leg is its two edges ring by ring — a hull would fill the curve in
          const left: Pt[] = [];
          const right: Pt[] = [];
          for (const r of sweepRings(part.shape, part.l, pl.align ?? [0, 0], 16)) {
            const pts = [-1, 1].flatMap((y) => [-1, 1].map((z) => proj(name, apply(pl, [r.x, r.cy + (y * r.size) / 2, r.cz + (z * r.size) / 2]))));
            const v = pts.reduce((a, p) => a + p[1], 0) / pts.length;
            left.push([Math.min(...pts.map((p) => p[0])), v]);
            right.push([Math.max(...pts.map((p) => p[0])), v]);
          }
          shapes.push({ pts: [...left, ...right.reverse()], kind: "wood", id: part.id });
          continue;
        }
        shapes.push({ pts: hull(c.map((q) => proj(name, q))), kind: part.material === "steel" ? "steel" : "wood", id: part.id });
      }
    }
    const xs = shapes.flatMap((s) => s.pts.map((p) => p[0]));
    const ys = shapes.flatMap((s) => s.pts.map((p) => p[1]));
    const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const dims: Dim[] = [];
    if (name === "top") {
      dims.push({ a: [box.x0, box.y1], b: [box.x1, box.y1], text: fmtIn(box.x1 - box.x0), side: "below" });
      dims.push({ a: [box.x1, box.y0], b: [box.x1, box.y1], text: fmtIn(box.y1 - box.y0), side: "right" });
    } else {
      dims.push({ a: [box.x0, box.y1], b: [box.x1, box.y1], text: fmtIn(box.x1 - box.x0), side: "below" });
      dims.push({ a: [box.x1, box.y0], b: [box.x1, box.y1], text: fmtIn(box.y1 - box.y0), side: "right" });
      const apron = model.parts.find((p) => p.role === "apron");
      if (apron && name === "front") {
        const y = apron.placements[0]?.c[1] ?? 0;
        dims.push({ a: [box.x0, -(y + apron.w / 2)], b: [box.x0, -(y - apron.w / 2)], text: fmtIn(apron.w), side: "left" });
      }
    }
    out.push({ name, title: name === "top" ? "Top view" : name === "front" ? "Front view" : "Side view", shapes, dims, box });
  }
  return out;
}

/** One view as an SVG, `px` wide. */
export function viewSvg(v: View, px = 560): string {
  const pad = 46;
  const w = v.box.x1 - v.box.x0 || 1;
  const h = v.box.y1 - v.box.y0 || 1;
  const k = (px - 2 * pad) / w;
  const H = h * k + 2 * pad;
  const X = (x: number) => roundTo(pad + (x - v.box.x0) * k, 2);
  const Y = (y: number) => roundTo(pad + (y - v.box.y0) * k, 2);
  const fill = (kind: Shape2["kind"]) => (kind === "steel" ? "#3a3c40" : kind === "epoxy" ? "rgba(29,106,134,0.18)" : "rgba(160,120,80,0.10)");
  const parts = v.shapes.map((s) => `<polygon points="${s.pts.map((p) => `${X(p[0])},${Y(p[1])}`).join(" ")}" fill="${fill(s.kind)}" stroke="#0f1419" stroke-width="1.1" stroke-linejoin="round"/>`).join("");
  const dims = v.dims
    .map((d) => {
      const horiz = d.side === "below" || d.side === "above";
      const off = 22;
      if (horiz) {
        const y = Y(d.a[1]) + (d.side === "below" ? off : -off);
        const x1 = X(d.a[0]);
        const x2 = X(d.b[0]);
        return `<g stroke="#1854a0" stroke-width="1"><line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/><line x1="${x1}" y1="${y - 5}" x2="${x1}" y2="${y + 5}"/><line x1="${x2}" y1="${y - 5}" x2="${x2}" y2="${y + 5}"/></g><text x="${(x1 + x2) / 2}" y="${y - 5}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#1854a0">${esc(d.text)}</text>`;
      }
      const x = X(d.a[0]) + (d.side === "right" ? off : -off);
      const y1 = Y(d.a[1]);
      const y2 = Y(d.b[1]);
      return `<g stroke="#1854a0" stroke-width="1"><line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}"/><line x1="${x - 5}" y1="${y1}" x2="${x + 5}" y2="${y1}"/><line x1="${x - 5}" y1="${y2}" x2="${x + 5}" y2="${y2}"/></g><text x="${x + (d.side === "right" ? 6 : -6)}" y="${(y1 + y2) / 2 + 4}" text-anchor="${d.side === "right" ? "start" : "end"}" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#1854a0">${esc(d.text)}</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${roundTo(H, 1)}" width="${px}" height="${roundTo(H, 1)}"><rect width="100%" height="100%" fill="#fff"/><text x="12" y="18" font-family="Inter,system-ui,sans-serif" font-size="11" font-weight="800" letter-spacing="1" fill="#0f1419">${esc(v.title.toUpperCase())}</text>${parts}${dims}</svg>`;
}

/** A board's cut diagram: its parts, its defects and checked ends, its offcuts. */
export function boardSvg(b: BoardPlan, px = 900): string {
  const k = (px - 20) / b.l;
  const H = Math.max(40, b.w * k) + 46;
  const X = (x: number) => roundTo(10 + x * k, 2);
  const Y = (y: number) => roundTo(30 + y * k, 2);
  const W = roundTo(b.w * k, 2);
  const defs = `<defs><pattern id="hatch-${b.id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#b3261e" stroke-width="1.4"/></pattern></defs>`;
  const trims = b.endTrim ? `<rect x="${X(0)}" y="${Y(0)}" width="${roundTo(b.endTrim * k, 2)}" height="${W}" fill="#dcd8cf"/><rect x="${X(b.l - b.endTrim)}" y="${Y(0)}" width="${roundTo(b.endTrim * k, 2)}" height="${W}" fill="#dcd8cf"/>` : "";
  const defects = b.defects.map((d) => `<rect x="${X(d.fromIn)}" y="${Y(0)}" width="${roundTo((d.toIn - d.fromIn) * k, 2)}" height="${W}" fill="url(#hatch-${b.id})" stroke="#b3261e" stroke-width="1"/>`).join("");
  const pieces = b.placed
    .map((p) => {
      const x = X(p.x);
      const y = Y(p.y);
      const w = roundTo(p.l * k, 2);
      const h = roundTo(p.w * k, 2);
      const fs = Math.max(8, Math.min(12, h * 0.55));
      return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f2e6d3" stroke="#0f1419" stroke-width="1.2"/><text x="${x + w / 2}" y="${y + h / 2 + fs * 0.35}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-weight="700" font-size="${fs}" fill="#0f1419">${esc(p.label)}${w > 90 ? ` · ${esc(fmtIn(p.l))}` : ""}</text></g>`;
    })
    .join("");
  const title = `${b.id} · ${b.source === "stock" ? "your board" : "to buy"} · ${b.label} · ${speciesName(b.species)} · waste ${Math.round(b.wastePct * 100)}%`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${roundTo(H, 1)}" width="${px}" height="${roundTo(H, 1)}">${defs}<text x="10" y="18" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="800" fill="#0f1419">${esc(title)}</text><rect x="${X(0)}" y="${Y(0)}" width="${roundTo(b.l * k, 2)}" height="${W}" fill="#fff" stroke="#0f1419" stroke-width="1.6"/>${trims}${defects}${pieces}</svg>`;
}

/** Every board's diagram stacked in one SVG file. */
export function cutPlanSvg(plan: CutPlan, px = 900): string {
  let y = 0;
  const parts: string[] = [];
  for (const b of plan.boards) {
    const svg = boardSvg(b, px);
    const h = Number(/height="([\d.]+)"/.exec(svg)?.[1] ?? 60);
    parts.push(`<g transform="translate(0 ${y})">${svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")}</g>`);
    y += h + 10;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${y}" width="${px}" height="${y}"><rect width="100%" height="100%" fill="#fff"/>${parts.join("")}</svg>`;
}

/** The cut list as CSV, one row per part. */
export function cutListCsv(plan: CutPlan, model: Model): string {
  const rows = cutRows(plan, model);
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["Label", "Part", "Wood", "Qty", "Thickness (in)", "Width (in)", "Length (in)", "Cut width (in)", "Cut length (in)", "Rough stock", "Note"];
  return [head.map(q).join(","), ...rows.map((r) => [r.label, r.name, speciesName(r.species), r.qty, r.t, r.w, r.l, r.cutW, r.cutL, r.quarter ?? "", r.note].map(q).join(","))].join("\r\n");
}

/** Each piece's outline at full size (inches), laid out in rows, with its label — DXF R12, lines and text only.
 *  An outline for a CNC or laser program to start from: no tool paths, no machine code. */
export function piecesDxf(plan: CutPlan): string {
  const out: string[] = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "1", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  const line = (x1: number, y1: number, x2: number, y2: number) => out.push("0", "LINE", "8", "PARTS", "10", String(roundTo(x1, 4)), "20", String(roundTo(y1, 4)), "30", "0", "11", String(roundTo(x2, 4)), "21", String(roundTo(y2, 4)), "31", "0");
  const text = (x: number, y: number, h: number, t: string) => out.push("0", "TEXT", "8", "LABELS", "10", String(roundTo(x, 4)), "20", String(roundTo(y, 4)), "30", "0", "40", String(roundTo(h, 3)), "1", t.replace(/[\r\n]/g, " ").slice(0, 120));
  let x = 0;
  let y = 0;
  let rowH = 0;
  const rowW = 120;
  for (const p of plan.pieces) {
    if (x > 0 && x + p.finalL > rowW) {
      x = 0;
      y += rowH + 2;
      rowH = 0;
    }
    line(x, y, x + p.finalL, y);
    line(x + p.finalL, y, x + p.finalL, y + p.finalW);
    line(x + p.finalL, y + p.finalW, x, y + p.finalW);
    line(x, y + p.finalW, x, y);
    text(x + 0.25, y + 0.25, Math.min(0.5, p.finalW / 3), `${p.label} ${p.name} ${roundTo(p.finalT, 3)} x ${roundTo(p.finalW, 3)} x ${roundTo(p.finalL, 3)}`);
    x += p.finalL + 2;
    rowH = Math.max(rowH, p.finalW);
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\r\n");
}
