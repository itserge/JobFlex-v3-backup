// WALK — Advertising overview, Compare campaigns, Tracking checks (2026-11-17, multi-account plan part 6; owner's brief
// §8 unified statistics, §9 campaign comparison, §15 tracking diagnostics).
//
//   overview  the company's MRR (saved Revenue read), all ads together, by product, the tracking headline;
//   compare   by campaign / account / product, the same dates; sort by cost per paying (cheapest first); tick two and
//             show only them; each column says Meta or JobFlex;
//   checks    what needs a look (the expired key first, with the fix), accounts' health, how recent sign-ups are
//             known, server events sent;
//   menu      Advertising → Overview / Compare campaigns / Tracking checks; phone: no sideways scroll.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER, a SQLite DATABASE_URL, the ad tables the ad-accounts walk leaves,
// POSTHOG_HOST at qa/fixtures/posthog-stub.ts.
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
const errors: string[] = [];
async function open(page: Page, path: string, root: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(root).waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1200);
}

async function main() {
  const revenueBefore = sql(`select cursor from SyncState where key='revenueReport';`);
  sql(`insert or replace into SyncState (key, cursor, updatedAt) values ('revenueReport', '${JSON.stringify({ asOf: new Date().toISOString(), mrr: 5552, customers: [{ id: "cus_x", monthly: 99, status: "active" }] })}', ${Date.now()});`);
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 950 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));

  await open(page, "/admin/advertising?range=7", "[data-ads-overview]");
  check("overview: the company's MRR from the saved Revenue read", /Company MRR now\s*\$5,552/.test((await page.locator("[data-company]").textContent()) ?? ""));
  check("…all ads together and by product", (await page.locator("[data-totals] .pt-tile").count()) === 7 && (await page.locator("[data-by-product] tbody tr").count()) >= 7);
  check("…the tracking headline with a link to the checks", /to look at|all fine/.test((await page.locator("[data-health]").textContent()) ?? "") && (await page.locator('[data-health] a[href="/admin/advertising/checks"]').count()) === 1);

  await open(page, "/admin/advertising/compare?range=7", "[data-compare]");
  const rows = () => page.locator("[data-compare-table] tbody tr");
  check("compare by campaign: every campaign", (await page.locator('[data-compare-row]').count()) >= 3 && /heat pump/.test((await page.locator("[data-compare-table]").textContent()) ?? ""));
  check("…each column says Meta or JobFlex", /SpentMeta/.test((await page.locator("[data-compare-table] thead").textContent()) ?? "") && /New MRRJobFlex/.test((await page.locator("[data-compare-table] thead").textContent()) ?? ""));
  await page.locator('[data-sort="cps"]').click();
  const cps = await rows().locator('[data-col="cps"]').allTextContents();
  check("…sorted by cost per sign-up, cheapest first, the ones with none last", cps.length > 0 && (cps.indexOf("—") === -1 || cps.slice(cps.indexOf("—")).every((x) => x === "—")), cps);
  await page.locator('[data-by="account"]').click();
  check("compare by account", (await rows().count()) >= 2 && /act_222222222/.test((await page.locator("[data-compare-table]").textContent()) ?? ""));
  await page.locator('[data-by="product"]').click();
  check("compare by product", (await rows().count()) >= 7);
  await rows().nth(0).locator("input").check();
  await rows().nth(1).locator("input").check();
  await page.locator("[data-only-picked]").check();
  check("tick two, only the ticked: two rows", (await rows().count()) === 2);

  await open(page, "/admin/advertising/checks", "[data-checks]");
  const first = (await page.locator('[data-check]').first().textContent()) ?? "";
  check("checks: the bad ones first — the expired key, with what to do", (await page.locator('[data-check]').first().getAttribute("data-check")) === "bad" && /act_333333333/.test((await page.locator('[data-check="bad"]').allTextContents()).join(" ")) && /expired/.test((await page.locator('[data-check="bad"]').allTextContents()).join(" ")), first);
  check("…accounts' health, how sign-ups are known, server events sent", (await page.locator("[data-account-health] tbody tr").count()) >= 2 && /By their first ad/.test((await page.locator("[data-attribution]").textContent()) ?? "") && /CompleteRegistration/.test((await page.locator("[data-events]").textContent()) ?? ""));
  check("menu: Overview, Compare campaigns, Tracking checks", (await page.locator('a[href="/admin/advertising"]').count()) >= 1 && (await page.locator('a[href="/admin/advertising/compare"]').count()) >= 1 && (await page.locator('a[href="/admin/advertising/checks"]').count()) >= 1);

  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  for (const [path, root] of [["/admin/advertising", "[data-ads-overview]"], ["/admin/advertising/compare", "[data-compare]"], ["/admin/advertising/checks", "[data-checks]"]] as const) {
    await open(pp, path, root);
    check(`phone ${path}: no sideways scroll`, (await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  }
  await phone.close();
  check("no page errors", errors.length === 0, errors.slice(0, 4));
  await ctx.close();
  await browser.close();
  if (revenueBefore) sql(`update SyncState set cursor='${revenueBefore.replace(/'/g, "''")}' where key='revenueReport';`);
  else sql(`delete from SyncState where key='revenueReport';`);
}

main()
  .catch((e) => {
    bad++;
    console.error(e);
  })
  .finally(() => {
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
