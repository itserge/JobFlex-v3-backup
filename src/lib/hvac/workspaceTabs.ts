// THE HVAC WORKSPACE'S PAGES (2026-12-10; owner: "those buttons on the top, they shouldn't disappear. It just
// opens the pages under those buttons. That way you don't have to click go back."). The six buttons that stay on
// top of every HVAC page, and which of them an address belongs to. Pure — no React, no database.

export type HvacTabId = "new" | "jobs" | "desk" | "stock" | "menu" | "catalog";

export const HVAC_ROOT = "/dashboard/hvac-estimator";

export type HvacTab = { id: HvacTabId; href: string; label: string; note: string };

/** In the order they stand on the screen. */
export const HVAC_TABS: readonly HvacTab[] = [
  { id: "new", href: HVAC_ROOT, label: "New job", note: "Nine kinds of work" },
  { id: "jobs", href: `${HVAC_ROOT}/jobs`, label: "My HVAC jobs", note: "Each job, step by step" },
  { id: "desk", href: `${HVAC_ROOT}/service-desk`, label: "Service desk", note: "Visits, plans and reminders" },
  { id: "stock", href: `${HVAC_ROOT}/inventory?tab=stock`, label: "Stock", note: "Parts on the shelf and on order" },
  { id: "menu", href: `${HVAC_ROOT}/inventory?tab=services`, label: "Service menu", note: "Your prices for the repair tasks" },
  { id: "catalog", href: `${HVAC_ROOT}/catalog`, label: "Equipment catalog", note: "The units you sell" },
];

/**
 * The button that is lit for an address. A job's own pages — its file, and its estimate reopened — belong to
 * "My HVAC jobs"; starting something (a kind of work, the quick repair, the estimator from its first step) belongs
 * to "New job". The inventory's price book has no button of its own and sits with Stock.
 */
export function hvacTabOf(pathname: string, search: { get(name: string): string | null }): HvacTabId {
  const path = pathname.replace(/\/+$/, "");
  if (path === `${HVAC_ROOT}/jobs` || path.startsWith(`${HVAC_ROOT}/job/`)) return "jobs";
  if (path.startsWith(`${HVAC_ROOT}/service-desk`)) return "desk";
  if (path.startsWith(`${HVAC_ROOT}/inventory`)) return search.get("tab") === "services" ? "menu" : "stock";
  if (path.startsWith(`${HVAC_ROOT}/catalog`)) return "catalog";
  if (path === HVAC_ROOT && search.get("estimate")) return "jobs";
  return "new";
}
