"use server";

// THE ROOF REPORT SHOP'S ACTIONS (2026-11-19) — what the public page and a buyer's page send. Nobody here is signed
// in: the buyer's page is opened by its link (the token), and that link is the only key. Every action counts its
// caller by IP against a ceiling, since anyone on the internet can call it.

import { appBaseUrl } from "@/lib/appUrl";
import { HOUR, clientIp, rateLimitShared } from "@/lib/rateLimit";
import { sendMyLinks, startReportCheckout, type CheckoutStart } from "@/lib/roofReportShop/checkout";
import { orderReport, type OrderResult } from "@/lib/roofReportShop/order";
import { cleanAddress, cleanCompany, cleanEmail, isWalletToken } from "@/lib/roofReportShop/shared";
import { readWallet, walletsOfEmail } from "@/lib/roofReportShop/store";

const busy = { ok: false as const, error: "Too many tries from this connection. Please wait a few minutes and try again." };

/** The public page's "Buy": a new buyer's page for this email, and Stripe's payment page for the pack. */
export async function buyReportPack(input: { packId: string; email: string; company: string; phone?: string }): Promise<CheckoutStart> {
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "Type the email the reports should be sent to." };
  const company = cleanCompany(input.company, input.phone ?? "");
  if (!company) return { ok: false, error: "Type the company name to print on the reports." };
  if (!(await rateLimitShared(`roof-report-buy:${await clientIp()}`, 12, HOUR)).ok) return busy;
  return startReportCheckout({ packId: input.packId, email, company, baseUrl: await appBaseUrl() });
}

/** A buyer's page's "Add a pack": Stripe's page, the reports land on this same page. */
export async function addReportPack(input: { token: string; packId: string }): Promise<CheckoutStart> {
  if (!isWalletToken(input.token)) return { ok: false, error: "This page's link is not on file." };
  const wallet = await readWallet(input.token);
  if (!wallet) return { ok: false, error: "This page's link is not on file." };
  if (!(await rateLimitShared(`roof-report-buy:${await clientIp()}`, 12, HOUR)).ok) return busy;
  return startReportCheckout({ packId: input.packId, email: wallet.email, company: wallet.company, token: wallet.token, baseUrl: await appBaseUrl() });
}

/** A buyer's page's "Make the report": one address, one report — or the report back when the roof will not measure. */
export async function orderRoofReport(input: { token: string; address: string; city: string; state: string; zip: string }): Promise<OrderResult> {
  if (!isWalletToken(input.token)) return { ok: false, error: "This page's link is not on file.", wallet: null };
  const address = cleanAddress(input);
  if (!address) return { ok: false, error: "Type the street address, the city, the two-letter state and the 5-digit ZIP.", wallet: await readWallet(input.token) };
  if (!(await rateLimitShared(`roof-report-make:${await clientIp()}`, 40, HOUR)).ok) return { ...busy, wallet: await readWallet(input.token) };
  return orderReport({ token: input.token, address, baseUrl: await appBaseUrl() });
}

/** "Send me my link": the same answer whether or not the email holds any reports. */
export async function sendMyReportLink(input: { email: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "Type the email you bought the reports with." };
  if (!(await rateLimitShared(`roof-report-link:${await clientIp()}`, 6, HOUR)).ok) return busy;
  if (!(await rateLimitShared(`roof-report-link-to:${email}`, 3, HOUR)).ok) return { ok: true };
  try {
    await sendMyLinks(await walletsOfEmail(email), email, await appBaseUrl());
  } catch (err) {
    console.warn("[roof-report-shop] the link letter was not sent:", err instanceof Error ? err.message : err);
  }
  return { ok: true };
}
