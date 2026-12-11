// THE TOOL THE VISITOR CAME FOR, MARKED ON EVERY PLAN (owner, 2026-10-14:
// "a roofer comes from the roofing ad, scrolls the plans, and with so much in
// every plan he doesn't see the roof estimator — highlight it for him; same
// for HVAC, fence, and the ads we'll run for Smart Proposal, blueprints, the
// AI desk and Deck Studio").
//
// Pure and client-safe. One map from an ad's tool to the feature line it
// sells; the plan surfaces (the landing's pricing, /pricing, the signup plan
// step, Subscription and Upgrade in the app) pin that line to the top of
// every card and mark it, and say so when a plan lacks it.
//
// Where the tool comes from, in order: the link's own `?tool=` (an ad for a
// tool), else the trade the landing was opened on (`?industry=roofing` means
// the roof estimator), else nothing — a visitor with no ad behind them sees
// the plans as they are. The landing remembers it for 30 days in a cookie
// beside the trade; the signup writes it on the company (SyncState, no
// schema change), so the Subscription page keeps marking it for the trial.

import { deckAddonPriceWords } from "@/lib/deckAddon";
import { CUSTOM_PLAN_SLUG, type CustomPageId } from "@/lib/customPlan";

export type SpotlightTool = "roof" | "hvac" | "fence" | "smart" | "blueprint" | "aidesk" | "deck";

export const SPOTLIGHT_TOOLS: readonly SpotlightTool[] = ["roof", "hvac", "fence", "smart", "blueprint", "aidesk", "deck"];

export const SPOTLIGHT_COOKIE = "jf_tool";
export const SPOTLIGHT_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days, the trade cookie's life

export interface SpotlightDef {
  /** The tool's name as the sheet says it. */
  label: string;
  /** "the Roof estimator" — mid-sentence. */
  the: string;
  /** Who the ad speaks to: "roofers". */
  who: string;
  /** Finds the feature line that sells this tool, however the catalog words it. */
  match: RegExp;
  /** The landing trades whose ads mean this tool, by variant key. */
  trades: readonly string[];
  /** Other spellings a link may carry. */
  aliases: readonly string[];
}

export const SPOTLIGHT: Record<SpotlightTool, SpotlightDef> = {
  roof: { label: "Roof estimator", the: "the Roof estimator", who: "roofers", match: /\broof(ing)?\b/i, trades: ["roofing"], aliases: ["roofing", "roof-estimator", "roofer"] },
  hvac: { label: "HVAC estimator", the: "the HVAC estimator", who: "HVAC shops", match: /\bhvac\b|heat pump|furnace/i, trades: ["hvac"], aliases: ["hvac-estimator", "heating", "cooling"] },
  fence: { label: "Fence estimator", the: "the Fence estimator", who: "fence builders", match: /\bfenc(e|ing)\b/i, trades: ["fencing"], aliases: ["fencing", "fence-estimator"] },
  smart: { label: "Smart Proposal", the: "Smart Proposal", who: "contractors who write proposals", match: /smart proposal|smart estimat|proposal generation|ai proposal/i, trades: [], aliases: ["smart-proposal", "smartproposal", "proposal", "smart-estimator"] },
  blueprint: { label: "Blueprint estimator", the: "the Blueprint estimator", who: "builders working from plans", match: /blueprint|from plans|plan set/i, trades: [], aliases: ["blueprints", "blueprint-estimator", "plans"] },
  aidesk: { label: "AI desk", the: "the AI desk", who: "shops that miss calls", match: /ai desk|ai phone|phone answering|receptionist|answers (the|every) call/i, trades: [], aliases: ["ai-desk", "desk", "phone", "receptionist"] },
  deck: { label: "Deck Studio", the: "Deck Studio", who: "deck builders", match: /deck studio|\bdeck(s|ing)?\b/i, trades: ["decking"], aliases: ["decking", "deck-studio", "decks"] },
};

/* THE NEW PLANS' AD KEYS (Base + Tools, part 4 — owner, 2026-11-10). Five tools sold on the new plans get ads of their
   own: video, texting, Smart CRM, Home Builder, Remodeler (AI Operator's key went with it, owner 2026-11-12: not launched
   yet — `?tool=operator` is no tool). They are NOT SpotlightTools: every Classic
   surface parses `?tool=` with parseSpotlightTool below, which never returns them, so a Classic card, banner, sign-up
   or Subscription page treats `?tool=video` exactly as it treats no tool at all. Only the new plans' surfaces read
   them, through parseAdTool (lib/toolPlans/shared toolForAdKey turns a key into the main tool). */
export type ToolsAdKey = "video" | "texting" | "crm" | "home-builder" | "remodeler" | "lawn";
/** Any ad's `?tool=` key: today's (Classic) or one of the new plans'. */
export type AdTool = SpotlightTool | ToolsAdKey;

export const TOOLS_AD_KEYS: readonly ToolsAdKey[] = ["video", "texting", "crm", "home-builder", "remodeler", "lawn"];

/** Labels and spellings. The spellings carry each tool's own id (smartcrm, builder), so `?tool=<id>` finds it too. */
export const TOOLS_AD: Record<ToolsAdKey, { label: string; aliases: readonly string[] }> = {
  video: { label: "Video estimator", aliases: ["video-estimator", "videos"] },
  texting: { label: "Text messaging", aliases: ["text", "texts", "sms", "text-messaging"] },
  crm: { label: "Smart CRM", aliases: ["smartcrm", "smart-crm"] },
  "home-builder": { label: "Home Builder", aliases: ["builder", "homebuilder", "new-construction"] },
  remodeler: { label: "Remodeler", aliases: ["remodel", "remodeling"] },
  // Yard and Lawn Works (a tool of the new plans since 2026-11-20).
  lawn: { label: "Yard and Lawn Works", aliases: ["yard", "lawn-care", "lawncare", "landscaping", "lawn-estimator", "yard-and-lawn-works"] },
};

/** `?tool=` for the new plans: a Classic key or spelling first (exactly as parseSpotlightTool reads it), then the new
 *  plans' keys and spellings. Anything else is nothing. */
export function parseAdTool(raw: string | string[] | null | undefined): AdTool | undefined {
  const classic = parseSpotlightTool(raw);
  if (classic) return classic;
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (!v) return undefined;
  return TOOLS_AD_KEYS.find((key) => v === key || TOOLS_AD[key].aliases.includes(v));
}

/**
 * THE AD KEY A SIGN-UP KEEPS (Base + Tools, part 5): the first of the candidates that is any ad's key or spelling —
 * a Classic key as parseSpotlightTool reads it, else one of the new plans' keys — as its key ("smartcrm" → "crm").
 * What the sign-up stores and carries (the emailed-code draft, the pending sign-up's landingTool, the Google
 * return's `?tool=`, the 30-day cookie the Google button leaves), so a new plans' ad survives the round trip and the
 * card page opens on its tool (lib/toolPlans/cards mainToolFor). Every Classic reader parses the stored key with
 * parseSpotlightTool, which never returns a new key: for a Classic surface a kept "video" is no tool at all.
 */
export function keptAdTool(...candidates: Array<string | null | undefined>): AdTool | undefined {
  for (const c of candidates) {
    const key = parseAdTool(c);
    if (key) return key;
  }
  return undefined;
}

/** The new plans' read of a visit: the link's `?tool=` (any ad key), else the landing trade's own tool. */
export function adToolFor(input: { tool?: string | string[] | null; industry?: string | null }): AdTool | null {
  return parseAdTool(input.tool) ?? spotlightFromTrade(input.industry) ?? lawnFromTrade(input.industry) ?? null;
}

/** The lawn & landscape landing sells Yard and Lawn Works (its ads and its film, 2026-12-11), a new plans' tool — so
 *  only the new plans read it here; Classic's spotlightFromTrade never returns it. */
const lawnFromTrade = (industry: string | null | undefined): AdTool | undefined =>
  industry?.trim().toLowerCase() === "landscaping" ? "lawn" : undefined;

/** `?tool=` on a link: a key, or one of its spellings; anything else is nothing. */
export function parseSpotlightTool(raw: string | string[] | null | undefined): SpotlightTool | undefined {
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (!v) return undefined;
  for (const key of SPOTLIGHT_TOOLS) {
    if (v === key || SPOTLIGHT[key].aliases.includes(v)) return key;
  }
  return undefined;
}

/** The tool a landing trade's ad is selling: "roofing" / "Roofing" → roof. */
export function spotlightFromTrade(industry: string | null | undefined): SpotlightTool | undefined {
  const v = industry?.trim().toLowerCase();
  if (!v) return undefined;
  for (const key of SPOTLIGHT_TOOLS) {
    const def = SPOTLIGHT[key];
    if (def.trades.includes(v) || def.trades.some((t) => t.replace(/ing$/, "") === v.replace(/ing$/, ""))) return key;
  }
  return undefined;
}

/** What to mark, from everything the visit carried. The tool wins over the trade. */
export function spotlightFor(input: { tool?: string | string[] | null; industry?: string | null }): SpotlightTool | null {
  return parseSpotlightTool(input.tool) ?? spotlightFromTrade(input.industry) ?? null;
}

/** The feature line that sells the tool, out of the plans' shared rows; null when no plan lists it — and always for a
 *  tool sold as an add-on (no plan carries it, whatever a feature line says). */
export function spotlightRow(rows: readonly string[], tool: SpotlightTool | null | undefined): string | null {
  if (!tool || isAddOnTool(tool)) return null;
  const def = SPOTLIGHT[tool];
  return rows.find((r) => def.match.test(r)) ?? null;
}

/** The rows with the tool's line first; the rest in their order. */
export function withSpotlightFirst(rows: readonly string[], tool: SpotlightTool | null | undefined): string[] {
  const hit = spotlightRow(rows, tool);
  if (!hit) return [...rows];
  return [hit, ...rows.filter((r) => r !== hit)];
}

/* ONE TRADE, ONE ESTIMATOR (owner, 2026-11-07: "a visitor who came for ONE trade sees only that trade's estimator in
   the plan cards"). The trade tools are roof, hvac, fence and deck. A visitor whose spotlight is one of them sees only
   that one among them — the other trade rows are hidden (for roof / hvac / fence also the Deck Studio add-on line and
   panel; a deck visitor keeps the add-on, pinned — it is what they came for; owner 2026-11-07: "deck joins the
   narrowing set"); every row that is not a trade tool stays. Smart, blueprint, aidesk, or no spotlight: every row, as
   before. Rows are found by the SPOTLIGHT map's own match, never by free text. Public plan cards only (landing,
   /pricing, the signup plan step); Subscription and Upgrade in the app keep every row. */
const TRADE_TOOLS: readonly SpotlightTool[] = ["roof", "hvac", "fence", "deck"];
const NARROWING: ReadonlySet<SpotlightTool> = new Set<SpotlightTool>(TRADE_TOOLS);

/** Whether a trade tool's line shows for this visitor (any non-trade tool always does). */
export function showsTool(tool: SpotlightTool, spotlight: SpotlightTool | null | undefined): boolean {
  if (!spotlight || !NARROWING.has(spotlight)) return true;
  return tool === spotlight || !TRADE_TOOLS.includes(tool);
}

/** The rows a visitor sees: minus the other trades' estimator rows when the spotlight narrows. A row that also
 *  matches the spotlighted tool stays. Order kept. */
export function visibleRows(rows: readonly string[], spotlight: SpotlightTool | null | undefined): string[] {
  if (!spotlight || !NARROWING.has(spotlight)) return [...rows];
  const own = SPOTLIGHT[spotlight].match;
  return rows.filter((r) => own.test(r) || !TRADE_TOOLS.some((t) => t !== spotlight && SPOTLIGHT[t].match.test(r)));
}

/* NARROWING ONLY DURING THE AD VISIT (owner, 2026-11-07). The 30-day SPOTLIGHT_COOKIE keeps the pinned row and the
   banner; hiding the other trades happens only while the visit that carried the ad lasts: the page's own URL says
   roof / hvac / fence / deck (`?industry=` or `?tool=`), or this SESSION cookie (no max-age — it dies with the browser),
   written by such a visit, names the same tool. A plain visit in a new browser session shows every row again. */
export const SPOTLIGHT_VISIT_COOKIE = "jf_tool_visit";

/** Does the list narrow? `fromUrl` is the spotlight the page's own URL carried (spotlightFor on the query only). */
export function spotlightNarrows(spotlight: SpotlightTool | null | undefined, fromUrl: SpotlightTool | null | undefined, visitCookie: string | null | undefined): boolean {
  if (!spotlight || !NARROWING.has(spotlight)) return false;
  return fromUrl === spotlight || parseSpotlightTool(visitCookie) === spotlight;
}

/** In the browser: remember the ad visit for this browser session (only a narrowing tool is written). */
export function rememberSpotlightVisit(fromUrl: SpotlightTool | null | undefined): void {
  if (!fromUrl || !NARROWING.has(fromUrl) || typeof document === "undefined") return;
  try {
    document.cookie = `${SPOTLIGHT_VISIT_COOKIE}=${fromUrl}; path=/; samesite=lax`;
  } catch {
    /* cookies blocked — the next page simply shows every row */
  }
}

/**
 * THE ROWS A PUBLIC PLAN CARD DRAWS (owner, 2026-11-07: "the spotlighted row is always there"). The other trades are
 * hidden while `narrow` holds; the spotlighted tool's row is pinned first — the catalog's own line when the SPOTLIGHT
 * map finds one, else a row under the tool's canonical label — and its mark comes from the gate (spotlightInPlan),
 * never from the text. An add-on tool (Deck Studio) has no plan row: its add-on line is the cards' own.
 */
export function planCardRows(rows: readonly string[], spotlight: SpotlightTool | null | undefined, narrow: boolean): { rows: string[]; spot: string | null } {
  const shown = visibleRows(rows, narrow ? spotlight : null);
  if (!spotlight || isAddOnTool(spotlight)) return { rows: shown, spot: null };
  const spot = spotlightRow(shown, spotlight) ?? SPOTLIGHT[spotlight].label;
  return { rows: [spot, ...shown.filter((r) => r !== spot)], spot };
}

const andList = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The banner over the plan cards (public and the in-app Upgrade page): which of these plans carry the tool, by the gate. */
export function spotlightBanner(tool: SpotlightTool, plans: readonly { slug: string; name: string; customPages?: readonly string[] | null }[]): string {
  const def = SPOTLIGHT[tool];
  const addOn = ADD_ON[tool];
  if (addOn) return `You came for ${def.the} — ${addOn}.`;
  const carry = plans.filter((p) => spotlightInPlan(tool, p));
  if (carry.length === plans.length) return `You came for ${def.the} — it's in every plan.`;
  if (!carry.length) return `You came for ${def.the} — it isn't in these plans.`;
  return `You came for ${def.the} — it's in ${andList(carry.map((p) => p.name))}.`;
}

/** Tools sold as an add-on to any plan, never by a plan: the Deck Studio (owner-locked 2026-10-20 — the free trial
 *  holds it, then $79/month on any plan; lib/deckAddon). */
const ADD_ON: Partial<Record<SpotlightTool, string>> = { deck: `the trial includes it, then it's ${deckAddonPriceWords("MONTH")} on any plan` };

export function isAddOnTool(tool: SpotlightTool): boolean {
  return ADD_ON[tool] !== undefined;
}

export const SPOTLIGHT_TAG = "The tool you came for";
export const SPOTLIGHT_MISSING = "Not in this plan";

/** The page each tool opens (lib/customPlan CUSTOM_PAGES; the blueprint estimator is Smart Proposal's). */
const SPOTLIGHT_PAGE: Record<SpotlightTool, CustomPageId> = {
  roof: "roof-estimator",
  hvac: "hvac-estimator",
  fence: "fence-estimator",
  smart: "smart-proposal",
  blueprint: "smart-proposal",
  aidesk: "phone",
  deck: "deck-estimator",
};

/**
 * IS THE TOOL IN THIS PLAN — read off the real gates, never the card's text (owner, 2026-10-26 — audit §7). Every
 * catalog plan opens every page (lib/customPageAccess: readCustomPages is null off the Custom plan), so the tool is
 * in Starter, Professional and Advanced alike. "Not in this plan" is only ever Deck Studio — an add-on, never a
 * plan's (lib/editions hasEdition) — and a Custom plan's page it did not buy. The feature lines stay display.
 */
export function spotlightInPlan(tool: SpotlightTool, plan: { slug: string; customPages?: readonly string[] | null }): boolean {
  if (isAddOnTool(tool)) return false;
  if (plan.slug.toLowerCase() !== CUSTOM_PLAN_SLUG) return true;
  return Boolean(plan.customPages?.includes(SPOTLIGHT_PAGE[tool]));
}
