import type { EmailDoc } from "./doc";
import {
  buildProposalSent,
  buildProposalAccepted,
  buildFollowUp,
  buildChangeOrder,
  buildPaymentReminder,
  buildReviewRequest,
  buildReviewReminder,
} from "./build/client";
import { buildOwnerAccepted, buildNewLead, buildLeadOffer, buildSupportTicket, buildWeeklyReport } from "./build/operator";
import { buildPulse, pulseWindow } from "@/lib/pulse/shared";
import { buildTrialConfirm, buildTrialEndingSoon, buildTrialReminder } from "./build/trial";
import { buildOtpCode, buildOtpNoAccount } from "./build/otp";
import { buildPasswordSet } from "./build/accountPassword";
import { buildFreeSwitchBooked, buildPaymentFailed } from "./build/billing";
import { buildTrialExtended, buildTrialExtensionAsked, buildTrialExtensionDenied } from "./build/trialExtension";
import { buildAdminTrialEnded, buildAdminTrialExtended, buildAdminTrialGiven, buildAdminTrialReminder } from "./build/adminTrial";
import { buildJobAssignment, buildWorkerInvite, buildTeamInvite } from "./build/worker";
import {
  buildPasswordReset,
  buildAccountReady,
  buildWelcomeFirstEstimate,
  buildRequestReceived,
  buildHomeownerMatched,
  buildShopClientReroute,
  buildHomeownerRerouting,
  buildHomeownerManualQueue,
  buildPartnerInvite,
  buildTestEmail,
} from "./build/platform";
import { trafficDigestFixture } from "./traffic-fixture";
import { buildTaskAssigned, buildTaskClosed } from "./build/adminTasks";
import { firstEstimateTarget } from "@/lib/firstEstimate";

const ORG = { kind: "org" as const, name: "Cedar & Oak Builders", logoUrl: null };
const FOOT = { name: "Cedar & Oak Builders", contact: "(503) 555-0142", ref: "Ref A-2481" };

const BRAND = { name: "Cedar & Oak Builders", logoUrl: null, phone: "(503) 555-0142" };

/** A made-up last week for the Monday report's preview (lib/pulse): nine leads, three salespeople, three sources. */
function weeklyPulseFixture() {
  const tz = "America/Los_Angeles";
  const now = new Date("2026-11-09T16:00:00Z");
  const w = pulseWindow("last-week", now, tz);
  const at = (h: number) => new Date(w.from.getTime() + h * 3_600_000);
  const before = (h: number) => new Date(w.prevFrom.getTime() + h * 3_600_000);
  const lead = (id: number, h: number, replyMin: number | null, ownerId: string | null, prev = false) => {
    const createdAt = prev ? before(h) : at(h);
    return { id: `l${id}`, name: ["Priya Anand", "Tom Reyes", "Dana Whitlock", "Sam Okafor"][id % 4], createdAt, claimedAt: null, contactedAt: replyMin === null ? null : new Date(createdAt.getTime() + replyMin * 60_000), status: replyMin === null ? "NEW" : "CONTACTED", source: "WEBSITE", ownerId };
  };
  const prop = (id: number, ownerId: string, total: number, o: { sent?: Date; won?: Date; lost?: Date }) => ({ id: `p${id}`, ownerId, status: o.won ? "ACCEPTED" : o.lost ? "DECLINED" : "SENT", total, sentAt: o.sent ?? before(2), acceptedAt: o.won ?? null, declinedAt: o.lost ?? null, canceledAt: null, validUntil: null, createdAt: before(1) });
  return buildPulse({
    window: w,
    now,
    leads: [lead(1, 9, 4, "u1"), lead(2, 20, 11, "u1"), lead(3, 33, 18, "u2"), lead(4, 50, 35, "u2"), lead(5, 58, 9, "u1"), lead(6, 80, 140, "u3"), lead(7, 100, 22, "u2"), lead(8, 130, null, "u3"), lead(9, 150, null, null), lead(10, 10, 60, "u1", true), lead(11, 40, 95, "u2", true), lead(12, 70, 30, "u1", true), lead(13, 90, 45, "u3", true), lead(14, 120, 200, "u2", true), lead(15, 140, 20, "u1", true)],
    proposals: [
      prop(1, "u1", 18400, { sent: at(12), won: at(60) }),
      prop(2, "u1", 9200, { sent: at(30), won: at(110) }),
      prop(3, "u1", 6100, { sent: at(40), lost: at(120) }),
      prop(4, "u2", 13600, { sent: at(52), won: at(140) }),
      prop(5, "u2", 7700, { lost: at(66) }),
      prop(6, "u2", 4300, { lost: at(90) }),
      prop(7, "u3", 5200, { sent: at(101) }),
      prop(8, "u1", 8800, { won: before(80) }),
      prop(9, "u2", 3900, { lost: before(100) }),
      prop(10, "u3", 2500, { sent: before(30), lost: before(130) }),
    ],
    payments: [{ amount: 12850, paidAt: at(30) }, { amount: 9200, paidAt: at(96) }, { amount: 6400.5, paidAt: at(150) }, { amount: 21000, paidAt: before(50) }],
    members: [{ id: "u1", name: "Mike Ortiz", role: "SALES" }, { id: "u2", name: "Sara Lund", role: "SALES" }, { id: "u3", name: "Ben Walsh", role: "ESTIMATOR" }],
    sources: [
      { key: "GOOGLE", label: "Google", leads: 4, won: 2, wonValue: 27600, collected: 12850, medianReplyMin: 9, monthlySpend: 900, costPerJob: 105 },
      { key: "REFERRAL", label: "Referral", leads: 3, won: 1, wonValue: 13600, collected: 9200, medianReplyMin: 18, monthlySpend: null, costPerJob: null },
      { key: "FACEBOOK", label: "Facebook", leads: 2, won: 0, wonValue: 0, collected: 0, medianReplyMin: 140, monthlySpend: 400, costPerJob: null },
    ],
  });
}

/** The welcome's previews: [name, the landing's trade]. Painting stands for
 *  the eighteen trades Smart Proposal serves; "general" has no trade at all. */
const WELCOME_TRADES: Array<[string, string | null]> = [
  ["roofing", "Roofing"],
  ["fencing", "Fencing"],
  ["hvac", "HVAC"],
  ["painting", "Painting"],
  ["general", null],
];

export const FIXTURES: { id: string; label: string; note?: string; doc: EmailDoc }[] = [
  {
    id: "proposal-sent",
    label: "1 · Proposal sent",
    note: "Anchor: total. Receipt box, tax at label size, condition last.",
    doc: {
      subject: "Your proposal from Cedar & Oak Builders",
      lockup: ORG,
      kicker: { text: "Proposal" },
      headline: "Backyard cedar fence",
      prose: ["Hi Jordan — here's the work we walked through on Tuesday, priced out."],
      box: [
        { type: "item", name: "Cedar pickets & rails", amount: "$2,340" },
        { type: "item", name: "Posts, concrete & hardware", amount: "$960" },
        { type: "item", name: "Labor", amount: "$1,320" },
        { type: "item", name: "Haul-off & disposal", amount: "$200" },
        { type: "rate", label: "Tax", rate: "5%", amount: "$241" },
        { type: "anchor", label: "Total", value: "$5,061" },
        { type: "cond", label: "Price held until", chip: "17 Aug" },
      ],
      cta: { label: "Review & accept", href: "https://example.com/portal/q/demo" },
      after: ["Anything you'd like changed? Just reply — it comes straight to us."],
      footer: FOOT,
    },
  },
  {
    id: "edge-long-names",
    label: "EDGE · 108-char item names",
    note: "Names wrap to 3 lines; the amount column must not move.",
    doc: {
      subject: "Main roof replacement",
      lockup: { kind: "org", name: "Precision Roofing", logoUrl: null },
      kicker: { text: "Proposal" },
      headline: "Main roof replacement",
      prose: ["Hi Dana — here's the full scope from Thursday's inspection, priced out."],
      box: [
        {
          type: "item",
          name: "Tear-off and disposal of existing 3-tab asphalt shingles including underlayment and drip edge",
          amount: "$12,480",
        },
        {
          type: "item",
          name: "Synthetic underlayment with ice & water shield at all valleys and eaves",
          amount: "$2,140",
        },
        { type: "item", name: "Ridge vent", amount: "$640" },
        { type: "rate", label: "Tax", rate: "5%", amount: "$1,007" },
        { type: "anchor", label: "Total", value: "$21,147" },
        { type: "cond", label: "Price held until", chip: "17 Aug", tone: "warn" },
      ],
      cta: { label: "Review & accept", href: "https://example.com/portal/q/demo" },
      footer: { name: "Precision Roofing", contact: "(206) 555-0198" },
    },
  },
  {
    id: "edge-long-total",
    label: "EDGE · 10-digit total",
    note: "fitAnchor must drop 38 → 27px so it stays inside the border at 375px.",
    doc: {
      subject: "Commercial re-roof",
      lockup: { kind: "org", name: "Precision Roofing", logoUrl: null },
      kicker: { text: "Proposal" },
      headline: "Commercial re-roof",
      box: [
        { type: "item", name: "Membrane system", amount: "$1,102,400" },
        { type: "rate", label: "Tax", rate: "5%", amount: "$182,100" },
        { type: "anchor", label: "Total", value: "$1,284,500" },
        { type: "cond", label: "Price held until", chip: "30 Sep" },
      ],
      cta: { label: "Review & accept", href: "https://example.com/portal/q/demo" },
      footer: { name: "Precision Roofing" },
    },
  },
  {
    id: "edge-long-org",
    label: "EDGE · 66-char company name",
    note: "fitOrgName shrinks and wraps — it must never truncate.",
    doc: {
      subject: "Test",
      lockup: {
        kind: "org",
        name: "Precision Roofing & Exterior Restoration of Greater Puget Sound LLC",
        logoUrl: null,
      },
      kicker: { text: "Proposal" },
      headline: "Complete tear-off and replacement of primary residence roof",
      prose: ["Hi Dana — here's the scope, priced out."],
      box: [{ type: "anchor", label: "Total", value: "$21,147" }],
      cta: { label: "Review & accept", href: "https://example.com" },
      footer: { name: "Precision Roofing & Exterior Restoration of Greater Puget Sound LLC" },
    },
  },
  {
    id: "edge-item-cap",
    label: "EDGE · 40 items → capped at 12",
    note: "Rollup row carries its own summed amount so the column still reconciles.",
    doc: {
      subject: "Full renovation",
      lockup: ORG,
      kicker: { text: "Proposal" },
      headline: "Full renovation",
      box: [
        ...Array.from({ length: 12 }, (_, i) => ({
          type: "item" as const,
          name: `Line item ${i + 1}`,
          amount: "$1,200",
        })),
        { type: "item", name: "28 more items", amount: "$33,600" },
        { type: "rate", label: "Tax", rate: "5%", amount: "$2,400" },
        { type: "anchor", label: "Total", value: "$50,400" },
        { type: "cond", label: "Price held until", chip: "17 Aug" },
      ],
      cta: { label: "Review & accept", href: "https://example.com" },
      footer: FOOT,
    },
  },
  {
    id: "edge-zero-tax",
    label: "EDGE · zero tax → row absent",
    note: "Principle 03 — the rate row must not render at all, not render as $0.",
    doc: {
      subject: "Backyard cedar fence",
      lockup: ORG,
      kicker: { text: "Proposal" },
      headline: "Backyard cedar fence",
      box: [
        { type: "item", name: "Cedar pickets & rails", amount: "$2,340" },
        { type: "item", name: "Labor", amount: "$1,320" },
        { type: "anchor", label: "Total", value: "$3,660" },
        { type: "cond", label: "Price held until", chip: "17 Aug" },
      ],
      cta: { label: "Review & accept", href: "https://example.com" },
      footer: FOOT,
    },
  },
  {
    id: "adapter-template",
    label: "ADAPTER · contractor-authored template",
    note: "Free text through wrapEmail(). No box — free text carries no structure. Bare URL becomes the CTA.",
    doc: {
      subject: "Any questions about your Backyard cedar fence quote?",
      lockup: ORG,
      headline: "Any questions about your Backyard cedar fence quote?",
      prose: [
        "Hi Jordan,",
        "Just circling back on the proposal I sent over. Happy to walk you through anything or tweak the scope — no pressure either way.",
      ],
      cta: { label: "Review and accept it here", href: "https://example.com/portal/q/demo" },
      footer: { name: "Cedar & Oak Builders" },
    },
  },
  {
    id: "b-proposal-sent",
    label: "5 · buildProposalSent()",
    note: "Same builder the sender wires up — house copy fallback, tax row present, condition last.",
    doc: buildProposalSent({
      org: BRAND,
      clientName: "Jordan Rivera",
      title: "Backyard cedar fence",
      lineItems: [
        { name: "Cedar pickets & rails", total: 2340 },
        { name: "Posts, concrete & hardware", total: 960 },
        { name: "Labor", total: 1320 },
        { name: "Haul-off & disposal", total: 200 },
      ],
      taxRate: 0.05,
      taxTotal: 241,
      total: 5061,
      validUntil: new Date(Date.now() + 10 * 86_400_000),
      href: "https://example.com/portal/q/demo",
      ref: "Ref A-2481",
    }),
  },
  {
    id: "b-proposal-sent-capped",
    label: "5b · buildProposalSent() — 14 raw items",
    note: "The real capItems() runs here (not a hand-authored box): 14 items in → 12 shown + 1 rollup row summing the other 2.",
    doc: buildProposalSent({
      org: BRAND,
      clientName: "Priya Anand",
      title: "Full kitchen remodel",
      lineItems: Array.from({ length: 14 }, (_, idx) => ({
        name: `Remodel line item ${idx + 1}`,
        total: 500,
      })),
      taxRate: 0.05,
      taxTotal: 350,
      total: 7350,
      validUntil: new Date(Date.now() + 17 * 86_400_000),
      href: "https://example.com/portal/q/demo-capped",
    }),
  },
  {
    id: "b-proposal-accepted",
    label: "6 · buildProposalAccepted()",
    note: "No CTA — nothing left for the client to do.",
    doc: buildProposalAccepted({
      org: BRAND,
      clientName: "Jordan Rivera",
      title: "Backyard cedar fence",
      total: 5061,
      callByDate: new Date(Date.now() + 2 * 86_400_000),
    }),
  },
  {
    id: "b-follow-up",
    label: "7 · buildFollowUp()",
    note: "Items dropped — client has already seen them. Anchor + expiring condition only.",
    doc: buildFollowUp({
      org: BRAND,
      title: "Backyard cedar fence",
      total: 5061,
      validUntil: new Date(Date.now() + 2 * 86_400_000),
      href: "https://example.com/portal/q/demo",
    }),
  },
  {
    id: "b-follow-up-expired",
    label: "7b · buildFollowUp() — validUntil in the past",
    note: "A follow-up rule can fire after the quote expired — reads 'Expired', not '0 days'.",
    doc: buildFollowUp({
      org: BRAND,
      title: "Backyard cedar fence",
      total: 5061,
      validUntil: new Date(Date.now() - 10 * 86_400_000),
      href: "https://example.com/portal/q/demo",
    }),
  },
  {
    id: "b-change-order",
    label: "8 · buildChangeOrder()",
    note: "Anchor: the delta. The + carries the sign, not colour (principle 22).",
    doc: buildChangeOrder({
      org: BRAND,
      clientName: "Jordan Rivera",
      contextTitle: "Backyard cedar fence",
      coTitle: "Concrete removal, north run",
      description: "we hit buried concrete along the north run. Removing it adds a day of labour and a skip.",
      amount: 1240,
      previousTotal: 5061,
      href: "https://example.com/co/demo",
    }),
  },
  {
    id: "b-change-order-no-previous",
    label: "8b · buildChangeOrder() — no resolvable contract total",
    note: "Job-anchored CO with neither its own proposal nor the job's proposal: 'Agreed contract' row is suppressed, not printed as $0.",
    doc: buildChangeOrder({
      org: BRAND,
      clientName: "Marcus Boyd",
      contextTitle: "Gutter guard install",
      coTitle: "Extra downspout, west side",
      description: "the west side needed a second downspout that wasn't in the original scope.",
      amount: 340,
      previousTotal: null,
      href: "https://example.com/co/demo-2",
    }),
  },
  {
    id: "b-change-order-itemized",
    label: "8c · buildChangeOrder() — itemized (plywood)",
    note: "Original → approved changes → the lines with tax → new total. `previousTotal` is the contract BEFORE this change.",
    doc: buildChangeOrder({
      org: BRAND,
      clientName: "Jordan Rivera",
      contextTitle: "Roof replacement · 6226 97th Dr NE",
      coTitle: "Plywood replacement",
      description: "rot found on the north slope during tear-off — it has to be replaced before the new roof goes on.",
      amount: 480,
      previousTotal: 14541,
      href: "https://example.com/co/demo-3",
      number: 1,
      lines: [
        { name: "1/2\" CDX plywood · North slope", quantity: 96, unit: "sq ft", unitPrice: 3.75, total: 360 },
        { name: "1/2\" CDX plywood · Around chimney", quantity: 32, unit: "sq ft", unitPrice: 3.75, total: 120 },
      ],
      originalTotal: 14541,
      approvedChangesTotal: 0,
      taxTotal: 45.6,
      total: 525.6,
      photoCount: 2,
    }),
  },
  {
    id: "b-payment-reminder",
    label: "9 · buildPaymentReminder()",
    note: "\"Paid to date $0\" stays even at zero — the zero explains the balance (principle 03 bans empty rows, not zero values).",
    doc: buildPaymentReminder({
      org: BRAND,
      clientName: "Jordan Rivera",
      title: "Backyard cedar fence",
      agreedTotal: 5061,
      paidToDate: 0,
      dueNow: 2530.5,
      dueLabel: "Deposit",
      dueDate: new Date(Date.now() + 5 * 86_400_000),
      href: "https://example.com/portal/q/demo",
    }),
  },
  {
    id: "b-review-request",
    label: "10 · buildReviewRequest()",
    note: "No box at all — nothing worth anchoring (principle 12·a).",
    doc: buildReviewRequest({
      org: BRAND,
      clientName: "Jordan Rivera",
      jobTitle: "Backyard cedar fence",
      href: "https://example.com/review/demo",
    }),
  },
  {
    id: "b-review-reminder",
    label: "10b · buildReviewReminder()",
    note: "The one follow-up, a week on. Says so in `after` — a promise the cron keeps (remindedAt).",
    doc: buildReviewReminder({
      org: BRAND,
      clientName: "Jordan Rivera",
      jobTitle: "Backyard cedar fence",
      href: "https://example.com/review/demo",
    }),
  },
  {
    id: "b-owner-accepted",
    label: "11 · buildOwnerAccepted()",
    note: "Operator voice — no greeting, no sign-off. Link, not CTA (nothing to do but know it).",
    doc: buildOwnerAccepted({
      org: BRAND,
      clientName: "Jordan Rivera",
      title: "Backyard cedar fence",
      acceptedAt: new Date(),
      total: 5061,
      needsScheduling: true,
      href: "https://example.com/dashboard/proposals/demo",
    }),
  },
  {
    id: "b-new-lead",
    label: "12 · buildNewLead()",
    note: "Headline is the lead's name. Phone and email are taps; a Facebook form's questions and answers are stacked rows; the button opens this lead.",
    doc: buildNewLead({
      org: BRAND,
      leadName: "Priya Anand",
      phone: "(503) 555-0177",
      phoneHref: "tel:+15035550177",
      email: "priya.anand@example.com",
      address: "4120 SE Hawthorne Blvd, Portland, OR 97214",
      project: null,
      source: "Facebook",
      when: "Nov 5, 7:35 PM",
      answers: [
        { question: "Where are you looking to upgrade?", answer: "Garage / home interior" },
        { question: "How big is the space?", answer: "Two-car garage" },
      ],
      href: "https://example.com/dashboard/leads/demo",
    }),
  },
  {
    id: "b-weekly-report",
    label: "12b · buildWeeklyReport() — the Monday report",
    note: "Mondays, to owners and admins who left it on: last week against the week before. Every number is the company's own; the sentences under the first come from rules, not a model. A week with nothing in it sends nothing.",
    doc: buildWeeklyReport({ org: BRAND, pulse: weeklyPulseFixture(), href: "https://example.com/dashboard/crm?tab=office" }),
  },
  {
    id: "b-lead-offer",
    label: "13 · buildLeadOffer()",
    note: "Platform lockup — marketplace mail, not the org's own. Countdown occupies the anchor slot.",
    doc: buildLeadOffer({
      trade: "Fencing",
      where: "Beaverton, OR",
      createdAt: new Date(Date.now() - 30 * 60_000),
      reservedHours: 24,
      nextShop: "the next shop in line",
      href: "https://example.com/dashboard/leads",
      ref: "Offer L-9042",
    }),
  },
  {
    id: "b-support-ticket-high",
    label: "14 · buildSupportTicket() — high priority",
    note: "Platform lockup, reaches admins only. Ticket body sits in `after`.",
    doc: buildSupportTicket({
      subject: "Payments not showing up",
      body: "Two client payments cleared in Stripe yesterday but the job still shows as unpaid in JobFlex. Can someone take a look?",
      category: "billing",
      priority: "high",
      orgName: "Cedar & Oak Builders",
      submitterEmail: "rob@cedarandoak.com",
      href: "https://example.com/admin/support",
    }),
  },
  {
    id: "b-support-ticket-normal",
    label: "14b · buildSupportTicket() — normal priority",
    note: "Kicker falls back to neutral 'Support' when priority isn't high.",
    doc: buildSupportTicket({
      subject: "Can I add a second phone number?",
      body: "We're adding a second crew lead and want a shared line for after-hours calls. Is that possible on our current plan?",
      category: "account",
      priority: "normal",
      orgName: "Precision Roofing",
      submitterEmail: null,
      href: "https://example.com/admin/support",
    }),
  },
  {
    id: "b-job-assignment",
    label: "15 · buildJobAssignment()",
    note: "Contractor lockup. NO money anywhere — the start date is the anchor, not a total (principle 18).",
    doc: buildJobAssignment({
      org: BRAND,
      workerName: "Marcus Boyd",
      title: "Backyard cedar fence",
      startsAt: new Date(Date.now() + 3 * 86_400_000),
      address: "482 Alder St, Beaverton, OR",
      crew: ["Priya Anand", "Sam Okafor"],
      href: "https://example.com/w/demo-token",
    }),
  },
  {
    id: "b-job-assignment-solo",
    label: "15b · buildJobAssignment() — no address, solo crew",
    note: "Missing startsAt/address fall back to 'TBD' / 'See job for details'; an empty crew reads 'Just you' rather than an empty row (principle 03).",
    doc: buildJobAssignment({
      org: BRAND,
      workerName: "Marcus Boyd",
      title: "Emergency gutter repair",
      startsAt: null,
      address: null,
      crew: [],
      href: "https://example.com/w/demo-token-2",
    }),
  },
  {
    id: "b-worker-invite",
    label: "16 · buildWorkerInvite()",
    note: "One-row box holding only the condition — keeps 'the condition is part of the grid' true when there's no grid (principle 21).",
    doc: buildWorkerInvite({
      org: BRAND,
      workerName: "Priya Anand",
      inviterName: "Jordan Rivera",
      roleLabel: "an installer",
      href: "https://example.com/w/invite-demo",
    }),
  },
  {
    id: "b-team-invite",
    label: "17 · buildTeamInvite()",
    note: "Same one-row shape as buildWorkerInvite, office role wording.",
    doc: buildTeamInvite({
      org: BRAND,
      inviterName: "Jordan Rivera",
      roleLabel: "manager",
      href: "https://example.com/auth/invite/demo",
    }),
  },
  {
    id: "b-password-reset",
    label: "18 · buildPasswordReset()",
    note: "Platform lockup. One-row box, tone warn. Fine print below a hairline.",
    doc: buildPasswordReset({
      name: "Jordan Rivera",
      href: "https://example.com/auth/reset?token=demo",
    }),
  },
  {
    id: "b-account-ready",
    label: "18b · buildAccountReady()",
    note: "A subscriber carried over from the old app: the account and the subscription exist, the password does not. The ordinary reset link, minted for 24 hours. Platform lockup; three field rows, then the expiry chip.",
    doc: buildAccountReady({
      name: "Chey Galigo",
      email: "chey@example.com",
      workspace: "Chey Galigo",
      planName: "Professional",
      href: "https://example.com/auth/reset?token=demo",
    }),
  },
  // The welcome by trade (2026-10-09): the button is the one the signup sends —
  // lib/firstEstimate picks the page — with a card and without one.
  ...WELCOME_TRADES.flatMap(([trade, landing], n) =>
    ([false, true] as const).map((cardless) => {
      const target = firstEstimateTarget(landing ? [landing] : [], landing);
      return {
        id: `b-welcome-${trade}${cardless ? "-cardless" : ""}`,
        label: `18w${n + 1}${cardless ? "b" : "a"} · buildWelcomeFirstEstimate() · ${trade}${cardless ? " · no card" : ""}`,
        note: `Landing ${landing ?? "none"} → ${target.href}. ${cardless ? "Card-less trial: the box says no card is needed and when the trial ends." : "Card on file: the first-charge date and how to cancel."}`,
        doc: buildWelcomeFirstEstimate({
          name: "Jordan Rivera",
          href: "https://example.com" + target.href,
          ctaLabel: target.label,
          trade: target.trade,
          firstChargeDate: "Oct 16, 2026",
          cardless,
        }),
      };
    }),
  ),
  {
    id: "b-trial-confirm",
    label: "18c2 · buildTrialConfirm()",
    note: "Card-less trial: the address check the account and the trial are created from (link valid 24 h).",
    doc: buildTrialConfirm({ name: "Jordan Rivera", planName: "Professional", href: "https://example.com/auth/register/confirm?t=…" }),
  },
  {
    id: "b-otp-code",
    label: "18c3 · buildOtpCode()",
    note: "Passwordless sign-up and \"Email me a code\" on sign-in (lib/signupOtp): the six digits, ten minutes, and a button that does the same in any browser. Subject: \"{code} is your JobFlex code\"; reply-to support@jobflex.app.",
    doc: buildOtpCode({ code: "482913", email: "jordan@riverabuilds.com", name: "Jordan Rivera", minutes: 10, href: "https://example.com/auth/register/code?k=…" }),
  },
  {
    id: "b-otp-no-account",
    label: "18c4 · buildOtpNoAccount()",
    note: "\"Email me a code\" for an address with no account: the page says the same as for any address; this email says there is no account.",
    doc: buildOtpNoAccount({ email: "jordan@riverabuilds.com", href: "https://example.com/auth/register?flow=otp" }),
  },
  {
    id: "b-password-added",
    label: "18c5 · buildPasswordSet({ added: true })",
    note: "Account settings → Add password (actions/accountPassword). Reply-to support@jobflex.app.",
    doc: buildPasswordSet({ name: "Jordan Rivera", email: "jordan@riverabuilds.com", added: true, at: new Date("2026-10-10T20:15:00Z"), forgotHref: "https://example.com/auth/forgot" }),
  },
  {
    id: "b-password-changed",
    label: "18c6 · buildPasswordSet({ added: false })",
    note: "Account settings → Change password.",
    doc: buildPasswordSet({ name: "Jordan Rivera", email: "jordan@riverabuilds.com", added: false, at: new Date("2026-10-10T20:15:00Z"), forgotHref: "https://example.com/auth/forgot" }),
  },
  {
    id: "b-trial-soon",
    label: "18d · buildTrialReminder({ when: 'soon' })",
    note: "Card-less trial, two days before it ends (cron /api/cron/trials).",
    doc: buildTrialReminder({ name: "Jordan Rivera", planName: "Professional", price: "$79/mo", endsAt: new Date("2026-10-08T17:00:00Z"), href: "https://example.com/dashboard/trial", when: "soon" }),
  },
  {
    id: "b-trial-today",
    label: "18e · buildTrialReminder({ when: 'today' })",
    note: "Card-less trial, on the day it ends.",
    doc: buildTrialReminder({ name: "Jordan Rivera", planName: "Professional", price: "$79/mo", endsAt: new Date("2026-10-08T17:00:00Z"), href: "https://example.com/dashboard/trial", when: "today" }),
  },
  {
    id: "b-payment-failed",
    label: "18f · buildPaymentFailed()",
    note: "A renewal charge was declined; Stripe will retry (webhook invoice.payment_failed, first attempt).",
    doc: buildPaymentFailed({ name: "Jordan Rivera", planName: "Professional", amountCents: 9500, nextAttemptAt: new Date("2026-10-25T17:00:00Z"), href: "https://example.com/dashboard/subscription", final: false, shop: { proposalsSent: 6, quotedCents: 1840000, clients: 14, jobsOpen: 3, leadsOffered: 2 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-payment-failed-first-charge",
    label: "18f″ · buildPaymentFailed({ pausesAt }) — the first charge after the trial",
    note: "The shop has never paid: the plan stays fully open 3 days from the trial's end, then its tools pause until the card goes through (lib/stripeStatus firstChargeFailed).",
    doc: buildPaymentFailed({ name: "Jordan Rivera", planName: "Professional", amountCents: 9500, nextAttemptAt: new Date("2026-10-24T17:00:00Z"), href: "https://example.com/dashboard/subscription", final: false, pausesAt: new Date("2026-10-25T17:00:00Z"), shop: { proposalsSent: 4, quotedCents: 2160000, clients: 9, jobsOpen: 1, leadsOffered: 0 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-trial-ending-soon",
    label: "18i · buildTrialEndingSoon() — a card trial, two days left",
    note: "~48 hours before a trial that took a card turns into the paid plan (lib/trialEndingMail, hourly from /api/cron/trials).",
    doc: buildTrialEndingSoon({ name: "Jordan Rivera", planName: "Professional", price: "$95/month", endsAt: new Date("2026-10-22T17:00:00Z"), href: "https://example.com/dashboard/subscription", shop: { proposalsSent: 4, quotedCents: 2160000, clients: 9, jobsOpen: 1, leadsOffered: 2 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-trial-ending-soon-new",
    label: "18i′ · buildTrialEndingSoon() — nothing set up yet",
    note: "The same letter for a shop with no numbers: the plan's tools stand in.",
    doc: buildTrialEndingSoon({ name: "Jordan Rivera", planName: "Professional", price: "$95/month", endsAt: new Date("2026-10-22T17:00:00Z"), href: "https://example.com/dashboard/subscription", shop: { proposalsSent: 0, quotedCents: 0, clients: 0, jobsOpen: 0, leadsOffered: 0 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-payment-failed-new",
    label: "18f′ · buildPaymentFailed() — a brand-new shop",
    note: "The first charge after the trial declined, and the shop has no numbers yet: the plan's own tools stand in.",
    doc: buildPaymentFailed({ name: "Jordan Rivera", planName: "Professional", amountCents: 9500, nextAttemptAt: new Date("2026-10-25T17:00:00Z"), href: "https://example.com/dashboard/subscription", final: false, shop: { proposalsSent: 0, quotedCents: 0, clients: 0, jobsOpen: 0, leadsOffered: 0 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-payment-failed-final",
    label: "18g · buildPaymentFailed({ final: true })",
    note: "Stripe's last try was declined too: the account has moved to the Free plan (UNPAID or CANCELED).",
    doc: buildPaymentFailed({ name: "Jordan Rivera", planName: "Professional", amountCents: 9500, nextAttemptAt: null, href: "https://example.com/dashboard/subscription", final: true, shop: { proposalsSent: 6, quotedCents: 1840000, clients: 14, jobsOpen: 3, leadsOffered: 2 }, tools: ["Smart proposal generation", "Roof estimator", "Fence estimator"] }),
  },
  {
    id: "b-free-switch",
    label: "18h · buildFreeSwitchBooked()",
    note: "The owner cancelled from the Subscription page: the plan switches to Free at the end of the paid cycle (actions/billing cancelSubscription).",
    doc: buildFreeSwitchBooked({ name: "Jordan Rivera", planName: "Professional", switchAt: new Date("2026-11-12T17:00:00Z"), href: "https://example.com/dashboard/subscription" }),
  },
  {
    id: "b-trial-extension-asked",
    label: "18i · buildTrialExtensionAsked()",
    note: "To the platform admins: an owner on a trial asked for more days from the cancel questions (actions/trialExtension). Nothing was cancelled.",
    doc: buildTrialExtensionAsked({ orgName: "Cedar & Oak Builders", ownerEmail: "rob@cedarandoak.com", planName: "Professional", trialEndsAt: new Date("2026-10-24T17:00:00Z"), ended: false, days: 7, note: "I want to send a roof estimate to two real clients before I decide.", href: "https://example.com/admin/trial-requests?request=fixture" }),
  },
  {
    id: "b-trial-extended",
    label: "18j · buildTrialExtended()",
    note: "To the owner: an admin approved the request in /admin/trial-requests and the trial end moved.",
    doc: buildTrialExtended({ name: "Jordan Rivera", planName: "Professional", until: new Date("2026-10-31T17:00:00Z"), days: 7, href: "https://example.com/dashboard" }),
  },
  {
    id: "b-trial-extension-denied",
    label: "18k · buildTrialExtensionDenied()",
    note: "To the owner: an admin denied the request, with the short reason they typed.",
    doc: buildTrialExtensionDenied({ name: "Jordan Rivera", planName: "Professional", reason: "Your account already had one extension this month.", href: "https://example.com/dashboard/subscription" }),
  },
  {
    id: "b-admin-trial-given",
    label: "18l · buildAdminTrialGiven()",
    note: "To the owner: an admin started a trial without a card from Users & subscriptions → Give trial (lib/adminTrial).",
    doc: buildAdminTrialGiven({ name: "Jordan Rivera", planName: "Professional", until: new Date("2026-12-04T17:00:00Z"), days: 14, href: "https://example.com/dashboard" }),
  },
  {
    id: "b-admin-trial-extended",
    label: "18m · buildAdminTrialExtended()",
    note: "To the owner: an admin extended the running trial; a Stripe trial with a card says the first charge moves.",
    doc: buildAdminTrialExtended({ name: "Jordan Rivera", planName: "Professional", until: new Date("2026-12-04T17:00:00Z"), days: 7, card: true, href: "https://example.com/dashboard" }),
  },
  {
    id: "b-admin-trial-soon",
    label: "18n · buildAdminTrialReminder({ when: 'soon' })",
    note: "Two days before an admin trial ends (hourly, /api/cron/trials — lib/adminTrial runAdminTrialSweep).",
    doc: buildAdminTrialReminder({ name: "Jordan Rivera", planName: "Professional", endsAt: new Date("2026-12-04T17:00:00Z"), when: "soon", href: "https://example.com/dashboard/upgrade" }),
  },
  {
    id: "b-admin-trial-ended",
    label: "18o · buildAdminTrialEnded()",
    note: "On the end date: the account went back to the Free plan (lib/adminTrial endAdminTrial).",
    doc: buildAdminTrialEnded({ name: "Jordan Rivera", planName: "Professional", endedAt: new Date("2026-12-04T17:00:00Z"), href: "https://example.com/dashboard/upgrade" }),
  },
  {
    id: "b-request-received",
    label: "19 · buildRequestReceived()",
    note: "Platform lockup. The CTA is the homeowner's one link into the system — the status page.",
    doc: buildRequestReceived({
      name: "Dana Whitfield",
      projectType: "Kitchen remodel",
      statusUrl: "https://jobflex.app/request/tok_fixture",
    }),
  },
  {
    id: "b-homeowner-matched",
    label: "20 · buildHomeownerMatched()",
    note: "Platform lockup even though the copy names the matched shop — the mail is still from JobFlex, not the org (principle 20). CTA opens the status page; the fine print names the re-match option.",
    doc: buildHomeownerMatched({
      name: "Dana Whitfield",
      orgName: "Cedar & Oak Builders",
      phone: "(503) 555-0142",
      rating: "4.8",
      projectType: "Kitchen remodel",
      statusUrl: "https://jobflex.app/request/tok_fixture",
    }),
  },
  {
    id: "b-shop-client-reroute",
    label: "20c · buildShopClientReroute()",
    note: "To the shop that HAD the lead: honest that the client asked for another contractor (owner's rule #4), with their reason when given, explicit that standing is untouched.",
    doc: buildShopClientReroute({
      orgName: "Cedar & Oak Builders",
      homeownerName: "Dana Whitfield",
      projectType: "Kitchen remodel",
      reason: "Never heard from them",
    }),
  },
  {
    id: "b-homeowner-rerouting",
    label: "20d · buildHomeownerRerouting()",
    note: "Confirmation right after the homeowner's re-match button — same 24h anchor as the original receipt.",
    doc: buildHomeownerRerouting({
      name: "Dana Whitfield",
      projectType: "Kitchen remodel",
      statusUrl: "https://jobflex.app/request/tok_fixture",
    }),
  },
  {
    id: "b-homeowner-manual-queue",
    label: "20e · buildHomeownerManualQueue()",
    note: "The pool ran dry (owner's rule #3): a person takes over and no timeframe is promised.",
    doc: buildHomeownerManualQueue({
      name: "Dana Whitfield",
      projectType: "Kitchen remodel",
      statusUrl: "https://jobflex.app/request/tok_fixture",
    }),
  },
  {
    id: "b-homeowner-matched-new",
    label: "20b · buildHomeownerMatched() — shop with no reviews yet",
    note: "Rating reads 'New' rather than a misleadingly precise 0.0 (mirrors the Bayesian prior in leadCenter/matching.ts).",
    doc: buildHomeownerMatched({
      name: "Dana Whitfield",
      orgName: "Precision Roofing",
      phone: null,
      rating: "New",
      projectType: null,
    }),
  },
  {
    id: "b-partner-invite",
    label: "21 · buildPartnerInvite()",
    note: "Platform lockup. Promo code becomes an extra field row above the one-row cond box.",
    doc: buildPartnerInvite({
      name: "Alex Chen",
      code: "ALEX20",
      href: "https://example.com/influencer/set-password?token=demo",
    }),
  },
  {
    id: "b-partner-invite-no-code",
    label: "21b · buildPartnerInvite() — no promo code yet",
    note: "Without a code the box collapses to the same one-row cond shape as buildWorkerInvite.",
    doc: buildPartnerInvite({
      name: "Alex Chen",
      code: null,
      href: "https://example.com/influencer/set-password?token=demo-2",
    }),
  },
  {
    id: "b-test-email",
    label: "22 · buildTestEmail()",
    note: "Smallest build in the system — lockup, one prose line, footer. No box, no CTA. Uses the CONTRACTOR lockup (not platform) to prove the org's own mark renders.",
    doc: buildTestEmail({ org: BRAND }),
  },
  {
    id: "b-traffic-digest",
    label: "23 · buildTrafficDigest() — the analyst's daily email",
    note: "Platform lockup, to SUPPORT_NOTIFY_EMAIL. Made-up sessions read by the real analyst; the reading's Markdown follows the CTA block by block.",
    doc: trafficDigestFixture(),
  },
  {
    id: "b-admin-task-assigned",
    label: "24 · buildTaskAssigned() — /admin/tasks",
    note: "To the admin a task was given to (never to the one who gave it, never the console's shared login). Reply-to support@jobflex.app. Urgent and High wear the red kicker; the due day is the last row.",
    doc: buildTaskAssigned({
      title: "Stripe webhook retries pile up after a 500 on invoice.paid",
      by: "Ana Ortiz",
      priority: "URGENT",
      dueDate: "2026-10-14",
      description: "Seen in prod logs since Oct 9.\nRunbook: https://dashboard.stripe.com/webhooks — check the endpoint's failed deliveries.",
      href: "https://example.com/admin/tasks?task=cmv4mhubi0002gd9md3qshhkj",
      ref: "T-QSHHKJ",
    }),
  },
  {
    id: "b-admin-task-assigned-plain",
    label: "24b · buildTaskAssigned() — normal, no due day, no description",
    doc: buildTaskAssigned({ title: "Add a CSV export to the subscribers list", by: "Console", priority: "NORMAL", dueDate: null, description: "", href: "https://example.com/admin/tasks?task=x", ref: "T-5OJTNL" }),
  },
  {
    id: "b-admin-task-closed",
    label: "25 · buildTaskClosed() — done",
    note: "To the task's author when someone else closes it (Done or Canceled). Reply-to support@jobflex.app.",
    doc: buildTaskClosed({ title: "Write the October investor update", by: "Ben Walsh", status: "DONE", href: "https://example.com/admin/tasks?task=x", ref: "T-CDYGOS" }),
  },
  {
    id: "b-admin-task-canceled",
    label: "25b · buildTaskClosed() — canceled",
    doc: buildTaskClosed({ title: "Old landing A/B test cleanup", by: "Ben Walsh", status: "CANCELED", href: "https://example.com/admin/tasks?task=x", ref: "T-ABC123" }),
  },
];
