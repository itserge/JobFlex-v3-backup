// The areas' colours on the map (2026-10-19; moved here 2026-11-16 so the pencil, the satellite map and the USDA photo
// map all draw them alike).
import type { ShapeKind } from "@/lib/lawn/shapes";

export const SHAPE_STYLE: Record<ShapeKind, { fill: string; fillOpacity: number; line: string; dash?: boolean }> = {
  lawn: { fill: "#a3e635", fillOpacity: 0.3, line: "#d9f99d" },
  bed: { fill: "#f59e0b", fillOpacity: 0.34, line: "#fcd34d" },
  cut: { fill: "#0f172a", fillOpacity: 0.4, line: "#ffffff", dash: true },
  // Ground to clear (2026-11-17): red, the colour of what comes out.
  clear: { fill: "#ef4444", fillOpacity: 0.34, line: "#fecaca" },
  // 2026-11-20: gravel is stone grey, a pressure wash water blue, a roof violet — none of them a colour the yard uses.
  gravel: { fill: "#94a3b8", fillOpacity: 0.5, line: "#f1f5f9" },
  wash: { fill: "#38bdf8", fillOpacity: 0.36, line: "#bae6fd" },
  roof: { fill: "#a78bfa", fillOpacity: 0.4, line: "#ddd6fe" },
};

/** The pencil's line while it draws: the area's own colour; white for what isn't mowed and for a reshape; the lot
 *  line's pink. */
export const PENCIL_INK: Record<ShapeKind | "lot" | "reshape", string> = {
  lawn: "#bef264",
  bed: "#fbbf24",
  cut: "#ffffff",
  clear: "#fca5a5",
  gravel: "#e2e8f0",
  wash: "#7dd3fc",
  roof: "#c4b5fd",
  lot: "#f9a8d4",
  reshape: "#ffffff",
};

/** What the contractor calls each kind on the tools. */
export const KIND_TOOL: Record<ShapeKind, string> = { lawn: "Grass", bed: "Bark & beds", cut: "Not mowed", clear: "Clearing", gravel: "Gravel", wash: "Pressure wash", roof: "Roof" };
