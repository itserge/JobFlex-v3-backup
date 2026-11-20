// WALK — the roof report, sold on its own (owner, 2026-11-19: "where the people going to order the report or buy it.
// We should show them a sample how they will see the report … With tariffs per bundle … add to admin statistics as
// well. How many was bought? And make sure the Stripe connected" — and for the roof that will not measure: "give a
// chance to remeasure one more time with no charge. And if it's still a problem with this address, then don't charge
// him, and he can go to the next address"; then "make it live on a landing page and in the pricing on a landing page
// and in the build my plan as well, show it that they can buy only report").
//
// Nobody is signed in for the buyer's part: a visitor, a card, a private link.
//   page       /roof-report: the sample's seven pages turn, the sample PDF is a real seven-page PDF, the three packs
//              show their prices and what each saves, the form refuses a bad email and a missing company;
//   buy        "Pay $39 by card" opens Stripe's Checkout (the stand's mock): payment mode, card only, $39, marked as
//              a roof report pack, coming back to the buyer's own page. That page holds NOTHING until the money is in;
//              paid, it holds 5 reports — once, however often the return address is opened — and the link is emailed;
//   order      an address that cannot be found: the report is given back and the second try is free; a second failure
//              closes that address for the day with nothing taken; a third try is refused before anything is measured;
//              measuring down altogether takes nothing and counts nothing; a roof that measures uses ONE report and
//              is listed with both copies; the same address again shows the report already made and uses none;
//   reports    the bought report's PDF: the contractor's copy and the homeowner's; a wrong link, and another page's
//              report, are 404; a cut-short link is 400;
//   more       a second pack added from the page lands on the same balance; "Send me my link" answers the same for
//              any email and sends the letter to one that holds reports;
//   admin      Admin → Roof reports: 2 packs, $48.99, 6 reports sold, 1 made, the tries that failed;
//   shown      "buy only a report" on the landing (the band), in its pricing section and on /pricing (the plate), and
//              inside "Build your plan" with the new plans on (the walk turns the Plans switch on and puts it back);
//              the landing's footer links the page; a fence ad's landing offers no roof report;
//   phone      the page and the buyer's page at 390 px: nothing scrolls sideways, the buttons are a thumb tall.
//
// The stand measures no roofs: EagleView's answers are seeded as stored orders of the shop's company (one good roof,
// one "address not found"), which is the path a repeated address takes in production; a third address reaches for
// EagleView at a dead local port, which is "measuring is down". Photos cannot be had on the stand, so the PDFs print
// without them — the report's pictures are checked in qa/tests/logic/roof-report.check.ts and on real roofs by hand.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test), a SQLite DATABASE_URL, STRIPE_MOCK_FILE (the same
// file the server uses), EMAIL_DEV_OUTBOX, and EAGLEVIEW_CLIENT_ID / _SECRET set to anything with the three
// EAGLEVIEW_*_BASE_URL pointed at a dead local port. Everything it writes it removes.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
  return u.slice(5);
})();
const mockFile = process.env.STRIPE_MOCK_FILE || "";
if (!mockFile) throw new Error("This walk needs STRIPE_MOCK_FILE — the stand's Stripe mock. It never talks to Stripe.");
const outbox = process.env.EMAIL_DEV_OUTBOX || "";
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

type MockSession = { id: string; mode: string; payment_status: string; payment_intent: string | null; amount_total: number; metadata: Record<string, string>; success_url: string; cancel_url: string; customer_details: { email: string | null } | null };
type MockStore = { checkouts: Record<string, MockSession>; calls: Array<{ method: string; args: unknown[] }> };
const store = (): MockStore => JSON.parse(readFileSync(mockFile, "utf8")) as MockStore;
/** What Stripe does when the card goes through: the session is paid, with its payment's id. */
const pay = (id: string) => {
  const s = store();
  s.checkouts[id] = { ...s.checkouts[id], payment_status: "paid", payment_intent: `pi_walk_${id.slice(-8)}` };
  writeFileSync(mockFile, JSON.stringify(s, null, 2));
};
const letters = (since: number, needle: string) => {
  if (!outbox || !existsSync(outbox)) return null;
  return readdirSync(outbox)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ f, text: readFileSync(path.join(outbox, f), "utf8") }))
    .filter((l) => l.text.includes(needle) && Date.parse(l.f.slice(0, 24).replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "$1:$2:$3.$4Z")) >= since - 2000);
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|checkout\.stripe\.mock/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname.slice(0, 40)}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname.slice(0, 40)}: ${e.message.slice(0, 300)}`));
  return page;
}
/** A click before the page's code has loaded is lost: wait for React on the element first. */
const ready = (page: Page, selector: string) =>
  page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber")); }, selector, { timeout: 120_000 });
const pagesOf = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

// The good roof, as EagleView would answer it: a 50 × 30 ft body with a 20-ft wing, in Dallas.
const LAT0 = 32.78, LNG0 = -96.8, R = 20925646.3;
const ring = (pts: Array<[number, number]>) => {
  const out = pts.map(([x, y]) => ({ lat: LAT0 + (y / R) * (180 / Math.PI), lng: LNG0 + (x / (R * Math.cos((LAT0 * Math.PI) / 180))) * (180 / Math.PI) }));
  out.push(out[0]);
  return out;
};
const structure = {
  areaSqft: 2140, squares: 21.4, pitch: "6/12", eaveHeightFt: { N: 10, E: 10, S: 11, W: 10 }, footprintSqft: 1820,
  outline: ring([[0, 0], [50, 0], [50, 30], [35, 30], [35, 46], [15, 46], [15, 30], [0, 30]]),
  facetCount: 9, shape: "hip", material: "shingle", conditionRating: "fair", roofAgeYears: 17, chimney: true, solarPanels: false, rooftopAcCount: 0,
  occlusion: "no_roof_occlusion", treeOverhang: "no_tree_overhang", confidence: { facetCount: 0.31 }, materialRings: [],
};
const GOOD = { address: "418 Pecan Hollow Dr", city: "Dallas", state: "TX", zip: "75201" };
const LOST = { address: "9 Nowhere Ln", city: "Dallas", state: "TX", zip: "75201" };
const DOWN = { address: "77 Unseeded Ave", city: "Dallas", state: "TX", zip: "75201" };
const keyOf = (a: typeof GOOD) => [a.address, a.city, a.state, a.zip].map((p) => p.toUpperCase().replace(/\s+/g, " ").trim()).join("|");
const goodAnswer = { requestId: "walk-shop-good", address: `${GOOD.address}, ${GOOD.city}, ${GOOD.state} ${GOOD.zip}`, lat: LAT0, lng: LNG0, structures: [structure], imagery: [], totals: { areaSqft: 2140, squares: 21.4, predominantPitch: 6, pitchLabel: "6/12", maxEaveFt: 11, facetCount: 9 } };
const lostAnswer = { requestId: "walk-shop-lost", notFound: true, address: "", lat: 0, lng: 0, structures: [], imagery: [] };
const PACKS = JSON.stringify(["property_data_id_001", "property_data_id_002"]);

const email = `pat.walk.${Date.now().toString(36)}@summit-ridge-roofing.test`;
const COMPANY = "Summit Ridge Roofing";

async function main() {
  const startedAt = Date.now();
  const userId = sql(`select id from User where email = 'qa@acme.test';`);
  const adminWas = sql(`select isPlatformAdmin from User where id = ${q(userId)};`);
  const before = { wallets: sql(`select group_concat(key, ' ') from SyncState where key like 'roofWallet:%';`), buys: sql(`select group_concat(key, ' ') from SyncState where key like 'roofBuy:%';`), orders: sql(`select group_concat(key, ' ') from SyncState where key like 'roofOrder:%';`), mails: sql(`select group_concat(key, ' ') from SyncState where key like 'roofWalletMail:%';`) };
  const restore: Array<() => unknown> = [];
  const cleanUp = () => {
    for (const undo of restore.splice(0)) {
      try {
        undo();
      } catch {
        /* nothing to put back */
      }
    }
    sql(`update User set isPlatformAdmin = ${adminWas === "1" ? 1 : 0} where id = ${q(userId)};`);
    for (const [prefix, had] of [["roofWallet:", before.wallets], ["roofBuy:", before.buys], ["roofOrder:", before.orders], ["roofWalletMail:", before.mails]] as const) {
      const keep = new Set(had.split(" ").filter(Boolean));
      for (const key of sql(`select key from SyncState where key like ${q(`${prefix}%`)};`).split("\n").filter(Boolean)) if (!keep.has(key)) sql(`delete from SyncState where key = ${q(key)};`);
    }
    sql(`delete from InstantOrder where requestId in ('walk-shop-good', 'walk-shop-lost');`);
    const shop = sql(`select id from Organization where slug = 'jobflex-roof-reports';`);
    if (shop) sql(`delete from RoofMeasurement where organizationId = ${q(shop)} and address = ${q(GOOD.address)};`);
    // the shop's hourly ceilings (lib/rateLimit's shared rows), so the walk can be run again within the hour
    sql(`delete from SyncState where key like 'rl:roof-report-%';`);
  };

  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    // Stripe's own page is not on the stand: the mock's address answers with a blank page, and the walk "pays" in the mock's file.
    await ctx.route("https://checkout.stripe.mock/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>mock checkout</title>" }));
    const page = watch(await ctx.newPage());

    // ── the page ──────────────────────────────────────────────────────────
    const res = await page.goto(`${BASE}/roof-report`, NAV);
    check("/roof-report opens for a visitor, with its price in the title", res?.status() === 200 && /Roof report.*\$9\.99/.test(await page.title()), [res?.status(), await page.title()]);
    await ready(page, "[data-report-sample-tab='3']");
    const hero = (await page.locator("#hero").textContent()) ?? "";
    check("the first screen says what it is: a report for an address, from $9.99, pay per report, no sign-up", /roof report for any address/i.test(hero) && /\$9\.99/.test(hero) && /No sign-up/.test(hero) && /can.t be measured/.test(hero));
    const tabs = page.locator("[data-report-sample-tab]");
    check("the sample has its seven pages listed", (await tabs.count()) === 7);
    const shown = () => page.locator("[data-report-sample] [role=tabpanel] img").getAttribute("src");
    await page.locator("[data-report-sample-tab='3']").click();
    check("…a page picked from the list is the page shown (3: one face, marked)", /page-3\.jpg$/.test((await shown()) ?? ""), await shown());
    await page.locator("[data-report-sample-next]").click();
    check("…and the arrow turns to the next", /page-4\.jpg$/.test((await shown()) ?? ""), await shown());
    const pics = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((n) => ctx.request.get(`${BASE}/roof-report/sample/page-${n}.jpg`).then((r) => r.status() === 200 && /image\/jpeg/.test(r.headers()["content-type"] ?? ""))));
    check("…every page's picture is there", pics.every(Boolean), pics);
    const samplePdf = await ctx.request.get(`${BASE}${(await page.locator("[data-report-sample-pdf]").getAttribute("href")) ?? "/none"}`);
    const sampleBody = await samplePdf.body();
    check("…and the sample opens as a real PDF of seven pages", samplePdf.status() === 200 && sampleBody.subarray(0, 4).toString() === "%PDF" && pagesOf(sampleBody) === 7, [samplePdf.status(), pagesOf(sampleBody)]);

    const packText = async (id: string) => ((await page.locator(`[data-report-buy] [data-report-pack='${id}']`).textContent()) ?? "").replace(/\s+/g, " ");
    check("the three packs: $9.99, five for $39 ($7.80 each, save 22%), twenty for $129 ($6.45 each, save 35%)", /\$9\.99/.test(await packText("one")) && /\$39/.test(await packText("five")) && /\$7\.80 a report/.test(await packText("five")) && /Save 22%/.test(await packText("five")) && /\$129/.test(await packText("twenty")) && /\$6\.45 a report/.test(await packText("twenty")) && /Save 35%/.test(await packText("twenty")), [await packText("five"), await packText("twenty")]);
    const payBtn = page.locator("[data-report-pay]");
    check("the pack of five is picked to start with, and the button says what will be paid", (await page.locator("[data-report-buy] [data-report-pack='five']").getAttribute("aria-checked")) === "true" && /Pay \$39 by card/.test((await payBtn.textContent()) ?? ""));
    await page.locator("[data-report-buy] [data-report-pack='twenty']").click();
    check("…another pack picked changes it", /Pay \$129 by card/.test((await payBtn.textContent()) ?? ""));
    await page.locator("[data-report-buy] [data-report-pack='five']").click();
    await payBtn.click();
    await page.locator("[data-report-error]").waitFor({ timeout: 60_000 });
    const asked = () => existsSync(mockFile) && store().calls.some((c) => c.method === "checkout.sessions.create" && (c.args[0] as { customer_email?: string }).customer_email === email);
    check("no email: the form says so and Stripe is not asked for anything", /email/i.test((await page.locator("[data-report-error]").textContent()) ?? "") && !asked());
    await page.locator("[data-report-email]").fill(email);
    await payBtn.click();
    await page.waitForFunction(() => /company/i.test(document.querySelector("[data-report-error]")?.textContent ?? ""), undefined, { timeout: 60_000 });
    check("no company name: the form asks for the name to print on the reports, and Stripe is still not asked", !asked());

    // ── buy ───────────────────────────────────────────────────────────────
    await page.locator("[data-report-company]").fill(COMPANY);
    await page.locator("[data-report-phone]").fill("(509) 555-0142");
    await payBtn.click();
    await page.waitForURL(/checkout\.stripe\.mock/, { timeout: 120_000 });
    const sessions = Object.values(store().checkouts).filter((c) => c.metadata.jf_purpose === "roof-report-pack" && c.customer_details?.email === email);
    const first = sessions[0];
    const made = store().calls.filter((c) => c.method === "checkout.sessions.create").map((c) => c.args[0] as { mode?: string; payment_method_types?: string[]; customer_email?: string; metadata?: Record<string, string> }).find((p) => p.customer_email === email);
    check("Stripe's Checkout is opened once: a one-time payment of $39, marked as a pack of five roof reports", sessions.length === 1 && first.mode === "payment" && first.amount_total === 3900 && first.metadata.pack === "five" && first.metadata.reports === "5", sessions.map((s) => [s.mode, s.amount_total, s.metadata.pack]));
    check("…card only, as every JobFlex checkout for its own money", JSON.stringify(made?.payment_method_types) === JSON.stringify(["card"]), made?.payment_method_types);
    const token = first.metadata.wallet;
    check("…coming back to the buyer's own page, and to the prices if the card page is closed", new RegExp(`/roof-report/my/${token}\\?paid=1&session_id=\\{CHECKOUT_SESSION_ID\\}$`).test(first.success_url) && /\/roof-report\?checkout=cancelled#buy$/.test(first.cancel_url) && /^[a-hjkmnp-z2-9]{28}$/.test(token), [first.success_url, first.cancel_url]);
    const back = (s: MockSession) => s.success_url.replace("{CHECKOUT_SESSION_ID}", s.id);
    const myPage = `${BASE}/roof-report/my/${token}`;

    await page.goto(first.cancel_url, NAV);
    await page.locator("[data-report-cancelled]").waitFor({ timeout: 120_000 });
    check("the card page closed without paying: back at the prices, told nothing was charged", /nothing was charged/.test((await page.locator("[data-report-cancelled]").textContent()) ?? ""));

    const credits = async () => Number(await page.locator("[data-report-wallet]").getAttribute("data-report-credits"));
    await page.goto(back(first), NAV);
    await page.locator("[data-report-wallet]").waitFor({ timeout: 180_000 });
    check("back before the money is in: the page holds NO reports and says the payment is being confirmed", (await credits()) === 0 && (await page.locator("[data-report-notice='pending']").count()) === 1 && (await page.locator("[data-report-need-pack]").count()) === 1, await credits());
    pay(first.id);
    await page.goto(back(first), NAV);
    await page.locator("[data-report-notice='paid']").waitFor({ timeout: 180_000 });
    check("paid: 5 reports are on the page, and it says so", (await credits()) === 5 && /5 reports were added/.test((await page.locator("[data-report-notice='paid']").textContent()) ?? ""), await credits());
    const head = ((await page.locator("[data-report-wallet] .lp-hero").textContent()) ?? "").replace(/\s+/g, " ");
    check("…the page is the buyer's: their company, their email, 5 reports left", head.includes(COMPANY) && head.includes(email) && /5\s*reports left/.test(head), head);
    await page.waitForFunction(() => !window.location.search, undefined, { timeout: 30_000 }).catch(() => null);
    check("…the payment's words leave the address bar, so a refresh asks Stripe nothing", !new URL(page.url()).search, page.url());
    await page.goto(back(first), NAV);
    await page.locator("[data-report-wallet]").waitFor({ timeout: 180_000 });
    check("the return address opened again adds nothing: still 5", (await credits()) === 5 && (await page.locator("[data-report-notice='paid']").count()) === 0, await credits());
    check("…one paid pack is on file for it", sql(`select count(*) from SyncState where key = ${q(`roofBuy:${first.id}`)};`) === "1");
    const linkLetters = letters(startedAt, `/roof-report/my/${token}`);
    if (linkLetters) check("the link to the page was emailed to the buyer, once", linkLetters.filter((l) => l.text.includes(`to: ${email}`) && /Your JobFlex roof reports/.test(l.text)).length === 1, linkLetters.map((l) => l.f));
    check("the page is not for search engines and sends no referrer", (await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex") === true && (await page.locator('meta[name="referrer"]').getAttribute("content")) === "no-referrer");

    // ── order ─────────────────────────────────────────────────────────────
    const send = async (a: typeof GOOD) => {
      await ready(page, "[data-report-make]");
      await page.locator("[data-report-street]").fill(a.address);
      await page.locator("[data-report-city]").fill(a.city);
      await page.locator("[data-report-state]").fill(a.state);
      await page.locator("[data-report-zip]").fill(a.zip);
      await page.locator("[data-report-make]").click();
      await page.locator("[data-report-working]").waitFor({ state: "attached", timeout: 30_000 }).catch(() => null);
      await page.locator("[data-report-working]").waitFor({ state: "detached", timeout: 280_000 });
      const result = page.locator("[data-report-result]");
      await result.waitFor({ timeout: 30_000 });
      return { ok: (await result.getAttribute("data-report-result")) === "ok", text: ((await result.textContent()) ?? "").replace(/\s+/g, " ") };
    };
    await page.locator("[data-report-street]").fill("Pecan Hollow");
    await page.locator("[data-report-make]").click();
    await page.locator("[data-report-result='failed']").waitFor({ timeout: 60_000 });
    check("half an address is not sent: the page asks for the street, city, state and ZIP", /street address, the city, the two-letter state and the 5-digit ZIP/.test((await page.locator("[data-report-result]").textContent()) ?? "") && (await credits()) === 5);

    const down = await send(DOWN);
    check("measuring is down: nothing is taken, and the page says to try later", !down.ok && /Nothing was taken/.test(down.text) && /not answering|on its way/.test(down.text) && (await credits()) === 5, down);
    const shop = sql(`select id from Organization where slug = 'jobflex-roof-reports';`);
    check("bought reports are measured under JobFlex's own shop company, never a customer's", shop.length > 0);
    const now = Date.now();
    for (const [a, answer] of [[GOOD, goodAnswer], [LOST, lostAnswer]] as const) {
      sql(`insert into InstantOrder (id, organizationId, addressKey, address, requestId, status, instantJson, packs, createdAt, updatedAt) values (${q(`walk${answer.requestId}`)}, ${q(shop)}, ${q(keyOf(a))}, ${q(a.address)}, ${q(answer.requestId)}, 'complete', ${q(JSON.stringify(answer))}, ${q(PACKS)}, ${now}, ${now});`);
    }
    const lost1 = await send(LOST);
    check("an address that cannot be found: the report goes back at once, and the second try is free too", !lost1.ok && /could not be found/.test(lost1.text) && /Nothing was taken/.test(lost1.text) && /try once more/.test(lost1.text) && (await credits()) === 5, lost1);
    const lost2 = await send(LOST);
    check("a second failure: that address is closed for today, nothing taken, on to another address", !lost2.ok && /twice/.test(lost2.text) && /another address/.test(lost2.text) && /Nothing was taken/.test(lost2.text) && (await credits()) === 5, lost2);
    const lost3 = await send(LOST);
    check("a third try at it is refused before anything is measured", !lost3.ok && /twice/.test(lost3.text) && /tomorrow/.test(lost3.text) && (await credits()) === 5, lost3);
    const ok1 = await send(GOOD);
    check("a roof that measures: the report is ready and ONE report is used (4 left)", ok1.ok && /is ready/.test(ok1.text) && ok1.text.includes(GOOD.address) && (await credits()) === 4, [ok1, await credits()]);
    const rows = page.locator("[data-report-row]");
    const rowText = ((await rows.first().textContent()) ?? "").replace(/\s+/g, " ");
    check("…it is listed with its address, its roof area and both copies", (await rows.count()) === 1 && rowText.includes(`${GOOD.address}, ${GOOD.city}, ${GOOD.state} ${GOOD.zip}`) && /2,140 sq ft/.test(rowText) && (await rows.first().locator("a[data-report-pdf]").count()) === 2, rowText);
    const ok2 = await send(GOOD);
    check("the same address again: the report already made is shown, and no report is used", ok2.ok && /already have the report/.test(ok2.text) && (await credits()) === 4 && (await rows.count()) === 1, [ok2, await credits()]);
    const readyLetters = letters(startedAt, "Roof report ready");
    if (readyLetters) check("the buyer is told by email when a report is ready, once", readyLetters.filter((l) => l.text.includes(`to: ${email}`) && l.text.includes(GOOD.address)).length === 1, readyLetters.map((l) => l.f));

    // ── the reports ───────────────────────────────────────────────────────
    const hrefs = await rows.first().locator("a[data-report-pdf]").evaluateAll((as) => as.map((a) => ({ copy: a.getAttribute("data-report-pdf"), href: a.getAttribute("href") ?? "", target: a.getAttribute("target") })));
    const mineHref = hrefs.find((h) => h.copy === "contractor")!.href;
    const mine = await ctx.request.get(`${BASE}${mineHref}`, { timeout: 180_000 });
    const mineBody = await mine.body();
    check("the buyer's copy is a PDF with the material list (five pages here), never cached", mine.status() === 200 && /application\/pdf/.test(mine.headers()["content-type"] ?? "") && pagesOf(mineBody) === 5 && /no-store/.test(mine.headers()["cache-control"] ?? ""), [mine.status(), pagesOf(mineBody)]);
    const theirs = await ctx.request.get(`${BASE}${hrefs.find((h) => h.copy === "homeowner")!.href}`, { timeout: 180_000 });
    check("the homeowner's copy: four pages, no material list", theirs.status() === 200 && pagesOf(await theirs.body()) === 4, theirs.status());
    check("each copy opens in a new tab", hrefs.every((h) => h.target === "_blank"));
    const orderId = new URL(`${BASE}${mineHref}`).searchParams.get("o") ?? "";
    const wrongToken = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    const stranger = await ctx.request.get(`${BASE}/api/roof-report/bought?t=${wrongToken}&o=${orderId}&copy=contractor`);
    check("a wrong link opens nobody's report: 404", stranger.status() === 404, stranger.status());
    const cut = await ctx.request.get(`${BASE}/api/roof-report/bought?t=${token.slice(0, 20)}&o=${orderId}&copy=contractor`);
    check("a link cut short: 400, in words", cut.status() === 400 && /not complete/.test((await cut.json()).error ?? ""), cut.status());
    const noSuch = await ctx.request.get(`${BASE}/api/roof-report/bought?t=${token}&o=ro000000000000000000&copy=contractor`);
    check("a report this page did not make: 404", noSuch.status() === 404, noSuch.status());
    const lostPage = await ctx.newPage();
    await lostPage.goto(`${BASE}/roof-report/my/${wrongToken}`, NAV);
    check("a mistyped page link says so and offers to send the link again", (await lostPage.locator("[data-report-wallet-lost]").count()) === 1 && (await lostPage.locator("[data-report-link-form]").count()) === 1);
    await lostPage.close();

    // ── more ──────────────────────────────────────────────────────────────
    await ready(page, "[data-report-add-pay]");
    await page.locator("[data-report-add-pack] [data-report-pack='one']").click();
    check("a pack can be added from the page: the button says what it adds and costs", /Add 1 report · \$9\.99/.test((await page.locator("[data-report-add-pay]").textContent()) ?? ""));
    await page.locator("[data-report-add-pay]").click();
    await page.waitForURL(/checkout\.stripe\.mock/, { timeout: 120_000 });
    const second = Object.values(store().checkouts).find((c) => c.metadata.wallet === token && c.id !== first.id)!;
    check("…Stripe is asked for $9.99 for the SAME page", !!second && second.amount_total === 999 && second.metadata.pack === "one" && second.success_url.includes(`/roof-report/my/${token}?`), second?.amount_total);
    pay(second.id);
    await page.goto(back(second), NAV);
    await page.locator("[data-report-notice='paid']").waitFor({ timeout: 180_000 });
    check("…paid, it lands on the same balance: 4 + 1 = 5, the report made still listed", (await credits()) === 5 && (await page.locator("[data-report-row]").count()) === 1, await credits());

    await page.goto(`${BASE}/roof-report`, NAV);
    await ready(page, "[data-report-link-form] button");
    const linkForm = page.locator("[data-report-link-form]");
    const sentAt = Date.now();
    await linkForm.locator("input").fill(email);
    await linkForm.locator("button").click();
    await linkForm.locator("[role=status]").waitFor({ timeout: 60_000 });
    const said = (await linkForm.locator("[role=status]").textContent()) ?? "";
    await linkForm.locator("input").fill(`nobody.${Date.now().toString(36)}@example.test`);
    await linkForm.locator("button").click();
    await page.waitForTimeout(1500);
    await linkForm.locator("[role=status]").waitFor({ timeout: 60_000 });
    check("“Send me my link” answers the same for an email with reports and one without", /If that email holds reports/.test(said) && ((await linkForm.locator("[role=status]").textContent()) ?? "") === said, said);
    const again = letters(sentAt, `/roof-report/my/${token}`);
    if (again) check("…and the letter with the link goes to the one that holds them", again.filter((l) => l.text.includes(`to: ${email}`) && /The link to your JobFlex roof reports/.test(l.text)).length === 1, again.map((l) => l.f));

    // ── shown where the plans are sold ────────────────────────────────────
    await page.goto(`${BASE}/`, NAV);
    const band = page.locator("[data-roof-report-band]");
    await band.waitFor({ state: "attached", timeout: 180_000 });
    const bandText = ((await band.textContent()) ?? "").replace(/\s+/g, " ");
    check("the landing says it: “Only need the roof report?” with the price and the packs, linked to the page", /Only need the roof report\?/.test(bandText) && /\$9\.99 a report/.test(bandText) && /5 for \$39 · 20 for \$129/.test(bandText) && (await band.locator("a").getAttribute("href")) === "/roof-report", bandText);
    const plate = page.locator("#pricing [data-roof-report-plate]");
    const plateText = ((await plate.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
    check("…and again in its pricing section, under the plans", (await plate.count()) === 1 && /Only need a roof report\?/.test(plateText) && /\$9\.99\s*\/report/.test(plateText) && (await plate.locator("a").getAttribute("href")) === "/roof-report", plateText);
    check("…the landing's footer links the page", (await page.locator("#final a[href='/roof-report']").count()) >= 1);
    const fence = await ctx.newPage();
    await fence.goto(`${BASE}/?industry=fencing`, NAV);
    await fence.locator("#pricing").waitFor({ state: "attached", timeout: 180_000 });
    check("a fence ad's landing does not offer roof reports", (await fence.locator("[data-roof-report-band]").count()) === 0 && (await fence.locator("[data-roof-report-plate]").count()) === 0);
    await fence.close();
    await page.goto(`${BASE}/pricing`, NAV);
    await page.locator("[data-roof-report-plate]").waitFor({ state: "attached", timeout: 180_000 });
    check("/pricing shows the same plate under its plans", (await page.locator("[data-roof-report-plate] a").getAttribute("href")) === "/roof-report");
    // THE NEW PLANS (the Plans switch, Admin → Plans): the pricing section and /pricing are "Build your plan". The
    // switch is a row read at most every ten seconds; the walk turns it on, looks, and puts it back as it was.
    const modelWas = sql(`select cursor from SyncState where key = 'pricingModel';`);
    restore.push(() => (modelWas ? sql(`update SyncState set cursor = ${q(modelWas)} where key = 'pricingModel';`) : sql(`delete from SyncState where key = 'pricingModel';`)));
    const on = JSON.stringify({ mode: "tools", by: "walk", at: new Date().toISOString(), onSince: new Date().toISOString() });
    sql(modelWas ? `update SyncState set cursor = ${q(on)} where key = 'pricingModel';` : `insert into SyncState (key, cursor, updatedAt) values ('pricingModel', ${q(on)}, ${Date.now()});`);
    await page.waitForTimeout(11_000);
    await page.goto(`${BASE}/pricing`, NAV);
    const builder = page.locator("[data-tools-builder]");
    await builder.waitFor({ timeout: 180_000 });
    const line = builder.locator("[data-tools-report-only]");
    const lineText = ((await line.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
    check("“Build your plan” says it under the trade tools: only a roof report, without a plan, from $9.99", (await line.count()) === 1 && /Only need a roof report\?/.test(lineText) && /without a plan, from \$9\.99/.test(lineText) && (await line.getAttribute("href")) === "/roof-report" && (await line.getAttribute("target")) === null, lineText);
    const lineBox = await line.boundingBox();
    check("…a line a thumb can press, inside the tools' panel", !!lineBox && lineBox.height >= 44, lineBox);
    check("…with the plate under the builder as well", (await page.locator("[data-roof-report-plate]").count()) === 1);
    await page.goto(`${BASE}/`, NAV);
    await page.locator("#pricing [data-tools-builder]").waitFor({ state: "attached", timeout: 180_000 });
    check("…and the same on the landing: the line in its builder, the plate under it, the band above", (await page.locator("#pricing [data-tools-report-only]").count()) === 1 && (await page.locator("#pricing [data-roof-report-plate]").count()) === 1 && (await page.locator("[data-roof-report-band]").count()) === 1);
    restore.pop()!();

    // ── admin ─────────────────────────────────────────────────────────────
    sql(`update User set isPlatformAdmin = 1 where id = ${q(userId)};`);
    const r = await signInRole(browser, "owner");
    check("signed in as the QA owner, a platform admin", r.ok, r.note);
    const actx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
    const admin = watch(await actx.newPage());
    await admin.goto(`${BASE}/admin/roof-reports`, NAV);
    await admin.locator("[data-roof-reports-sum]").waitFor({ timeout: 180_000 });
    const mode = (JSON.parse(sql(`select cursor from SyncState where key = ${q(`roofWallet:${token}`)};`)) as { mode: string }).mode;
    await ready(admin, "[aria-label='Which payments'] button");
    await admin.locator("[aria-label='Which payments'] button", { hasText: mode === "live" ? "Live money" : "Test mode" }).click();
    // other walks' leftovers are not this walk's: count this buyer's rows in the tables, the totals at least
    const buyRows = admin.locator("[data-roof-reports-buy]", { hasText: email });
    await buyRows.first().waitFor({ timeout: 60_000 });
    const kpi = ((await admin.locator(".kpi-grid").first().textContent()) ?? "").replace(/\s+/g, " ");
    const num = (label: string) => Number((kpi.match(new RegExp(`${label}\\s*\\$?([\\d,.]+)`)) ?? [])[1]?.replace(/,/g, "") ?? NaN);
    check("Admin → Roof reports lists this buyer's two packs: five for $39.00 and one for $9.99", (await buyRows.count()) === 2 && /\$39\.00/.test((await buyRows.allTextContents()).join(" ")) && /\$9\.99/.test((await buyRows.allTextContents()).join(" ")) && (await buyRows.first().textContent())?.includes(COMPANY) === true, await buyRows.allTextContents());
    check("…the totals count them: at least 2 packs, $48.99, 6 reports sold, 1 made", num("Packs bought") >= 2 && num("Money in") >= 48.99 && num("Reports sold") >= 6 && num("Reports made") >= 1, kpi);
    const orderRows = admin.locator("[data-roof-reports-order]", { hasText: email });
    const orderTexts = (await orderRows.allTextContents()).map((t) => t.replace(/\s+/g, " "));
    check("…one report made, and the three tries that failed with why", orderTexts.filter((t) => /Made/.test(t) && t.includes(GOOD.address)).length === 1 && orderTexts.filter((t) => /Not measured/.test(t) && t.includes(LOST.address) && /could not be found/.test(t)).length === 2 && orderTexts.filter((t) => /Not measured/.test(t) && t.includes(DOWN.address)).length === 1, orderTexts);
    check("…the page is in the admin's menu", (await admin.locator("a[href='/admin/roof-reports']").count()) >= 1);
    sql(`update User set isPlatformAdmin = 0 where id = ${q(userId)};`);
    const refused = await actx.request.get(`${BASE}/admin/roof-reports`, { maxRedirects: 0 }).catch(() => null);
    check("…and closed to anyone who is not a JobFlex admin", !refused || refused.status() !== 200 || !/data-roof-reports-sum/.test(await refused.text()), refused?.status());
    await actx.close();

    // ── phone ─────────────────────────────────────────────────────────────
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = watch(await phone.newPage());
    for (const [what, url] of [["the page", `${BASE}/roof-report`], ["the buyer's page", myPage]] as const) {
      await pp.goto(url, NAV);
      await pp.waitForTimeout(800);
      const wide = await pp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const small = await pp.evaluate(() => [...document.querySelectorAll<HTMLElement>("main button, main a[class*='go'], main input")].filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 40).map((el) => `${el.tagName} ${el.textContent?.trim().slice(0, 20) ?? ""} ${Math.round(el.getBoundingClientRect().height)}`));
      check(`on a phone, ${what}: nothing scrolls sideways, and every button and field is a thumb tall`, wide <= 1 && small.length === 0, { wide, small });
    }
    check("…the buyer's page shows the 5 reports left and the report made", Number(await pp.locator("[data-report-wallet]").getAttribute("data-report-credits")) === 5 && (await pp.locator("[data-report-row]").count()) === 1);
    await phone.close();
    check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 3));
  } finally {
    await browser.close();
    cleanUp();
  }
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
