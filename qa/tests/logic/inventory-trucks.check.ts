// Truck stock (lib/inventoryTrucks, 2026-12-11): what rides on a truck beside the shop's shelf — moving parts,
// counting a truck, a job taking from a truck first, leftovers going back where they came from — and the shared
// arithmetic counting a truck's parts as the company's (lib/inventory stockRows `elsewhere`). Pure.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/inventory-trucks.check.ts
import { issueFromShelf, pickList, stockKey, stockRows, type StockItem } from "../../../src/lib/inventory";
import { amountWords, countCheck, issueFromPlaces, moveCheck, onTrucksByItem, outByTruck, refillPlan, returnSplit, takeSplit, targetCheck, truckName, truckNameCheck, truckWords, whereWords, type TruckPart } from "../../../src/lib/inventoryTrucks";

let passes = 0;
let failures = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => {
  if (cond) passes++;
  else failures++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const item = (id: string, name: string, onHand: number, over: Partial<StockItem> = {}): StockItem => ({ id, name, key: stockKey(name), unit: "each", onHand, reorderPoint: null, supplierId: null, supplierName: null, supplierSku: null, ...over });

// ── a truck's name ──
{
  ok("a name is kept trimmed, with single spaces, 40 characters at most", truckName("  Truck   1 ") === "Truck 1" && truckName("x".repeat(60)).length === 40);
  ok("an empty name is refused", JSON.stringify(truckNameCheck("   ", [])) === JSON.stringify({ ok: false, error: "Give the truck a name." }));
  const twice = truckNameCheck("truck 1", ["Truck 1", "Van"]);
  ok("two trucks never share a name, capitals aside", !twice.ok && twice.error === "You already have a truck named “truck 1”.", twice);
  const fine = truckNameCheck(" Service van ", ["Truck 1"]);
  ok("a new name is taken as typed, tidied", fine.ok && fine.name === "Service van", fine);
}

// ── moving parts between the shop and a truck ──
{
  const base = { inShop: 5, onTruck: 2, name: "Contactor, 2-pole", unit: "each", truck: "Truck 1" };
  const load = moveCheck({ ...base, quantity: 2, to: "truck" });
  ok("loading what the shop has is allowed", load.ok && load.quantity === 2, load);
  const over = moveCheck({ ...base, quantity: 6, to: "truck" });
  ok("never more than the shop has, said in words", !over.ok && over.error === "Only 5 of “Contactor, 2-pole” are in the shop.", over);
  const none = moveCheck({ ...base, inShop: 0, quantity: 1, to: "truck" });
  ok("an empty shelf: nothing to load", !none.ok && none.error === "There is no “Contactor, 2-pole” in the shop to load.", none);
  const back = moveCheck({ ...base, quantity: 2, to: "shop" });
  ok("bringing back what the truck has is allowed", back.ok && back.quantity === 2, back);
  const backOver = moveCheck({ ...base, quantity: 3, to: "shop" });
  ok("never more than the truck has", !backOver.ok && backOver.error === "Only 2 of “Contactor, 2-pole” are on Truck 1.", backOver);
  const one = moveCheck({ ...base, onTruck: 1, quantity: 2, to: "shop" });
  ok("…and one is 'is', not 'are'", !one.ok && one.error === "Only 1 of “Contactor, 2-pole” is on Truck 1.", one);
  ok("nothing typed, zero, a minus or not a number: asked to type how many", [0, -1, Number.NaN].every((q) => { const r = moveCheck({ ...base, quantity: q, to: "truck" }); return !r.ok && r.error === "Type how many to move."; }));
  const frac = moveCheck({ ...base, inShop: 12.5, unit: "ft", quantity: 2.25, to: "truck" });
  ok("a length can be a fraction, kept to cents", frac.ok && frac.quantity === 2.25, frac);
  const feet = moveCheck({ ...base, inShop: 12.5, unit: "ft", quantity: 20, to: "truck" });
  ok("…and a unit that is not 'each' is said", !feet.ok && feet.error === "Only 12.5 ft of “Contactor, 2-pole” are in the shop." && amountWords(3, "each") === "3" && amountWords(25, "ft") === "25 ft", feet);
}

// ── counting a truck ──
{
  const c = countCheck(4);
  ok("a count is a number, zero or more", c.ok && c.onTruck === 4 && countCheck(0).ok === true);
  const bad = countCheck(-1);
  ok("a minus or not a number is refused", !bad.ok && bad.error === "Type how many are on the truck now." && countCheck(Number.NaN).ok === false, bad);
}

// ── a job takes its parts: the truck first, the shop for the rest ──
{
  ok("the truck covers it: nothing leaves the shop", JSON.stringify(takeSplit(2, 3, 5)) === JSON.stringify({ fromTruck: 2, fromShop: 0, short: 0 }));
  ok("the truck has some: the shop gives the rest", JSON.stringify(takeSplit(3, 1, 5)) === JSON.stringify({ fromTruck: 1, fromShop: 2, short: 0 }));
  ok("neither has enough: what is there, and how many are missing", JSON.stringify(takeSplit(4, 1, 2)) === JSON.stringify({ fromTruck: 1, fromShop: 2, short: 1 }));
  ok("nothing on the truck: the shelf alone", JSON.stringify(takeSplit(2, 0, 5)) === JSON.stringify({ fromTruck: 0, fromShop: 2, short: 0 }));

  const shelf: StockItem[] = [item("cap", "Dual run capacitor", 3), item("con", "Contactor, 2-pole", 0), item("mot", "Condenser fan motor", 1), item("coil", "Evaporator coil", 0, { stocked: false })];
  const rows = pickList(shelf, [{ name: "Dual run capacitor", quantity: 1 }, { name: "Contactor, 2-pole", quantity: 2 }, { name: "Condenser fan motor", quantity: 2 }, { name: "Evaporator coil", quantity: 1 }, { name: "Something not stocked", quantity: 1 }]);
  const plain = issueFromShelf(rows);
  const none = issueFromPlaces(rows, new Map());
  ok("with nothing on the truck it is the shelf's own rule, line for line", JSON.stringify(none.taken.map((r) => [r.itemId, r.fromShop, r.fromTruck])) === JSON.stringify(plain.taken.map((r) => [r.itemId, r.take, 0])) && none.short === plain.short, { none: none.taken.map((r) => [r.itemId, r.fromShop]), plain: plain.taken.map((r) => [r.itemId, r.take]) });
  const truck = issueFromPlaces(rows, new Map([["con", 2], ["mot", 1], ["cap", 5]]));
  ok("with a truck: each line is the truck's first", JSON.stringify(truck.taken.map((r) => [r.itemId, r.fromTruck, r.fromShop])) === JSON.stringify([["cap", 1, 0], ["con", 2, 0], ["mot", 1, 1]]), truck.taken.map((r) => [r.itemId, r.fromTruck, r.fromShop]));
  ok("…a part bought per job never counts as short; a stocked one neither place covers does", truck.short === 0 && issueFromPlaces(rows, new Map([["con", 1]])).short === 2);
  ok("a line the stock list does not have is never taken", !truck.taken.some((r) => r.name === "Something not stocked"));
}

// ── leftovers go back where they came from ──
{
  const moves = [
    { itemId: "con", quantity: -2, locationId: "t1" }, // taken from Truck 1
    { itemId: "con", quantity: -1, locationId: null }, // and one from the shelf
    { itemId: "cap", quantity: -1, locationId: null },
    { itemId: "mot", quantity: -1, locationId: "t2" },
    { itemId: "mot", quantity: 1, locationId: "t2" }, // …and it already went back
  ];
  const out = outByTruck(moves);
  ok("what each truck still has out on the job, per part", JSON.stringify([...out]) === JSON.stringify([["con", [{ locationId: "t1", quantity: 2 }]]]), [...out]);
  ok("a part that went back whole is no longer out; the shelf's own is never a truck's", !out.has("mot") && !out.has("cap"));
  ok("one comes back: to the truck it came off", JSON.stringify(returnSplit(1, out.get("con") ?? [])) === JSON.stringify({ toTrucks: [{ locationId: "t1", quantity: 1 }], toShop: 0 }));
  ok("all three come back: two to the truck, as far as it gave, one to the shelf", JSON.stringify(returnSplit(3, out.get("con") ?? [])) === JSON.stringify({ toTrucks: [{ locationId: "t1", quantity: 2 }], toShop: 1 }));
  ok("a job no truck gave to: everything goes on the shelf, as before", JSON.stringify(returnSplit(2, [])) === JSON.stringify({ toTrucks: [], toShop: 2 }));
  ok("two trucks gave: each gets back what it gave, in order", JSON.stringify(returnSplit(3, [{ locationId: "t1", quantity: 1 }, { locationId: "t2", quantity: 5 }])) === JSON.stringify({ toTrucks: [{ locationId: "t1", quantity: 1 }, { locationId: "t2", quantity: 2 }], toShop: 0 }));
}

// ── the roadmap's own test: five in the shop, two to a truck, one used ──
{
  let shop = 5;
  let truck = 0;
  const load = moveCheck({ quantity: 2, to: "truck", inShop: shop, onTruck: truck, name: "Dual run capacitor", unit: "each", truck: "Truck 1" });
  if (load.ok) { shop -= load.quantity; truck += load.quantity; }
  const used = takeSplit(1, truck, shop);
  truck -= used.fromTruck;
  shop -= used.fromShop;
  ok("three remain in the shop and one on the truck", load.ok && used.fromTruck === 1 && used.fromShop === 0 && shop === 3 && truck === 1, { shop, truck });
}

// ── words ──
{
  ok("where a part is", whereWords(3, [{ name: "Truck 1", onHand: 2 }, { name: "Truck 2", onHand: 0 }]) === "3 in the shop · 2 on Truck 1" && whereWords(0, [{ name: "Truck 1", onHand: 2 }]) === "2 on Truck 1" && whereWords(0, []) === "");
  const parts: TruckPart[] = [
    { itemId: "cap", name: "Dual run capacitor", unit: "each", onTruck: 4, inShop: 3, lastCost: 18.5, target: null },
    { itemId: "con", name: "Contactor, 2-pole", unit: "each", onTruck: 2, inShop: 0, lastCost: null, target: null },
    { itemId: "mot", name: "Condenser fan motor", unit: "each", onTruck: 0, inShop: 1, lastCost: 120, target: null },
  ];
  ok("a truck's one line: how many, of how many kinds, and what they cost", truckWords(parts) === "6 parts of 2 kinds · $74", truckWords(parts));
  ok("…one part of one kind, no cost known", truckWords([{ ...parts[1], onTruck: 1 }]) === "1 part of 1 kind");
  ok("…an empty truck", truckWords([]) === "Nothing on it yet." && truckWords([parts[2]]) === "Nothing on it yet.");
  ok("what the trucks carry of each part, summed", JSON.stringify([...onTrucksByItem([{ parts }, { parts: [{ itemId: "cap", onTruck: 1 }] }])]) === JSON.stringify([["cap", 5], ["con", 2]]));
}

// ── targets, and the refill that brings a truck back to them ──
{
  ok("a target is a number above zero", JSON.stringify(targetCheck(4)) === JSON.stringify({ ok: true, target: 4 }) && JSON.stringify(targetCheck(2.5)) === JSON.stringify({ ok: true, target: 2.5 }));
  ok("nothing typed, or zero, takes the target off", JSON.stringify(targetCheck(null)) === JSON.stringify({ ok: true, target: null }) && JSON.stringify(targetCheck(undefined)) === JSON.stringify({ ok: true, target: null }) && JSON.stringify(targetCheck(0)) === JSON.stringify({ ok: true, target: null }));
  const bad = targetCheck(-1);
  ok("a minus or not a number is refused", !bad.ok && bad.error === "Type how many the truck should carry, or leave it empty." && targetCheck(Number.NaN).ok === false, bad);

  const part = (itemId: string, name: string, onTruck: number, inShop: number, target: number | null, unit = "each"): TruckPart => ({ itemId, name, unit, onTruck, inShop, lastCost: 10, target });
  const truck = [
    part("cap", "Dual run capacitor", 1, 10, 4), // three under, the shop has them
    part("con", "Contactor, 2-pole", 0, 1, 3), // three under, the shop has one
    part("ign", "Hot-surface igniter", 2, 0, 4), // two under, the shop has none
    part("mot", "Condenser fan motor", 2, 5, 2), // at its target
    part("pad", "Condenser pad", 5, 5, 2), // over it
    part("fil", "Filter", 3, 9, null), // no target
  ];
  const plan = refillPlan(truck);
  ok("only the parts under their target are on the refill", plan.lines.map((l) => l.itemId).join(",") === "cap,con,ign", plan.lines.map((l) => l.itemId));
  ok("the shop gives what it has, never more than is missing", JSON.stringify(plan.lines.map((l) => [l.need, l.give, l.short])) === JSON.stringify([[3, 3, 0], [3, 1, 2], [2, 0, 2]]), plan.lines);
  ok("…two lines can be loaded, two cannot be filled whole", plan.give === 2 && plan.short === 2, plan);
  ok("a part at its target, over it, or with none is never touched", !plan.lines.some((l) => ["mot", "pad", "fil"].includes(l.itemId)));
  ok("a truck at its targets has nothing to refill", refillPlan([truck[3], truck[4], truck[5]]).lines.length === 0 && refillPlan([]).lines.length === 0);
  ok("a part with a target and none on the truck is under by the whole target", JSON.stringify(refillPlan([part("x", "X", 0, 9, 2)]).lines.map((l) => [l.need, l.give])) === JSON.stringify([[2, 2]]));
  ok("a length is refilled to cents", JSON.stringify(refillPlan([part("ls", "Line set", 12.5, 100, 50, "ft")]).lines.map((l) => [l.need, l.give, l.unit])) === JSON.stringify([[37.5, 37.5, "ft"]]));
  ok("the truck's line counts what is under target", truckWords(truck) === "13 parts of 5 kinds · $130 · 3 to refill", truckWords(truck));
  ok("…also on a truck that carries nothing yet", truckWords([part("x", "X", 0, 9, 2)]) === "Nothing on it yet · 1 to refill.", truckWords([part("x", "X", 0, 9, 2)]));
  // after the refill the plan is what the shop could not give
  const after = truck.map((p) => { const l = plan.lines.find((x) => x.itemId === p.itemId); return l ? { ...p, onTruck: p.onTruck + l.give, inShop: p.inShop - l.give } : p; });
  ok("after it, only what the shop could not give is still under — and the shop gave nothing it did not have", JSON.stringify(refillPlan(after).lines.map((l) => [l.itemId, l.need, l.give])) === JSON.stringify([["con", 2, 0], ["ign", 2, 0]]) && after.every((p) => p.inShop >= 0), refillPlan(after).lines);
}

// ── the shared arithmetic: a part on a truck is the company's to use ──
{
  const sold = [{ lines: [{ name: "Contactor, 2-pole", quantity: 2 }] }];
  const open = [{ lines: [{ name: "Contactor, 2-pole", quantity: 1 }] }];
  const [bare] = stockRows([item("con", "Contactor, 2-pole", 0)], sold, open);
  ok("nothing in the shop and no truck: short, low, and an order is suggested", bare.available === -2 && bare.low && bare.short === 3 && bare.suggestedOrder === 5, bare);
  const [riding] = stockRows([item("con", "Contactor, 2-pole", 0, { elsewhere: 6 })], sold, open);
  ok("the same part on a truck: available, not low, not short, nothing to order", riding.available === 4 && !riding.low && riding.short === 0 && riding.suggestedOrder === 0 && riding.onHand === 0, riding);
  const [part] = stockRows([item("con", "Contactor, 2-pole", 1, { elsewhere: 1 })], sold, open);
  ok("the shelf and a truck together are weighed against the work", part.available === 0 && part.short === 1 && part.suggestedOrder === 3, part);
  const without = stockRows([item("cap", "Dual run capacitor", 3, { reorderPoint: 2 })], sold, open);
  const zero = stockRows([item("cap", "Dual run capacitor", 3, { reorderPoint: 2, elsewhere: 0 })], sold, open);
  ok("no truck stock: every number is what it was", JSON.stringify(without) === JSON.stringify(zero.map(({ elsewhere: _e, ...r }) => r)), { without, zero });
  const [perJob] = stockRows([item("coil", "Evaporator coil", 0, { stocked: false, elsewhere: 2 })], [{ lines: [{ name: "Evaporator coil", quantity: 1 }] }], []);
  ok("a part bought per job stays never low, whatever a truck carries", !perJob.low && perJob.suggestedOrder === 0 && perJob.available === 1, perJob);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
