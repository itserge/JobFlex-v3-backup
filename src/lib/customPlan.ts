// THE CUSTOM PLAN — pay for the pages you actually open.
//
// Every other plan is a bundle somebody else decided. This one starts at
// BASE_CENTS with the everyday workspace included, and each of the pages below
// is a PAID ADD-ON at PAGE_CENTS. A shop that only wants the manual builder and
// the client book pays the base; one that wants the estimators and the crew
// tools pays for exactly those.
//
// WHAT IS IN THE BASE, and why these are the ones that are not:
// the base is the paperwork a contractor cannot work without — the dashboard,
// proposals (manual builder included), clients, projects, CRM, jobs, messages,
// financials, announcements, reviews. The add-ons are the machines and the
// team surfaces: every ESTIMATOR except the manual builder, plus Company,
// Workers, Phone, Calendar and Leads.
//
// Shared by the signup picker (client) and the checkout route (server). The
// server NEVER prices from the client's number: it re-runs `customPriceCents`
// over the stored selection, so a doctored request buys nothing cheaper.

import { classicEquivalent, isToolsOnlyPageId, type ToolsOnlyPageId } from "@/lib/toolPlans/shared";
import { COMP_CLOSED_PAGES, COMP_MARK, COMP_OPEN_PAGES, compClosedPageForPath } from "@/lib/compPlan/shared";

/** Base price of the custom plan, per month, in cents. */
export const CUSTOM_BASE_CENTS = 2000;
/** Each add-on page, per month, in cents. */
export const CUSTOM_PAGE_CENTS = 1000;
/** Yearly is ten months — two free, the same ~17% the catalog plans save and
 *  the same number the signup switch reads off them. */
export const CUSTOM_YEAR_MULTIPLIER = 10;

/** The add-on pages (and the retired deck page, RETIRED_PAGES), by the id stored with the subscription. */
export type CustomPageId =
  | "smart-proposal"
  | "roof-estimator"
  | "fence-estimator"
  | "deck-estimator"
  | "video-estimator"
  | "hvac-estimator"
  | "calendar"
  | "leads"
  | "workers"
  | "company"
  | "phone";

export interface CustomPage {
  /** Stable id stored with the subscription. */
  id: CustomPageId;
  label: string;
  /** What the page is, in three or four words — the picker shows this. */
  note: string;
  /** The route it unlocks, for the gate that reads this selection. */
  href: string;
  /** Every OTHER address that opens the same page: legacy aliases, the v3
   *  sandbox copy and the standalone handheld URL. A path belongs to the page
   *  whose href-or-alias is its LONGEST matching prefix (pageForPath), so
   *  /dashboard/advanced-ai/roof is the roof estimator, not Smart Proposal. */
  aliases: string[];
}

export const CUSTOM_PAGES: CustomPage[] = [
  { id: "smart-proposal", label: "Smart Proposal", note: "AI estimate from a prompt", href: "/dashboard/advanced-ai",
    // The blueprint estimator, Smart Proposal's plan set as its own tool (2026-10-13), is its own entry since
    // 2026-11-10 (TOOLS_PAGES "blueprint-estimator"): a Classic shop still answers it as Smart Proposal (classicEquivalent).
    aliases: ["/dashboard/proposals/ai", "/mobile-advanced-ai-v2", "/mobile-smart-estimate-v1"] },
  { id: "roof-estimator", label: "Roof estimator", note: "Aerial roof takeoff", href: "/dashboard/roof-estimator",
    aliases: ["/dashboard/advanced-ai/roof", "/mobile-roof-estimator-v2"] },
  { id: "fence-estimator", label: "Fence estimator", note: "Draw the fence on a map", href: "/dashboard/fence-estimator",
    aliases: ["/dashboard/advanced-ai/fence", "/mobile-fence-estimator-v2"] },
  { id: "video-estimator", label: "Video estimator", note: "Estimate from a walkthrough", href: "/dashboard/video-estimator",
    aliases: ["/mobile-video-estimator-v1"] },
  { id: "hvac-estimator", label: "HVAC estimator", note: "Load, unit and price for a replacement", href: "/dashboard/hvac-estimator",
    aliases: [] },
  { id: "calendar", label: "Calendar", note: "Scheduling and crew days", href: "/dashboard/calendar",
    aliases: ["/v3/calendar-a", "/mobile-calendar-v2"] },
  { id: "leads", label: "Leads", note: "Inbox and platform leads", href: "/dashboard/leads",
    aliases: ["/mobile-leads-v2"] },
  { id: "workers", label: "Workers", note: "Crew, roles and portals", href: "/dashboard/workers",
    aliases: ["/v3/workers-new", "/mobile-workers-v2"] },
  { id: "company", label: "Company", note: "Branding and lead matching", href: "/dashboard/company",
    aliases: ["/mobile-company-v2"] },
  { id: "phone", label: "AI desk", note: "Answers calls, books visits, takes messages — the call log", href: "/dashboard/phone",
    aliases: ["/mobile-phone-v2"] },
];

// ── PAID FEATURES (owner, 2026-11-09) ───────────────────────────────────────
// What the other developers built in the two weeks to 2026-11-09 opens on every LIVE plan — Starter,
// Professional, Advanced, a Custom plan, a trial, a grant — and the Free plan closes it, the way Free closes
// the estimators. They are not sold page by page: no price, never in the Custom plan's picker, never in
// blockedCustomHrefs (a Custom plan holds them all). The one gate is the add-on gate (lib/customPageAccess:
// requirePage / pageLockedResponse / isPageLocked, customPageGate for a page), so a lapsed plan, a platform
// admin (hasFullAccess) and a grant are answered exactly as they are for the estimators.
//   href  — the feature's own page, gated at its URL by the layouts and marked in the nav; null when the
//           feature lives inside an older page (a project's stages, a job's field tools, the booking page's
//           SmartBook) and only its actions, routes and section are gated.
export type PaidFeatureId =
  | "operator"
  | "subcontractors"
  | "smart-crm"
  | "project-tools"
  | "crew-field"
  | "smartbook";

export interface PaidFeature {
  id: PaidFeatureId;
  label: string;
  note: string;
  href: string | null;
  aliases: string[];
}

export const PAID_FEATURES: PaidFeature[] = [
  { id: "operator", label: "AI Operator", note: "Ask, approve and undo by voice or text", href: "/mobile-assistant-v1", aliases: [] },
  { id: "subcontractors", label: "Subcontractors", note: "Requests, quotes, subcontracts and invoices", href: "/dashboard/subcontractors",
    aliases: ["/dashboard/quotes", "/mobile-subcontractors-v1", "/mobile-quotes-v1", "/mobile-project-subs-v1"] },
  { id: "smart-crm", label: "Smart CRM", note: "Inbox, pipeline and the client 360", href: "/dashboard/pipeline", aliases: ["/dashboard/inbox"] },
  { id: "project-tools", label: "Project stages & buying", note: "Stages, tasks, buying and deliveries", href: null, aliases: [] },
  { id: "crew-field", label: "Crew field tools", note: "Tasks, deliveries, hours and flags on the job", href: null, aliases: [] },
  { id: "smartbook", label: "SmartBook", note: "New leads book a visit by text, email or call", href: null, aliases: [] },
];

// ── THE NEW PLANS' PAGES (Base + Tools, part 3a — owner, 2026-11-10) ─────────
// What the new plans sell page by page (lib/toolPlans/shared TOOLS[].opens and the sizes' features) that no Classic
// plan ever sold: never in the Custom plan's picker or price, never in a Classic shop's blocked list except through
// its Classic answer (classicEquivalent — the blueprint estimator is Smart Proposal's page there, the Meta import is
// Leads'). For a new-plan shop the gate (lib/customPageAccess) opens exactly what its plan and tools hold.
//   href  — the page of its own, so pageForPath resolves it and the menu leaves it out; null when the feature lives
//           inside an older page (the project workspaces, commission on the proposals and Workers, the Meta import).
export interface ToolsPage {
  id: ToolsOnlyPageId;
  label: string;
  note: string;
  href: string | null;
  aliases: string[];
}

export const TOOLS_PAGES: ToolsPage[] = [
  { id: "deck-estimator", label: "Deck Studio", note: "3D deck design, permit set, materials and price", href: "/dashboard/deck-estimator",
    // The Deck Lab's five designs run the same studio (dashboard/deck-v1 … deck-v5).
    aliases: ["/dashboard/deck-lab", "/dashboard/deck-v1", "/dashboard/deck-v2", "/dashboard/deck-v3", "/dashboard/deck-v4", "/dashboard/deck-v5"] },
  { id: "lawn-estimator", label: "Yard and Lawn Works", note: "Any yard measured from the air and priced: mowing, beds, clearing, gravel, washing", href: "/dashboard/lawn-estimator",
    aliases: ["/mobile-lawn-estimator-v1"] },
  { id: "blueprint-estimator", label: "Blueprint estimator", note: "Upload the plans, ask for any job off them", href: "/dashboard/blueprint-estimator",
    aliases: ["/mobile-blueprint-estimator-v1"] },
  { id: "texting", label: "Text messaging", note: "Texts to clients and leads", href: "/dashboard/texting", aliases: ["/mobile-texting-v1"] },
  { id: "team-messages", label: "Team messages", note: "The team's threads, the crew's included", href: "/dashboard/messages", aliases: ["/mobile-messages-v2"] },
  { id: "hire", label: "Hire board", note: "Find a tradesperson, or post yourself for hire", href: "/dashboard/hire", aliases: ["/mobile-hire-v1"] },
  { id: "home-builder", label: "Home Builder", note: "New-construction projects: phases, lot, draws", href: null, aliases: [] },
  { id: "remodeler", label: "Remodeler", note: "Remodel projects: stages, selections, client page", href: null, aliases: [] },
  { id: "meta-leads", label: "Automatic Meta leads", note: "Facebook and Instagram leads come in by themselves", href: null, aliases: [] },
  { id: "roles", label: "Team roles", note: "Managers, office and sales roles", href: null, aliases: [] },
  { id: "commission", label: "Sales commission", note: "Each rep's percent, earned as the client pays", href: null, aliases: [] },
  { id: "custom-domain", label: "Custom domain", note: "Your branding on your own domain", href: null, aliases: [] },
  { id: "multi-org", label: "Several companies", note: "More than one company under one login", href: null, aliases: [] },
  { id: "priority-support", label: "Priority support", note: "Priority support and a setup call", href: null, aliases: [] },
];

/** A marker the blocked list carries for a shop on the new plans (lib/customPageAccess): the menu LEAVES OUT the
 *  blocked rows instead of drawing them locked, an "Upgrade your plan" button sits at its foot (owner only), and a
 *  blocked URL shows the tool's card. Not a page href, so isCustomBlockedPath never matches it. A lapsed new-plan
 *  shop's list carries PLAN_ENDED_MARK instead: it is answered as a lapsed Classic shop. */
export const TOOLS_MARK = "#tools";

/** Every id the gate answers for: a sellable add-on page, a paid feature, or a page the new plans sell. */
export type GatedPageId = CustomPageId | PaidFeatureId | ToolsOnlyPageId;
export type GatedPage = CustomPage | PaidFeature | ToolsPage;

const PAID_IDS = new Set<string>(PAID_FEATURES.map((f) => f.id));
export function isPaidFeature(id: string): id is PaidFeatureId {
  return PAID_IDS.has(id);
}

/** An id the gate answers for (any of the three lists). */
export function isGatedPageId(id: string): id is GatedPageId {
  return CUSTOM_PAGES.some((p) => p.id === id) || PAID_IDS.has(id) || isToolsOnlyPageId(id);
}

/** The page or feature behind an id, for its label and its href. A Classic sellable page wins over a new-plan
 *  entry of the same id (only the retired deck page shares one, and it is not in CUSTOM_PAGES). */
export function gatedPage(id: GatedPageId): GatedPage | null {
  return CUSTOM_PAGES.find((p) => p.id === id) ?? PAID_FEATURES.find((f) => f.id === id) ?? TOOLS_PAGES.find((t) => t.id === id) ?? null;
}

/** How a Classic shop reads a gated id: a new-plan id through classicEquivalent (null = not this gate's to close),
 *  any other id as itself. */
export function classicPageId(id: GatedPageId): CustomPageId | PaidFeatureId | null {
  return isToolsOnlyPageId(id) ? classicEquivalent(id) : (id as CustomPageId | PaidFeatureId);
}

/** Addresses under an add-on's prefix that belong to the BASE workspace: the
 *  old Company → Subscription link (a redirect to /dashboard/subscription) and
 *  the team list, which /dashboard/settings/team serves to every plan anyway.
 *  Also the old inventory boards, which the middleware redirects to each trade's
 *  inventory — that page sits under its estimator and is locked with it (2026-10-10). */
const BASE_EXCEPTIONS = [
  "/dashboard/company/subscription",
  "/dashboard/company/team",
  "/dashboard/roof-estimator/board",
  "/dashboard/fence-estimator/board",
  "/dashboard/hvac-estimator/board",
  "/dashboard/hvac-estimator/services",
];

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** The add-on page a path opens, or null for the base workspace. Longest
 *  matching prefix wins across every page's href and aliases. */
export function pageForPath(pathname: string): GatedPage | null {
  const path = pathname.split("?")[0];
  let best: { page: GatedPage | null; len: number } = { page: null, len: -1 };
  for (const ex of BASE_EXCEPTIONS) {
    if (underPrefix(path, ex) && ex.length > best.len) best = { page: null, len: ex.length };
  }
  for (const page of [...CUSTOM_PAGES, ...PAID_FEATURES, ...TOOLS_PAGES]) {
    for (const prefix of [page.href, ...page.aliases]) {
      if (prefix && underPrefix(path, prefix) && prefix.length > best.len) best = { page, len: prefix.length };
    }
  }
  return best.page;
}

/** What every custom plan includes before a single add-on is picked. */
export const CUSTOM_BASE_FEATURES = [
  "Dashboard, clients & projects",
  "Manual proposal builder",
  "Invoices & online payments",
  "Jobs, messages & financials",
];

/** Pages no longer sold but still read off a stored selection, so a plan that holds one keeps its price.
 *  The Deck estimator (2026-10-19): not sold as a page any more — Deck Studio is its own $79/month add-on on
 *  any plan (lib/deckAddon). A stored selection still reads (the plan keeps its price) and counts as the add-on
 *  bought as a page: the whole Deck Studio, no second add-on line (owner, 2026-10-20 — lib/editions). */
export const CUSTOM_DECK_PAGE: CustomPageId = "deck-estimator";
const RETIRED_PAGES: readonly CustomPageId[] = [CUSTOM_DECK_PAGE];

const VALID = new Set<string>([...CUSTOM_PAGES.map((p) => p.id), ...RETIRED_PAGES]);

/** Drop anything that is not a real add-on id, and de-duplicate. */
export function normalizeCustomPages(pages: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(pages)) return [];
  const out: string[] = [];
  for (const p of pages) {
    const id = String(p);
    if (VALID.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Monthly price in cents for a selection. Yearly is ten of these. */
export function customPriceCents(
  pages: readonly string[] | null | undefined,
  interval: "MONTH" | "YEAR" = "MONTH",
): number {
  const monthly = CUSTOM_BASE_CENTS + normalizeCustomPages(pages).length * CUSTOM_PAGE_CENTS;
  return interval === "YEAR" ? monthly * CUSTOM_YEAR_MULTIPLIER : monthly;
}

/** The slug the rest of the app recognises for this plan. */
export const CUSTOM_PLAN_SLUG = "custom";

/** WHAT A CUSTOM PLAN IS ENTITLED TO, beyond its pages (owner, 2026-10-06):
 *  Professional's limits (the "professional" catalog row's limitsJson —
 *  workers, seats, proposals…) and Professional's feature tier (SMS
 *  allowance, the company's own texting number), whatever pages it holds.
 *  Before this the custom plan had no catalog row, so every limit read as
 *  unlimited and its tier as FREE. */
export const CUSTOM_PLAN_TIER = "PROFESSIONAL" as const;
export const CUSTOM_PLAN_LIMITS_SLUG = "professional";

/** Trial length when nothing has been set in /admin/plans. The admin value
 *  lives in SyncState (lib/customPlanConfig) because the custom plan has no
 *  PricingPlan row to hold a trialDays column; this is the client-safe floor
 *  the signup step labels itself with until the server answers. */
export const DEFAULT_CUSTOM_TRIAL_DAYS = 7;

// ── Access, derived from the selection ──────────────────────────────────────
// Pure helpers, shared by the server gate (lib/customPageAccess) and the nav
// filters, which are client components. The DB read stays server-side; what a
// selection MEANS is decided in exactly one place, here.

/** The add-on hrefs a custom-plan org did NOT buy — the list every gate and
 *  nav filter blocks on. Anything not in CUSTOM_PAGES is base and never here. */
/** A marker the blocked list carries when the org's plan has LAPSED
 *  (lib/planStatus — cancelled, unpaid, expired, a card-less trial run out):
 *  every add-on is closed because the plan ended, not because it was not
 *  bought, and the gate says so (upgrade-gate). Not a page href, so the nav
 *  and isCustomBlockedPath never match it. */
export const PLAN_ENDED_MARK = "#plan-ended";

export function blockedCustomHrefs(bought: readonly string[] | null | undefined): string[] {
  const have = new Set(normalizeCustomPages(bought));
  return [
    ...CUSTOM_PAGES.filter((p) => !have.has(p.id)).map((p) => p.href),
    // A new-plan page with a Classic answer is blocked with it: the blueprint estimator with Smart Proposal.
    ...classicTwinHrefs((id) => !have.has(id)),
  ];
}

/** The hrefs of the new-plan pages a Classic shop answers through a page it may not hold (classicEquivalent). */
function classicTwinHrefs(blocked: (id: string) => boolean): string[] {
  return TOOLS_PAGES.flatMap((t) => {
    const twin = classicEquivalent(t.id);
    return t.href && twin && blocked(twin) ? [t.href] : [];
  });
}

/** What a LAPSED plan blocks (lib/planStatus — the Free plan among them): every add-on page and every paid
 *  feature that has a page of its own (and the blueprint estimator, Smart Proposal's). The gate's list carries
 *  PLAN_ENDED_MARK beside these. `tools`: a new-plan shop's — its own pages close too. */
export function lapsedBlockedHrefs(tools = false): string[] {
  return [
    ...CUSTOM_PAGES.map((p) => p.href),
    ...PAID_FEATURES.flatMap((f) => (f.href ? [f.href] : [])),
    ...(tools ? TOOLS_PAGES.flatMap((t) => (t.href ? [t.href] : [])) : classicTwinHrefs(() => true)),
  ];
}

/** The hrefs a new-plan shop may NOT open: every gated page with a page of its own that `owned` lacks, and the
 *  TOOLS_MARK that tells the menu and the gate the shop is on the new plans. */
export function toolsBlockedHrefs(owned: ReadonlySet<string> | readonly string[]): string[] {
  const has = (id: string) => (Array.isArray(owned) ? (owned as readonly string[]).includes(id) : (owned as ReadonlySet<string>).has(id));
  const all: Array<{ id: string; href: string | null }> = [...CUSTOM_PAGES, ...PAID_FEATURES, ...TOOLS_PAGES];
  return [...new Set(all.filter((p) => p.href && !has(p.id)).map((p) => p.href as string)), TOOLS_MARK];
}

/** WHAT THE COMPLIMENTARY PLAN BLOCKS (lib/compPlan, owner 2026-11-19): every gated page with a page of its own but
 *  the ones the plan opens (Calendar, Company), the base pages it closes (CRM, Projects, Jobs…), and COMP_MARK — the
 *  menu draws these rows with a padlock and a closed address shows the tool's preview. */
export function compBlockedHrefs(): string[] {
  const open = new Set<string>(COMP_OPEN_PAGES);
  const gated: Array<{ id: string; href: string | null }> = [...CUSTOM_PAGES, ...PAID_FEATURES, ...TOOLS_PAGES];
  return [...new Set([...gated.filter((p) => p.href && !open.has(p.id)).map((p) => p.href as string), ...COMP_CLOSED_PAGES.map((p) => p.href)]), COMP_MARK];
}

/** Whether a path opens a page in the blocked list (the hrefs
 *  blockedCustomHrefs returns). The path is resolved to its page first —
 *  aliases and handheld URLs included, longest prefix wins — so an alias is
 *  blocked exactly when the page it opens is. A complimentary company's list (COMP_MARK) also closes base pages
 *  no other plan gates, resolved the same way (lib/compPlan compClosedPageForPath). */
export function isCustomBlockedPath(
  blocked: readonly string[] | null | undefined,
  pathname: string,
): boolean {
  if (!blocked?.length) return false;
  const page = pageForPath(pathname);
  if (page?.href && blocked.includes(page.href)) return true;
  if (!blocked.includes(COMP_MARK)) return false;
  const closed = compClosedPageForPath(pathname);
  return Boolean(closed && blocked.includes(closed.href));
}

/* WHAT THE CUSTOM PLAN TICKS on the compare matrix (subscription page).
   The matrix rows are the catalog's benefit strings; the custom plan is base
   + pages, so each is mapped to the row it opens. Lower-cased to match the
   matrix's own lookup. If a benefit is renamed in /admin/plans, rename it
   here too or its tick goes missing — the matrix is text-keyed. */
const CUSTOM_BASE_ROWS = [
  "proposal management",
  "client management",
  "crm",
  "financials",
  "messages",
  "1 user",
  // The paid features (2026-11-09, PAID_FEATURES): a Custom plan holds them all.
  "ai operator & smartbook",
  "projects: stages, buying & crew tools",
];
const CUSTOM_PAGE_ROWS: Record<string, string[]> = {
  "smart-proposal": ["smart proposal generation"],
  "roof-estimator": ["roof estimator"],
  "fence-estimator": ["fence estimator"],
  "video-estimator": ["video estimator"],
  "hvac-estimator": ["hvac estimator"],
  "deck-estimator": ["deck estimator"],
  calendar: ["calendar"],
  leads: ["free leads"],
  workers: ["workers management"],
  company: [],
  phone: ["ai phone answering"],
};

/** Rows a custom plan with these pages includes (lower-cased). */
export function customPlanIncludes(pages: readonly string[] | null | undefined): Set<string> {
  const out = new Set<string>(CUSTOM_BASE_ROWS);
  for (const id of normalizeCustomPages(pages)) {
    for (const row of CUSTOM_PAGE_ROWS[id] ?? []) out.add(row);
  }
  return out;
}

/** Rows that a custom plan COULD add (any page's row), lower-cased. */
export function customPlanAddable(): Set<string> {
  const out = new Set<string>();
  for (const rows of Object.values(CUSTOM_PAGE_ROWS)) for (const r of rows) out.add(r);
  return out;
}
