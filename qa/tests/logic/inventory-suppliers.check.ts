// Several suppliers for one part (lib/inventorySuppliers, 2026-12-11): a part's main supplier and the others it
// can be bought from, each with its own part number and price — and what a job's order groups make of them
// (lib/hvac/jobParts orderGroups). Pure.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/inventory-suppliers.check.ts
import { pickList, stockKey, type StockItem } from "../../../src/lib/inventory";
import { againstMain, cheapestOffer, mainSwap, otherSupplierCheck, partOffers, perUnitWords, priceWords, skuFor, type OtherSupplier } from "../../../src/lib/inventorySuppliers";
import { orderGroups, partLines, type PartLine } from "../../../src/lib/hvac/jobParts";

let passes = 0;
let failures = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => {
  if (cond) passes++;
  else failures++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

const suppliers = [
  { id: "s1", name: "Northside Supply", hasEmail: true },
  { id: "s2", name: "Valley Parts", hasEmail: false },
  { id: "s3", name: "Harbor Wholesale", hasEmail: true },
];
const item = { supplierId: "s1", supplierSku: "NS-440", lastCost: 22 };
const others: OtherSupplier[] = [
  { supplierId: "s2", sku: "VP-9", cost: 24.5, costAt: "2026-12-01T12:00:00.000Z" },
  { supplierId: "s3", sku: " HW 77 ", cost: 19.5, costAt: "2026-12-10T12:00:00.000Z" },
];

// ── who sells a part ──
{
  const offers = partOffers(item, others, suppliers);
  ok("the main supplier first, then the others, cheapest first", offers.map((o) => o.supplierName).join(" > ") === "Northside Supply > Harbor Wholesale > Valley Parts" && offers[0].main && !offers[1].main, offers.map((o) => o.supplierName));
  ok("the main supplier's number and price are the item's own, and its price has no date", offers[0].sku === "NS-440" && offers[0].cost === 22 && offers[0].costAt === null && offers[0].canEmail);
  ok("another supplier keeps its own number, price and the day of that price", offers[1].sku === "HW 77" && offers[1].cost === 19.5 && offers[1].costAt === "2026-12-10T12:00:00.000Z" && offers[2].canEmail === false);
  ok("a part with only its main supplier has one offer — and one with none has none", partOffers(item, [], suppliers).length === 1 && partOffers({ supplierId: null }, [], suppliers).length === 0);
  ok("a part with no main supplier can still have others", partOffers({ supplierId: null }, others, suppliers).map((o) => o.main).join() === "false,false");
  ok("a price that is not known sorts last and is never made up", partOffers(item, [{ supplierId: "s2", sku: null, cost: null, costAt: null }, others[1]], suppliers).map((o) => o.cost).join() === "22,19.5," && partOffers({ supplierId: "s1", lastCost: 0 }, [], suppliers)[0].cost === null);
  ok("a supplier that left the company, or the main one listed twice, is left out", partOffers(item, [{ supplierId: "gone", sku: "x", cost: 1, costAt: null }, { supplierId: "s1", sku: "dup", cost: 1, costAt: null }], suppliers).length === 1);

  ok("another supplier's price against the main one's: less, more, the same", JSON.stringify(againstMain(offers, offers[1])) === JSON.stringify({ less: 2.5 }) && JSON.stringify(againstMain(offers, offers[2])) === JSON.stringify({ more: 2.5 }) && JSON.stringify(againstMain(partOffers(item, [{ supplierId: "s2", sku: null, cost: 22, costAt: null }], suppliers), partOffers(item, [{ supplierId: "s2", sku: null, cost: 22, costAt: null }], suppliers)[1])) === JSON.stringify({ same: true }));
  ok("nothing is said when a price is not known, or about the main supplier itself", againstMain(offers, offers[0]) === null && againstMain(partOffers({ supplierId: "s1" }, others, suppliers), partOffers({ supplierId: "s1" }, others, suppliers)[1]) === null && againstMain(partOffers({ supplierId: null }, others, suppliers), partOffers({ supplierId: null }, others, suppliers)[0]) === null);
  ok("the cheapest known price; the main supplier wins a tie", cheapestOffer(offers)?.supplierId === "s3" && cheapestOffer(partOffers(item, [{ supplierId: "s2", sku: null, cost: 22, costAt: null }], suppliers))?.supplierId === "s1" && cheapestOffer(partOffers({ supplierId: "s1" }, [], suppliers)) === null);
  ok("the part number a supplier knows the part by", skuFor(item, others, "s1") === "NS-440" && skuFor(item, others, "s3") === "HW 77" && skuFor(item, others, "nobody") === null);
  ok("a price in words", priceWords(19.5) === "$19.50" && priceWords(1234.5) === "$1,234.50" && priceWords(0) === "$0.00");
  ok("…for one unit: 'each', or 'per' the unit when it has one", perUnitWords(19.5, "each") === "$19.50 each" && perUnitWords(1.2, "ft") === "$1.20 per ft" && perUnitWords(4, "") === "$4.00 each");
}

// ── adding another supplier ──
{
  const fine = otherSupplierCheck({ supplierId: "s3", sku: "  HW   77 ", cost: 19.499 }, item, suppliers);
  ok("another supplier is taken with its number tidied and its price to cents", fine.ok && fine.sku === "HW 77" && fine.cost === 19.5, fine);
  const bare = otherSupplierCheck({ supplierId: "s3" }, item, suppliers);
  ok("the number and the price can be left for later", bare.ok && bare.sku === null && bare.cost === null, bare);
  const zero = otherSupplierCheck({ supplierId: "s3", cost: 0 }, item, suppliers);
  ok("a price of zero is no price", zero.ok && zero.cost === null);
  const none = otherSupplierCheck({ supplierId: "" }, item, suppliers);
  ok("no supplier chosen: asked to choose", !none.ok && none.error === "Choose a supplier.");
  const same = otherSupplierCheck({ supplierId: "s1" }, item, suppliers);
  ok("the part's main supplier cannot be added as another", !same.ok && same.error === "That is already this part’s main supplier.");
  const alien = otherSupplierCheck({ supplierId: "x9" }, item, suppliers);
  ok("a supplier of another company is refused", !alien.ok && alien.error === "That supplier is not on this company.");
  const minus = otherSupplierCheck({ supplierId: "s3", cost: -3 }, item, suppliers);
  ok("a minus or not a number is refused as a price", !minus.ok && minus.error === "Type the price as a number, or leave it empty." && otherSupplierCheck({ supplierId: "s3", cost: Number.NaN }, item, suppliers).ok === false);
}

// ── making another supplier the main one ──
{
  const swap = mainSwap(item, others[1]);
  ok("the item takes the other supplier's number and price", JSON.stringify(swap.item) === JSON.stringify({ supplierId: "s3", supplierSku: "HW 77", lastCost: 19.5 }), swap.item);
  ok("…and the supplier that was the main one becomes another, with what the item had", JSON.stringify(swap.demoted) === JSON.stringify({ supplierId: "s1", sku: "NS-440", cost: 22, costAt: null }), swap.demoted);
  const blind = mainSwap(item, { supplierId: "s2", sku: null, cost: null, costAt: null });
  ok("a price that is not known never wipes one that is: the item keeps its last cost", blind.item.lastCost === 22 && blind.item.supplierSku === null && blind.item.supplierId === "s2");
  const first = mainSwap({ supplierId: null, lastCost: null }, others[0]);
  ok("a part with no main supplier gets one, and nobody is demoted", first.item.supplierId === "s2" && first.item.lastCost === 24.5 && first.demoted === null);
  // twice over, the part is back where it was
  const back = mainSwap(swap.item, swap.demoted as OtherSupplier);
  ok("swapped and swapped back, the item is what it was", JSON.stringify(back.item) === JSON.stringify({ supplierId: "s1", supplierSku: "NS-440", lastCost: 22 }) && back.demoted?.supplierId === "s3" && back.demoted.cost === 19.5, back);
}

// ── what a job can order, and from whom ──
{
  const stock = (id: string, name: string, supplierId: string | null, supplierName: string | null): StockItem => ({ id, name, key: stockKey(name), unit: "each", onHand: 0, reorderPoint: null, supplierId, supplierName, supplierSku: null });
  const shelf = [stock("con", "Contactor, 2-pole", "s1", "Northside Supply"), stock("ign", "Hot-surface igniter", "s1", "Northside Supply"), stock("cap", "Dual run capacitor", null, null), stock("pad", "Condenser pad", null, null)];
  const lines = partLines(pickList(shelf, [{ name: "Contactor, 2-pole", quantity: 2 }, { name: "Hot-surface igniter", quantity: 1 }, { name: "Dual run capacitor", quantity: 1 }, { name: "Condenser pad", quantity: 1 }]), shelf, []);
  const plain = orderGroups(lines, suppliers);
  ok("read without offers, a line orders from its main supplier alone, as before", plain.groups.length === 1 && plain.groups[0].supplierId === "s1" && plain.groups[0].main && plain.groups[0].lines.map((l) => `${l.quantity}×${l.itemId}`).join() === "2×con,1×ign" && plain.groups[0].total === null && plain.noSupplier.join() === "Dual run capacitor,Condenser pad", plain);

  const supply: Record<string, { supplierId: string | null; supplierSku: string | null; lastCost: number | null; others: OtherSupplier[] }> = {
    con: { supplierId: "s1", supplierSku: "NS-440", lastCost: 22, others: [{ supplierId: "s3", sku: "HW-77", cost: 19.5, costAt: null }] },
    ign: { supplierId: "s1", supplierSku: "NS-12", lastCost: 30, others: [] },
    cap: { supplierId: null, supplierSku: null, lastCost: null, others: [{ supplierId: "s3", sku: "HW-5", cost: 18, costAt: null }, { supplierId: "s2", sku: null, cost: null, costAt: null }] },
    pad: { supplierId: null, supplierSku: null, lastCost: null, others: [] },
  };
  const withOffers: PartLine[] = lines.map((l) => { const sup = l.itemId ? supply[l.itemId] : undefined; const offers = sup ? partOffers(sup, sup.others, suppliers) : []; return offers.length ? { ...l, offers } : l; });
  const g = orderGroups(withOffers, suppliers);
  ok("each supplier that sells a missing part has its own order: the main suppliers' first", g.groups.map((x) => `${x.supplierName}${x.main ? "*" : ""}`).join(" | ") === "Northside Supply* | Harbor Wholesale | Valley Parts", g.groups.map((x) => x.supplierName));
  const north = g.groups[0], harbor = g.groups[1], valley = g.groups[2];
  ok("the main supplier's order: both its parts, with its own numbers and prices, and what it comes to", north.lines.map((l) => `${l.quantity}×${l.itemId}:${l.sku}:${l.cost}`).join() === "2×con:NS-440:22,1×ign:NS-12:30" && north.total === 74, north);
  ok("another supplier's order: the parts IT sells, at ITS numbers and prices", harbor.lines.map((l) => `${l.quantity}×${l.itemId}:${l.sku}:${l.cost}`).join() === "2×con:HW-77:19.5,1×cap:HW-5:18" && harbor.total === 57 && !harbor.main, harbor);
  ok("an order with a price that is not known has no total — nothing is made up", valley.lines.length === 1 && valley.total === null && valley.canEmail === false, valley);
  ok("a part with no main supplier but another one can be ordered now; one with nobody cannot", g.noSupplier.join() === "Condenser pad");
  // the contactor goes on order with Harbor: it is offered by no one any more
  const afterOrder = orderGroups(withOffers.map((l) => (l.itemId === "con" ? { ...l, ordered: 2, toGet: 0 } : l)), suppliers);
  ok("a part ordered from one supplier is no longer offered by the other", afterOrder.groups.every((x) => !x.lines.some((l) => l.itemId === "con")) && afterOrder.groups[0].lines.map((l) => l.itemId).join() === "ign" && afterOrder.groups[0].total === 30, afterOrder.groups);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
