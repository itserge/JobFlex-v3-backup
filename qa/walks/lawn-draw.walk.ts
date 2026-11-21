// Yard and Lawn Works — drawing that works better, deleting made easy (2026-11-20 — owner: "make drawing tool work
// better and make better to delete drawings").
//   desk  /dashboard/lawn-estimator, on the map itself:
//         STRAIGHT SIDES — with a pencil in hand the bar offers Free hand / Straight sides; with Straight sides each
//           click is a corner, the line stretches from the last corner to the pointer, a double-click locks the area
//           (four clicks: four corners, its size the rectangle's); the choice is kept for the next visit; Free hand
//           draws as before.
//         THE PICKED AREA'S OWN BAR — a tap on an area puts a bar at its top: its name and size, Fix the edge, Delete;
//           the area is DRAGGED to a new place (same size, a note says so); Delete takes it off and the note offers
//           Undo, which brings it back; the Delete key does the same; ⌘Z brings it back.
//         EVERY ROW HAS ITS TRASH — one tap deletes that area; its pencil goes straight to fixing its edge.
//         THE ERASER — on the plate (key E), waiting until there is an area; a tap on an area deletes it and the
//           eraser stays in hand; with the last area gone it puts itself down.
//   phone at 390 wide the picked area's bar and the rows' buttons are 44 px tall, nothing off the side.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin there), LAWN_ADDRESS (a real address;
// the county, USDA and USGS reads are public), QA_WALK_SHOTS for pictures. The map is the USDA photo surface on the
// stand (its Google key is a placeholder); LAWN_MAP=google walks Google's own map, keyless, as lawn-pencil.walk does.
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
const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|Google Maps JavaScript API|InvalidKey|gm_authFailure|maps\.googleapis/i;

async function openYard(page: Page) {
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-lawn-start]").waitFor({ timeout: 120_000 });
  await page.locator("[data-lawn-lang-en]").click().catch(() => {});
  await page.locator("[data-lawn-address]").fill(ADDRESS);
  for (let i = 0; i < 20 && !(await page.locator("[data-lawn-reading], [data-lawn-site]").count()); i++) {
    await page.locator("[data-lawn-measure]").click();
    await page.waitForTimeout(750);
  }
  await page.locator("[data-lawn-site]").waitFor({ timeout: 240_000 });
  await page.locator("[data-lawn-draw-map] [data-pencil]").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  // The map at the top of the screen, once; nothing scrolls after that (every press below is on the map).
  await page.locator("[data-lawn-tools]").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(500);
}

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
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${WIDTH}-${name}.png`) });
  };
  await openYard(page);
  const stage = page.locator("[data-lawn-draw-map] [data-pencil]");
  const box = (await stage.boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const rows = () => page.locator("[data-lawn-shape]").count();
  const note = async () => ((await page.locator("[data-lawn-note]").count()) ? ((await page.locator("[data-lawn-note]").textContent()) ?? "") : "");
  const sqOf = async (i: number) => Number(((await page.locator("[data-lawn-shape] >> nth=" + i).textContent()) ?? "").match(/([\d,]+) sq ft/)?.[1].replace(/,/g, "") ?? 0);
  const settle = () => page.waitForTimeout(450);

  // 1. Straight sides.
  check("a new yard: the eraser waits until there is something to erase", await page.locator('[data-lawn-tool="erase"]').isDisabled());
  check("with a pencil in hand the bar offers how it draws — free hand to start with", (await page.locator("[data-lawn-draw-how]").getAttribute("data-lawn-draw-how")) === "free");
  await page.locator('[data-lawn-tool="roof"]').click();
  await page.locator("[data-lawn-draw-straight]").click();
  check("Straight sides is picked", (await page.locator("[data-lawn-draw-how]").getAttribute("data-lawn-draw-how")) === "straight" && (await page.locator("[data-lawn-draw-straight]").getAttribute("aria-pressed")) === "true");
  // Clear of the plate (left) and the tally (top right): a rectangle in the middle of the map.
  const R = { x0: 0.45, y0: 0.34, x1: 0.63, y1: 0.56 };
  const corners = [at(R.x0, R.y0), at(R.x1, R.y0), at(R.x1, R.y1), at(R.x0, R.y1)];
  for (const c of corners.slice(0, 3)) {
    await page.mouse.move(c.x, c.y, { steps: 3 });
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(120);
  }
  // A wandering hand between corners adds nothing: the line only stretches.
  await page.mouse.move(corners[3].x + 60, corners[3].y - 50, { steps: 5 });
  await page.mouse.move(corners[3].x, corners[3].y, { steps: 5 });
  await page.waitForTimeout(200);
  const pts = Number((await page.locator("[data-lawn-pencil-line]").first().getAttribute("data-lawn-pencil-line")) ?? 0);
  check("each click is a corner — moving between them adds none (three clicks, three points)", pts === 3, pts);
  check("the line stretches from the last corner to the pointer", (await page.locator("[data-lawn-pencil-stretch]").count()) === 1);
  check("the bar says how to finish: click each corner, double-click", /Click each corner/.test((await page.locator("[data-lawn-draw-bar]").textContent()) ?? ""));
  await shot("d01-straight-sides");
  await page.mouse.dblclick(corners[3].x, corners[3].y);
  await settle();
  check("a double-click locks it: one roof", (await rows()) === 1 && /Roof locked/.test(await note()), await note());
  // Clicked, the corners are kept as clicked: four of them.
  const shape = await page.evaluate(() => {
    const el = document.querySelector("[data-lawn-area-shape]");
    return el ? (el.getAttribute("points") ?? "").trim().split(/\s+/).length : null;
  });
  check("four clicks made four corners (on the USDA photo, where the outline can be counted)", shape === null || shape === 4, shape);
  const roofSq = await sqOf(0);
  check("the roof has its square feet", roofSq > 100, roofSq);
  await page.reload(NAV);
  await page.locator("[data-lawn-start]").waitFor({ timeout: 120_000 });
  check("the choice is kept on this browser for the next visit", (await page.evaluate(() => window.localStorage.getItem("jf-lawn-straight"))) === "1");
  await openYard(page);
  await page.locator('[data-lawn-tool="roof"]').click();
  check("… the bar opens on Straight sides", (await page.locator("[data-lawn-draw-how]").getAttribute("data-lawn-draw-how")) === "straight");
  for (const c of corners.slice(0, 3)) {
    await page.mouse.move(c.x, c.y, { steps: 3 });
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(120);
  }
  await page.mouse.move(corners[3].x, corners[3].y, { steps: 4 });
  await page.mouse.click(corners[3].x, corners[3].y);
  await page.waitForTimeout(150);
  // Back on the start: a click there closes it.
  await page.mouse.move(corners[0].x + 3, corners[0].y + 2, { steps: 4 });
  await page.waitForTimeout(150);
  await page.mouse.click(corners[0].x + 3, corners[0].y + 2);
  await settle();
  check("a click back on the start closes and locks it too", (await rows()) === 1 && /Roof locked/.test(await note()), await note());
  const roofSq2 = await sqOf(0);
  check("the same four corners: the same roof", Math.abs(roofSq2 - roofSq) <= Math.max(6, roofSq * 0.03), { first: roofSq, again: roofSq2 });

  // 2. Free hand still draws as it did.
  await page.locator('[data-lawn-tool="wash"]').click();
  await page.locator("[data-lawn-draw-free]").click();
  const loop = Array.from({ length: 36 }, (_, i) => at(0.78 + 0.07 * Math.cos((i / 36) * 5.9), 0.72 + 0.1 * Math.sin((i / 36) * 5.9)));
  await page.mouse.move(loop[0].x, loop[0].y);
  await page.mouse.click(loop[0].x, loop[0].y);
  for (const q of loop.slice(1)) await page.mouse.move(q.x, q.y);
  const free = Number((await page.locator("[data-lawn-pencil-line]").first().getAttribute("data-lawn-pencil-line")) ?? 0);
  check("free hand: the line follows the pointer with no button held", free > 15, free);
  await page.mouse.dblclick(loop[35].x, loop[35].y);
  await settle();
  check("… and a double-click locks the area to wash", (await page.locator('[data-lawn-area-kind="wash"]').count()) >= 1, await note());
  const n0 = await rows();

  // 3. The picked area's own bar; drag; Delete; Undo.
  await page.locator('[data-lawn-tool="hand"]').click();
  const mid = at((R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2);
  await page.mouse.click(mid.x, mid.y);
  await settle();
  const barText = ((await page.locator("[data-lawn-sel-bar]").textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
  check("a tap on an area puts its bar on the map: its name, its size, Fix the edge, Delete", /Roof/.test(barText) && /sq ft/.test(barText) && /Fix the edge/.test(barText) && /Delete/.test(barText), barText);
  const barBox = await page.locator("[data-lawn-sel-bar]").boundingBox();
  check("… at the area's top, on the map", !!barBox && barBox.y + barBox.height <= at(0, R.y0).y + 4 && barBox.y >= box.y, barBox ? { barBottom: Math.round(barBox.y + barBox.height), areaTop: Math.round(at(0, R.y0).y) } : "no bar");
  await shot("d02-picked-area");
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x + 25, mid.y + 12, { steps: 4 });
  await page.mouse.move(mid.x + 60, mid.y + 36, { steps: 4 });
  check("pressed on it and moved: the area is carried, shown as it goes", (await page.locator("[data-lawn-area-carry]").count()) === 1);
  await shot("d03-dragging");
  await page.mouse.up();
  await settle();
  check("let go: it is moved — the note says so — and nothing else changed", /moved/i.test(await note()) && (await rows()) === n0, await note());
  check("moved, it is the same size", Math.abs((await sqOf(0)) - roofSq2) <= Math.max(6, roofSq2 * 0.02), { before: roofSq2, after: await sqOf(0) });
  await page.mouse.click(mid.x - (R.x1 - R.x0) * box.width * 0.4, mid.y - (R.y1 - R.y0) * box.height * 0.4);
  await settle();
  const moved = at((R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2);
  moved.x += 60;
  moved.y += 36;
  await page.mouse.click(moved.x, moved.y);
  await settle();
  check("it is picked where it now lies", /Roof/.test(((await page.locator("[data-lawn-sel-bar]").textContent().catch(() => "")) ?? "")));
  await page.locator("[data-lawn-sel-delete]").click();
  await settle();
  check("Delete on its bar takes it off at once", (await rows()) === n0 - 1 && (await page.locator('[data-lawn-area-kind="roof"]').count()) === 0, await rows());
  check("the note says what was deleted and offers Undo", /Roof deleted/.test(await note()) && (await page.locator("[data-lawn-note-undo]").count()) === 1, await note());
  await shot("d04-deleted-undo");
  await page.locator("[data-lawn-note-undo]").click();
  await settle();
  check("Undo brings it back", (await rows()) === n0 && (await page.locator('[data-lawn-area-kind="roof"]').count()) === 1);
  await page.mouse.click(moved.x, moved.y);
  await settle();
  await page.keyboard.press("Delete");
  await settle();
  check("the Delete key takes the picked area off", (await rows()) === n0 - 1);
  await page.keyboard.press("Meta+z");
  await settle();
  check("⌘Z brings it back", (await rows()) === n0);

  // 4. The eraser.
  check("with areas on the map the eraser is ready", !(await page.locator('[data-lawn-tool="erase"]').isDisabled()));
  await page.keyboard.press("e");
  await settle();
  check("E picks the eraser; the page says what a tap does", (await page.locator('[data-lawn-tool="erase"]').getAttribute("aria-pressed")) === "true" && /Tap any area/.test((await page.locator("[data-lawn-hint]").textContent()) ?? ""));
  await shot("d05-eraser");
  await page.mouse.click(moved.x, moved.y);
  await settle();
  check("a tap on an area deletes it", (await rows()) === n0 - 1 && /deleted/.test(await note()), await note());
  check("the eraser stays in hand for the next one", (await page.locator('[data-lawn-tool="erase"]').getAttribute("aria-pressed")) === "true");
  await page.mouse.click(at(0.3, 0.9).x, at(0.3, 0.9).y);
  await settle();
  const left = await rows();
  for (let i = 0; i < left; i++) {
    // What is left is taken off from its row: one tap each.
    await page.locator("[data-lawn-row-delete]").first().click();
    await settle();
  }
  check("every row has its trash: one tap deletes that area", (await rows()) === 0, await rows());
  check("with the last area gone the eraser puts itself down", (await page.locator('[data-lawn-tool="erase"]').isDisabled()) && (await page.locator('[data-lawn-tool="hand"]').getAttribute("aria-pressed")) === "true");
  await page.locator("[data-lawn-undo]").click();
  await settle();
  check("Undo on the plate brings the last one back", (await rows()) === 1);
  await page.locator("[data-lawn-row-fix]").first().click();
  await settle();
  check("a row's pencil goes straight to fixing that area's edge", (await stage.getAttribute("data-pencil")) === "reshape" && (await page.locator("[data-lawn-reshape-bar]").count()) === 1);
  await page.keyboard.press("Escape");
  const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  check("the page doesn't scroll sideways", !over);
  await ctx.close();

  // 5. A phone.
  const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, locale: "en-US", hasTouch: true, isMobile: true });
  const ph = await phone.newPage();
  await openYard(ph);
  const pStage = ph.locator("[data-lawn-draw-map] [data-pencil]");
  await ph.locator('[data-lawn-tool="roof"]').tap();
  await ph.locator("[data-lawn-draw-straight]").tap();
  const pb = (await pStage.boundingBox())!;
  const pc = [
    [0.3, 0.5],
    [0.62, 0.5],
    [0.62, 0.68],
    [0.3, 0.68],
  ].map(([fx, fy]) => ({ x: pb.x + pb.width * fx, y: pb.y + pb.height * fy }));
  for (const c of pc) {
    await ph.touchscreen.tap(c.x, c.y);
    await ph.waitForTimeout(350);
  }
  await ph.touchscreen.tap(pc[0].x + 2, pc[0].y + 2);
  await ph.waitForTimeout(600);
  check("on a phone: four taps and a tap back on the start make the roof", (await ph.locator('[data-lawn-area-kind="roof"]').count()) === 1, ((await ph.locator("[data-lawn-note]").textContent().catch(() => "")) ?? "").slice(0, 80));
  await ph.locator('[data-lawn-tool="hand"]').tap();
  await ph.waitForTimeout(300);
  const pb2 = (await pStage.boundingBox())!;
  await ph.touchscreen.tap(pb2.x + pb2.width * 0.46, pb2.y + pb2.height * 0.59);
  await ph.waitForTimeout(500);
  const sizes = await ph.evaluate(() => {
    const bar = [...document.querySelectorAll<HTMLElement>("[data-lawn-sel-bar] button")].map((b) => b.offsetHeight);
    const acts = [...document.querySelectorAll<HTMLElement>("[data-lawn-row-delete], [data-lawn-row-fix]")].map((b) => Math.min(b.offsetHeight, b.offsetWidth));
    const how = [...document.querySelectorAll<HTMLElement>("[data-lawn-plate] button")].map((b) => b.offsetHeight);
    return { bar, acts, plate: Math.min(...how), over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  });
  check("the picked area's bar is there, its buttons 44 px tall", sizes.bar.length === 2 && sizes.bar.every((h) => h >= 44), sizes.bar);
  check("the rows' buttons and the plate's are 44 px and more, nothing off the side", sizes.acts.length >= 2 && sizes.acts.every((h) => h >= 44) && sizes.plate >= 44 && !sizes.over, sizes);
  if (SHOTS) await ph.screenshot({ path: path.join(SHOTS, "390-d06-phone.png") });
  await ph.locator("[data-lawn-sel-delete]").tap();
  await ph.waitForTimeout(500);
  check("Delete on the bar takes it off; Undo is offered", (await ph.locator("[data-lawn-shape]").count()) === 0 && (await ph.locator("[data-lawn-note-undo]").count()) === 1);
  await phone.close();
  await browser.close();
  check("no errors in the console", consoleErrors.length === 0, consoleErrors.slice(0, 3));
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
