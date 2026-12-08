// THE ROOF'S MATERIAL, READ OFF ITS OWN PHOTO (2026-11-27 — owner: "check if roof reports are offering roof type
// materials based on what uses per state most popular, or if its tile roof then suggest tile material or make smart").
// EagleView's property data names what most roofs are covered with; when it does not (a Google measurement carries no
// material; an EagleView one can say "unknown"), every report started on shingles, a tile roof included. Now the
// report's own cover photo (./picture) is shown to the AI once, and it names what it sees. lib/roofReport/server asks
// and keeps the answer; this file is the question and the reading of the answer — pure, no fetch.
//
// Only a sure answer is used. "Not sure", a flat membrane on a sloped roof, or anything not on the list says nothing,
// and the report goes on as before. What it says is printed as read off the photo — "check it on site".

/** What the AI may answer, and the words the report and the estimator use for each (lib/roofPackage/catalog
 *  familyOfMaterial and systemIdForMaterial read these words). */
export const PHOTO_MATERIALS = {
  asphalt_shingle: "Asphalt shingle",
  clay_tile: "Clay tile",
  concrete_tile: "Concrete tile",
  tile: "Tile",
  standing_seam_metal: "Standing-seam metal",
  metal_panel: "Metal panel",
  stone_coated_steel: "Stone-coated steel",
  metal_shingle: "Metal shingle",
  wood_shake: "Wood shake",
  slate: "Slate",
} as const;
export type PhotoMaterialId = keyof typeof PHOTO_MATERIALS;

/** The answers the model may also give that say nothing here. */
const SAYS_NOTHING = ["flat_membrane", "unknown"] as const;

export const PHOTO_MATERIAL_SYSTEM = [
  "You are a roofing estimator looking at one aerial photo of a house, taken from above. Name what the roof of the house in the middle of the photo is covered with.",
  'Answer with JSON only: {"material": "<one id>", "sure": "yes" | "no"}.',
  `The ids: ${[...Object.keys(PHOTO_MATERIALS), ...SAYS_NOTHING].join(", ")}.`,
  "How each one looks from above:",
  "- asphalt_shingle: a fine, even, sandpaper-like texture in thin overlapping rows; most US houses.",
  "- clay_tile: rows of rounded barrel or S-shaped tiles, usually terracotta red or orange, a strong ribbed pattern.",
  "- concrete_tile: rows of thick tiles, flat or S-shaped, often grey, brown, tan or muted red; coarser than shingles.",
  "- tile: clearly tile, but you cannot tell clay from concrete.",
  "- standing_seam_metal: long, straight, evenly spaced raised seams running from the ridge down to the eave; smooth panels between them.",
  "- metal_panel: ribbed or corrugated metal sheets with closely spaced ribs.",
  "- stone_coated_steel: metal pressed into a tile or shake shape with a granular coat; looks like tile in regular panels.",
  "- metal_shingle: small interlocking metal shingles in regular rows.",
  "- wood_shake: wood shakes or shingles, irregular rough rows, grey or brown.",
  "- slate: flat stone pieces in neat rows, dark grey, blue-grey or green-grey.",
  "- flat_membrane: a flat roof with a membrane, gravel or coating.",
  "- unknown: the roof is hidden (trees, shadow, blur, too small) or no one covering is most of it.",
  'Say "sure": "yes" only when the texture and pattern leave no real doubt. If you are guessing, say "no".',
].join("\n");

export const PHOTO_MATERIAL_USER = "What is this roof covered with?";

/** The word the report uses for the model's answer — null unless the answer is one on the list and sure. */
export function photoMaterialWord(answer: unknown): string | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as { material?: unknown; sure?: unknown };
  const id = typeof a.material === "string" ? a.material.trim().toLowerCase() : "";
  const sure = a.sure === true || (typeof a.sure === "string" && a.sure.trim().toLowerCase() === "yes");
  if (!sure || !(id in PHOTO_MATERIALS)) return null;
  return PHOTO_MATERIALS[id as PhotoMaterialId];
}

/** The SyncState row that keeps a roof's read, so it is paid once a roof. */
export const photoMaterialKey = (measurementId: string) => `roofMaterialRead:${measurementId}`;

/** What the row keeps: the answer as given (so a "not sure" is kept too, and not asked again) and when. */
export interface PhotoMaterialSaved {
  answer: unknown;
  at: string;
}

export function savedPhotoMaterial(cursor: string | null | undefined): PhotoMaterialSaved | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(cursor) as Partial<PhotoMaterialSaved>;
    return v && typeof v === "object" && typeof v.at === "string" && "answer" in v ? { answer: v.answer, at: v.at } : null;
  } catch {
    return null;
  }
}
