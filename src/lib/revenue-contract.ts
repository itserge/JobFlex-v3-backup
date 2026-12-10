import type { ToolPlansReport } from "@/lib/toolPlans/numbers";
import type { PlanParts } from "@/lib/planParts";
import type { RenewalsReport } from "@/lib/revenueRenewals";
import type { StayReport } from "@/lib/revenueStay";
import type { YearlyReport } from "@/lib/yearlyPlans";

export type RevenuePoint = { date: string; mrr: number | null; arr: number | null; collected: number | null; daily: number | null; forecastMrr: number | null; forecastArr: number | null; forecastCollected: number | null };
export type RevenueCustomer = { id: string; name: string; email: string; plans: string; /** Each plan as parts (lib/planParts) for the plan cell; absent on a report saved before 2026-11-18. */ planList?: PlanParts[]; status: string; paymentMethod: string; monthly: number; collected: number; refunded: number; overdue: number; /** Bills recorded as paid outside Stripe (not in collected); absent before 2026-11-22. */ outside?: number; /** On a yearly plan, paid up front (lib/yearlyPlans, 2026-12-02): the year's bill and the day it renews — `monthly` holds a twelfth of it. Absent for a monthly customer and on a read saved before. */ yearly?: { upfront: number; renews: string | null }; nextDate: string | null; nextAmount: number | null; forecast: string };
export type RevenueReport = {
  asOf: string; currency: string; live: boolean; mrr: number; arr: number; collected: number; gross: number; refunds: number;
  projectedMrr: number; projectedCollected: number; eligibleTrials: number; excludedTrials: number; overdue: number;
  points: RevenuePoint[]; customers: RevenueCustomer[]; warnings: string[];
  /** Paid plan bills counted from the bill itself — no charge in the read could be tied to them (lib/revenueCollect).
   *  Absent on a read saved before 2026-11-22. */
  fromBills?: { count: number; cents: number };
  /** Plan bills recorded as paid outside Stripe (payment records only): not in collected, told apart. */
  outsideStripe?: { count: number; cents: number };
  /** The page shows a saved read while a new one runs behind it (lib/revenueSaved). */
  updating?: boolean;
  /** Set when the saved read is old because the newer ones did not finish: when the last one began and the part it
   *  was in when it stopped (lib/revenueSaved). */
  stalled?: { triedAt: string; stoppedIn: string[] };
  /** The new plans' numbers (Base + Tools, part 5 — lib/toolPlans/numbers), from the same subscriber rows as the MRR.
   *  Absent on a read saved before part 5 (the next read adds it) and when that part of the read failed. */
  toolPlans?: ToolPlansReport;
  /** Renewals — do they keep paying (lib/revenueRenewals, 2026-11-29): each month's first charges after the trial and
   *  renewals by outcome, the renewals that failed, what renews in the next 30 days. Absent on a read saved before. */
  renewals?: RenewalsReport;
  /** After a paid month — who stays, who cancels, whose card fails (lib/revenueStay, 2026-12-09): customer by customer,
   *  by the month of each renewal day, the second month apart from the later ones. From the same bills and
   *  subscriptions as the renewals. Absent on a read saved before (the next read adds it) or when that part failed. */
  stay?: StayReport;
  /** Yearly plans, paid up front (lib/yearlyPlans, 2026-12-02): how many, what they paid, their part of MRR (a twelfth
   *  of each year's bill), the money already paid for months ahead, each renewal — and the same plans one by one.
   *  From the same subscriber rows as the MRR. Absent on a read saved before (the next read adds it). */
  yearly?: YearlyReport;
};
/** One formatter for every date (2026-11-26: a new one per call cost ~28 µs, and the Stripe read's chart called it for
 *  every payment on every day — lib/revenuePoints). The day is put together from its parts, so it is YYYY-MM-DD
 *  whatever a runtime's own pattern for en-CA is. */
const PT_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
export const revenueDate = (seconds: number) => {
  const parts = PT_DAY.formatToParts(new Date(seconds * 1000));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
