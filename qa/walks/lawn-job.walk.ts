// Lawn estimator — the job, the prices, the clients (2026-11-17 — owner: "make me a better design and polish the lawn
// estimator … as simple as possible, see the pricing, and they can adjust it … one-time job … or the plan … client
// base … schedule inside … add option for clearing the land … show the important buttons, not hide them in the scroll").
//   desk  /dashboard/lawn-estimator: the tabs and the EN / ES switch; the bar that sends stays in sight at the page's
//         top and foot; grass drawn → both job cards carry a price and neither is picked; Regular service → a month
//         and a visit; + raises a price, a typed one is "Your price", Back to … restores it; One-time job keeps its own
//         prices (the mowing a third dearer); the Clearing pencil draws ground to clear — its box asks what stands on
//         it — read from the tree-height map where there is one (how wooded, about how many trees, the work as a
//         list) — small trees cost more, left on site costs less, trees counted in and stumps ground out cost more; on a plan the land clearing is billed apart; "Make it,
//         don't send" makes the estimate; Send wants the client, says so when they have no email, asks first, then
//         the one-time estimate goes out, and so does the plan; My clients shows the client WAITING
//         FOR A YES, "They said yes" (asked twice) makes them ACTIVE · PAYING and the tab counts one; Change the
//         price moves their month; the Schedule
//         marks today; Spanish puts every word of the screen in Spanish; Save and reopen keeps the job and the price.
//         THE SCHEDULE, PLAIN AND SMART (2026-11-17): it says how it works; what is coming after the week; a stop
//         moves to another day and is marked done; a one-time estimate is put on a day from "Not on the schedule
//         yet"; a plan waiting for a yes is started there and the page says which day it got. MY CLIENTS lists every
//         client the company has — one with no plan opens the estimator with their address. THE QUICK ESTIMATE (no
//         map): a size tapped prices the yard, ground to clear typed in joins the job, "They already said yes"
//         starts the plan at once.
//         A PROPOSAL OPENED AGAIN (2026-11-17): once made, the page says which proposal the estimate is and "Make"
//         becomes "Update PRO-XXXX" (no second proposal); from My clients "Edit on the map" opens it with its areas
//         and its job, a service is added, Update re-prices it and the row shows the new total.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin there), a client named by
// LAWN_CLIENT (default "Maria Lopez", with an email) one by LAWN_CLIENT_NO_EMAIL (default "Tom Becker", without), one by LAWN_CLIENT_OTHER (default "Luis Ortega")
// and one with an address and no plan by LAWN_CLIENT_NEW (default "Ana Ruiz"), LAWN_ADDRESS (a real address; the county, USDA and USGS reads
// are public), QA_WALK_SHOTS for pictures. The map is the USDA photo surface on the stand (its Google key is a
// placeholder) — the same pencil; LAWN_MAP=google walks Google's own map, keyless, as lawn-pencil.walk does.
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
const CLIENT = process.env.LAWN_CLIENT || "Maria Lopez";
const NO_EMAIL = process.env.LAWN_CLIENT_NO_EMAIL || "Tom Becker";
const OTHER = process.env.LAWN_CLIENT_OTHER || "Luis Ortega";
const NEW = process.env.LAWN_CLIENT_NEW || "Ana Ruiz";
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
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  // LAWN_MAP=google: Google's own map, keyless ("for development purposes only") — production's surface.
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
  const money = async (sel: string) => Number(((await page.locator(sel).first().textContent()) ?? "").replace(/[^0-9.]/g, "") || 0);
  const priceOf = async (id: string) => Number((await page.locator(`[data-lawn-service="${id}"] [data-lawn-price]`).inputValue()).replace(/[^0-9.]/g, "") || 0);
  /** The bar that sends is inside the window (its foot not below the window's). */
  const barInSight = async () =>
    page.evaluate(() => {
      const r = document.querySelector("[data-lawn-cta]")?.getBoundingClientRect();
      return !!r && r.height > 30 && r.top >= 0 && r.bottom <= window.innerHeight + 1;
    });
  const settle = () => page.waitForTimeout(550);

  // 1. The start: tabs, the address, the language.
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
  await page.locator("[data-lawn-start]").waitFor({ timeout: 60_000 });
  check("the tabs: New estimate, My clients, Schedule", (await page.locator("[data-lawn-tab]").count()) === 3 && (await page.locator('[data-lawn-tab="estimate"]').getAttribute("aria-current")) === "page");
  check("the start asks for the address in English", /price a yard/i.test((await page.locator("[data-lawn-start] h1").textContent()) ?? ""));
  await page.locator("[data-lawn-lang-es]").click();
  await page.waitForTimeout(250);
  check("ES puts the start in Spanish", /cotiza un jard/i.test((await page.locator("[data-lawn-start] h1").textContent()) ?? "") && /medir/i.test((await page.locator("[data-lawn-measure]").textContent()) ?? ""));
  await shot(page, "01-start-es");
  await page.locator("[data-lawn-lang-en]").click();
  await page.waitForTimeout(250);
  await shot(page, "02-start");

  // 2. The yard.
  await page.locator("[data-lawn-address]").fill(ADDRESS);
  for (let i = 0; i < 20 && !(await page.locator("[data-lawn-reading], [data-lawn-site]").count()); i++) {
    await page.locator("[data-lawn-measure]").click();
    await page.waitForTimeout(750);
  }
  try {
    await page.locator("[data-lawn-site]").waitFor({ timeout: 180_000 });
  } catch (e) {
    await shot(page, "00-failed");
    console.log("console errors:\n  " + consoleErrors.slice(0, 12).join("\n  "));
    throw e;
  }
  const stage = page.locator("[data-lawn-draw-map] [data-pencil]");
  await stage.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  const surface = await page.locator("[data-lawn-draw-map]").getAttribute("data-lawn-map-kind");
  if (process.env.LAWN_MAP === "google") check("Google's satellite map to draw on", surface === "google", surface);
  check("the yard opens; step 1 (draw) is the one lit", (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "0");
  check("before anything is drawn the bar says to pick the job and Send is off", (await page.locator("[data-lawn-cta]").getAttribute("data-lawn-cta-job")) === "none" && (await page.locator("[data-lawn-send]").isDisabled()));
  check("the bar that sends is in sight at the top of the page", await barInSight());
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  check("… and at the foot of the page", await barInSight());
  await stage.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);
  check("… and with the map on screen", await barInSight());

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

  // 3. Grass: both cards carry a price, neither is picked.
  await draw(box.x + box.width * 0.62, box.y + box.height * 0.42, box.width * 0.13, box.height * 0.16);
  check("grass drawn: one grass area", (await page.locator('[data-lawn-area-kind="lawn"]').count()) === 1);
  await settle();
  const onceCard = await money('[data-lawn-job-price="once"]');
  const planCard = await money('[data-lawn-job-price="plan"]');
  check("both job cards carry their price", onceCard > 0 && planCard > 0, { onceCard, planCard });
  check("neither is picked yet: step 2 is lit, Send is off, the panel says to pick", (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "1" && (await page.locator('[data-lawn-job-on="1"]').count()) === 0 && (await page.locator("[data-lawn-send]").isDisabled()) && (await page.locator("[data-lawn-pick-job]").count()) === 1 && /pick one of the two/i.test((await page.locator("[data-lawn-pick-job]").textContent()) ?? ""));
  await shot(page, "03-pick-the-job");

  // 4. Regular service.
  await page.locator('[data-lawn-job="plan"]').click();
  await settle();
  const weekly = await priceOf("mow");
  const month0 = await money("[data-lawn-monthly]");
  check("Regular service: a month in the sum and in the bar, the mowing a visit", (await page.locator("[data-lawn-totals]").getAttribute("data-lawn-totals-job")) === "plan" && month0 > 0 && (await money("[data-lawn-cta-total]")) === month0 && weekly > 0 && /a month/.test((await page.locator("[data-lawn-cta-total]").textContent()) ?? ""), { weekly, month0 });
  check("step 3 is lit and Send is on", (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "2" && !(await page.locator("[data-lawn-send]").isDisabled()));
  await shot(page, "04-regular-service");

  // 5. A price changed with +, then typed, then put back.
  await page.locator('[data-lawn-service="mow"] [data-lawn-price-up]').click();
  await settle();
  const up = await priceOf("mow");
  check("+ raises the mowing by its step and the month follows", up > weekly && (await money("[data-lawn-monthly]")) > month0, { weekly, up });
  check("it is marked Your price, with the way back", /your price/i.test((await page.locator('[data-lawn-service="mow"]').textContent()) ?? "") && (await page.locator('[data-lawn-service="mow"] [data-lawn-price-reset]').count()) === 1);
  const box2 = page.locator('[data-lawn-service="mow"] [data-lawn-price]');
  await box2.click();
  await box2.fill("72");
  await box2.press("Enter");
  await settle();
  check("a typed price is taken", (await priceOf("mow")) === 72);
  await shot(page, "05-your-price");

  // 6. One-time job keeps its own prices.
  await page.locator('[data-lawn-job="once"]').click();
  await settle();
  const onceMow = await priceOf("mow");
  check("One-time job: its own mowing price, a third over the weekly visit — not the plan's typed one", onceMow === Math.round((weekly * 1.3) / 5) * 5, { weekly, onceMow });
  check("… one total, in the sum and the bar", (await page.locator("[data-lawn-totals]").getAttribute("data-lawn-totals-job")) === "once" && (await money("[data-lawn-once-total]")) === (await money("[data-lawn-cta-total]")) && /total/.test((await page.locator("[data-lawn-cta-total]").textContent()) ?? ""));
  await page.locator('[data-lawn-job="plan"]').click();
  await settle();
  check("back on the regular service the typed price is still there", (await priceOf("mow")) === 72);

  // 7. Ground to clear.
  await page.locator('[data-lawn-tool="clear"]').click();
  check("the Clearing pencil is in hand", (await stage.getAttribute("data-pencil")) === "clear");
  await draw(box.x + box.width * 0.36, box.y + box.height * 0.7, box.width * 0.09, box.height * 0.1);
  await settle();
  check("ground to clear drawn: its area, its tally, its box", (await page.locator('[data-lawn-area-kind="clear"]').count()) === 1 && (await money("[data-lawn-tally-clear]")) > 0 && (await page.locator("[data-lawn-clearing]").count()) === 1);
  check("land clearing is on the job, ticked", (await page.locator('[data-lawn-service="clearing"]').getAttribute("data-lawn-service-on")) === "1");
  const apart = await money("[data-lawn-apart]");
  const asRead = await priceOf("clearing");
  check("on a regular service the land clearing is billed apart, not in the month", apart === asRead && apart > 0, { apart, asRead });
  // What stands on it (2026-11-17): read from the tree-height map where there is one.
  const hasRead = (await page.locator("[data-lawn-read]").count()) === 1;
  if (hasRead) {
    const readText = (await page.locator("[data-lawn-read]").textContent()) ?? "";
    check("the ground is read from the tree-height map: how wooded, the trees, and the work as a list", /(Open ground|wooded)/.test(readText) && /% under trees/.test(readText) && /(About \d+ tree|No trees over 10 ft)/.test(readText) && (await page.locator("[data-lawn-todo] li").count()) >= 2 && (await page.locator('[data-lawn-clear-level="auto"]').getAttribute("aria-pressed")) === "true", readText.slice(0, 160));
    await shot(page, "06a-clearing-read");
  } else {
    check("no tree-height map here: the page says so and offers the three plain levels", /No tree-height map/.test((await page.locator("[data-lawn-clearing]").textContent()) ?? "") && (await page.locator("[data-lawn-clear-level]").count()) === 3);
  }
  await page.locator('[data-lawn-clear-level="brush"]').click();
  await settle();
  const brush = await priceOf("clearing");
  await page.locator('[data-lawn-clear-level="trees"]').click();
  await settle();
  const trees = await priceOf("clearing");
  check("brush with small trees costs more than brush", trees > brush, { brush, trees });
  await page.locator("[data-lawn-clear-haul]").uncheck();
  await settle();
  const onSite = await priceOf("clearing");
  check("left on site costs less than hauled away", onSite < trees, { trees, onSite });
  await page.locator("[data-lawn-clear-haul]").check();
  await page.locator('[data-lawn-clear-level="brush"]').click();
  await settle();
  // The contractor's own count of trees, typed over whatever was read.
  await page.locator('[data-lawn-tree-up="medium"]').click();
  await page.locator('[data-lawn-tree-up="medium"]').click();
  await settle();
  const withTrees = await priceOf("clearing");
  check("two medium trees counted in cost more, and the work lists them", withTrees > brush && /Fell 2 medium trees/.test((await page.locator("[data-lawn-todo]").textContent()) ?? ""), { brush, withTrees });
  await page.locator("[data-lawn-clear-stumps]").check();
  await settle();
  check("grinding the stumps out costs more, and the work says so", (await priceOf("clearing")) > withTrees && /Grind out 2 stumps/.test((await page.locator("[data-lawn-todo]").textContent()) ?? ""));
  await page.locator("[data-lawn-clear-stumps]").uncheck();
  await page.locator('[data-lawn-tree-count="medium"]').fill("0");
  await settle();
  check("no trees again: the brush price again", (await priceOf("clearing")) === brush, { brush });
  await shot(page, "06-clearing");

  // 8. Make it, don't send (a one-time job).
  await page.locator('[data-lawn-job="once"]').click();
  await settle();
  check("the one-time job has the land clearing in its total", (await money("[data-lawn-once-total]")) >= onceMow + brush - 1);
  await page.locator("[data-lawn-proposal]").click();
  await page.locator('[data-lawn-sent="made"]').waitFor({ timeout: 60_000 });
  const made = (await page.locator("[data-lawn-made] a").getAttribute("href")) ?? "";
  check("Make it, don't send: the estimate is made, with the way to open it", /\/dashboard\/proposals\/.+/.test(made), made);
  check("step 4 is done", (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "4");
  // The estimate made is now THE proposal of this page (2026-11-17): the page says which, and the button updates it.
  const ref = ((await page.locator("[data-lawn-editing]").textContent()) ?? "").match(/PRO-[A-Z0-9]{4}/)?.[0] ?? "";
  check("the page says which proposal this estimate is, and Make becomes Update", (await page.locator('[data-lawn-editing="open"]').count()) === 1 && !!ref && new RegExp(`Update ${ref}`).test((await page.locator("[data-lawn-proposal]").textContent()) ?? ""), ref);
  await page.locator('[data-lawn-service="mow"] [data-lawn-price-up]').click();
  await settle();
  const raised = await money("[data-lawn-once-total]");
  await page.locator("[data-lawn-proposal]").click();
  await page.locator('[data-lawn-sent="updated"]').waitFor({ timeout: 60_000 });
  check("Update re-prices that proposal — no second one", new RegExp(`${ref} is updated`).test((await page.locator("[data-lawn-made]").textContent()) ?? "") && ((await page.locator("[data-lawn-made] a").getAttribute("href")) ?? "") === made, { raised });
  await shot(page, "07-made");

  // 9. Send a one-time job: the client first; no email → a word; then the question, then it goes.
  await page.locator("[data-lawn-send]").click();
  check("Send without a client asks for the client", (await page.locator("[data-lawn-cta-warn]").count()) === 1 && (await page.locator("[data-lawn-cta-ask]").count()) === 0);
  const pickClient = async (name: string) => {
    await page.locator("[data-lawn-client]").fill(name);
    await page.locator("[data-lawn-client-option]", { hasText: name }).first().click({ timeout: 15_000 });
  };
  await pickClient(NO_EMAIL);
  await page.locator("[data-lawn-send]").click();
  check("a client with no email: a word instead of a send", /no email/i.test((await page.locator("[data-lawn-cta-warn]").textContent()) ?? "") && (await page.locator("[data-lawn-cta-ask]").count()) === 0);
  await page.locator("[data-lawn-client-picked] button").click();
  await pickClient(CLIENT);
  check("the client is on the bar", new RegExp(CLIENT).test((await page.locator("[data-lawn-client-picked]").textContent()) ?? ""));
  await page.locator("[data-lawn-send]").click();
  check("Send asks first, with the total and the name", new RegExp(CLIENT).test((await page.locator("[data-lawn-cta-ask]").textContent()) ?? "") && /\$\d/.test((await page.locator("[data-lawn-cta-ask]").textContent()) ?? "") && !/a month/.test((await page.locator("[data-lawn-cta-ask]").textContent()) ?? ""));
  await page.locator("[data-lawn-send-yes]").click();
  await page.locator('[data-lawn-sent="sent"], [data-lawn-sent="failed"]').first().waitFor({ timeout: 90_000 });
  check("the one-time estimate went to the client", (await page.locator('[data-lawn-sent="sent"]').count()) === 1 && new RegExp(`Sent to ${CLIENT}`).test((await page.locator("[data-lawn-made]").textContent()) ?? ""));

  // 10. Send a regular service: the plan to say yes to.
  await page.locator('[data-lawn-job="plan"]').click();
  await settle();
  const month1 = await money("[data-lawn-monthly]");
  await page.locator("[data-lawn-send]").click();
  check("Send asks first, with the month and the name", new RegExp(CLIENT).test((await page.locator("[data-lawn-cta-ask]").textContent()) ?? "") && /a month/.test((await page.locator("[data-lawn-cta-ask]").textContent()) ?? ""));
  await shot(page, "08-ask");
  await page.locator("[data-lawn-send-yes]").click();
  await page.locator('[data-lawn-sent="plan"]').waitFor({ timeout: 60_000 });
  check("the plan went out, and the land clearing is offered as its own estimate", (await page.locator("[data-lawn-apart-note]").count()) === 1 && (await page.locator("[data-lawn-apart-make]").count()) === 1);
  await page.locator("[data-lawn-apart-make]").click();
  await page.locator("[data-lawn-apart-note] a").waitFor({ timeout: 60_000 });
  check("… made, with the way to open it", /\/dashboard\/proposals\/.+/.test((await page.locator("[data-lawn-apart-note] a").getAttribute("href")) ?? ""));
  await shot(page, "09-sent");

  // 10. Save; Spanish on the yard.
  await page.locator("[data-lawn-save]").click();
  await page.waitForFunction(() => /Saved \d/.test(document.querySelector("[data-lawn-saved]")?.textContent ?? ""), null, { timeout: 30_000 });
  const draftUrl = page.url();
  check("saved, the address bar carries the estimate", /draft=/.test(draftUrl));
  await page.locator("[data-lawn-lang-es]").click();
  await page.waitForTimeout(300);
  const es = (await page.locator("[data-lawn-site]").textContent()) ?? "";
  check("ES puts the yard in Spanish: the tools, the job, the services, the bar", /Pasto/.test(es) && /Limpieza/.test(es) && /Servicio fijo/.test(es) && /Trabajo único/.test(es) && /Corte de pasto/.test(es) && /Enviar el plan/.test(es) && /al mes/.test(es) && !/Regular service|One-time job|Send the plan/.test(es));
  await shot(page, "10-yard-es");
  await page.locator("[data-lawn-lang-en]").click();
  await page.goto(draftUrl, NAV);
  await page.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await settle();
  check("reopened: the regular service is still picked, with the typed price", (await page.locator('[data-lawn-job="plan"]').getAttribute("data-lawn-job-on")) === "1" && (await priceOf("mow")) === 72 && near(await money("[data-lawn-monthly]"), month1, 0.02), { month1 });

  // 11. My clients.
  await page.locator('[data-lawn-tab="clients"]').click();
  await page.locator("[data-lawn-client-list]").waitFor({ timeout: 60_000 });
  const row = page.locator("[data-lawn-client-row]", { hasText: CLIENT }).first();
  check("My clients: the client is WAITING FOR A YES", (await row.getAttribute("data-state")) === "waiting" && /waiting for a yes/i.test((await row.textContent()) ?? ""));
  check("the tiles count them", (await money('[data-lawn-tile="waiting"] span:nth-child(2)')) >= 1);
  await shot(page, "11-clients-waiting");
  await row.locator('[data-lawn-act="yes"]').click();
  check("a button that changes something asks Sure? on itself", /sure\?/i.test((await row.locator('[data-lawn-act="yes"]').textContent()) ?? "") && (await row.getAttribute("data-state")) === "waiting");
  await row.locator('[data-lawn-act="yes"]').click();
  await page.locator(`[data-lawn-client-row][data-state="paying"]`, { hasText: CLIENT }).first().waitFor({ timeout: 60_000 });
  const paying = page.locator(`[data-lawn-client-row][data-state="paying"]`, { hasText: CLIENT }).first();
  const txt = (await paying.textContent()) ?? "";
  check("They said yes: the client is ACTIVE · PAYING, a month, a next visit", /active · paying/i.test(txt) && /a month/.test(txt) && /next visit/i.test(txt), txt.slice(0, 160));
  check("a bill that isn't due yet is not money owed late", /nobody is late/i.test((await page.locator('[data-lawn-tile="late"]').textContent()) ?? "") && /not due yet/i.test((await page.locator('[data-lawn-tile="late"]').textContent()) ?? "") && (await money('[data-lawn-tile="late"] span:nth-child(2)')) === 0);
  check("the tab's count follows at once", Number(await page.locator("[data-lawn-tab-count]").textContent()) >= 1);
  check("the green tile counts one paying, with what comes in every month", (await money('[data-lawn-tile="paying"] span:nth-child(2)')) >= 1 && /every month/.test((await page.locator('[data-lawn-tile="paying"]').textContent()) ?? ""));
  await paying.locator('[data-lawn-act="price"]').click();
  await paying.locator("[data-lawn-client-price]").fill("215");
  await paying.locator("[data-lawn-client-price-save]").click();
  await page.waitForFunction((name) => [...document.querySelectorAll("[data-lawn-client-row]")].some((r) => (r.textContent ?? "").includes(name) && /\$215 a month/.test(r.querySelector("[data-lawn-client-monthly]")?.textContent ?? "")), CLIENT, { timeout: 60_000 });
  check("Change the price: the client's month is the new one, and the green tile's too", /\$215 every month/.test((await page.locator('[data-lawn-tile="paying"]').textContent()) ?? ""));
  check("the one-time jobs list the estimates made, the sent one as sent", (await page.locator("[data-lawn-job-row]").count()) >= 2 && (await page.locator('[data-lawn-job-row="sent"]').count()) >= 1);
  await page.locator('[data-lawn-tile="paying"]').click();
  check("a tile filters the list to its clients", (await page.locator("[data-lawn-client-row]").count()) === (await page.locator('[data-lawn-client-row][data-state="paying"]').count()));
  await shot(page, "12-clients-paying", true);
  await page.reload(NAV);
  await page.locator("[data-lawn-tab-count]").waitFor({ timeout: 60_000 });
  check("the tab counts the clients on a running plan", Number(await page.locator("[data-lawn-tab-count]").textContent()) >= 1);

  // 12. The schedule.
  await page.locator('[data-lawn-tab="schedule"]').click();
  await page.locator("[data-lawn-route-day]").first().waitFor({ timeout: 60_000 });
  check("the Schedule says how it works, in three lines", (await page.locator("[data-lawn-how] li").count()) === 3);
  check("what is coming after the week is listed, the client's name on it", new RegExp(CLIENT).test((await page.locator("[data-lawn-coming]").textContent()) ?? ""));
  check("the Schedule shows the week, today marked", (await page.locator("[data-lawn-route-day]").count()) >= 6 && (await page.locator('[data-lawn-today="1"]').count()) === 1);
  check("a week with nothing in it says when the next visit is, with the way there", (await page.locator("[data-lawn-next-visit]").count()) === 1);
  await shot(page, "13-schedule", true);
  await page.locator("[data-lawn-next-go]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-lawn-route-day] [class*=stopN]").length > 0, null, { timeout: 60_000 });
  check("… and that week has the visit, the client's name on it", new RegExp(CLIENT).test((await page.locator("[data-lawn-routes]").textContent()) ?? ""));
  await shot(page, "14-schedule-next", true);
  const stop = page.locator("[data-lawn-stop]").first();
  const dayOf = (l: typeof stop) => l.locator("xpath=ancestor::section[@data-lawn-route-day]").getAttribute("data-lawn-route-day");
  const was = await dayOf(stop);
  const stopId = await stop.getAttribute("data-lawn-stop-id");
  check("a stop has Map, Done and Move", (await stop.locator("[data-lawn-stop-map]").count()) === 1 && (await stop.locator("[data-lawn-stop-done]").count()) === 1 && (await stop.locator("[data-lawn-stop-move]").count()) === 1);
  await stop.locator("[data-lawn-stop-move]").selectOption({ index: 2 });
  await page.locator("[data-lawn-schedule-msg]", { hasText: /Moved to/ }).waitFor({ timeout: 60_000 });
  // The week is read again after the word is said: wait for the stop to be under another day.
  await page.waitForFunction(([id, day]) => (document.querySelector(`[data-lawn-stop-id="${id}"]`)?.closest("[data-lawn-route-day]")?.getAttribute("data-lawn-route-day") ?? day) !== day, [stopId, was] as const, { timeout: 60_000 }).catch(() => {});
  const now2 = await dayOf(page.locator(`[data-lawn-stop-id="${stopId}"]`));
  check("Move puts the stop on the day picked", !!now2 && now2 !== was, { was, now2 });
  const before = await page.locator("[data-lawn-stop]").count();
  await page.locator("[data-lawn-stop]").first().locator("[data-lawn-stop-done]").click();
  check("Done asks Sure? on itself", /sure\?/i.test((await page.locator("[data-lawn-stop]").first().locator("[data-lawn-stop-done]").textContent()) ?? ""));
  await page.locator("[data-lawn-stop]").first().locator("[data-lawn-stop-done]").click();
  await page.waitForFunction((n) => document.querySelectorAll("[data-lawn-stop]").length === n - 1, before, { timeout: 60_000 });
  check("Done takes the stop off the day", (await page.locator("[data-lawn-stop]").count()) === before - 1);
  // A one-time estimate, sent earlier, has no day yet: it is put on today.
  const job = page.locator("[data-lawn-wait-job]").first();
  check("an estimate with no day waits under Not on the schedule yet", (await job.count()) === 1);
  await job.locator("[data-lawn-job-put]").click();
  await page.locator('[data-lawn-stop="job"]').first().waitFor({ timeout: 60_000 });
  check("Put on that day: the job is a stop of that day, and the page says so", (await page.locator('[data-lawn-today="1"] [data-lawn-stop="job"]').count()) === 1 && / is on /.test((await page.locator("[data-lawn-schedule-msg]").textContent()) ?? ""));
  await shot(page, "15-schedule-job", true);

  // 13. The quick estimate: no map.
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-lawn-start]").waitFor({ timeout: 60_000 });
  // A picture hides the caret with a style on the box; taken before the page has hydrated, React reports the box as
  // not matching. The tab's count comes from the page's own first read: once it shows, the page is alive.
  await page.locator("[data-lawn-tab-count]").waitFor({ timeout: 60_000 });
  check("the address box leaves the suggestions to the address finder", (await page.locator("[data-lawn-address]").getAttribute("autocomplete")) === "off");
  await shot(page, "16-start-quick");
  await page.locator("[data-lawn-quick-go]").click();
  await page.locator("[data-lawn-quick]").waitFor({ timeout: 60_000 });
  check("the quick estimate opens with no map, nothing priced yet", (await page.locator("[data-lawn-draw-map]").count()) === 0 && (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "0" && (await page.locator("[data-lawn-send]").isDisabled()));
  await page.locator('[data-lawn-quick-size="lawn:5000"]').click();
  await settle();
  check("a size tapped prices the yard both ways", (await money('[data-lawn-job-price="once"]')) > 0 && (await money('[data-lawn-job-price="plan"]')) > 0 && (await page.locator("[data-lawn-guide]").getAttribute("data-lawn-guide")) === "1");
  await page.locator('[data-lawn-job="plan"]').click();
  await settle();
  const qMonth = await money("[data-lawn-monthly]");
  await page.locator('[data-lawn-quick-input="clear"]').fill("2000");
  await settle();
  check("ground to clear typed in joins the job, billed apart from the month", (await page.locator('[data-lawn-service="clearing"]').getAttribute("data-lawn-service-on")) === "1" && (await money("[data-lawn-apart]")) > 0 && (await money("[data-lawn-monthly]")) === qMonth, { qMonth });
  check("no Save on a quick estimate (its proposal is the record)", (await page.locator("[data-lawn-save]").count()) === 0);
  await shot(page, "17-quick");
  await pickClient(OTHER);
  await page.locator("[data-lawn-send]").click();
  await page.locator("[data-lawn-send-yes]").click();
  await page.locator('[data-lawn-sent="plan"]').waitFor({ timeout: 60_000 });
  check("the quick estimate's plan goes out like the map's", true);
  await page.locator("[data-lawn-client-picked] button").click();
  await pickClient(NO_EMAIL);
  await page.locator("[data-lawn-send]").click();
  check("Send offers to start at once when they already said yes", (await page.locator("[data-lawn-start-now]").count()) === 1);
  await page.locator("[data-lawn-start-now]").click();
  await page.locator('[data-lawn-sent="started"]').waitFor({ timeout: 90_000 });
  check("started at once: on the schedule, with its day said", new RegExp(`${NO_EMAIL} is on the schedule`).test((await page.locator("[data-lawn-made]").textContent()) ?? ""), ((await page.locator("[data-lawn-made]").textContent()) ?? "").slice(0, 140));
  await shot(page, "18-quick-started");

  // 14. The schedule again: the plan that is waiting is started there, and gets its day.
  await page.locator('[data-lawn-tab="schedule"]').click();
  const wait = page.locator("[data-lawn-wait-plan]", { hasText: OTHER }).first();
  await wait.waitFor({ timeout: 60_000 });
  await wait.locator("[data-lawn-wait-yes]").click();
  await wait.locator("[data-lawn-wait-yes]").click();
  await page.locator("[data-lawn-schedule-msg]", { hasText: /is on the schedule/ }).waitFor({ timeout: 90_000 });
  await page.waitForFunction((name) => ![...document.querySelectorAll("[data-lawn-wait-plan]")].some((r) => (r.textContent ?? "").includes(name)), OTHER, { timeout: 60_000 }).catch(() => {});
  check("They said yes, on the schedule: started, and the page says which day", new RegExp(`${OTHER} is on the schedule: every `).test((await page.locator("[data-lawn-schedule-msg]").textContent()) ?? "") && (await page.locator("[data-lawn-wait-plan]", { hasText: OTHER }).count()) === 0, ((await page.locator("[data-lawn-schedule-msg]").textContent()) ?? "").slice(0, 140));
  await shot(page, "19-schedule-placed", true);

  // 15. My clients: everyone the company has.
  await page.locator('[data-lawn-tab="clients"]').click();
  await page.locator("[data-lawn-client-list]").waitFor({ timeout: 60_000 });
  const total = Number(await page.locator("[data-lawn-tab-count]").textContent());
  check("My clients lists the clients with no plan too, and the tab counts every client", (await page.locator("[data-lawn-other-row]").count()) >= 1 && total >= 4 && total === Number(((await page.locator('[data-lawn-filter="all"] b').textContent()) ?? "").trim()), { total });
  await page.locator("[data-lawn-client-search]").fill(NEW.split(" ")[0]);
  check("the search finds one by name", (await page.locator("[data-lawn-other-row]").count()) === 1 && new RegExp(NEW).test((await page.locator("[data-lawn-other-row]").textContent()) ?? "") && /no plan yet/i.test((await page.locator("[data-lawn-other-row]").textContent()) ?? ""));
  await shot(page, "20-clients-all");
  await page.locator("[data-lawn-other-estimate]").click();
  await page.locator("[data-lawn-start]").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => ((document.querySelector("[data-lawn-address]") as HTMLInputElement | null)?.value ?? "").length > 5, null, { timeout: 30_000 });
  check("New estimate from a client opens the estimator with their address in the box", /Alder Way/.test(await page.locator("[data-lawn-address]").inputValue()));

  // 16. An estimate opened again from My clients: back on its map, with its areas and its job; Update re-prices it.
  await page.locator('[data-lawn-tab="clients"]').click();
  await page.locator("[data-lawn-jobs]").waitFor({ timeout: 60_000 });
  const mapJob = page.locator("[data-lawn-job-row]", { hasText: "Lawn job" }).first();
  const before16 = Number((((await mapJob.textContent()) ?? "").match(/\$([\d,]+(?:\.\d+)?)/)?.[1] ?? "0").replace(/,/g, ""));
  await mapJob.locator("[data-lawn-job-edit]").click();
  await page.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await page.locator("[data-lawn-draw-map] [data-pencil]").waitFor({ timeout: 30_000 });
  await settle();
  check("Edit on the map opens the estimate again: its areas, its job, and which proposal it is", (await page.locator('[data-lawn-area-kind="lawn"]').count()) === 1 && (await page.locator('[data-lawn-area-kind="clear"]').count()) === 1 && (await page.locator('[data-lawn-job="once"]').getAttribute("data-lawn-job-on")) === "1" && /Editing PRO-/.test((await page.locator("[data-lawn-editing]").textContent()) ?? "") && near(await money("[data-lawn-once-total]"), before16, 0.5), { before16 });
  await shot(page, "21a-editing");
  const gutters = page.locator('[data-lawn-service="gutters"]');
  const extra = (await gutters.count()) ? gutters : page.locator('[data-lawn-service="fert"]');
  await extra.locator("input[type=checkbox]").check();
  await settle();
  const after16 = await money("[data-lawn-once-total]");
  await page.locator("[data-lawn-proposal]").click();
  await page.locator('[data-lawn-sent="updated"]').waitFor({ timeout: 60_000 });
  check("a service added and Update pressed: the proposal carries the new total", after16 > before16, { before16, after16 });
  await page.locator('[data-lawn-tab="clients"]').click();
  await page.locator("[data-lawn-jobs]").waitFor({ timeout: 60_000 });
  check("… and My clients shows it at the new total, still one row for it", new RegExp(`\\$${Math.round(after16).toLocaleString("en-US")}`).test((await page.locator("[data-lawn-job-row]", { hasText: "Lawn job" }).first().textContent()) ?? "") && (await page.locator("[data-lawn-job-row]", { hasText: "Lawn job" }).count()) === 1, { after16 });
  await shot(page, "21-edited-from-clients");

  check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ctx.close();
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
