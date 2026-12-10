// Synthetic check of a purchase order that arrives in pieces — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/purchase-orders.check.ts
// An order is the trail's PURCHASE_ORDER_SENT event; its meta holds the lines (lib/purchaseOrders). A line keeps
// what is in, each arrival is noted, and the order closes only when every line is whole. The rule is one pure
// function, so the shelf can never get a part twice — however the arrivals are split, and whoever marks them.
import { orderIsOpen, orderIsPartial, orderLines, orderOnItsWay, parseOrder, receiveOrder, type OrderMeta } from "../../../src/lib/purchaseOrders";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
const AT = "2026-12-11T17:00:00.000Z";
const LATER = "2026-12-12T17:00:00.000Z";
const fresh = (): OrderMeta => ({ supplierId: "sup1", trade: "hvac", jobId: "job1", href: "/dashboard/hvac-estimator/inventory?tab=stock", lines: [{ id: "cap", name: "Dual run capacitor", quantity: 2 }, { id: "con", name: "Contactor, 2-pole", quantity: 1 }] });
const must = (r: ReturnType<typeof receiveOrder>) => { if (!r.ok) throw new Error(`refused: ${r.error}`); return r; };
const err = (r: ReturnType<typeof receiveOrder>) => (r.ok ? "" : r.error);

// ── reading an order ──
ok("a broken, empty or odd meta is an order with no lines", [null, undefined, "", "{", "[]", "7"].every((j) => orderLines(parseOrder(j)).length === 0 && !orderIsOpen(parseOrder(j))));
{
  const m = parseOrder(JSON.stringify(fresh()));
  ok("an order written before this reads as nothing in yet", JSON.stringify(orderLines(m).map((l) => [l.id, l.ordered, l.received, l.left])) === JSON.stringify([["cap", 2, 0, 2], ["con", 1, 0, 1]]));
  ok("…it is open, and not partial", orderIsOpen(m) && !orderIsPartial(m));
  ok("…everything on it is on its way", JSON.stringify(orderOnItsWay(m).map((l) => [l.id, l.quantity])) === JSON.stringify([["cap", 2], ["con", 1]]));
}
{
  const m: OrderMeta = { ...fresh(), receivedAt: AT };
  ok("an order closed the old way reads as whole", orderLines(m).every((l) => l.left === 0 && l.received === l.ordered) && !orderIsOpen(m) && orderOnItsWay(m).length === 0);
  ok("…and cannot be received again", err(receiveOrder(m, null, LATER, "u1")) === "Already received" && err(receiveOrder(m, [{ id: "cap", quantity: 1 }], LATER, "u1")) === "Already received");
}
ok("a line with no quantity is not a line", orderLines({ lines: [{ id: "x", name: "X", quantity: 0 }, { id: "y", name: "Y" }] }).length === 0);
ok("a 'received' that makes no sense is held to what was ordered", JSON.stringify(orderLines({ lines: [{ id: "a", name: "A", quantity: 2, received: 9 }, { id: "b", name: "B", quantity: 2, received: -3 }] }).map((l) => [l.received, l.left])) === JSON.stringify([[2, 0], [0, 2]]));

// ── everything at once: the old "Received" ──
{
  const r = must(receiveOrder(fresh(), null, AT, "u1"));
  ok("everything: each line goes on the shelf once", JSON.stringify(r.put) === JSON.stringify([{ id: "cap", quantity: 2 }, { id: "con", quantity: 1 }]));
  ok("…the order is closed at that moment", r.whole && r.left === 0 && r.meta.receivedAt === AT && !orderIsOpen(r.meta));
  ok("…the arrival is noted, with who marked it", r.meta.receipts?.length === 1 && r.meta.receipts[0].at === AT && r.meta.receipts[0].by === "u1");
  ok("…and the rest of the order's record is kept", r.meta.supplierId === "sup1" && r.meta.jobId === "job1" && r.meta.trade === "hvac" && typeof r.meta.href === "string");
  ok("…a second 'Received' is refused", err(receiveOrder(r.meta, null, LATER, "u1")) === "Already received");
}

// ── in pieces ──
{
  const a = must(receiveOrder(fresh(), [{ id: "con", quantity: 1 }], AT, "u1"));
  ok("one line arrives: only it goes on the shelf", JSON.stringify(a.put) === JSON.stringify([{ id: "con", quantity: 1 }]));
  ok("…the order stays open, one line on its way", !a.whole && a.left === 1 && !a.meta.receivedAt && orderIsOpen(a.meta) && orderIsPartial(a.meta));
  ok("…what is on its way is the other line only", JSON.stringify(orderOnItsWay(a.meta).map((l) => [l.id, l.quantity, l.ordered, l.received])) === JSON.stringify([["cap", 2, 2, 0]]));
  const b = must(receiveOrder(a.meta, null, LATER, "u2"));
  ok("then 'everything': only what was still open goes on the shelf — never the first line twice", JSON.stringify(b.put) === JSON.stringify([{ id: "cap", quantity: 2 }]));
  ok("…and the order closes", b.whole && b.meta.receivedAt === LATER && b.meta.receipts?.length === 2);
}
{
  const a = must(receiveOrder(fresh(), [{ id: "cap", quantity: 1 }], AT, "u1"));
  ok("part of ONE line arrives: 1 of 2", a.put[0].quantity === 1 && orderLines(a.meta)[0].received === 1 && orderLines(a.meta)[0].left === 1 && a.left === 2);
  const b = must(receiveOrder(a.meta, [{ id: "cap", quantity: 1 }, { id: "con", quantity: 1 }], LATER, "u1"));
  ok("…the rest of it and the other line close the order", b.whole && JSON.stringify(b.put) === JSON.stringify([{ id: "cap", quantity: 1 }, { id: "con", quantity: 1 }]));
}
{
  // however an order is split, the shelf gets exactly what was ordered
  const splits: Array<Array<ReadonlyArray<{ id: string; quantity: number }> | null>> = [
    [null],
    [[{ id: "cap", quantity: 1 }], [{ id: "cap", quantity: 1 }], [{ id: "con", quantity: 1 }]],
    [[{ id: "con", quantity: 1 }], null],
    [[{ id: "cap", quantity: 2 }], [{ id: "con", quantity: 1 }]],
    [[{ id: "cap", quantity: 1 }, { id: "con", quantity: 1 }], null],
  ];
  const sums = splits.map((steps) => {
    let m = fresh();
    const got = new Map<string, number>();
    for (const s of steps) { const r = must(receiveOrder(m, s, AT, "u1")); m = r.meta; for (const p of r.put) got.set(p.id, (got.get(p.id) ?? 0) + p.quantity); }
    return `${got.get("cap")}/${got.get("con")}/${orderIsOpen(m) ? "open" : "closed"}`;
  });
  ok("however it is split, the shelf gets exactly what was ordered, and the order ends closed", sums.every((s) => s === "2/1/closed"), sums.join(" "));
}

// ── what is refused, in words ──
ok("more than is on its way", err(receiveOrder(fresh(), [{ id: "cap", quantity: 3 }], AT, "u1")) === "Only 2 of “Dual run capacitor” are still on the way.");
ok("…said for one, too", err(receiveOrder(fresh(), [{ id: "con", quantity: 2 }], AT, "u1")) === "Only 1 of “Contactor, 2-pole” is still on the way.");
ok("…the same part asked twice counts together", err(receiveOrder(fresh(), [{ id: "cap", quantity: 1 }, { id: "cap", quantity: 2 }], AT, "u1")) === "Only 2 of “Dual run capacitor” are still on the way.");
ok("a part the order does not have", err(receiveOrder(fresh(), [{ id: "nope", quantity: 1 }], AT, "u1")) === "That part is not on this order.");
{
  const a = must(receiveOrder(fresh(), [{ id: "con", quantity: 1 }], AT, "u1"));
  ok("a line that is already in", err(receiveOrder(a.meta, [{ id: "con", quantity: 1 }], LATER, "u1")) === "“Contactor, 2-pole” is already in.");
}
ok("nothing typed", err(receiveOrder(fresh(), [], AT, "u1")) === "Type how many of each part arrived." && err(receiveOrder(fresh(), [{ id: "cap", quantity: 0 }], AT, "u1")) === "Type how many of each part arrived.");
ok("half a part, or less than none", err(receiveOrder(fresh(), [{ id: "cap", quantity: 0.5 }], AT, "u1")) === "Type a whole number for what arrived." && err(receiveOrder(fresh(), [{ id: "cap", quantity: -1 }], AT, "u1")) === "Type a whole number for what arrived.");
{
  const before = JSON.stringify(fresh());
  const m = fresh();
  receiveOrder(m, [{ id: "cap", quantity: 3 }], AT, "u1");
  receiveOrder(m, [{ id: "cap", quantity: 1 }], AT, "u1");
  ok("the order handed in is never changed, refused or not", JSON.stringify(m) === before);
}

// ── a line that names no stock item ──
{
  const m: OrderMeta = { lines: [{ id: "cap", name: "Dual run capacitor", quantity: 1 }, { name: "Something typed by hand", quantity: 4 }] };
  const a = must(receiveOrder(m, [{ id: "cap", quantity: 1 }], AT, "u1"));
  ok("it cannot be put on the shelf, and does not keep the order open on its own", a.whole && JSON.stringify(a.put) === JSON.stringify([{ id: "cap", quantity: 1 }]) && !orderIsOpen(a.meta));
  const b = must(receiveOrder(m, null, AT, "u1"));
  ok("'everything' closes it with the rest, and puts only the stock item on the shelf", b.whole && JSON.stringify(b.put) === JSON.stringify([{ id: "cap", quantity: 1 }]) && orderLines(b.meta).every((l) => l.left === 0));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
