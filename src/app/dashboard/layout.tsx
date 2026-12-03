// Blueprint layout — wraps the promoted blueprint pages (/dashboard and
// /dashboard/proposals) in the shared donor shell, so the sidebar and topbar
// mount once and persist across navigation between them.
//
// Scope: this layout only covers routes under src/app/dashboard/. The
// classic-shell children (/dashboard/proposals/new, /create, /[id], /ai,
// /templates and the rest) live under the (dashboard) route group, a separate
// branch of the tree, and keep their own layout untouched.
//
// The shell is wrapped in ResponsiveDashboardShell rather than mounted
// directly (owner's call, 2026-07-29): at ≤768px the two routes that have a
// handheld build serve it from this same URL, so the mobile design is reachable
// by resizing /dashboard into iPhone view instead of navigating to /mobile-v2.
// The switch lives at the LAYOUT, not in the pages, because the handheld build
// brings its own complete chrome — it replaces the shell, it does not render
// inside it.

// The sidebar's account block used to print the donor's demo identity — the
// literal strings "Ivan" / "Owner" — to every signed-in user. The real identity
// is read HERE, in the server layout, because the blueprint tree has no
// SessionProvider: `useSession()` inside the shell would return null. The read
// is deliberately non-fatal — an unauthenticated visitor is redirected by the
// PAGE, and a layout that threw would break that redirect before it ran.

// ROLE GATE (added 2026-08-17). This layout also carries the fail-CLOSED
// limited-role route gate that its sibling (dashboard)/layout.tsx has had since
// the RBAC rollout. The blueprint tree is a separate branch of app/, so it never
// inherited that layout — and the blueprint pages themselves only call
// requireOrg (authenticated + in an org), never a role guard. That left the
// middleware as the ONLY thing keeping an installer off /dashboard/financials,
// and the middleware is fail-OPEN by design: it decodes the JWT and, on any
// error, lets the request through. Same list, same helpers, same redirect as
// the classic tree — role from the DB, path from the middleware-set header.

import { redirect } from "next/navigation";
import type { Route } from "next";
import { cookies, headers } from "next/headers";
import { isLimitedRole, requireOrg } from "@/lib/orgContext";
import { hiddenPagesFor } from "@/lib/earlyAccess";
import { db } from "@/lib/db";
import { SETUP_PATH, needsCompanySetup } from "@/lib/orgSetup";
import { ROLE_ROUTE_GATES, isPathAllowed } from "@/lib/roleRoutes";
import { getBlockedCustomPages } from "@/lib/customPageAccess";
import { workspaceOf } from "@/lib/editionAccess";
import { unlockedByEdition } from "@/lib/editions";
import { canUseDesignStudio } from "@/lib/design/access";
import { canUseWoodStudio, WOOD_HREF } from "@/lib/wood/access";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF } from "@/lib/advisor/gate";
import type { NavView } from "@/components/v3/blueprint-shell/nav-role";
import { UpgradeGate } from "@/components/v3/upgrade-gate/upgrade-gate";
import { isCustomBlockedPath, PLAN_ENDED_MARK, TOOLS_MARK } from "@/lib/customPlan";
import { COMP_MARK } from "@/lib/compPlan/shared";
import { getBadgeCounts } from "@/lib/badgeCounts";
import { getNavLimitState, type NavLimitInfo } from "@/lib/navLimits";
import { ResponsiveDashboardShell } from "@/components/v3/responsive-shell/responsive-dashboard-shell";
import { SIDEBAR_FOLD_COOKIE } from "@/components/v3/blueprint-shell/sidebar-fold";
import { LeadOfferPopup } from "@/components/leads/LeadOfferPopup";
import { DashboardAnnouncementDismiss } from "@/app/(dashboard)/announcement-dismiss";
import { AutoPlanWelcome } from "@/components/dashboard/AutoPlanWelcome";
import { autoPlanWelcomeView, type AutoPlanWelcomeView } from "@/lib/autoPlanWelcome";
import { metaStartTrialEvent, type MetaStartTrialEvent } from "@/lib/metaStartTrial";
import { MetaStartTrial } from "@/components/dashboard/MetaStartTrial";
import { metaCompleteRegistrationEvent, type MetaCompleteRegistrationEvent } from "@/lib/metaCompleteRegistration";
import { MetaPixelOnce } from "@/components/dashboard/MetaPixelOnce";
import { after } from "next/server";
import { capiVisitor, sendCapiEvent } from "@/lib/ads/capi";
import { pixelLive } from "@/lib/ads/pixelPick";
import { metaSentBefore, orgPixel } from "@/lib/ads/visitorPixel";
import { MetaPixelHint } from "@/components/meta-pixel-hint";
import { TrafficContext } from "@/components/providers/traffic-context";
import { TrialWatchMount } from "@/components/v3/trial-watch/trial-watch-mount";
import { trialView, type TrialView } from "@/lib/cardlessTrial";
import { trialDismissCookie, trialNoticeDismissed } from "@/lib/trialNotice";
import { TrialRibbon } from "@/components/v3/trial-card/trial-card";
import { PaymentRibbon } from "@/components/v3/payment-ribbon/payment-ribbon";
import { tourView, type TourView } from "@/lib/onboarding/progress";
import { OnboardingTour } from "@/components/v3/onboarding-tour/onboarding-tour";
import { AdvisorLauncher } from "@/components/v3/advisor/advisor-launcher";
import { phoneSetupView, type PhoneSetupView } from "@/lib/phoneSetup";
import { PhoneSetupSheet } from "@/components/company-setup/phone-setup-sheet";
import { compWelcomeSeen } from "@/lib/compPlan/welcome";
import { CompWelcome } from "@/components/v3/comp-welcome/comp-welcome";
import { emailFixView, type EmailFixView } from "@/lib/emailFix";
import { EmailConfirmWindow, EmailRibbon } from "@/components/v3/email-ribbon/email-ribbon";

/** Membership.role is a raw enum-ish string ("OWNER", "INSTALLER"). The
 *  sidebar shows it to a human, so title-case it. */
function humanRole(role: string): string {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

/** Yard and Lawn Works' own address: its menu row is listed for whoever holds it (lib/lawn/access). */
const LAWN_HREF = "/dashboard/lawn-estimator";

export default async function DashboardBlueprintLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let user: { name: string; role: string } | undefined;
  // The RAW role, kept beside the humanised one: the nav filter matches on the
  // enum value ("INSTALLER"), the account block prints the pretty one.
  let role: string | null = null;
  let name: string | null = null;
  // Early-access pages (lib/earlyAccess) this account may not see — every page
  // on that list until the account is the allowlisted one. Hidden by default,
  // so a failed identity read never draws them.
  let hidden: string[] = hiddenPagesFor(null);
  // Unread / pending-action counts by nav href, for the sidebar and the
  // handheld drawer. Read HERE for the same reason the identity is: the badge
  // module is server-only (raw tenant ids, never client-invokable) and the
  // shell below is a client tree. Stale-until-refresh is by design — the
  // MarkNavSeen stamp on each surface calls router.refresh() when a badge was
  // actually showing, which re-renders this layout with fresh counts.
  let badges: Record<string, number> | undefined;
  // The custom plan's page locks: hrefs this org did not buy, or null on every
  // other plan. Read beside the identity because both come from the same ctx.
  let lockedPages: string[] | null = null;
  // THE EDITION'S VIEW (2026-10-11, lib/editions): the workspace, the deck rows unlocked, the switch.
  let navView: NavView = { workspace: "platform", unlocked: [], switchable: false };
  // Platform announcements — published from /admin/announcements, shown as a
  // banner on every organization's dashboard. Read HERE because the shell is a
  // client tree; a failed read costs the banner, never the page.
  let announcements: Array<{
    id: string;
    title: string;
    body: string;
    priority: number;
    createdAt: Date;
    expiresAt: Date | null;
  }> = [];
  // What is left of each metered page, for the sidebar's quota pills. Same
  // failure story as the badges: cosmetic, may fail quietly.
  let navLimits: Record<string, NavLimitInfo> | undefined;
  let navLimitsExempt = false;
  // Decided inside the try, acted on OUTSIDE it: redirect() throws, and the
  // catch below would swallow it.
  let needsSetup = false;
  // For the error reporter ($exception): which org and plan hit the error.
  // The plan slug as stored; a failed read costs the label, never the page.
  let organizationId: string | null = null;
  // Who is in the app, for the admin's live view (ids only; names are looked
  // up server-side when an admin asks).
  let userId: string | null = null;
  let plan: string | null = null;
  // The card-less trial's ribbon (lib/cardlessTrial): days left and the card
  // button, or "Trial ended" while the workspace is read-only. Null on every
  // other subscription; a failed read costs the ribbon, never the page.
  let trial: TrialView | null = null;
  // A declined renewal Stripe is retrying (PAST_DUE): "Payment failed ·
  // Update your card" over every page (components/v3/payment-ribbon).
  let paymentFailed = false;
  // Came in by the short sign-up (lib/signupAutoPlan): "you're on Professional — change it any time", for the owner.
  let autoWelcome: AutoPlanWelcomeView | null = null;
  // Meta's StartTrial, due on the live site in the hour after a trial's card went in (lib/metaStartTrial).
  let startTrial: MetaStartTrialEvent | null = null;
  // Meta's CompleteRegistration, due on the live site in the first hour of a company (lib/metaCompleteRegistration).
  let registered: MetaCompleteRegistrationEvent | null = null;
  // The company's Pixel (lib/ads/visitorPixel, 2026-11-18): every page of the company initialises it, and its events
  // go to it alone. Null: none kept (a company from before) — the browser's own rule.
  let pixel: string | null = null;
  // The first-estimate tour (lib/onboarding/progress): its path, step and whether it offers itself.
  let tour: TourView | null = null;
  // A sign-up by text owes "Finish setting up your company" (lib/phoneSetup) — the owner's, until it is saved.
  let phoneSetup: PhoneSetupView | null = null;
  // The Business Advisor's floating button (stage 12): for the same people its menu row is drawn for, less a limited
  // seat (the Advisor is the owner's and the managers'). The button's own action asks the lock again on the server.
  let advisorButton = false;
  // The Complimentary plan's welcome film (components/v3/comp-welcome): mounted for a company on the plan (the top bars'
  // "What's included in my plan" opens it); `auto` = it opens by itself — never yet for this person (lib/compPlan/welcome).
  let compWelcome: { auto: boolean } | null = null;
  // "We can't deliver email to your address" (lib/emailFix, 2026-12-02): the person's address came back as not existing,
  // or was never confirmed. A failed read costs the ribbon, never the page.
  let emailFix: EmailFixView | null = null;
  try {
    const ctx = await requireOrg();
    role = ctx.role;
    organizationId = ctx.organizationId;
    userId = ctx.user.id;
    name = ctx.user.name || ctx.user.email || "Account";
    hidden = hiddenPagesFor(ctx.user.email);
    // A Google signup lands here with a placeholder org. The owner finishes
    // the company step (address + trades) before the app opens — the same
    // step 2 a password signup cannot skip.
    if (ctx.role === "OWNER") {
      const org = await db.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { id: true, address: true, tradeTypesJson: true, name: true, createdAt: true, isInternal: true },
      });
      needsSetup = Boolean(org && needsCompanySetup(org));
      // Registered = the company step done; a Google sign-up still on its placeholder company is not yet.
      if (org && !needsSetup) registered = metaCompleteRegistrationEvent(org);
      autoWelcome = await autoPlanWelcomeView(ctx.organizationId);
      phoneSetup = await phoneSetupView(ctx.organizationId, ctx.user.id);
    }
    user = { name, role: humanRole(ctx.role) };
    // CONFIRM YOUR EMAIL (owner, 2026-12-02): an unconfirmed address gets the window that cannot be closed — it asks the
    // owner's name too, so it stands in for the short "Your name" form; a sign-up by text keeps its own screen.
    emailFix = await emailFixView(ctx.user.id, { setupOwed: phoneSetup?.mode === "phone", owner: ctx.role === "OWNER", organizationId: ctx.organizationId }).catch(() => null);
    if (emailFix?.mandatory) phoneSetup = null;
    // SEPARATE awaits, each with its own failure story. Bundled in one
    // Promise.all, a transient badge-count failure (SQLite "database is
    // locked" under the dashboard's burst of parallel reads) rejected the
    // whole bundle, the outer catch swallowed it, and lockedPages stayed null
    // — the plan gate silently FAILING OPEN because unread counts hiccuped.
    // Badges may fail quietly (a missing badge is cosmetic); the gate read
    // retries once and is never allowed to take the badges down with it.
    badges = await getBadgeCounts(ctx.organizationId, ctx.user.id, ctx.role).catch(
      () => undefined,
    );
    lockedPages = await getBlockedCustomPages(ctx.organizationId).catch(() =>
      getBlockedCustomPages(ctx.organizationId),
    );
    // The Home Design Studio (lib/design/access): its sidebar row is drawn only for the accounts it opens to.
    // Yard and Lawn Works (lib/lawn/access — on sale since 2026-11-20): its row is drawn for whoever holds it — the
    // tool on a new plan, a preview account — and for nobody else (the menu shows only what the shop has).
    const [ws, designPreview, woodPreview, advisorOpen] = await Promise.all([
      workspaceOf(ctx.organizationId).catch(() => null),
      isLimitedRole(ctx.role) ? Promise.resolve(false) : canUseDesignStudio({ id: ctx.user.id, email: ctx.user.email }).catch(() => false),
      // Wood Studio (lib/wood/access, an admin test since 2026-11-20): its row is drawn only for the accounts it opens to.
      isLimitedRole(ctx.role) ? Promise.resolve(false) : canUseWoodStudio({ id: ctx.user.id, email: ctx.user.email }).catch(() => false),
      // Business Advisor (lib/advisor/access, an internal test since 2026-11-23): its row is drawn only for a tester named
      // in Admin → Business Advisor, in the company they were added in, while the switch there is on.
      canUseAdvisor(ctx.user, ctx.organizationId).catch(() => false),
    ]);
    // Read off the blocked list already in hand (no second trip to the database): a live new-plan shop's list carries
    // the new plans' mark and every address it does not hold — the lawn's is open when it is not among them. A
    // Classic shop on a paid plan (no mark of the new plans, of an ended plan, or of the complimentary plan) sees the
    // row whether it holds the add-on or not: a Classic menu shows every tool, and the page offers the add-on. The
    // preview accounts hold it whatever the plan. The pages and the actions ask lib/lawn/access themselves.
    const marks = lockedPages ?? [];
    const onNewPlans = marks.includes(TOOLS_MARK);
    const classicLive = !onNewPlans && !marks.includes(PLAN_ENDED_MARK) && !marks.includes(COMP_MARK);
    // One thing at a time: the company screen first, then the film (the first-estimate tour waits for both, below).
    if (marks.includes(COMP_MARK)) compWelcome = { auto: !phoneSetup && !emailFix?.mandatory && !(await compWelcomeSeen(ctx.organizationId, ctx.user.id)) };
    const lawnOpen = !isLimitedRole(ctx.role) && (designPreview || (onNewPlans ? !isCustomBlockedPath(lockedPages, LAWN_HREF) : classicLive));
    // The studio opens to its preview too (owner, 2026-10-19): the row and the New estimate card open for every
    // account; the studio itself says what the add-on opens. A platform admin holds it (lib/editions, hasFullAccess).
    if (ws) navView = { workspace: ws.workspace, unlocked: ws.deckLevel !== "none" ? [...unlockedByEdition("deck")] : [], switchable: ws.switchable };
    const listed = [...(designPreview ? ["/dashboard/design-studio"] : []), ...(woodPreview ? [WOOD_HREF] : []), ...(lawnOpen ? [LAWN_HREF] : []), ...(advisorOpen ? [ADVISOR_HREF] : [])];
    if (listed.length) navView = { ...navView, tools: listed };
    advisorButton = advisorOpen && !isLimitedRole(ctx.role);
    announcements = await db.announcement
      .findMany({
        where: {
          scope: "PLATFORM",
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        take: 6,
        select: { id: true, title: true, body: true, priority: true, createdAt: true, expiresAt: true },
      })
      .catch(() => []);
    const limitState = await getNavLimitState(ctx.organizationId).catch(() => undefined);
    navLimits = limitState?.counters;
    navLimitsExempt = limitState?.exempt ?? false;
    trial = await trialView(ctx.organizationId).catch(() => null);
    const planRow = await db.subscription
      .findUnique({ where: { organizationId: ctx.organizationId }, select: { plan: true, status: true } })
      .catch(() => undefined);
    plan = planRow === undefined ? null : (planRow?.plan ?? "FREE");
    paymentFailed = ["PAST_DUE", "UNPAID"].includes(planRow?.status ?? "");
    if (planRow?.status === "TRIALING") startTrial = await metaStartTrialEvent(ctx.organizationId);
    if (pixelLive()) {
      pixel = await orgPixel(ctx.organizationId);
      // Once per company, whichever browser sent it (lib/ads/visitorPixel metaSentBefore).
      if (startTrial && (await metaSentBefore("StartTrial", ctx.organizationId))) startTrial = null;
      if (registered && (await metaSentBefore("CompleteRegistration", ctx.organizationId))) registered = null;
    }
    // The server's own copies (Conversions API, lib/ads/capi — 2026-11-17): the same events with the same ids as the
    // browser's (`cr-<org>`, `st-<org>`), at the same moment, to the same Pixel — the company's (2026-11-18); sent after
    // the response, once per company, only where that Pixel's account has server events on.
    if (registered || startTrial) {
      const visitor = await capiVisitor("/dashboard");
      const capiOrg = ctx.organizationId;
      const capiEmail = ctx.user.email;
      const reg = registered;
      const st = startTrial;
      after(async () => {
        if (reg) await sendCapiEvent({ event: "CompleteRegistration", eventId: reg.eventId, organizationId: capiOrg, email: capiEmail, visitor });
        if (st) {
          await sendCapiEvent({
            event: "StartTrial", eventId: st.eventId, organizationId: capiOrg, email: capiEmail, visitor,
            custom: st.value === null ? { content_name: st.contentName } : { value: st.value, currency: st.currency, predicted_ltv: st.predictedLtv, content_name: st.contentName },
          });
        }
      });
    }
    // The tour waits for the company screen and for the welcome film: one thing at a time.
    tour = phoneSetup || emailFix?.mandatory || compWelcome?.auto ? null : await tourView({ user: ctx.user, organizationId: ctx.organizationId, role: ctx.role }).catch(() => null);
  } catch {
    // Signed out, or no membership yet. The page decides what happens next.
  }

  if (needsSetup) redirect(SETUP_PATH as Route);

  // Fail-closed: an unreadable path is not a pass. Only a role WITH a gate is
  // restricted, so office roles are untouched, and a signed-out visitor (role
  // null) still falls through to the page's own redirect-to-login.
  const gate = role ? ROLE_ROUTE_GATES[role] : undefined;
  if (gate) {
    const pathname = (await headers()).get("x-pathname") ?? "";
    if (pathname && !isPathAllowed(gate, pathname)) redirect(gate.home as Route);
  }

  // THE CUSTOM PLAN'S PAGE GATE — same inputs as the role gate above (plan
  // from the DB, path from the middleware-set header, fail-closed), but it
  // RENDERS the upgrade offer at the blocked URL instead of redirecting
  // (owner's call, 2026-08-31): the nav draws locked pages as dimmed padlocked
  // rows that still navigate, and this is what they open onto. The children —
  // the page's own server component — are never rendered for a blocked path,
  // so the gate is the boundary, not a curtain.
  let customGate: React.ReactNode = null;
  if (lockedPages?.length) {
    const pathname = (await headers()).get("x-pathname") ?? "";
    if (pathname && isCustomBlockedPath(lockedPages, pathname)) {
      customGate = <UpgradeGate pathname={pathname} locked={lockedPages} isOwner={role === "OWNER"} />;
    }
  }

  // The lead pop-up was mounted only in the CLASSIC layout, so on the blueprint
  // tree — which is where the app actually lives now — a lead routed to a shop
  // announced itself nowhere.
  //
  // OWNER ONLY. A lead carries a homeowner's name, phone and job description,
  // and it is the owner who answers for the shop: the arrival announces itself
  // to them and to nobody else. Everyone who can work a lead still SEES it —
  // managers and sales open the Leads page and act there — but the interruption
  // belongs to one person (owner's call, 2026-08-27; same rule as the email,
  // see lib/notify's ownerEmailFor).
  const canHandleLeads = role === "OWNER";

  // The folded sidebar is remembered in a cookie (not localStorage) so the
  // server paints it folded — a stored flag read after hydration would flash
  // the wide sidebar on every page load.
  const sidebarFolded = (await cookies()).get(SIDEBAR_FOLD_COOKIE)?.value === "1";
  // Not over the trial's own page, which says the same thing at full size.
  const onTrialPage = trial ? ((await headers()).get("x-pathname") ?? "").startsWith("/dashboard/trial") : false;
  // Nor once dismissed on this step (lib/trialNotice) — read here, so a
  // dismissed ribbon is never painted and then taken away.
  const trialDismissed =
    trial && organizationId ? trialNoticeDismissed(trial, (await cookies()).get(trialDismissCookie(organizationId))?.value) : false;

  return (
    <>
      {/* Outside the shell: on a phone the mapped handheld pages replace `children`, and this must mount on both. */}
      <MetaPixelHint pixel={pixel} />
      {startTrial ? <MetaStartTrial event={startTrial} pixelId={pixel} /> : null}
      {registered ? <MetaPixelOnce name="CompleteRegistration" organizationId={registered.organizationId} eventId={registered.eventId} pixelId={pixel} /> : null}
      {/* Outside the shell for the same reason: the desk and the handheld trees both carry the tour. */}
      {tour ? <OnboardingTour view={tour} /> : null}
      {phoneSetup ? <PhoneSetupSheet view={phoneSetup} /> : null}
      {emailFix?.mandatory ? <EmailConfirmWindow view={emailFix} /> : null}
      {/* Outside the shell too: both trees' top bars open it. Keyed by company, so a switch starts it afresh. */}
      {compWelcome && organizationId ? <CompWelcome key={organizationId} auto={compWelcome.auto} /> : null}
      {/* Outside the shell too: the Advisor's button is on the handheld pages as well. Keyed by person and company, so a switch clears it. */}
      {advisorButton && organizationId && userId ? <AdvisorLauncher key={`${organizationId}:${userId}`} scope={`${organizationId}:${userId}`} /> : null}
      <ResponsiveDashboardShell
        sidebarFolded={sidebarFolded}
        user={user}
        identity={{ role, name, hidden, view: navView }}
        badges={badges}
        locked={lockedPages ?? undefined}
        limits={navLimits}
        limitsExempt={navLimitsExempt}
        handheldBanner={
          emailFix && !emailFix.mandatory ? (
            <EmailRibbon view={emailFix} only="dock" />
          ) : trial && !onTrialPage ? (
            trialDismissed ? null : <TrialRibbon view={trial} isOwner={role === "OWNER"} orgId={organizationId ?? ""} only="dock" />
          ) : paymentFailed ? (
            <PaymentRibbon isOwner={role === "OWNER"} only="dock" />
          ) : null
        }
        overviewNotice={
          autoWelcome || announcements.length > 0 ? (
            <>
              {autoWelcome ? <AutoPlanWelcome view={autoWelcome} /> : null}
              {announcements.length > 0 ? <DashboardAnnouncementDismiss announcements={announcements} /> : null}
            </>
          ) : null
        }
      >
        <TrafficContext role={role} plan={plan} organizationId={organizationId} userId={userId} />
        {organizationId && <TrialWatchMount />}
        {trial && !onTrialPage && !trialDismissed && <TrialRibbon view={trial} isOwner={role === "OWNER"} orgId={organizationId ?? ""} />}
        {paymentFailed && !trial && <PaymentRibbon isOwner={role === "OWNER"} />}
        {emailFix && !emailFix.mandatory ? <EmailRibbon view={emailFix} /> : null}
        {autoWelcome && <AutoPlanWelcome view={autoWelcome} />}
        {announcements.length > 0 && <DashboardAnnouncementDismiss announcements={announcements} />}
        {customGate ?? children}
        {canHandleLeads ? <LeadOfferPopup /> : null}
      </ResponsiveDashboardShell>
    </>
  );
}
