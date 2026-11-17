// The customer's view of an HVAC estimate (2026-11-17) — lib/hvac/customerView. The words a homeowner reads must be
// the engine's own facts: the cards are the priced tiers (same units, same prices, in order), each sentence comes
// from a field the catalog row carries, "how we sized it" quotes the load and the design temperatures the engine
// used, and nothing reads as a promise of savings.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/hvac-customer-view.check.ts
import { runEngine } from "../../../src/lib/hvac/engine";
import { betterBase, DEFAULT_RATE_CARD, tiersFor } from "../../../src/lib/hvac/ledger";
import { modelFromSite } from "../../../src/lib/hvac/intake";
import { US_CATALOG } from "../../../src/lib/hvac/data/usCatalog";
import { CUSTOMER_FOOTNOTE, customerCards, customerKind, customerPoints, whatWeChecked } from "../../../src/lib/hvac/customerView";
import type { BuildingModel, CatalogItem } from "../../../src/lib/hvac/types";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const house = (state: string, county: string, over: Partial<BuildingModel> = {}, sqft = 2200): BuildingModel => ({ ...modelFromSite({ address: `1 Test St, Town, ${state}`, state, county, livingSqft: sqft, storeys: 1, yearBuilt: 1995, sources: {} }), ...over });
const unit = (over: Partial<CatalogItem>): CatalogItem => ({ id: "u", kind: "air-conditioner", brand: "Acme", model: "X36", tons: 3, coolingBtuh: 36000, refrigerant: "R-454B", source: "shop", ...over });

// 1 · The cards are the tiers.
const gas = house("TX", "Travis");
const e = runEngine(gas, { catalog: US_CATALOG, job: "replace-system" });
const tiers = tiersFor(e, gas, DEFAULT_RATE_CARD, US_CATALOG, { job: "replace-system" }, (id) => runEngine(gas, { catalog: US_CATALOG, job: "replace-system", pick: id }));
const base = betterBase(e, gas)?.item.id ?? e.selection.chosen?.item.id ?? null;
const cards = customerCards(tiers, { state: "TX", onId: base, recommendedId: base });
check("three cards, Good → Better → Best, each the tier's own unit and price", cards.length === 3 && cards.map((c) => c.label).join() === "Good,Better,Best" && cards.every((c, i) => c.itemId === tiers[i].candidate.item.id && c.price === tiers[i].subtotal && c.unit === `${tiers[i].candidate.item.brand} ${tiers[i].candidate.item.model}`), cards.map((c) => `${c.label} ${c.unit} $${c.price}`).join(" | "));
check("every card says its own size (a tier can be the next size up)", cards.every((c, i) => c.size === `${tiers[i].candidate.item.tons} ton`), cards.map((c) => c.size).join(" | "));
check("exactly one card is the one on the estimate, and it is the recommended one", cards.filter((c) => c.on).length === 1 && cards.filter((c) => c.recommended).length === 1 && cards.find((c) => c.on)?.itemId === base);
check("every card says something, in whole sentences", cards.every((c) => c.points.length >= 1 && c.points.every((p) => /[.]$/.test(p) && p.length > 20)), cards.map((c) => c.points.length).join());
check("an AC + furnace job lists what comes with the unit: the furnace and the coil", cards.every((c) => c.includes.some((x) => /furnace/i.test(x)) && c.includes.some((x) => /coil/i.test(x))), cards[0].includes.join(" | "));
check("…the main unit is the card's title, not repeated in the list", cards.every((c) => !c.includes.some((x) => x.includes(c.unit))), cards[0].includes.join(" | "));
check("each tier's equipment comes from its OWN ledger (Good's furnace is not Best's)", new Set(cards.map((c) => c.includes.join("|"))).size > 1, cards.map((c) => c.includes[0]).join(" | "));

// 2 · The words follow the row.
check("kind: speed and type in the homeowner's words", customerKind(unit({ staging: "two-stage" })) === "Two-speed air conditioner" && customerKind(unit({ kind: "heat-pump", staging: "variable", coldClimate: true })) === "Cold-climate variable-speed heat pump" && customerKind(unit({ kind: "furnace", afue: 0.96, staging: "variable" })) === "96% modulating gas furnace" && customerKind(unit({ kind: "air-handler" })) === "Electric furnace (air handler + heat kit)", [customerKind(unit({ staging: "two-stage" })), customerKind(unit({ kind: "heat-pump", staging: "variable", coldClimate: true })), customerKind(unit({ kind: "furnace", afue: 0.96, staging: "variable" }))].join(" | "));
const p18 = customerPoints(unit({ seer2: 18, staging: "two-stage" }), "TX");
check("an 18 SEER2 unit in Texas (floor 14.3): 'about 21% less electricity to cool', said as the rating's", p18.some((x) => /^18 SEER2: by its rating, about 21% less electricity to cool than the least-efficient unit sold here today\.$/.test(x)), p18.join(" | "));
check("a unit at the floor claims nothing: 'meets today's efficiency standard'", customerPoints(unit({ seer2: 14.3, staging: "single" }), "TX").some((x) => /^14\.3 SEER2: meets today's efficiency standard for cooling\.$/.test(x)));
check("the same 14.3 unit in the North (floor 13.4) earns its small figure", customerPoints(unit({ seer2: 14.3 }), "MN").some((x) => /about 6% less/.test(x)), customerPoints(unit({ seer2: 14.3 }), "MN").join(" | "));
check("no SEER2 on the row: no efficiency sentence at all", !customerPoints(unit({ staging: "single" }), "TX").some((x) => /SEER2/.test(x)));
check("a cold-climate heat pump says so; an ordinary one says it heats and cools", customerPoints(unit({ kind: "heat-pump", coldClimate: true, seer2: 18, hspf2: 10 }), "MN").some((x) => /^Cold-climate rated/.test(x)) && customerPoints(unit({ kind: "heat-pump", seer2: 16, hspf2: 8.2 }), "MN").some((x) => /^Heats as well as cools \(8\.2 HSPF2\)/.test(x)));
check("a furnace: its AFUE in cents on the dollar", customerPoints(unit({ kind: "furnace", afue: 0.96, btuInput: 60000, staging: "two-stage" }), "MN").some((x) => /^96% AFUE: about 96¢ of every dollar of gas becomes heat/.test(x)));
const every = [unit({ seer2: 20, staging: "variable" }), unit({ kind: "heat-pump", seer2: 18, hspf2: 9, coldClimate: true, staging: "variable" }), unit({ kind: "furnace", afue: 0.97, staging: "variable" }), unit({ kind: "ductless", seer2: 22, hspf2: 11 }), unit({ kind: "package", heatKind: "gas", seer2: 15 }), unit({ kind: "air-handler" })].flatMap((i) => customerPoints(i, "TX"));
check("nothing promises money: no 'save', 'guarantee', 'lower your bill' or a dollar figure", !every.some((x) => /\bsav(e|es|ings)\b|guarantee|lower your bill|\$\d/i.test(x)) && /not a promise of savings/.test(CUSTOMER_FOOTNOTE), every.find((x) => /\bsav|guarantee|\$\d/i.test(x)));

// 3 · How we sized it — the engine's own figures.
const how = whatWeChecked(e, gas);
const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
check("the first line is the house, the load and the county's design days", how[0].includes(`${fmt(gas.conditionedSqft)} sq ft`) && how[0].includes(`${fmt(e.load.coolingTotalBtuh)} BTU/h of cooling`) && how[0].includes(`${fmt(e.load.heatingBtuh)} BTU/h of heating`) && how[0].includes(`${e.conditions.coolingF} °F in summer`) && how[0].includes(`${e.conditions.heatingF} °F in winter`) && /Travis County/.test(how[0]), how[0]);
check("the size line names the unit's tons", how.some((x) => x.startsWith(`A ${e.selection.chosen?.item.tons}-ton system`)), how[1]);
check("ducts not measured yet: 'before we install we measure', never 'were measured'", how.some((x) => /^Before we install we measure/.test(x)) && !how.some((x) => /were measured/.test(x)), how.join(" | "));
const measured = house("TX", "Travis", { ducts: { location: "attic", condition: "fair", insulated: true, measuredTespInWc: 0.5 } });
check("…with a static reading on the house, the ducts 'were measured'", whatWeChecked(runEngine(measured, { catalog: US_CATALOG, job: "replace-system" }), measured).some((x) => /^Your ducts were measured/.test(x)));
const counted = how.find((x) => /code and safety points/.test(x)) ?? "";
const passN = e.checks.filter((x) => x.status === "pass").length;
const verN = e.checks.filter((x) => x.status === "verify").length;
check("the checks line counts what the engine checked — settled and to-confirm", counted.startsWith(`${passN + verN} code and safety points`) && (verN === 0 || counted.includes(`${passN} settled, ${verN} we confirm`)), counted);
check("nothing in the customer's lines is the contractor's shop talk (Manual S, PASS, FIX, the rate card)", !how.some((x) => /Manual [JS]\b|\bPASS\b|\bFIX\b|rate card|markup|engine/i.test(x)), how.find((x) => /Manual|PASS|FIX|rate card|markup|engine/i.test(x)));

// 4 · A heat pump in the cold: the design-night line.
const mn = house("MN", "Hennepin", { gas: { available: false }, existing: { kind: "split-heat-pump", fuel: "electric", tons: 3 } }, 1800);
const eMn = runEngine(mn, { catalog: US_CATALOG, job: "replace-system" });
const howMn = whatWeChecked(eMn, mn);
check("Minneapolis heat pump: the coldest-night line gives the share it carries and names the backup heat", howMn.some((x) => new RegExp(`On the coldest design night \\(${eMn.conditions.heatingF} °F\\) the heat pump (alone carries the house|carries about \\d+% of the heat and the backup heat adds the rest)`).test(x)), howMn.join(" | "));
check("an all-electric house: the checks line does not mention gas", !(howMn.find((x) => /code and safety points/.test(x)) ?? "").includes("gas,"));

// 5 · Nothing picked: nothing invented.
const none = runEngine(gas, { catalog: [], job: "replace-system" });
check("an empty catalog: no cards, and 'how we sized it' still states only the load", customerCards(tiersFor(none, gas, DEFAULT_RATE_CARD, [], { job: "replace-system" }), { state: "TX", onId: null, recommendedId: null }).length === 0 && !whatWeChecked(none, gas).some((x) => /-ton system/.test(x)));

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
