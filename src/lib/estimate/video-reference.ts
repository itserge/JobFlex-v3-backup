// VIDEO ESTIMATOR — THE THINGS OF KNOWN SIZE A PICTURE IS MEASURED AGAINST (2026-11-21). Pure.
//
// Owner, 2026-11-21: "it measuring the sizes … it takes the standard item that it see and measures, or door, or
// hood, or anything". A still has no scale of its own; a size read off it is only as good as the thing of known
// size standing in the same picture. This is the list of those things — the sizes a US house is built to — in ONE
// place: the reader's instructions are written from it (lib/estimate/video-prompt), the reading's own check reads
// it (video-schema settleReading), and the screens name the reference a size was taken against.
//
// Every figure is a US building standard or the size the trade stocks. Where a thing comes in two or three sizes
// the range is given, and the reader is told to use such a thing only for a rough check.

export type ReferenceGroup = "openings" | "kitchen" | "bath" | "inside" | "outside" | "site";

export type ReferenceSize = {
  group: ReferenceGroup;
  /** What it is, as the reader should name it in a measurement's `basis`. */
  name: string;
  /** Its size, in the trade's own words. */
  size: string;
  /** One size the country over: good to measure by. False = comes in a few sizes, a rough check only. */
  fixed: boolean;
};

export const REFERENCE_SIZES: ReadonlyArray<ReferenceSize> = [
  // Doors and openings
  { group: "openings", name: "entry door", size: "80 in tall, 36 in wide", fixed: true },
  { group: "openings", name: "interior door", size: "80 in tall, 28–32 in wide (30 most often)", fixed: true },
  { group: "openings", name: "door knob or lever", size: "centred 36 in off the floor", fixed: true },
  { group: "openings", name: "sliding patio door", size: "80 in tall, 72 in wide (two panels)", fixed: false },
  { group: "openings", name: "garage door", size: "7 ft tall; 8–9 ft wide single, 16 ft double", fixed: false },
  { group: "openings", name: "door casing", size: "2¼ in wide", fixed: false },
  // Kitchen
  { group: "kitchen", name: "base cabinet", size: "34½ in tall, 24 in deep", fixed: true },
  { group: "kitchen", name: "countertop", size: "36 in off the floor, 25½ in deep", fixed: true },
  { group: "kitchen", name: "wall cabinet", size: "12 in deep, 18 in above the countertop; 30, 36 or 42 in tall", fixed: false },
  { group: "kitchen", name: "range or stove", size: "30 in wide, cooktop 36 in off the floor", fixed: true },
  { group: "kitchen", name: "range hood", size: "30 in wide over a 30 in range (36 in over a 36 in one)", fixed: true },
  { group: "kitchen", name: "over-the-range microwave", size: "30 in wide", fixed: true },
  { group: "kitchen", name: "dishwasher", size: "24 in wide", fixed: true },
  { group: "kitchen", name: "refrigerator", size: "30–36 in wide, about 70 in tall", fixed: false },
  // Bath
  { group: "bath", name: "bathtub", size: "60 in long, 30–32 in wide", fixed: true },
  { group: "bath", name: "toilet", size: "about 30 in to the top of the tank, seat 15–17 in high", fixed: false },
  { group: "bath", name: "vanity", size: "32–36 in tall, 21 in deep", fixed: false },
  // Inside the house
  { group: "inside", name: "ceiling", size: "8 ft (96 in) in most houses, 9 ft in newer ones", fixed: false },
  { group: "inside", name: "drywall or plywood sheet", size: "4 ft × 8 ft", fixed: true },
  { group: "inside", name: "studs and joists", size: "16 in on centre", fixed: true },
  { group: "inside", name: "outlet", size: "centred 12–18 in off the floor", fixed: false },
  { group: "inside", name: "light switch", size: "centred 48 in off the floor", fixed: true },
  { group: "inside", name: "outlet or switch cover plate", size: "2¾ in wide, 4½ in tall", fixed: true },
  { group: "inside", name: "stair", size: "riser 7–7¾ in, tread 10–11 in", fixed: false },
  { group: "inside", name: "baseboard", size: "3¼–5¼ in tall", fixed: false },
  { group: "inside", name: "floor tile", size: "12 × 12 or 12 × 24 in; subway wall tile 3 × 6 in", fixed: false },
  { group: "inside", name: "hardwood strip", size: "2¼ in wide (plank 5 in; vinyl plank 7 × 48 in)", fixed: false },
  // Outside the house
  { group: "outside", name: "brick", size: "8 in long; three courses rise 8 in", fixed: true },
  { group: "outside", name: "concrete block", size: "8 in tall, 16 in long", fixed: true },
  { group: "outside", name: "lap siding", size: "4–8 in to the weather (vinyl double-4 is 4 in a lap)", fixed: false },
  { group: "outside", name: "shingle course", size: "5–5⅝ in to the weather; a 3-tab shingle is 36 in long", fixed: false },
  { group: "outside", name: "gutter and downspout", size: "5 in K-style gutter, 2 × 3 in downspout", fixed: false },
  { group: "outside", name: "deck board", size: "5½ in wide", fixed: true },
  { group: "outside", name: "framing lumber", size: "a 2×4 is 1½ × 3½ in, a 4×4 post 3½ in, a 6×6 post 5½ in", fixed: true },
  { group: "outside", name: "fence picket", size: "5½ in wide (3½ in on a narrow-picket fence)", fixed: false },
  { group: "outside", name: "fence bay", size: "posts 8 ft on centre (6 ft on some); a privacy fence is 6 ft tall", fixed: false },
  // On the site
  { group: "site", name: "car", size: "about 15 ft long, 4½–5 ft tall (a full-size pickup about 19 ft)", fixed: false },
  { group: "site", name: "parking stall", size: "9 ft × 18 ft", fixed: false },
  { group: "site", name: "person", size: "about 5 ft 8 in", fixed: false },
  { group: "site", name: "5-gallon bucket", size: "14½ in tall, 12 in across", fixed: true },
  { group: "site", name: "sheet of letter paper", size: "8½ × 11 in", fixed: true },
  { group: "site", name: "level", size: "2 ft, 4 ft or 6 ft long — its length is printed on it", fixed: false },
];

const GROUP_LABEL: Record<ReferenceGroup, string> = {
  openings: "Doors and openings",
  kitchen: "Kitchen",
  bath: "Bath",
  inside: "Inside the house",
  outside: "Outside the house",
  site: "On the site",
};

/** The list as the reader's instructions carry it: grouped, one clause a thing. */
export const REFERENCE_SIZES_TEXT = (Object.keys(GROUP_LABEL) as ReferenceGroup[])
  .map((g) => `${GROUP_LABEL[g]} — ${REFERENCE_SIZES.filter((r) => r.group === g).map((r) => `${r.name}: ${r.size}`).join("; ")}`)
  .join(". ");

/** The list's own names as whole words ("car" is not in "carpet"), the longest first, so "range hood" is not
 *  read as the range under it. */
const asPattern = (name: string) => name.replace(/[^a-z0-9 ]/g, (ch) => `\\${ch}`);
const BY_NAME = [...REFERENCE_SIZES]
  .sort((x, y) => y.name.length - x.name.length)
  .map((ref) => ({ ref, re: new RegExp(`(?:^|[^a-z0-9])${asPattern(ref.name)}s?(?:$|[^a-z0-9])`) }));
/** Other words a reader uses for the same things — the particular before the general. */
const ALIASES: Array<[RegExp, string]> = [
  [/\b(cover ?plate|wall ?plate|face ?plate)\b/, "outlet or switch cover plate"],
  [/\b(front|exterior|entry|entrance) door\b/, "entry door"],
  [/\b(patio|sliding|slider) door\b/, "sliding patio door"],
  [/\b(door ?knob|lever|door handle)\b/, "door knob or lever"],
  [/\bcasing\b/, "door casing"],
  [/\b(upper cabinets?|uppers|wall cabinets)\b/, "wall cabinet"],
  [/\b(cabinets?|base cabs?)\b/, "base cabinet"],
  [/\b(counter|counters|counter ?tops)\b/, "countertop"],
  [/\bhood\b/, "range hood"],
  [/\bmicrowave\b/, "over-the-range microwave"],
  [/\b(stove|range|cooktop|oven)\b/, "range or stove"],
  [/\b(fridge|refrigerator)\b/, "refrigerator"],
  [/\btub\b/, "bathtub"],
  [/\b(sheet ?rock|drywall|plywood|osb)\b/, "drywall or plywood sheet"],
  [/\b(stud|studs|joist|joists)\b/, "studs and joists"],
  [/\b(receptacles?|outlets)\b/, "outlet"],
  [/\b(switch|switches)\b/, "light switch"],
  [/\b(risers?|treads?|stairs|steps?)\b/, "stair"],
  [/\b(bricks|brick course|courses of brick)\b/, "brick"],
  [/\b(cmu|cinder ?blocks?|blocks?)\b/, "concrete block"],
  [/\b(siding|clapboards?)\b/, "lap siding"],
  [/\bshingles?\b/, "shingle course"],
  [/\b(gutters?|downspouts?)\b/, "gutter and downspout"],
  [/\b(deck boards|decking)\b/, "deck board"],
  [/\b(2 ?[x×] ?4|4 ?[x×] ?4|6 ?[x×] ?6|posts?)\b/, "framing lumber"],
  [/\bpickets?\b/, "fence picket"],
  [/\b(fence panel|panels|post spacing)\b/, "fence bay"],
  [/\b(truck|pickup|vehicle|suv|sedan|van)\b/, "car"],
  [/\b(man|woman|worker|contractor|homeowner|people)\b/, "person"],
  [/\bbucket\b/, "5-gallon bucket"],
  [/\b(doors?|doorway)\b/, "interior door"],
];

/** Read straight off a measuring tool in the picture — better than any reference. */
const MEASURING_TOOL = /\b(tape|tape measure|measuring tape|laser|ruler|yard ?stick|story pole|measuring wheel)\b/i;

/**
 * What a measurement's `basis` says it was taken against: "tool" for a tape or laser in the picture, the list's
 * own entry for a thing of known size, null when it names nothing this list knows.
 */
export function referenceIn(basis: string | null | undefined): ReferenceSize | "tool" | null {
  const text = (basis ?? "").toLowerCase();
  if (!text.trim()) return null;
  if (MEASURING_TOOL.test(text)) return "tool";
  const direct = BY_NAME.find((n) => n.re.test(text));
  if (direct) return direct.ref;
  for (const [re, name] of ALIASES) {
    if (re.test(text)) return REFERENCE_SIZES.find((r) => r.name === name) ?? null;
  }
  return null;
}
