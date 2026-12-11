import "server-only";
// THE QUICK REPAIR, WHAT IT READS (2026-12-10; the HVAC workspace, part 1): the customer the repair is for, the
// units on their file, and what their active service plan promises. Nothing is written here — "Make the job" on
// the screen saves the estimate and makes the proposal with the estimator's own actions.

import { db } from "@/lib/db";
import { warrantyLine } from "@/lib/equipment";
import type { RepairPlan, RepairUnit } from "./quickRepair";

export type RepairStart = {
  client: null | { id: string; name: string; address: string; state: string | null };
  /** `warranty`: what is still running on the unit, on one line — the technician sees it before charging. */
  units: Array<RepairUnit & { id: string; label: string | null; location: string | null; warranty: string | null }>;
  plan: RepairPlan | null;
};

/** Everything the screen opens with. A customer of another company reads as no customer. Never throws. */
export async function loadRepairStart(organizationId: string, clientId: string | undefined): Promise<RepairStart> {
  const none: RepairStart = { client: null, units: [], plan: null };
  if (!clientId) return none;
  try {
    const c = await db.client.findFirst({ where: { id: clientId, organizationId, deletedAt: null }, select: { id: true, name: true, address: true, city: true, state: true, zip: true } });
    if (!c) return none;
    const [units, plans] = await Promise.all([
      db.clientEquipment.findMany({ where: { organizationId, clientId: c.id, removedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, label: true, brand: true, model: true, serial: true, tons: true, refrigerant: true, fuel: true, yearMade: true, location: true, warrantyPartsUntil: true, warrantyLaborUntil: true } }).catch(() => []),
      db.servicePlan.findMany({ where: { organizationId, clientId: c.id, status: "ACTIVE" }, orderBy: { discountPct: "desc" }, select: { name: true, discountPct: true, waivedDiagnostic: true } }).catch(() => []),
    ]);
    // The percent is the one the proposal will apply (lib/servicePlanBook memberDiscountFor: the highest active
    // one); the waiver holds when any active plan of theirs promises it.
    const top = plans[0];
    const waiver = plans.find((p) => p.waivedDiagnostic);
    return {
      client: { id: c.id, name: c.name, address: [c.address, c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "), state: c.state },
      units: units.map(({ warrantyPartsUntil, warrantyLaborUntil, ...u }) => ({ ...u, warranty: warrantyLine({ warrantyPartsUntil, warrantyLaborUntil }) })),
      plan: top ? { name: top.name, discountPct: top.discountPct, waivedDiagnostic: !!waiver, waiverName: waiver && waiver.name !== top.name ? waiver.name : undefined } : null,
    };
  } catch {
    return none;
  }
}
