import "server-only";

// A ROOF REPORT, ORDERED FROM A BUYER'S PAGE (2026-11-19). One address in, one report out — and the owner's rule for
// the roof that will not measure: "give a chance to remeasure one more time with no charge. And if it's still a
// problem with this address, then don't charge him, and he can go to the next address."
//
//   1. the address may be tried (./shared mayTry: a report is left, and the address has not failed twice today);
//   2. one report is SET ASIDE on the page — so two orders sent at once cannot both spend the last one;
//   3. the roof is measured (lib/roofInstantMeasure, as a PREPAID order under the shop's own company: the plan's
//      month and the company's daily ceiling are not the buyer's) — and then its details are WAITED FOR: EagleView
//      sends the area first and the pitch, eave heights, facets, outline and photo seconds later. The first bought
//      report was made from the area alone (owner, 2026-11-20: "it just give us a report without waiting all the
//      measurements"); now the order waits for the rest (lib/roofInstantFinish), up to a minute and a half;
//   4. it came out → the report is used and listed, its row is written, the buyer is told by email;
//      it did not → the report goes BACK on the page at once, and the try is counted against the address only when
//      the address was the trouble (not found, no roof on it). When measuring itself is down or the answer is still
//      on its way, the report goes back and nothing is counted: that is not the address's doing.
// An address the page already holds a report for is not measured or charged again: the buyer is shown the one they have.

import { db } from "@/lib/db";
import { HOUR, rateLimitShared } from "@/lib/rateLimit";
import { finishMeasurement } from "@/lib/roofInstantFinish";
import { instantMeasure } from "@/lib/roofInstantMeasure";
import { sendReady } from "./checkout";
import { addressLine, failureWords, mayTry, sameAddressLine, reportFailed, reportMade, setAside, type ReportAddress, type ReportOrder, type ReportWallet, type WalletReport } from "./shared";
import { changeWallet, newOrderId, readWallet, writeOrder } from "./store";

export const SHOP_ORG_SLUG = "jobflex-roof-reports";
/** How long an order waits for EagleView's details after the area (they take 7–35 s; 1 in 20 longer). */
const DETAILS_WAIT_MS = 90_000;
/** The order's whole time on the buyer's page (its maxDuration is 300 s): the wait never runs past it. */
const ORDER_BUDGET_MS = 270_000;
const SHOP_ACTOR = "roof-report-shop";

/** The company every bought report is measured under: JobFlex's own, made the first time one is needed. */
export async function shopOrganizationId(): Promise<string> {
  const org = await db.organization.upsert({ where: { slug: SHOP_ORG_SLUG }, create: { name: "JobFlex Roof Reports", slug: SHOP_ORG_SLUG }, update: {}, select: { id: true } });
  return org.id;
}

export type OrderResult =
  | { ok: true; wallet: ReportWallet; report: WalletReport; already?: true }
  | { ok: false; error: string; wallet: ReportWallet | null };

export async function orderReport(input: { token: string; address: ReportAddress; baseUrl: string }): Promise<OrderResult> {
  const before = await readWallet(input.token);
  if (!before) return { ok: false, error: "This page's link is not on file. Open the link from your email again.", wallet: null };
  const line = addressLine(input.address);
  const have = before.reports.find((r) => sameAddressLine(r.address, line));
  if (have) return { ok: true, wallet: before, report: have, already: true };
  const limit = await rateLimitShared(`roof-report-order:${before.ref}`, 20, HOUR);
  if (!limit.ok) return { ok: false, error: "That is a lot of addresses in one hour. Please wait a little and try again.", wallet: before };

  // 1–2. may it be tried, and one report set aside — in one write
  const now = new Date();
  const held = await changeWallet<string>(input.token, (w) => {
    const may = mayTry(w, input.address, now);
    return may.ok ? { wallet: setAside(w) } : { refuse: may.error };
  });
  if (!held) return { ok: false, error: "This page's link is not on file.", wallet: null };
  if ("refuse" in held) return { ok: false, error: held.refuse, wallet: await readWallet(input.token) };

  // 3. the roof
  const orderId = newOrderId();
  const base: Omit<ReportOrder, "ok" | "measurementId" | "areaSqft" | "error"> = { id: orderId, wallet: before.ref, email: before.email, address: line, state: input.address.state, at: now.toISOString(), files: null, mode: before.mode };
  let measured: { id: string; areaSqft: number } | null = null;
  let why: string | null = null;
  let counts = false;
  const started = Date.now();
  try {
    const res = await instantMeasure({ ...input.address }, await shopOrganizationId(), SHOP_ACTOR, { prepaid: true });
    if (res.ok && (res.measurement.areaSqft ?? 0) > 0 && !res.unsaved) measured = { id: res.measurement.id, areaSqft: Math.round(res.measurement.areaSqft ?? 0) };
    else if (res.ok) {
      why = "The roof came back without a measured area";
      counts = true;
    } else if (res.addressNotFound) {
      why = "This address could not be found";
      counts = true;
    } else if (res.noRoof) {
      why = "No roof was found at this address";
      counts = true;
    } else if (res.stillProcessing) why = "The measurement of this roof is still on its way. Try again in a minute or two";
    else why = "Roof measuring is not answering right now. Please try again a little later";
    if (!res.ok) console.warn("[roof-report-shop] not measured:", line, "—", res.error);
  } catch (err) {
    console.error("[roof-report-shop] measuring threw:", err instanceof Error ? err.message : err);
    why = "Roof measuring is not answering right now. Please try again a little later";
  }

  // 3b. the details: what EagleView sends after the area is collected before the report counts as made. Whatever is
  // still out after the wait is said on the report, and the report is made again whole when it is next opened.
  if (measured) {
    const wait = Math.max(0, Math.min(DETAILS_WAIT_MS, ORDER_BUDGET_MS - (Date.now() - started)));
    const done = await finishMeasurement(measured.id, wait).catch((err) => {
      console.warn("[roof-report-shop] details not collected:", err instanceof Error ? err.message : err);
      return null;
    });
    if (done?.pending.length) console.warn("[roof-report-shop] details still on their way:", line, done.pending.join(","));
  }

  // 4. it came out, or the report goes back
  if (measured) {
    const report: Omit<WalletReport, "address"> = { id: orderId, at: now.toISOString(), areaSqft: measured.areaSqft };
    const after = await changeWallet<never>(input.token, (w) => ({ wallet: reportMade(w, input.address, report) }));
    await writeOrder({ ...base, ok: true, measurementId: measured.id, areaSqft: measured.areaSqft, error: null });
    const wallet = after && "wallet" in after ? after.wallet : before;
    await sendReady(wallet, line, input.baseUrl).catch((err) => console.warn("[roof-report-shop] the ready email was not sent:", err instanceof Error ? err.message : err));
    return { ok: true, wallet, report: { ...report, address: line } };
  }
  const back = await changeWallet<never>(input.token, (w) => ({ wallet: reportFailed(w, input.address, now, counts) }));
  const wallet = back && "wallet" in back ? back.wallet : await readWallet(input.token);
  await writeOrder({ ...base, ok: false, measurementId: null, areaSqft: null, error: why }).catch(() => null);
  return { ok: false, error: wallet && counts ? failureWords(wallet, input.address, why) : `${(why ?? "The roof could not be measured").replace(/\.$/, "")}. Nothing was taken from your reports.`, wallet };
}
