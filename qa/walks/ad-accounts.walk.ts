// WALK — Admin → Advertising → Meta accounts (2026-11-16, multi-account plan part 1; owner's brief: "connect the
// new account and Pixel through JobFlex Admin, and automatically see its advertising statistics").
//
//   page      the six products (Traffic 1–6, the landing's own words), JobFlex's first account (the deployment's,
//             Deck Studio, the Pixel the site loads) added by itself;
//   read      Read now: name, campaigns over two pages — the archived one and one only the figures name — the days,
//             30-day spend, the Pixel receiving events; a campaign moved to another product;
//   connect   HVAC with its own key (kept sealed, never on the page), its Pixel quiet; an expired key; Meta asking us
//             to wait; the same account twice refused; a Pixel this key can't read;
//   history   a read that fails keeps every figure already saved; reads paused → the hourly job skips it;
//             an account with no figures can be removed, the first account can't;
//   products  a sixth product added (Traffic 6);
//   untouched the investors' saved figures (SyncState adSpend / metaInsights) are the same after the walk;
//   phone     no sideways scroll.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin on the stand), a SQLite
// DATABASE_URL (the walk empties the ad tables first), META_GRAPH_HOST at the stand-in for Meta (act_111111111 Deck
// with META_ADS_ACCESS_TOKEN, act_222222222 its own key, act_333333333 expired, act_444444444 rate limited; Pixels
// 1086396204114658 / 2222222222222222 / 3333333333333333), AD_WALK_FAIL_FILE = the file that makes its Deck insights
// fail, CRON_SECRET. QA_WALK_SHOTS = a folder for the pictures.
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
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
const SHOTS = process.env.QA_WALK_SHOTS || "";
const FAIL_FILE = process.env.AD_WALK_FAIL_FILE || "";
const HVAC_KEY = "hvac-own-key-0123456789abcdef";
const PAGE = "/admin/advertising/accounts";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};

const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL (it empties the ad tables).");
  return u.slice(5);
})();
const sql = (q: string) => execFileSync("sqlite3", [dbFile, q], { encoding: "utf8" }).trim();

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
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  return { ctx, page: watch(await ctx.newPage()) };
}
const card = (page: Page, ext: string) => page.locator(`[data-account="${ext}"]`);
async function reload(page: Page) {
  await page.goto(`${BASE}${PAGE}`, NAV);
  await page.locator("[data-admin-ad-accounts]").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(400);
}
/** Press until a message or the wanted thing shows: in dev the page is drawn before React has taken it over. */
async function pressFor(page: Page, press: () => Promise<void>, until: () => Promise<boolean>, tries = 30) {
  for (let i = 0; i < tries && !(await until()); i++) {
    await press().catch(() => undefined);
    await page.waitForTimeout(1000);
  }
}
async function connect(page: Page, opts: { id: string; product: string; pixel?: string; ownKey?: string }): Promise<string> {
  // A fresh page each time, so the form's message is this connection's, not the last one's.
  await reload(page);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
  const form = page.locator("[data-connect] form");
  await form.locator("[data-new-account-id]").fill(opts.id);
  await form.locator("[data-new-account-product]").selectOption({ label: opts.product });
  await form.locator("[data-new-account-pixel]").fill(opts.pixel ?? "");
  if (opts.ownKey) {
    await form.getByLabel(/This account's own key/).check();
    await form.getByLabel("Access key", { exact: true }).fill(opts.ownKey);
  } else await form.getByLabel(/JobFlex's Meta key/).check();
  const msg = form.locator(".ads-note, .ads-error");
  await pressFor(page, () => form.locator("[data-connect-submit]").click(), async () => (await msg.count()) > 0, 5);
  await msg.first().waitFor({ timeout: 60_000 });
  return (await msg.first().textContent()) ?? "";
}

async function main() {
  // A clean start: the ad tables only, on the stand's own file.
  for (const t of ["AdSyncLog", "AdDailyStat", "AdCampaign", "AdAccountProduct", "AdAccount", "AdProduct"]) sql(`delete from "${t}";`);
  if (FAIL_FILE) rmSync(FAIL_FILE, { force: true });
  const investorBefore = sql(`select key || ':' || length(cursor) || ':' || hex(substr(cursor, 1, 40)) || ':' || updatedAt from SyncState where key in ('adSpend','metaInsights','metaAdSpendStatus') order by key;`);

  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner (a platform admin on the stand)", r.ok, r.note);
  const { ctx, page } = await open(browser);

  // ── the page, first use ────────────────────────────────────────────────────
  await reload(page);
  const products = await page.locator("[data-products] tbody tr").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-product")));
  check("six products, in Traffic 1–6 order (Remodeler sixth)", products.join() === "deck,hvac,fence,roof,landscaping,remodeler", products);
  const hvacRow = (await page.locator('[data-product="hvac"]').textContent()) ?? "";
  check("HVAC is Traffic 2 with the landing's own words", /Traffic 2/.test(hvacRow) && /hvac, hvac-estimator, heating, cooling/.test(hvacRow), hvacRow);
  check("JobFlex's first account is there by itself, as Deck Studio's", (await card(page, "111111111").count()) === 1 && /Deck Studio/.test((await card(page, "111111111").textContent()) ?? "") && /JobFlex's first account/.test((await card(page, "111111111").textContent()) ?? ""));
  check("…with the Pixel the site already loads", /1086396204114658/.test((await card(page, "111111111").textContent()) ?? ""));
  check("the menu has Advertising → Meta accounts", (await page.locator('a[href="/admin/advertising/accounts"]').count()) > 0);
  await shot(page, "01-first-use");

  // ── Read now ───────────────────────────────────────────────────────────────
  const deck = card(page, "111111111");
  await pressFor(page, () => deck.locator("[data-read-now]").click(), async () => /campaigns?, \d+ days? read/.test((await deck.textContent()) ?? ""), 8);
  await reload(page);
  const deckText = (await deck.textContent()) ?? "";
  check("Read now: the account's name from Meta", /JobFlex Deck ads/.test(deckText), deckText.slice(0, 200));
  check("…Connected", /Connected/.test(deckText));
  check("…3 campaigns: two pages of the list (one archived) + one only the figures name", sql(`select count(*) from AdCampaign c join AdAccount a on a.id=c.accountId where a.externalId='111111111';`) === "3" && /Campaigns\s*3/.test(deckText), sql(`select externalId||':'||status from AdCampaign;`));
  check("…the archived campaign is kept", sql(`select status from AdCampaign where externalId='110002';`) === "ARCHIVED");
  check("…its days: 4 campaign-days", sql(`select count(*) from AdDailyStat;`) === "4", sql(`select count(*) from AdDailyStat;`));
  check("…30-day spend $342.34 (110 + 100 + 120 + 12.34)", /\$342\.34/.test(deckText), deckText.match(/Spend · 30 days[^A-Z]*/)?.[0]);
  check("…the Pixel is receiving events", /Receiving events/.test(deckText));
  check("…the read is logged", sql(`select count(*) from AdSyncLog where ok=1;`) >= "1");
  await deck.getByRole("button", { name: /Campaigns \(3\)/ }).click();
  const camp = deck.locator("[data-campaigns]");
  await camp.waitFor();
  check("the campaigns list shows all three with their state", (await camp.locator("tbody tr").count()) === 3 && /Archived/.test((await camp.textContent()) ?? ""));
  const october = camp.locator("tbody tr", { hasText: "Deck — October test" }).locator("select");
  await october.selectOption({ label: "Fence Studio" });
  await page.waitForTimeout(1500);
  check("a campaign moved to another product (Fence Studio)", sql(`select p.key from AdCampaign c join AdProduct p on p.id=c.productId where c.externalId='110002';`) === "fence");
  await shot(page, "02-deck-read");

  // ── connect more ───────────────────────────────────────────────────────────
  const hv = await connect(page, { id: "act_222222222", product: "Traffic 2 · HVAC Estimator", pixel: "2222222222222222", ownKey: HVAC_KEY });
  check("HVAC with its own key: connected and read", /Connected — 1 campaign, 2 days/.test(hv), hv);
  await reload(page);
  const hvText = (await card(page, "222222222").textContent()) ?? "";
  check("…as HVAC's account, with its Pixel quiet (5 days)", /HVAC Estimator/.test(hvText) && /No events in 2 days/.test(hvText), hvText.slice(0, 300));
  check("…its key kept sealed", /Its own key \(kept sealed\)/.test(hvText) && !sql(`select tokenEnc from AdAccount where externalId='222222222';`).includes(HVAC_KEY) && sql(`select tokenEnc from AdAccount where externalId='222222222';`).startsWith("v1."));
  check("…and never on the page", !(await page.content()).includes(HVAC_KEY));
  const exp = await connect(page, { id: "333333333", product: "Traffic 4 · Roofing Estimator" });
  check("an expired key: saved, the first read failed, says reconnect", /first read failed/.test(exp) && /expired/i.test(exp), exp);
  const lim = await connect(page, { id: "444444444", product: "Traffic 3 · Fence Studio" });
  check("Meta asking us to wait: saved, says so", /slow down/.test(lim), lim);
  const twice = await connect(page, { id: "222222222", product: "Traffic 2 · HVAC Estimator", ownKey: HVAC_KEY });
  check("the same account twice is refused", /already connected/.test(twice), twice);
  const word = await connect(page, { id: "hvac", product: "Traffic 2 · HVAC Estimator" });
  check("a word for an id is refused", /ad account's ID/.test(word), word);
  await reload(page);
  check("the expired account reads 'Key expired — reconnect'", /Key expired — reconnect/.test((await card(page, "333333333").textContent()) ?? ""));
  check("the rate-limited one reads 'Meta asked us to wait'", /Meta asked us to wait/.test((await card(page, "444444444").textContent()) ?? ""));
  // A Pixel this key can't read.
  const c3 = card(page, "333333333");
  await c3.getByRole("button", { name: "Edit" }).click();
  await c3.locator("[data-edit-account]").getByLabel(/Pixel \/ dataset ID/).fill("3333333333333333");
  await c3.locator("[data-edit-account]").getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(2500);
  await reload(page);
  check("a Pixel the key can't read says so", /Can't be read/.test((await card(page, "333333333").textContent()) ?? "") && sql(`select pixelStatus from AdAccount where externalId='333333333';`) === "ERROR");
  check("…and saving the Pixel kept the account's state (still 'Key expired')", sql(`select status from AdAccount where externalId='333333333';`) === "RECONNECT" && /Key expired — reconnect/.test((await card(page, "333333333").textContent()) ?? ""));
  await shot(page, "03-connected");

  // ── history stays ──────────────────────────────────────────────────────────
  const rowsBefore = sql(`select count(*) || ':' || sum(spendCents) from AdDailyStat d join AdAccount a on a.id=d.accountId where a.externalId='111111111';`);
  if (FAIL_FILE) {
    writeFileSync(FAIL_FILE, "1");
    await pressFor(page, () => deck.locator("[data-read-now]").click(), async () => (await deck.locator(".ads-error").count()) > 0, 6);
    rmSync(FAIL_FILE, { force: true });
    await reload(page);
    const after = sql(`select count(*) || ':' || sum(spendCents) from AdDailyStat d join AdAccount a on a.id=d.accountId where a.externalId='111111111';`);
    check("a read that fails keeps every figure already saved", after === rowsBefore, { rowsBefore, after });
    check("…and shows the error on the card", /HTTP 500/.test((await deck.locator("[data-sync-error]").textContent().catch(() => "")) ?? ""));
    check("…logged as failed", sql(`select count(*) from AdSyncLog where ok=0 and error like '%HTTP 500%';`) >= "1");
  } else check("failing read (AD_WALK_FAIL_FILE not set)", false);

  const c4 = card(page, "444444444");
  await c4.getByRole("button", { name: "Pause reads" }).click();
  await page.waitForTimeout(1500);
  check("reads paused", sql(`select syncEnabled from AdAccount where externalId='444444444';`) === "0");
  const cron = await fetch(`${BASE}/api/cron/ad-accounts`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` } });
  const cj = (await cron.json().catch(() => ({}))) as { accounts?: number };
  check("the hourly job runs and skips the paused account (and the ones read in the last 45 min)", cron.ok && typeof cj.accounts === "number" && sql(`select count(*) from AdSyncLog l join AdAccount a on a.id=l.accountId where a.externalId='444444444' and l.trigger='cron';`) === "0", cj);
  const unauth = await fetch(`${BASE}/api/cron/ad-accounts`);
  check("…and refuses a caller without the cron key", unauth.status === 401);
  await reload(page);
  check("the first account has no Remove", (await deck.getByRole("button", { name: "Remove" }).count()) === 0);
  await c4.getByRole("button", { name: "Remove" }).click();
  await c4.getByRole("button", { name: "Yes, remove" }).click();
  await page.waitForTimeout(2000);
  await reload(page);
  check("an account with no figures removed after an in-page confirm", (await card(page, "444444444").count()) === 0);

  // ── a seventh product ────────────────────────────────────────────────────────
  await page.locator("[data-add-product]").click();
  const pf = page.locator("[data-product-form]");
  await pf.getByLabel("Name").fill("Siding Estimator");
  await pf.getByLabel("Short key").fill("siding");
  await pf.getByLabel("Landing words").fill("siding, siding-estimator");
  await pf.getByRole("button", { name: "Add product" }).click();
  await page.waitForTimeout(2000);
  await reload(page);
  check("a seventh product is Traffic 7, with no code change", /Traffic 7/.test((await page.locator('[data-product="siding"]').textContent()) ?? ""));
  await shot(page, "04-final");

  // ── the investors' figures ─────────────────────────────────────────────────
  const investorAfter = sql(`select key || ':' || length(cursor) || ':' || hex(substr(cursor, 1, 40)) || ':' || updatedAt from SyncState where key in ('adSpend','metaInsights','metaAdSpendStatus') order by key;`);
  check("the investors' saved figures are untouched", investorAfter === investorBefore, { investorBefore, investorAfter });

  // ── phone ──────────────────────────────────────────────────────────────────
  const phone = await open(browser, true);
  await reload(phone.page);
  const sideways = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("phone: no sideways scroll", sideways <= 1, sideways);
  await shot(phone.page, "05-phone");
  await phone.ctx.close();

  check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await ctx.close();
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
