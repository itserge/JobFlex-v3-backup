// WALK — the deck moved by hand on the permit set's site plan (2026-11-18; a contractor: "is there a way to be able
// to move the deck location on the site map"), and the house and the property lines (2026-11-19; owner: "make the
// existing house movable as well … and boundary lines, if somebody knows exact boundary lines").
//
//   turned    a county footprint turned 15° off the street: the deck lands beside the wall and is warned;
//             "Against the nearest wall" turns it 15° with the house and lays it flush — the warning goes;
//   drag      the deck dragged on sheet A-101 with the mouse: 10 ft to the left, held with Alt (left exactly there),
//             the feet true at the sheets' fit zoom and zoomed in; kept with the property (SyncState) and back after
//             a reload; let go 2 ft off the wall: laid flush again; dragged 30 ft into the yard: warned;
//   keys      picked, the arrow keys move it a foot (Shift: five);
//   turn      ↻ 15° and ↺ 1° turn it; "Back to where the wall puts it" clears the move; picking a side starts over;
//   house     dragged 10 ft (the footprint whole), an arrow key, across the right line (warned) and back;
//   lines     a corner dragged 10 ft (kept as adjusted by hand, said on the panel and the sheet), the street line typed
//             125.5 ft, a corner added in a line's middle, dragged, double-clicked away; a typed lot drawn by hand;
//   edit      while the plan set's cards are edited nothing moves;
//   print     the handle's dashed box never prints;
//   phone     no sideways scroll; console clean.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — QA Co's owner, Deck Studio open) and a SQLite
// DATABASE_URL (the walk writes this address's stored site plan first). QA_WALK_SHOTS = a folder for the pictures.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { defaultDeckDesign, normalizeDeckDesign } from "../../src/lib/deck/design";
import { buildStructure } from "../../src/lib/deck/structure";
import { defaultSitePlan, type SitePlan, type XY } from "../../src/lib/deck/sitePlan";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const ADDRESS = "1840 Meadow Glen Dr, Allen, TX 75002";
// The stored plan's key, as lib/deck/sitePlanStore makes it (that file is server-only).
const addressKey = (address: string) => address.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 120);

const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL (it writes the stored site plan).");
  return u.slice(5);
})();
// Waits up to 5 s while the app holds the file (a save in flight).
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() !== "error" || NOISE.test(m.text())) return;
    const t = m.text();
    // A hydration warning: keep the lines that say what differed.
    const diff = t.split("\n").filter((l) => /^\s*[+-]\s/.test(l)).slice(0, 8).join(" | ");
    consoleErrors.push(`${new URL(page.url()).pathname}${page.viewportSize() ? ` @${page.viewportSize()!.width}` : ""}: ${t.slice(0, 160)}${diff ? ` DIFF: ${diff}` : ""}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 400)}`));
  return page;
}

// The deck: the studio's default, 16 × 12 ft on the back of the house.
const design = normalizeDeckDesign({ ...defaultDeckDesign({ state: "TX", frostIn: 12 }), placement: "attached" });
const structure = buildStructure(design);
const packed = encodeURIComponent(Buffer.from(unescape(encodeURIComponent(JSON.stringify({ design, address: ADDRESS }))), "binary").toString("base64"));
const URL_PAGE = `/deck-permit?d=${packed}`;

// The lot from a county record, and the house's footprint turned 15° off the street (like the contractor's picture).
const turn15 = (p: XY): XY => {
  const a = (15 * Math.PI) / 180;
  const x = p[0] - 60;
  const y = p[1] - 60;
  return [Math.round((60 + x * Math.cos(a) - y * Math.sin(a)) * 10) / 10, Math.round((60 + x * Math.sin(a) + y * Math.cos(a)) * 10) / 10];
};
const seeded: SitePlan = {
  ...defaultSitePlan(structure, ADDRESS),
  lot: { kind: "parcel", ring: [[0, 0], [120, 0], [120, 200], [0, 200]], source: "test", apn: "R-0000-TEST", areaSqFt: 24000 },
  house: { widthFt: "auto", depthFt: 30, frontFt: 45, leftFt: 44, footprint: ([[44, 45], [76, 45], [76, 75], [44, 75]] as XY[]).map(turn15) },
  // Named, so the page does not ask the Census geocoder about a made-up address.
  county: { name: "Collin County", state: "TX", source: "typed" },
  deckMove: null,
};

async function main() {
  const org = sql(`select o.id from Organization o join Membership m on m.organizationId = o.id join User u on u.id = m.userId where u.email = 'qa@acme.test' limit 1;`);
  const key = `decksiteplan:${org}:${addressKey(ADDRESS)}`;
  sql(`delete from SyncState where key = ${q(key)};`);
  sql(`insert into SyncState (key, cursor, updatedAt) values (${q(key)}, ${q(JSON.stringify(seeded))}, ${Date.now()});`);
  const stored = (): SitePlan | null => {
    const c = sql(`select cursor from SyncState where key = ${q(key)};`);
    return c ? (JSON.parse(c) as SitePlan) : null;
  };
  const savedOnce = async (page: Page, was: string) => {
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(300);
      const now = sql(`select cursor from SyncState where key = ${q(key)};`);
      if (now !== was) return now;
    }
    return was;
  };
  const cursor = () => sql(`select cursor from SyncState where key = ${q(key)};`);

  const browser: Browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
  const page = watch(await ctx.newPage());
  await page.goto(`${BASE}${URL_PAGE}`, NAV);
  const tools = page.locator("[data-site-deck-tools]");
  await tools.waitFor({ timeout: 180_000 });
  const deck = page.locator('[data-site-deck][role="button"]');
  await deck.waitFor({ timeout: 60_000 });
  // Wait for the page's code: the deck answers keys only then.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-site-deck][role="button"]');
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, undefined, { timeout: 120_000 });
  const said = () => tools.locator("[data-site-deck-said]").textContent().then((t) => t ?? "");
  const alerts = () => page.locator("[data-permit-alerts]").textContent().catch(() => "").then((t) => t ?? "");

  // ── the turned footprint ───────────────────────────────────────────────────
  check("the panel says how to move the deck", /Drag the deck on the site plan/.test((await tools.textContent()) ?? ""));
  check("…and where it stands now", /Now: where the wall puts it\./.test(await said()), await said());
  check("a footprint turned off the street: the deck is warned it is not flat against the wall", /does not draw it flat against a wall|ft from the wall/.test(await alerts()), await alerts());
  if (SHOTS) await page.locator("svg[aria-label^='Site plan of']").screenshot({ path: path.join(SHOTS, "01-turned-before.png") });
  let was = cursor();
  await tools.locator("[data-site-deck-wall]").click();
  let now = await savedOnce(page, was);
  const laid = (JSON.parse(now) as SitePlan).deckMove;
  check("“Against the nearest wall”: turned 15° counter-clockwise with the house, kept with the property", !!laid && Math.abs(laid.turnDeg + 15) < 0.3, laid);
  check("…the turn reads −15°", /-15°/.test((await tools.locator("[data-site-deck-turn]").textContent()) ?? ""));
  check("…said so", /Lined up against the house wall/.test(await said()), await said());
  check("…and the warning is gone", !/flat against a wall|ft from the wall/.test(await alerts()), await alerts());
  if (SHOTS) await page.locator("svg[aria-label^='Site plan of']").screenshot({ path: path.join(SHOTS, "02-turned-after.png") });

  // ── dragged with the mouse ────────────────────────────────────────────────
  const svg = page.locator("svg[aria-label^='Site plan of']");
  const ftPerPx = () => svg.evaluate((el) => (el as SVGSVGElement).viewBox.baseVal.width / el.getBoundingClientRect().width);
  const dragBy = async (dxFt: number, dyFt: number, alt: boolean) => {
    await deck.scrollIntoViewIfNeeded();
    const b = await deck.boundingBox();
    if (!b) throw new Error("no deck on screen");
    const k = await ftPerPx();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(cx + (dxFt / k) * (i / 6), cy - (dyFt / k) * (i / 6));
    if (alt) await page.keyboard.down("Alt");
    await page.mouse.up();
    if (alt) await page.keyboard.up("Alt");
  };
  const before = (JSON.parse(cursor()) as SitePlan).deckMove!;
  was = cursor();
  await dragBy(-10, 0, true);
  now = await savedOnce(page, was);
  const left = (JSON.parse(now) as SitePlan).deckMove!;
  check("dragged 10 ft to the left with Alt held: 10 ft further left, the turn kept", Math.abs(left.xFt - before.xFt + 10) < 0.6 && Math.abs(left.yFt - before.yFt) < 0.6 && left.turnDeg === before.turnDeg, [before, left]);
  check("…the panel says where it stands", /Now: moved \d+ ft (left|right)/.test(await said()), await said());
  await page.reload(NAV);
  await tools.waitFor({ timeout: 180_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-site-deck][role="button"]');
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, undefined, { timeout: 120_000 });
  check("after a reload the deck is where it was put", /-15°/.test((await tools.locator("[data-site-deck-turn]").textContent()) ?? "") && /Now: moved/.test(await said()), await said());

  // zoomed in: the feet stay true
  await page.locator('[data-plan-zoom="in"]').click();
  await page.locator('[data-plan-zoom="in"]').click();
  const zoomNow = Number(await page.locator("[data-plan-zoom-now]").getAttribute("data-plan-zoom-now"));
  const z0 = (JSON.parse(cursor()) as SitePlan).deckMove!;
  was = cursor();
  await dragBy(6, 0, true);
  now = await savedOnce(page, was);
  const z1 = (JSON.parse(now) as SitePlan).deckMove!;
  check(`zoomed in (${Math.round(zoomNow * 100)}%): dragged 6 ft right, moved 6 ft`, zoomNow > 0 && Math.abs(z1.xFt - z0.xFt - 6) < 0.6, [z0, z1, zoomNow]);
  await page.locator('[data-plan-zoom="fit"]').click();

  // let go near the wall (no Alt): laid flush
  was = cursor();
  await dragBy(0, 2.5, false);
  now = await savedOnce(page, was);
  const flush = (JSON.parse(now) as SitePlan).deckMove!;
  check("let go 2½ ft off the wall: laid back flat against it", Math.abs(flush.turnDeg + 15) < 0.3 && !/flat against a wall|ft from the wall/.test(await alerts()) && /Lined up against the house wall/.test(await said()), [flush, await alerts()]);
  // dragged far into the yard: left there, and warned
  was = cursor();
  await dragBy(0, 30, false);
  now = await savedOnce(page, was);
  check("dragged 30 ft into the yard: left there, and warned it is attached", /ft from the wall/.test(await alerts()), await alerts());
  if (SHOTS) await svg.screenshot({ path: path.join(SHOTS, "03-in-the-yard.png") });

  // ── the keys ───────────────────────────────────────────────────────────────
  const k0 = (JSON.parse(cursor()) as SitePlan).deckMove!;
  await deck.focus();
  was = cursor();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  now = await savedOnce(page, was);
  // the save waits for the last key; give it one more look
  await page.waitForTimeout(1500);
  const k1 = (JSON.parse(cursor()) as SitePlan).deckMove!;
  check("arrow keys: a foot right, Shift five feet toward the street", Math.abs(k1.xFt - k0.xFt - 1) < 0.05 && Math.abs(k1.yFt - k0.yFt + 5) < 0.05, [k0, k1]);
  check("picked, the deck shows its dashed box", (await page.locator("svg[aria-label^='Site plan of'] rect[class*='siteDeckFocus']").count()) === 1);
  await page.emulateMedia({ media: "print" });
  const printed = await page.locator("svg[aria-label^='Site plan of'] rect[class*='siteDeckFocus']").evaluate((el) => getComputedStyle(el).display);
  check("…which never prints", printed === "none", printed);
  await page.emulateMedia({ media: "screen" });

  // ── turn, back, a side ─────────────────────────────────────────────────────
  was = cursor();
  await tools.locator('[data-site-turn-deck="15"]').click();
  await tools.locator('[data-site-turn-deck="-1"]').click();
  now = await savedOnce(page, was);
  await page.waitForTimeout(1500);
  const t1 = (JSON.parse(cursor()) as SitePlan).deckMove!;
  check("↻ 15° then ↺ 1°: turned 14° more", Math.abs(t1.turnDeg - (k1.turnDeg + 14)) < 0.05, [k1.turnDeg, t1.turnDeg]);
  was = cursor();
  await tools.locator("[data-site-deck-reset]").click();
  now = await savedOnce(page, was);
  check("“Back to where the wall puts it”: no move kept", (JSON.parse(now) as SitePlan).deckMove === null && /Now: where the wall puts it/.test(await said()), await said());
  check("…and the button rests", await tools.locator("[data-site-deck-reset]").isDisabled());
  await dragBy(-8, 0, true);
  await page.waitForTimeout(1500);
  was = cursor();
  await page.locator('[data-site-side="left"]').click();
  now = await savedOnce(page, was);
  const side = JSON.parse(now) as SitePlan;
  check("picking a side starts the deck over on that wall", side.deckSide === "left" && side.deckMove === null, [side.deckSide, side.deckMove]);
  await page.locator('[data-site-side="rear"]').click();
  await page.waitForTimeout(1500);

  // ── the house by hand (2026-11-19) ────────────────────────────────────────
  const house = page.locator('[data-site-house][role="button"]');
  const dragEl = async (el: ReturnType<typeof page.locator>, dxFt: number, dyFt: number) => {
    await el.scrollIntoViewIfNeeded();
    const bb = await el.boundingBox();
    if (!bb) throw new Error("nothing to drag on screen");
    const k = await ftPerPx();
    const cx = bb.x + bb.width / 2;
    const cy = bb.y + bb.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(cx + (dxFt / k) * (i / 6), cy - (dyFt / k) * (i / 6));
    await page.mouse.up();
  };
  check("the house is a handle too", (await house.count()) === 1);
  check("the panel says the house can be dragged", /Drag the house on the site plan/.test((await page.locator("[data-site-house-how]").textContent()) ?? ""));
  const h0 = (JSON.parse(cursor()) as SitePlan).house.footprint!;
  was = cursor();
  await dragEl(house, 10, -4);
  now = await savedOnce(page, was);
  const h1 = (JSON.parse(now) as SitePlan).house;
  check("the house dragged 10 ft right and 4 toward the street: every footprint corner moved so", !!h1.footprint && h1.footprint.every((p, i) => Math.abs(p[0] - h0[i][0] - 10) < 0.6 && Math.abs(p[1] - h0[i][1] + 4) < 0.6), [h0[0], h1.footprint?.[0]]);
  check("…its setbacks read again (the left one from the footprint)", Math.abs(h1.leftFt - Math.min(...h1.footprint!.map((p) => p[0]))) < 0.11);
  await house.focus();
  was = cursor();
  await page.keyboard.press("ArrowLeft");
  now = await savedOnce(page, was);
  await page.waitForTimeout(1200);
  const h2 = (JSON.parse(cursor()) as SitePlan).house.footprint!;
  check("arrow key on the house: a foot left", Math.abs(h2[0][0] - h1.footprint![0][0] + 1) < 0.05, [h1.footprint![0], h2[0]]);
  was = cursor();
  await dragEl(house, 70, 0);
  now = await savedOnce(page, was);
  check("dragged across the right line: warned the house falls outside the lot", /Part of the house falls outside the lot/.test(await alerts()), await alerts());
  was = cursor();
  await dragEl(house, -79, 4);
  now = await savedOnce(page, was);
  check("…brought back: the warning goes", !/Part of the house falls outside the lot/.test(await alerts()), await alerts());

  // ── the property lines by hand (2026-11-19) ──────────────────────────────
  check("a handle on each of the lot's 4 corners, and one in the middle of each line", (await page.locator("[data-site-corner]").count()) === 4 && (await page.locator("[data-site-mid]").count()) === 4);
  check("the panel says how to adjust the lines", /Know the exact property lines/.test((await page.locator("[data-site-lines-how]").textContent()) ?? ""));
  const corner2 = page.locator('[data-site-corner="2"]');
  was = cursor();
  await dragEl(corner2, 10, 0);
  now = await savedOnce(page, was);
  const lot1 = (JSON.parse(now) as SitePlan).lot;
  check("the back-right corner dragged 10 ft right: (130, 200)", lot1.kind === "parcel" && Math.abs(lot1.ring[2][0] - 130) < 0.6 && Math.abs(lot1.ring[2][1] - 200) < 0.6, lot1.kind === "parcel" ? lot1.ring : lot1);
  check("…kept as adjusted by hand, the record's parcel number kept", lot1.kind === "parcel" && lot1.byHand === true && lot1.apn === "R-0000-TEST");
  check("…the panel says so", /adjusted by you/.test((await page.locator("[data-site-lot-said]").textContent()) ?? ""));
  const notes = (await page.locator("text=adjusted by the contractor").count()) > 0;
  check("…and the sheet's site notes say the lines were adjusted by the contractor", notes);
  const line0 = page.locator('[data-site-line="0"]');
  was = cursor();
  await line0.fill("125.5");
  await line0.press("Enter");
  now = await savedOnce(page, was);
  const lot2 = (JSON.parse(now) as SitePlan).lot;
  check("the street line typed 125.5 ft: its far corner moved along it", lot2.kind === "parcel" && Math.abs(lot2.ring[1][0] - 125.5) < 0.06 && Math.abs(lot2.ring[1][1]) < 0.06, lot2.kind === "parcel" ? lot2.ring : lot2);
  check("…and the drawing's label reads it", /125'-6" P\.L\./.test((await page.locator('[data-site-edge="0"]').textContent()) ?? ""), await page.locator('[data-site-edge="0"]').textContent());
  await page.locator('[data-site-mid="2"]').focus();
  was = cursor();
  await page.keyboard.press("Enter");
  now = await savedOnce(page, was);
  const lot3 = (JSON.parse(now) as SitePlan).lot;
  check("Enter on a line's middle handle: a fifth corner, in the middle of the back line", lot3.kind === "parcel" && lot3.ring.length === 5 && (await page.locator("[data-site-corner]").count()) === 5, lot3.kind === "parcel" ? lot3.ring : lot3);
  was = cursor();
  await dragEl(page.locator('[data-site-corner="3"]'), 0, 8);
  now = await savedOnce(page, was);
  const lot4 = (JSON.parse(now) as SitePlan).lot;
  check("…dragged 8 ft back: a bent back line, as a plat may have", lot4.kind === "parcel" && lot4.ring.length === 5 && Math.abs(lot4.ring[3][1] - 208) < 0.6, lot4.kind === "parcel" ? lot4.ring[3] : lot4);
  if (SHOTS) await svg.screenshot({ path: path.join(SHOTS, "05-lines.png") });
  was = cursor();
  await page.locator('[data-site-corner="3"]').dblclick();
  now = await savedOnce(page, was);
  const lot5 = (JSON.parse(now) as SitePlan).lot;
  check("double-clicked: the corner taken away again", lot5.kind === "parcel" && lot5.ring.length === 4 && (await page.locator("[data-site-corner]").count()) === 4);
  await page.emulateMedia({ media: "print" });
  const handlesPrinted = await page.locator("[data-site-lot-handles]").evaluate((el) => getComputedStyle(el).display);
  check("the lot's handles never print", handlesPrinted === "none", handlesPrinted);
  await page.emulateMedia({ media: "screen" });
  // A typed lot drawn by hand becomes the contractor's own.
  await page.getByRole("button", { name: "Type the lot instead" }).click();
  await page.waitForTimeout(1500);
  was = cursor();
  await dragEl(page.locator('[data-site-corner="1"]'), 3, 0);
  now = await savedOnce(page, was);
  const lot6 = (JSON.parse(now) as SitePlan).lot;
  check("a typed lot with a corner dragged: drawn by you, the sheet says as drawn by the contractor", lot6.kind === "parcel" && lot6.source === "measured" && /Drawn by you/.test((await page.locator("[data-site-lot-said]").textContent()) ?? "") && (await page.locator("text=as drawn by the contractor").count()) > 0, lot6);

  // ── while the cards are edited ───────────────────────────────────────────
  await page.locator("[data-plan-edit-toggle]").click();
  check("editing the plan set: the deck, the house and the lot's corners are not handles", (await page.locator('[data-site-deck][role="button"]').count()) === 0 && (await page.locator("[data-site-deck]").count()) === 1 && (await page.locator('[data-site-house][role="button"]').count()) === 0 && (await page.locator("[data-site-lot-handles]").count()) === 0);
  await page.locator("[data-plan-edit-toggle]").click();
  check("…and is one again after", (await page.locator('[data-site-deck][role="button"]').count()) === 1);

  // ── phone ─────────────────────────────────────────────────────────────────
  const small = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const sp = watch(await small.newPage());
  await sp.goto(`${BASE}${URL_PAGE}`, NAV);
  await sp.locator("[data-site-deck-tools]").waitFor({ timeout: 180_000 });
  // The page's code first: a screenshot taken before it hides the text cursor on the page as drawn by the server,
  // and React then reports the page as not matching (the walk's own doing, not the page's).
  await sp.waitForFunction(() => {
    const el = document.querySelector('[data-site-deck][role="button"]');
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, undefined, { timeout: 120_000 });
  const over = await sp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("phone: no sideways scroll", over <= 1, over);
  if (SHOTS) await sp.locator("[data-site-deck-tools]").screenshot({ path: path.join(SHOTS, "04-phone-panel.png") });

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 4));
  console.log(`stored plan at the end: ${JSON.stringify(stored()?.deckMove ?? null)}`);
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
