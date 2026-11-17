// WALK — the ads map (2026-11-17, multi-account plan part 5; owner's brief §7 "ALL TRAFFIC — UNIFIED ADVERTISING MAP").
//
//   meta       every account's campaigns on one map: CA Deck's colour, WA led by HVAC (two accounts in one state);
//              a click on WA lists both products and the campaigns there; Ontario and Meta's "Unknown" listed under
//              the map, never dropped;
//   filters    a product off → WA turns Deck's; an account off → its states empty; a campaign unticked → off the
//              map; the campaign list has every campaign, the one with no geography marked so;
//   layers     website visitors (WA 40 HVAC; Canada listed off the map); customers (a company in WA);
//   phone      no sideways scroll; no page errors.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER, a SQLite DATABASE_URL, the ad tables the ad-accounts walk leaves and
// the geography qa/tests/logic/ads-map.check.ts reads, POSTHOG_HOST at qa/fixtures/posthog-stub.ts.
import { execFileSync } from "node:child_process";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const BASE = baseUrl();
const dbFile = (process.env.DATABASE_URL || "").replace(/^file:/, "");
if (!dbFile || dbFile === process.env.DATABASE_URL) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const ORG = `map_walk_${Date.now()}`;
const DECK = "#B5651D";
const HVAC = "#2D6CDF";
const errors: string[] = [];

const stateOf = (page: Page, st: string) => page.locator(`[data-map] path[data-state="${st}"]`);
const value = async (page: Page, st: string) => Number(await stateOf(page, st).getAttribute("data-value"));
const fill = async (page: Page, st: string) => ((await stateOf(page, st).getAttribute("fill")) ?? "").toUpperCase();

async function main() {
  const now = String(Date.now());
  sql(`insert into Organization (id, name, slug, createdAt, updatedAt, address) values ('${ORG}', 'Map Walk HVAC Co', '${ORG}', ${now}, ${now}, '5 Bay St, Tacoma, WA 98402');`);
  sql(`insert into Acquisition (id, organizationId, source, productKey, campaignExternalId, registeredAt, createdAt) values ('acq_${ORG}', '${ORG}', 'first-touch', 'hvac', '220001', ${now}, ${now});`);
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await page.goto(`${BASE}/admin/advertising/map?range=7`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("[data-map] svg").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);

  check("the map draws the states", (await page.locator("[data-map] path[data-state]").count()) >= 50);
  check("Meta delivery: CA in Deck's colour", (await value(page, "CA")) === 18000 && (await fill(page, "CA")) === DECK, { v: await value(page, "CA"), f: await fill(page, "CA") });
  check("…WA holds both accounts' campaigns and HVAC leads it", (await value(page, "WA")) === 7500 + 8000 && (await fill(page, "WA")) === HVAC, { v: await value(page, "WA"), f: await fill(page, "WA") });
  await stateOf(page, "WA").click();
  const panel = (await page.locator("[data-state-panel]").textContent()) ?? "";
  check("a click on WA: both products and the campaigns there", /Washington/.test(panel) && /HVAC Estimator/.test(panel) && /Deck Studio/.test(panel) && /heat pump/.test(panel) && /3D to permit/.test(panel), panel.slice(0, 300));
  check("Ontario and Meta's Unknown listed under the map", /Ontario/.test(panel) && /Unknown/.test(panel));
  check("every campaign in the list; the one with no geography says so", (await page.locator("[data-campaign-row]").count()) >= 3 && (await page.locator('[data-campaign-row="110002"] [data-no-geo]').count()) === 1);

  await page.locator('[data-product-chip="hvac"]').click();
  await page.waitForTimeout(400);
  check("HVAC off: WA is Deck's", (await value(page, "WA")) === 7500 && (await fill(page, "WA")) === DECK);
  await page.locator('[data-product-chip="hvac"]').click();
  await page.locator('[data-account-chip="111111111"]').click();
  await page.waitForTimeout(400);
  check("the Deck account off: CA empty, WA HVAC's alone", (await value(page, "CA")) === 0 && (await value(page, "WA")) === 8000);
  await page.locator('[data-account-chip="111111111"]').click();
  await page.locator('[data-campaign-row="110001"] input[type="checkbox"]').uncheck();
  await page.waitForTimeout(400);
  check("Deck's campaign unticked: off the map, HVAC's still on", (await value(page, "CA")) === 0 && (await value(page, "WA")) === 8000);
  await page.getByRole("button", { name: "Show every campaign" }).click();

  await page.locator('[data-layer="visitors"]').click();
  await page.waitForTimeout(800);
  const off = (await page.locator("[data-off-map] + ul").textContent().catch(() => "")) ?? "";
  check("website visitors: WA 40 (HVAC), Canada listed off the map", (await value(page, "WA")) === 40 && (await fill(page, "WA")) === HVAC && /CA\s*7/.test(off), { wa: await value(page, "WA"), fill: await fill(page, "WA"), off });
  check("…the layer says what it is", /GeoIP/.test((await page.locator("[data-layer-note]").textContent()) ?? ""));
  await page.locator('[data-layer="customers"]').click();
  await page.waitForTimeout(400);
  check("customers: the company in WA, HVAC's", (await value(page, "WA")) >= 1 && (await fill(page, "WA")) === HVAC);
  check("the menu: Advertising → Ads map", (await page.locator('a[href="/admin/advertising/map"]').count()) >= 1);

  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  await pp.goto(`${BASE}/admin/advertising/map`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await pp.locator("[data-map] svg").waitFor({ timeout: 120_000 });
  check("phone: no sideways scroll", (await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  await phone.close();
  check("no page errors", errors.length === 0, errors.slice(0, 4));
  await ctx.close();
  await browser.close();
}

main()
  .catch((e) => {
    bad++;
    console.error(e);
  })
  .finally(() => {
    try { sql(`delete from Acquisition where organizationId='${ORG}';`); sql(`delete from Organization where id='${ORG}';`); } catch { /* the stand only */ }
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
