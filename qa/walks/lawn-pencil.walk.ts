// Lawn estimator — the pencil (2026-11-16, owner: "draw it like a pencil where you see the grass needs to be cut, then
// double-click it and lock it … circle around any area … lock one area and go to a different area, and the same for
// the bark … jog around the flower beds … and it calculates").
//   desk  /dashboard/lawn-estimator: an address read; a grass area drawn by dragging (a freehand loop) and locked with a
//         double-click; a second grass area locked by coming back to its start; a bark bed circled inside the first
//         lawn comes off it; the tally, the list and the services follow; Reshape pushes an edge out with one stroke;
//         Escape drops a half-drawn area; Undo takes the last change back; Save keeps the areas.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin on the stand, so the admin-preview
// page opens). QA_WALK_SHOTS = a folder for the pictures. LAWN_ADDRESS = the address to read (a real one; the county,
// USDA and USGS reads are public). The map is Google's when the page has a browser key — on the stand a placeholder,
// which Google draws in its "development purposes only" mode — else the USDA photo.
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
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
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|Google Maps JavaScript API|InvalidKey|gm_authFailure|maps\.googleapis/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}

async function open(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
  return { ctx, page: watch(await ctx.newPage()) };
}

async function main() {
  if (!ADDRESS) throw new Error("LAWN_ADDRESS is not set");
  const browser = await chromium.launch();
  if (!hasAuth("owner")) {
    const r = await signInRole(browser, "owner");
    if (!r.ok) throw new Error(`sign-in: ${r.note}`);
  }
  const { ctx, page } = await open(browser);
  await page.goto(`${BASE}/dashboard/lawn-estimator`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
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
  check("the yard opens on the address", true);
  const stage = page.locator("[data-lawn-draw-map] [data-pencil]");
  await stage.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  const kind = await page.locator("[data-lawn-draw-map]").getAttribute("data-lawn-map-kind");
  check("a map to draw on (Google's, or the USDA photo when Google's can't load)", kind === "google" || kind === "photo", kind);
  await shot(page, "01-opened");
  check("the pencil is in hand for grass at the start", (await stage.getAttribute("data-pencil")) === "lawn");

  const box = (await stage.boundingBox())!;
  const rows = () => page.locator("[data-lawn-shape]").count();
  const num = async (sel: string) => Number(((await page.locator(sel).first().textContent()) ?? "").replace(/[^0-9]/g, "") || 0);
  const rowSq = async (i: number) => Number(((await page.locator("[data-lawn-shape]").nth(i).locator("button").first().textContent()) ?? "").match(/([\d,]+) sq ft/)?.[1].replace(/,/g, "") ?? 0);
  /** A freehand loop: `turns` of an ellipse, a point every few pixels, wobbling a little; the press held throughout. */
  const loop = async (cx: number, cy: number, rx: number, ry: number, turns: number) => {
    const n = Math.round((2 * Math.PI * Math.max(rx, ry) * turns) / 4);
    const at = (i: number) => {
      const a = (i / n) * 2 * Math.PI * turns - Math.PI / 2;
      return { x: cx + rx * Math.cos(a) + Math.sin(i * 1.7) * 1.2, y: cy + ry * Math.sin(a) + Math.cos(i * 2.3) * 1.2 };
    };
    const p0 = at(0);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    for (let i = 1; i <= n; i++) {
      const p = at(i);
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
    return at(n);
  };

  // 1. A grass area drawn like a pencil and locked with a double-click.
  const A = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.5, rx: box.width * 0.14, ry: box.height * 0.16 };
  const end = await loop(A.x, A.y, A.rx, A.ry, 0.9);
  await page.waitForTimeout(300);
  check("while drawing: the bar to lock it shows", (await page.locator("[data-lawn-draw-bar]").count()) === 1);
  await page.mouse.move(end.x + 20, end.y + 10);
  await page.waitForTimeout(200);
  await shot(page, "02-drawing");
  await page.mouse.dblclick(end.x, end.y);
  await page.waitForTimeout(800);
  check("a double-click locks it: one area in the list", (await rows()) === 1, await rows());
  const want1 = Math.PI * A.rx * A.ry;
  const sq1 = await rowSq(0);
  check("its square feet are counted", sq1 > 0, sq1);
  check("the tally's grass is that area", (await num("[data-lawn-tally-grass]")) === sq1, { tally: await num("[data-lawn-tally-grass]"), row: sq1 });
  check("the pencil stays in hand for the next area", (await stage.getAttribute("data-pencil")) === "lawn");
  check("it's named for where it lies", /lawn/i.test((await page.locator("[data-lawn-shape]").first().textContent()) ?? ""), await page.locator("[data-lawn-shape]").first().textContent());
  void want1;

  // 2. A second grass area: back to where it started, and it locks by itself.
  const B = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.78, rx: box.width * 0.07, ry: box.height * 0.08 };
  await loop(B.x, B.y, B.rx, B.ry, 1.0);
  await page.waitForTimeout(800);
  check("coming back to the start locks it: two areas", (await rows()) === 2, await rows());
  const grass2 = await num("[data-lawn-tally-grass]");
  check("the grass tally adds both", grass2 > sq1, { grass2, sq1 });

  // 3. Bark round a flower bed inside the first lawn: it comes off the grass.
  await page.locator('[data-lawn-tool="bed"]').click();
  check("Bark & beds puts the bark pencil in hand", (await stage.getAttribute("data-pencil")) === "bed");
  const bedEnd = await loop(A.x + A.rx * 0.2, A.y + A.ry * 0.15, A.rx * 0.32, A.ry * 0.3, 0.92);
  await page.mouse.dblclick(bedEnd.x, bedEnd.y);
  await page.waitForTimeout(800);
  check("three areas", (await rows()) === 3, await rows());
  const bed = await num("[data-lawn-tally-bed]");
  check("the bark tally counts the bed", bed > 0, bed);
  const sq1b = await rowSq(0);
  check("the bed comes off the lawn it sits in", sq1b < sq1 && Math.abs(sq1 - sq1b - bed) <= Math.max(3, bed * 0.03), { before: sq1, after: sq1b, bed });
  await shot(page, "03-grass-and-bark");

  // 4. Escape drops a half-drawn area.
  await page.locator('[data-lawn-tool="lawn"]').click();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.88, box.y + box.height * 0.84, { steps: 6 });
  await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.86, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("Escape drops what was half drawn", (await rows()) === 3 && (await page.locator("[data-lawn-draw-bar]").count()) === 0);

  // 5. Reshape the first lawn: one stroke out past its top edge takes more in.
  await page.locator("[data-lawn-shape]").first().locator("button").first().click();
  await page.locator("[data-lawn-reshape]").click();
  check("Reshape puts the pencil in hand for that area", (await stage.getAttribute("data-pencil")) === "reshape");
  // The list is under the map: the page scrolled to it. Back to the map, and measure it again.
  await stage.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(300);
  const box2 = (await stage.boundingBox())!;
  A.x += box2.x - box.x;
  A.y += box2.y - box.y;
  const topY = A.y - A.ry * Math.sqrt(1 - (0.25 * 0.25));
  await page.mouse.move(A.x - A.rx * 0.25, topY);
  await page.mouse.down();
  await page.mouse.move(A.x - A.rx * 0.25, topY - 40, { steps: 10 });
  await page.mouse.move(A.x + A.rx * 0.25, topY - 40, { steps: 10 });
  await page.mouse.move(A.x + A.rx * 0.25, topY, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const sq1c = await rowSq(0);
  check("the stroke out past the edge takes more in", sq1c > sq1b, { before: sq1b, after: sq1c });
  await shot(page, "04-reshaped");
  await page.locator("[data-lawn-reshape-done]").click();

  // 6. Undo takes the reshape back.
  await page.locator("[data-lawn-undo]").click();
  await page.waitForTimeout(500);
  check("Undo takes the last change back", (await rowSq(0)) === sq1b, { now: await rowSq(0), want: sq1b });

  // 7. The services follow the areas, and Save keeps them.
  const mow = await page.locator("[data-lawn-service]").count();
  check("the services are priced from the areas", mow > 0, mow);
  await page.locator("[data-lawn-save]").click();
  await page.locator("[data-lawn-saved]", { hasText: /Saved/ }).waitFor({ timeout: 30_000 });
  check("Save keeps the estimate", true);
  await page.reload(NAV);
  await page.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  check("reopened, the three areas are there", (await rows()) === 3, await rows());
  await shot(page, "05-reopened");
  console.log(`\n${good} ok, ${bad} failed`);
  if (consoleErrors.length) console.log("console errors:\n  " + consoleErrors.slice(0, 12).join("\n  "));
  await ctx.close();
  await browser.close();
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
