// WOOD STUDIO (owner, 2026-11-20: "Here is one more tool to build … Research it. Go deep and let's build it for
// admin only to test"). A woodworking studio: the shop's real machines and wood, a parametric 3D design of a table,
// cutting board or box, its cut list on the shop's own boards, the build plan on the shop's own tools, and what the
// job costs and makes. Admin test: platform admins and the owner's early-access account (lib/wood/access); everyone
// else gets a plain not-found, and the sidebar row is drawn only for them. Every engine runs in the browser
// (lib/wood); the server keeps the shop, the inventory and the projects (actions/woodStudio).

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isLimitedRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { canUseWoodStudio } from "@/lib/wood/access";
import { listProjects, readInventory, readProject, readShop } from "@/lib/wood/store";
import { WoodStudio } from "@/components/v3/wood-studio/wood-studio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "JobFlex · Wood Studio",
  description: "Woodworking studio — your shop and wood, a 3D design, the cut list, the build plan and the margin.",
};

export default async function WoodStudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let org = "";
  try {
    const ctx = await requireOrg();
    if (isLimitedRole(ctx.role)) redirect("/dashboard?error=forbidden");
    if (!(await canUseWoodStudio(ctx.user))) notFound();
    org = ctx.organizationId;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fwood-studio");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  const params = await searchParams;
  const asked = Array.isArray(params.p) ? params.p[0] : params.p;
  const [shop, inventory, projects, opened] = await Promise.all([readShop(org), readInventory(org), listProjects(org), asked ? readProject(org, asked) : Promise.resolve(null)]);
  return <WoodStudio key={opened?.id ?? "new"} initialShop={shop} initialInventory={inventory} initialProjects={projects} opened={opened} />;
}
