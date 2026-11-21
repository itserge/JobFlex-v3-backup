// THE DOOR OF YARD AND LAWN WORKS' PAGES (2026-11-20 — it went on sale as a tool of the new plans). One answer for
// the estimator, My clients, Schedule and the phone's page:
//   open  — the account holds it (lib/lawn/access);
//   gate  — a new-plan shop without the tool gets the tool's own card (try it free, or add it), a plan that ended the
//           plan-ended card, a complimentary company its preview — what every other tool's page shows;
//   none  — anyone else (a Classic shop without it): a plain not-found, as before.
import type * as React from "react";
import { canUseLawnEstimator, LAWN_PAGE, lawnOpenFor } from "@/lib/lawn/access";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";

export type LawnDoor = { kind: "open" } | { kind: "gate"; el: React.ReactElement } | { kind: "none" };

export async function lawnDoor(user: { id: string; email?: string | null }, organizationId: string, opts: { handheld?: boolean } = {}): Promise<LawnDoor> {
  if (await canUseLawnEstimator(user)) return { kind: "open" };
  const el = await customPageGate(LAWN_PAGE, opts);
  if (el) return { kind: "gate", el };
  return (await lawnOpenFor(user, organizationId)) ? { kind: "open" } : { kind: "none" };
}
