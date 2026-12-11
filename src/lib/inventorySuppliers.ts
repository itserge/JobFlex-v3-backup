// SEVERAL SUPPLIERS FOR ONE PART (2026-12-11; HVAC parts, piece 5).
//
// A part has one MAIN supplier — the item's own `supplierId`, `supplierSku` and `lastCost`, as it always had — and
// can have others (InventoryItemSupplier), each with its own part number and its own price. Nothing about the main
// supplier moved: an item with no other supplier reads and orders exactly as before. Making another supplier the
// main one swaps the two; the stock record, its count and its history are one and the same throughout.
//
// The rules are here; the actions (actions/inventorySuppliers) only read and write what these functions say.
// Pure: no database, no clock.

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** One more supplier of a part, as it is kept. */
export type OtherSupplier = { supplierId: string; sku: string | null; cost: number | null; /** When that price was recorded (ISO); null = not known. */ costAt: string | null };

/** A supplier a part can be bought from, as the screens show it. */
export type PartOffer = OtherSupplier & {
  supplierName: string;
  /** The part's main supplier: the one the stock list orders from by itself. Its price is the item's last cost and carries no date. */
  main: boolean;
  /** The supplier has an email an order can go to. */
  canEmail: boolean;
};

type ItemSupply = { supplierId: string | null; supplierSku?: string | null; lastCost?: number | null };
type KnownSupplier = { id: string; name: string; hasEmail: boolean };

/**
 * Every supplier a part can be bought from: the main one first, then the others — cheapest first, a price that is
 * not known last, the name deciding between equals. A supplier that is no longer on the company is left out.
 */
export function partOffers(item: ItemSupply, others: readonly OtherSupplier[], suppliers: readonly KnownSupplier[]): PartOffer[] {
  const known = new Map(suppliers.map((s) => [s.id, s]));
  const out: PartOffer[] = [];
  const main = item.supplierId ? known.get(item.supplierId) : undefined;
  if (main) out.push({ supplierId: main.id, supplierName: main.name, main: true, sku: item.supplierSku?.trim() || null, cost: item.lastCost != null && item.lastCost > 0 ? r2(item.lastCost) : null, costAt: null, canEmail: main.hasEmail });
  const rest = others
    .filter((o) => o.supplierId !== item.supplierId && known.has(o.supplierId))
    .map((o) => {
      const s = known.get(o.supplierId) as KnownSupplier;
      return { supplierId: s.id, supplierName: s.name, main: false, sku: o.sku?.trim() || null, cost: o.cost != null && o.cost > 0 ? r2(o.cost) : null, costAt: o.costAt, canEmail: s.hasEmail };
    })
    .sort((a, b) => (a.cost == null ? Infinity : a.cost) - (b.cost == null ? Infinity : b.cost) || a.supplierName.localeCompare(b.supplierName));
  return [...out, ...rest];
}

/**
 * How another supplier's price stands against the main one's: how much less (or more) a unit is there. null when
 * either price is not known, or there is no main supplier — nothing is claimed about a price nobody typed.
 */
export function againstMain(offers: readonly PartOffer[], offer: PartOffer): { less: number } | { more: number } | { same: true } | null {
  const main = offers.find((o) => o.main);
  if (!main || offer.main || main.cost == null || offer.cost == null) return null;
  const diff = r2(main.cost - offer.cost);
  return diff > 0 ? { less: diff } : diff < 0 ? { more: -diff } : { same: true };
}

/** The offer with the lowest known price; null when no price is known. The main supplier wins a tie. */
export function cheapestOffer(offers: readonly PartOffer[]): PartOffer | null {
  return offers.filter((o) => o.cost != null).reduce<PartOffer | null>((best, o) => (!best || (o.cost as number) < (best.cost as number) ? o : best), null);
}

/** One more supplier typed for a part: which supplier, their part number, their price. */
export function otherSupplierCheck(input: { supplierId: string; sku?: string | null; cost?: number | null }, item: ItemSupply, suppliers: readonly KnownSupplier[]): { ok: true; supplierId: string; sku: string | null; cost: number | null } | { ok: false; error: string } {
  if (!input.supplierId) return { ok: false, error: "Choose a supplier." };
  if (!suppliers.some((s) => s.id === input.supplierId)) return { ok: false, error: "That supplier is not on this company." };
  if (input.supplierId === item.supplierId) return { ok: false, error: "That is already this part’s main supplier." };
  const cost = input.cost == null ? null : Number(input.cost);
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return { ok: false, error: "Type the price as a number, or leave it empty." };
  const sku = (input.sku ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return { ok: true, supplierId: input.supplierId, sku: sku || null, cost: cost != null && cost > 0 ? r2(cost) : null };
}

/**
 * "Make it the main supplier": the item takes the other supplier's part number and, when it is known, its price;
 * the supplier that was the main one — when there was one — becomes an other supplier with the number and the
 * price the item had. A price that is not known never wipes one that is: the item keeps its last cost then.
 */
export function mainSwap(item: ItemSupply, other: OtherSupplier): { item: { supplierId: string; supplierSku: string | null; lastCost: number | null }; demoted: OtherSupplier | null } {
  return {
    item: { supplierId: other.supplierId, supplierSku: other.sku?.trim() || null, lastCost: other.cost != null && other.cost > 0 ? r2(other.cost) : (item.lastCost ?? null) },
    demoted: item.supplierId && item.supplierId !== other.supplierId ? { supplierId: item.supplierId, sku: item.supplierSku?.trim() || null, cost: item.lastCost != null && item.lastCost > 0 ? r2(item.lastCost) : null, costAt: null } : null,
  };
}

/** The part number a supplier knows a part by: the item's own for its main supplier, the other supplier's own otherwise. */
export function skuFor(item: ItemSupply, others: readonly OtherSupplier[], supplierId: string): string | null {
  if (item.supplierId === supplierId) return item.supplierSku?.trim() || null;
  return others.find((o) => o.supplierId === supplierId)?.sku?.trim() || null;
}

/** A price as the screens say it: "$19.50". */
export const priceWords = (n: number) => `$${r2(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/** A price for one unit: "$19.50 each", or "$1.20 per ft" when the unit is not the plain "each". */
export const perUnitWords = (n: number, unit: string) => (unit === "each" || !unit ? `${priceWords(n)} each` : `${priceWords(n)} per ${unit}`);
