// THE SUB'S OWN "PAY NOW" LINK (2026-11-20 — owner: "subcontractor will send me an invoice, for example, from
// QuickBooks, with the button Pay Now. Can I just put my card info and pay it? Just right from JobFlex from their
// invoice?"). The pure half (lib/subPay/payLink): which sites a found link is trusted on, an address fit to keep and
// open (https, a named host, a mail filter's wrapper taken off), the links of an email's HTML with the words they
// wear, the one that pays the invoice (never a look-alike site, a front door or a help page), the amount a letter
// states as due, and the pay box's words — plain for a known site, a warning for one the office pasted that JobFlex
// does not know.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/sub-pay-link.check.ts
import { amountDueIn, cleanPayUrl, describePayLink, linksInHtml, linksInText, payLinkMark, payLinkOf, payLinkWords, paySiteOf, readsAsInvoice } from "../../../src/lib/subPay/payLink";
import { payLinkKey, subPayPrefix } from "../../../src/lib/subPay/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

const QB = "https://connect.intuit.com/portal/app/CommerceNetwork/view/scs-v1-0a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5?locale=en_US&cta=viewinvoicenow";
const qbMail = `<html><body><table><tr><td>INVOICE 627284 DETAILS</td></tr><tr><td>SmartSpace Closet</td></tr><tr><td>DUE 12/20/2026</td><td>$7,246.83</td></tr>
<tr><td><a href="${QB.replace(/&/g, "&amp;")}" style="background:#2ca01c">Review and pay</a></td></tr>
<tr><td><a href="https://quickbooks.intuit.com/">Powered by QuickBooks</a> <a href="https://security.intuit.com/privacy">Privacy</a> <a href="https://www.intuit.com/legal/terms/">Terms</a></td></tr></table></body></html>`;

// ── The sites a found link is trusted on ─────────────────────────────────────────────────────────────────────────
check("QuickBooks, Stripe, Square, PayPal by the end of the host's name", paySiteOf("connect.intuit.com") === "QuickBooks" && paySiteOf("invoice.stripe.com") === "Stripe" && paySiteOf("squareup.com") === "Square" && paySiteOf("www.paypal.com") === "PayPal");
check("…a look-alike is nobody: intuit.com.evil.co, quickbooks-pay.example.com, notstripe.com", paySiteOf("intuit.com.evil.co") === null && paySiteOf("quickbooks-pay.example.com") === null && paySiteOf("notstripe.com") === null);

// ── An address fit to keep and open ──────────────────────────────────────────────────────────────────────────────
check("https only; no bare numbers, no localhost, nobody's password in it", cleanPayUrl(QB) === QB && cleanPayUrl(QB.replace("https", "http")) === null && cleanPayUrl("https://10.0.0.1/pay") === null && cleanPayUrl("https://localhost/pay") === null && cleanPayUrl("https://a:b@connect.intuit.com/x") === null && cleanPayUrl("javascript:alert(1)") === null && cleanPayUrl("") === null && cleanPayUrl(null) === null);
check("an email's &amp; is read as &; spaces around are dropped", cleanPayUrl(`  ${QB.replace(/&/g, "&amp;")} `) === QB);
check("Outlook's Safe Links and Google's redirect are unwrapped to the address inside", cleanPayUrl(`https://nam02.safelinks.protection.outlook.com/?url=${encodeURIComponent(QB)}&data=05`) === QB && cleanPayUrl(`https://www.google.com/url?q=${encodeURIComponent(QB)}&sa=D`) === QB);
check("…a wrapper around a plain-http address is still refused", cleanPayUrl(`https://nam02.safelinks.protection.outlook.com/?url=${encodeURIComponent("http://connect.intuit.com/x")}`) === null);
check("a link described: its host without www, its site, known or not", JSON.stringify(describePayLink("https://www.paypal.com/invoice/p/#INV2-ABCD")) === JSON.stringify({ url: "https://www.paypal.com/invoice/p/#INV2-ABCD", host: "paypal.com", site: "PayPal", known: true }) && describePayLink("https://pay.acmeplumbing.com/inv/123")?.known === false && describePayLink("https://pay.acmeplumbing.com/inv/123")?.site === null);

// ── Finding it in an invoice ─────────────────────────────────────────────────────────────────────────────────────
const fromQb = payLinkOf(linksInHtml(qbMail));
check("a QuickBooks invoice email: the 'Review and pay' button — not the footer's front door, privacy or terms", fromQb?.url === QB && fromQb.site === "QuickBooks", fromQb);
check("the links of an email come with the words they wear", linksInHtml(qbMail)[0].words === "Review and pay" && linksInHtml(qbMail).length === 4);
check("a button that is a picture: its caption is its words (Square's 'Pay Invoice')", payLinkOf(linksInHtml(`<a href="https://squareup.com/pay-invoice/inv:0-ChAbCdEfGhIjKlMnOpQrSt"><img alt="Pay Invoice" src="https://squareup.com/btn.png"></a><a href="https://squareup.com/help/us/en">Help</a>`))?.url === "https://squareup.com/pay-invoice/inv:0-ChAbCdEfGhIjKlMnOpQrSt");
check("an address printed in a PDF's words (Stripe's 'Pay online: …'), its full stop dropped", payLinkOf(linksInText("Pay online: https://invoice.stripe.com/i/acct_1AbCdEfGhIjKlMnO/live_YWNjdF8xQWJDZEVmR2hJaktsTW5P0100abcdef. Thank you."))?.url === "https://invoice.stripe.com/i/acct_1AbCdEfGhIjKlMnO/live_YWNjdF8xQWJDZEVmR2hJaktsTW5P0100abcdef");
check("look-alike sites are never picked, whatever their words say", payLinkOf(linksInHtml(`<a href="https://quickbooks-pay.example.com/invoice/abcdef0123456789abcdef">Pay now</a><a href="https://intuit.com.evil.co/pay/abcdef0123456789abcdef">Review and pay</a>`)) === null);
check("a known site's front door or help page alone is no pay link; nothing found is nothing", payLinkOf(linksInHtml(`<a href="https://quickbooks.intuit.com/">QuickBooks</a><a href="https://squareup.com/help/us/en">Help</a>`)) === null && payLinkOf([]) === null && payLinkOf(linksInHtml(null)) === null);
check("of two on known sites, the one that says 'pay' loudest", payLinkOf([{ url: "https://app.qbo.intuit.com/app/invoice?txnId=12345678901234567", words: "View invoice" }, { url: QB, words: "Pay now" }])?.url === QB);
// Whether the link's own words promised a payment: a QuickBooks "View invoice" opens the same page whether the sub
// takes cards there or not, so the pay box must not promise a Pay button it has not seen.
check("a found link says whether its own words promised a payment", fromQb?.pays === true && payLinkOf([{ url: QB, words: "View invoice" }])?.pays === false && payLinkOf([{ url: QB }])?.pays === false);
const printed = linksInText("Invoice 12\nPay online: https://invoice.stripe.com/i/acct_1AbCdEfGhIjKlMnO/live_YWNjdF8xQWJDZEVmR2hJaktsTW5P0100abcdef. Thank you.");
check("an address printed after 'Pay online:' carries those words — it pays", printed[0].words === "Pay online:" && payLinkOf(printed)?.pays === true, printed);
check("…and 'Review and pay <https://…>' in a letter's plain part; a bare address wears no words", linksInText(`Review and pay <${QB}>`)[0].words === "Review and pay" && linksInText(QB)[0].words === undefined);
check("the same address seen twice (the button, and printed under it): its loudest words count, in either order", payLinkOf([{ url: QB }, { url: QB, words: "Review and pay" }])?.pays === true && payLinkOf([{ url: QB, words: "Review and pay" }, { url: QB }])?.pays === true);
check("a letter reads as an invoice by its subject or by an amount it states — a thank-you with 'Pay online' does not", readsAsInvoice("Fwd: Invoice 627284 from SmartSpace Closet", "") && readsAsInvoice("Re: Quote request [RFQ-1007]", "Balance due $500.00") && !readsAsInvoice("Re: Quote request [RFQ-1007]", "Thanks for the work! Pay online any time.") && !readsAsInvoice(null, null));

// ── The amount a letter states ───────────────────────────────────────────────────────────────────────────────────
check("the one dollar figure a QuickBooks email names: $7,246.83", amountDueIn("INVOICE 627284 DETAILS SmartSpace Closet DUE 12/20/2026 $7,246.83 Review and pay") === 7246.83);
check("'Balance due: $1,234.50 of $5,000.00' → 1234.5; two figures and no 'due' → nobody guesses", amountDueIn("Balance due: $1,234.50 of $5,000.00 total") === 1234.5 && amountDueIn("Deposit $500.00, final $700.00") === null && amountDueIn("") === null && amountDueIn(null) === null);

// ── The pay box's words ──────────────────────────────────────────────────────────────────────────────────────────
const known = payLinkWords("SmartSpace Closet", describePayLink(QB)!);
check("a known site: where it opens, that the card is typed there — and to check the page names the sub", known.tag === "QuickBooks" && known.button === "Open their QuickBooks pay page" && known.words === "Their invoice has its own Pay button. It opens connect.intuit.com (QuickBooks) — you type your card there and pay SmartSpace Closet directly. Check that the page names them before you pay, then come back here and mark it paid.", known);
const unknown = payLinkWords("SmartSpace Closet", describePayLink("https://pay.acmeplumbing.com/inv/123")!);
check("a site JobFlex does not know (pasted by the office): said so, with the host, before a card is typed", unknown.tag === "check the address" && unknown.button === "Open pay.acmeplumbing.com" && unknown.words.includes("not a payment site JobFlex knows") && unknown.words.includes("pay.acmeplumbing.com"), unknown);
const unsure = payLinkWords("SmartSpace Closet", { ...describePayLink(QB)!, pays: false });
check("a found link whose words promised nothing: the invoice's page, 'if it has a Pay button'", unsure.tag === "QuickBooks" && unsure.button === "Open their QuickBooks invoice page" && unsure.words === "Their invoice is online at connect.intuit.com (QuickBooks). If it has a Pay button, you type your card there and pay SmartSpace Closet directly. Check that the page names them before you pay, then come back here and mark it paid." && payLinkWords("SmartSpace Closet", { ...describePayLink(QB)!, pays: true }).button === "Open their QuickBooks pay page", unsure);
check("the list's mark: 'has a Pay button (QuickBooks)', or only 'online at QuickBooks'", payLinkMark({ ...describePayLink(QB)!, pays: true }) === "has a Pay button (QuickBooks)" && payLinkMark({ ...describePayLink(QB)!, pays: false }) === "online at QuickBooks" && payLinkMark(describePayLink("https://pay.acmeplumbing.com/inv/123")!) === "has a Pay button");
check("the link is kept beside the tables under the company's prefix (a deleted company's goes with it)", payLinkKey("org1", "inv1") === "subpay:org1:paylink:inv1" && payLinkKey("org1", "inv1").startsWith(subPayPrefix("org1")));

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
