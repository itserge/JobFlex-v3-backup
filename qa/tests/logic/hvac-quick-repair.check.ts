// Synthetic check of the quick repair — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-quick-repair.check.ts
// A repair priced on one screen (lib/hvac/quickRepair) is the estimator's own "Service / repair" job: the same
// menu, the same rate card, the same ledger, so the two can never quote different money for the same tasks. One
// visit carries one diagnostic fee whatever the number of tasks; a tune-up carries its own inspection. A plan
// that waives the diagnostic takes it off the bill (at $0, by name), and the member's percent is said to the cent.
import { DIAG_ID, existingKindOf, priceRepair, repairMenu, repairModel, type RepairUnit } from "../../../src/lib/hvac/quickRepair";
import { buildLedger, DEFAULT_RATE_CARD, markup, STARTER_CATALOG } from "../../../src/lib/hvac/ledger";
import { runEngine } from "../../../src/lib/hvac/engine";
import { indexedLabor, serviceLaborIndex, serviceTask, SERVICE_MENU } from "../../../src/lib/hvac/serviceMenu";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
const cents = (n: number) => Math.round(n * 100);

const card = DEFAULT_RATE_CARD;
const catalog = STARTER_CATALOG;
const ADDRESS = "1208 Maple Ridge Dr, Lake Stevens, WA 98258";
const unit: RepairUnit = { kind: "split-ac-furnace", brand: "Trane", model: "4TTR6036", serial: "1234ABC", tons: 3, yearMade: 2016, refrigerant: "R-410A", fuel: "gas" };
const price = (taskIds: string[], over: Partial<Parameters<typeof priceRepair>[0]> = {}) => priceRepair({ address: ADDRESS, state: "WA", unit, taskIds, card, catalog, ...over });
const line = (q: ReturnType<typeof price>, id: string) => q.lines.find((l) => l.id === id);
const DIAG = card.labor.diagnostic;

// ── the unit ──
{
  const m = repairModel({ address: ADDRESS, state: "WA", unit });
  ok("the unit on file becomes the house's existing system", m.existing.kind === "split-ac-furnace" && m.existing.brand === "Trane" && m.existing.model === "4TTR6036" && m.existing.serial === "1234ABC" && m.existing.tons === 3 && m.existing.yearMade === 2016 && m.existing.refrigerant === "R-410A" && m.existing.fuel === "gas", JSON.stringify(m.existing));
  ok("…and the address and state are the job's", m.address === ADDRESS && m.state === "WA");
  ok("a water heater or 'other' has no engine kind: the whole menu is offered", existingKindOf("water-heater") === "none" && existingKindOf("other") === "none" && existingKindOf(null) === "none" && existingKindOf("split-heat-pump") === "split-heat-pump");
  const odd = repairModel({ address: ADDRESS, state: "WA", unit: { kind: "split-heat-pump", refrigerant: "R-99", fuel: "steam", yearMade: 12, tons: 0, brand: "  " } });
  ok("what is not known, or not a real value, is left out", odd.existing.kind === "split-heat-pump" && odd.existing.refrigerant === undefined && odd.existing.yearMade === undefined && odd.existing.tons === undefined && !odd.existing.brand, JSON.stringify(odd.existing));
  ok("no unit at all still makes a job", repairModel({ address: ADDRESS, state: "WA", unit: null }).address === ADDRESS);
}

// ── the menu shows the price each task's lines will carry ──
{
  const m = repairModel({ address: ADDRESS, state: "WA", unit });
  const menu = repairMenu(m, card);
  const all = menu.groups.flatMap((g) => g.tasks);
  const cap = all.find((t) => t.id === "capacitor");
  const idx = serviceLaborIndex(m);
  const capTask = serviceTask("capacitor")!;
  ok("the run capacitor is on an AC's menu, with its part", !!cap && cap.part?.name === "Dual run capacitor", JSON.stringify(cap));
  ok("…its part is the shop cost with the card's markup: $35", cap?.part?.price === 35 && cap.part.price === markup(capTask.part!.costUsd, card.materialsMarkupPct), String(cap?.part?.price));
  ok("…its labor is the menu's labor in this market", cap?.labor === indexedLabor(capTask, idx.factor, card.serviceLaborAdjustPct ?? 0), `${cap?.labor} at ×${idx.factor}`);
  const q = price(["capacitor"]);
  ok("…and the bill carries exactly those two figures", line(q, "l-svc-capacitor")?.total === cap?.labor && line(q, "m-svc-capacitor")?.total === cap?.part?.price, JSON.stringify(q.lines.map((l) => [l.id, l.total])));
  ok("every listed task prices to what the list said", all.filter((t) => !t.perLb).every((t) => { const one = price([t.id]); return cents(one.subtotal) === cents((t.includesDiagnostic ? 0 : DIAG) + t.labor + (t.part?.price ?? 0)); }), `${all.length} tasks`);
  ok("a unit's menu holds the tasks that fit it, grouped", all.length >= 40 && all.length <= SERVICE_MENU.length && menu.groups.every((g) => g.tasks.length > 0), `${all.length} of ${SERVICE_MENU.length}`);
  ok("the yearly tune-up for this kind of unit is the one recommended", menu.recommended.join() === "ac-tuneup");
  const hp = repairMenu(repairModel({ address: ADDRESS, state: "WA", unit: { kind: "split-heat-pump" } }), card);
  ok("…a heat pump gets the heat-pump tune-up, and no gas-furnace work", hp.recommended.join() === "hp-tuneup" && !hp.groups.some((g) => g.group === "furnace"), hp.groups.map((g) => g.group).join(","));
  const old = repairMenu(repairModel({ address: ADDRESS, state: "WA", unit: { ...unit, yearMade: 2004, refrigerant: "R-22" } }), card);
  ok("an old R-22 unit opens with the two warnings", old.notes.length === 2 && /R-22/.test(old.notes[0]) && /years old/.test(old.notes[1]), old.notes.join(" | "));
}

// ── one visit, one diagnostic fee ──
{
  const one = price(["capacitor"]);
  const two = price(["capacitor", "contactor"]);
  ok("a repair starts with the diagnostic visit", line(one, DIAG_ID)?.total === DIAG && one.lines[0].id === DIAG_ID);
  ok("a second task on the same visit adds its own lines only", cents(two.subtotal) - cents(one.subtotal) === cents((line(two, "l-svc-contactor")?.total ?? 0) + (line(two, "m-svc-contactor")?.total ?? 0)) && two.lines.filter((l) => l.id === DIAG_ID).length === 1, `${one.subtotal} → ${two.subtotal}`);
  ok("the same task picked twice is one task", cents(price(["capacitor", "capacitor"]).subtotal) === cents(one.subtotal));
  ok("the subtotal is the lines added up, to the cent", [one, two].every((q) => cents(q.subtotal) === q.lines.reduce((a, l) => a + cents(l.total), 0)));
  const tune = price(["ac-tuneup"]);
  ok("a tune-up carries its own inspection: no diagnostic on top", !line(tune, DIAG_ID) && tune.lines.length === 1, JSON.stringify(tune.lines.map((l) => l.id)));
  ok("…and a repair found on the tune-up does not bring the diagnostic back", !line(price(["ac-tuneup", "capacitor"]), DIAG_ID));
  const none = price([]);
  ok("nothing picked is the visit alone", none.onlyVisit && cents(none.subtotal) === cents(DIAG) && !one.onlyVisit);
  ok("an unknown task id is skipped, not priced", cents(price(["capacitor", "no-such-task"]).subtotal) === cents(one.subtotal));
}

// ── it is the estimator's own ledger ──
{
  const q = price(["capacitor", "contactor", "hard-start"]);
  const direct = buildLedger(runEngine(q.model, { catalog, job: "service", input: q.input }), q.model, card, catalog, { job: "service", input: q.input });
  ok("the same tasks through the estimator's ledger are the same lines and money", cents(direct.subtotal) === cents(q.subtotal) && JSON.stringify(direct.labor) === JSON.stringify(q.ledger.labor) && JSON.stringify(direct.materials) === JSON.stringify(q.ledger.materials));
  ok("the title and scope are the estimator's", q.ledger.title === direct.title && q.ledger.scope === direct.scope && /^Service: Run capacitor, Contactor \+1 — 1208 Maple Ridge Dr$/.test(q.ledger.title), q.ledger.title);
  ok("the saved input names the tasks, so the estimator reopens the same job", JSON.stringify(q.input) === JSON.stringify({ service: { tasks: ["capacitor", "contactor", "hard-start"] } }));
}

// ── refrigerant is by the pound ──
{
  const dry = price(["recharge"]);
  ok("a recharge with no pounds entered is not on the bill yet", cents(dry.subtotal) === cents(DIAG) && dry.onlyVisit, JSON.stringify(dry.lines.map((l) => [l.id, l.total])));
  const wet = price(["recharge"], { refrigerantLb: 3 });
  ok("three pounds: the refrigerant and the labor, each × 3", line(wet, "m-refr")?.quantity === 3 && line(wet, "l-refr")?.quantity === 3 && cents(wet.subtotal) === cents(DIAG + 3 * card.labor.refrigerantPerLb + 3 * markup(card.materials.refrigerantPerLb, card.materialsMarkupPct)), JSON.stringify(wet.lines.map((l) => [l.id, l.quantity, l.unitPrice])));
  ok("the menu says the per-pound figures the bill uses", repairMenu(wet.model, card).perLb.labor === line(wet, "l-refr")?.unitPrice && repairMenu(wet.model, card).perLb.refrigerant === line(wet, "m-refr")?.unitPrice);
  ok("pounds are capped at what a system holds", line(price(["recharge"], { refrigerantLb: 400 }), "m-refr")?.quantity === 50);
}

// ── the plan's promises ──
{
  const plain = price(["capacitor"]);
  const comfort = { name: "Comfort Plan", discountPct: 15, waivedDiagnostic: true };
  const member = price(["capacitor"], { plan: comfort });
  ok("a plan that waives the diagnostic takes exactly that off the bill", cents(plain.subtotal) - cents(member.subtotal) === cents(DIAG) && member.waivedBy === "Comfort Plan");
  ok("…the line stays, at $0, with the plan's name", line(member, DIAG_ID)?.total === 0 && /no charge on the Comfort Plan/.test(line(member, DIAG_ID)?.name ?? ""), line(member, DIAG_ID)?.name);
  ok("…and the saved ledger carries it, so the proposal prints it", member.ledger.labor.find((l) => l.id === DIAG_ID)?.unitPrice === 0 && cents(member.ledger.subtotal) === cents(member.subtotal) && member.ledger.assumptions.some((a) => /waived by the customer's plan/.test(a)));
  ok("the member's 15% is said to the cent, on what is left", member.member?.pct === 15 && cents(member.member.off) === Math.round(cents(member.subtotal) * 0.15) && cents(member.member.after) === cents(member.subtotal) - cents(member.member.off), JSON.stringify(member.member));
  const noWaive = price(["capacitor"], { plan: { name: "Basic Plan", discountPct: 10, waivedDiagnostic: false } });
  ok("a plan without the waiver leaves the diagnostic on", line(noWaive, DIAG_ID)?.total === DIAG && noWaive.waivedBy === null && noWaive.member?.pct === 10);
  const tune = price(["ac-tuneup"], { plan: comfort });
  ok("nothing is 'waived' when no diagnostic was billed (a tune-up)", tune.waivedBy === null && !line(tune, DIAG_ID));
  const two = price(["capacitor"], { plan: { name: "Savings Plan", discountPct: 20, waivedDiagnostic: true, waiverName: "Visits Plan" } });
  ok("two plans: the waiver is said by the plan that gives it, the percent by the other", two.waivedBy === "Visits Plan" && /no charge on the Visits Plan/.test(line(two, DIAG_ID)?.name ?? "") && two.member?.plan === "Savings Plan" && two.member.pct === 20, JSON.stringify([two.waivedBy, two.member]));
  ok("a plan with no percent says no discount", price(["capacitor"], { plan: { name: "Visits Only", discountPct: 0, waivedDiagnostic: false } }).member === null && plain.member === null && plain.waivedBy === null);
}

// ── repair or replace ──
{
  const young = price(["capacitor"]);
  const old = price(["compressor"], { unit: { ...unit, yearMade: 2004, refrigerant: "R-22" } });
  ok("a small repair on a young unit: no advice", young.advice === null, String(young.advice));
  ok("a compressor on a 20-year-old R-22 unit: the replace line is said", typeof old.advice === "string" && old.advice.length > 20, String(old.advice));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
