// Synthetic check of the installation closeout's rules — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-closeout.check.ts
// A replacement job is closed out with the new unit's serial and install day, its warranty dates when known, the
// unit it replaced, and the checks ticked (lib/hvac/closeout). The form and the action read these same rules. A
// repair and duct work have no closeout. What was proposed is kept apart from what went in.
import { CLOSEOUT_CHECKS, carriedSpecs, closeoutProblems, fileKindFor, isInstallJob, parseCloseout, proposedUnit, realDay, requiredChecks, sameModel, swapNote, type CloseoutInput } from "../../../src/lib/hvac/closeout";
import { JOBS } from "../../../src/lib/hvac/jobs";
import { equipmentLine, warrantyLine } from "../../../src/lib/equipment";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};

const TODAY = "2026-12-10";
const good = (over: Partial<CloseoutInput> = {}): CloseoutInput => ({
  kind: "split-heat-pump", brand: "Goodman", model: "GLZS4BA3610", serial: "2411XK7781", indoorSerial: "2410AH5520", tons: 3, refrigerant: "R-32",
  installedOn: "2026-12-10", warrantyPartsUntil: "2036-12-10", warrantyLaborUntil: "2027-12-10", replacedUnitId: "unit_old",
  checks: ["startup", "removed", "warranty", "walkthrough"], staticInWc: 0.48, tempSplitF: 19, note: null, ...over,
});
const problems = (over: Partial<CloseoutInput> = {}) => closeoutProblems(good(over), TODAY);

// ── which jobs have a closeout ──
ok("the seven jobs that put equipment in have a closeout", ["replace-system", "replace-outdoor", "replace-furnace", "add-ac", "heat-pump-conversion", "ductless", "water-heater"].every(isInstallJob));
ok("a repair and duct work do not", !isInstallJob("service") && !isInstallJob("ducts"));
ok("every job kind is one or the other, and an unknown one has none", JOBS.every((j) => typeof isInstallJob(j.id) === "boolean") && !isInstallJob("something-else") && !isInstallJob(null));

// ── a complete closeout passes ──
ok("a complete closeout has nothing against it", problems().length === 0, problems().join(" | "));
ok("…the warranty dates and the readings may be left out", closeoutProblems(good({ warrantyPartsUntil: null, warrantyLaborUntil: "", staticInWc: null, tempSplitF: undefined, indoorSerial: null }), TODAY).length === 0);
ok("…a brand may be left out when the model is there", problems({ brand: "" }).length === 0);

// ── what must be there ──
ok("no serial: asked for the serial from the plate", problems({ serial: " " }).join() === "Type the serial number from the new unit's plate.");
ok("…two characters are not a serial", problems({ serial: "A1" }).length === 1);
ok("no model: asked for the model", problems({ model: "" }).join() === "Type the model that was installed.");
ok("no brand and no model: asked for both", problems({ model: "", brand: " " }).join() === "Type the brand and model that were installed.");
ok("no install day: asked to pick it", problems({ installedOn: "" }).some((p) => /Pick the day it was installed/.test(p)));
ok("an install day that is not a day is not taken", problems({ installedOn: "2026-02-30" }).some((p) => /Pick the day/.test(p)) && realDay("2026-02-30") === null && realDay("2026-02-28") === "2026-02-28");
ok("tomorrow is refused", problems({ installedOn: "2026-12-11" }).join() === "The install day cannot be after today.");
ok("…today and yesterday are fine", problems({ installedOn: "2026-12-10" }).length === 0 && problems({ installedOn: "2026-12-09", warrantyLaborUntil: "2027-12-09" }).length === 0);
ok("a year typed wrong is caught", problems({ installedOn: "1926-12-10", warrantyPartsUntil: null, warrantyLaborUntil: null }).some((p) => /too far back/.test(p)));

// ── the warranty ──
ok("a warranty that ends before the install is refused, by name", problems({ warrantyPartsUntil: "2026-12-01" }).join() === "The parts warranty cannot end before the install day." && problems({ warrantyLaborUntil: "2025-01-01" }).join() === "The labor warranty cannot end before the install day.");
ok("a warranty date that is not a day is said", problems({ warrantyPartsUntil: "next year" }).join() === "The parts warranty date is not a real day.");

// ── the checks ──
ok("four checks when a unit was taken out, three when none was", requiredChecks(true).join() === "startup,removed,warranty,walkthrough" && requiredChecks(false).join() === "startup,warranty,walkthrough");
ok("a check left open stops the closeout and names it", problems({ checks: ["startup", "removed", "warranty"] }).length === 1 && /the last check still open: customer walked through the new system/.test(problems({ checks: ["startup", "removed", "warranty"] })[0]), problems({ checks: ["startup", "removed", "warranty"] })[0]);
ok("…several open are counted", /the 3 checks still open/.test(problems({ checks: ["startup"] })[0]), problems({ checks: ["startup"] })[0]);
ok("nothing taken out: 'hauled off' is not asked for", problems({ replacedUnitId: null, checks: ["startup", "warranty", "walkthrough"] }).length === 0);
ok("…but it is when a unit was", problems({ replacedUnitId: "unit_old", checks: ["startup", "warranty", "walkthrough"] }).length === 1);
ok("every check has words a technician can read", CLOSEOUT_CHECKS.every((c) => c.label.length > 12));

// ── the readings ──
ok("a static pressure off the gauge's range is refused", problems({ staticInWc: 4.8 }).join() === "Static pressure is between 0 and 3 in. w.c." && problems({ staticInWc: 0 }).length === 0);
ok("a temperature split off the range is refused", problems({ tempSplitF: 190 }).join() === "The temperature split is between 0 and 80 °F.");
ok("a size off the range is refused", problems({ tons: 0 }).length === 1 && problems({ tons: 400 }).length === 1 && problems({ tons: null }).length === 0);
ok("several problems are all said, not just the first", problems({ serial: "", installedOn: "", checks: [] }).length === 3);

// ── the year on the plate ──
ok("a year made is optional", problems({ yearMade: null }).length === 0 && problems({ yearMade: undefined }).length === 0 && problems({ yearMade: 2026 }).length === 0 && problems({ yearMade: 2025 }).length === 0);
ok("…not after the install year", problems({ yearMade: 2027 }).join() === "The year made cannot be after the install year.", problems({ yearMade: 2027 }).join());
ok("…and four digits that can be a unit's year", problems({ yearMade: 1975 }).join() === "Check the year made: four digits, as on the plate." && problems({ yearMade: 20266 }).length === 1 && problems({ yearMade: 2025.5 }).length === 1, problems({ yearMade: 1975 }).join());

// ── which size is written on the new unit ──
{
  const proposed = { kind: "split-heat-pump", brand: "Goodman", model: "GLZS4BA3610", tons: 3, refrigerant: "R-32" };
  ok("the same model, however it is typed", sameModel("GLZS4BA3610", "glzs4ba-3610") && sameModel(" GLZS4BA 3610 ", "GLZS4BA3610") && !sameModel("GLZS4BA3610", "GLZS4BA4810"));
  ok("…and nothing is never a match", !sameModel("", "") && !sameModel(null, "GLZS4BA3610") && !sameModel(" - ", "-") && !sameModel("GLZS4BA3610", undefined));
  ok("the proposed model went in: its size and refrigerant are written", JSON.stringify(carriedSpecs("glzs4ba-3610", proposed, null)) === JSON.stringify({ tons: 3, refrigerant: "R-32" }));
  ok("another model went in and no plate was read: the size is not guessed", JSON.stringify(carriedSpecs("GLZS4BA4810", proposed, null)) === JSON.stringify({ tons: null, refrigerant: null }));
  ok("another model, read off its plate: the plate's size is written", JSON.stringify(carriedSpecs("GLZS4BA4810", proposed, { model: "GLZS4BA4810", tons: 4, refrigerant: "R-32" })) === JSON.stringify({ tons: 4, refrigerant: "R-32" }));
  ok("the model retyped after the plate was read: the plate's size no longer holds", JSON.stringify(carriedSpecs("GLZS4BA6010", proposed, { model: "GLZS4BA4810", tons: 4, refrigerant: "R-32" })) === JSON.stringify({ tons: null, refrigerant: null }));
  ok("a plate that printed no size leaves the proposal's, for the proposed model", JSON.stringify(carriedSpecs("GLZS4BA3610", proposed, { model: "GLZS4BA3610", tons: null, refrigerant: null })) === JSON.stringify({ tons: 3, refrigerant: "R-32" }));
  ok("nothing proposed and nothing read: nothing written", JSON.stringify(carriedSpecs("GLZS4BA3610", null, null)) === JSON.stringify({ tons: null, refrigerant: null }) && JSON.stringify(carriedSpecs("", proposed, null)) === JSON.stringify({ tons: null, refrigerant: null }));
}

// ── what was proposed ──
{
  const engine = { selection: { chosen: { item: { id: "x", kind: "heat-pump", brand: "Goodman", model: "GLZS4BA3610", tons: 3, refrigerant: "R-32" } } } };
  const p = proposedUnit(engine, "replace-system");
  ok("the estimate's chosen unit is read as the file names a system", p?.kind === "split-heat-pump" && p.brand === "Goodman" && p.model === "GLZS4BA3610" && p.tons === 3 && p.refrigerant === "R-32", JSON.stringify(p));
  ok("an estimate that chose nothing proposes nothing", proposedUnit({ selection: { chosen: null } }, "replace-system") === null && proposedUnit(null, "replace-system") === null && proposedUnit({}, "water-heater") === null);
  ok("a catalog kind becomes the file's kind", fileKindFor("air-conditioner", "replace-system") === "split-ac-furnace" && fileKindFor("furnace", "replace-furnace") === "furnace-only" && fileKindFor("package", "replace-system") === "package-unit" && fileKindFor("ductless", "ductless") === "ductless" && fileKindFor("water-heater", "water-heater") === "water-heater");
  ok("…and with no item, the job says the kind", fileKindFor(null, "water-heater") === "water-heater" && fileKindFor(undefined, "heat-pump-conversion") === "split-heat-pump" && fileKindFor(null, "replace-furnace") === "furnace-only" && fileKindFor(null, "replace-system") === "split-ac-furnace");
  ok("the proposed model went in: nothing to say", swapNote(p, { brand: "Goodman", model: "GLZS4BA3610" }) === null && swapNote(p, { brand: "goodman", model: "glzs4ba-3610" }) === null && swapNote(p, { brand: "", model: "GLZS4BA3610" }) === null);
  ok("another model went in: said once, plainly", swapNote(p, { brand: "Goodman", model: "GLZS4BA4810" }) === "The proposal named Goodman GLZS4BA3610; Goodman GLZS4BA4810 went in.", String(swapNote(p, { brand: "Goodman", model: "GLZS4BA4810" })));
  ok("…another brand too", /Trane 4TWR6036 went in/.test(swapNote(p, { brand: "Trane", model: "4TWR6036" }) ?? ""));
  ok("nothing proposed: nothing to compare", swapNote(null, { brand: "Trane", model: "4TWR6036" }) === null);
}

// ── a saved closeout reads back ──
{
  const saved = JSON.stringify({ ...good(), closedAt: "2026-12-10T21:15:00.000Z", closedBy: "Alex Morgan", unitId: "unit_new", replaced: "AC + gas furnace · Trane 4TTR6036 · serial 1234ABC", proposed: "Goodman GLZS4BA3610" });
  const c = parseCloseout(saved);
  ok("it reads back whole", c?.serial === "2411XK7781" && c.indoorSerial === "2410AH5520" && c.installedOn === "2026-12-10" && c.unitId === "unit_new" && c.replacedUnitId === "unit_old" && c.closedBy === "Alex Morgan" && c.checks.length === 4 && c.staticInWc === 0.48 && c.proposed === "Goodman GLZS4BA3610", JSON.stringify(c));
  ok("a save with no word on a swap reads as no swap", c?.swapped === false);
  ok("a year made is kept when it is a number, dropped when it is not", c?.yearMade === null && parseCloseout(JSON.stringify({ ...JSON.parse(saved), yearMade: 2026 }))?.yearMade === 2026 && parseCloseout(JSON.stringify({ ...JSON.parse(saved), yearMade: "2026" }))?.yearMade === null);
  ok("a swap made on site is kept on the save", parseCloseout(JSON.stringify({ ...JSON.parse(saved), swapped: true }))?.swapped === true && parseCloseout(JSON.stringify({ ...JSON.parse(saved), swapped: "yes" }))?.swapped === false);
  ok("nothing saved, or something unreadable, is no closeout", parseCloseout(null) === null && parseCloseout("") === null && parseCloseout("{not json") === null && parseCloseout(JSON.stringify({ brand: "x" })) === null);
}

// ── the new unit on the customer's file ──
{
  const now = new Date("2026-12-10T18:00:00.000Z");
  const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
  const unit = { kind: "split-heat-pump", brand: "Goodman", model: "GLZS4BA3610", tons: 3, refrigerant: "R-32", installedAt: at("2026-12-10") };
  ok("a unit put in this month reads by its install month, not as '0 years old'", equipmentLine(unit, now) === "Heat pump + air handler · Goodman GLZS4BA3610 · 3 ton · R-32 · installed Dec 2026", equipmentLine(unit, now));
  ok("…a year on it reads by its age", /· 1 year old$/.test(equipmentLine(unit, new Date("2027-12-20T18:00:00.000Z"))) && /· 4 years old$/.test(equipmentLine(unit, new Date("2031-01-05T18:00:00.000Z"))), equipmentLine(unit, new Date("2027-12-20T18:00:00.000Z")));
  ok("…and a year made still wins over the install day", equipmentLine({ ...unit, yearMade: 2025 }, now).endsWith("2025 (1 year)"), equipmentLine({ ...unit, yearMade: 2025 }, now));
  ok("…a unit made this year reads by its year alone, not '(0 years)'", equipmentLine({ ...unit, yearMade: 2026 }, now).endsWith("· R-32 · 2026"), equipmentLine({ ...unit, yearMade: 2026 }, now));
  ok("both warranties running are said on one line", warrantyLine({ warrantyPartsUntil: at("2036-12-10"), warrantyLaborUntil: at("2028-12-10") }, now) === "parts until Dec 10, 2036 · labor until Dec 10, 2028", String(warrantyLine({ warrantyPartsUntil: at("2036-12-10"), warrantyLaborUntil: at("2028-12-10") }, now)));
  ok("one that ran out is left off", warrantyLine({ warrantyPartsUntil: at("2036-12-10"), warrantyLaborUntil: at("2026-12-01") }, now) === "parts until Dec 10, 2036");
  ok("a warranty runs through its last day", warrantyLine({ warrantyLaborUntil: at("2026-12-10") }, now) === "labor until Dec 10, 2026" && warrantyLine({ warrantyLaborUntil: at("2026-12-09") }, now) === null);
  ok("no dates, or all run out: nothing to say", warrantyLine({}, now) === null && warrantyLine({ warrantyPartsUntil: null, warrantyLaborUntil: at("2020-01-01") }, now) === null);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
