// HVAC Good · Better · Best, like for like (2026-11-17 — the estimator audit). The page opens every estimate on the
// "Better" tier, and the tiers used to be "the best score of each tier among the fits": that replaced the engine's
// own pick with a different MACHINE — a 2-ton cabinet under a 25 kW heat kit, a heat-pump pack where a gas pack
// stood, an ordinary heat pump where the engine chose a cold-climate one. Pinned here:
//   · lib/hvac/ledger tierPicks — every tier is the engine's pick in another grade: same size, same kind of heat;
//   · betterBase — the unit the estimate opens on never undoes the engine's sizing;
//   · tiersFor — priced, the engine's own tier is the engine's pick, and the old price order still holds.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/hvac-tiers.check.ts
import { runEngine } from "../../../src/lib/hvac/engine";
import { betterBase, DEFAULT_RATE_CARD, STARTER_CATALOG, tierPicks, tiersFor } from "../../../src/lib/hvac/ledger";
import { modelFromSite } from "../../../src/lib/hvac/intake";
import { US_CATALOG } from "../../../src/lib/hvac/data/usCatalog";
import type { BuildingModel, CatalogItem } from "../../../src/lib/hvac/types";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const house = (state: string, county: string, over: Partial<BuildingModel> = {}, sqft = 2200): BuildingModel => ({ ...modelFromSite({ address: `1 Test St, Town, ${state}`, state, county, livingSqft: sqft, storeys: 1, yearBuilt: 1995, sources: {} }), ...over });
const tonsOf = (i: CatalogItem) => i.tons ?? Math.round(((i.coolingBtuh ?? 0) / 12000) * 2) / 2;
const cabinet = (i: CatalogItem) => i.maxTons ?? i.tons ?? 99;
const names = (rows: Array<{ tier: string; candidate: { item: CatalogItem } }>) => rows.map((t) => `${t.tier}: ${t.candidate.item.brand} ${t.candidate.item.model} ${t.candidate.item.tons ?? ""}t`).join(" | ");

for (const [label, catalog] of [["starter catalog", STARTER_CATALOG], ["US catalog", US_CATALOG]] as const) {
  // 1 · A gas house, full system: every tier the engine's size.
  const gas = house("TX", "Travis");
  const e1 = runEngine(gas, { catalog, job: "replace-system" });
  const t1 = tierPicks(e1, gas);
  const c1 = e1.selection.chosen;
  check(`${label} · full system: there is a pick, and its own tier is that pick`, !!c1 && t1.some((t) => t.candidate.item.id === c1.item.id && t.tier === (c1.item.tier ?? "mid")), names(t1));
  check(`${label} · full system: every tier is the engine's kind, a unit the engine passed, and its size (or the next one where a line skips it)`, !!c1 && t1.every((t) => Math.abs(tonsOf(t.candidate.item) - tonsOf(c1.item)) <= 0.5 && t.candidate.item.kind === c1.item.kind && !t.candidate.disqualified), `${c1 ? tonsOf(c1.item) : "—"}t → ${names(t1)}`);
  const b1 = betterBase(e1, gas);
  check(`${label} · full system: the estimate opens on a unit of the engine's size`, !b1 || (!!c1 && tonsOf(b1.item) === tonsOf(c1.item)), b1 ? `${b1.item.model} ${tonsOf(b1.item)}t` : "the engine's pick");

  // 2 · An electric furnace in a cold place: the cabinet is sized for the heat kit's air, and no tier may shrink it.
  // (A 1962 house of 3,400 sq ft in Spokane: a 20 kW-and-up kit, whose air a 2-ton cabinet cannot move.)
  const cold: BuildingModel = { ...modelFromSite({ address: "1 Test St, Spokane, WA", state: "WA", county: "Spokane", livingSqft: 3400, storeys: 1, yearBuilt: 1962, sources: {} }), gas: { available: false }, existing: { kind: "split-ac-furnace", fuel: "electric", tons: 2 } };
  const e2 = runEngine(cold, { catalog, job: "replace-furnace" });
  const c2 = e2.selection.chosen;
  const t2 = tierPicks(e2, cold);
  check(`${label} · electric furnace: the engine picks an air handler bigger than the 2-ton coil, for the kit's air`, c2?.item.kind === "air-handler" && cabinet(c2.item) > 2, c2 ? `${c2.item.brand} ${c2.item.model} ${cabinet(c2.item)}t for ${e2.load.heatingBtuh} BTU/h` : "nothing");
  check(`${label} · electric furnace: (the case bites — the catalog has smaller cabinets the old rule could open on)`, !!c2 && e2.selection.candidates.some((x) => x.item.kind === "air-handler" && cabinet(x.item) < cabinet(c2.item)));
  check(`${label} · electric furnace: no tier is a smaller cabinet than the engine sized for the kit`, !!c2 && t2.every((t) => cabinet(t.candidate.item) >= cabinet(c2.item)), `${c2 ? cabinet(c2.item) : "—"}t → ${names(t2)}`);
  const b2 = betterBase(e2, cold);
  check(`${label} · electric furnace: the estimate opens on a cabinet at least that big`, !b2 || (!!c2 && cabinet(b2.item) >= cabinet(c2.item)), b2 ? `${b2.item.model} ${cabinet(b2.item)}t vs ${c2 ? cabinet(c2.item) : "—"}t` : "the engine's pick");

  // 3 · A package-unit house on gas: the tiers stay gas packs.
  const pack = house("AZ", "Maricopa", { existing: { kind: "package-unit", fuel: "gas" } });
  const e3 = runEngine(pack, { catalog, job: "replace-system" });
  const c3 = e3.selection.chosen;
  if (c3?.item.kind === "package") {
    const t3 = tierPicks(e3, pack);
    check(`${label} · package house: every tier heats the way the engine's pick does`, t3.every((t) => (t.candidate.item.heatKind ?? "gas") === (c3.item.heatKind ?? "gas")), `${c3.item.heatKind ?? "gas"} → ${t3.map((t) => `${t.tier} ${t.candidate.item.heatKind ?? "gas"}`).join(" | ")}`);
    const b3 = betterBase(e3, pack);
    check(`${label} · package house: the estimate opens on the same heat`, !b3 || (b3.item.heatKind ?? "gas") === (c3.item.heatKind ?? "gas"), b3?.item.model);
  } else check(`${label} · package house: (no package rows — the ledger prices one from the rate card)`, true);

  // 4 · A cold design temperature, all-electric: a cold-climate pick is not undone by the default.
  const mn = house("MN", "Hennepin", { gas: { available: false }, existing: { kind: "split-heat-pump", fuel: "electric", tons: 3 } }, 1800);
  const e4 = runEngine(mn, { catalog, job: "replace-system" });
  const c4 = e4.selection.chosen;
  const b4 = betterBase(e4, mn);
  check(`${label} · cold design (${e4.conditions.heatingF} °F): a cold-climate pick stays the unit the estimate opens on`, !c4?.item.coldClimate || e4.conditions.heatingF > 17 || !b4 || !!b4.item.coldClimate, `${c4?.item.model} cold-climate=${!!c4?.item.coldClimate} → opens on ${b4?.item.model ?? "the engine's pick"}`);
  check(`${label} · cold design: the tiers stay at the engine's size (or the next one)`, !!c4 && tierPicks(e4, mn).every((t) => Math.abs(tonsOf(t.candidate.item) - tonsOf(c4.item)) <= 0.5), names(tierPicks(e4, mn)));

  // 5 · A gas furnace under a 4-ton coil: every tier's blower carries the coil.
  const fur = house("OH", "Franklin", { existing: { kind: "split-ac-furnace", fuel: "gas", tons: 4 } });
  const e5 = runEngine(fur, { catalog, job: "replace-furnace" });
  const c5 = e5.selection.chosen;
  const t5 = tierPicks(e5, fur);
  check(`${label} · furnace under a 4-ton coil: every tier's blower carries the coil the engine's pick carries`, !!c5 && ((c5.item.maxTons ?? 99) < 4 || t5.every((t) => (t.candidate.item.maxTons ?? 99) >= 4)), `${c5?.item.model} max ${c5?.item.maxTons} → ${t5.map((t) => `${t.tier} max ${t.candidate.item.maxTons}`).join(" | ")}`);

  // 6 · Priced: the engine's own tier is the engine's pick at the engine's price order.
  const p1 = tiersFor(e1, gas, DEFAULT_RATE_CARD, catalog, { job: "replace-system" }, (id) => runEngine(gas, { catalog, job: "replace-system", pick: id }));
  check(`${label} · priced tiers rise Good → Better → Best`, p1.every((t, i) => i === 0 || t.subtotal > p1[i - 1].subtotal), p1.map((t) => `${t.tier} $${t.subtotal}`).join(" | "));
}

// 7 · A size the premium lines skip (variable-speed units come in whole tons): Best is the nearest size the engine
//     passed, never one it marked down for the house, and the estimate does not OPEN on another size.
{
  const MARK = /ducts as measured carry|that kept up on the hottest days/;
  let half = 0;
  for (let sqft = 1400; sqft <= 3200; sqft += 100) {
    const m = house("TX", "Travis", {}, sqft);
    const e = runEngine(m, { catalog: US_CATALOG, job: "replace-system" });
    const c = e.selection.chosen;
    if (!c || tonsOf(c.item) % 1 === 0) continue;
    half++;
    const t = tierPicks(e, m);
    const b = betterBase(e, m);
    const fine = t.every((x) => !x.candidate.disqualified && Math.abs(tonsOf(x.candidate.item) - tonsOf(c.item)) <= 0.5 && (c.reasons.some((r) => MARK.test(r)) || !x.candidate.reasons.some((r) => MARK.test(r)))) && (!b || tonsOf(b.item) === tonsOf(c.item));
    if (!fine) check(`US catalog · ${sqft} sq ft, a ${tonsOf(c.item)}-ton pick: tiers within half a ton, none marked down for the house, opens on the same size`, false, `${names(t)} · opens on ${b?.item.model ?? "the engine's pick"}`);
  }
  check("US catalog · half-ton picks: the cases exist and every one holds", half > 0, `${half} half-ton picks`);
}

// 8 · A furnace under a 3.5-ton coil in a mild place: the engine goes over Manual S's 140% for the blower, every
//     tier is a cabinet that carries the coil too, and choosing one is not "a rule broken by hand".
{
  const tx = house("TX", "Collin", { existing: { kind: "split-ac-furnace", tons: 3.5, fuel: "gas" } }, 2000);
  const e = runEngine(tx, { catalog: STARTER_CATALOG, job: "replace-furnace" });
  const c = e.selection.chosen;
  const t = tierPicks(e, tx);
  check("furnace under a 3.5-ton coil: the engine's pick carries the coil, over 140%", !!c && (c.item.maxTons ?? 0) >= 3.5 && (c.outputRatio ?? 0) > 1.4, `${c?.item.model} max ${c?.item.maxTons} at ${c?.outputRatio}`);
  check("…Good, Better and Best are all cabinets whose blower carries it (were 40k cabinets that do not)", t.length === 3 && t.every((x) => (x.candidate.item.maxTons ?? 0) >= 3.5), t.map((x) => `${x.tier} ${x.candidate.item.model} max ${x.candidate.item.maxTons}`).join(" | "));
  const mid = t.find((x) => x.tier === "mid");
  const r = mid ? runEngine(tx, { catalog: STARTER_CATALOG, job: "replace-furnace", pick: mid.candidate.item.id }) : null;
  check("…choosing Better is the engine's own compromise: no 'chosen by hand' fix, and the furnace-fit note says why", !!r && r.selection.chosen?.item.id === mid?.candidate.item.id && !r.checks.some((x) => x.title === "Unit chosen by hand") && r.checks.some((x) => x.title === "Furnace fit" && x.status === "verify"), r?.checks.filter((x) => x.status !== "pass").map((x) => `${x.status} ${x.title}`).join(" | "));
  const small = e.selection.candidates.find((x) => x.item.kind === "furnace" && (x.item.maxTons ?? 0) < 3.5 && !x.disqualified);
  const rs = small ? runEngine(tx, { catalog: STARTER_CATALOG, job: "replace-furnace", pick: small.item.id }) : null;
  check("…a cabinet that cannot carry the coil, chosen by hand, is still flagged to fix", !small || (!!rs && rs.checks.some((x) => x.status === "fix" && /blower/i.test(x.title))), rs?.checks.filter((x) => x.status === "fix").map((x) => x.title).join(" | "));
  const far = e.selection.candidates.find((x) => x.item.kind === "furnace" && /140%/.test(x.disqualified ?? "") && (x.outputRatio ?? 0) > (c?.outputRatio ?? 0) + 0.6);
  const rf = far ? runEngine(house("TX", "Collin", { existing: { kind: "furnace-only", fuel: "gas" } }, 2000), { catalog: STARTER_CATALOG, job: "replace-furnace", pick: far.item.id }) : null;
  check("…and on a house with no coil to carry, a furnace over 140% chosen by hand still says it breaks the rule", !far || (!!rf && rf.checks.some((x) => x.title === "Unit chosen by hand" && x.status === "fix")), rf?.checks.filter((x) => x.status === "fix").map((x) => x.title).join(" | "));
}

// 9 · Nothing fits, nothing picked: no tiers, nothing to open on.
const none = house("TX", "Travis");
const e9 = runEngine(none, { catalog: [], job: "replace-system" });
check("an empty catalog: no tiers and no base unit", tierPicks(e9, none).length === 0 && betterBase(e9, none) === null);

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
