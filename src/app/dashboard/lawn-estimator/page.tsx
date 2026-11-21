// THE LAWN & LANDSCAPE ESTIMATOR (2026-10-18 — owner: "a plan for landscapers: the client's address → how much grass to
// service, bark, cut the grass … estimate, and keep them on a service plan … for all states"). On sale since 2026-11-20
// as a tool of the new plans ($55): the door is ./lawn-gate — the accounts lib/lawn/access opens come in, a new-plan
// shop without the tool gets its card, anyone else a plain not-found.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isLimitedRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { lawnDoor, type LawnDoor } from "./lawn-gate";
import { LawnEstimatorHost } from "@/components/v3/lawn-estimator/lawn-estimator";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex · Yard and Lawn Works", description: "Measure a yard from its address and price the season." };

export default async function LawnEstimatorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let door: LawnDoor = { kind: "none" };
  try {
    const ctx = await requireOrg();
    if (isLimitedRole(ctx.role)) redirect("/dashboard?error=forbidden");
    door = await lawnDoor(ctx.user, ctx.organizationId);
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Flawn-estimator");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (door.kind === "gate") return door.el;
  if (door.kind !== "open") notFound();
  const p = await searchParams;
  const draft = Array.isArray(p.draft) ? p.draft[0] : p.draft;
  const client = Array.isArray(p.client) ? p.client[0] : p.client;
  // A lawn proposal opened again to be changed (2026-11-17): the proposal builder's and My clients' "Edit on the map".
  const proposal = Array.isArray(p.proposal) ? p.proposal[0] : p.proposal;
  // A different estimate asked for is a fresh estimator; the page's own, saved a moment ago, is not (LawnEstimatorHost).
  return <LawnEstimatorHost proposal={proposal && /^[a-z0-9_-]{6,64}$/i.test(proposal) ? proposal : null} draft={draft && /^[a-f0-9-]{8,40}$/i.test(draft) ? draft : null} client={client && /^[a-z0-9_-]{6,64}$/i.test(client) ? client : null} />;
}
