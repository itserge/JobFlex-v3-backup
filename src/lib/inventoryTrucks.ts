// TRUCK STOCK (2026-12-11; HVAC parts, piece 3) — what rides on each truck, beside the shop's shelf.
//
// The shop's shelf is the item's own `onHand`, as it always was: a company with no truck reads and writes exactly
// as before. A truck is a second place with its own count per item (InventoryLocationStock). Three things happen
// to it: parts MOVE between the shop and the truck, a truck's count is SET by hand (what it already carried), and a
// job TAKES its parts from a truck first and from the shop for the rest. Whatever comes back from the job goes
// back where it came from. The numbers below are the whole rule; the actions (actions/inventoryTrucks,
// actions/inventory) only read the counts and write what these functions say. Pure: no database, no clock.

export const q2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** A count as it is said: "3", or "25 ft" — the unit only when it is not the plain "each". */
export const amountWords = (n: number, unit: string) => (unit === "each" || !unit ? `${q2(n)}` : `${q2(n)} ${unit}`);
const many = amountWords;

/** One item on one truck, with the shop's count beside it. `target` = what the truck should carry of it; null = none set. */
export type TruckPart = { itemId: string; name: string; unit: string; onTruck: number; inShop: number; lastCost: number | null; target: number | null };
export type Truck = { id: string; name: string; parts: TruckPart[] };
/** An item of the stock list as the truck forms offer it. */
export type TruckItem = { id: string; name: string; unit: string; inShop: number; lastCost: number | null };
export type TruckBoard = { trucks: Truck[]; items: TruckItem[] };

/** A truck's name as it is kept: trimmed, single spaces, 40 characters at most. */
export function truckName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 40);
}

/** Can this name be used? Not empty, and not the name of another truck (capitals and spaces aside). */
export function truckNameCheck(raw: string, others: readonly string[]): { ok: true; name: string } | { ok: false; error: string } {
  const name = truckName(raw);
  if (!name) return { ok: false, error: "Give the truck a name." };
  if (others.some((o) => truckName(o).toLowerCase() === name.toLowerCase())) return { ok: false, error: `You already have a truck named “${name}”.` };
  return { ok: true, name };
}

/**
 * A move between the shop and a truck. `quantity` is what is typed, always positive; `to` says the direction.
 * Never more than the place it leaves has.
 */
export function moveCheck(input: { quantity: number; to: "truck" | "shop"; inShop: number; onTruck: number; name: string; unit: string; truck: string }): { ok: true; quantity: number } | { ok: false; error: string } {
  const q = q2(Number(input.quantity));
  if (!Number.isFinite(Number(input.quantity)) || q <= 0) return { ok: false, error: "Type how many to move." };
  if (input.to === "truck") {
    const have = Math.max(0, q2(input.inShop));
    if (!have) return { ok: false, error: `There is no “${input.name}” in the shop to load.` };
    if (q > have + 1e-9) return { ok: false, error: `Only ${many(have, input.unit)} of “${input.name}” ${have === 1 ? "is" : "are"} in the shop.` };
    return { ok: true, quantity: q };
  }
  const have = Math.max(0, q2(input.onTruck));
  if (!have) return { ok: false, error: `There is no “${input.name}” on ${input.truck}.` };
  if (q > have + 1e-9) return { ok: false, error: `Only ${many(have, input.unit)} of “${input.name}” ${have === 1 ? "is" : "are"} on ${input.truck}.` };
  return { ok: true, quantity: q };
}

/** A count typed for a truck: a number, zero or more. */
export function countCheck(raw: number): { ok: true; onTruck: number } | { ok: false; error: string } {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Type how many are on the truck now." };
  return { ok: true, onTruck: q2(n) };
}

/** A target typed for a part on a truck: a number above zero, or nothing (empty, zero) to take the target off. */
export function targetCheck(raw: number | null | undefined): { ok: true; target: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, target: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Type how many the truck should carry, or leave it empty." };
  return { ok: true, target: q2(n) > 0 ? q2(n) : null };
}

export type RefillLine = { itemId: string; name: string; unit: string; /** Under its target by this many. */ need: number; /** What the shop can give of that now. */ give: number; /** What the shop cannot: still to buy. */ short: number };

/**
 * The refill of one truck: every part under its target, with what the shop's shelf can give now and what it
 * cannot. A part with no target, or at its target or over it, is not on the list — a refill never takes anything
 * off a truck. `give` counts the lines the shop can load something of, `short` the lines it cannot fill whole.
 */
export function refillPlan(parts: readonly TruckPart[]): { lines: RefillLine[]; give: number; short: number } {
  const lines = parts.flatMap((p) => {
    const need = p.target == null ? 0 : q2(Math.max(0, p.target - Math.max(0, p.onTruck)));
    if (!(need > 0)) return [];
    const give = q2(Math.min(need, Math.max(0, p.inShop)));
    return [{ itemId: p.itemId, name: p.name, unit: p.unit, need, give, short: q2(need - give) }];
  });
  return { lines, give: lines.filter((l) => l.give > 0).length, short: lines.filter((l) => l.short > 0).length };
}

/** One job line taken: from the chosen truck first, the shop for the rest, and what neither has. */
export function takeSplit(need: number, onTruck: number, inShop: number): { fromTruck: number; fromShop: number; short: number } {
  const want = Math.max(0, q2(need));
  const fromTruck = q2(Math.min(want, Math.max(0, onTruck)));
  const fromShop = q2(Math.min(q2(want - fromTruck), Math.max(0, inShop)));
  return { fromTruck, fromShop, short: q2(want - fromTruck - fromShop) };
}

export type TakeRow = { itemId: string | null; name: string; quantity: number; onHand: number | null; perJob: boolean };

/**
 * What leaves for one job when its parts are taken with a truck chosen: every tracked line as far as the truck and
 * then the shop have it. The twin of lib/inventory `issueFromShelf`, which is this with nothing on the truck.
 * `short` counts the stocked lines neither place could cover.
 */
export function issueFromPlaces<R extends TakeRow>(rows: readonly R[], onTruck: ReadonlyMap<string, number>): { taken: Array<R & { itemId: string; fromTruck: number; fromShop: number }>; short: number } {
  const tracked = rows.filter((r): r is R & { itemId: string } => !!r.itemId);
  const split = tracked.map((r) => {
    const s = takeSplit(r.quantity, onTruck.get(r.itemId) ?? 0, r.onHand ?? 0);
    return { row: { ...r, fromTruck: s.fromTruck, fromShop: s.fromShop }, missing: s.short };
  });
  return {
    taken: split.filter((x) => x.row.fromTruck + x.row.fromShop > 0).map((x) => x.row),
    short: split.filter((x) => !x.row.perJob && x.missing > 0).length,
  };
}

/**
 * Leftovers of one item come back from a job: first to the trucks they were taken from, each as far as it gave
 * (`out` = what that truck still has out on the job), then to the shop.
 */
export function returnSplit(quantity: number, out: ReadonlyArray<{ locationId: string; quantity: number }>): { toTrucks: Array<{ locationId: string; quantity: number }>; toShop: number } {
  let left = Math.max(0, q2(quantity));
  const toTrucks: Array<{ locationId: string; quantity: number }> = [];
  for (const o of out) {
    if (left <= 0) break;
    const give = q2(Math.min(left, Math.max(0, o.quantity)));
    if (give > 0) {
      toTrucks.push({ locationId: o.locationId, quantity: give });
      left = q2(left - give);
    }
  }
  return { toTrucks, toShop: left };
}

/**
 * What each truck still has out on a job, per item, from the job's own movements: taken from a truck (stored
 * negative) less what went back to it (positive). Movements with no truck are the shop's and are left out.
 */
export function outByTruck(moves: ReadonlyArray<{ itemId: string; quantity: number; locationId?: string | null }>): Map<string, Array<{ locationId: string; quantity: number }>> {
  const sums = new Map<string, Map<string, number>>();
  for (const m of moves) {
    if (!m.locationId) continue;
    const per = sums.get(m.itemId) ?? new Map<string, number>();
    per.set(m.locationId, q2((per.get(m.locationId) ?? 0) - m.quantity));
    sums.set(m.itemId, per);
  }
  const out = new Map<string, Array<{ locationId: string; quantity: number }>>();
  for (const [itemId, per] of sums) {
    const rows = [...per].map(([locationId, quantity]) => ({ locationId, quantity })).filter((r) => r.quantity > 0);
    if (rows.length) out.set(itemId, rows);
  }
  return out;
}

/** Where a part is, in words: "3 in the shop · 2 on Truck 1". Empty when it is nowhere. */
export function whereWords(inShop: number, trucks: ReadonlyArray<{ name: string; onHand: number }>): string {
  const said = [inShop > 0 ? `${q2(inShop)} in the shop` : null, ...trucks.filter((t) => t.onHand > 0).map((t) => `${q2(t.onHand)} on ${t.name}`)].filter(Boolean);
  return said.join(" · ");
}

/**
 * A truck's one line: "6 parts of 3 kinds · $184", and "· 2 to refill" when parts are under their target. Costs
 * count only where the item has one.
 */
export function truckWords(parts: readonly TruckPart[]): string {
  const carried = parts.filter((p) => p.onTruck > 0);
  const under = refillPlan(parts).lines.length;
  const refill = under ? `${under} to refill` : "";
  if (!carried.length) return under ? `Nothing on it yet · ${refill}.` : "Nothing on it yet.";
  const units = q2(carried.reduce((n, p) => n + p.onTruck, 0));
  const value = carried.reduce((n, p) => n + (p.lastCost ?? 0) * p.onTruck, 0);
  const kinds = `${units} ${units === 1 ? "part" : "parts"} of ${carried.length} ${carried.length === 1 ? "kind" : "kinds"}`;
  return [kinds, value > 0 ? `$${Math.round(value).toLocaleString("en-US")}` : null, refill || null].filter(Boolean).join(" · ");
}

/** What the company's trucks carry of each item, summed: the arithmetic's "elsewhere" (lib/inventory stockRows). */
export function onTrucksByItem(trucks: ReadonlyArray<{ parts: ReadonlyArray<{ itemId: string; onTruck: number }> }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of trucks) for (const p of t.parts) if (p.onTruck > 0) out.set(p.itemId, q2((out.get(p.itemId) ?? 0) + p.onTruck));
  return out;
}
