// A PROPERTY, READ (2026-10-18). What the lawn estimator keeps for one address — the lot, the photo it was read from,
// the class of every pixel (as the contractor last left it), the slope — and how the labels travel: run-length
// encoded, base64, so a draft and a proposal can carry the yard. Pure, browser-safe: the browser re-measures after
// every brush stroke.
import type { Grid, LatLng, MercBox } from "./geo";
import { fillRings, toPx } from "./geo";
import type { SlopeBands, YardMeasures } from "./measure";
import { measureYard } from "./measure";
import { DEFAULT_REACH_FT, keepYard } from "./yard";
import type { LawnShape } from "./shapes";
import type { CanopyGrid } from "./clearing";

export type LawnSite = {
  v: 1;
  address: string;
  lat: number;
  lng: number;
  state: string | null;
  /** For the county's own rules (Florida's summer fertilizer bans, Montgomery County's pesticide law). */
  county?: string | null;
  place: string;
  locationFactor: number;
  photo: { itemId: string; date: string; gsdM: number } | null;
  grid: { box: MercBox; w: number; h: number; gsdM: number; lat: number };
  lot: { ring: LatLng[]; source: "parcel" | "assumed"; parcelId: string | null; acreage: number | null; stories: number | null };
  /** Class of every pixel, run-length encoded (see encodeLabels). */
  labels: string;
  /** The classification as read from the photo, before the yard was picked out of it and before any edit — "As read"
   *  and a change of reach redo the yard from it. */
  readLabels: string;
  /** How the yard was picked out: grass within `reachFt` of the lot's buildings is lawn, past it natural (null: no
   *  building on the lot, nothing cut). Absent on estimates read before 2026-10-19 — their labels have no yard pass. */
  yard?: { reachFt: number | null };
  /** The contractor's own outlines — lawns, beds, cut-outs (2026-10-19). When present they are the measure; the
   *  labels then only name what the shapes' edges meet. Absent on estimates read before. */
  shapes?: LawnShape[];
  /** The tree-height map, coarse, for reading what stands on ground drawn to clear (2026-11-17, lib/lawn/clearing).
   *  Absent on estimates read before, and where the map has no tile. */
  canopy?: CanopyGrid;
  /** The driveway and the other paving as found on the photo by their shape and place (2026-11-20, lib/lawn/paving):
   *  a class a pixel (0 none, 1 driveway, 2 patio and walks), run-length encoded like the labels; "" when none was
   *  found. Absent on estimates read before — those offer whatever the photo's classes call a hard surface. */
  paved?: string;
  /** Every tree found on the photo (2026-11-20, lib/lawn/treetops): three numbers a tree — x, y (the photo's pixels)
   *  and its height in tenths of a metre. Absent on estimates read before, and where there is no height map. */
  trees?: number[];
  slope: SlopeBands;
  sources: { parcel: boolean; footprints: boolean; footprintSource?: "county" | "usa-structures" | null; canopyMap: boolean; lidar: boolean };
  readAt: string;
};

/** Run-length: pairs of (class, run length − 1 up to 255) as bytes, base64. */
export function encodeLabels(labels: Uint8Array): string {
  const out: number[] = [];
  for (let i = 0; i < labels.length; ) {
    const c = labels[i];
    let n = 1;
    while (i + n < labels.length && labels[i + n] === c && n < 256) n++;
    out.push(c, n - 1);
    i += n;
  }
  const bytes = Uint8Array.from(out);
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function decodeLabels(s: string, n: number): Uint8Array {
  const bytes = typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(s, "base64")) : Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
  const out = new Uint8Array(n);
  let k = 0;
  for (let i = 0; i + 1 < bytes.length && k < n; i += 2) {
    const c = bytes[i];
    const len = bytes[i + 1] + 1;
    out.fill(c, k, Math.min(n, k + len));
    k += len;
  }
  return out;
}

export const gridOf = (s: Pick<LawnSite, "grid">): Grid => ({ ...s.grid });

/** The lot as a pixel mask, and its ring in pixels. */
export function lotMaskOf(site: Pick<LawnSite, "grid" | "lot">) {
  const g = gridOf(site);
  const ring = site.lot.ring.map((p) => toPx(g, p));
  return { ring, mask: fillRings(g.w, g.h, [ring]) };
}

/** The yard picked out of the photo's reading at a reach — "As read", or the start of a reach change. */
export function yardOf(site: LawnSite, reachFt?: number | null): Uint8Array {
  const g = gridOf(site);
  const { mask } = lotMaskOf(site);
  return keepYard(decodeLabels(site.readLabels, g.w * g.h), mask, g, { reachFt: reachFt ?? site.yard?.reachFt ?? DEFAULT_REACH_FT }).labels;
}

/** An estimate saved before the yard pass (2026-10-19) opens with the yard picked out of its reading, the
 *  contractor's own edits (wherever its labels differ from the reading) laid back on top. Newer ones as they are. */
export function withYard(site: LawnSite, labels: Uint8Array): { site: LawnSite; labels: Uint8Array } {
  if (site.yard) return { site, labels };
  const g = gridOf(site);
  const { mask } = lotMaskOf(site);
  const read = decodeLabels(site.readLabels, g.w * g.h);
  const y = keepYard(read, mask, g);
  for (let i = 0; i < labels.length; i++) if (labels[i] !== read[i]) y.labels[i] = labels[i];
  return { site: { ...site, yard: { reachFt: y.reachFt } }, labels: y.labels };
}

/** The yard's numbers from the site as it stands (labels as edited). */
export function measureSite(site: LawnSite, labels?: Uint8Array): YardMeasures {
  const g = gridOf(site);
  const L = labels ?? decodeLabels(site.labels, g.w * g.h);
  const { ring, mask } = lotMaskOf(site);
  return measureYard({ grid: g, labels: L, lot: mask, lotRing: ring, slope: site.slope, photo: { date: site.photo?.date ?? null, gsdM: site.photo?.gsdM ?? g.gsdM }, parcel: site.sources.parcel, footprints: site.sources.footprints, canopyMap: site.sources.canopyMap });
}

/** The paving found on the photo, a class a pixel (lib/lawn/paving PAVED) — null on an estimate read before it was
 *  looked for. Decoded once a property. */
const pavedCache = new WeakMap<object, Uint8Array>();
export function pavedOf(site: LawnSite): Uint8Array | null {
  if (typeof site.paved !== "string") return null;
  let m = pavedCache.get(site);
  if (!m) {
    m = site.paved ? decodeLabels(site.paved, site.grid.w * site.grid.h) : new Uint8Array(site.grid.w * site.grid.h);
    pavedCache.set(site, m);
  }
  return m;
}

/** The trees found on the photo — null on an estimate read before they were looked for. */
export function treesOf(site: Pick<LawnSite, "trees">): Array<{ x: number; y: number; m: number }> | null {
  const t = site.trees;
  if (!Array.isArray(t)) return null;
  const out: Array<{ x: number; y: number; m: number }> = [];
  for (let i = 0; i + 2 < t.length; i += 3) {
    const x = Number(t[i]);
    const y = Number(t[i + 1]);
    const m = Number(t[i + 2]) / 10;
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(m) && m > 0) out.push({ x, y, m });
  }
  return out;
}
