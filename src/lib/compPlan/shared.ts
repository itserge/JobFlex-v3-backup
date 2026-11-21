// THE COMPLIMENTARY PLAN (owner, 2026-11-19: "a complimentary subscription plan … minimum tools … to get a lot of
// users and then from there they can switch to a paid subscription … no card needed … not for lifetime, for 2 years
// … only from the advertisement landing page … the rest keep locked with preview").
//
// WHAT IT IS. A company that signs up on the offer's landing page (/thanksgiving) gets, for two years and with no
// card: manual proposals (ten new ones a month), Clients, Calendar, Company setup (logo and address for its
// proposals), Financials, Tutorials, Settings and the Subscription page. One person — the owner. Every other page is
// drawn in the menu with a padlock and opens a PREVIEW of the tool (what it does, its tutorial, what it costs) with
// one button to the plans.
//
// HOW IT IS HELD. Two records, no schema change:
//   · the MARK — SyncState `compPlan:<orgId>` (CompRecord: the offer, the day it started, the day it ends). It is the
//     company's for the whole two years, whatever happens to its subscription in between;
//   · the Subscription row a sign-up starts with — plan "COMPLIMENTARY", status FREE, provider MANUAL, no Stripe ids.
//     FREE on purpose: lib/planStatus closes every paid door for it exactly as for a cancelled company (texts, the
//     paid lookups, the AI, every add-on page), and only what is listed HERE is opened again — the page gate
//     (lib/customPageAccess) and the limits (lib/limitsEngine). Nothing paid falls open by accident.
//
// THE SAFETY NET. While the mark is live, a company whose paid plan or trial ENDS is back on the complimentary plan,
// not on the Free plan: trying a paid plan costs it nothing it had. On a live paid plan or trial the mark is silent.
// When the two years are over the mark stops answering and the company is on the Free plan like any other.
//
// NOT ON THE PRICE LIST. The plan has no catalog row and no card on any pricing surface (the landing, /pricing, the
// sign-up, the Subscription page's plans): the offer's landing page is the only way in (actions/signupCheckout
// finishComplimentarySignup refuses a sign-up that did not start there).
//
// Database-free and client-safe: the screens and the server share it. The reads are in ./server.

import type { PlanLimits } from "@/lib/planLimits";

/** Subscription.plan of a company that signed up on the offer. */
export const COMP_PLAN_SLUG = "COMPLIMENTARY";
/** How the plan is named on every screen. */
export const COMP_PLAN_NAME = "Complimentary";
/** How long it lasts from the day of the sign-up. */
export const COMP_YEARS = 2;
/** The offer a sign-up carries from the landing page (the pending sign-up's `offer`). */
export const COMP_OFFER = "thanksgiving";
export const COMP_OFFER_TITLE = "Thanksgiving Complimentary plan";
/** The landing page — the only way in. */
export const COMP_LANDING_PATH = "/thanksgiving";
/** THE VISIT IS THE OFFER'S (2026-11-19): left by the landing page — as it opens, and again by its buttons — for half
 *  an hour. With it a new Google address comes back to the page (lib/googleSignup googleSignupReturnUrl), and the
 *  ordinary sign-up page offers the way back and can finish a proven sign-up as a complimentary one
 *  (components/v3/comp-landing/comp-offer-bar). Never a secret: the page is public; it only keeps a visitor who came
 *  for the complimentary plan from being walked through the plan step and the card page. */
export const COMP_OFFER_COOKIE = "jf_offer";
export const COMP_OFFER_COOKIE_S = 30 * 60;
/** New proposals a month. */
export const COMP_PROPOSALS_MONTH = 10;

export const COMP_KEY_PREFIX = "compPlan:";
export const compKey = (organizationId: string) => `${COMP_KEY_PREFIX}${organizationId}`;

/** The mark in the blocked list (lib/customPageAccess getBlockedCustomPages): the company is on the complimentary
 *  plan — the menu draws the closed rows with a padlock and a closed address shows the tool's preview. Not a page
 *  href, so no path ever matches it. */
export const COMP_MARK = "#complimentary";

export interface CompRecord {
  v: 1;
  offer: string;
  /** ISO: the day the company got the plan. */
  since: string;
  /** ISO: two years on. */
  endsAt: string;
  /** ISO: the moment the company's FIRST paid plan started (its trial counts) — written once, never moved
   *  (./server markCompPaidStart). From it the statistics count the company (./stats); absent = nothing bought yet. */
  paidAt?: string;
}

export function compEndsAt(since: Date): Date {
  const d = new Date(since.getTime());
  d.setUTCFullYear(d.getUTCFullYear() + COMP_YEARS);
  return d;
}

export function newCompRecord(now: Date, offer: string = COMP_OFFER): CompRecord {
  return { v: 1, offer, since: now.toISOString(), endsAt: compEndsAt(now).toISOString() };
}

/** The stored mark, or null for anything that is not one. */
export function parseCompRecord(raw: string | null | undefined): CompRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<CompRecord> | null;
    if (!r || typeof r !== "object") return null;
    if (typeof r.since !== "string" || typeof r.endsAt !== "string") return null;
    if (!Number.isFinite(Date.parse(r.since)) || !Number.isFinite(Date.parse(r.endsAt))) return null;
    const paidAt = typeof r.paidAt === "string" && Number.isFinite(Date.parse(r.paidAt)) ? r.paidAt : undefined;
    return { v: 1, offer: typeof r.offer === "string" && r.offer ? r.offer : COMP_OFFER, since: r.since, endsAt: r.endsAt, ...(paidAt ? { paidAt } : {}) };
  } catch {
    return null;
  }
}

/** The two years are still running. */
export function compLive(rec: CompRecord | null | undefined, now: Date = new Date()): boolean {
  return !!rec && Date.parse(rec.endsAt) > now.getTime();
}

export function isCompSlug(plan: string | null | undefined): boolean {
  return (plan ?? "").trim().toUpperCase() === COMP_PLAN_SLUG;
}

/** The Subscription row is the one a complimentary sign-up starts with and nothing was ever bought on it: no Stripe
 *  customer, no Stripe subscription. Such a company has had no trial and no subscription (lib/trialEligibility), and
 *  the trial statistics leave it out until it starts a paid plan (./server compOnlyOrgIds). */
export function isCompOnlyRow(sub: { plan?: string | null; externalSubId?: string | null; externalCustomerId?: string | null } | null | undefined): boolean {
  return !!sub && isCompSlug(sub.plan) && !sub.externalSubId && !sub.externalCustomerId;
}

/**
 * THE GIVEAWAY'S OWN ADS (owner, 2026-11-19: "do not count complimentary accounts into the statistic … separate
 * totally … cost per customer"). An ad campaign that sells the complimentary plan buys free accounts, not customers, so
 * its spend, its clicks and its visitors are kept out of the cost per sign-up and the cost per customer, beside the
 * accounts it brings. THE RULE IS THE CAMPAIGN'S NAME: one that says Complimentary, Thanksgiving or Giveaway. Nothing
 * else about a campaign is read — name it so in Meta and it is kept apart; rename it and it is counted again from
 * the next read.
 */
export const COMP_CAMPAIGN_WORDS = ["complimentary", "thanksgiving", "giveaway"] as const;
export function isCompCampaignName(name: string | null | undefined): boolean {
  const n = (name ?? "").toLowerCase();
  return COMP_CAMPAIGN_WORDS.some((w) => n.includes(w));
}

/** The same question asked of the database (Prisma): the Subscription row a complimentary sign-up wrote, untouched. */
export const COMP_ONLY_SUB = { plan: COMP_PLAN_SLUG, externalSubId: null, externalCustomerId: null } as const;
/** …and of an Organization: `where: { NOT: COMP_ONLY_ORG }` leaves the complimentary-only companies out. */
export const COMP_ONLY_ORG = { subscription: { is: COMP_ONLY_SUB } } as const;

// ── what the plan opens ──────────────────────────────────────────────────────

/** The gated pages (lib/customPlan ids) the plan opens; every other gated page and paid feature is closed. */
export const COMP_OPEN_PAGES = ["calendar", "company"] as const;

/**
 * THE PLAN'S OWN CEILINGS (lib/limitsEngine). Ten new proposals a month; the owner alone (no team seats, no
 * workers, no managers); nothing that costs JobFlex money per use (the estimators' model runs, roof measurements,
 * Manual J, the AI desk, the Operator, review requests). Clients and calendar entries are not capped — the more of
 * its business a company keeps here, the more it has to gain from the paid tools. Jobs, projects and leads are not
 * capped either: their pages are closed, and a ceiling there would only stop what an accepted proposal or a public
 * form creates by itself.
 */
export const COMP_LIMITS: PlanLimits = {
  proposalsCreated: COMP_PROPOSALS_MONTH,
  workers: 0,
  teamSeats: 0,
  managers: 0,
  estimatorUses: 0,
  hvacEstimates: 0,
  roofMeasurements: 0,
  manualJReports: 0,
  aiPhoneCalls: 0,
  deskMinutes: 0,
  reviewRequests: 0,
  assistantCommands: 0,
};

/** The base-workspace pages the plan closes — pages no other plan gates (a cancelled company keeps them), so the
 *  page gate's lists (lib/customPlan) do not carry them. Closed at their address by the layouts and drawn locked in
 *  the menu; their data stays, and opens with a paid plan. */
export interface CompClosedPage {
  id: string;
  label: string;
  href: string;
  /** Every other address that opens the same page (the handheld URLs). */
  aliases: string[];
}

export const COMP_CLOSED_PAGES: readonly CompClosedPage[] = [
  { id: "crm", label: "CRM", href: "/dashboard/crm", aliases: ["/mobile-crm-v2"] },
  { id: "projects", label: "Projects", href: "/dashboard/projects", aliases: ["/mobile-projects-v2", "/mobile-project-detail-v2"] },
  { id: "jobs", label: "Jobs", href: "/dashboard/jobs", aliases: ["/mobile-jobs-v2", "/mobile-job-detail-v1"] },
  { id: "booking", label: "Online booking", href: "/dashboard/booking", aliases: [] },
  { id: "reviews", label: "Reviews", href: "/dashboard/reviews", aliases: ["/mobile-reviews-v2"] },
  { id: "trade", label: "Trade board", href: "/dashboard/trade", aliases: ["/mobile-trade-v2", "/trade-services"] },
  { id: "reports", label: "Reports", href: "/dashboard/reports", aliases: ["/mobile-reports-v2"] },
];

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** The base page the plan closes that a path opens (longest prefix), or null. */
export function compClosedPageForPath(pathname: string): CompClosedPage | null {
  const path = pathname.split("?")[0];
  let best: CompClosedPage | null = null;
  let len = -1;
  for (const page of COMP_CLOSED_PAGES) {
    for (const prefix of [page.href, ...page.aliases]) {
      if (underPrefix(path, prefix) && prefix.length > len) {
        best = page;
        len = prefix.length;
      }
    }
  }
  return best;
}

// ── the preview a closed page shows ──────────────────────────────────────────

/** What sells the tool: the smallest paid plan, the team plan, or a tool added to a paid plan. */
export type CompComesWith = "basic" | "professional" | "tool";

export interface CompPreview {
  /** The page's name as the menu prints it. */
  label: string;
  /** One sentence: what the tool does for the contractor. */
  line: string;
  /** Three things it does, each a short line. */
  points: readonly [string, string, string];
  /** The tutorial that shows it working (lib/tutorials/catalog slug), when one is filmed. */
  tutorial: string | null;
  comes: CompComesWith;
  /** The tool's id on the new plans (lib/toolPlans/shared ToolId) when `comes` is "tool" — its price is read from it. */
  tool?: string;
}

/** By the menu row's address (the gated page's href, or a closed base page's). */
export const COMP_PREVIEWS: Readonly<Record<string, CompPreview>> = {
  "/dashboard/leads": {
    label: "Leads",
    line: "Every new lead in one list — from your website, your ads and by hand — with a nudge when one is waiting.",
    points: ["Leads from forms, pasted text or a CSV file", "A reminder when a lead has waited too long", "One tap from a lead to its proposal"],
    tutorial: null,
    comes: "basic",
  },
  "/dashboard/crm": {
    label: "CRM",
    line: "Follow-ups that send themselves, so a proposal never goes quiet because you were on a roof.",
    points: ["Follow-up rules by day: 1, 3 and 7 days after a proposal", "Today's list: who needs you now", "Every client and lead on one board"],
    tutorial: "crm",
    comes: "basic",
  },
  "/dashboard/pipeline": {
    label: "Smart CRM",
    line: "One inbox for every client conversation, and a pipeline of every deal from new lead to won.",
    points: ["Email and texts with a client in one thread", "AI drafts the reply; you approve it", "Win-back and promises it remembers for you"],
    tutorial: "crm",
    comes: "tool",
    tool: "smartcrm",
  },
  "/dashboard/projects": {
    label: "Projects",
    line: "A sold proposal becomes a project: stages, materials to buy, payments and the client's own page.",
    points: ["Stages and tasks laid out on the calendar", "The budget beside what was spent", "Change orders the client approves online"],
    tutorial: "remodel",
    comes: "basic",
  },
  "/dashboard/subcontractors": {
    label: "Subcontractors",
    line: "Find subs near the job, ask them all for a price at once and compare the quotes side by side.",
    points: ["One request to several subs, by email or text", "Their quotes come back on their own page", "Award, subcontract and pay from the project"],
    tutorial: "new-home",
    comes: "tool",
    tool: "remodeler",
  },
  "/dashboard/advanced-ai": {
    label: "Smart Proposal",
    line: "Describe the job in a few words and get a priced, written proposal in about a minute.",
    points: ["Line items, quantities and prices written for you", "Your own prices and margins", "Photos and plans read into the estimate"],
    tutorial: "smart-proposal",
    comes: "basic",
  },
  "/dashboard/blueprint-estimator": {
    label: "Blueprint estimator",
    line: "Upload the plans and ask for any job off them — drywall, countertops, the whole house — measured and priced.",
    points: ["Reads the plan set page by page", "Take-off by room and by trade", "Straight into a proposal"],
    tutorial: null,
    comes: "tool",
    tool: "blueprint",
  },
  "/dashboard/roof-estimator": {
    label: "Roof estimator",
    line: "Type the address: the roof measured from the air, materials counted, the price ready to send.",
    points: ["Squares, ridges, valleys and pitch from aerial imagery", "Good / Better / Best packages", "A material order list for the supplier"],
    tutorial: null,
    comes: "tool",
    tool: "roof",
  },
  "/dashboard/fence-estimator": {
    label: "Fence estimator",
    line: "Draw the fence on the map of the lot and get posts, panels, gates and the price.",
    points: ["Draw on the real lot lines", "Posts, rails and concrete counted", "A pick list for the crew"],
    tutorial: "fence-studio",
    comes: "tool",
    tool: "fence",
  },
  "/dashboard/video-estimator": {
    label: "Video estimator",
    line: "Walk the job with your phone; the video becomes a written, priced estimate.",
    points: ["Talk through the job while you film", "Rooms and work items picked out for you", "Edit, then send as a proposal"],
    tutorial: null,
    comes: "tool",
    tool: "video",
  },
  "/dashboard/hvac-estimator": {
    label: "HVAC estimator",
    line: "Load, equipment and price for a replacement — Good, Better, Best — while you are still in the house.",
    points: ["Load from the address and the house", "Like-for-like equipment options", "Maintenance plans and their visits"],
    tutorial: null,
    comes: "tool",
    tool: "hvac",
  },
  "/dashboard/deck-estimator": {
    label: "Deck Studio",
    line: "Design the deck in 3D with the client, then print the permit set, the material list and the price.",
    points: ["A deck in 3D from eight questions", "Permit drawings and a code check", "Materials and price by package"],
    tutorial: "deck-studio",
    comes: "tool",
    tool: "deck",
  },
  // Yard and Lawn Works (a tool of the new plans since 2026-11-20). Its menu row is drawn only for a shop that holds
  // it, so this is what a complimentary company sees at its address.
  "/dashboard/lawn-estimator": {
    label: "Yard and Lawn Works",
    line: "Type an address and price the yard from the air — mowing, beds, clearing, gravel, pressure washing and the roof.",
    points: ["The yard measured from an aerial photo", "A one-time job or a regular service plan", "Your lawn clients and the week's schedule"],
    tutorial: null,
    comes: "tool",
    tool: "lawn",
  },
  "/dashboard/booking": {
    label: "Online booking",
    line: "Your own booking page: a client picks a free time and it lands on your calendar.",
    points: ["A link for your website, ads and texts", "Only the hours you are free", "A reminder to the client before the visit"],
    tutorial: null,
    comes: "basic",
  },
  "/dashboard/jobs": {
    label: "Jobs",
    line: "Every accepted proposal as a job: schedule it, track what is done, collect what is owed.",
    points: ["Accepted proposals become jobs by themselves", "Deposits, invoices and payments on the job", "Repairs and call-backs tracked to the end"],
    tutorial: null,
    comes: "basic",
  },
  "/dashboard/workers": {
    label: "Workers",
    line: "Add your crew: each one sees their own jobs and schedule on their phone.",
    points: ["The crew's own app, no training", "Hours, photos and problems from the job", "Roles for office, sales and field"],
    tutorial: null,
    comes: "professional",
  },
  "/dashboard/hire": {
    label: "Hire",
    line: "Find a tradesperson for a job, or post your own crew as free for work.",
    points: ["Tradespeople near the job", "Post a job in a minute", "Message them without leaving JobFlex"],
    tutorial: null,
    comes: "professional",
  },
  "/dashboard/phone": {
    label: "AI desk",
    line: "An AI receptionist answers your calls, books the visit and takes the message while you work.",
    points: ["Answers every call, day and night", "Books a visit straight onto your calendar", "A written summary of every call"],
    tutorial: "ai-desk",
    comes: "tool",
    tool: "aidesk",
  },
  "/dashboard/texting": {
    label: "Texting",
    line: "Text clients from your company's own number: proposals, reminders and “on my way”.",
    points: ["Your own approved business number", "Proposal and appointment texts by themselves", "Replies land in one place"],
    tutorial: "texting",
    comes: "tool",
    tool: "texting",
  },
  "/dashboard/messages": {
    label: "Messages",
    line: "The team's threads in one place — the office and the crew, job by job.",
    points: ["A thread per job", "Photos from the field", "Nothing lost in personal texts"],
    tutorial: null,
    comes: "professional",
  },
  "/dashboard/reviews": {
    label: "Reviews",
    line: "Ask every happy client for a review at the right moment, and watch your rating grow.",
    points: ["A review request when the job is paid", "Google and Facebook links in one tap", "Your reviews on your proposals"],
    tutorial: null,
    comes: "basic",
  },
  "/dashboard/trade": {
    label: "Trade board",
    line: "Pass work you can't take to a contractor you trust — and get work passed to you.",
    points: ["Post a job you can't take", "Offers from contractors nearby", "Your own trusted list"],
    tutorial: null,
    comes: "basic",
  },
  "/dashboard/reports": {
    label: "Reports",
    line: "Where the money comes from: win rate, average job, revenue by month and by trade.",
    points: ["Sent, accepted and won, by month", "Revenue by trade and by source", "Export to a spreadsheet"],
    tutorial: null,
    comes: "basic",
  },
};

/** Addresses that share another row's preview. */
const PREVIEW_ALIASES: Readonly<Record<string, string>> = {
  "/dashboard/inbox": "/dashboard/pipeline",
  "/dashboard/quotes": "/dashboard/subcontractors",
  "/mobile-assistant-v1": "/dashboard/advanced-ai",
};

/** The preview for a closed page by its menu address, or a plain one for a page with no words of its own. */
export function compPreviewFor(href: string | null | undefined, label: string): CompPreview {
  const key = href ? (PREVIEW_ALIASES[href] ?? href) : "";
  return (
    COMP_PREVIEWS[key] ?? {
      label,
      line: `${label} comes with a paid plan.`,
      points: ["Everything you have built here stays", "Start with seven days free", "Go back to your complimentary plan any time"],
      tutorial: null,
      comes: "basic",
    }
  );
}

// ── words the screens share ──────────────────────────────────────────────────

/** "November 19, 2028" */
export function compDay(iso: string | Date, timeZone?: string): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", ...(timeZone ? { timeZone } : { timeZone: "UTC" }) }).format(d);
}

/** What the plan holds, as the landing page, the Subscription page and the welcome letter list it. */
export const COMP_INCLUDES: readonly { title: string; note: string }[] = [
  { title: "Proposals", note: `Build a proposal line by line and send it — ${COMP_PROPOSALS_MONTH} new ones a month. The client reads and accepts it online.` },
  { title: "Clients", note: "Every client, their proposals and their history in one place. No limit." },
  { title: "Calendar", note: "Visits, estimates and work days on one calendar." },
  { title: "Your company", note: "Your logo, address and phone on every proposal." },
  { title: "Financials", note: "What you quoted, what was accepted and what was paid." },
  { title: "Tutorials", note: "Short films that show every tool working." },
];

/** What a paid plan adds, in the order a growing shop meets it. */
export const COMP_PAID_ADDS: readonly string[] = [
  "Unlimited proposals, and Smart Proposal — AI writes and prices them",
  "Leads, CRM follow-ups, jobs, projects, reviews and reports",
  "Roof, fence, deck, HVAC, blueprint and video estimators",
  "Your crew, texting from your own number, and the AI desk that answers calls",
];

export const COMP_OFFER_CLOSED = "This offer has ended. You can still start with a free trial of any plan.";
