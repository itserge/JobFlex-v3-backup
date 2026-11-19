// A PLAN'S COMPOSITION AS PARTS (2026-11-18). Client-safe, no imports.
//
// A new-plan subscription is named by its size and the tools on its bill: "Professional · new plans · Roof
// estimator + Deck Studio · +2 people". As one string that line has no length limit and ran out of the Plan column
// into Monthly, Status, Card… on Admin → Subscribers. The parts let a surface lay it out — the name on its own line,
// the tools as chips that wrap under it (components/v3/admin-overview/plan-stack) — and `planPartsLabel` is the very
// same one-line string for search, sorting, titles and the cancel strip.

export interface PlanParts {
  /** The plan's name: "Professional", "Advanced", "Custom", "Free (was Professional)". */
  name: string;
  /** Small words beside the name: "new plans" · "3 pages · $129". */
  tag: string | null;
  /** The tools on its bill, in the catalog's order. */
  tools: string[];
  /** The extra people: "+2 people". */
  extra: string | null;
}

/** A plan that is only a name (a Classic plan, "—"). */
export function namedPlanParts(name: string): PlanParts {
  return { name, tag: null, tools: [], extra: null };
}

/** The one-line name: "Professional · new plans · Deck Studio + Roof estimator · +2 people". */
export function planPartsLabel(p: PlanParts): string {
  return [p.name, p.tag, p.tools.length ? p.tools.join(" + ") : null, p.extra].filter(Boolean).join(" · ");
}

/** How many tool chips a row shows before "+N": all of them up to MAX, else the first SHOWN and "+N". */
export const PLAN_TOOLS_MAX = 4;
export const PLAN_TOOLS_SHOWN = 3;

/** The tools a compact row shows and how many it folds into "+N". */
export function planToolsShown<T>(tools: readonly T[], all = false): { shown: T[]; hidden: T[] } {
  if (all || tools.length <= PLAN_TOOLS_MAX) return { shown: [...tools], hidden: [] };
  return { shown: tools.slice(0, PLAN_TOOLS_SHOWN), hidden: tools.slice(PLAN_TOOLS_SHOWN) };
}
