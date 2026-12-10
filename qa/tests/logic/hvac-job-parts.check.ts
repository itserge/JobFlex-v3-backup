// The parts of one HVAC job against the company's stock (lib/hvac/jobParts, 2026-12-10): what the shelf gives,
// what is on its way, what is still to get — and the words for it. Pure.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-job-parts.check.ts
import { pickList, stockKey, type StockItem } from "../../../src/lib/inventory";
import { isContended, needByItem, orderGroups, orderLineWords, partLines, partsFact, partsSummary, partsWords, takePreview, waitWords, waitsForParts, type PartOrder } from "../../../src/lib/hvac/jobParts";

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
  ok("all on the shelf: both lines leave it, nothing stays open", JSON.stringify(takePreview(read([["Dual run capacitor", 1], ["Condenser fan motor", 1]]))) === JSON.stringify({ take: 2, left: 0 }));
  ok("one short: it is said that one stays open", JSON.stringify(takePreview(read([["Dual run capacitor", 1], ["Contactor, 2-pole", 1], ["Whole-house humidifier", 1]]))) === JSON.stringify({ take: 1, left: 1 }));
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

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
