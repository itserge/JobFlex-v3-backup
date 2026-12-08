import Link from "next/link";
import type { Route } from "next";
import { db } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { getLiveTraffic, getSignupAttribution, getSignupLedger, getTrafficDashboard } from "@/actions/trafficDashboard";
import { AdminTrafficContent } from "@/components/v3/admin-traffic/admin-traffic-content";
import { CookieChoices } from "@/components/v3/admin-traffic/cookie-choices";
import { emptyTrafficReport } from "@/lib/traffic-server";
import { parseTrafficFilters } from "@/lib/traffic-query";

/** How long the page waits for the PostHog report before it paints without
 *  it (2026-10-01). A warm report (the server's cache) is ready in a few
 *  milliseconds and is rendered in place; a cold one takes 5–10 s of PostHog
 *  queries, and the page no longer waits for them: the live view, the
 *  signups and the header (from the live totals) paint at once and the
 *  report arrives in the browser — the same in-flight queries, not new ones. */
const REPORT_WAIT_MS = 400;

export default async function AdminTrafficPage() {
  await requirePlatformAdmin();
  const report = getTrafficDashboard();
  report.catch(() => undefined);
  const [signups, live, ledger] = await Promise.all([getSignupAttribution(), getLiveTraffic(), getSignupLedger()]);
  const ready = await Promise.race([report, new Promise<null>((r) => setTimeout(() => r(null), REPORT_WAIT_MS))]).catch(() => null);
  const data = ready ?? emptyTrafficReport(parseTrafficFilters({}));
  // The product pages (multi-account plan part 4, 2026-11-17): one row of links above the page, which is unchanged.
  const products = await db.adProduct.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { key: true, name: true, color: true } }).catch(() => []);
  return (
    <>
      {products.length ? (
        <nav aria-label="Traffic by product" data-traffic-product-links style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14, fontSize: 13, fontWeight: 700 }}>
          <span style={{ padding: "5px 2px" }}>All traffic ·</span>
          <Link href={"/admin/traffic/products" as Route} style={{ padding: "5px 10px", border: "1.5px solid var(--ink-line)", borderRadius: 999, color: "var(--ink)", textDecoration: "none" }}>By product</Link>
          {products.map((p, i) => (
            <Link key={p.key} href={`/admin/traffic/products/${p.key}` as Route} style={{ padding: "5px 10px", border: "1.5px solid var(--ink-line)", borderRadius: 999, color: "var(--ink)", textDecoration: "none" }}>
              <span aria-hidden="true" style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: p.color, marginRight: 6 }} />
              Traffic {i + 1} · {p.name}
            </Link>
          ))}
        </nav>
      ) : null}
      <AdminTrafficContent data={data} deferred={!ready} signups={signups} live={live} ledger={ledger} />
      {/* The cookie notice in numbers (owner, 2026-11-30; lib/consentStats). */}
      <CookieChoices />
    </>
  );
}
