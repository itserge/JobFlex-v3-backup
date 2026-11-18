"use client";
// FIND SUBS, FROM WHERE THE WORK IS (2026-11-18 — owner: "I can't find how to find subcontractors on the local market
// … all of that should be inside the project"). The section's Find list (./subs-find) in a sheet, opened by the one
// button on the project's Subcontractors card — and by "Find subs" on the company's own list, where there is no
// project and the search is around the company's address. Press a trade, tick the ones you like, "Ask them for a
// quote": they are saved to your list and the request opens with all of them picked.
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import type { PdStage } from "@/components/v3/project-detail-blueprint/project-detail-data";
import type { ContractorRow } from "@/lib/projectSubs/server";
import h from "@/components/v3/project-links/project-hub.module.css";
import { SubsFind } from "./subs-find";

export function SubsFindSheet({ open, onClose, projectId, stages, siteAddress, canManage, onSaved, onRequestMany }: {
  open: boolean;
  onClose: () => void;
  projectId: string | null;
  stages: PdStage[];
  siteAddress: string | null;
  canManage: boolean;
  onSaved: (row: ContractorRow) => void;
  onRequestMany?: (contractorIds: string[], trade: string | null) => void;
}) {
  return (
    <BlueprintSheet
      open={open}
      onClose={onClose}
      title="Find subcontractors"
      description={`Licensed subs near ${siteAddress ? siteAddress : projectId ? "the job" : "you"} — from the state's contractor register, Google and the JobFlex Network. ${onRequestMany ? "Tick the ones you like and ask them all for a price in one go." : "Add the ones you like to your list."}`}
      width="min(1080px, 100%)"
    >
      {/* `h.w`: the hub's buttons, notes and the pick bar are written under it (project-hub.module.css). */}
      <div className={h.w} data-subs-find-sheet>
        {open ? <SubsFind bare projectId={projectId} stages={stages} siteAddress={siteAddress} canManage={canManage} onSaved={onSaved} onRequestMany={onRequestMany} /> : null}
      </div>
    </BlueprintSheet>
  );
}
