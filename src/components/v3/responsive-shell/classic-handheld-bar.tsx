"use client";

// THE BLACK BAR ON THE CLASSIC PAGES (owner, 2026-12-03).
//
// The classic (dashboard) route group — the settings sub-pages, the CRM / Financials / Company tabs, hire/*,
// jobs/new, projects/new, a client's and a worker's record, a trade thread, the legacy estimators — drew no top bar at
// all on a phone: its desk Topbar is `hidden md:flex`, its Sidebar `hidden lg:flex`, and below 768px all it carried
// was the old paper bottom tab bar. Every other page of the app wears the black MobileNav there. Now these do too,
// from ONE mount in app/(dashboard)/layout.tsx, and the paper tab bar (with its New job / Create proposal button) is
// gone from phones: MobileNav's + is the way to a new estimate, as on every other phone page.
//
// SAME DRAWER EVERYWHERE. MobileNav filters its drawer by what NavRoleProvider publishes — role, name, hidden pages,
// the edition's view and tool rows, badges, the plan's locks and quotas. The classic layout reads those with the
// blueprint layout's own helpers (lib/navView navViewFor, hiddenPagesFor, getBadgeCounts, getBlockedCustomPages,
// getNavLimitState), so a limited seat sees the same rows here as on any blueprint page, and a page the plan locks
// shows its padlock. Outside a provider MobileNav would draw the whole unfiltered map.
//
// ONE OF EACH. MobileNav mounts its own support composer, estimator picker and Operator dial, so the classic layout
// keeps its own composer for the desk only (ClassicDeskOnly) — two composers would both answer one Help tap. The
// Complimentary plan's film is mounted here for the bar's "What's included in my plan" (owner-locked: the handheld
// bars carry it); the classic tree mounts no film of its own, and nothing here opens it by itself.
//
// Above 768px nothing changes: no MobileNav, the desk Topbar and Sidebar exactly as they were. MobileNav (and the
// film) are imported dynamically, the house viewport switch: a desk visitor never downloads the handheld chrome or
// the global sheets its pieces bring, so nothing of it can reach a desk page's paint.
import dynamic from "next/dynamic";
import { NavRoleProvider, type NavIdentity, type NavLimit } from "@/components/v3/blueprint-shell/nav-role";
import { COMP_MARK } from "@/lib/compPlan/shared";
import { ChunkRecoveryBoundary } from "@/components/v3/shared/chunk-recovery-boundary";
import { useIsHandheld } from "./use-handheld";
import styles from "./classic-handheld-bar.module.css";

/** The ink band the bar stands in until it is there: before hydration, and while its chunk loads. */
const Hold = () => <div className={styles.hold} aria-hidden="true" />;
const MobileNav = dynamic(() => import("@/components/v3/mobile-shell/mobile-nav").then((m) => m.MobileNav), {
  ssr: false,
  loading: Hold,
});
const CompWelcome = dynamic(() => import("@/components/v3/comp-welcome/comp-welcome").then((m) => m.CompWelcome), { ssr: false });

export function ClassicHandheldBar({
  identity,
  badges,
  locked,
  limits,
  limitsExempt,
}: {
  identity: NavIdentity;
  badges?: Record<string, number>;
  locked?: string[];
  limits?: Record<string, NavLimit>;
  limitsExempt?: boolean;
}) {
  const isHandheld = useIsHandheld();
  return (
    <div className={styles.bar}>
      {isHandheld ? (
        <NavRoleProvider identity={identity} badges={badges} locked={locked} limits={limits} limitsExempt={limitsExempt}>
          {/* A chunk lost to a deploy under an open tab reloads once rather than taking the page down (its header). */}
          <ChunkRecoveryBoundary>
            <MobileNav />
            {locked?.includes(COMP_MARK) ? <CompWelcome auto={false} /> : null}
          </ChunkRecoveryBoundary>
        </NavRoleProvider>
      ) : (
        <Hold />
      )}
    </div>
  );
}

/** The desk Topbar's slot: shown above 768px exactly as before, gone at ≤768px (CSS, so the server paint is right). */
export function ClassicDeskBar({ children }: { children: React.ReactNode }) {
  return <div className={styles.desk}>{children}</div>;
}

/** Mounted above 768px only — for what MobileNav already brings on a phone (the support composer). */
export function ClassicDeskOnly({ children }: { children: React.ReactNode }) {
  return useIsHandheld() ? null : <>{children}</>;
}
