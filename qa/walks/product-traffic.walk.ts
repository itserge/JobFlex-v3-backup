// WALK — Traffic by product (2026-11-17, multi-account plan part 4; owner's brief §6: "All Traffic, Traffic 1 — Deck
// Studio, Traffic 2 — HVAC …").
//
//   overview  /admin/traffic/products: every product side by side and together, the ranges, a row per product plus
//             "No product's ad", each linking to its page;
//   product   /admin/traffic/products/hvac: its Meta account, Meta's tiles and JobFlex's (each says which), HVAC's
//             visitors (40, from the PostHog stand-in), the day-by-day table, every campaign (Fence: the archived one),
//             the states, and the companies it first brought — with what they use now;
//   correct   "Correct source" on a company: a reason is needed; saved → it moves to Fence's page, the change logged;
//   links     the Traffic page's own row of product links; the menu's Advertising → Traffic by product;
//   phone     no sideways scroll.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER, a SQLite DATABASE_URL, the ad tables the ad-accounts walk leaves,
// POSTHOG_HOST at qa/fixtures/posthog-stub.ts. Makes one company of its own and deletes it after.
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
const ORG = `pt_walk_${Date.now()}`;
const errors: string[] = [];

async function open(page: Page, path: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(".jf-ads, [data-traffic-product-links]").first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1200);
}

async function main() {
  const now = String(Date.now()); // the stand's SQLite keeps Prisma's dates as epoch milliseconds
  sql(`insert into Organization (id, name, slug, createdAt, updatedAt, address) values ('${ORG}', 'Walk HVAC Roofing Co', '${ORG}', ${now}, ${now}, '9 Elm St, Spokane, WA 99201');`);
  sql(`insert into Acquisition (id, organizationId, source, productKey, campaignExternalId, utmCampaign, platform, registeredAt, createdAt) values ('acq_${ORG}', '${ORG}', 'first-touch', 'hvac', '220001', 'HVAC — heat pump load calc', 'facebook', ${now}, ${now});`);
  sql(`insert into PageView (id, organizationId, route, at) values ('pv1_${ORG}', '${ORG}', '/dashboard/roof-estimator', ${now}), ('pv2_${ORG}', '${ORG}', '/dashboard/roof-estimator', ${now});`);

  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));

  // ── overview ──
  await open(page, "/admin/traffic/products?range=7");
  const rows = await page.locator("[data-product-table] tbody tr").evaluateAll((trs) => trs.map((t) => t.getAttribute("data-row")));
  check("overview: a row per product, Traffic order, plus no product's ad", rows.slice(0, 6).join() === "deck,hvac,fence,roof,landscaping,remodeler" && rows.at(-1) === "none", rows);
  check("…tiles for all products together, each saying Meta or JobFlex", (await page.locator("[data-meta-tiles] .pt-tile").count()) === 6 && (await page.locator("[data-jobflex-tiles] .pt-tile").count()) === 7 && /Meta/.test((await page.locator("[data-meta-tiles]").textContent()) ?? "") && /JobFlex/.test((await page.locator("[data-jobflex-tiles]").textContent()) ?? ""));
  check("…the 7-day range marked", (await page.locator('.pt-range[aria-current="true"]').textContent())?.trim() === "7 days");
  check("…tabs: All traffic, By product, Traffic 1…", (await page.locator(".pt-tab").count()) >= 8 && /Traffic 2 · HVAC Estimator/.test((await page.locator(".pt-tabs").textContent()) ?? ""));

  // ── HVAC ──
  await page.locator('[data-row="hvac"] a').click();
  await page.waitForURL(/\/admin\/traffic\/products\/hvac\?range=7/, { timeout: 60_000 });
  await page.locator("[data-product-dashboard='hvac']").waitFor({ timeout: 60_000 });
  const hv = page.locator("[data-product-dashboard='hvac']");
  check("HVAC: Traffic 2, its Meta account and Pixel", /Traffic 2/.test((await hv.locator(".kicker").textContent()) ?? "") && /act_222222222/.test((await hv.locator("[data-accounts-strip]").textContent()) ?? "") && /2222222222222222/.test((await hv.locator("[data-accounts-strip]").textContent()) ?? ""));
  const jf = (await hv.locator("[data-jobflex-tiles]").textContent()) ?? "";
  check("…its visitors (40, all from ads)", /Website visitors\s*40/.test(jf) && /40 from ads/.test(jf), jf.slice(0, 200));
  check("…Meta's spend", /\$\d/.test((await hv.locator("[data-meta-tiles]").textContent()) ?? ""));
  check("…the day-by-day table", (await hv.locator("[data-days] tbody tr").count()) >= 1);
  // The Traffic page's own live panel and map, narrowed to HVAC (the PostHog stand-in's 4th visitor: ?tool=hvac + jf_c).
  await hv.locator("[data-product-live] section[aria-label='Live now']").waitFor({ timeout: 30_000 }).catch(() => undefined);
  const liveHv = (await hv.locator("[data-product-live]").textContent()) ?? "";
  check("…the live panel with its map, HVAC's visitor only (Seattle), whole-site tiles marked", /Live now/.test(liveHv) && /1 visitor on the map/.test(liveHv) && /Seattle/.test(liveHv) && !/Dallas|Phoenix|Tampa/.test(liveHv) && /Whole site/.test(liveHv), liveHv.slice(0, 400));
  check("…the map itself is drawn", (await hv.locator("[data-product-live] svg").count()) >= 1);
  check("…its campaign", /220001/.test((await hv.locator("[data-campaigns-all]").textContent()) ?? ""));
  check("…WA in its states", /WA/.test((await hv.locator("[data-states]").textContent()) ?? ""));
  const row = hv.locator(`[data-customer="${ORG}"]`);
  check("…the company it first brought, with what it uses now (Roofing)", (await row.count()) === 1 && /Roofing/.test((await row.textContent()) ?? "") && /First ad/.test((await row.textContent()) ?? ""));

  // ── correct ──
  await row.getByRole("button", { name: "Correct source" }).click();
  const form = row.locator("[data-correct-form]");
  await form.locator("select").selectOption({ label: "Fence Studio" });
  await form.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(2000);
  check("a correction without a reason is refused", (await form.count()) === 1 && /Say why/.test((await form.textContent()) ?? ""));
  await form.getByLabel("Why").fill("The ad ran in the Fence account by mistake");
  await form.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(3000);
  check("…with a reason: saved and logged (who, before, after, why)", sql(`select productKey from Acquisition where organizationId='${ORG}';`) === "fence" && sql(`select field || '|' || coalesce(before,'') || '|' || coalesce(after,'') || '|' || reason from AcquisitionCorrection where acquisitionId='acq_${ORG}';`) === "productKey|hvac|fence|The ad ran in the Fence account by mistake");
  await open(page, "/admin/traffic/products/fence?range=7");
  const moved = page.locator(`[data-customer="${ORG}"]`);
  check("…now on Fence's page, marked corrected", (await moved.count()) === 1 && /corrected by an admin/.test((await moved.textContent()) ?? ""));
  check("Fence lists its archived campaign", /Archived/.test((await page.locator("[data-campaigns-all]").textContent()) ?? ""));
  await open(page, "/admin/traffic/products/deck?range=7");
  await page.locator("[data-product-live] section[aria-label='Live now']").waitFor({ timeout: 30_000 }).catch(() => undefined);
  const liveDeck = (await page.locator("[data-product-live]").textContent()) ?? "";
  check("Deck's live panel: not HVAC's visitor", /Live now/.test(liveDeck) && !/Seattle/.test(liveDeck), liveDeck.slice(0, 300));

  // ── links ──
  await open(page, "/admin/traffic");
  check("the Traffic page: its own row of product links, the page itself as before", (await page.locator("[data-traffic-product-links] a").count()) >= 7 && (await page.locator("h1").filter({ hasText: "Traffic" }).count()) >= 1);
  check("the menu: Advertising → Traffic by product", (await page.locator('a[href="/admin/traffic/products"]').count()) >= 1);

  // ── phone ──
  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  await open(pp, "/admin/traffic/products/hvac");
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
    try { sql(`delete from Organization where id='${ORG}';`); sql(`delete from AcquisitionCorrection where acquisitionId='acq_${ORG}';`); sql(`delete from Acquisition where organizationId='${ORG}';`); sql(`delete from PageView where organizationId='${ORG}';`); } catch { /* the stand only */ }
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
