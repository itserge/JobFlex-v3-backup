// The roof's material read off its photo (lib/roofReport/photoMaterialRead, 2026-11-27 — owner: "if its tile roof then
// suggest tile material or make smart"). When EagleView does not say what the roof is, the AI names it from the
// report's cover photo. Only a sure answer on the list is used, and every word it gives lands on the system the
// estimator would price. Plain answers in, no AI call.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-photo-material.check.ts
import { familyOfMaterial, systemIdForMaterial } from "../../../src/lib/roofPackage/catalog";
import { PHOTO_MATERIALS, PHOTO_MATERIAL_SYSTEM, photoMaterialKey, photoMaterialWord, savedPhotoMaterial } from "../../../src/lib/roofReport/photoMaterialRead";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};

// 1. what is used, and what says nothing
check("a sure clay tile is \"Clay tile\"", photoMaterialWord({ material: "clay_tile", sure: "yes" }) === "Clay tile");
check("…sure may come as true, and the id in capitals", photoMaterialWord({ material: "CONCRETE_TILE", sure: true }) === "Concrete tile");
check("a guess says nothing", photoMaterialWord({ material: "clay_tile", sure: "no" }) === null && photoMaterialWord({ material: "clay_tile" }) === null);
check("unknown and a flat membrane say nothing (a sloped roof is never priced as a membrane from a photo)", photoMaterialWord({ material: "unknown", sure: "yes" }) === null && photoMaterialWord({ material: "flat_membrane", sure: "yes" }) === null);
check("an answer off the list, or no answer, says nothing", photoMaterialWord({ material: "thatch", sure: "yes" }) === null && photoMaterialWord(null) === null && photoMaterialWord("clay_tile") === null && photoMaterialWord({}) === null);

// 2. every word lands where the estimator would price it
const want: Record<string, { family: string; system: string | null }> = {
  asphalt_shingle: { family: "asphalt", system: null },
  clay_tile: { family: "tile", system: "clay_tile" },
  concrete_tile: { family: "tile", system: "concrete_tile" },
  tile: { family: "tile", system: null },
  standing_seam_metal: { family: "metal", system: "standing_seam" },
  metal_panel: { family: "metal", system: "metal_panel" },
  stone_coated_steel: { family: "metal", system: "stone_coated_steel" },
  metal_shingle: { family: "metal", system: "metal_shingle" },
  wood_shake: { family: "shake", system: null },
  slate: { family: "slate", system: null },
};
for (const [id, word] of Object.entries(PHOTO_MATERIALS)) {
  const w = want[id];
  check(`"${word}" is the ${w?.family} family${w?.system ? `, system ${w.system}` : ""}`, !!w && familyOfMaterial(word) === w.family && systemIdForMaterial(word) === w.system, [familyOfMaterial(word), systemIdForMaterial(word)]);
}
check("the question lists every id it may answer, and the two that say nothing", Object.keys(PHOTO_MATERIALS).every((id) => PHOTO_MATERIAL_SYSTEM.includes(`- ${id}:`)) && PHOTO_MATERIAL_SYSTEM.includes("- unknown:") && PHOTO_MATERIAL_SYSTEM.includes("- flat_membrane:"));

// 3. the kept answer: paid once a roof
check("one row a roof, by the measurement", photoMaterialKey("cm0abc") === "roofMaterialRead:cm0abc");
const kept = savedPhotoMaterial(JSON.stringify({ answer: { material: "tile", sure: "no" }, at: "2026-11-27T20:00:00.000Z" }));
check("a kept \"not sure\" is read back as kept (so it is not asked again) and still says nothing", !!kept && photoMaterialWord(kept.answer) === null);
check("a broken row reads as nothing kept", savedPhotoMaterial("{oops") === null && savedPhotoMaterial("") === null && savedPhotoMaterial(JSON.stringify({ answer: 1 })) === null);

if (bad) { console.log(`\n${bad} failed`); process.exit(1); }
console.log("\nall passed");
