// THE INSTALLATION'S CLOSEOUT — what a replacement job records when the new equipment is in and running
// (2026-12-10; the HVAC workspace, part 2). From the owner's design ("Finish installation": the unit records, the
// start-up checks, the warranty and the walkthrough) and its roadmap: capture the serial number and the warranty
// dates, keep what was proposed apart from what was installed, put ONE new unit on the customer's file and keep
// the old one as history.
//
// The rules are here, in one place, so the job file's form and the action that saves it cannot disagree: which
// jobs have a closeout, what must be filled in, which checks must be ticked. Pure — no database, no clock.

import { JOBS, type JobKind } from "./jobs";

/** The jobs that put equipment in. A repair and duct work finish with "The work is done". */
export const INSTALL_JOBS: readonly JobKind[] = ["replace-system", "replace-outdoor", "replace-furnace", "add-ac", "heat-pump-conversion", "ductless", "water-heater"];
export const isInstallJob = (kind: string | null | undefined): boolean => !!kind && JOBS.some((j) => j.id === kind) && (INSTALL_JOBS as readonly string[]).includes(kind);

/** The checks ticked at the end. "removed" is asked only when the job took a unit out. */
export const CLOSEOUT_CHECKS = [
  { id: "startup", label: "Start-up done: charge, airflow and static checked" },
  { id: "removed", label: "Old equipment hauled off" },
  { id: "warranty", label: "Warranty registered, or the card left with the customer" },
  { id: "walkthrough", label: "Customer walked through the new system" },
] as const;
export type CloseoutCheckId = (typeof CLOSEOUT_CHECKS)[number]["id"];

/** The checks this closeout must carry. */
export function requiredChecks(replacing: boolean): CloseoutCheckId[] {
  return CLOSEOUT_CHECKS.map((c) => c.id).filter((id) => id !== "removed" || replacing);
}

export type CloseoutInput = {
  /** The customer's-file kind (lib/equipment EQUIPMENT_KINDS): split-heat-pump, furnace-only, water-heater… */
  kind: string;
  brand: string;
  model: string;
  /** The outdoor unit's, or the only unit's. */
  serial: string;
  indoorSerial?: string | null;
  tons?: number | null;
  refrigerant?: string | null;
  /** YYYY-MM-DD, on the company's calendar. */
  installedOn: string;
  warrantyPartsUntil?: string | null;
  warrantyLaborUntil?: string | null;
  /** The unit on the customer's file this one replaced; null = nothing was taken out. */
  replacedUnitId: string | null;
  checks: string[];
  /** Total external static pressure, in. w.c. */
  staticInWc?: number | null;
  /** Supply-to-return temperature split, °F. */
  tempSplitF?: number | null;
  /** The year on the plate, when it was read off a photo or typed. */
  yearMade?: number | null;
  note?: string | null;
};

/** What is kept on the job once it is closed out. */
export type Closeout = CloseoutInput & {
  /** ISO instant. */
  closedAt: string;
  closedBy: string | null;
  /** The new unit's row on the customer's file, when the job has a customer. */
  unitId: string | null;
  /** The unit that was taken out, on one line, as it read that day. */
  replaced: string | null;
  /** What the proposal named, on one line — kept apart from what went in. */
  proposed: string | null;
  /** What went in is not what the proposal named (swapNote, decided on the day it was closed out). */
  swapped: boolean;
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A real calendar day in YYYY-MM-DD, or null. */
export function realDay(s: string | null | undefined): string | null {
  const m = DAY.exec((s ?? "").trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * What stops this closeout, in plain sentences; empty = it can be saved. `today` is the company's day: an install
 * cannot be dated tomorrow.
 */
export function closeoutProblems(input: CloseoutInput, today: string): string[] {
  const out: string[] = [];
  if (!input.model.trim() && !input.brand.trim()) out.push("Type the brand and model that were installed.");
  else if (!input.model.trim()) out.push("Type the model that was installed.");
  if (input.serial.trim().length < 3) out.push("Type the serial number from the new unit's plate.");
  const on = realDay(input.installedOn);
  if (!on) out.push("Pick the day it was installed.");
  else if (on > today) out.push("The install day cannot be after today.");
  else if (on < "2000-01-01") out.push("That install day is too far back — check the year.");
  for (const [label, value] of [["parts", input.warrantyPartsUntil], ["labor", input.warrantyLaborUntil]] as const) {
    if (!value) continue;
    const until = realDay(value);
    if (!until) out.push(`The ${label} warranty date is not a real day.`);
    else if (on && until < on) out.push(`The ${label} warranty cannot end before the install day.`);
  }
  if (input.tons !== null && input.tons !== undefined && !(input.tons > 0 && input.tons <= 40)) out.push("The size in tons is out of range.");
  if (input.yearMade !== null && input.yearMade !== undefined) {
    if (!(Number.isInteger(input.yearMade) && input.yearMade >= 1990 && input.yearMade <= 2100)) out.push("Check the year made: four digits, as on the plate.");
    else if (on && input.yearMade > Number(on.slice(0, 4))) out.push("The year made cannot be after the install year.");
  }
  if (input.staticInWc !== null && input.staticInWc !== undefined && !(input.staticInWc >= 0 && input.staticInWc <= 3)) out.push("Static pressure is between 0 and 3 in. w.c.");
  if (input.tempSplitF !== null && input.tempSplitF !== undefined && !(input.tempSplitF >= 0 && input.tempSplitF <= 80)) out.push("The temperature split is between 0 and 80 °F.");
  const need = requiredChecks(!!input.replacedUnitId);
  const missing = need.filter((id) => !input.checks.includes(id));
  if (missing.length) out.push(`Tick ${missing.length === 1 ? "the last check" : `the ${missing.length} checks`} still open: ${missing.map((id) => CLOSEOUT_CHECKS.find((c) => c.id === id)?.label.split(":")[0].toLowerCase()).join("; ")}.`);
  return out;
}

/** A catalog item's kind (heat-pump, furnace…) as the customer's file names a system. */
export function fileKindFor(itemKind: string | null | undefined, jobKind: string | null | undefined): string {
  switch (itemKind) {
    case "heat-pump": return "split-heat-pump";
    case "air-conditioner": return "split-ac-furnace";
    case "furnace": return "furnace-only";
    case "package": return "package-unit";
    case "ductless": return "ductless";
    case "water-heater": return "water-heater";
  }
  return jobKind === "water-heater" ? "water-heater" : jobKind === "ductless" ? "ductless" : jobKind === "replace-furnace" ? "furnace-only" : jobKind === "heat-pump-conversion" ? "split-heat-pump" : "split-ac-furnace";
}

export type ProposedUnit = { kind: string; brand: string; model: string; tons: number | null; refrigerant: string | null };

/** The unit the estimate chose, read from its saved engine result; null when it chose none (or the save is old). */
export function proposedUnit(engine: unknown, jobKind: string | null | undefined): ProposedUnit | null {
  const item = (engine as { selection?: { chosen?: { item?: { kind?: unknown; brand?: unknown; model?: unknown; tons?: unknown; refrigerant?: unknown } } | null } } | null)?.selection?.chosen?.item;
  if (!item || typeof item.model !== "string" || !item.model.trim()) return null;
  return {
    kind: fileKindFor(typeof item.kind === "string" ? item.kind : null, jobKind),
    brand: typeof item.brand === "string" ? item.brand : "",
    model: item.model,
    tons: typeof item.tons === "number" && item.tons > 0 ? item.tons : null,
    refrigerant: typeof item.refrigerant === "string" ? item.refrigerant : null,
  };
}

/** A saved closeout, read back; null for nothing or for something unreadable. */
export function parseCloseout(json: string | null | undefined): Closeout | null {
  if (!json) return null;
  try {
    const c = JSON.parse(json) as Partial<Closeout>;
    if (!c || typeof c.serial !== "string" || typeof c.installedOn !== "string" || typeof c.closedAt !== "string") return null;
    return {
      kind: String(c.kind ?? "other"), brand: String(c.brand ?? ""), model: String(c.model ?? ""), serial: c.serial,
      indoorSerial: c.indoorSerial ?? null, tons: typeof c.tons === "number" ? c.tons : null, refrigerant: c.refrigerant ?? null,
      installedOn: c.installedOn, warrantyPartsUntil: c.warrantyPartsUntil ?? null, warrantyLaborUntil: c.warrantyLaborUntil ?? null,
      replacedUnitId: c.replacedUnitId ?? null, checks: Array.isArray(c.checks) ? c.checks.map(String) : [],
      staticInWc: typeof c.staticInWc === "number" ? c.staticInWc : null, tempSplitF: typeof c.tempSplitF === "number" ? c.tempSplitF : null,
      yearMade: typeof c.yearMade === "number" ? c.yearMade : null,
      note: c.note ?? null, closedAt: c.closedAt, closedBy: c.closedBy ?? null, unitId: c.unitId ?? null, replaced: c.replaced ?? null, proposed: c.proposed ?? null, swapped: c.swapped === true,
    };
  } catch {
    return null;
  }
}

const norm = (s: string) => s.trim().toUpperCase().replace(/[\s-]+/g, "");
/** Two model numbers that are one model: case, spaces and dashes aside. Nothing is never a match. */
export function sameModel(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && norm(a) !== "" && norm(a) === norm(b);
}

/** What a photo of the plate gave, kept beside the form: its size and refrigerant belong to the model it read. */
export type PlateRead = { model: string; tons: number | null; refrigerant: string | null };

/**
 * The size and the refrigerant written on the new unit — never a guess. The plate's, when the plate read is of the
 * model typed; the proposal's, only when the model typed IS the proposed one; otherwise not known. (Until
 * 2026-12-10 the proposed unit's size went on the new unit even when another model had been put in.)
 */
export function carriedSpecs(typedModel: string, proposed: ProposedUnit | null, plate: PlateRead | null): { tons: number | null; refrigerant: string | null } {
  const fromPlate = plate && sameModel(plate.model, typedModel) ? plate : null;
  const fromProposal = proposed && sameModel(proposed.model, typedModel) ? proposed : null;
  return { tons: fromPlate?.tons ?? fromProposal?.tons ?? null, refrigerant: fromPlate?.refrigerant ?? fromProposal?.refrigerant ?? null };
}

/** Installed is not what was proposed — said once, plainly, so the office sees a swap made on site. */
export function swapNote(proposed: ProposedUnit | null, installed: Pick<CloseoutInput, "brand" | "model">): string | null {
  if (!proposed) return null;
  if (norm(proposed.model) === norm(installed.model) && (!proposed.brand || !installed.brand.trim() || norm(proposed.brand) === norm(installed.brand))) return null;
  return `The proposal named ${[proposed.brand, proposed.model].filter(Boolean).join(" ")}; ${[installed.brand.trim(), installed.model.trim()].filter(Boolean).join(" ")} went in.`;
}
