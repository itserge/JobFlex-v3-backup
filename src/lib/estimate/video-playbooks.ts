// VIDEO ESTIMATOR — WHAT A KIND OF JOB INCLUDES BEFORE THE FINISH (2026-11-21). Pure.
//
// Owner, 2026-11-21: "it can do any job basically. From remodeling, replacement, rebuilding, painting, millwork,
// and it predicts what needs to be done up front, what that kind of a job includes before the finish."
//
// The reader already walks the job in its head (lib/estimate/video-prompt, the look-ahead). This file is the net
// under it, in code: for the kinds of job a contractor films most, the handful of things that kind of job includes
// EVERY time before the finish coat goes on or the last piece is set — masking and patching before paint, the
// substrate under tile, the demolition and the dust control of a remodel, the shoring and the engineer of a
// rebuild, the disconnect and the haul-off of a replacement.
//
// When a reading names one of these jobs and one of its every-time items is nowhere in it — not in the scope, the
// work, the look-ahead, the procedure or the site notes — the item is added to the look-ahead with a plain
// "standard on this kind of job — not said or shown in the clip", so the estimate carries it and the contractor
// sees exactly why it is there.
//
// RULES THAT KEEP IT FROM PADDING AN ESTIMATE
//   · only the job's own NAME decides its kind (what the reader called it, and its title) — never a word deep in
//     the work list: "paint touch-up" on a window job does not make it a paint job;
//   · roof, fence, deck, siding and gutter jobs are left alone — the pricing engine has a whole procedure for each;
//   · an item is added only when NONE of its own words is anywhere in the reading;
//   · an item that depends on the house (old trim to haul, a floor to pull) is "to confirm", never "included";
//   · at most five are added to one reading.

import type { BehindHandling } from "@/lib/estimate/video-schema";

export type PlaybookItem = {
  /** As it reads in the look-ahead list. */
  item: string;
  /** Any of these words anywhere in the reading and the item is already there. */
  found: RegExp;
  handling: BehindHandling;
};

export type JobPlaybook = {
  id: string;
  /** "an interior paint job" — how the reason names it. */
  label: string;
  /** Tells the kind from the job's own name. */
  match: RegExp;
  /** …unless the name says this. */
  unless?: RegExp;
  /** What that kind of job includes before the finish, every time. */
  always: PlaybookItem[];
};

/** The most a reading is given. */
export const PLAYBOOK_ADD_MAX = 5;

// The particular kinds first: "fire damage rebuild" is a restoration, not a remodel; "tile backsplash" is tile.
export const JOB_PLAYBOOKS: ReadonlyArray<JobPlaybook> = [
  {
    id: "restoration",
    label: "a water or fire damage job",
    match: /\b(water|flood|fire|smoke|mou?ld|storm)[- ]?(damage|damaged|restoration|remediation|mitigation|cleanup|clean-up)\b|\b(restoration|remediation|mitigation)\b/i,
    always: [
      { item: "Mitigation first — moisture readings, drying equipment and dry-out time before anything is closed up", found: /mitigat|dry[- ]?out|dehumid|moisture (read|meter|test)|air mover|drying/i, handling: "verify" },
      { item: "Selective demolition of the damaged materials, bagged and hauled off", found: /demo|tear[- ]?out|remov|haul|dispos|dumpster|cut out/i, handling: "include" },
      { item: "Antimicrobial treatment or stain-and-odour sealer on what stays", found: /antimicrob|mou?ld treat|odou?r|seal(er|ing)? (the )?(stud|fram|stain)|stain[- ]?block|kilz|encapsul/i, handling: "verify" },
      { item: "Protection and containment — floors covered, the area closed off", found: /protect|contain|plastic|zip ?wall|cover(ed|ing)? (the )?floor|dust/i, handling: "include" },
    ],
  },
  {
    id: "rebuild",
    label: "a rebuild or structural job",
    match: /\b(rebuild|re-?build|rebuilding|re-?fram(e|ing)|structural|load[- ]bearing|sister(ing)?|foundation repair|beam (replacement|install)|addition|framing repair|rot repair|subfloor (replacement|rebuild))\b/i,
    unless: /\bengine rebuild\b/i,
    always: [
      { item: "Temporary shoring or bracing while the structure is open", found: /shor(e|ing)|brac(e|ing)|temporary (support|wall|post)|jack/i, handling: "verify" },
      { item: "Engineering and permit — stamped detail, framing and final inspections", found: /engineer|permit|inspect/i, handling: "verify" },
      { item: "Demolition back to sound material, hauled off", found: /demo|tear[- ]?out|remov|haul|dispos|dumpster|cut (out|back)/i, handling: "include" },
      { item: "Connectors and fasteners — hangers, straps, structural screws, anchors", found: /hanger|strap|connector|simpson|structural screw|anchor|hold[- ]?down|fastener|bolt/i, handling: "include" },
      { item: "Closing up after inspection — sheathing or subfloor, insulation, drywall, the finishes disturbed", found: /sheath|insulat|drywall|close[- ]?up|patch|re-?install|put back/i, handling: "verify" },
    ],
  },
  {
    id: "remodel",
    label: "a remodel",
    match: /\b(remodel(ing)?|renovat(e|ion|ing)|gut(ted)?|make-?over|(kitchen|bath|bathroom) (update|refresh))\b/i,
    always: [
      { item: "Protection and dust control — floors and doorways covered, returns sealed", found: /protect|dust|zip ?wall|plastic|cover(ed|ing)? (the )?(floor|door|furniture)|ram ?board|mask/i, handling: "include" },
      { item: "Demolition and haul-off — dumpster or trailer", found: /demo|tear[- ]?out|haul|dumpster|dispos|gut/i, handling: "include" },
      { item: "Utilities made safe before demolition — water shut and capped, circuits off, gas capped", found: /shut ?off|disconnect|cap(ped|ping)?\b|make safe|turn(ed)? off|circuits? off|kill the/i, handling: "include" },
      { item: "Drywall patched, primed and painted after the trades", found: /drywall|sheet ?rock|patch|prime|paint/i, handling: "include" },
      { item: "Final clean and punch list", found: /final clean|clean[- ]?up|cleanup|punch/i, handling: "include" },
    ],
  },
  {
    id: "tile",
    label: "a tile job",
    match: /\b(tile|tiling|backsplash|tiled)\b/i,
    always: [
      { item: "Substrate made ready — backer board or membrane, flat and sound, waterproofed where it gets wet", found: /backer|membrane|substrate|waterproof|cement board|hardie|durock|ditra|kerdi|red ?gard|float|level/i, handling: "include" },
      { item: "Setting materials — thinset matched to the tile, spacers or a levelling system", found: /thin-?set|mortar|mastic|adhesive|spacers?|level(l)?ing (system|clips)/i, handling: "include" },
      { item: "Grout, sealer and caulk at the changes of plane", found: /grout/i, handling: "include" },
      { item: "Edge trim — bullnose or a metal profile where the tile ends", found: /bullnose|schluter|edge (trim|profile)|metal (trim|profile)|pencil|jolly|trim piece/i, handling: "verify" },
    ],
  },
  {
    id: "flooring",
    label: "a flooring job",
    match: /\b(floor(s|ing)?|lvp|lvt|vinyl plank|hardwood|laminate|carpet(ing)?|refinish(ing)? (the )?floors?)\b/i,
    unless: /\b(floor (joist|framing)|subfloor (replacement|rebuild)|epoxy|coating|polish(ed|ing)?|concrete|garage|slab)\b/i,
    always: [
      { item: "Floor prep — cleaned, fastened, flattened or patched before the new floor goes down", found: /floor prep|prep|subfloor|flatten|level(l)?(ing|er)?|underlayment|patch|moisture/i, handling: "allowance" },
      { item: "Transitions and thresholds at the doorways and where the floors meet", found: /transition|threshold|reducer|t-?mou?ld|end ?cap|stair ?nos/i, handling: "include" },
      { item: "Baseboard or shoe moulding — pulled and reset, or new", found: /baseboard|shoe|quarter[- ]?round|base (trim|mou?ld)/i, handling: "verify" },
      { item: "The old floor taken up and hauled off", found: /remov|tear[- ]?(out|up)|pull(ed|ing)? up|demo|haul|dispos|float(ing)? over|over the existing/i, handling: "verify" },
      { item: "Furniture and appliances moved out and set back", found: /furniture|appliance|move(d)? (out|back)|empty room|vacant/i, handling: "verify" },
    ],
  },
  {
    id: "millwork",
    label: "a millwork and trim job",
    match: /\b(millwork|trim|crown|baseboards?|casing|wainscot(ing)?|mou?lding|finish carpentry|built-?ins?|shelving|panell?ing|chair rail|board and batten|shiplap|coffered|mantel|stair (rail|railing|parts)|cabinet(s|ry)? (install|installation))\b/i,
    unless: /\b(roof|siding|exterior|outside|fascia|soffit|gutters?|trees?|hedges?|bush(es)?|shrubs?|lawn|car|vehicle)\b/i,
    always: [
      { item: "Field measure and layout — runs by profile, stud and blocking locations, where joints land", found: /field measure|layout|lay out|measure(d)? (the )?(runs?|walls?|openings?)|blocking|stud (finder|location)/i, handling: "include" },
      { item: "Scribing, coping and mitres fitted to walls that are not straight or square", found: /scrib|cop(e|ed|ing)\b|mit(er|re)|fit(ted|ting)? to (the )?wall/i, handling: "include" },
      { item: "Nail holes filled, joints caulked and sanded ready for finish", found: /fill|caulk|putty|sand/i, handling: "include" },
      { item: "Prime and paint, or stain and clear-coat, the new millwork", found: /prim(e|er|ing)|paint|stain|clear[- ]?coat|lacquer|pre-?finish|finish coat/i, handling: "verify" },
      { item: "The old trim taken off and hauled away, the wall behind patched", found: /remov|tear[- ]?(out|off)|pull(ed|ing)? (off|the old)|demo|haul|dispos|new construction|bare wall/i, handling: "verify" },
    ],
  },
  {
    id: "paint-exterior",
    label: "an exterior paint job",
    match: /\bexterior\b[^.]{0,30}\b(paint|repaint|painting|stain|staining)\b|\b(paint|repaint|painting|stain|staining)\b[^.]{0,30}\b(exterior|outside|house|siding|stucco|fascia|soffit|shutters)\b|\bhouse paint(ing)?\b/i,
    unless: /\b(interior|inside|rooms?|bedrooms?|kitchen|bath(room)?|walls and ceilings|ceilings?|cabinets?)\b/i,
    always: [
      { item: "Wash — pressure or soft wash, then dry time", found: /wash|clean(ed|ing)? the (siding|surface|wall|house)/i, handling: "include" },
      { item: "Scrape and sand the loose paint; prime the bare spots", found: /scrap|sand|prim(e|er|ing)/i, handling: "include" },
      { item: "Caulk at the joints, trim and penetrations", found: /caulk|seal(ant|ed|ing)?/i, handling: "include" },
      { item: "Masking — windows, fixtures, roofing and landscaping covered", found: /mask|cover|drop ?cloth|protect|plastic/i, handling: "include" },
      { item: "Ladders, a lift or scaffold to reach the high work", found: /ladder|lift|scaffold|access|boom|one[- ]stor(y|ey)|single[- ]stor(y|ey)|ranch/i, handling: "verify" },
    ],
  },
  {
    id: "paint-interior",
    label: "an interior paint job",
    match: /\b(paint|repaint|painting|painted)\b/i,
    unless: /\b(touch[- ]?up|paint[- ]?touch)\b/i,
    always: [
      { item: "Protection and masking — floors, furniture, fixtures and hardware covered", found: /mask|protect|drop ?cloth|cover(ed|ing)?|plastic|tape off/i, handling: "include" },
      { item: "Surface prep — holes and cracks patched, sanded, gaps caulked", found: /patch|sand|caulk|spackle|skim|surface prep|\bprep\b|repair (the )?(wall|drywall|ceiling)/i, handling: "include" },
      { item: "Primer — patches and stains spot-primed, new or bare surfaces primed whole", found: /prim(e|er|ing)|stain[- ]?block/i, handling: "include" },
      { item: "Two finish coats, cut in and rolled, with the sheen per surface", found: /two (finish )?coats|2 coats|second coat|coats/i, handling: "include" },
      { item: "Cleanup, touch-up and the plates and hardware put back", found: /clean[- ]?up|cleanup|touch[- ]?up|re-?install (the )?(plates|hardware)|put back/i, handling: "include" },
    ],
  },
  {
    id: "replacement",
    label: "a replacement",
    match: /\b(replace|replacing|replacement|swap|swap-?out|change[- ]?out)\b/i,
    always: [
      { item: "The old one disconnected, taken out and hauled away", found: /remov|disconnect|haul|dispos|take(n)? out|tear[- ]?out|pull(ed|ing)? (out|the old)|demo/i, handling: "include" },
      { item: "Adapting and reconnecting — fittings, wiring, fasteners and sealant to suit the new one", found: /reconnect|connect|fitting|adapt|seal|caulk|wir(e|ing)|hook[- ]?up|fasten|flash/i, handling: "include" },
      { item: "Tested, adjusted and cleaned up", found: /test|adjust|clean[- ]?up|cleanup|commission|check(ed)? for leaks/i, handling: "include" },
    ],
  },
];

/** The five the pricing engine has a whole procedure for — left alone here. */
const HAS_ITS_OWN_PROCEDURE = new Set(["roof", "fence", "deck", "siding", "gutters"]);

export type ReadingForPlaybook = {
  projectType: string;
  jobKind?: string | null;
  title: string;
  scope: string;
  work: ReadonlyArray<{ what: string; where?: string; detail?: string }>;
  behind: ReadonlyArray<{ item: string; because?: string }>;
  steps: ReadonlyArray<{ step: string; materials?: string; labor?: string }>;
  observations: ReadonlyArray<string>;
};

/** The kind of job a reading is, by its own name; null when it is none of these (or one the engine knows whole). */
export function jobPlaybookFor(r: Pick<ReadingForPlaybook, "projectType" | "jobKind" | "title">): JobPlaybook | null {
  if (HAS_ITS_OWN_PROCEDURE.has(r.projectType)) return null;
  const name = `${r.jobKind ?? ""}. ${r.title}`;
  if (/\b(roof|re-?roof|fence|fencing|deck|siding|gutters?)\b/i.test(r.jobKind ?? "")) return null;
  for (const p of JOB_PLAYBOOKS) {
    if (!p.match.test(name)) continue;
    if (p.unless?.test(name)) continue;
    return p;
  }
  return null;
}

/** Everything a reading says, as one text to look a word up in. */
function readingText(r: ReadingForPlaybook): string {
  return [
    r.scope,
    ...r.work.map((w) => `${w.what} ${w.detail ?? ""}`),
    ...r.behind.map((b) => b.item),
    ...r.steps.map((s) => `${s.step} ${s.materials ?? ""}`),
    ...r.observations,
  ].join("\n");
}

/**
 * WHAT THIS KIND OF JOB INCLUDES THAT THE READING DOES NOT SAY — as look-ahead items, with the reason. Empty when
 * the job is none of the playbooks' kinds, or the reading already carries them all.
 */
export function standardWorkMissing(r: ReadingForPlaybook): Array<{ item: string; because: string; handling: BehindHandling }> {
  const book = jobPlaybookFor(r);
  if (!book) return [];
  const text = readingText(r);
  const out: Array<{ item: string; because: string; handling: BehindHandling }> = [];
  for (const a of book.always) {
    if (a.found.test(text)) continue;
    out.push({ item: a.item, because: `standard on ${book.label} — not said or shown in the clip`, handling: a.handling });
    if (out.length === PLAYBOOK_ADD_MAX) break;
  }
  return out;
}
