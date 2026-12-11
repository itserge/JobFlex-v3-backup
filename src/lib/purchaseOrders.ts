// A PURCHASE ORDER, AND WHAT HAS ARRIVED OF IT (2026-12-10; HVAC parts, piece 2 — one rule for every trade).
//
// An order is not a table. It is the trail's `PURCHASE_ORDER_SENT` event, and its `meta` holds the lines
// (actions/inventory sendPurchaseOrder). Until now an order arrived whole or not at all. Parts come in pieces —
// the capacitor today, the contactor on Friday — so a line keeps how much of it is in (`received`), each arrival is
// noted (`receipts`), and the order is closed (`receivedAt`) only when every line is whole.
//
// An order written before this has no `received`: it reads as "nothing in yet", exactly what it was, and one
// closed the old way (`receivedAt`, no `received`) reads as whole. Every reader of orders goes through here — the
// Inventory page's list (lib/inventoryBoard), the HVAC job file (lib/hvac/jobPartsServer) and the action that
// puts an arrival on the shelf (actions/inventory receivePurchaseOrder) — so none can count a part twice.
// Pure: no database, no clock.

export type OrderMeta = {
  supplierId?: string;
  trade?: string;
  jobId?: string | null;
  href?: string;
  /** Set once every line is whole. */
  receivedAt?: string;
  lines?: Array<{ id?: string; name?: string; quantity?: number; received?: number }>;
  /** Each arrival, oldest first: when, who marked it, what went on the shelf. */
  receipts?: Array<{ at: string; by?: string | null; lines: Array<{ id: string; quantity: number }> }>;
  [key: string]: unknown;
};

export type OrderLine = {
  /** The stock item; null on a line that names none (it can be read, never put on the shelf). */
  id: string | null;
  name: string;
  ordered: number;
  received: number;
  /** Still on its way. */
  left: number;
};

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** The event's `meta`, read safely: a broken or empty one is an order with no lines. */
export function parseOrder(json: string | null | undefined): OrderMeta {
  try {
    const m = JSON.parse(json ?? "{}") as unknown;
    return m && typeof m === "object" && !Array.isArray(m) ? (m as OrderMeta) : {};
  } catch {
    return {};
  }
}

/** The order's lines with what is in and what is still on its way. A closed order has nothing on its way. */
export function orderLines(meta: OrderMeta): OrderLine[] {
  const closed = !!meta.receivedAt;
  return (meta.lines ?? [])
    .filter((l) => Number(l.quantity) > 0)
    .map((l) => {
      const ordered = r2(Number(l.quantity));
      const received = closed ? ordered : Math.min(ordered, Math.max(0, r2(Number(l.received ?? 0))));
      return { id: typeof l.id === "string" && l.id ? l.id : null, name: String(l.name ?? "Part"), ordered, received, left: r2(ordered - received) };
    });
}

/** The order still has something on its way. */
export const orderIsOpen = (meta: OrderMeta): boolean => !meta.receivedAt && orderLines(meta).some((l) => l.left > 0);

/** Something of it has arrived and something has not. */
export const orderIsPartial = (meta: OrderMeta): boolean => orderIsOpen(meta) && orderLines(meta).some((l) => l.received > 0);

/** What is still on its way, line by line — what every list of open orders shows and counts. */
export function orderOnItsWay(meta: OrderMeta): Array<{ id: string | null; name: string; quantity: number; ordered: number; received: number }> {
  if (meta.receivedAt) return [];
  return orderLines(meta).filter((l) => l.left > 0).map((l) => ({ id: l.id, name: l.name, quantity: l.left, ordered: l.ordered, received: l.received }));
}

export type Arrival =
  | { ok: true; /** What goes on the shelf now. */ put: Array<{ id: string; quantity: number }>; /** The order's `meta` after it. */ meta: OrderMeta; /** Every line is whole: the order is closed. */ whole: boolean; /** Lines still on their way after it. */ left: number }
  | { ok: false; error: string };

/**
 * An arrival. `ask` null = everything still on its way (the old "Received"); otherwise some of it, by stock item.
 * Never more than is on its way, never a line the order does not have, never twice: what is put on the shelf is
 * only what was still open.
 */
export function receiveOrder(meta: OrderMeta, ask: ReadonlyArray<{ id: string; quantity: number }> | null, at: string, by: string | null): Arrival {
  if (meta.receivedAt) return { ok: false, error: "Already received" };
  const lines = orderLines(meta);
  const open = lines.filter((l) => l.left > 0);
  if (!open.length) return { ok: false, error: "Already received" };

  // What is asked for, per stock item.
  const want = new Map<string, number>();
  if (ask === null) {
    for (const l of open) if (l.id) want.set(l.id, r2((want.get(l.id) ?? 0) + l.left));
  } else {
    for (const a of ask) {
      const q = Number(a.quantity);
      if (!a.id || !Number.isFinite(q) || q === 0) continue;
      if (q < 0 || !Number.isInteger(q)) return { ok: false, error: "Type a whole number for what arrived." };
      want.set(a.id, (want.get(a.id) ?? 0) + q);
    }
    if (!want.size) return { ok: false, error: "Type how many of each part arrived." };
    for (const [id, q] of want) {
      const mine = lines.filter((l) => l.id === id);
      if (!mine.length) return { ok: false, error: "That part is not on this order." };
      const left = r2(mine.reduce((n, l) => n + l.left, 0));
      if (left <= 0) return { ok: false, error: `“${mine[0].name}” is already in.` };
      if (q > left + 1e-9) return { ok: false, error: `Only ${left} of “${mine[0].name}” ${left === 1 ? "is" : "are"} still on the way.` };
    }
  }

  // Spread each item's arrival over its lines in order (an order normally names a part once).
  const still = new Map(want);
  const next = (meta.lines ?? []).map((raw) => {
    const id = typeof raw.id === "string" && raw.id ? raw.id : null;
    const ordered = r2(Number(raw.quantity));
    if (!(ordered > 0)) return raw;
    const had = Math.min(ordered, Math.max(0, r2(Number(raw.received ?? 0))));
    // "Everything" also closes a line that names no stock item: there is nothing to wait for on it.
    if (!id) return ask === null ? { ...raw, received: ordered } : raw;
    const take = Math.min(r2(ordered - had), still.get(id) ?? 0);
    if (take > 0) still.set(id, r2((still.get(id) ?? 0) - take));
    return take > 0 ? { ...raw, received: r2(had + take) } : raw;
  });
  const put = [...want].map(([id, quantity]) => ({ id, quantity: r2(quantity) })).filter((l) => l.quantity > 0);
  const after: OrderMeta = { ...meta, lines: next, receipts: [...(meta.receipts ?? []), { at, by, lines: put }] };
  const leftLines = orderLines(after).filter((l) => l.left > 0);
  // A line with no stock item can only be closed by "everything"; it never keeps an order open on its own.
  const whole = leftLines.every((l) => !l.id);
  if (whole) after.receivedAt = at;
  return { ok: true, put, meta: after, whole, left: whole ? 0 : leftLines.length };
}
