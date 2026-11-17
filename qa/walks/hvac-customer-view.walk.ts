// WALK — the HVAC estimator's design step and "Show the customer" (2026-11-17; owner: "check HVAC estimator … make
// it better … understandable for contractor, very useful, and wow").
//
//   design    a house typed by hand reaches the design step; Good · Better · Best are one job in three grades — the
//             estimate opens on a unit the tier row marks, and the price beside it is the estimate's price;
//   customer  "Show the customer" opens over the WHOLE screen (the dashboard's sidebar and top bar are under it, the
//             page zoom made up for), with a card per tier — plain words, the whole-job price, what comes with it —
//             one card "On the estimate" and one "Recommended", "How we sized it" quoting the load, and no shop
//             talk, cost or markup anywhere on it;
//   choose    "Choose Best" puts that unit on the estimate: the card turns, the design step and the estimate carry
//             its price; Escape closes the view and the focus goes back to the button that opened it;
//   estimate  the lines' visible notes say what a price was built on and never the shop's cost or markup;
//   phone     the customer view at 390 px: cards stacked, no sideways scroll.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER. Reads only; saves nothing.
import path from "node:path";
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
const SHOTS = process.env.QA_WALK_SHOTS || "";
const errors: string[] = [];
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
const dollars = (t: string | null) => Number((t ?? "").replace(/[^0-9.]/g, "")) || 0;

/** Job → the house by hand → what is there → the design step. */
async function toDesign(page: Page) {
  await page.goto(`${BASE}/dashboard/hvac-estimator`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 4000 }).catch(() => undefined);
  await page.getByRole("button", { name: /Continue with the address/i }).first().click({ timeout: 60_000 });
  await page.locator("#hv-addr").fill("742 Evergreen Terrace, Springfield, IL 62704");
  await page.locator("button:not([disabled]):text-is('Look up the house')").first().click();
  await page.locator("#hv-conditionedSqft").waitFor({ timeout: 90_000 });
  await page.locator("#hv-conditionedSqft").fill("2100");
  await page.locator("#hv-yearBuilt").fill("1996");
  await page.locator("button:not([disabled]):has-text('Continue to the design')").first().click({ timeout: 30_000 });
  await page.locator("[data-show-customer]").waitFor({ timeout: 90_000 });
}

async function main() {
  const browser = await chromium.launch();
  await signInRole(browser, "owner");
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));

  // ── design ──
  await toDesign(page);
  const tierRow = page.locator('[data-tour="hvac-tiers"] [role="radio"]');
  const tierCount = await tierRow.count();
  check("the design step offers Good, Better and Best", tierCount === 3, tierCount);
  const onTier = page.locator('[data-tour="hvac-tiers"] [role="radio"][aria-checked="true"]');
  check("the estimate opens on one of them", (await onTier.count()) === 1);
  const openedOn = ((await onTier.textContent()) ?? "").replace(/\s+/g, " ");
  await shot(page, "hcv-01-design");

  // ── the customer's view ──
  await page.locator("[data-show-customer]").click();
  const view = page.locator("[data-customer-view]");
  await view.waitFor({ timeout: 30_000 });
  const box = await view.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), vw: window.innerWidth, vh: window.innerHeight }; });
  check("it covers the whole screen — the sidebar and the top bar are under it", box.x === 0 && box.y === 0 && Math.abs(box.w - box.vw) <= 2 && Math.abs(box.h - box.vh) <= 2, box);
  const col = await page.locator("[data-customer-cards]").evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(window.innerWidth - r.right) }; });
  check("the cards sit in the middle of it", Math.abs(col.left - col.right) <= 4, col);
  const covered = await page.evaluate(() => { const el = document.elementFromPoint(40, 300); return !!el?.closest("[data-customer-view]"); });
  check("…where the sidebar was, the view is what is on top", covered);
  const cards = page.locator("[data-customer-card]");
  check("three cards: Good, Better, Best", (await cards.count()) === 3 && (await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-customer-card")).join())) === "value,mid,premium");
  check("one card is on the estimate, one is recommended — the same one when the estimate has just opened", (await page.locator("[data-customer-card][data-on]").count()) === 1 && (await page.locator("[data-customer-recommended]").count()) === 1 && (await page.locator("[data-customer-card][data-on] [data-customer-recommended]").count()) === 1);
  const prices = await page.locator("[data-customer-price]").evaluateAll((els) => els.map((e) => Number((e.textContent ?? "").replace(/[^0-9.]/g, ""))));
  check("the prices rise Good → Better → Best", prices.length === 3 && prices[0] < prices[1] && prices[1] < prices[2], prices);
  const onPrice = dollars(await page.locator("[data-customer-card][data-on] [data-customer-price]").textContent());
  check("the card on the estimate carries the price the design step shows for it", onPrice > 0 && openedOn.replace(/[^0-9]/g, "").includes(String(onPrice)), `${onPrice} vs "${openedOn}"`);
  const words = ((await view.textContent()) ?? "").replace(/\s+/g, " ");
  check("each card says what it is in plain words and what comes with it", /air conditioner|heat pump/i.test(words) && /Comes with/.test(words) && /furnace|air handler|coil/i.test(words));
  check("'How we sized it' quotes the house and the load", /How we sized it/.test(words) && /Sized from your home, not from a rule of thumb: 2,100 sq ft, built 1996 needs about [\d,]+ BTU\/h of cooling and [\d,]+ BTU\/h of heating/.test(words), words.slice(words.indexOf("How we sized it"), words.indexOf("How we sized it") + 220));
  check("nothing on it is the shop's: no cost, markup, rate card, Manual S or PASS / FIX", !/markup|shop cost|rate card|your typical price|Manual [JS]\b|\bPASS\b|\bFIX\b|engine/i.test(words), words.match(/markup|shop cost|rate card|your typical price|Manual [JS]\b|\bPASS\b|\bFIX\b|engine/i)?.[0]);
  check("…and it promises no savings: the ratings are called ratings", /not a promise of savings/.test(words) && !/\byou('ll| will) save\b|guarantee/i.test(words));
  check("the Back button has the focus when it opens", await page.evaluate(() => document.activeElement?.hasAttribute("data-customer-close") ?? false));
  await shot(page, "hcv-02-customer");

  // ── choose Best ──
  const bestPrice = prices[2];
  await page.locator('[data-customer-choose="premium"]').click();
  await page.locator('[data-customer-card="premium"][data-on]').waitFor({ timeout: 30_000 });
  check("Choose Best: that card is now the one on the estimate, at the same price", dollars(await page.locator('[data-customer-card="premium"] [data-customer-price]').textContent()) === bestPrice && (await page.locator("[data-customer-card][data-on]").count()) === 1);
  check("…the recommended mark stays where it was — on Better", (await page.locator('[data-customer-card="mid"] [data-customer-recommended]').count()) === 1);
  await shot(page, "hcv-03-best");
  await page.keyboard.press("Escape");
  await view.waitFor({ state: "detached", timeout: 15_000 });
  check("Escape closes it; the focus is back on 'Show the customer' and the page scrolls again", await page.evaluate(() => (document.activeElement?.hasAttribute("data-show-customer") ?? false) && document.body.style.overflow !== "hidden"));
  const nowOn = ((await onTier.textContent()) ?? "").replace(/\s+/g, " ");
  check("the design step shows Best picked, at the card's price", /Best/i.test(nowOn) && nowOn.replace(/[^0-9]/g, "").includes(String(bestPrice)), nowOn);

  // ── the estimate ──
  await page.locator("button:not([disabled]):has-text('Continue to the estimate')").first().click({ timeout: 30_000 });
  await page.getByRole("button", { name: /Convert to proposal/i }).first().waitFor({ timeout: 60_000 });
  const est = ((await page.locator(".content").first().textContent()) ?? "").replace(/\s+/g, " ");
  check("the estimate's price is the price the customer was shown", est.includes(`$${bestPrice.toLocaleString("en-US")}`), bestPrice);
  const notes = await page.locator(".content [class*='line-note']").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
  check("the lines say what a price was built on ('your typical price'), in the contractor's words", notes.some((n) => /your typical price/.test(n)), notes.slice(0, 3));
  check("…and no visible note carries the shop's cost or markup", !notes.some((n) => /markup|\+\s?\d+(\.\d+)?%|Shop cost \$/i.test(n)), notes.find((n) => /markup|\+\s?\d+%|Shop cost \$/i.test(n)));
  check("no line name carries an internal remark ('no catalog row', 'rate card')", !/no catalog (row|match)|rate card/i.test(est));
  await shot(page, "hcv-04-estimate");
  await ctx.close();

  // ── phone ──
  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  pp.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await toDesign(pp);
  await pp.locator("[data-show-customer]").click();
  await pp.locator("[data-customer-view]").waitFor({ timeout: 30_000 });
  const pm = await pp.locator("[data-customer-view]").evaluate((el) => { const r = el.getBoundingClientRect(); const cs = [...el.querySelectorAll("[data-customer-card]")].map((c) => Math.round(c.getBoundingClientRect().left)); return { w: Math.round(r.width), vw: window.innerWidth, sideways: el.scrollWidth - el.clientWidth, lefts: cs }; });
  check("phone: the view is the screen's width, nothing scrolls sideways", Math.abs(pm.w - pm.vw) <= 2 && pm.sideways <= 1, pm);
  check("phone: the cards are stacked one under another", pm.lefts.length === 3 && new Set(pm.lefts).size === 1, pm.lefts);
  await shot(pp, "hcv-05-phone");
  await phone.close();

  check("no page errors along the way", errors.length === 0, errors.slice(0, 3));
  await browser.close();
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(() => {
    console.log(bad ? `\n${good} ok, ${bad} FAILED` : `\n${good} ok, 0 failed`);
    process.exit(bad ? 1 : 0);
  });
