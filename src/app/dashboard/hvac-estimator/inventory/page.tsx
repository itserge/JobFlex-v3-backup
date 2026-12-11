// HVAC inventory — the HVAC price book and stock, under the HVAC estimator
// (owner, 2026-10-10). The page itself is TradeInventoryPage.
//
// Trucks (2026-12-11; HVAC parts, piece 3): for the people with the HVAC workspace (lib/fullAccess — the frame's
// own rule) the Stock tab has one more section, "Trucks": what rides in each truck beside the shop's shelf
// (components/v3/hvac-home/hvac-trucks, lib/inventoryTrucks). Everyone else gets the page as it was.
//
// Several suppliers for one part (2026-12-11; piece 5): for the same people a part's sheet has one more panel
// under its form, "Suppliers of this part" (components/v3/hvac-home/hvac-part-suppliers, lib/inventorySuppliers).

import type { Metadata } from "next";
import { TradeInventoryPage } from "@/components/v3/inventory-blueprint/inventory-page";
import { HvacPartSuppliers } from "@/components/v3/hvac-home/hvac-part-suppliers";
import { HvacTrucks } from "@/components/v3/hvac-home/hvac-trucks";
import { hasFullAccess } from "@/lib/fullAccess";
import { loadPartSuppliers } from "@/lib/inventorySuppliersServer";
import { loadTruckBoard } from "@/lib/inventoryTrucksServer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex · HVAC inventory", description: "Your HVAC price book and stock." };

export default function HVACInventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <TradeInventoryPage
      trade="hvac"
      searchParams={searchParams}
      stockExtras={async ({ organizationId, userId, canWriteStock }) => {
        if (!(await hasFullAccess(organizationId, userId))) return null;
        const [board, supply] = await Promise.all([loadTruckBoard(organizationId, "hvac"), loadPartSuppliers(organizationId, "hvac")]);
        return {
          section: { id: "trucks", label: "Trucks", count: board.trucks.length, body: <HvacTrucks board={board} canWrite={canWriteStock} /> },
          item: <HvacPartSuppliers data={supply} canWrite={canWriteStock} />,
        };
      }}
    />
  );
}
