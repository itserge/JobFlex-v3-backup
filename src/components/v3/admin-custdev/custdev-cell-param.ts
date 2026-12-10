// The address of a figure's companies (2026-12-09): `?cell=<dim>~<segment>~<column>` — e.g. trade~Roofing~payingNow,
// all~All~left. Pure: the server page reads it to open the drawer at once, the page writes it as the drawer moves; the drawer's
// list of companies is `cellIds` (qa/tests/logic/custdev-cells runs it against the table's figures).
import { inBits, isCellKey, type CellKey } from "@/lib/custDev/model";

export type CellDim = "trade" | "channel" | "all";
export interface CellPickState {
  dim: CellDim;
  seg: string;
  cell: CellKey;
}

export function parseCellParam(v: string | string[] | undefined | null): CellPickState | null {
  if (typeof v !== "string") return null;
  const [dim, seg, cell] = v.split("~");
  if ((dim !== "trade" && dim !== "channel" && dim !== "all") || !seg || seg.length > 80 || !isCellKey(cell)) return null;
  return { dim, seg, cell };
}

export const cellParam = (p: CellPickState): string => `${p.dim}~${p.seg}~${p.cell}`;

/** A company's place in the tables as the page hands it over (lib/custDev/read `cells`). */
export interface CellOrgBits {
  id: string;
  trade: string;
  channel: string;
  b: number;
  h: number;
  d?: number;
  s?: number | null;
}

/** The companies a pick lists — the page's own bits (lib/custDev/model cellBits), so the count is the figure's. */
export function cellIds(cells: readonly CellOrgBits[], p: CellPickState): Array<{ id: string; hit: boolean }> {
  return cells
    .filter((c) => (p.dim === "all" ? true : p.dim === "trade" ? c.trade === p.seg : c.channel === p.seg))
    .filter((c) => inBits(c.b, p.cell))
    .map((c) => ({ id: c.id, hit: inBits(c.h, p.cell) }));
}
