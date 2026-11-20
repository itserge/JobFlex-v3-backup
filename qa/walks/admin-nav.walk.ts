// THE PLATFORM CONSOLE'S SIDEBAR IN COLOUR (owner, 2026-11-20: "lots of button pages … hard to find button because
// all in one color black and white, make smart" — admin-shell/admin-nav ADMIN_KINDS), walked on a stand as the
// platform admin:
//   · every row draws its icon (two rows once drew nothing) on a square in the colour of its kind;
//   · no row grew — 39px each, open and folded — and no name is cut;
//   · the open page's row is the one in the plate; pointing at a row lifts it as before;
//   · the key under the list names every colour; the folded rail hides it and keeps the squares;
//   · the phone drawer wears the same squares on thumb-sized rows.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/admin-nav.walk.ts
// Wants on the stand: QA_BASE_URL and an owner who is a platform admin.
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { ADMIN_KINDS, ADMIN_KIND_LABEL, ADMIN_NAV_SECTIONS } from "../../src/components/v3/admin-shell/admin-nav";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 240_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
const ROWS = ADMIN_NAV_SECTIONS.flatMap((s) => s.items);
/** What the stylesheet must paint for each kind (admin-shell.module.css `--kind-*`; ink and blueprint are the house tokens). */
const PAINT: Record<string, string> = {
  overview: "rgb(10, 10, 10)", traffic: "rgb(24, 84, 160)", growth: "rgb(217, 120, 15)", users: "rgb(139, 85, 221)",
  money: "rgb(36, 107, 53)", messages: "rgb(14, 152, 166)", lost: "rgb(181, 42, 34)", setup: "rgb(255, 255, 255)",
};

/** Every row as the page drew it. */
const read = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".sb-scroll .sb-link")].map((l) => {
      const tile = l.querySelector<HTMLElement>("span");
      const use = l.querySelector("use");
      const symbol = document.getElementById((use?.getAttribute("href") ?? "").slice(1));
      const lbl = l.querySelector<HTMLElement>(".sb-lbl");
      const svg = l.querySelector("svg");
      return {
        href: l.getAttribute("href") ?? "",
        kind: l.dataset.kind ?? "",
        height: l.offsetHeight,
        tile: tile ? `${tile.offsetWidth}x${tile.offsetHeight}` : "none",
        paint: tile ? getComputedStyle(tile).backgroundColor : "",
        ink: svg ? getComputedStyle(svg).color : "",
        drawn: !!symbol && symbol.children.length > 0,
        cut: !!lbl && lbl.scrollWidth > lbl.clientWidth,
        active: l.classList.contains("active"),
      };
    }),
  );

async function main() {
  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) { console.log(`skip — ${signed.note}`); return; }

    // ── the desk, tall enough to hold the whole list ──
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 2500 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin/revenue`, NAV);
    if (!/\/admin\/revenue/.test(page.url())) { console.log("skip — the stand's owner is not a platform admin"); return; }
    await page.locator("aside.sb").waitFor({ timeout: 240_000 });
    await page.waitForTimeout(1500);
    const rows = await read(page);
    check("every row of the map is drawn", rows.length === ROWS.length, `${rows.length} of ${ROWS.length}`);
    check("…in the map's order, each with its kind", JSON.stringify(rows.map((r) => [r.href, r.kind])) === JSON.stringify(ROWS.map((r) => [r.href, r.kind])));
    check("every row's icon is really drawn", rows.every((r) => r.drawn), rows.filter((r) => !r.drawn).map((r) => r.href));
    check("every icon sits on a 26px square", rows.every((r) => r.tile === "26x26"), [...new Set(rows.map((r) => r.tile))]);
    check("the square is painted the colour of the row's kind", rows.every((r) => r.paint === PAINT[r.kind]), rows.filter((r) => r.paint !== PAINT[r.kind]).map((r) => `${r.href} ${r.paint}`));
    check("a white icon on a colour, an ink one on the white square", rows.every((r) => r.ink === (r.kind === "setup" ? "rgb(10, 10, 10)" : "rgb(255, 255, 255)")), [...new Set(rows.map((r) => `${r.kind} ${r.ink}`))]);
    check("no row grew: 39px each", rows.every((r) => r.height === 39), [...new Set(rows.map((r) => r.height))]);
    check("no name is cut", rows.every((r) => !r.cut), rows.filter((r) => r.cut).map((r) => r.href));
    check("the open page's row is the lit one, alone", JSON.stringify(rows.filter((r) => r.active).map((r) => r.href)) === '["/admin/revenue"]', rows.filter((r) => r.active).map((r) => r.href));
    const plate = await page.evaluate(() => {
      const p = document.getElementById("sbIndicator")!.getBoundingClientRect();
      const l = document.querySelector(".sb-link.active")!.getBoundingClientRect();
      return Math.abs(p.top - l.top) < 2 && Math.abs(p.height - l.height) < 2;
    });
    check("the plate frames that row", plate);

    // ── the key ──
    const key = page.locator('[aria-label="What the colors mean"]');
    const words = await key.locator("li").evaluateAll((els) => els.map((e) => ({ kind: (e as HTMLElement).dataset.kind ?? "", text: (e.textContent ?? "").trim(), paint: getComputedStyle(e.querySelector("span")!).backgroundColor, cut: e.scrollWidth > e.clientWidth })));
    check("the key names every kind in plain words", JSON.stringify(words.map((w) => [w.kind, w.text])) === JSON.stringify(ADMIN_KINDS.map((k) => [k, ADMIN_KIND_LABEL[k]])), words);
    check("…each beside its own colour", words.every((w) => w.paint === PAINT[w.kind]), words);
    check("…and none of its words are cut", words.every((w) => !w.cut), words.filter((w) => w.cut));
    await shot(page, "admin-nav-open");

    // ── pointing at a row lifts it, as before ──
    const payouts = page.locator('.sb-link[href="/admin/payouts"]');
    await payouts.hover();
    await page.waitForTimeout(350);
    check("a row pointed at takes its ink frame", (await payouts.evaluate((e) => getComputedStyle(e).borderTopColor)) === "rgb(10, 10, 10)");
    check("…and its square keeps its colour", (await payouts.locator("span").first().evaluate((e) => getComputedStyle(e).backgroundColor)) === PAINT.money);

    // ── folded to the rail ──
    await page.locator(".sb-fold").click();
    await page.waitForTimeout(900);
    const rail = await read(page);
    check("the rail keeps every square and its colour", rail.length === ROWS.length && rail.every((r) => r.tile === "26x26" && r.paint === PAINT[r.kind]));
    check("…on rows no taller than before", rail.every((r) => r.height <= 40), [...new Set(rail.map((r) => r.height))]);
    check("the rail hides the key", !(await key.isVisible()));
    await page.locator('.sb-link[href="/admin/revenue/failed-payments"]').hover();
    await page.waitForTimeout(300);
    check("a square pointed at says the row's name", ((await page.locator(".sb-tip").textContent().catch(() => "")) ?? "").trim() === "Failed payments");
    await shot(page, "admin-nav-rail");
    await page.locator(".sb-fold").click(); // the console's own cookie: leave it open, as it was found
    await page.waitForTimeout(600);
    check("unfolded, the key is back", await key.isVisible());
    await ctx.close();

    // ── the phone drawer ──
    const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 400, height: 900 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(`${BASE}/admin/revenue`, NAV);
    await pp.locator("#navBurger").waitFor({ timeout: 240_000 });
    await pp.waitForTimeout(1500);
    await pp.locator("#navBurger").click();
    await pp.waitForTimeout(900);
    const drawer = await read(pp);
    check("the drawer wears the same squares", drawer.length === ROWS.length && drawer.every((r) => r.tile === "26x26" && r.paint === PAINT[r.kind] && r.drawn));
    check("…on rows a thumb can hit (44px or more)", drawer.every((r) => r.height >= 44), [...new Set(drawer.map((r) => r.height))]);
    check("…with no name cut", drawer.every((r) => !r.cut), drawer.filter((r) => r.cut).map((r) => r.href));
    await pp.locator('[aria-label="What the colors mean"]').scrollIntoViewIfNeeded();
    check("…and the key under them", await pp.locator('[aria-label="What the colors mean"]').isVisible());
    check("the page does not scroll sideways", await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await shot(pp, "admin-nav-phone");
    await phone.close();
  } finally {
    await browser.close();
    console.log(bad ? `admin-nav walk: ${bad} FAILED, ${good} ok` : `admin-nav walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
