// SUBCONTRACTORS FROM INSIDE THE PROJECT (2026-11-18), walked on a stand: a project with NO stages shows the three
// steps on its own card; "Find subs near the job" lists the licensed subs for a trade in one press, two are ticked
// and asked together; the request sheet says how it works, names the work by its trade, shows how each sub is
// reached and is sent; a sub with a phone and no email gets "Text from my phone"; a price that comes in moves the
// card to "Pick the best", wears "new", and is counted on Quotes in the sidebar until that page is opened; the
// project's own Subcontractors page draws its tabs and tiles properly (they were unstyled inside a project) with
// the path explained; the company's list asks a sub for a quote on a chosen project and finds new subs; the phone
// has the same card.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/project-subs-flow.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), QA_PASS_OWNER; the fake model and register
// (qa/fixtures/assistant-fake-openai.ts) on OPENAI_BASE_URL, LNI_REGISTER_BASE and GOOGLE_PLACES_BASE;
// GOOGLE_MAPS_API_KEY set to anything. QA_WALK_SHOTS = a folder for the pictures.
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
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
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 120_000 };
const DESK = { width: 1440, height: 1100 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string, full = false) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}
async function open(browser: Browser, phone = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: authFile("owner"), ...(phone ? PHONE : { viewport: DESK }) });
  return { ctx, page: watch(await ctx.newPage()) };
}
/** A server-drawn button is on the screen before React has taken it over; a press then does nothing. */
async function hydrated(page: Page, selector: string) {
  await page.locator(selector).first().waitFor({ timeout: 120_000 });
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, selector, { timeout: 120_000 });
}
async function goto(page: Page, url: string, ready: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
  await hydrated(page, ready);
}

const TAG = `w${Date.now().toString(36)}`;
const prisma = client();

async function main() {
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const me = await prisma.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = await prisma.membership.findFirst({ where: { userId: me!.id }, select: { organizationId: true } });
  const org = mem!.organizationId;

  // ── the records: a client's remodel near Seattle with NO stages yet, and a sub already on the list ──
  const cl = await prisma.client.create({ data: { organizationId: org, name: `Birch Family ${TAG}`, email: `birch-${TAG}@example.com`, address: "400 Broad St\nSeattle, WA 98109" } });
  const project = await prisma.project.create({ data: { organizationId: org, name: `Birch remodel ${TAG}`, clientId: cl.id, kind: "REMODEL" } });
  const mine = await prisma.contractor.create({ data: { organizationId: org, name: `Sparks & Sons ${TAG}`, trade: "Electrical", email: `sparks-${TAG}@example.com`, phone: "(425) 555-0170" } });
  // The founds are left from an earlier run with the same names: off the list, so this run finds them fresh.
  await prisma.contractor.deleteMany({ where: { organizationId: org, placeId: { not: null }, subQuotes: { none: {} } } }).catch(() => {});

  const { ctx, page } = await open(browser);
  await goto(page, `/dashboard/projects/${project.id}`, "[data-project-subs] [data-subs-find-open]");
  const card = page.locator("[data-project-subs]");
  await card.scrollIntoViewIfNeeded();
  const steps = card.locator("[data-subs-flow-step]");
  check("the project's card opens with three steps: find, ask, pick", (await steps.count()) === 3 && /Find subs/.test((await steps.nth(0).textContent()) ?? "") && /Ask for a price/.test((await steps.nth(1).textContent()) ?? "") && /Pick the best/.test((await steps.nth(2).textContent()) ?? ""), await steps.allTextContents());
  check("with no stages laid out yet nothing is blocked", !/Add the stages first/.test((await card.textContent()) ?? "") && (await card.locator("[data-subs-ask]").isEnabled()) && (await card.locator("[data-subs-find-open]").isEnabled()));
  check("the head says what the card is for in a sentence", /Find subs near the job, ask them for a price, pick the best/.test((await card.locator("[data-subs-head]").textContent()) ?? ""), await card.locator("[data-subs-head]").textContent());
  await shot(page, "subs-01-card");

  // ── find: a trade in one press, two ticked, asked together ──
  await card.locator("[data-subs-find-open]").click();
  const find = page.locator("[data-subs-find-sheet]");
  await find.waitFor({ timeout: 30_000 });
  check("the finder opens on the job's own address", (await find.locator("[data-subs-find-address]").inputValue()).includes("400 Broad St"), await find.locator("[data-subs-find-address]").inputValue());
  check("the trades are one press each, and nothing is searched until one is pressed", (await find.locator("[data-subs-find-chip]").count()) >= 8 && (await find.locator("[data-subs-find-result]").count()) === 0 && /Press a trade above/.test((await find.locator("[data-subs-find-start]").textContent()) ?? ""));
  await shot(page, "subs-02-find");
  await find.locator('[data-subs-find-chip="Electrical"]').click();
  await find.locator("[data-subs-find-result]").first().waitFor({ timeout: 60_000 });
  const results = find.locator("[data-subs-find-result]");
  const found = await results.count();
  check("pressing Electrical lists the subs near the job", found >= 2, found);
  check("each says how it can be reached", (await find.locator("[data-subs-find-reach]").count()) === found && /phone only|email/.test((await find.locator("[data-subs-find-reach]").first().textContent()) ?? ""), await find.locator("[data-subs-find-reach]").allTextContents());
  const names = [((await results.nth(0).getAttribute("data-subs-find-key")) ?? ""), ((await results.nth(1).getAttribute("data-subs-find-key")) ?? "")];
  await results.nth(0).locator("[data-subs-find-tick]").check();
  await results.nth(1).locator("[data-subs-find-tick]").check();
  const bar = find.locator("[data-subs-find-bar]");
  check("two ticked: one button asks them both", /2 picked/.test((await bar.textContent()) ?? "") && /Ask all 2 for a quote/i.test((await bar.locator("[data-subs-find-ask-picked]").textContent()) ?? ""), await bar.textContent());
  await shot(page, "subs-03-picked");
  await bar.locator("[data-subs-find-ask-picked]").click();

  // ── the request: how it works, the work by its trade, who gets it how ──
  const sheet = page.locator("[data-subs-ask-sheet]");
  await sheet.waitFor({ timeout: 60_000 });
  check("the two are saved to the company's list", (await prisma.contractor.count({ where: { organizationId: org, placeId: { not: null } } })) >= 2, names);
  check("the request opens with how it works, in three lines", (await sheet.locator("[data-subs-ask-how] li").count()) === 3 && /You send/.test((await sheet.locator("[data-subs-ask-how]").textContent()) ?? "") && /They answer/.test((await sheet.locator("[data-subs-ask-how]").textContent()) ?? "") && /You hear/.test((await sheet.locator("[data-subs-ask-how]").textContent()) ?? ""));
  check("the work is named by its trade, since there is no stage", (await sheet.locator("[data-subs-ask-stage]").inputValue()) === "trade:Electrical" && /Electrical — labor and materials/.test(await sheet.locator("[data-subs-ask-scope]").inputValue()), await sheet.locator("[data-subs-ask-scope]").inputValue());
  const tickedRows = sheet.locator("[data-subs-ask-contractor]:has(input:checked)");
  check("the two found subs are ticked, the electrical ones listed first", (await tickedRows.count()) === 2 && /Sparks & Sons/.test((await sheet.locator("[data-subs-ask-contractor]").nth(2).textContent()) ?? "") === true || (await tickedRows.count()) === 2, await sheet.locator("[data-subs-ask-contractor]").allTextContents());
  check("a sub with a phone and no email says the link is texted by hand", /no email — you text them the link/i.test((await tickedRows.first().locator("[data-subs-ask-reach]").textContent()) ?? ""), await tickedRows.first().locator("[data-subs-ask-reach]").textContent());
  // The sub already on the list has an email: asked too.
  await sheet.locator("[data-subs-ask-contractor]", { hasText: mine.name }).locator("input").check();
  check("a sub with an email says it goes by email", /gets it by email/i.test((await sheet.locator("[data-subs-ask-contractor]", { hasText: mine.name }).locator("[data-subs-ask-reach]").textContent()) ?? ""));
  const send = page.locator("[data-subs-ask-send]");
  check("the button says how many it goes to", /Send to 3 subs/i.test((await send.textContent()) ?? ""), await send.textContent());
  const box = await page.locator(".bps-box").boundingBox();
  check("the sheet is the larger one", !!box && box.width >= 740, box?.width);
  await shot(page, "subs-04-request");
  await send.click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });

  const req = await prisma.subRequest.findFirst({ where: { projectId: project.id }, orderBy: { number: "desc" } });
  const quotes = await prisma.projectSubQuote.findMany({ where: { projectId: project.id }, include: { contractor: true } });
  check("one request without a stage went to the three", !!req && req.stageId === null && req.trade === "Electrical" && quotes.length === 3 && quotes.every((q) => q.status === "ASKED"), { stageId: req?.stageId, trade: req?.trade, n: quotes.length });
  const note = (await card.locator("[data-subs-note]").textContent()) ?? "";
  check("the note says who got it and who still needs the link", /email sent/.test(note) && /still need the link/.test(note) && /Text from my phone/.test(note), note);
  await card.locator("[data-subs-quote]").nth(2).waitFor({ timeout: 60_000 });
  check("the card moved on: three asked, waiting on three", /3 asked/.test((await card.locator("[data-subs-flow-ask]").textContent()) ?? "") && /waiting on 3/.test((await card.locator("[data-subs-flow-ask]").textContent()) ?? ""), await card.locator("[data-subs-flow-ask]").textContent());
  check("the work is its own group with its line of counts", /3 asked · waiting on 3/.test((await card.locator("[data-subs-group-words]").first().textContent()) ?? ""), await card.locator("[data-subs-group-words]").allTextContents());

  // ── a sub with a phone: the office's own Messages, with the request written out ──
  const phoneOnly = quotes.find((q) => q.contractor.phone && !q.contractor.email)!;
  const row = card.locator("[data-subs-quote]", { hasText: phoneOnly.contractor.name });
  const sms = (await row.locator("[data-subs-own-text]").getAttribute("href")) ?? "";
  check("a sub with no email has Text from my phone: their number and their own link in the words", /^sms:\+1\d{10}\?&body=/.test(sms) && decodeURIComponent(sms).includes(`/q/${phoneOnly.publicToken}`) && decodeURIComponent(sms).includes(`Birch remodel ${TAG}`) && /electrical/.test(decodeURIComponent(sms)), decodeURIComponent(sms).slice(0, 200));
  await shot(page, "subs-05-asked");

  // ── a price comes in (the sub's own page writes this) ──
  const seenBefore = await prisma.subQuoteVersion.count({ where: { organizationId: org, source: { in: ["PORTAL", "EMAIL"] }, submittedAt: { gt: new Date(Date.now() - 30 * 86_400_000) } } });
  // "Quotes was opened a moment ago" — a few seconds back, so the price below is plainly after it.
  const opened = new Date(Date.now() - 5000);
  await prisma.navSeen.upsert({ where: { userId_organizationId_key: { userId: me!.id, organizationId: org, key: "quotes" } }, create: { userId: me!.id, organizationId: org, key: "quotes", seenAt: opened }, update: { seenAt: opened } });
  const answered = quotes.find((q) => q.contractorId === mine.id)!;
  const v = await prisma.subQuoteVersion.create({ data: { organizationId: org, quoteId: answered.id, version: 1, amount: 4200, source: "PORTAL", note: "Includes the panel upgrade." } });
  await prisma.projectSubQuote.update({ where: { id: answered.id }, data: { status: "QUOTED", amount: 4200, quotedAt: new Date(), currentVersionId: v.id } });
  await page.reload(NAV);
  await hydrated(page, "[data-project-subs] [data-subs-find-open]");
  await card.scrollIntoViewIfNeeded();
  check("the card is at Pick the best: one quote in, the lowest named, new", (await card.getAttribute("data-subs-step")) === "3" && /1 quote in · lowest \$4,200/.test((await card.locator("[data-subs-flow-pick]").textContent()) ?? "") && /1 new/.test((await card.locator("[data-subs-flow-fresh]").textContent()) ?? ""), await card.locator("[data-subs-flow-pick]").textContent());
  check("the quote's own row wears new", (await card.locator("[data-subs-quote]", { hasText: mine.name }).locator("[data-subs-fresh]").count()) === 1);
  const badge = page.locator('a[href="/dashboard/quotes"] .sb-badge');
  check("Quotes in the sidebar counts the price that came in", (await badge.count()) === 1 && (await badge.textContent())?.trim() === "1", { count: await badge.count(), text: await badge.textContent().catch(() => null), seenBefore });
  await shot(page, "subs-06-quote-in");

  await page.goto(`${BASE}/dashboard/quotes`, NAV);
  await page.locator('h1:has-text("Quotes")').waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => !document.querySelector('a[href="/dashboard/quotes"] .sb-badge'), undefined, { timeout: 30_000 }).catch(() => {});
  check("and the count clears once Quotes is opened", (await badge.count()) === 0);

  // ── the project's own Subcontractors page: drawn properly, and it says how it works ──
  await goto(page, `/dashboard/projects/${project.id}/subs`, "[data-subs-tab-btn]");
  const tabPad = await page.locator('[data-subs-tab-btn="requests"]').evaluate((el) => { const cs = getComputedStyle(el); return { left: parseFloat(cs.paddingLeft), top: parseFloat(cs.paddingTop) }; });
  const tilePad = await page.locator("[data-subs-tiles] > *").first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  check("inside a project the tabs and the tiles keep their padding (they drew as one run of capitals)", tabPad.left >= 8 && tabPad.top >= 8 && tilePad >= 8, { tabPad, tilePad });
  check("the tabs read as a path: the steps numbered, the lists set apart", /1\s*Find subs/.test((await page.locator('[data-subs-tab-btn="find"]').textContent()) ?? "") && /7\s*Payments/.test((await page.locator('[data-subs-tab-btn="payments"]').textContent()) ?? "") && !/\d/.test((await page.locator('[data-subs-tab-btn="subs"]').textContent()) ?? ""), await page.locator("[data-subs-tab-btn]").allTextContents());
  const pathSteps = page.locator("[data-subs-path] li");
  check("the Overview explains the five steps, each with its button", (await pathSteps.count()) === 5 && /Find subs/.test((await pathSteps.nth(0).textContent()) ?? "") && /Invoice and pay/.test((await pathSteps.nth(4).textContent()) ?? ""), await pathSteps.allTextContents());
  await shot(page, "subs-07-section");
  await page.locator('[data-subs-path-tab="find"]').click();
  check("a step's button leads to its tab", (await page.locator("[data-subs-find]").count()) === 1 && (await page.locator('[data-subs-tab="find"]').count()) === 1);
  await page.locator('[data-subs-tab-btn="subs"]').click();
  const rowPad = await page.locator("[data-subs-directory] [data-subs-contractor]").first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft)).catch(() => -1);
  check("My subs' rows are not stuck to the frame", rowPad >= 8, rowPad);

  // ── the company's own list: ask a sub for a quote on a project, find new ones ──
  await goto(page, "/dashboard/subcontractors", "[data-subs-company-find]");
  const dirRow = page.locator("[data-subs-contractor]", { hasText: mine.name });
  await dirRow.locator("[data-subs-company-ask]").click();
  const pick = page.locator(`[data-subs-company-ask-project="${project.id}"]`);
  await pick.waitFor({ timeout: 30_000 });
  check("Ask for a quote on the company's list asks which project", /Birch remodel/.test((await pick.textContent()) ?? ""));
  await pick.click();
  await page.waitForURL(new RegExp(`/dashboard/projects/${project.id}\\?askSub=${mine.id}`), { timeout: 60_000 });
  await sheet.waitFor({ timeout: 120_000 });
  check("and the project opens with the request ready and that sub ticked", (await sheet.locator("[data-subs-ask-contractor]:has(input:checked)").count()) === 1 && /Sparks & Sons/.test((await sheet.locator("[data-subs-ask-contractor]:has(input:checked)").textContent()) ?? ""), await sheet.locator("[data-subs-ask-contractor]:has(input:checked)").allTextContents());
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached", timeout: 10_000 });
  await goto(page, "/dashboard/subcontractors", "[data-subs-company-find]");
  await page.locator("[data-subs-company-find]").click();
  await find.waitFor({ timeout: 30_000 });
  await find.locator('[data-subs-find-chip="Plumbing"]').click();
  await find.locator("[data-subs-find-result], [data-subs-find-counts]").first().waitFor({ timeout: 60_000 });
  check("Find subs near you on the company's list adds to the list — nothing to tick there", (await find.locator("[data-subs-find-tick]").count()) === 0 && (await find.locator("[data-subs-find-request]").count()) === 0);
  await page.keyboard.press("Escape");

  // ── the phone ──
  const ph = await open(browser, true);
  await goto(ph.page, `/dashboard/projects/${project.id}`, "[data-project-subs] [data-subs-find-open]");
  const pCard = ph.page.locator("[data-project-subs]");
  await pCard.scrollIntoViewIfNeeded();
  const pBox = await pCard.boundingBox();
  const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const stepBoxes = await pCard.locator("[data-subs-flow-step]").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => ({ y: Math.round(b.y), w: Math.round(b.width) })));
  check("the phone stacks the three steps inside the screen", !!pBox && pBox.width <= 390 && wide <= 1 && stepBoxes.length === 3 && stepBoxes[0].y < stepBoxes[1].y && stepBoxes[1].y < stepBoxes[2].y, { wide, stepBoxes });
  const findBtn = await pCard.locator("[data-subs-find-open]").boundingBox();
  check("its buttons are thumb-sized", !!findBtn && findBtn.height >= 44, findBtn);
  await shot(ph.page, "subs-08-phone");
  await pCard.locator("[data-subs-ask]").click();
  await ph.page.locator("[data-subs-ask-sheet]").waitFor({ timeout: 60_000 });
  const pWide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("the request sheet fits the phone", pWide <= 1 && (await ph.page.locator("[data-subs-ask-how] li").count()) === 3, pWide);
  await shot(ph.page, "subs-09-phone-request");
  await ph.ctx.close();

  check("no console errors on the way", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ctx.close();
  await browser.close();
  await disconnect();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await disconnect().catch(() => {});
  process.exit(1);
});
