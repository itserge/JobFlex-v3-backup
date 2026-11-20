// Lawn estimator — gravel, pressure washing, the roof (2026-11-20 — owner: "if something needs to be regraveled or add
// gravel, like driveways or something else, that you can measure and this is where the gravel will be, and also
// pressure washing driveways. And pressure washing the roofs. And roof treatment … make sure everything works. Make it
// smart").
//   desk  /dashboard/lawn-estimator: the plate carries three more pencils (Gravel, Wash, Roof) and still fits the map;
//         R, W and T pick them; with the Roof pencil in hand the map offers the house the photo sees — "Use it" puts
//         the roof on the job with no drawing; a roof alone is a one-time job (no regular service without grass): the
//         roof wash is ticked, the moss treatment offered; steeper, mossier and taller each cost more and the roof's
//         size grows with its slope; the Wash pencil offers the driveway, a wash area drawn by hand prices by the
//         square foot; the Gravel pencil draws where the gravel goes — its box gives the cubic yards and the tons, a
//         deeper layer costs more; the offer goes once that kind is on the map; "Make it, don't send" makes ONE
//         estimate named for the work, with a line for each; grass drawn → a regular service: gravel and the roof
//         wash are billed apart, the pressure wash rides in the month; Spanish names the three; Save and reopen keeps
//         every area and the gravel's depth.
//         THE QUICK ESTIMATE (no map): three more rows — a driveway to gravel, paving to wash, a roof — tapped sizes
//         price them with no grass at all.
//   phone at 390 wide the plate is two rows of six (eleven tools since the eraser, 2026-11-20), every tool 44 px or more.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin there), LAWN_ADDRESS (a real address
// with a house and a driveway; the county, USDA and USGS reads are public), QA_WALK_SHOTS for pictures. The map is
// the USDA photo surface on the stand (its Google key is a placeholder); LAWN_MAP=google walks Google's own map,
// keyless, as lawn-pencil.walk does.
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, hasAuth, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 120_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const ADDRESS = process.env.LAWN_ADDRESS || "";
const WIDTH = Number(process.env.WALK_WIDTH || 1440);
const shot = async (page: Page, name: string, fullPage = false) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${WIDTH}-${name}.png`), fullPage });
};
const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|Google Maps JavaScript API|InvalidKey|gm_authFailure|maps\.googleapis/i;

async function main() {
  if (!ADDRESS) throw new Error("LAWN_ADDRESS is not set");
  const browser = await chromium.launch();
  if (!hasAuth("owner")) {
    const r = await signInRole(browser, "owner");
    if (!r.ok) throw new Error(`sign-in: ${r.note}`);
  }
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: WIDTH, height: 1000 }, locale: "en-US" });
  if (process.env.LAWN_MAP === "google")
    await ctx.route(/maps\.googleapis\.com/, (route) => {
      const u = new URL(route.request().url());
      if (!u.searchParams.has("key")) return route.continue();
      u.searchParams.delete("key");
      return route.continue({ url: u.toString() });
    });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  const num = (t: string | null) => Number((t ?? "").replace(/[^0-9.]/g, "") || 0);
  const money = async (sel: string) => num(await page.locator(sel).first().textContent());
  const priceOf = async (id: string) => num(await page.locator(`[data-lawn-service="${id}"] [data-lawn-price]`).inputValue());
  const isOn = async (id: string) => (await page.locator(`[data-lawn-service="${id}"]`).getAttribute("data-lawn-service-on")) === "1";
  const settle = () => page.waitForTimeout(550);
  const kinds = async (k: string) => page.locator(`[data-lawn-area-kind="${k}"]`).count();

  // 1. The yard.
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
  await page.locator("[data-lawn-start]").waitFor({ timeout: 60_000 });
  await page.locator("[data-lawn-lang-en]").click().catch(() => {});
  check("the start names the new work", /gravel/i.test((await page.locator("[data-lawn-start]").textContent()) ?? "") && /roof/i.test((await page.locator("[data-lawn-start]").textContent()) ?? ""));
  await page.locator("[data-lawn-address]").fill(ADDRESS);
  for (let i = 0; i < 20 && !(await page.locator("[data-lawn-reading], [data-lawn-site]").count()); i++) {
    await page.locator("[data-lawn-measure]").click();
    await page.waitForTimeout(750);
  }
  try {
    await page.locator("[data-lawn-site]").waitFor({ timeout: 180_000 });
  } catch (e) {
    await shot(page, "w00-failed");
    console.log("console errors:\n  " + consoleErrors.slice(0, 12).join("\n  "));
    throw e;
  }
  const stage = page.locator("[data-lawn-draw-map] [data-pencil]");
  await stage.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await stage.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);

  // 2. The plate: ten tools, inside the map.
  const tools = await page.locator("[data-lawn-plate] [data-lawn-tool]").evaluateAll((els) => els.map((e) => e.getAttribute("data-lawn-tool")));
  check("the plate carries Gravel, Wash and Roof after the yard's own pencils, then the eraser", tools.join() === "hand,lawn,bed,cut,clear,gravel,wash,roof,erase", tools.join());
  const fits = await page.evaluate(() => {
    const plate = document.querySelector("[data-lawn-plate]")!.getBoundingClientRect();
    const map = document.querySelector("[data-lawn-draw-map]")!.getBoundingClientRect();
    // Layout px (the Blueprint shell zooms the page; a tool's row is 44 px before that, 42 once Chrome snaps it).
    const btns = [...document.querySelectorAll<HTMLElement>("[data-lawn-plate] button")].map((b) => ({ height: b.offsetHeight }));
    return { inside: plate.bottom <= map.bottom + 1 && plate.top >= map.top - 1, low: Math.round(map.bottom - plate.bottom), small: btns.filter((r) => r.height < 41).length, undo: !!document.querySelector("[data-lawn-plate] [data-lawn-undo]"), full: !!document.querySelector("[data-lawn-plate] [data-lawn-full]") };
  });
  check("… and still fits inside the map, with Undo and Full screen on it", fits.inside && fits.undo && fits.full && fits.small === 0, fits);
  await shot(page, "w01-plate");

  // 3. The keys.
  await page.keyboard.press("r");
  const kR = await stage.getAttribute("data-pencil");
  await page.keyboard.press("w");
  const kW = await stage.getAttribute("data-pencil");
  await page.keyboard.press("t");
  const kT = await stage.getAttribute("data-pencil");
  check("R, W and T pick the Gravel, Wash and Roof pencils", kR === "gravel" && kW === "wash" && kT === "roof", { kR, kW, kT });
  check("the sentence over the map says what the Roof pencil does", /roof/i.test((await page.locator("[data-lawn-hint]").textContent()) ?? ""));

  // 4. The roof, with no drawing: what the photo sees.
  const offerRoof = page.locator('[data-lawn-offer="roof"]');
  const sees = (await offerRoof.count()) === 1;
  // Whether the photo reads a house on this lot is the address's own (a wooded or commercial lot may read none).
  check(sees ? "with the Roof pencil in hand the map offers the house the photo sees" : "no house read on this lot: nothing is offered, the Roof pencil just draws", sees || (await page.locator("[data-lawn-offer]").count()) === 0, sees ? ((await offerRoof.textContent()) ?? "").slice(0, 90) : "");
  const box = (await stage.boundingBox())!;
  const ell = (cx: number, cy: number, rx: number, ry: number) => {
    const n = Math.round((2 * Math.PI * Math.max(rx, ry) * 0.9) / 5);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = (i / n) * 2 * Math.PI * 0.9 - Math.PI / 2;
      return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
    });
  };
  const draw = async (cx: number, cy: number, rx: number, ry: number) => {
    const pts = ell(cx, cy, rx, ry);
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.click(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y);
    const end = pts[pts.length - 1];
    await page.mouse.dblclick(end.x, end.y);
    await page.waitForTimeout(900);
  };
  await shot(page, "w02-roof-offer");
  if (sees) {
    const said = num(((await offerRoof.textContent()) ?? "").match(/([\d,]+)\s*sq ft/)?.[1] ?? "");
    await page.locator("[data-lawn-offer-use]").click();
    await settle();
    check("Use it: the roof is on the map and in the areas, no drawing", (await kinds("roof")) >= 1 && said > 0, { areas: await kinds("roof"), said });
    check("the pencil is put down and the map says what it took", (await stage.getAttribute("data-pencil")) === "none" && /from the photo/i.test((await page.locator("[data-lawn-note]").textContent()) ?? ""));
  } else {
    await draw(box.x + box.width * 0.5, box.y + box.height * 0.5, box.width * 0.06, box.height * 0.08);
    await settle();
    check("a roof drawn by hand is on the map", (await kinds("roof")) === 1);
  }
  check("the offer goes once a roof is on the map", (await page.locator("[data-lawn-offer]").count()) === 0);
  // A roof big enough to price over the minimums whatever this address has: one more, drawn by hand.
  if ((await stage.getAttribute("data-pencil")) !== "roof") await page.locator('[data-lawn-tool="roof"]').click();
  check("with a roof on the map the Roof pencil offers nothing more — it draws", (await stage.getAttribute("data-pencil")) === "roof" && (await page.locator("[data-lawn-offer]").count()) === 0);
  await draw(box.x + box.width * 0.56, box.y + box.height * 0.42, box.width * 0.16, box.height * 0.2);
  await settle();
  check("a roof drawn by hand joins it", (await kinds("roof")) >= (sees ? 2 : 1) && /of roof/.test((await page.locator("[data-lawn-note]").textContent()) ?? ""), await kinds("roof"));
  await page.locator('[data-lawn-tool="hand"]').click();
  const roofTally = await money("[data-lawn-tally-roof]");
  check("the tally counts the roof", roofTally > 0, roofTally);
  check("a roof alone is a one-time job: no regular service without grass", (await page.locator('[data-lawn-job="plan"]').isDisabled()) && (await page.locator("[data-lawn-cta]").getAttribute("data-lawn-cta-job")) === "once");
  check("the roof wash is ticked, the moss treatment offered beside it", (await isOn("roofWash")) && (await page.locator('[data-lawn-service="roofTreat"]').count()) === 1 && !(await isOn("roofTreat")));
  const wash0 = await priceOf("roofWash");
  const treat0 = await priceOf("roofTreat");
  check("both carry a price, the treatment the smaller", wash0 > 0 && treat0 > 0 && treat0 < wash0, { wash0, treat0 });
  check("the one-time total is the roof wash", (await money("[data-lawn-once-total]")) === wash0);
  const roofBox = page.locator("[data-lawn-roof]");
  check("the roof's box asks how steep and how much moss", (await roofBox.count()) === 1 && (await page.locator("[data-lawn-roof-pitch]").count()) === 3 && (await page.locator("[data-lawn-roof-moss]").count()) === 2);
  const size0 = Number(await roofBox.getAttribute("data-lawn-roof-sqft"));
  check("the tally's roof is the box's roof", size0 === roofTally, { size0, roofTally });
  await shot(page, "w03-roof");
  await page.locator('[data-lawn-roof-pitch="steep"]').click();
  await settle();
  const size1 = Number(await roofBox.getAttribute("data-lawn-roof-sqft"));
  const wash1 = await priceOf("roofWash");
  check("a steep roof is bigger and costs more to wash and to treat", size1 > size0 && wash1 > wash0 && (await priceOf("roofTreat")) > treat0, { size0, size1, wash0, wash1 });
  await page.locator('[data-lawn-roof-moss="heavy"]').click();
  await settle();
  const wash2 = await priceOf("roofWash");
  check("a lot of moss costs more to wash", wash2 > wash1, { wash1, wash2 });
  await page.locator('[data-lawn-roof-stories="2"]').click();
  await settle();
  const wash3 = await priceOf("roofWash");
  check("a second story costs more", wash3 > wash2, { wash2, wash3 });
  await page.locator('[data-lawn-roof-pitch="medium"]').click();
  await page.locator('[data-lawn-roof-moss="light"]').click();
  await page.locator('[data-lawn-roof-stories="1"]').click();
  await settle();
  check("back to a plain roof: the first price again", (await priceOf("roofWash")) === wash0, { wash0 });
  await page.locator('[data-lawn-service="roofTreat"] input[type=checkbox]').check();
  await settle();
  check("the treatment ticked joins the total", (await money("[data-lawn-once-total]")) === wash0 + treat0);
  const m = await page.locator('[data-lawn-service="roofWash"]').textContent();
  check("the roof wash is held against the market", /market/i.test(m ?? ""), (m ?? "").slice(-80));

  // 5. A pressure wash: the driveway offered, then an area by hand.
  await page.locator('[data-lawn-tool="wash"]').click();
  check("the Wash pencil is in hand", (await stage.getAttribute("data-pencil")) === "wash");
  const offerWash = page.locator('[data-lawn-offer="wash"]');
  const seesDrive = (await offerWash.count()) === 1;
  if (seesDrive) {
    await shot(page, "w04-wash-offer");
    await page.locator("[data-lawn-offer-use]").click();
    await settle();
    check("Use it: the driveway and paving the photo sees are areas to wash", (await kinds("wash")) >= 1, await kinds("wash"));
  } else {
    await draw(box.x + box.width * 0.4, box.y + box.height * 0.62, box.width * 0.05, box.height * 0.07);
    await settle();
    check("no paving read here: a wash area drawn by hand", (await kinds("wash")) === 1);
  }
  const washSq = await money("[data-lawn-tally-wash]");
  const washPrice = await priceOf("pressureWash");
  check("pressure washing is on the job, ticked, priced by its square feet", (await isOn("pressureWash")) && washSq > 0 && washPrice >= Math.min(115, washSq * 0.3) && washPrice <= Math.max(115, washSq * 0.6), { washSq, washPrice });
  check("it joins the one-time total", (await money("[data-lawn-once-total]")) === wash0 + treat0 + washPrice);

  // 6. Gravel: drawn where it goes.
  await page.locator('[data-lawn-tool="gravel"]').click();
  check("the Gravel pencil is in hand", (await stage.getAttribute("data-pencil")) === "gravel");
  const offerGravel = (await page.locator('[data-lawn-offer="gravel"]').count()) === 1;
  check("the driveway is offered for gravel too, when the photo sees one", offerGravel === seesDrive, { offerGravel, seesDrive });
  await draw(box.x + box.width * 0.36, box.y + box.height * 0.74, box.width * 0.07, box.height * 0.08);
  await settle();
  check("gravel drawn by hand: its area, and the offer is gone", (await kinds("gravel")) === 1 && (await page.locator("[data-lawn-offer]").count()) === 0);
  const gravelSq = await money("[data-lawn-tally-gravel]");
  const gBox = page.locator("[data-lawn-gravel]");
  const yd2 = Number(await gBox.getAttribute("data-lawn-gravel-yd"));
  const g2 = await priceOf("gravel");
  check("gravel is on the job, ticked; its box gives the cubic yards and the tons", (await isOn("gravel")) && gravelSq > 0 && yd2 > 0 && /cu yd/.test((await page.locator("[data-lawn-gravel-need]").textContent()) ?? "") && /tons/.test((await page.locator("[data-lawn-gravel-need]").textContent()) ?? ""), { gravelSq, yd2, g2 });
  check("the tally says the yards beside the gravel", new RegExp(`${yd2} cu yd`).test((await page.locator("[data-lawn-tally]").textContent()) ?? ""));
  await page.locator('[data-lawn-gravel-depth="4"]').click();
  await settle();
  const yd4 = Number(await gBox.getAttribute("data-lawn-gravel-yd"));
  const g4 = await priceOf("gravel");
  check("a new 4-inch drive takes more gravel and costs more than a 2-inch top-up", yd4 > yd2 && g4 > g2, { yd2, yd4, g2, g4 });
  await shot(page, "w05-gravel-wash-roof");
  const total = await money("[data-lawn-once-total]");
  check("the total is the four lines", total === wash0 + treat0 + washPrice + g4, { total, sum: wash0 + treat0 + washPrice + g4 });
  check("the areas line counts all three", /of gravel/.test((await page.locator("[data-lawn-shape-totals]").textContent()) ?? "") && /to wash/.test((await page.locator("[data-lawn-shape-totals]").textContent()) ?? "") && /of roof/.test((await page.locator("[data-lawn-shape-totals]").textContent()) ?? ""));

  // 7. Spanish.
  await page.locator("[data-lawn-lang-es]").click();
  await page.waitForTimeout(300);
  const plateEs = (await page.locator("[data-lawn-plate]").textContent()) ?? "";
  check("Spanish names the three pencils and their services", /Grava/.test(plateEs) && /Lavado/.test(plateEs) && /Techo/.test(plateEs) && /Lavado a presión/.test((await page.locator('[data-lawn-service="pressureWash"]').textContent()) ?? "") && /musgo/i.test((await page.locator('[data-lawn-service="roofTreat"]').textContent()) ?? ""));
  await shot(page, "w06-es");
  await page.locator("[data-lawn-lang-en]").click();
  await page.waitForTimeout(300);

  // 8. Save, then make the estimate: one proposal, named for the work.
  await page.locator("[data-lawn-save]").click();
  await page.waitForFunction(() => /draft=/.test(window.location.search), null, { timeout: 30_000 });
  const draftUrl = page.url();
  await page.locator("[data-lawn-proposal]").click();
  await page.locator('[data-lawn-sent="made"]').waitFor({ timeout: 60_000 });
  const made = (await page.locator("[data-lawn-made] a").getAttribute("href")) ?? "";
  check("Make it, don't send: the estimate is made", /\/dashboard\/proposals\/.+/.test(made), made);
  const edit = (await page.locator("[data-lawn-editing]").textContent()) ?? "";
  check("it is named for the work, not a lawn job", /Outdoor work — /.test(edit), edit.slice(0, 120));
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}${made}`, NAV);
  await p2.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  const body = (await p2.locator("body").textContent()) ?? "";
  check("the proposal carries a line for each: gravel, pressure washing, roof washing, the moss treatment", /Gravel, 4 in deep/.test(body) && /Pressure washing/.test(body) && /Roof washing/.test(body) && /Roof moss treatment/.test(body));
  check("… and its total", new RegExp(`\\$${Math.round(total).toLocaleString("en-US")}`).test(body), total);
  await p2.close();
  // The page saved itself a moment before it made the estimate: it must still be THAT estimate, not start over from
  // the saved copy (it used to: the address bar's ?draft= looked like another estimate to open).
  await page.waitForTimeout(2500);
  check("after Save then Make the page is still on its estimate: the areas, the map, which proposal it is", (await page.locator('[data-lawn-editing="open"]').count()) === 1 && (await page.locator('[data-lawn-sent="made"]').count()) === 1 && (await kinds("gravel")) === 1 && (await page.locator('[data-lawn-gravel-depth="4"]').getAttribute("aria-pressed")) === "true" && (await stage.count()) === 1);

  // 9. Grass too: a regular service, the one-time work billed apart.
  // Grass counts only where nothing else is drawn (a roof or a drive drawn over it comes off): the first free spot.
  await page.locator('[data-lawn-tool="lawn"]').click();
  let grass = 0;
  for (const [fx, fy] of [[0.9, 0.5], [0.9, 0.82], [0.62, 0.9], [0.45, 0.1], [0.75, 0.62]] as const) {
    const before = await kinds("lawn");
    await draw(box.x + box.width * fx, box.y + box.height * fy, box.width * 0.05, box.height * 0.07);
    await settle();
    grass = await money("[data-lawn-tally-grass]");
    if (grass > 0) break;
    if ((await kinds("lawn")) > before) {
      await page.locator("[data-lawn-undo]").click();
      await settle();
    }
  }
  check("grass drawn beside them: a regular service can be offered now", grass > 0 && !(await page.locator('[data-lawn-job="plan"]').isDisabled()), { grass });
  await page.locator('[data-lawn-job="plan"]').click();
  await settle();
  const apart = await money("[data-lawn-apart]");
  const gPlan = await priceOf("gravel");
  const rwPlan = await priceOf("roofWash");
  check("on a regular service the gravel and the roof wash are billed apart", apart === gPlan + rwPlan && apart > 0, { apart, gPlan, rwPlan });
  const season = await money("[data-lawn-season]");
  const wPlan = await priceOf("pressureWash");
  await page.locator('[data-lawn-service="pressureWash"] input[type=checkbox]').uncheck();
  await settle();
  check("the pressure wash rides in the year: unticked, the year drops by its price", near(season - (await money("[data-lawn-season]")), wPlan, 1), { season, wPlan });
  await page.locator('[data-lawn-service="pressureWash"] input[type=checkbox]').check();
  await shot(page, "w07-plan-apart");

  // 10. Saved and reopened: every area, the depth.
  await page.locator('[data-lawn-job="once"]').click();
  await settle();
  await page.locator("[data-lawn-save]").click();
  await page.waitForTimeout(1500);
  const want = { gravel: await kinds("gravel"), wash: await kinds("wash"), roof: await kinds("roof"), lawn: await kinds("lawn") };
  await page.goto(draftUrl, NAV);
  await page.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await page.locator("[data-lawn-draw-map] [data-pencil]").waitFor({ timeout: 30_000 });
  await settle();
  const got = { gravel: await kinds("gravel"), wash: await kinds("wash"), roof: await kinds("roof"), lawn: await kinds("lawn") };
  check("saved and reopened: every area is there, by its kind", JSON.stringify(got) === JSON.stringify(want) && got.gravel === 1 && got.roof >= 1, got);
  check("… and the gravel is still 4 inches deep", (await page.locator('[data-lawn-gravel-depth="4"]').getAttribute("aria-pressed")) === "true" && Number(await page.locator("[data-lawn-gravel]").getAttribute("data-lawn-gravel-yd")) === yd4);

  // 11. The quick estimate: three more rows.
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-lawn-start]").waitFor({ timeout: 60_000 });
  await page.locator("[data-lawn-quick-go]").click();
  await page.locator("[data-lawn-quick-yard]").waitFor({ timeout: 60_000 });
  const rows = await page.locator("[data-lawn-quick-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-lawn-quick-row")));
  check("the quick estimate has rows for gravel, a pressure wash and a roof", rows.join() === "lawn,bed,clear,gravel,wash,roof", rows.join());
  await page.locator('[data-lawn-quick-size="gravel:800"]').click();
  await page.locator('[data-lawn-quick-size="wash:800"]').click();
  await page.locator('[data-lawn-quick-size="roof:1800"]').click();
  await settle();
  check("three sizes tapped, no grass: a one-time job with gravel, the wash and the roof wash ticked", (await page.locator("[data-lawn-cta]").getAttribute("data-lawn-cta-job")) === "once" && (await isOn("gravel")) && (await isOn("pressureWash")) && (await isOn("roofWash")) && (await page.locator('[data-lawn-service="mow"]').count()) === 0);
  const qTotal = await money("[data-lawn-once-total]");
  check("… priced: the total is the three lines", qTotal > 0 && qTotal === (await priceOf("gravel")) + (await priceOf("pressureWash")) + (await priceOf("roofWash")), qTotal);
  check("a 1,800 sq ft house is a bigger roof than its outline", Number(await page.locator("[data-lawn-roof]").getAttribute("data-lawn-roof-sqft")) === 2016);
  await page.locator('[data-lawn-quick-input="roof"]').fill("0");
  await settle();
  check("the roof typed to nothing takes its lines and its box away", (await page.locator('[data-lawn-service="roofWash"]').count()) === 0 && (await page.locator("[data-lawn-roof]").count()) === 0);
  await shot(page, "w08-quick", true);

  check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ctx.close();

  // 12. A phone: the plate in two rows of six.
  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, locale: "en-US", hasTouch: true, isMobile: true });
  const ph = await phone.newPage();
  await ph.goto(draftUrl, NAV);
  await ph.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await ph.locator("[data-lawn-draw-map] [data-pencil]").waitFor({ timeout: 30_000 });
  await ph.waitForTimeout(1500);
  const plate = await ph.evaluate(() => {
    const bs = [...document.querySelectorAll<HTMLElement>("[data-lawn-plate] button")];
    const tops = [...new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top)))];
    const vw = document.documentElement.clientWidth;
    // Layout px, as the design's 44-px rule counts them (the shell's zoom is over the whole page).
    return { n: bs.length, rows: tops.length, minW: Math.min(...bs.map((b) => b.offsetWidth)), minH: Math.min(...bs.map((b) => b.offsetHeight)), over: document.documentElement.scrollWidth > vw + 1 };
  });
  check("at 390 wide the plate is two rows of six (eleven tools), every tool 44 px or more, nothing off the side", plate.n === 11 && plate.rows === 2 && plate.minW >= 44 && plate.minH >= 44 && !plate.over, plate);
  if (SHOTS) await ph.screenshot({ path: path.join(SHOTS, "390-w09-phone.png") });
  await phone.close();
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
