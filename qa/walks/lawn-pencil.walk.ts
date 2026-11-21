// Lawn estimator — the pencil (2026-11-16, redone after the owner's first try: "when I click where I want to start, it
// starts somewhere else on the side … click that spot and run with the fingers, that's where it should go, and when I
// stop, double-click, it stops and disconnects. Make it smart.").
//   desk  /dashboard/lawn-estimator at a page width the shell scales (WALK_WIDTH, default 1440 → zoom 0.83; 2000 →
//         1.16): the line starts within 2 px of the click; it follows the pointer with no button held; a double-click
//         locks the area and the line lets go of the pointer; coming back to the start locks one too; bark circled
//         inside the grass comes off it; Escape drops a half-drawn line; a tap with the hand selects the area under it;
//         Reshape — click the edge, run out and back to it — takes more in; Undo; Save and reopen. The house and the
//         drive a grass area takes in come out as "not mowed" areas (counted, reported).
//         And the locked area lands where the line was drawn (2026-11-17 — owner, browser zoom not 100%: "when I circle
//         it and it finishes, it shows that part somewhere in the bushes"): its outline, found in the picture by its
//         colour, centred on the drawn loop within 8 px.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin on the stand, so the admin-preview
// page opens). QA_WALK_SHOTS = a folder for the pictures. LAWN_ADDRESS = the address to read (a real one; the county,
// USDA and USGS reads are public). The map is Google's when the page has a browser key — on the stand a placeholder,
// which Google refuses, so the page draws on the USDA photo (the same pencil). LAWN_MAP=google walks Google's own map
// instead: the walk takes the placeholder key off Google's requests, and Google draws its map keyless ("for development
// purposes only") — the same map, projection and drawing as production.
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PNG } from "pngjs";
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
const GOOGLE = process.env.LAWN_MAP === "google";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${WIDTH}-${name}.png`), fullPage: false });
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
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: WIDTH, height: 1000 } });
  if (GOOGLE)
    await ctx.route(/maps\.googleapis\.com/, (route) => {
      const u = new URL(route.request().url());
      if (!u.searchParams.has("key")) return route.continue();
      u.searchParams.delete("key");
      return route.continue({ url: u.toString() });
    });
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
  if (GOOGLE) check("Google's satellite map to draw on", kind === "google", kind);
  else check("a map to draw on (Google's, or the USDA photo when Google's can't load)", kind === "google" || kind === "photo", kind);
  check("the pencil is in hand for grass at the start", (await stage.getAttribute("data-pencil")) === "lawn");
  await stage.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);

  let box = (await stage.boundingBox())!;
  const zoom = await page.evaluate(() => {
    let z = 1;
    for (let n: HTMLElement | null = document.querySelector("[data-lawn-draw-map] [data-pencil]"); n; n = n.parentElement) {
      const v = parseFloat(getComputedStyle(n).zoom);
      if (isFinite(v) && v > 0) z *= v;
    }
    return z;
  });
  console.log(`     (page width ${WIDTH}, the shell's zoom ${zoom.toFixed(3)})`);
  const lineLen = async () => Number((await page.locator("[data-lawn-pencil-line]").getAttribute("data-lawn-pencil-line")) ?? 0);
  /** Where the start dot is, in window pixels, against where the click was. */
  const startOff = async (cx: number, cy: number) =>
    page.evaluate(
      ([cx, cy, z]) => {
        const st = document.querySelector("[data-lawn-draw-map] [data-pencil]") as HTMLElement | null;
        const c = document.querySelector("[data-lawn-pencil-start]");
        if (!st || !c) return null;
        const [x, y] = (c.getAttribute("data-lawn-pencil-start") ?? "0,0").split(",").map(Number);
        const r = st.getBoundingClientRect();
        return Math.round(Math.hypot(r.left + x * z - cx, r.top + y * z - cy) * 10) / 10;
      },
      [cx, cy, zoom] as const,
    );
  const rowsOf = (k: string) => page.locator(`[data-lawn-area-kind="${k}"]`).count();
  const num = async (sel: string) => Number(((await page.locator(sel).first().textContent()) ?? "").replace(/[^0-9]/g, "") || 0);
  const sqOf = async (id: string) => Number(((await page.locator(`[data-lawn-shape="${id}"] button`).first().textContent()) ?? "").match(/([\d,]+) sq ft/)?.[1].replace(/,/g, "") ?? 0);
  const ell = (cx: number, cy: number, rx: number, ry: number, turns: number) => {
    const n = Math.round((2 * Math.PI * Math.max(rx, ry) * turns) / 5);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = (i / n) * 2 * Math.PI * turns - Math.PI / 2;
      return { x: cx + rx * Math.cos(a) + Math.sin(i * 1.7), y: cy + ry * Math.sin(a) + Math.cos(i * 2.3) };
    });
  };
  /** Where a locked grass area's outline is in the picture (its line colour, #d9f99d), in window pixels: the middle of
   *  the box round the outline's pixels (the outer 2% left off, for a stray bright pixel in the photo). */
  const outlineAt = async () => {
    const b = (await stage.boundingBox())!;
    const png = PNG.sync.read(await page.screenshot({ clip: b }));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let j = 0; j < png.height; j++)
      for (let i = 0; i < png.width; i++) {
        const k = (j * png.width + i) * 4;
        if (Math.abs(png.data[k] - 217) <= 22 && Math.abs(png.data[k + 1] - 249) <= 22 && Math.abs(png.data[k + 2] - 157) <= 22) {
          xs.push(i);
          ys.push(j);
        }
      }
    if (xs.length < 40) return null;
    xs.sort((p, q) => p - q);
    ys.sort((p, q) => p - q);
    const at = (v: number[], f: number) => v[Math.min(v.length - 1, Math.floor(v.length * f))];
    return {
      x: b.x + (at(xs, 0.02) + at(xs, 0.98)) / 2,
      y: b.y + (at(ys, 0.02) + at(ys, 0.98)) / 2,
      w: at(xs, 0.98) - at(xs, 0.02),
      h: at(ys, 0.98) - at(ys, 0.02),
      n: xs.length,
    };
  };
  /** Click the first point, then move through the rest with no button held (a trackpad's way). */
  const follow = async (pts: Array<{ x: number; y: number }>) => {
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.click(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y);
  };

  // 1. Click where the grass starts: the line starts THERE (the page is scaled by the shell's zoom).
  const A = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.5, rx: box.width * 0.16, ry: box.height * 0.2 };
  const pa = ell(A.x, A.y, A.rx, A.ry, 0.9);
  await page.mouse.move(pa[0].x, pa[0].y);
  await page.mouse.click(pa[0].x, pa[0].y);
  await page.waitForTimeout(150);
  const off = await startOff(pa[0].x, pa[0].y);
  check("the line starts where the click is (within 2 px)", off !== null && off <= 2, { off });
  for (const p of pa.slice(1)) await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
  const followed = await lineLen();
  check("with no button held, the line follows the pointer", followed > pa.length / 2, { points: followed, moves: pa.length });
  check("while drawing: the bar says how to finish", /Double-click to finish/.test((await page.locator("[data-lawn-draw-bar]").textContent()) ?? ""));
  await shot(page, "02-following");
  const end = pa[pa.length - 1];
  await page.mouse.dblclick(end.x, end.y);
  await page.waitForTimeout(900);
  check("a double-click locks it: one grass area", (await rowsOf("lawn")) === 1, await rowsOf("lawn"));
  check("… and the line lets go of the pointer", (await lineLen()) === 0);
  await page.mouse.move(end.x + 40, end.y + 30);
  await page.mouse.move(end.x + 80, end.y + 50);
  await page.waitForTimeout(150);
  check("moving after the double-click draws nothing", (await lineLen()) === 0, await lineLen());
  const lawn1 = (await page.locator('[data-lawn-area-kind="lawn"]').first().getAttribute("data-lawn-shape"))!;
  const sq1 = await sqOf(lawn1);
  const cuts = await rowsOf("cut");
  console.log(`     (the photo's reading took ${cuts} "not mowed" piece${cuts === 1 ? "" : "s"} out of it: ${(await page.locator('[data-lawn-area-kind="cut"]').allTextContents()).map((x) => x.replace(/\s+/g, " ").trim()).join(" | ") || "none"})`);
  check("its square feet are counted", sq1 > 0, sq1);
  check("the tally's grass is that area", (await num("[data-lawn-tally-grass]")) === sq1, { tally: await num("[data-lawn-tally-grass]"), row: sq1 });
  check("the pencil stays in hand for the next area", (await stage.getAttribute("data-pencil")) === "lawn");
  // The drawn loop's box: the ellipse's (0.9 of a turn, closed straight back to its start).
  const drawn = { x0: Math.min(...pa.map((p) => p.x)), x1: Math.max(...pa.map((p) => p.x)), y0: Math.min(...pa.map((p) => p.y)), y1: Math.max(...pa.map((p) => p.y)) };
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
  await page.waitForTimeout(600);
  // On the USDA photo the area's own outline is on the page (an SVG polygon in the stage's pixels): read from there —
  // a "not mowed" piece that crosses the area's edge hides the edge's colour under it (2026-11-20: the driveway finder
  // took a piece of paving out at the loop's side, and the colour's box came out 17 px narrow). On Google's map there
  // is no such element, and the colour in the picture is what there is to go by.
  const fromPage = await page.evaluate(
    ([id, z]) => {
      const el = document.querySelector(`[data-lawn-area-shape="${id}"]`);
      const st = document.querySelector("[data-lawn-draw-map] [data-pencil]");
      if (!el || !st) return null;
      const r = st.getBoundingClientRect();
      const pts = (el.getAttribute("points") ?? "")
        .trim()
        .split(/\s+/)
        .map((q) => q.split(",").map(Number))
        .filter((q) => q.length === 2 && q.every(Number.isFinite));
      if (pts.length < 3) return null;
      const xs = pts.map((q) => r.left + q[0] * (z as number));
      const ys = pts.map((q) => r.top + q[1] * (z as number));
      return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), n: pts.length };
    },
    [lawn1, zoom] as const,
  );
  const o = fromPage ?? (await outlineAt());
  const want = { x: (drawn.x0 + drawn.x1) / 2, y: (drawn.y0 + drawn.y1) / 2, w: drawn.x1 - drawn.x0, h: drawn.y1 - drawn.y0 };
  const miss = o ? Math.round(Math.hypot(o.x - want.x, o.y - want.y) * 10) / 10 : null;
  check(
    "the locked area lands where the line was drawn (its outline centred on the loop within 8 px, the same size)",
    !!o && miss !== null && miss <= 8 && Math.abs(o.w - want.w) <= Math.max(12, want.w * 0.06) && Math.abs(o.h - want.h) <= Math.max(12, want.h * 0.06),
    o ? { miss, outline: { w: Math.round(o.w), h: Math.round(o.h) }, drawn: { w: Math.round(want.w), h: Math.round(want.h) } } : "no outline found",
  );
  await shot(page, "03-locked");

  // 2. A second grass area: back where it started, and it locks by itself.
  const B = { x: box.x + box.width * 0.28, y: box.y + box.height * 0.78, rx: box.width * 0.07, ry: box.height * 0.08 };
  await follow(ell(B.x, B.y, B.rx, B.ry, 1.0));
  await page.waitForTimeout(900);
  check("coming back to the start locks it: two grass areas", (await rowsOf("lawn")) === 2, await rowsOf("lawn"));
  check("… and lets go of the pointer", (await lineLen()) === 0);

  // 3. Bark round a flower bed inside the first lawn: it comes off the grass.
  await page.locator('[data-lawn-tool="bed"]').click();
  check("Bark & beds puts the bark pencil in hand", (await stage.getAttribute("data-pencil")) === "bed");
  const pb = ell(A.x + A.rx * 0.25, A.y + A.ry * 0.2, A.rx * 0.25, A.ry * 0.22, 0.95);
  await follow(pb);
  await page.mouse.dblclick(pb[pb.length - 1].x, pb[pb.length - 1].y);
  await page.waitForTimeout(900);
  check("one bark bed", (await rowsOf("bed")) === 1, await rowsOf("bed"));
  const bed = await num("[data-lawn-tally-bed]");
  check("the bark tally counts it", bed > 0, bed);
  const sq1b = await sqOf(lawn1);
  check("the bed comes off the lawn it sits in", sq1b < sq1 && Math.abs(sq1 - sq1b - bed) <= Math.max(4, bed * 0.04), { before: sq1, after: sq1b, bed });

  // 4. Escape drops a half-drawn line.
  await page.locator('[data-lawn-tool="lawn"]').click();
  await follow([
    { x: box.x + box.width * 0.85, y: box.y + box.height * 0.82 },
    { x: box.x + box.width * 0.88, y: box.y + box.height * 0.86 },
    { x: box.x + box.width * 0.82, y: box.y + box.height * 0.88 },
  ]);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("Escape drops what was half drawn", (await rowsOf("lawn")) === 2 && (await lineLen()) === 0);

  // 5. A tap with the hand selects the area under it.
  await page.keyboard.press("h");
  check("H puts the pencil down (the hand)", (await stage.getAttribute("data-pencil")) === "none");
  await page.mouse.click(A.x - A.rx * 0.5, A.y - A.ry * 0.1);
  await page.waitForTimeout(400);
  // The first lawn — or a "not mowed" piece the photo took out of it, which lies on top there.
  const picked = await page.locator("[data-lawn-shape-edit]").locator("xpath=ancestor::*[@data-lawn-shape][1]").getAttribute("data-lawn-shape").catch(() => null);
  const pickedKind = picked ? await page.locator(`[data-lawn-shape="${picked}"]`).getAttribute("data-lawn-area-kind") : null;
  check("a tap on the first lawn selects the area under it", picked === lawn1 || pickedKind === "cut", { picked, pickedKind });
  if (picked !== lawn1) await page.locator(`[data-lawn-shape="${lawn1}"] button`).first().click();
  await shot(page, "04-selected");

  // 6. Reshape: click its top edge, run out past it and back to the edge — that stretch takes more in.
  await page.locator("[data-lawn-reshape]").click();
  check("Reshape puts the pencil in hand for that area", (await stage.getAttribute("data-pencil")) === "reshape");
  await stage.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(300);
  const box2 = (await stage.boundingBox())!;
  const dy = box2.y - box.y;
  const dx = box2.x - box.x;
  box = box2;
  const top = (fx: number) => ({ x: A.x + dx + A.rx * fx, y: A.y + dy - A.ry * Math.sqrt(1 - fx * fx) });
  const s0 = top(-0.3);
  const s1 = top(0.3);
  const bump = [s0, { x: s0.x, y: s0.y - 15 }, { x: s0.x, y: s0.y - 30 }, { x: (s0.x + s1.x) / 2, y: s0.y - 36 }, { x: s1.x, y: s1.y - 30 }, { x: s1.x, y: s1.y - 15 }, { x: s1.x, y: s1.y - 6 }, s1, { x: s1.x, y: s1.y + 2 }];
  await follow(bump);
  await page.waitForTimeout(900);
  const sq1c = await sqOf(lawn1);
  check("run out past the edge and back to it: more taken in", sq1c > sq1b, { before: sq1b, after: sq1c });
  await shot(page, "05-reshaped");
  await page.locator("[data-lawn-reshape-done]").click();

  // 7. Undo takes the reshape back.
  await page.locator("[data-lawn-undo]").click();
  await page.waitForTimeout(500);
  check("Undo takes the last change back", (await sqOf(lawn1)) === sq1b, { now: await sqOf(lawn1), want: sq1b });

  // 8. Save keeps the areas.
  const all = await page.locator("[data-lawn-shape]").count();
  await page.locator("[data-lawn-save]").click();
  await page.locator("[data-lawn-saved]", { hasText: /Saved/ }).waitFor({ timeout: 30_000 });
  await page.reload(NAV);
  await page.locator("[data-lawn-site]").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  check("saved and reopened, every area is there", (await page.locator("[data-lawn-shape]").count()) === all, { now: await page.locator("[data-lawn-shape]").count(), want: all });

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
