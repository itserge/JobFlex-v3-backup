// SUBCONTRACTORS FROM INSIDE THE PROJECT (2026-11-18), walked on a stand: a project with NO stages shows the three
// steps on its own card; "Find subs near the job" lists the subs for a trade in one press and READS THEIR EMAILS OFF
// THEIR OWN WEBSITES (one prints it only on its contact page, behind Cloudflare's protection; one in its footer); two
// are ticked — the one with no website gets the deeper look, the web search, whose answer is kept only because the
// page it names really prints it — and asked together; the request says how it works and reaches all three by
// email. A second trade finds a sub with no website whose "found" address is printed nowhere: it is NOT taken, the
// sub stays phone-only, and their row has "Text from my phone". MESSAGE: a sub who has not agreed to texts cannot be
// texted from the company's number — the window says so, the office records their yes and the text passes the
// rules; an email is written and sent from the People list; the sub's own page has the "text me" tick. A price that
// comes in moves the card to "Pick the best", wears "new", and is counted on Quotes in the sidebar until that page is
// opened. The project's Subcontractors page draws properly and explains the path; the company's list asks a sub for
// a quote on a chosen project; the phone has the same card.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/project-subs-flow.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), QA_PASS_OWNER; the fake model, register and websites
// (qa/fixtures/assistant-fake-openai.ts) on OPENAI_BASE_URL, LNI_REGISTER_BASE and GOOGLE_PLACES_BASE, and
// SUB_EMAIL_ALLOW_HOST set to that fake's host (127.0.0.1:<port>); GOOGLE_MAPS_API_KEY set to anything.
// QA_WALK_SHOTS = a folder for the pictures.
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
/** The desk's project page shows one part at a time (2026-11-18, project-detail-blueprint/project-sections): open the one
 *  a card is in, by its tab. */
async function part(page: Page, id: string) {
  await hydrated(page, `[data-section-tab="${id}"]`);
  await page.locator(`[data-section-tab="${id}"]`).click();
  await page.locator(`[data-project-section="${id}"]`).waitFor({ timeout: 30_000 });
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

  // ── the records: a client's remodel near Seattle with NO stages yet, and a sub already on the list. The company
  //    has a texting number of its own (the stand has no Twilio: a text that passes the rules is logged, not sent). ──
  const before = await prisma.organization.findUnique({ where: { id: org }, select: { smsFromNumber: true } });
  await prisma.organization.update({ where: { id: org }, data: { smsFromNumber: "+18665550100" } });
  const cl = await prisma.client.create({ data: { organizationId: org, name: `Birch Family ${TAG}`, email: `birch-${TAG}@example.com`, address: "400 Broad St\nSeattle, WA 98109" } });
  const project = await prisma.project.create({ data: { organizationId: org, name: `Birch remodel ${TAG}`, clientId: cl.id, kind: "REMODEL" } });
  const mine = await prisma.contractor.create({ data: { organizationId: org, name: `Sparks & Sons ${TAG}`, trade: "Electrical", email: `sparks-${TAG}@example.com`, phone: "(425) 555-0170" } });
  // Left from an earlier run with the same names: off the list and out of the kept lookups, so this run finds them fresh.
  await prisma.contractor.deleteMany({ where: { organizationId: org, placeId: { not: null }, subQuotes: { none: {} } } }).catch(() => {});
  await prisma.contractor.updateMany({ where: { organizationId: org, placeId: { not: null } }, data: { placeId: null } }).catch(() => {});
  for (const name of ["XYZ Electric LLC", "Cascade Electric", "Brightline Electric Co", "Ridge Framing LLC", "Northwest Plumbing"]) {
    await prisma.contractor.updateMany({ where: { organizationId: org, name }, data: { name: `${name.replace(/\s+/g, "_")} earlier-run` } });
  }
  await prisma.syncState.deleteMany({ where: { OR: [{ key: { startsWith: "subEmail:" } }, { key: { startsWith: `smsok:${org}:` } }] } });

  const { ctx, page } = await open(browser);
  await goto(page, `/dashboard/projects/${project.id}?section=buying`, "[data-project-subs] [data-subs-find-open]");
  const card = page.locator("[data-project-subs]");
  await card.scrollIntoViewIfNeeded();
  const steps = card.locator("[data-subs-flow-step]");
  check("the project's card opens with three steps: find, ask, pick", (await steps.count()) === 3 && /Find subs/.test((await steps.nth(0).textContent()) ?? "") && /Ask for a price/.test((await steps.nth(1).textContent()) ?? "") && /Pick the best/.test((await steps.nth(2).textContent()) ?? ""), await steps.allTextContents());
  check("with no stages laid out yet nothing is blocked", !/Add the stages first/.test((await card.textContent()) ?? "") && (await card.locator("[data-subs-ask]").isEnabled()) && (await card.locator("[data-subs-find-open]").isEnabled()));
  await shot(page, "subs-01-card");

  // ── find: a trade in one press — and their emails read off their own websites ──
  await card.locator("[data-subs-find-open]").click();
  const find = page.locator("[data-subs-find-sheet]");
  await find.waitFor({ timeout: 30_000 });
  check("the finder opens on the job's own address", (await find.locator("[data-subs-find-address]").inputValue()).includes("400 Broad St"), await find.locator("[data-subs-find-address]").inputValue());
  await find.locator('[data-subs-find-chip="Electrical"]').click();
  await find.locator("[data-subs-find-result]").first().waitFor({ timeout: 60_000 });
  const row = (name: string) => find.locator("[data-subs-find-result]", { hasText: name });
  // The websites are read a few at a time, right after the list shows.
  await page.waitForFunction(() => document.querySelectorAll('[data-subs-find-reach="looking"]').length === 0 && document.querySelectorAll("[data-subs-find-email]").length >= 2, undefined, { timeout: 90_000 }).catch(() => {});
  check("pressing Electrical lists the subs near the job", (await find.locator("[data-subs-find-result]").count()) >= 3);
  check("an email printed only on the contact page, behind Cloudflare's protection, is found", ((await row("XYZ Electric").locator("[data-subs-find-email]").textContent().catch(() => "")) ?? "").trim() === "office@xyzelectric.example" && /email found on their site/.test((await row("XYZ Electric").locator("[data-subs-find-reach]").textContent()) ?? ""), await row("XYZ Electric").textContent());
  check("an email in the footer's words, a free-mail one, is found", ((await row("Cascade Electric").locator("[data-subs-find-email]").textContent().catch(() => "")) ?? "").trim() === "cascade.electric.wa@gmail.com", await row("Cascade Electric").textContent());
  check("a sub with no website has none yet, and says so", (await row("Brightline").locator("[data-subs-find-email]").count()) === 0 && /phone only — no email on their site/.test((await row("Brightline").locator("[data-subs-find-reach]").textContent()) ?? ""), await row("Brightline").locator("[data-subs-find-reach]").textContent());
  await shot(page, "subs-02-find-emails");
  await row("Brightline").locator("[data-subs-find-tick]").check();
  await row("XYZ Electric").locator("[data-subs-find-tick]").check();
  const bar = find.locator("[data-subs-find-bar]");
  check("two ticked: one button asks them both", /2 picked/.test((await bar.textContent()) ?? "") && /Ask all 2 for a quote/i.test((await bar.locator("[data-subs-find-ask-picked]").textContent()) ?? ""), await bar.textContent());
  await bar.locator("[data-subs-find-ask-picked]").click();

  // ── the request: how it works, the work by its trade, everybody reached by email ──
  const sheet = page.locator("[data-subs-ask-sheet]");
  await sheet.waitFor({ timeout: 90_000 });
  const bright = await prisma.contractor.findFirst({ where: { organizationId: org, name: "Brightline Electric Co" } });
  const xyz = await prisma.contractor.findFirst({ where: { organizationId: org, name: "XYZ Electric LLC" } });
  check("the two are saved to the company's list WITH their emails", xyz?.email === "office@xyzelectric.example" && !!xyz?.website, { xyz: xyz?.email });
  check("the one with no website got the deeper look: found on the web, on a page that really prints it", bright?.email === "hello@brightline-electric.example", { bright: bright?.email });
  check("the request opens with how it works, in three lines", (await sheet.locator("[data-subs-ask-how] li").count()) === 3);
  check("the work is named by its trade, since there is no stage", (await sheet.locator("[data-subs-ask-stage]").inputValue()) === "trade:Electrical", await sheet.locator("[data-subs-ask-stage]").inputValue());
  const tickedRows = sheet.locator("[data-subs-ask-contractor]:has(input:checked)");
  check("both found subs are ticked and each gets it by email", (await tickedRows.count()) === 2 && (await tickedRows.locator('[data-subs-ask-reach="email"]').count()) === 2, await tickedRows.allTextContents());
  await sheet.locator("[data-subs-ask-contractor]", { hasText: mine.name }).locator("input").check();
  const send = page.locator("[data-subs-ask-send]");
  check("the button says how many it goes to", /Send to 3 subs/i.test((await send.textContent()) ?? ""), await send.textContent());
  await shot(page, "subs-03-request");
  await send.click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });
  const req = await prisma.subRequest.findFirst({ where: { projectId: project.id }, orderBy: { number: "desc" } });
  const quotes = await prisma.projectSubQuote.findMany({ where: { projectId: project.id }, include: { contractor: true } });
  check("one request without a stage went to the three", !!req && req.stageId === null && req.trade === "Electrical" && quotes.length === 3 && quotes.every((q) => q.status === "ASKED"), { stageId: req?.stageId, trade: req?.trade, n: quotes.length });
  const note = (await card.locator("[data-subs-note]").textContent()) ?? "";
  check("all three were reached by email — nobody is left needing the link", (note.match(/email sent/g) ?? []).length === 3 && !/still need/.test(note), note);
  await card.locator("[data-subs-quote]").nth(2).waitFor({ timeout: 60_000 });

  // ── a second trade: a sub with no website, whose "found" address is printed nowhere — it is not taken ──
  await card.locator("[data-subs-find-open]").click();
  await find.waitFor({ timeout: 30_000 });
  await find.locator('[data-subs-find-chip="Carpentry"]').click();
  await row("Ridge Framing").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-subs-find-reach="looking"]').length === 0, undefined, { timeout: 60_000 });
  await row("Ridge Framing").locator("[data-subs-find-tick]").check();
  await find.locator("[data-subs-find-ask-picked]").click();
  await sheet.waitFor({ timeout: 90_000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-subs-ask-reach="looking"]').length === 0, undefined, { timeout: 60_000 });
  const ridge = await prisma.contractor.findFirst({ where: { organizationId: org, name: "Ridge Framing LLC" } });
  check("an address the web search made up — printed on no page — is NOT taken", !!ridge && !ridge.email, { email: ridge?.email });
  const ridgeRow = sheet.locator("[data-subs-ask-contractor]", { hasText: "Ridge Framing" });
  check("so that sub says the link is texted by hand", /no email found — you text them the link/i.test((await ridgeRow.locator("[data-subs-ask-reach]").textContent()) ?? ""), await ridgeRow.locator("[data-subs-ask-reach]").textContent());
  await page.locator("[data-subs-ask-send]").click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });
  const note2 = (await card.locator("[data-subs-note]").textContent()) ?? "";
  check("the note says who still needs the link, and how", /Ridge Framing LLC still needs the link/.test(note2) && /Text from my phone/.test(note2), note2);
  const ridgeQuote = await prisma.projectSubQuote.findFirst({ where: { projectId: project.id, contractorId: ridge!.id } });
  const ridgeCard = card.locator("[data-subs-quote]", { hasText: "Ridge Framing" });
  await ridgeCard.waitFor({ timeout: 60_000 });
  const sms = (await ridgeCard.locator("[data-subs-own-text]").getAttribute("href")) ?? "";
  check("a sub with no email has Text from my phone: their number and their own link in the words", /^sms:\+1\d{10}\?&body=/.test(sms) && decodeURIComponent(sms).includes(`/q/${ridgeQuote!.publicToken}`), decodeURIComponent(sms).slice(0, 200));
  await shot(page, "subs-04-asked");

  // ── MESSAGE, from JobFlex: a sub who has not agreed to texts ──
  await ridgeCard.locator("[data-subs-message]").click();
  const msg = page.locator("[data-msg-sheet]");
  await msg.waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => (document.querySelector("[data-msg-sheet]")?.getAttribute("data-msg-text-state") ?? "") !== "", undefined, { timeout: 30_000 });
  check("a sub with no email opens on Text — and cannot be texted from the company's number without their yes", (await msg.getAttribute("data-msg-channel")) === "sms" && (await msg.getAttribute("data-msg-text-state")) === "no-consent" && /hasn't agreed to texts yet/.test((await msg.locator("[data-msg-block]").textContent()) ?? "") && (await page.locator("[data-msg-send]").isDisabled()), await msg.locator("[data-msg-block]").textContent().catch(() => ""));
  await msg.locator("[data-msg-body]").fill("Can you start Monday?");
  const own = (await msg.locator("[data-msg-own-phone]").getAttribute("href").catch(() => null)) ?? "";
  check("the window offers the two ways on: record their yes, or text from your own phone with the words carried over", (await msg.locator("[data-msg-yes-tick]").count()) === 1 && /^sms:\+1\d{10}\?&body=Can%20you%20start%20Monday/.test(own), own);
  await shot(page, "subs-05-message-no-yes");
  await msg.locator("[data-msg-yes-tick]").click();
  await page.waitForFunction(() => document.querySelector("[data-msg-sheet]")?.getAttribute("data-msg-text-state") !== "no-consent", undefined, { timeout: 30_000 });
  const yes = await prisma.syncState.findFirst({ where: { key: { startsWith: `smsok:${org}:` } } });
  check("the yes is kept with who recorded it and when", !!yes && (JSON.parse(yes.cursor) as { source: string; by: string | null }).source === "office" && !!(JSON.parse(yes.cursor) as { by: string | null }).by, yes?.cursor);
  await page.locator("[data-msg-send]").click();
  await msg.locator("[data-msg-sent], [data-msg-err]").first().waitFor({ timeout: 30_000 });
  const texts = await prisma.smsMessage.findMany({ where: { organizationId: org, kind: "sub-message" }, orderBy: { createdAt: "desc" }, take: 1 });
  // The stand has no Twilio: a text that PASSED the rules is logged "not-configured"; one stopped by them, "no-consent".
  check("the text now passes the company number's rules (the stand has no Twilio, so it is logged, not sent)", texts.length === 1 && texts[0].error === "not-configured" && /Can you start Monday\?/.test(texts[0].body), texts.map((t) => `${t.status} ${t.error}`));
  await shot(page, "subs-06-message-sent");
  await page.keyboard.press("Escape");
  await msg.waitFor({ state: "detached", timeout: 10_000 });

  // ── an email, written and sent from the People list ──
  await page.reload(NAV);
  await part(page, "control");
  await hydrated(page, "[data-ov-people] [data-ov-email]");
  const person = page.locator('[data-ov-person="Sub"]', { hasText: mine.name });
  await person.scrollIntoViewIfNeeded();
  check("on the People list Call is still the phone's, Text and Email open the window", (await person.locator('a[href^="tel:"]').count()) === 1 && (await person.locator('a[href^="sms:"]').count()) === 0 && (await person.locator('a[href^="mailto:"]').count()) === 0 && (await person.locator("[data-ov-text]").count()) === 1 && (await person.locator("[data-ov-email]").count()) === 1);
  await person.locator("[data-ov-email]").click();
  await msg.waitFor({ timeout: 30_000 });
  await msg.locator("[data-msg-subject]").waitFor({ timeout: 30_000 });
  await msg.locator("[data-msg-subject]").fill(`Birch remodel ${TAG} — walk-through`);
  await msg.locator("[data-msg-body]").fill("Can you walk the job Thursday at 9?\n\nThanks.");
  await page.locator("[data-msg-send]").click();
  await msg.locator("[data-msg-sent], [data-msg-err]").first().waitFor({ timeout: 60_000 });
  const mail = await prisma.clientMessage.findFirst({ where: { organizationId: org, direction: "OUT", channel: "EMAIL", toAddr: mine.email! }, include: { thread: true } });
  check("the email went from JobFlex and is on the sub's own thread in the Inbox, under their name", !!mail && /walk-through/.test(mail.subject ?? "") && /Thursday at 9/.test(mail.body) && mail.thread.name === mine.name && mail.thread.clientId === null, mail ? { subject: mail.subject, thread: mail.thread.name } : await msg.locator("[data-msg-err]").textContent().catch(() => "no row"));
  await page.keyboard.press("Escape");
  await msg.waitFor({ state: "detached", timeout: 10_000 });

  // ── the sub's own page: "Text me about this job" ──
  const subCtx = await browser.newContext({ viewport: { width: 900, height: 1100 } });
  const subPage = watch(await subCtx.newPage());
  await subPage.goto(`${BASE}/q/${ridgeQuote!.publicToken}`, NAV);
  const tick = subPage.locator("[data-quote-texts-tick]");
  await tick.waitFor({ timeout: 60_000 });
  await subPage.waitForFunction(() => { const el = document.querySelector("[data-quote-texts-tick]"); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber")); }, undefined, { timeout: 60_000 });
  check("the sub's own page shows their yes (recorded by the office) with the number masked", (await tick.isChecked()) && /•••-0111/.test((await subPage.locator("[data-quote-texts]").textContent()) ?? "") && /Reply STOP/.test((await subPage.locator("[data-quote-texts]").textContent()) ?? ""), await subPage.locator("[data-quote-texts]").textContent());
  await tick.uncheck();
  await subPage.waitForFunction(() => { const el = document.querySelector("[data-quote-texts]"); return el?.getAttribute("data-quote-texts-on") === "0" && el?.getAttribute("data-quote-texts-busy") === "0"; }, undefined, { timeout: 30_000 });
  check("the sub can take it back themselves", (await prisma.syncState.count({ where: { key: { startsWith: `smsok:${org}:` } } })) === 0);
  await tick.check();
  await subPage.waitForFunction(() => { const el = document.querySelector("[data-quote-texts]"); return el?.getAttribute("data-quote-texts-on") === "1" && el?.getAttribute("data-quote-texts-busy") === "0"; }, undefined, { timeout: 30_000 });
  const yes2 = await prisma.syncState.findFirst({ where: { key: { startsWith: `smsok:${org}:` } } });
  check("and say yes themselves — kept as their own tick", !!yes2 && (JSON.parse(yes2.cursor) as { source: string }).source === "sub-page", yes2?.cursor);
  if (SHOTS) await subPage.screenshot({ path: path.join(SHOTS, "subs-07-sub-page.png"), fullPage: true });
  await subCtx.close();

  // ── a price comes in (the sub's own page writes this) ──
  const opened = new Date(Date.now() - 5000);
  await prisma.navSeen.upsert({ where: { userId_organizationId_key: { userId: me!.id, organizationId: org, key: "quotes" } }, create: { userId: me!.id, organizationId: org, key: "quotes", seenAt: opened }, update: { seenAt: opened } });
  const answered = quotes.find((q) => q.contractorId === mine.id)!;
  const v = await prisma.subQuoteVersion.create({ data: { organizationId: org, quoteId: answered.id, version: 1, amount: 4200, source: "PORTAL", note: "Includes the panel upgrade." } });
  await prisma.projectSubQuote.update({ where: { id: answered.id }, data: { status: "QUOTED", amount: 4200, quotedAt: new Date(), currentVersionId: v.id } });
  // …and Ridge texts back to the company's number (the Twilio webhook writes this row).
  await prisma.smsMessage.create({ data: { organizationId: org, direction: "IN", to: "+18665550100", from: "+14255550111", body: "Yes I can do Monday, send me the address", kind: "reply", status: "RECEIVED" } });
  await page.reload(NAV);
  await part(page, "control");
  // ── the project's panel at the top: what the subs did ──
  const pulse = page.locator("[data-ov-subs]");
  await pulse.scrollIntoViewIfNeeded();
  const counts = (await pulse.locator("[data-ov-subs-counts]").textContent()) ?? "";
  check("the project's panel counts what the subs did: asked, opened, quoted, texted back, waiting", /4 asked/.test(counts) && /1 quoted/.test(counts) && /1 texted back/.test(counts) && /waiting on 3/.test(counts), counts);
  const moves = await pulse.locator("[data-ov-sub-move]").evaluateAll((els) => els.map((e) => ({ kind: e.getAttribute("data-ov-sub-move"), fresh: e.getAttribute("data-ov-sub-fresh"), text: (e.textContent ?? "").replace(/\s+/g, " ").trim() })));
  check("each sub's latest move, newest first: Ridge's text, then the price in — both new", moves[0]?.kind === "replied" && /Ridge Framing LLC/.test(moves[0].text) && /Texted: “Yes I can do Monday/.test(moves[0].text) && moves[0].fresh === "1" && moves.some((m) => m.kind === "quoted" && /Sparks & Sons/.test(m.text) && /Quoted \$4,200/.test(m.text) && m.fresh === "1"), moves);
  check("a sub who only opened or was only asked says so", moves.some((m) => m.kind === "sent" && /Asked for a price/.test(m.text)) || moves.some((m) => m.kind === "opened"), moves.map((m) => m.kind));
  check("the ones that wait on the office say it is your move", moves.filter((m) => m.kind === "replied" || m.kind === "quoted").every((m) => /your move/.test(m.text)));
  check("every sub there has Message", (await pulse.locator("[data-ov-sub-message]").count()) === moves.length);
  const histTexts = (await page.locator("[data-ov-history]").textContent()) ?? "";
  check("What happened last has the subs' moves too", /Ridge Framing LLC: texted/.test(histTexts) && /Sparks & Sons [^:]*: quoted \$4,200/.test(histTexts), histTexts.slice(0, 300));
  await shot(page, "subs-07b-panel");
  await part(page, "buying");
  await card.scrollIntoViewIfNeeded();
  check("the card is at Pick the best: one quote in, the lowest named, new", (await card.getAttribute("data-subs-step")) === "3" && /1 quote in · lowest \$4,200/.test((await card.locator("[data-subs-flow-pick]").textContent()) ?? "") && /1 new/.test((await card.locator("[data-subs-flow-fresh]").textContent()) ?? ""), await card.locator("[data-subs-flow-pick]").textContent());
  const badge = page.locator('a[href="/dashboard/quotes"] .sb-badge');
  check("Quotes in the sidebar counts the price that came in", (await badge.count()) === 1 && (await badge.textContent())?.trim() === "1", { count: await badge.count() });
  await shot(page, "subs-08-quote-in");
  await page.goto(`${BASE}/dashboard/quotes`, NAV);
  await page.locator('h1:has-text("Quotes")').waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => !document.querySelector('a[href="/dashboard/quotes"] .sb-badge'), undefined, { timeout: 30_000 }).catch(() => {});
  check("and the count clears once Quotes is opened", (await badge.count()) === 0);

  // ── the project's own Subcontractors page: drawn properly, and it says how it works ──
  await goto(page, `/dashboard/projects/${project.id}/subs`, "[data-subs-tab-btn]");
  const tabPad = await page.locator('[data-subs-tab-btn="requests"]').evaluate((el) => { const cs = getComputedStyle(el); return { left: parseFloat(cs.paddingLeft), top: parseFloat(cs.paddingTop) }; });
  const tilePad = await page.locator("[data-subs-tiles] > *").first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  check("inside a project the tabs and the tiles keep their padding", tabPad.left >= 8 && tabPad.top >= 8 && tilePad >= 8, { tabPad, tilePad });
  check("the Overview explains the five steps, each with its button", (await page.locator("[data-subs-path] li").count()) === 5);

  // ── the company's own list: ask a sub for a quote on a project ──
  await goto(page, "/dashboard/subcontractors", "[data-subs-company-find]");
  await page.locator("[data-subs-contractor]", { hasText: mine.name }).locator("[data-subs-company-ask]").click();
  const pick = page.locator(`[data-subs-company-ask-project="${project.id}"]`);
  await pick.waitFor({ timeout: 30_000 });
  await pick.click();
  await page.waitForURL(new RegExp(`/dashboard/projects/${project.id}\\?askSub=${mine.id}`), { timeout: 60_000 });
  await sheet.waitFor({ timeout: 120_000 });
  check("Ask for a quote on the company's list opens the project with the request ready and that sub ticked", (await sheet.locator("[data-subs-ask-contractor]:has(input:checked)").count()) === 1 && /Sparks & Sons/.test((await sheet.locator("[data-subs-ask-contractor]:has(input:checked)").textContent()) ?? ""));
  await page.keyboard.press("Escape");

  // ── the phone ──
  const ph = await open(browser, true);
  await goto(ph.page, `/dashboard/projects/${project.id}`, "[data-project-subs] [data-subs-find-open]");
  const pCard = ph.page.locator("[data-project-subs]");
  await pCard.scrollIntoViewIfNeeded();
  const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("the phone's card is inside the screen", wide <= 1, wide);
  await pCard.locator("[data-subs-quote]", { hasText: "Ridge Framing" }).locator("[data-subs-message]").click();
  await ph.page.locator("[data-msg-sheet]").waitFor({ timeout: 60_000 });
  await ph.page.locator("[data-msg-body]").waitFor({ timeout: 30_000 });
  const pWide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("the Message window fits the phone", pWide <= 1, pWide);
  await shot(ph.page, "subs-09-phone-message");
  await ph.ctx.close();

  await prisma.organization.update({ where: { id: org }, data: { smsFromNumber: before?.smsFromNumber ?? null } });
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
