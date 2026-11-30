// THE PROPOSALS LIST KEEPS ITS PLACE (audit brief 03, WORK-009, 2026-11-30). Pure, client-safe.
//
// Proposals → Type Roof → page 2 → Open → browser Back came back on All types, page 1 of 16: the owner picked Roof and
// turned the page again to go on comparing. The list's choices now ride in its address — the tab, the Type, the new
// "Made with" (the tool that made it), the status chip and the page — written with replaceState (the Leads list's
// way, brief 01), so Back lands on the same rows. A fresh Proposals (the sidebar) opens on everything. A page past
// the end (records deleted meanwhile) is drawn as the last page there is: proposals-behavior clamps every pager.
// A trade's own estimator links here on its Type (Fence studio → `?type=fence`).

import { isProposalTool, WORK_FAMILIES, type ProposalTool, type WorkFamily } from "@/lib/proposalKind";

export type ProposalsTab = "all" | "accepted" | "completed";
export const PROPOSAL_CHIPS = ["ALL", "DRAFT", "SENT", "VIEWED", "DECLINED", "EXPIRED"] as const;

export type ProposalsPlace = {
  tab: ProposalsTab;
  kind: "ALL" | WorkFamily;
  tool: "ALL" | ProposalTool;
  /** The All tab's status chip. */
  status: string;
  /** The open tab's page, 1 and up. */
  page: number;
};

export const PROPOSALS_START: ProposalsPlace = { tab: "all", kind: "ALL", tool: "ALL", status: "ALL", page: 1 };
const PARAMS = ["tab", "type", "made", "status", "page"] as const;

/** The list's choices from an address; anything odd is the start's. */
export function readProposalsPlace(search: string): ProposalsPlace {
  const p = new URLSearchParams(search);
  const tab = p.get("tab");
  const kind = p.get("type");
  const tool = p.get("made");
  const status = (p.get("status") ?? "").toUpperCase();
  const page = Number(p.get("page"));
  return {
    tab: tab === "accepted" || tab === "completed" ? tab : "all",
    kind: WORK_FAMILIES.some((f) => f.key === kind) ? (kind as WorkFamily) : "ALL",
    tool: isProposalTool(tool) ? tool : "ALL",
    status: (PROPOSAL_CHIPS as readonly string[]).includes(status) ? status : "ALL",
    page: Number.isInteger(page) && page > 1 && page < 10000 ? page : 1,
  };
}

/** `search` with the list's choices written in — only what differs from the start; other parameters are kept. */
export function proposalsPlaceSearch(search: string, place: ProposalsPlace): string {
  const p = new URLSearchParams(search);
  PARAMS.forEach((k) => p.delete(k));
  if (place.tab !== "all") p.set("tab", place.tab);
  if (place.kind !== "ALL") p.set("type", place.kind);
  if (place.tool !== "ALL") p.set("made", place.tool);
  // The status chip belongs to the All list (the other tabs hide it), so it is written only there.
  if (place.tab === "all" && place.status !== "ALL") p.set("status", place.status);
  if (place.page > 1) p.set("page", String(place.page));
  const out = p.toString();
  return out ? `?${out}` : "";
}

/** The proposals of one Type, from a trade's own page (Fence studio → its proposals). */
export function proposalsOfType(kind: WorkFamily): string {
  return `/dashboard/proposals${proposalsPlaceSearch("", { ...PROPOSALS_START, kind })}`;
}
