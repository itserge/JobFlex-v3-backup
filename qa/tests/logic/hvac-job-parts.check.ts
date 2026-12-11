// The parts of one HVAC job against the company's stock (lib/hvac/jobParts, 2026-12-10): what the shelf gives,
// what is on its way, what is still to get — and the words for it. Pure.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-job-parts.check.ts
import { pickList, stockKey, type StockItem } from "../../../src/lib/inventory";
import { bestSource, coveredWords, heldOf, isContended, needByItem, orderGroups, orderLineWords, partLines, partlyWords, partsFact, partsSummary, partsWords, takePreview, takeSources, waitWords, waitsForParts, type PartOrder, type TruckStock } from "../../../src/lib/hvac/jobParts";

let passes = 0;
let failures = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => {
  if (cond) passes++;
  else failures++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

const item = (id: string, name: string, onHand: number, over: Partial<StockItem> = {}): StockItem => ({ id, name, key: stockKey(name), unit: "each", onHand, reorderPoint: null, supplierId: null, supplierName: null, supplierSku: null, ...over });
const shelf: StockItem[] = [
  item("cap", "Dual run capacitor", 3, { supplierId: "s1", supplierName: "Northside Supply" }),
  item("con", "Contactor, 2-pole", 0, { supplierId: "s1", supplierName: "Northside Supply" }),
  item("mot", "Condenser fan motor", 1, { supplierId: "s2", supplierName: "Valley Parts" }),
  item("coil", "Evaporator coil", 0, { stocked: false, supplierId: "s2", supplierName: "Valley Parts" }),
  item("pad", "Condenser pad", 0),
];
const suppliers = [{ id: "s1", name: "Northside Supply", hasEmail: true }, { id: "s2", name: "Valley Parts", hasEmail: false }];
const rows = (lines: Array<[string, number]>) => pickList(shelf, lines.map(([name, quantity]) => ({ name, quantity })));
const read = (lines: Array<[string, number]>, orders: PartOrder[] = []) => partLines(rows(lines), shelf, orders);
const order = (lines: Array<[string, number]>): PartOrder => ({ id: "po1", supplier: "Northside Supply", sentAt: "2026-12-10T15:00:00.000Z", lines: lines.map(([itemId, quantity]) => ({ itemId, name: itemId, quantity })) });

// ── one line at a time ──
{
  const [cap] = read([["Dual run capacitor", 1]]);
  ok("a part the shelf has: nothing to get", cap.kind === "stock" && cap.have === 1 && cap.toGet === 0 && cap.ordered === 0 && cap.onHand === 3 && cap.supplierName === "Northside Supply", cap);
  const [con] = read([["Contactor, 2-pole", 2]]);
  ok("a part the shelf does not have: all of it is to get", con.kind === "stock" && con.have === 0 && con.toGet === 2, con);
  const [mot] = read([["Condenser fan motor", 3]]);
  ok("a part the shelf has some of: the rest is to get", mot.have === 1 && mot.toGet === 2, mot);
  const [coil] = read([["Evaporator coil", 1]]);
  ok("a part bought for each job reads as its own kind", coil.kind === "perJob" && coil.have === 0 && coil.toGet === 1, coil);
  const [odd] = read([["Whole-house humidifier", 1]]);
  ok("a part the stock list does not have: nothing is claimed about it", odd.kind === "untracked" && odd.itemId === null && odd.onHand === null && odd.have === 0 && odd.toGet === 0, odd);
  ok("the same part on two lines is one line, summed", read([["Dual run capacitor", 1], ["dual run capacitor", 1]]).length === 1 && read([["Dual run capacitor", 1], ["dual run capacitor", 1]])[0].quantity === 2);
}

// ── an order on its way ──
{
  const [con] = read([["Contactor, 2-pole", 2]], [order([["con", 2]])]);
  ok("what is on an order for this job is not 'to get' again", con.ordered === 2 && con.toGet === 0, con);
  const [mot] = read([["Condenser fan motor", 3]], [order([["mot", 1]])]);
  ok("…an order for part of it leaves the rest to get", mot.have === 1 && mot.ordered === 1 && mot.toGet === 1, mot);
  const [cap] = read([["Dual run capacitor", 1]], [order([["cap", 5]])]);
  ok("…and an order never makes a covered line 'wait'", cap.toGet === 0 && partsSummary([cap]).onOrder === 0 && partsSummary([cap]).ready === 1, partsSummary([cap]));
  ok("two orders for one part add up", read([["Contactor, 2-pole", 3]], [order([["con", 1]]), { ...order([["con", 1]]), id: "po2" }])[0].ordered === 2);
  ok("an order line that names no stock item counts for nothing", read([["Contactor, 2-pole", 1]], [{ id: "po3", supplier: "X", sentAt: "", lines: [{ itemId: null, name: "Contactor, 2-pole", quantity: 1 }] }])[0].toGet === 1);
}

// ── the job as a whole ──
{
  const all = read([["Dual run capacitor", 1], ["Condenser fan motor", 1]]);
  ok("everything on the shelf: said so, and the job does not wait", partsWords(partsSummary(all)) === "All 2 parts are on the shelf." && !waitsForParts(partsSummary(all)), partsWords(partsSummary(all)));
  ok("one part, on the shelf", partsWords(partsSummary(read([["Dual run capacitor", 1]]))) === "The part is on the shelf.");
  const mixed = read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1], ["Evaporator coil", 1]]);
  const s = partsSummary(mixed);
  ok("some on the shelf, some to get", s.lines === 3 && s.ready === 1 && s.toGet === 2 && s.onOrder === 0 && partsWords(s) === "1 of 3 parts on the shelf · 2 to get." && waitsForParts(s) && waitWords(s) === "2 to get", { s, w: partsWords(s) });
  const sent = partsSummary(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1], ["Evaporator coil", 1]], [order([["con", 1]])]));
  ok("…one of them ordered: one to get, one on order", sent.toGet === 1 && sent.onOrder === 1 && partsWords(sent) === "1 of 3 parts on the shelf · 1 to get · 1 on order." && waitWords(sent) === "1 to get · 1 on order", partsWords(sent));
  const withOdd = partsSummary(read([["Dual run capacitor", 1], ["Whole-house humidifier", 1]]));
  ok("a part not on the stock list is said apart, and does not make the job wait", partsWords(withOdd) === "The part is on the shelf. 1 part is not on your stock list." && !waitsForParts(withOdd), partsWords(withOdd));
  ok("nothing on the stock list at all", partsWords(partsSummary(read([["Whole-house humidifier", 1], ["UV light", 1]]))) === "These 2 parts are not on your stock list, so JobFlex cannot check the shelf.");
  ok("no parts on the proposal", partsWords(partsSummary([])) === "This job's proposal has no parts on it." && !waitsForParts(partsSummary([])));
}

// ── two sold jobs, one last part ──
{
  const others = needByItem(shelf, [{ lines: [{ name: "dual run capacitor", quantity: 2 }, { name: "Condenser fan motor", quantity: 1 }] }, { lines: [{ name: "Dual run capacitor", quantity: 1 }, { name: "UV light", quantity: 4 }] }]);
  ok("what the other sold jobs need is summed per part, a part off the list counted for nothing", others.get("cap") === 3 && others.get("mot") === 1 && others.size === 2, [...others]);
  const [cap] = partLines(rows([["Dual run capacitor", 1]]), shelf, [], others);
  ok("3 on the shelf, this job needs 1, others need 3: covered here, and said to be wanted elsewhere", cap.have === 1 && cap.toGet === 0 && cap.others === 3 && isContended(cap), cap);
  const s = partsSummary([cap]);
  ok("…the job does not 'wait' for it, and the card says so in a sentence", s.ready === 1 && s.contended === 1 && !waitsForParts(s) && partsWords(s) === "The part is on the shelf. One part on the shelf is also needed by other sold jobs.", partsWords(s));
  const plenty = partLines(rows([["Dual run capacitor", 1]]), [{ ...shelf[0], onHand: 4 }, ...shelf.slice(1)], [], others);
  ok("enough for everyone is no contention", !isContended(partLines(pickList([{ ...shelf[0], onHand: 4 }], [{ name: "Dual run capacitor", quantity: 1 }]), shelf, [], others)[0]) && plenty[0].others === 3);
  const [mot] = partLines(rows([["Condenser fan motor", 3]]), shelf, [], others);
  ok("a part this job is short of itself is 'to get', not 'contended'", !isContended(mot) && mot.toGet === 2 && partsSummary([mot]).contended === 0);
  ok("with nobody else needing it there is nothing to say", !isContended(partLines(rows([["Dual run capacitor", 1]]), shelf, [])[0]) && partLines(rows([["Dual run capacitor", 1]]), shelf, [])[0].others === 0);
  const two = partsSummary(partLines(rows([["Dual run capacitor", 1], ["Condenser fan motor", 1]]), shelf, [], others));
  ok("two contended parts are counted and said", two.contended === 2 && partsWords(two) === "All 2 parts are on the shelf. 2 parts on the shelf are also needed by other sold jobs.", partsWords(two));
}

// ── what can be ordered by email ──
{
  const lines = read([["Dual run capacitor", 1], ["Contactor, 2-pole", 2], ["Condenser fan motor", 3], ["Evaporator coil", 1], ["Condenser pad", 1], ["Whole-house humidifier", 1]]);
  const { groups, noSupplier } = orderGroups(lines, suppliers);
  ok("the lines to get go to their own supplier, in whole units", groups.length === 2 && groups[0].supplierName === "Northside Supply" && groups[0].lines.length === 1 && groups[0].lines[0].itemId === "con" && groups[0].lines[0].quantity === 2 && groups[1].supplierName === "Valley Parts" && groups[1].lines.map((l) => `${l.itemId}:${l.quantity}`).join() === "mot:2,coil:1", groups);
  ok("a supplier with no email is marked: it cannot be emailed", groups[0].canEmail === true && groups[1].canEmail === false);
  ok("a part with no supplier is named, not dropped", noSupplier.join() === "Condenser pad", noSupplier);
  ok("a covered part and a part not on the list are never ordered", !groups.some((g) => g.lines.some((l) => l.itemId === "cap")) && !noSupplier.includes("Whole-house humidifier"));
  ok("what is already on its way is not ordered twice", orderGroups(read([["Contactor, 2-pole", 2]], [order([["con", 2]])]), suppliers).groups.length === 0);
  ok("a supplier the company no longer has counts as none", orderGroups(read([["Contactor, 2-pole", 1]]), []).noSupplier.join() === "Contactor, 2-pole");
}

// ── the question before "Take from stock" ──
{
  const both = takePreview(read([["Dual run capacitor", 1], ["Condenser fan motor", 1]]));
  ok("all on the shelf: both lines leave it, nothing stays open", both.take === 2 && both.left === 0 && both.fromShop === 2 && both.fromTruck === 0, both);
  const oneShort = takePreview(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1], ["Whole-house humidifier", 1]]));
  ok("one short: it is said that one stays open", oneShort.take === 1 && oneShort.left === 1, oneShort);
  ok("nothing on the shelf: nothing to take", takePreview(read([["Contactor, 2-pole", 1]])).take === 0);
}

// ── an order that arrives in pieces (piece 2): a line is what is still on its way ──
{
  const part: PartOrder = { id: "po2", supplier: "Northside Supply", sentAt: "2026-12-10T15:00:00.000Z", lines: [{ itemId: "con", name: "Contactor, 2-pole", quantity: 1, ordered: 3, received: 2 }] };
  ok("an order's line says what is left, and what is already in", orderLineWords(part.lines[0]) === "1 × Contactor, 2-pole (2 of 3 in)");
  ok("…a line with nothing in yet says only what is coming", orderLineWords({ itemId: "con", name: "Contactor, 2-pole", quantity: 3, ordered: 3, received: 0 }) === "3 × Contactor, 2-pole" && orderLineWords({ itemId: "con", name: "Contactor, 2-pole", quantity: 3 }) === "3 × Contactor, 2-pole");
  // the job needs 3 contactors; 2 arrived and are on the shelf, 1 is still on its way
  const shelf2: StockItem[] = shelf.map((i) => (i.id === "con" ? { ...i, onHand: 2 } : i));
  const [con] = partLines(pickList(shelf2, [{ name: "Contactor, 2-pole", quantity: 3 }]), shelf2, [part]);
  ok("what arrived is on the shelf, what is left is on order, nothing is to get — and nothing is counted twice", con.have === 2 && con.ordered === 1 && con.toGet === 0, con);
  const s = partsSummary([con]);
  ok("…the job still waits, for the order", waitsForParts(s) && waitWords(s) === "1 on order");
}

// ── where the parts stand, for the job file's strip and its "what now" ──
{
  const base = { stockItems: shelf.length, linked: true, takenAt: null as string | null };
  ok("no stock list, a job that does not draw on it, or no parts read: nothing to say", partsFact(null) === null && partsFact({ ...base, stockItems: 0, lines: read([["Contactor, 2-pole", 1]]) }) === null && partsFact({ ...base, linked: false, lines: read([["Contactor, 2-pole", 1]]) }) === null);
  ok("only parts the stock list does not know: nothing to say", partsFact({ ...base, lines: read([["Something else entirely", 1]]) }) === null);
  const w = partsFact({ ...base, lines: read([["Contactor, 2-pole", 1], ["Dual run capacitor", 1]]) });
  ok("a part to get: waiting, with the words the job list uses", w?.state === "waiting" && w.toGet === 1 && w.onOrder === 0 && w.words === "1 to get", w);
  const o = partsFact({ ...base, lines: read([["Contactor, 2-pole", 1]], [order([["con", 1]])]) });
  ok("everything missing is on order: waiting, nothing to get", o?.state === "waiting" && o.toGet === 0 && o.onOrder === 1 && o.words === "1 on order", o);
  const r = partsFact({ ...base, lines: read([["Dual run capacitor", 2]]) });
  ok("all on the shelf: ready", r?.state === "ready" && r.words === "", r);
  ok("taken for the job: taken, whatever the shelf says now", partsFact({ ...base, takenAt: "2026-12-10T18:00:00.000Z", lines: read([["Contactor, 2-pole", 1]]) })?.state === "taken");
}

// ── trucks: a part that rides on a truck is on hand for the job (lib/inventoryTrucks, 2026-12-11) ──
{
  const t1: TruckStock = { id: "t1", name: "Truck 1", stock: [{ itemId: "con", onHand: 2 }, { itemId: "mot", onHand: 1 }] };
  const t2: TruckStock = { id: "t2", name: "Truck 2", stock: [{ itemId: "con", onHand: 1 }, { itemId: "pad", onHand: 0 }] };
  const onTrucks = (lines: Array<[string, number]>, trucks: TruckStock[] = [t1, t2], orders: PartOrder[] = []) => partLines(rows(lines), shelf, orders, new Map(), trucks);
  ok("with no truck a line reads exactly as it did", JSON.stringify(partLines(rows([["Dual run capacitor", 1], ["Contactor, 2-pole", 2]]), shelf, [], new Map(), [])) === JSON.stringify(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 2]])) && read([["Dual run capacitor", 1]])[0].trucks.length === 0);
  const [con] = onTrucks([["Contactor, 2-pole", 2]]);
  ok("a part the shelf does not have and a truck does: on hand, nothing to get", con.onHand === 0 && con.have === 2 && con.toGet === 0 && heldOf(con) === 3 && JSON.stringify(con.trucks) === JSON.stringify([{ locationId: "t1", name: "Truck 1", onHand: 2 }, { locationId: "t2", name: "Truck 2", onHand: 1 }]), con);
  ok("…its pill names the truck that covers it", coveredWords(con) === "On Truck 1 · 2 there", coveredWords(con));
  const [three] = onTrucks([["Contactor, 2-pole", 3]]);
  ok("…two trucks cover it together: both are named", three.have === 3 && coveredWords(three) === "2 on Truck 1 · 1 on Truck 2", coveredWords(three));
  const [mot] = onTrucks([["Condenser fan motor", 2]]);
  ok("the shelf and a truck together: both places are said", mot.have === 2 && mot.toGet === 0 && coveredWords(mot) === "1 on the shelf · 1 on Truck 1", coveredWords(mot));
  const [cap] = onTrucks([["Dual run capacitor", 1]]);
  ok("a part the shelf covers by itself stays 'On the shelf'", coveredWords(cap) === "On the shelf · 3 there" && cap.trucks.length === 0);
  const [four] = onTrucks([["Contactor, 2-pole", 5]]);
  ok("more than the company holds: the rest is to get, and what is on hand is said", four.have === 3 && four.toGet === 2 && partlyWords(four) === "3 of 5 · 2 on Truck 1 · 1 on Truck 2", partlyWords(four));
  ok("…one truck alone, in short words; no truck, as before", partlyWords(onTrucks([["Contactor, 2-pole", 5]], [t1])[0]) === "2 of 5 on Truck 1" && partlyWords(read([["Condenser fan motor", 3]])[0]) === "1 of 3 on the shelf" && partlyWords(read([["Contactor, 2-pole", 1]])[0]) === "Not on the shelf");
  ok("a truck that carries none of a part is not named", onTrucks([["Condenser pad", 1]])[0].trucks.length === 0 && onTrucks([["Condenser pad", 1]])[0].toGet === 1);

  const sum = partsSummary(onTrucks([["Dual run capacitor", 1], ["Contactor, 2-pole", 2]]));
  ok("the job does not wait for a part a truck carries", sum.ready === 2 && sum.onTruck === 1 && !waitsForParts(sum), sum);
  ok("…and the card says where: on hand, some on a truck", partsWords(sum) === "All 2 parts are on hand (1 on the shelf, 1 on a truck).", partsWords(sum));
  ok("…one part, on a truck", partsWords(partsSummary(onTrucks([["Contactor, 2-pole", 1]]))) === "The part is on a truck.", partsWords(partsSummary(onTrucks([["Contactor, 2-pole", 1]]))));
  ok("…some on hand, some to get", partsWords(partsSummary(onTrucks([["Contactor, 2-pole", 1], ["Condenser pad", 1]]))) === "1 of 2 parts on hand · 1 to get.", partsWords(partsSummary(onTrucks([["Contactor, 2-pole", 1], ["Condenser pad", 1]]))));
  ok("with no truck the card's words are the old ones", partsSummary(read([["Dual run capacitor", 1]])).onTruck === 0 && partsWords(partsSummary(read([["Dual run capacitor", 1], ["Condenser fan motor", 1]]))) === "All 2 parts are on the shelf.");

  const base = { stockItems: shelf.length, linked: true, takenAt: null as string | null };
  const fact = partsFact({ ...base, lines: onTrucks([["Contactor, 2-pole", 2]]) });
  ok("ready thanks to a truck: the strip's fact says so", fact?.state === "ready" && fact.onTruck === true, fact);
  ok("ready from the shelf alone: no such mark", partsFact({ ...base, lines: read([["Dual run capacitor", 1]]) })?.onTruck === undefined);

  // where to take from
  const job = onTrucks([["Dual run capacitor", 1], ["Contactor, 2-pole", 2], ["Condenser fan motor", 2]]);
  const src = takeSources(job);
  ok("the places offered: the shop first, then each truck that carries one of the job's parts", src.map((x) => x.name).join(" | ") === "The shop | Truck 1 | Truck 2" && src[0].id === null, src.map((x) => x.name));
  ok("the shop alone: what the shelf has, the rest stays open", src[0].take === 2 && src[0].left === 2 && src[0].fromTruck === 0 && src[0].fromShop === 2, src[0]);
  ok("Truck 1: its parts first, the shelf for the rest — everything is covered", src[1].take === 3 && src[1].left === 0 && src[1].fromTruck === 2 && src[1].fromShop === 2, src[1]);
  ok("Truck 2: one contactor of two, so one line stays open", src[2].take === 3 && src[2].left === 2 && src[2].fromTruck === 1, src[2]);
  ok("the place that leaves the least open is offered first", bestSource(src)?.id === "t1");
  ok("…the shop on a tie", bestSource(takeSources(onTrucks([["Dual run capacitor", 1]])))?.id === null);
  ok("a company with no truck is offered the shelf alone", takeSources(read([["Dual run capacitor", 1]])).length === 1 && JSON.stringify(takePreview(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1]]), null)) === JSON.stringify(takePreview(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1]]))));
  ok("a part other sold jobs want is weighed against the shelf and the trucks together", !isContended(partLines(rows([["Contactor, 2-pole", 1]]), shelf, [], new Map([["con", 2]]), [t1, t2])[0]) && isContended(partLines(rows([["Contactor, 2-pole", 1]]), shelf, [], new Map([["con", 3]]), [t1, t2])[0]));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
