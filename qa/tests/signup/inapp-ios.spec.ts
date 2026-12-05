// INSTAGRAM'S AND FACEBOOK'S BROWSER ON AN IPHONE (2026-12-04) — the two things that broke an ad's sign-up there.
//
// 1. THE LANDING'S PICTURE GREW AND SHRANK UNDER THE FINGER. Those browsers fold their own bar away while the page is
//    scrolled and bring it back; the web view is resized by it, and innerHeight and every viewport unit with it (svh
//    too). The first screen was sized from the live height. Here the window is made 80px taller while the page is
//    scrolled and put back: nothing in the first screen, and no picture under it, may change its size or its place.
//
// 2. THE SIGN-UP SHEET LEFT THE SCREEN WHEN A FIELD WAS TAPPED. An iPhone's keyboard does not shrink the page: it covers
//    its foot (visualViewport gets shorter) and the phone slides the page up under the glass to show the tapped field
//    (visualViewport.offsetTop). The keyboard is modelled that way — the slide worked out from where the field stood
//    when it took the focus — and then at its worst (the page slid by the keyboard's whole height). The sheet stays
//    open, the field and Start stay in the glass above the keyboard, the page does not scroll, nothing but the person
//    closes the sheet, every box typed into is 16px at least (under it an iPhone zooms in), and the sign-up reaches
//    Stripe's TEST Checkout.
//
// WebKit only (@webkit), with the two apps' user agents, 390×844 and 375×667. Requests to Meta never leave: the lab
// aborts them (config/forbidden.yaml) and the routes below answer them empty.
import { test, expect, open } from "../../lib/fixtures";
import { qaEmail } from "../../lib/otp";

test.use({ trace: "off" });

const UA = {
  instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 Instagram 385.0.0.26.88 (iPhone15,2; iOS 18_5; en_US; en; scale=3.00; 1179x2556; 742417859)",
  facebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 [FBAN/FBIOS;FBAV/512.0.0.41.106;FBBV/730000000;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5;FBRV/0]",
} as const;
const SIZES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
];
/** The app's bar, folded away while the page is scrolled. */
const BAR = 80;
/** The keyboard with its suggestion row. */
const KEYBOARD = 300;
const SHEET = 'section[aria-label="Create your JobFlex account"]';
const OUTSIDE = /facebook\.(com|net)|fbcdn\.net|posthog\.com|\/ingest\/|googletagmanager|google-analytics|accounts\.google|gstatic|googleapis/;

/** An iPhone's keyboard: visualViewport shorter by it, the page slid up to show the field that took the focus. */
const IOS_KEYBOARD = (px: number) => `(() => {
  const real = window.visualViewport;
  if (!real) return;
  const ev = new EventTarget();
  let kb = 0, pan = 0;
  const fake = {
    get width() { return real.width; }, get height() { return real.height - kb; },
    get offsetTop() { return pan; }, get offsetLeft() { return 0; },
    get pageTop() { return window.scrollY + pan; }, get pageLeft() { return 0; }, get scale() { return 1; },
    addEventListener: (t, f, o) => { ev.addEventListener(t, f, o); real.addEventListener(t, f, o); },
    removeEventListener: (t, f, o) => { ev.removeEventListener(t, f, o); real.removeEventListener(t, f, o); },
    dispatchEvent: (e) => ev.dispatchEvent(e),
  };
  Object.defineProperty(window, "visualViewport", { configurable: true, get: () => fake });
  const say = () => { ev.dispatchEvent(new Event("resize")); ev.dispatchEvent(new Event("scroll")); window.dispatchEvent(new Event("scroll")); };
  const typing = (el) => el instanceof HTMLInputElement && !["checkbox", "radio", "hidden", "button", "submit"].includes(el.type);
  window.__kbd = {
    get kb() { return kb; }, get pan() { return pan; }, firstPan: null,
    slide(to) { pan = Math.max(0, Math.min(kb, to)); say(); },
  };
  document.addEventListener("focusin", (e) => {
    if (!typing(e.target)) return;
    const r = e.target.getBoundingClientRect();
    setTimeout(() => {
      kb = ${px};
      const top = pan, bottom = pan + window.innerHeight - kb;
      if (r.bottom + 24 > bottom) pan = Math.min(kb, Math.round(r.bottom + 24 - (window.innerHeight - kb)));
      else if (r.top < top) pan = Math.max(0, Math.round(r.top - 24));
      if (window.__kbd.firstPan === null) window.__kbd.firstPan = pan;
      say();
    }, kb ? 0 : 120);
  }, true);
  document.addEventListener("focusout", () => {
    setTimeout(() => { if (typing(document.activeElement)) return; kb = 0; pan = 0; say(); }, 60);
  }, true);
})();`;

type Glass = { state: string | null; kb: number; pan: number; firstPan: number | null; seen: number; scrollY: number; field: { top: number; bottom: number } | null; start: { top: number; bottom: number } | null; sheet: { top: number; bottom: number } | null };

/** Where the sheet, the focused field and Start stand in the glass (what can be seen above the keyboard). */
const glass = (sel: string) => `(() => {
  const k = window.__kbd, vv = window.visualViewport;
  const sheet = document.querySelector(${JSON.stringify(sel)});
  const on = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top - k.pan), bottom: Math.round(r.bottom - k.pan) }; };
  const a = document.activeElement;
  return { state: sheet ? sheet.getAttribute("data-state") : null, kb: k.kb, pan: k.pan, firstPan: k.firstPan, seen: Math.round(vv.height), scrollY: Math.round(window.scrollY),
    field: a instanceof HTMLInputElement ? on(a) : null, start: on(sheet && sheet.querySelector("#step1Form #nextBtn")), sheet: on(sheet) };
})()`;

function expectInGlass(g: Glass, what: string) {
  expect(g.state, `${what}: the sheet is open`).toBe("open");
  expect(g.kb, `${what}: the keyboard is up`).toBe(KEYBOARD);
  expect(g.scrollY, `${what}: the page under the sheet has not scrolled`).toBe(0);
  expect(g.field, `${what}: a field holds the caret`).not.toBeNull();
  expect(g.field!.top, `${what}: the field's top is in the glass`).toBeGreaterThanOrEqual(0);
  expect(g.field!.bottom, `${what}: the field is above the keyboard`).toBeLessThanOrEqual(g.seen);
  expect(g.start!.top, `${what}: Start's top is in the glass`).toBeGreaterThanOrEqual(0);
  expect(g.start!.bottom, `${what}: Start is above the keyboard`).toBeLessThanOrEqual(g.seen + 1);
  expect(g.sheet!.top, `${what}: the sheet starts in the glass`).toBeGreaterThanOrEqual(0);
  expect(g.sheet!.bottom, `${what}: the sheet ends at the keyboard`).toBeLessThanOrEqual(g.seen + 1);
}

type Sizes = { key: string; w: number; h: number; y: number }[];
/** The first screen's parts and the pictures under it: their sizes, and where they stand in the page. */
const SIZES_JS = `(() => {
  const out = [];
  const add = (sel) => document.querySelectorAll(sel).forEach((el, i) => {
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 20) return;
    out.push({ key: sel + "#" + i, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, y: Math.round((r.top + window.scrollY) * 10) / 10 });
  });
  ["#hero .lp-fold-h1", "#hero .lp-mock-frame", "#hero [data-fit]", "#hero video", "#hero img", "#hero [data-cta='hero']", "#hero .lp-fold-gap", ".lp-how-shot img"].forEach(add);
  return out;
})()`;

for (const [app, userAgent] of Object.entries(UA)) {
  for (const viewport of SIZES) {
    const size = `${viewport.width}×${viewport.height}`;
    test.describe(`${app} on an iPhone, ${size}`, () => {
      test.use({ userAgent, viewport });

      for (const path of ["/?industry=deck", "/"]) {
        test(`landing ${path}: the app folding its bar resizes nothing @signup @webkit`, async ({ page }) => {
          await page.route(OUTSIDE, (r) => r.abort());
          await open(page, path, { settleMs: 1500 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(600);
          const before = (await page.evaluate(SIZES_JS)) as Sizes;
          expect(before.some((s) => s.key.startsWith("#hero [data-cta")), "the trial button is in the first screen").toBe(true);
          expect(before.some((s) => /lp-mock-frame|data-fit|video|img/.test(s.key)), "the first screen has its picture").toBe(true);
          const pinned = await page.evaluate(() => document.documentElement.style.getPropertyValue("--lp-fit-h"));
          expect(pinned, "the screen's height was read once").toBe(`${viewport.height}px`);

          const steps: [string, number, number][] = [
            ["scrolled, the bar folded", 240, viewport.height + BAR],
            ["further down, the bar folded", 1400, viewport.height + BAR],
            ["scrolled up, the bar back", 120, viewport.height],
            ["at the top, the bar folded", 0, viewport.height + BAR],
            ["at the top, the bar back", 0, viewport.height],
          ];
          for (const [what, y, h] of steps) {
            await page.evaluate((to) => window.scrollTo(0, to), y);
            await page.setViewportSize({ width: viewport.width, height: h });
            await page.waitForTimeout(450);
            expect(await page.evaluate(() => window.innerHeight), `${what}: the window is that tall`).toBe(h);
            const now = (await page.evaluate(SIZES_JS)) as Sizes;
            expect(now, what).toEqual(before);
          }
        });
      }

      test(`sign-up sheet: a tapped field keeps the sheet, the field and Start above the keyboard — then Stripe @signup @webkit @writes`, async ({ page }) => {
        test.setTimeout(5 * 60_000);
        await page.route(OUTSIDE, (r) => r.abort());
        await page.addInitScript(IOS_KEYBOARD(KEYBOARD));
        // From the ad's landing, by its button — the way the person came.
        await open(page, "/?industry=deck", { settleMs: 800 });
        await page.locator("#hero [data-cta='hero']").tap();
        await page.waitForURL(/\/auth\/register/, { timeout: 60_000 });
        await page.waitForFunction(() => (window as unknown as { __jfStep1?: { ready?: boolean } }).__jfStep1?.ready, null, { timeout: 60_000 });
        await page.waitForTimeout(1200);
        const sheet = page.locator(SHEET);
        await expect(sheet, "the sheet rests with the form in it").toHaveAttribute("data-state", "peek");

        await test.step("every box typed into is 16px at least", async () => {
          const small = await sheet.evaluate((el) =>
            [...el.querySelectorAll<HTMLInputElement>("input")]
              .filter((i) => !["checkbox", "radio", "hidden", "submit", "button"].includes(i.type) && i.getClientRects().length)
              .map((i) => ({ id: i.id || i.name, px: parseFloat(getComputedStyle(i).fontSize) }))
              .filter((i) => i.px < 16),
          );
          expect(small).toEqual([]);
        });

        await test.step("tap Company name", async () => {
          await sheet.locator("#company").tap();
          await page.waitForTimeout(900);
          const g = (await page.evaluate(glass(SHEET))) as Glass;
          expectInGlass(g, "Company name");
          expect(g.firstPan, "the field took the caret where the phone had no need to slide the page").toBe(0);
        });

        await test.step("the phone slides the page as far as it can", async () => {
          await page.evaluate((px) => (window as unknown as { __kbd: { slide(n: number): void } }).__kbd.slide(px), KEYBOARD);
          await page.waitForTimeout(700);
          expectInGlass((await page.evaluate(glass(SHEET))) as Glass, "slid by the keyboard's height");
          await page.evaluate(() => (window as unknown as { __kbd: { slide(n: number): void } }).__kbd.slide(0));
          await page.waitForTimeout(400);
        });

        await test.step("type, then the contact field", async () => {
          await page.keyboard.type("QA In-App Decks");
          await sheet.locator("#email").tap();
          await page.waitForTimeout(900);
          expectInGlass((await page.evaluate(glass(SHEET))) as Glass, "Email");
        });

        await test.step("a resize, a scroll and the keyboard going do not close the sheet", async () => {
          await page.evaluate(() => {
            window.dispatchEvent(new Event("resize"));
            window.dispatchEvent(new Event("scroll"));
            window.visualViewport?.dispatchEvent(new Event("resize"));
            window.visualViewport?.dispatchEvent(new Event("scroll"));
          });
          await page.setViewportSize({ width: viewport.width, height: viewport.height + BAR });
          await page.waitForTimeout(300);
          await page.setViewportSize(viewport);
          await page.waitForTimeout(300);
          await expect(sheet).toHaveAttribute("data-state", "open");
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.waitForTimeout(500);
          await expect(sheet, "the field lost the focus: the sheet stays").toHaveAttribute("data-state", "open");
          await expect(sheet.locator("#company")).toHaveValue("QA In-App Decks");
          const after = await page.evaluate(() => ({ y: window.scrollY, kb: (window as unknown as { __kbd: { kb: number } }).__kbd.kb, fitted: document.querySelector("[data-kb]") !== null }));
          expect(after, "the keyboard gone: the page where it stood, the layer its own box again").toEqual({ y: 0, kb: 0, fitted: false });
          const box = await sheet.boundingBox();
          expect(Math.round(box!.y + box!.height), "the sheet hangs from the screen's foot again").toBe(viewport.height);
        });

        await test.step("Start → Stripe's TEST Checkout", async () => {
          await sheet.locator("#email").tap();
          await page.waitForTimeout(500);
          await page.keyboard.type(qaEmail(`inapp-${app.slice(0, 2)}${viewport.width}`));
          await page.waitForTimeout(700);
          await sheet.locator("#step1Form #nextBtn").tap();
          // Straight to Stripe, or by the plan step where the server shows it.
          const plan = page.locator("section.plan-sheet.is-in .pw-go").filter({ visible: true }).first();
          await Promise.race([page.waitForURL(/checkout\.stripe\.com/, { timeout: 120_000 }), plan.waitFor({ timeout: 120_000 })]).catch(() => {});
          if (!/checkout\.stripe\.com/.test(page.url())) {
            test.skip(/not configured/i.test(await plan.innerText().catch(() => "")), "the server under test has no Stripe TEST key");
            await plan.tap();
            await page.waitForURL(/checkout\.stripe\.com/, { timeout: 120_000 });
          }
          expect(page.url(), "a TEST Checkout").toMatch(/cs_test_/);
        });
      });
    });
  }
}
