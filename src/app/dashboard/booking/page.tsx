import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canSeeEarlyAccess } from "@/lib/earlyAccess";
import { isLimitedRole, NoOrgError, requireOrg, UnauthorizedError } from "@/lib/orgContext";
import { loadBookingDashboard } from "@/lib/bookingBook";
import { BookingContent } from "@/components/v3/booking-blueprint/booking-content";
import { MarkNavSeen } from "@/components/layout/MarkNavSeen";

// ONLINE BOOKING (2026-09-23) — the office side of /book/<slug>.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JobFlex · Online booking", description: "Your booking link, the visits booked, the hours and the services offered." };

export default async function BookingPage() {
  let organizationId: string;
  try {
    const ctx = await requireOrg();
    organizationId = ctx.organizationId;
    if (isLimitedRole(ctx.role)) redirect("/dashboard?error=forbidden");
    // Early access (lib/earlyAccess): hidden from every other account for now. They land on the Calendar, where a
    // booked visit shows — not on Overview, which read as a broken link from a "new booking" notice (audit brief 10,
    // SET-004). The hours themselves are set on the AI desk's Booking step, which SmartBook now links to directly.
    if (!canSeeEarlyAccess(ctx.user.email)) redirect("/dashboard/calendar");
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/auth/login?next=%2Fdashboard%2Fbooking");
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  const data = await loadBookingDashboard(organizationId);
  return (
    <>
      {/* Opening the page reads the new bookings: the Online booking badge clears (lib/badgeCounts). */}
      <MarkNavSeen surface="booking" />
      <BookingContent data={data} />
    </>
  );
}
