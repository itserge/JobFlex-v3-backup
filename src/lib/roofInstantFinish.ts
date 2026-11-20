import "server-only";

// A MEASUREMENT'S DETAILS, COLLECTED (2026-11-20). Since 2026-09-18 a measurement comes back the moment EagleView's
// AREA lands; its details — the pitch and the eave heights, material and condition, the roof's age, the property's
// details (facet count, shape), the outline and the aerial photo — are ordered at the same moment and land 7 to 35
// seconds later. The roof page collects them (actions/roofMeasurement collectPendingInstant, every few seconds). A
// ROOF REPORT has no roof page open: the first report bought (owner, 2026-11-20, on his own Kirkland house: "missing
// pitch, missing facets … looks like it was given so fast … it just give us a report without waiting all the
// measurements … it shows one story but this house is 2-story") was made from the area alone, with the six detail
// packs paid for and never collected.
//
// So the collecting lives here, for both:
//   · finishInstantRow — what landed is merged into the saved measurement (columns, packs report and all) and, when a
//     pack the witnesses read landed, the elevation pass is re-run. Nothing is ordered. (Moved out of the action as
//     it stood; the action is now a wrapper.)
//   · finishMeasurement — the report's own wait: asks every open order of the measurement's address until all have
//     answered or the time given is spent. It also asks once more about a detail order the ledger closed after ten
//     minutes (lib/instantOrderExpiry closes without asking EagleView — and a report's orders were never asked by
//     anybody): a paid answer that is there is taken.

import { db } from "@/lib/db";
import { instantAddressKey, instantCompleteAddress, mergeInstantResults, PD_PACK, type EvOrderInput, type InstantRoofData, type PdPack } from "@/lib/eagleview";
import { collectPlacedOrders, packReport, rowPacks, type PlacedOrder } from "@/lib/eagleviewOrder";
import { EXPIRED_ORDER_ERROR } from "@/lib/instantOrderExpiry";
import { areaFirst, completeOrdersFor, deniedNow, errorMessage, LATE_RECON_DEADLINE_MS, orderDeps, witnessInstant, type LatLng } from "@/lib/roofInstantMeasure";
import { includedIndicesOf, rowFigures, userPinOf } from "@/lib/roofDiagram/instantTotals";
import type { StoredProvenance } from "@/lib/roofDiagram/dto";
import type { MeasurementProvenance } from "@/lib/roofDiagram/types";

type MeasurementRow = NonNullable<Awaited<ReturnType<typeof db.roofMeasurement.findUnique>>>;

/** The measurement's address as an order input, and its ledger key. */
export function orderInputOf(row: Pick<MeasurementRow, "address" | "city" | "state" | "zip" | "lat" | "lng">): { input: EvOrderInput; addressKey: string } {
  const input: EvOrderInput = { address: row.address ?? "", city: row.city ?? "", state: row.state ?? "", zip: row.zip ?? "", lat: row.lat ?? undefined, lng: row.lng ?? undefined };
  return { input, addressKey: instantAddressKey(input) };
}

/**
 * Collect `open` orders for one saved measurement and merge what landed into it. `pending`: how many orders are still
 * out; `updated`: the row as saved now, or null when nothing changed.
 */
export async function finishInstantRow(row: MeasurementRow, organizationId: string, open: ReadonlyArray<PlacedOrder>, budgetMs: number): Promise<{ pending: number; updated: MeasurementRow | null }> {
  if (!open.length) return { pending: 0, updated: null };
  const { input, addressKey } = orderInputOf(row);
  const deps = orderDeps(organizationId, addressKey, input);
  const c = await collectPlacedOrders(open, input, deps, budgetMs);
  const stillPending = c.pending.flatMap((o) => o.packs);
  if (!c.landed.length && !c.failed.length) return { pending: c.pending.length, updated: null };

  // Merge what landed into the saved answer — the stored answer is the base, every null field takes the first later
  // part's value (mergeInstantResults).
  let stored: InstantRoofData | null = null;
  try {
    stored = row.instantJson ? (JSON.parse(row.instantJson) as InstantRoofData) : null;
  } catch {
    stored = null;
  }
  const landed = c.landed.map((l) => l.instant);
  const merged = landed.length ? mergeInstantResults(stored ? [stored, ...landed] : areaFirst(landed)) : stored;
  if (!merged) return { pending: c.pending.length, updated: null };

  let storedProv: StoredProvenance = { calibration: null, provenance: {} as MeasurementProvenance };
  try {
    const parsed = row.provenanceJson ? (JSON.parse(row.provenanceJson) as Partial<StoredProvenance>) : null;
    if (parsed && typeof parsed === "object") storedProv = { calibration: parsed.calibration ?? null, provenance: (parsed.provenance ?? {}) as MeasurementProvenance };
  } catch {
    /* unreadable provenance — rebuilt below with what is known */
  }
  const owned = await completeOrdersFor(organizationId, addressKey);
  const prior = storedProv.provenance.instantPacks;
  const packs = packReport(owned.have, await deniedNow(), [...(prior?.failed ?? []), ...c.failed.flatMap((o) => o.packs)], prior?.unknown ?? [], stillPending);

  // A late outline, pitch or details pack changes what the witnesses see: re-run them, keeping what only the first
  // click knew (the reuse note).
  const landedPacks = new Set(c.landed.flatMap((l) => l.order.packs));
  const witnessed = [PD_PACK.OUTLINES, PD_PACK.PITCH_EAVE, PD_PACK.PROPERTY_DETAILS, PD_PACK.ORTHO].some((p) => landedPacks.has(p));
  let provenance = storedProv.provenance;
  let origin: LatLng | null = row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null;
  if (witnessed) {
    try {
      // The person's word survives a late pack: their pin, their "Make main" / "Measure this one", their ticks.
      const chose = storedProv.provenance.mainStructure;
      const was = storedProv.provenance as Record<string, unknown>;
      const userPin = userPinOf(was);
      const w = await witnessInstant({
        instant: merged,
        input: userPin ? { ...input, lat: userPin.lat, lng: userPin.lng } : input,
        packs,
        refreshSolar: false,
        reconDeadlineMs: LATE_RECON_DEADLINE_MS,
        pickPin: chose?.pin ?? null,
        chosen: chose?.how === "chosen",
        userPin,
        forceMain: chose?.how === "chosen" ? chose.index : null,
        included: includedIndicesOf(was, merged.structures.length, null),
      });
      provenance = { ...w.provenance, ...(storedProv.provenance.instantReuse ? { instantReuse: storedProv.provenance.instantReuse } : {}) };
      origin = w.origin ?? origin;
    } catch (err) {
      console.warn("[roofMeasurement] late witnesses failed, keeping the saved ones:", errorMessage(err, String(err)));
      provenance = { ...storedProv.provenance, instantPacks: packs };
    }
  } else {
    provenance = { ...storedProv.provenance, instantPacks: packs };
  }
  storedProv = { calibration: storedProv.calibration, provenance };

  const fig = rowFigures({
    instant: merged,
    provenance: provenance as unknown as Record<string, unknown>,
    columns: { areaSqft: row.areaSqft, squares: row.squares, lat: row.lat, lng: row.lng },
  });
  const updated = await db.roofMeasurement.update({
    where: { id: row.id },
    data: {
      areaSqft: fig.areaSqft,
      squares: fig.squares,
      predominantPitch: fig.predominantPitch,
      facetCount: fig.facetCount,
      lat: row.lat ?? origin?.lat ?? merged.lat ?? null,
      lng: row.lng ?? origin?.lng ?? merged.lng ?? null,
      instantJson: JSON.stringify(merged),
      provenanceJson: JSON.stringify(storedProv),
    },
  });
  return { pending: c.pending.length, updated };
}

/** A detail order the ledger closed after ten minutes is asked about again for this long after it was placed. */
const REASK_EXPIRED_MS = 7 * 24 * 3_600_000;
/** Orders all older than this are asked once, briefly: EagleView either has the answer by now or will not send it. */
const QUICK_AFTER_MS = 15 * 60_000;
const QUICK_BUDGET_MS = 3_000;
/** Still unanswered this long after it was placed: the pack is not coming (the report says so, not "come back later"). */
const GONE_AFTER_MS = 60 * 60_000;

/** The packs a saved measurement still waits on (its packs report), [] when it has them all. */
export function pendingPacksOf(row: Pick<MeasurementRow, "provenanceJson">): string[] {
  try {
    const p = (JSON.parse(row.provenanceJson ?? "{}") as Partial<StoredProvenance>).provenance as MeasurementProvenance | undefined;
    return p?.instantPacks?.pending ?? [];
  } catch {
    return [];
  }
}

/**
 * THE REPORT'S WAIT: every open order of the measurement's address collected into it, for up to `budgetMs`. Orders
 * still `pending` are asked however old (nothing is closed first), and detail orders the ledger closed unasked are
 * asked once more. Returns the row as it stands after, and the packs it still waits on. A Google measurement, or one
 * with no address to key orders by, has nothing to collect.
 */
export async function finishMeasurement(measurementId: string, budgetMs: number): Promise<{ row: MeasurementRow; pending: string[]; gone: boolean } | null> {
  let row = await db.roofMeasurement.findUnique({ where: { id: measurementId } });
  if (!row) return null;
  if (row.source === "solar") return { row, pending: [], gone: false };
  const { input, addressKey } = orderInputOf(row);
  // the measurement's own age stands in for its orders' when none is on file
  const goneByAge = Date.now() - row.createdAt.getTime() > GONE_AFTER_MS;
  if (addressKey === "|||") return { row, pending: pendingPacksOf(row), gone: goneByAge };
  const completeAddress = instantCompleteAddress(input);
  const rows = await db.instantOrder.findMany({
    where: {
      organizationId: row.organizationId,
      addressKey,
      OR: [{ status: "pending" }, { status: "failed", error: { startsWith: EXPIRED_ORDER_ERROR }, createdAt: { gte: new Date(Date.now() - REASK_EXPIRED_MS) } }],
    },
    orderBy: { createdAt: "asc" },
  });
  // A closed AREA order is not asked again here: the measurement already has its area (it was saved with one).
  const asked = rows.filter((r) => r.status === "pending" || !rowPacks(r.packs).includes(PD_PACK.ROOF_AREA));
  const open: PlacedOrder[] = asked.map((r) => ({ requestId: r.requestId, packs: rowPacks(r.packs) as PdPack[], completeAddress }));
  const age = (r: { createdAt: Date }) => Date.now() - r.createdAt.getTime();
  let stillOut = asked;
  if (open.length) {
    try {
      // fresh orders are waited for; old ones are asked once — they are in by now, or they are not coming
      const quick = asked.every((r) => age(r) > QUICK_AFTER_MS);
      const done = await finishInstantRow(row, row.organizationId, open, quick ? Math.min(budgetMs, QUICK_BUDGET_MS) : budgetMs);
      if (done.updated) row = done.updated;
      const left = await db.instantOrder.findMany({ where: { requestId: { in: asked.map((r) => r.requestId) }, status: { not: "complete" } }, select: { createdAt: true, status: true, error: true, packs: true, requestId: true } });
      stillOut = asked.filter((r) => left.some((l) => l.requestId === r.requestId));
    } catch (err) {
      console.warn("[roof-report] the measurement's details were not collected:", errorMessage(err, String(err)));
    }
  }
  const pending = pendingPacksOf(row);
  const gone = pending.length > 0 && (stillOut.length ? stillOut.every((r) => age(r) > GONE_AFTER_MS) : goneByAge);
  return { row, pending, gone };
}
