// ADMIN → BUSINESS ADVISOR → PREVIEW AS A NEW CUSTOMER — /admin/advisor/offer (2026-11-27, stage 19). The price screen
// a contractor would see before the Advisor is turned on for them, in test mode: platform admins only (the founder's
// choice), the price exactly as set in Admin, and "Get started" recording a consent and nothing else.
//
// The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { offerLines } from "@/lib/advisor/offer";
import { readOffer } from "@/lib/advisor/offerServer";
import { AdvisorOffer } from "@/components/v3/admin-advisor/advisor-offer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor · Price preview",
  description: "The Business Advisor's price screen as a new customer would see it — a test preview, platform admins only.",
  robots: { index: false, follow: false },
};

export default async function AdminAdvisorOfferPage() {
  await requirePlatformAdmin();
  const offer = await readOffer();
  return (
    <div className="page" data-admin-advisor-offer>
      <div className="page-head">
        <div>
          <div className="kicker">Platform · Tools · Business Advisor</div>
          <h1 className="page-title">Preview as a new customer</h1>
        </div>
        <a className="btn btn-ghost" href="/admin/advisor" data-offer-back>
          Back to Business Advisor
        </a>
      </div>
      <AdvisorOffer lines={offer ? offerLines(offer) : null} offerSetAt={offer?.setAt ?? null} />
    </div>
  );
}
