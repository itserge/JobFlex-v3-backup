import "server-only";

// A PACK OF ROOF REPORTS, PAID (2026-11-19, owner: "make sure the Stripe connected"). The AI desk's minute pack
// (lib/aiDesk/packs) applied to a buyer with no account: Stripe Checkout in payment mode, card only, the price built
// from ./shared's tariff (never a Stripe price id to keep in step). The buyer's page is made BEFORE the payment — Stripe
// sends them back to it (through /roof-report/paid and /roof-report/thanks, for Meta's Purchase) — and stays empty
// until the money is in.
//
// The pack lands on the balance from two doors, whichever opens first: the buyer's own page when they come back from
// Stripe (finishReportCheckout), and Stripe's webhook (completeFromReportSession — the buyer who closes the tab still
// gets their reports, and the link by email). ./store landPurchase lets only one of them add the reports.
//
// THE PRICE IS READ ON THE SERVER AT THE CLICK (./prices, Admin → Instant roof reports): the button's own number is
// never trusted, and Stripe's page shows the buyer the amount before they pay. A pack is LANDED by its id — the ids
// and their report counts never change — so one paid at an older price, or taken off sale since, lands the same.
//
// Runs on the mode Admin → Integrations has Stripe in (live or test); a pack bought in test mode is marked so and the
// admin's numbers keep the two apart.

import { createHash } from "crypto";
import type Stripe from "stripe";
import { getStripeClient, isStripeEnabled } from "@/lib/sdk/stripe";
import { sendEmail } from "@/lib/sdk/resend";
import { CARD_ONLY_CHECKOUT } from "@/lib/stripeCheckoutCard";
import { capiReportPurchase, keepReportVisitor, reportPurchaseEventId, reportVisitor } from "@/lib/ads/capi";
import { REPORT_PAID_PATH, REPORT_PURPOSE, REPORT_SHOP_PATH, dollars, isWalletToken, packById, walletPath, type ReportPack, type ReportPurchase, type ReportWallet } from "./shared";
import { readReportPacks } from "./prices";
import { createWallet, landPurchase, readWallet } from "./store";

export const reportShopOpen = (): boolean => isStripeEnabled();

const describe = (pack: ReportPack) => `JobFlex instant roof report · ${pack.name}`;

/** A second request under the same key while the first is in flight is answered 409 by Stripe. */
async function withIdempotencyRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { type?: string; code?: string };
      const inFlight = e?.type === "StripeIdempotencyError" || e?.code === "idempotency_key_in_use";
      if (!inFlight || i >= 4) throw err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
}

export type CheckoutStart = { ok: true; url: string } | { ok: false; error: string };

/**
 * "Buy": Stripe's page for one pack. `token`: the buyer's own page when they add a pack from it; without one a new
 * page is made for the email given. One session per page, pack and quarter-hour — a double click is one page.
 */
export async function startReportCheckout(input: { packId: string; email: string; company: { name: string; phone: string | null }; token?: string | null; baseUrl: string }): Promise<CheckoutStart> {
  // The price in force NOW (Admin → Instant roof reports, ./prices) — never a number from the browser — and only a
  // pack that is on sale.
  const pack = packById(input.packId, await readReportPacks());
  if (!pack) return { ok: false, error: "That pack is not on sale just now. Pick one of the packs shown and try again." };
  if (!reportShopOpen()) return { ok: false, error: "Card payments are not switched on yet. Please try again later." };
  const { stripe, mode } = await getStripeClient();
  let wallet: ReportWallet | null = input.token ? await readWallet(input.token) : null;
  if (input.token && !wallet) return { ok: false, error: "This page's link is not on file. Open the link from your email again." };
  wallet ??= await createWallet({ email: input.email, company: input.company, mode });
  const metadata: Record<string, string> = { jf_purpose: REPORT_PURPOSE, wallet: wallet.token, walletRef: wallet.ref, pack: pack.id, reports: String(pack.reports), priceCents: String(pack.cents) };
  const back = `${input.baseUrl}${walletPath(wallet.token)}`;
  // Meta's Purchase needs the buyer as this request sees them; kept on our side by session (lib/ads/capi).
  const visitor = await reportVisitor(REPORT_SHOP_PATH);
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    ...CARD_ONLY_CHECKOUT,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: pack.cents,
          product_data: { name: describe(pack), description: `${pack.reports === 1 ? "One instant roof report" : `${pack.reports} instant roof reports`}: the aerial photos, the measurements and the material list with its cost. A report is used only when it comes out. They don't expire.` },
        },
      },
    ],
    customer_email: wallet.email,
    payment_intent_data: { description: describe(pack), metadata, receipt_email: wallet.email },
    metadata,
    client_reference_id: wallet.ref,
    // Through /roof-report/paid → /roof-report/thanks (the browser's Purchase: the buyer's page has no Pixel) → the page.
    success_url: `${input.baseUrl}${REPORT_PAID_PATH}?w=${wallet.token}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: input.token ? `${back}?checkout=cancelled` : `${input.baseUrl}${REPORT_SHOP_PATH}?checkout=cancelled#buy`,
  };
  const bucket = Math.floor(Date.now() / 900_000);
  const salt = createHash("sha256").update([wallet.token, pack.id, input.baseUrl, String(bucket)].join("|")).digest("hex").slice(0, 16);
  try {
    const session = await withIdempotencyRetry(() => stripe.checkout.sessions.create(params, { idempotencyKey: `jf-roof-report-checkout-${salt}` }));
    if (!session.url) return { ok: false, error: "Stripe did not open its payment page. Please try again." };
    await keepReportVisitor(session.id, visitor);
    return { ok: true, url: session.url };
  } catch (err) {
    console.error("[roof-report-shop] checkout not opened:", err instanceof Error ? err.message : err);
    return { ok: false, error: "The payment page could not be opened. Please try again in a minute." };
  }
}

const refId = (v: string | { id: string } | null | undefined): string | null => (typeof v === "string" ? v : (v?.id ?? null));

/** A paid session's pack on its buyer's page — once — and the link sent by email the time it lands. */
async function land(session: Stripe.Checkout.Session, mode: "live" | "test", baseUrl: string): Promise<{ status: "added" | "invalid"; already?: boolean; wallet?: ReportWallet; reports?: number }> {
  const token = session.metadata?.wallet ?? "";
  const pack = packById(session.metadata?.pack);
  if (!isWalletToken(token) || !pack) return { status: "invalid" };
  const wallet = await readWallet(token);
  if (!wallet) return { status: "invalid" };
  const purchase: ReportPurchase = { session: session.id, wallet: wallet.ref, email: wallet.email, company: wallet.company.name, pack: pack.id, reports: pack.reports, cents: session.amount_total ?? pack.cents, at: new Date().toISOString(), mode };
  const landed = await landPurchase(token, pack, purchase);
  if (!landed.wallet) return { status: "invalid" };
  if (landed.added) {
    await sendLink(landed.wallet, pack, purchase.cents, baseUrl).catch((err) => console.warn("[roof-report-shop] the link was not sent by email:", err instanceof Error ? err.message : err));
    // Meta's Purchase from the server, once: the door that landed the pack sends it (never throws).
    await capiReportPurchase(session, mode === "live");
  }
  return { status: "added", already: !landed.added, wallet: landed.wallet, reports: pack.reports };
}

/** Back from Stripe (`/roof-report/my/<token>?paid=1&session_id=…`). */
export async function finishReportCheckout(token: string, sessionId: string, baseUrl: string): Promise<{ status: "added" | "pending" | "invalid"; already?: boolean; wallet?: ReportWallet; reports?: number }> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId) || !isWalletToken(token)) return { status: "invalid" };
  const { stripe, mode } = await getStripeClient();
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    return { status: "invalid" };
  }
  if (session.metadata?.jf_purpose !== REPORT_PURPOSE || session.metadata.wallet !== token) return { status: "invalid" };
  if (session.payment_status !== "paid") return { status: "pending" };
  if (!refId(session.payment_intent)) return { status: "invalid" };
  return land(session, mode, baseUrl);
}

/** The way back from Stripe (/roof-report/paid): the buyer's page, and — when paid — the browser's Purchase for
 *  /roof-report/thanks. Lands nothing (the buyer's page does). Null when the session is not a report pack's. */
export async function paidReturn(token: string, sessionId: string): Promise<{ back: string; purchase: { e: string; v: number; c: string; n: number } | null } | null> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId) || !isWalletToken(token)) return null;
  const { stripe } = await getStripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId).catch(() => null);
  if (!session || session.metadata?.jf_purpose !== REPORT_PURPOSE || session.metadata.wallet !== token) return null;
  const back = `${walletPath(token)}?paid=1&session_id=${encodeURIComponent(sessionId)}`;
  if (session.payment_status !== "paid") return { back, purchase: null };
  const cents = session.amount_total ?? 0;
  return { back, purchase: cents > 0 ? { e: reportPurchaseEventId(session.id), v: cents / 100, c: (session.currency ?? "usd").toUpperCase(), n: Number(session.metadata.reports) || 1 } : null };
}

/** The webhook's checkout.session.completed: true when the session was a report pack (handled, or not ours to take further). */
export async function completeFromReportSession(session: Stripe.Checkout.Session, livemode: boolean, baseUrl: string): Promise<boolean> {
  if (session.metadata?.jf_purpose !== REPORT_PURPOSE) return false;
  if (session.payment_status !== "paid" || !refId(session.payment_intent)) return true;
  await land(session, livemode ? "live" : "test", baseUrl);
  return true;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function letter(lines: string[], link: string): { html: string; text: string } {
  const text = `${lines.join("\n\n")}\n\n— JobFlex`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.55;color:#0a0a0a">${lines.map((x) => `<p>${esc(x).replace(esc(link), `<a href="${esc(link)}">${esc(link)}</a>`)}</p>`).join("")}<p>— JobFlex</p></div>`;
  return { html, text };
}

/** "Your roof reports": the private link, sent when a pack lands. */
async function sendLink(wallet: ReportWallet, pack: ReportPack, paidCents: number, baseUrl: string): Promise<void> {
  const link = `${baseUrl}${walletPath(wallet.token)}`;
  const lines = [
    `Thank you. ${pack.reports === 1 ? "One instant roof report is" : `${pack.reports} instant roof reports are`} on your page (${dollars(paidCents)} paid).`,
    `Your page: ${link}`,
    "Type an address there and the report is ready in about a minute. A report is used only when it comes out: if a roof cannot be measured, nothing is taken.",
    "Keep this email. The link is the key to your reports: anyone who has it can open them, and there is no password to remember.",
  ];
  await sendEmail({ mailClass: "transactional", kind: "receipt", to: wallet.email, subject: "Your JobFlex instant roof reports", ...letter(lines, link) });
}

/** "A report is ready": sent when a roof has been measured. */
export async function sendReady(wallet: ReportWallet, address: string, baseUrl: string): Promise<void> {
  const link = `${baseUrl}${walletPath(wallet.token)}`;
  const lines = [`The instant roof report for ${address} is ready.`, `Open it on your page: ${link}`, `${wallet.credits === 0 ? "That was the last report on your page." : `${wallet.credits} ${wallet.credits === 1 ? "report is" : "reports are"} left on your page.`}`];
  await sendEmail({ mailClass: "transactional", kind: "receipt", to: wallet.email, subject: `Instant roof report ready: ${address}`, ...letter(lines, link) });
}

/** "Send me my link": every page an email holds, in one letter. Says nothing to the asker about whether there were any. */
export async function sendMyLinks(wallets: ReportWallet[], email: string, baseUrl: string): Promise<void> {
  if (!wallets.length) return;
  const links = wallets.map((w) => `${baseUrl}${walletPath(w.token)}`);
  const lines = ["Here is the link to your JobFlex instant roof reports:", ...links.map((l, i) => `${wallets[i].credits} left, ${wallets[i].reports.length} made: ${l}`), "Anyone who has a link can open its reports, so keep this email to yourself."];
  const text = `${lines.join("\n\n")}\n\n— JobFlex`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.55;color:#0a0a0a">${lines.map((x) => `<p>${links.reduce((h, l) => h.replace(esc(l), `<a href="${esc(l)}">${esc(l)}</a>`), esc(x))}</p>`).join("")}<p>— JobFlex</p></div>`;
  await sendEmail({ mailClass: "transactional", kind: "receipt", to: email, subject: "The link to your JobFlex instant roof reports", html, text });
}
