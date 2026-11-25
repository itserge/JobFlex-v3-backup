// Admin shell — the platform console's navigation map. ONE source of truth
// for the desktop sidebar and the handheld drawer (they are the same `.sb`
// markup; the donor's mobile layer turns it into a drawer below 860px).
//
// Plain data + pure functions, no "use client" — importable from the server
// layout as well as the client sidebar. Shaped like blueprint-shell/nav-map's
// NavSection so the sidebar markup can stay the donor's verbatim.
//
// Icons are sprite symbol ids from proposals-blueprint/sprite.tsx — the admin
// shell mounts that same sprite. One icon per row inside a kind (2026-11-20: seven rows shared the chart, two
// named a symbol the sprite never had and drew nothing); the ten the sprite lacked were added to it in its own
// line style. qa/tests/logic/admin-nav.check.ts holds both rules.

import type { NavItem } from "@/components/v3/blueprint-shell/nav-map";

export const ADMIN_HOME = "/admin";

/**
 * WHAT KIND OF PAGE A ROW OPENS — its colour in the sidebar (owner, 2026-11-20: "lots of button pages … hard to find
 * button because all in one color black and white, make smart"). The same colour is the same kind of page wherever
 * the row sits, so a colour is something to look for: green is money, red is something lost.
 *
 *   overview  black   the big picture — the overviews, the office screen, customer research, the investors' figures
 *   traffic   blue    visitors and ads
 *   growth    orange  new customers — sign-ups, trials, influencers, referrals
 *   users     purple  the accounts and what people do in them
 *   money     green   what comes in and what goes out
 *   messages  teal    talking to people — support, mail, calls, texts, announcements
 *   lost      red     what was lost or stopped — failed payments, cancellations, the do-not-email list
 *   setup     white   the platform's own tools and settings
 *
 * The colours themselves are admin-shell.module.css (`--kind`, by `[data-kind]`). A new row takes the kind it is,
 * never a colour of its own; a row is still told apart by its icon and its name, so no page depends on the colour.
 */
export const ADMIN_KINDS = ["overview", "traffic", "growth", "users", "money", "messages", "lost", "setup"] as const;
export type AdminKind = (typeof ADMIN_KINDS)[number];
/** What each colour stands for, in plain words — printed in the key under the sidebar's last row. */
export const ADMIN_KIND_LABEL: Record<AdminKind, string> = {
  overview: "The big picture",
  traffic: "Visitors & ads",
  growth: "New customers",
  users: "Users",
  money: "Money",
  messages: "Messages",
  lost: "Lost",
  setup: "Tools & setup",
};
export type AdminNavItem = NavItem & { kind: AdminKind };
export type AdminNavSection = { label: string; items: AdminNavItem[] };

export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    label: "Platform",
    items: [
      { label: "Overview", icon: "i-grid", kind: "overview", href: "/admin" },
      // The wall board for the office TV (2026-10-13) — today, live, no chrome.
      { label: "Office screen", icon: "i-monitor", kind: "overview", href: "/admin/office" },
      { label: "Traffic", icon: "i-chart", kind: "traffic", href: "/admin/traffic" },
      // Added 2026-10-12: the signups section of the traffic page, on its own page under it — the trials with a card
      // and without, in the order they end, the seven-day calendar, who started paying and how, what each trial did.
      { label: "Signups & trials", icon: "i-userplus", kind: "growth", href: "/admin/traffic/signups" },
      { label: "A/B testing", icon: "i-flask", kind: "traffic", href: "/admin/ab-testing" },
      // Added 2026-09-18: what each member did — proposals created and sent,
      // estimates made — counted per user, with the trail beneath.
      { label: "User activity", icon: "i-clock", kind: "users", href: "/admin/activity" },
      // Added 2026-11-11: how many times each tutorial was watched, and by who.
      { label: "Tutorials", icon: "i-learn", kind: "users", href: "/admin/tutorials" },
      { label: "Subscribers", icon: "i-card", kind: "money", href: "/admin/subscribers" },
      { label: "Revenue", icon: "i-dollar", kind: "money", href: "/admin/revenue" },
      // Added 2026-11-19: the roof report packs bought on /roof-report with no account, and the reports made from them.
      { label: "Instant roof reports", icon: "i-roof", kind: "money", href: "/admin/roof-reports" },
      // Added 2026-10-21: why plan charges fail and how many come back — its own page under Revenue
      // (lib/paymentFailures), read from the database, not from Stripe.
      { label: "Failed payments", icon: "i-card", kind: "lost", href: "/admin/revenue/failed-payments" },
      // Added 2026-09-24: the trials to look at — accounts touring the product
      // to copy it, read off how they behave (lib/trialWatch).
      { label: "Trial watch", icon: "i-eye", kind: "growth", href: "/admin/trials" },
      // Added 2026-10-22: what each company's use of the paid APIs costs us — every company, not only
      // trials — and the ones we pay more for than they pay us (lib/apiSpend, lib/apiUsageReport).
      { label: "API usage", icon: "i-gauge", kind: "money", href: "/admin/usage" },
      // Added 2026-10-22: customer development — the four steps, hypotheses with live evidence, segments, the voice
      // of the customer (support emails, cancellation reasons, trial notes) and the interview log (lib/custDev).
      { label: "Customer development", icon: "i-bulb", kind: "overview", href: "/admin/customer-development" },
      // Added 2026-10-06: the figures for investors — ad spend, trials, what
      // they are worth, and when the ads pay for themselves — with a shared
      // link and a PDF (lib/investors).
      { label: "Investors", icon: "i-building", kind: "overview", href: "/admin/investors" },
    ],
  },
  {
    // Added 2026-11-16 (multi-account plan part 1): one Meta ad account per JobFlex product — connect it, its Pixel,
    // its campaigns and reads (lib/ads). The product Traffic pages and the all-accounts map come here next.
    label: "Advertising",
    items: [
      // Added 2026-11-17 (part 6): every account and product together — company MRR, spend, sign-ups, paying.
      { label: "Overview", icon: "i-grid", kind: "overview", href: "/admin/advertising" },
      { label: "Meta accounts", icon: "i-link", kind: "setup", href: "/admin/advertising/accounts" },
      // Added 2026-11-17 (part 4): Traffic 1 Deck Studio, 2 HVAC … — each product's ads and the customers it first
      // brought, and every product side by side (lib/ads/productTraffic).
      { label: "Traffic by product", icon: "i-chart", kind: "traffic", href: "/admin/traffic/products" },
      // Added 2026-11-17 (part 5): every account's campaigns on one US map — delivery, visitors, customers.
      { label: "Ads map", icon: "i-pin", kind: "traffic", href: "/admin/advertising/map" },
      // Added 2026-11-17 (part 6): campaigns / accounts / products side by side; what in the tracking needs a look.
      { label: "Compare campaigns", icon: "i-swap", kind: "traffic", href: "/admin/advertising/compare" },
      { label: "Tracking checks", icon: "i-check", kind: "setup", href: "/admin/advertising/checks" },
      // Added 2026-11-17 (owner: "bring all my ads … select which one to run … upload it from there"): every ad film,
      // where each runs and how it does, "Run this ad" into an existing ad set, and new films uploaded (lib/adLibrary).
      { label: "Ad library", icon: "i-video", kind: "traffic", href: "/admin/advertising/library" },
    ],
  },
  {
    label: "Manage",
    items: [
      { label: "Users & subscriptions", icon: "i-users", kind: "users", href: "/admin/users" },
      // Added 2026-10-20: owners on a trial asking for more days from the
      // cancel window — approve 7/14 days or deny; the badge is the open ones.
      { label: "Trial requests", icon: "i-hourglass", kind: "growth", href: "/admin/trial-requests" },
      // Added 2026-11-16: "Do it for me" — contractors' exported files to bring in for them (2 business days);
      // the badge is the ones still waiting.
      { label: "Imports", icon: "i-download", kind: "users", href: "/admin/imports" },
      // Added 2026-10-20: every cancellation with the reasons the owner ticked.
      { label: "Cancellations", icon: "i-out", kind: "lost", href: "/admin/cancellations" },
      { label: "Plans", icon: "i-tag", kind: "money", href: "/admin/plans" },
      { label: "Influencers", icon: "i-megaphone", kind: "growth", href: "/admin/influencers" },
      { label: "Payouts", icon: "i-cash", kind: "money", href: "/admin/payouts" },
      // Added 2026-10-28: Wisetack financing — who sees it (off / pilot / everyone), who applied, the clients' loans.
      { label: "Financing", icon: "i-bank", kind: "money", href: "/admin/financing" },
      { label: "Referrals", icon: "i-gift", kind: "growth", href: "/admin/referrals" },
    ],
  },
  {
    label: "Operate",
    items: [
      { label: "Lead Center", icon: "i-target", kind: "messages", href: "/admin/lead-center" },
      { label: "Outreach calls", icon: "i-phone", kind: "messages", href: "/admin/outreach" },
      { label: "Support", icon: "i-msg", kind: "messages", href: "/admin/support" },
      // Added 2026-10-21: every letter the platform sent, failed or skipped (lib/emailLog).
      { label: "Sent mail", icon: "i-mail", kind: "messages", href: "/admin/mail/log" },
      // Added 2026-11-11: the do-not-email list (lib/mailBlock) — who asked us to stop, add or remove an address.
      { label: "Do not email", icon: "i-ban", kind: "lost", href: "/admin/mail/blocked" },
      // Added 2026-10-11: the platform team's own tasks, live between admins;
      // the badge is the open tasks given to whoever is signed in.
      { label: "Tasks", icon: "i-board", kind: "setup", href: "/admin/tasks" },
      { label: "Health", icon: "i-pulse", kind: "setup", href: "/admin/health" },
      // Added 2026-11-06: the AI Operator's capability registry — every tool's state, use and failures, the kill switch.
      { label: "AI Operator", icon: "i-bot", kind: "setup", href: "/admin/assistant" },
      // Added 2026-11-11: the roof facet engine's test bench (lib/roofFacets) — facets, ridges, hips and valleys drawn
      // on a saved roof, beside EagleView's figures. Admins only; contractors see none of it.
      { label: "Roof facets (test)", icon: "i-wrench", kind: "setup", href: "/admin/roof-lab" },
      // Added 2026-11-23: the Business Advisor's lock (lib/advisor) — its switch, its testers, the tests to walk and the
      // log. Admins only; no contractor sees the Advisor until the founder releases it.
      { label: "Business Advisor (test)", icon: "i-bulb", kind: "setup", href: "/admin/advisor" },
      { label: "Integrations", icon: "i-plug", kind: "setup", href: "/admin/integrations" },
      // Added 2026-11-25: the OpenAI models JobFlex runs on, the day each is shut down (Jan 6 – Feb 26, 2027), and the
      // switch that moves the main AI to the new one — admins first, then everyone (lib/sdk/openaiModels).
      { label: "AI models", icon: "i-gear", kind: "setup", href: "/admin/ai-models" },
      // Texting is the one integration set up for every contractor at once
      // (2026-09-24) — a door of its own beside Integrations.
      { label: "Texting", icon: "i-sms", kind: "messages", href: "/admin/integrations/twilio" },
      { label: "Announcements", icon: "i-bell", kind: "messages", href: "/admin/announcements" },
      { label: "Campaigns", icon: "i-send", kind: "messages", href: "/admin/campaigns" },
      { label: "Specialties", icon: "i-box", kind: "setup", href: "/admin/specialties" },
      // Added 2026-09-18: the Smart Proposal prompts — see the current text,
      // change it, preview the exact prompt a brief produces.
      { label: "Prompts", icon: "i-pen", kind: "setup", href: "/admin/prompts" },
    ],
  },
];

/**
 * The nav item that owns `pathname`: exact match for the Overview root, longest
 * prefix match for everything else so child routes (/admin/users/[id]) keep
 * their parent lit. Null when nothing in the map claims the path.
 */
export function activeAdminHref(pathname: string): string | null {
  let best: string | null = null;
  for (const section of ADMIN_NAV_SECTIONS) {
    for (const item of section.items) {
      if (item.href === ADMIN_HOME) {
        if (pathname === ADMIN_HOME && best === null) best = item.href;
        continue;
      }
      const hit = pathname === item.href || pathname.startsWith(item.href + "/");
      if (hit && (best === null || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}
