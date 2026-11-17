// WALK — one Pixel per browser (2026-11-17, multi-account plan part 3; owner's brief §3: "each product landing page
// must initialize the appropriate Pixel … avoid firing unrelated product Pixels automatically").
//
//   pick      a plain visit → the Deck Pixel, no map fetched; an HVAC ad link (Meta's campaign id) → HVAC's Pixel only;
//             then a Deck ad and /pricing → still HVAC's (the first ad decides); a Roof link → Roof's; Fence (no
//             account yet) → the Deck Pixel; exactly one init and one PageView on every page;
//   map       api/pixel-map: words and campaigns to Pixels, cached a minute, no key or figure in it;
//   admin     each card says Server events On/Off; Edit turns them on for the Deck account.
// Meta's script is stubbed (nothing reaches Meta): the calls stay in fbq.queue, where the walk reads them.
//
// Wants on the stand: META_PIXEL_STAND=1 (the layout loads the Pixel), QA_BASE_URL, QA_PASS_OWNER, a SQLite
// DATABASE_URL, the ad tables the ad-accounts walk leaves (act_222222222 HVAC Pixel 2222222222222222 with campaign
// 220001; act_333333333 Roofing Pixel 3333333333333333; no Fence account).
import { execFileSync } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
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
const DECK = "1086396204114658";
const HVAC = "2222222222222222";
const ROOF = "3333333333333333";
const dbFile = (process.env.DATABASE_URL || "").replace(/^file:/, "");
const sql = (q: string) => execFileSync("sqlite3", [dbFile, q], { encoding: "utf8" }).trim();
const HVAC_AD = "/?tool=hvac&utm_source=fb&utm_medium=paid&utm_campaign=HVAC&jf_c=220001&jf_as=330001&jf_ad=440001";
const DECK_AD = "/?tool=deck&utm_source=ig&utm_medium=paid&utm_campaign=Deck";

const errors: string[] = [];
async function fresh(browser: Browser, signedIn = false): Promise<{ ctx: BrowserContext; page: Page; mapFetches: () => number }> {
  const ctx = await browser.newContext({ ...(signedIn ? { storageState: authFile("owner") } : {}), viewport: { width: 1280, height: 860 } });
  await ctx.route("https://connect.facebook.net/**", (r) => r.fulfill({ status: 200, contentType: "application/javascript", body: "/* Meta's script, stubbed by the walk */" }));
  await ctx.route("https://www.facebook.com/tr**", (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  let n = 0;
  page.on("request", (r) => { if (r.url().includes("/api/pixel-map")) n++; });
  return { ctx, page, mapFetches: () => n };
}
/** The Pixel calls the page made (Meta's queue). */
async function calls(page: Page, path: string): Promise<string[][]> {
  await page.goto(`${BASE}${path}`, { waitUntil: "load", timeout: 180_000 });
  await page.waitForFunction(() => !!(window as unknown as { __jfPixel?: string }).__jfPixel, null, { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  return page.evaluate(() => {
    const q = (window as unknown as { fbq?: { queue?: unknown[] } }).fbq?.queue ?? [];
    return q.map((a) => Array.from(a as ArrayLike<unknown>).map((x) => (typeof x === "string" ? x : JSON.stringify(x))));
  });
}
const inits = (c: string[][]) => c.filter((x) => x[0] === "init").map((x) => x[1]);
const pageViews = (c: string[][]) => c.filter((x) => x[0] === "track" && x[1] === "PageView").length;

async function main() {
  const browser = await chromium.launch();

  const a = await fresh(browser);
  const plain = await calls(a.page, "/");
  check("a plain visit: the Deck Pixel, one init, one PageView", JSON.stringify(inits(plain)) === JSON.stringify([DECK]) && pageViews(plain) === 1, plain);
  check("…and no map fetched (nothing to pick)", a.mapFetches() === 0, a.mapFetches());
  await a.ctx.close();

  const b = await fresh(browser);
  const hv = await calls(b.page, HVAC_AD);
  check("an HVAC ad link: HVAC's Pixel only", JSON.stringify(inits(hv)) === JSON.stringify([HVAC]) && pageViews(hv) === 1, hv);
  const later = await calls(b.page, DECK_AD);
  check("then a Deck ad: still HVAC's (the first ad decides)", JSON.stringify(inits(later)) === JSON.stringify([HVAC]), later);
  const pricing = await calls(b.page, "/pricing");
  check("…and on /pricing", JSON.stringify(inits(pricing)) === JSON.stringify([HVAC]), pricing);
  await b.ctx.close();

  const c = await fresh(browser);
  const rf = await calls(c.page, "/?tool=roofing");
  check("a Roof landing link: Roofing's Pixel", JSON.stringify(inits(rf)) === JSON.stringify([ROOF]), rf);
  await c.ctx.close();

  const d = await fresh(browser);
  const fe = await calls(d.page, "/?tool=fence");
  check("Fence, with no account of its own yet: the Deck Pixel", JSON.stringify(inits(fe)) === JSON.stringify([DECK]), fe);
  await d.ctx.close();

  // The map.
  const res = await fetch(`${BASE}/api/pixel-map`);
  const map = (await res.json().catch(() => ({}))) as { d?: string; w?: Record<string, string>; c?: Record<string, string> };
  check("api/pixel-map: default, words and campaigns", map.d === DECK && map.w?.hvac === HVAC && map.w?.roofing === ROOF && map.c?.["220001"] === HVAC && !map.w?.fence, map);
  check("…cached a minute, nothing secret in it", /s-maxage=60/.test(res.headers.get("cache-control") ?? "") && !/key|token|spend/i.test(JSON.stringify(map)));

  // Admin: the server-events switch.
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const e = await fresh(browser, true);
  await e.page.goto(`${BASE}/admin/advertising/accounts`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await e.page.locator("[data-admin-ad-accounts]").waitFor({ timeout: 60_000 });
  await e.page.waitForTimeout(1500);
  sql(`update AdAccount set capiEnabled=0 where externalId='111111111';`);
  await e.page.reload({ waitUntil: "domcontentloaded" });
  await e.page.locator("[data-admin-ad-accounts]").waitFor({ timeout: 60_000 });
  await e.page.waitForTimeout(1500);
  const deck = e.page.locator('[data-account="111111111"]');
  check("each card says whether server events are on", (await e.page.locator("[data-capi]").count()) >= 2 && /Server events\s*Off/.test((await deck.locator("[data-capi]").textContent()) ?? ""));
  await deck.getByRole("button", { name: "Edit" }).click();
  await deck.locator("[data-capi-toggle] input").check();
  await deck.locator("[data-edit-account]").getByRole("button", { name: "Save" }).click();
  await e.page.waitForTimeout(2500);
  check("Edit turns them on for the Deck account", sql(`select capiEnabled from AdAccount where externalId='111111111';`) === "1");
  sql(`update AdAccount set capiEnabled=0 where externalId='111111111';`);
  await e.ctx.close();

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
