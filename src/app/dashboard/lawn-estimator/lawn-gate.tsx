// THE DOOR OF YARD AND LAWN WORKS' PAGES (2026-11-20 — it went on sale as a tool of the new plans). One answer for
// the estimator, My clients, Schedule and the phone's page:
//   open  — the account holds it (lib/lawn/access);
//   gate  — a new-plan shop without the tool gets the tool's own card (try it free, or add it), a plan that ended the
//           plan-ended card, a complimentary company its preview — what every other tool's page shows;
//   offer — a Classic shop on a paid plan without the add-on: the add-on's own card ($55, added to the plan it has);
//   none  — anyone else (a plan that ended and the page gate did not answer, a company with no plan): a not-found.
import type * as React from "react";
import { canUseLawnEstimator, LAWN_PAGE, lawnOpenFor } from "@/lib/lawn/access";
import { lawnAddonView } from "@/lib/lawnAddonBilling";
import { customPageGate } from "@/components/v3/upgrade-gate/custom-page-gate";
import { LawnAddonGate } from "@/components/v3/lawn-addon/lawn-addon";

export type LawnDoor = { kind: "open" } | { kind: "gate"; el: React.ReactElement } | { kind: "none" };

export async function lawnDoor(user: { id: string; email?: string | null }, organizationId: string, opts: { handheld?: boolean } = {}): Promise<LawnDoor> {
  if (await canUseLawnEstimator(user)) return { kind: "open" };
  const el = await customPageGate(LAWN_PAGE, opts);
  if (el) return { kind: "gate", el };
  if (await lawnOpenFor(user, organizationId)) return { kind: "open" };
  // A Classic shop on a paid plan: the add-on is offered where the tool would be.
  const view = await lawnAddonView(organizationId).catch(() => ({ kind: "none" as const }));
  return view.kind === "offer" ? { kind: "gate", el: <LawnAddonGate /> } : { kind: "none" };
}
