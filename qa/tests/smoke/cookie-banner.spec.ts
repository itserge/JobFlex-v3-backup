// THE COOKIE NOTICE ON A FIRST VISIT (owner, 2026-11-30 / 2026-12-01; EU / EEA / UK / CH only since 2026-12-02): a
// clean browser — no cookies, nothing pressed, nothing scrolled — opens the home page and the deck landing on a laptop
// (1440×900) and a phone (390×844). From an opt-in country (jf_region=optin, as the middleware writes it for Germany)
// the strip must be on screen within a second of the page's first content, over nothing the visitor came for (the
// trial button), and gone for good once a choice is made; from anywhere else (the US) it never opens
// (components/consent/cookie-banner.tsx).
//
// Every other QA test answers the notice up front (lib/fixtures) so it never covers a control; this one opens its own
// contexts without that answer. An automated browser never sees the strip (cookie-banner-place.ts bannerOff:
// navigator.webdriver), so the flag is hidden here, as it is on a visitor's phone. Nothing reaches Meta or PostHog,
// and the strip's counter (api/consent) is answered here, so a run against production counts nothing.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../../lib/fixtures";
import { baseUrl } from "../../lib/env";
import { bypassHeaders } from "../../lib/vercel";
import { qaConfig } from "../../lib/config";

const SIZES = {
  laptop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
} as const;
const PAGES = [["the home page", "/"], ["the deck landing", "/?industry=deck"]] as const;
/** Ms from the first contentful paint to the strip on screen. A dev server hydrates far slower than a build. */
const BUDGET = process.env.QA_SERVER_KIND === "dev" ? 4000 : 1000;

async function cleanContext(browser: Browser, size: keyof typeof SIZES, region: "optin" | "notice"): Promise<BrowserContext> {
  const origin = new URL(baseUrl()).origin;
  const ctx = await browser.newContext({ ...SIZES[size], locale: "en-US", ignoreHTTPSErrors: true });
  // The model the middleware stores from the visitor's country (lib/consent) — set up front, so the run does not
  // depend on where the test machine is.
  await ctx.addCookies([{ name: "jf_region", value: region, url: origin }]);
  const block = qaConfig().blockThirdParty.map((r) => new RegExp(r, "i"));
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith(origin)) {
      const p = new URL(url).pathname;
      if (p === "/api/consent") return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"country":"US"}' });
      if (p.startsWith("/ingest/")) return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      return route.fallback({ headers: { ...req.headers(), ...bypassHeaders() } });
    }
    if (block.some((r) => r.test(url))) return route.fulfill({ status: 204, body: "" });
    return route.fallback();
  });
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false, configurable: true });
    const w = window as unknown as { __cb: { fcp: number | null; seen: number | null } };
    w.__cb = { fcp: null, seen: null };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name === "first-contentful-paint") w.__cb.fcp = e.startTime;
      }).observe({ type: "paint", buffered: true });
    } catch { /* no paint timing: measured from the navigation */ }
    const t = window.setInterval(() => {
      const el = document.querySelector("[data-cookie-banner]");
      if (!el) return;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.visibility !== "hidden" && Number(cs.opacity) > 0.9 && r.top >= 0 && r.bottom <= window.innerHeight) {
        w.__cb.seen = performance.now();
        window.clearInterval(t);
      }
    }, 16);
  });
  return ctx;
}

/** The strip as it stands: visible, wholly on screen, the topmost thing at its own points, and what it lies over. */
function stripState(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector("[data-cookie-banner]");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pts: [number, number][] = [[r.left + 10, r.top + 10], [r.right - 10, r.top + 10], [(r.left + r.right) / 2, (r.top + r.bottom) / 2], [r.left + 10, r.bottom - 10], [r.right - 10, r.bottom - 10]];
    const hidden = pts.filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !(e && el.contains(e)); }).length;
    const cta: string[] = [];
    for (const k of Array.from(document.querySelectorAll("a[data-cta], .lp-trial-cta"))) {
      const b = k.getBoundingClientRect();
      if (b.width < 8 || b.height < 8 || b.bottom <= 0 || b.top >= window.innerHeight) continue;
      if (b.bottom > r.top && b.top < r.bottom && b.right > r.left && b.left < r.right) cta.push((k.textContent || "").trim().slice(0, 40));
    }
    const w = window as unknown as { __cb: { fcp: number | null; seen: number | null } };
    return { side: el.getAttribute("data-side"), hiddenPoints: hidden, overCta: cta, fcp: w.__cb.fcp, seen: w.__cb.seen };
  });
}

test.describe("cookie notice on a first visit", () => {
  for (const [label, path] of PAGES) {
    for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
      test(`${label} shows no cookie notice outside the EU, ${size} @smoke @webkit`, async ({ browser, request }) => {
        await request.get(baseUrl() + path, { headers: bypassHeaders() }).catch(() => {});
        const ctx = await cleanContext(browser, size, "notice");
        try {
          const page = await ctx.newPage();
          const resp = await page.goto(baseUrl() + path, { waitUntil: "load", timeout: 120_000 });
          expect(resp?.status()).toBe(200);
          await page.waitForTimeout(2500);
          await expect(page.locator("[data-cookie-banner]"), "no strip for a visitor outside the EU / EEA / UK / CH").toHaveCount(0);
        } finally {
          await ctx.close();
        }
      });

      test(`${label} shows the cookie notice within a second in the EU, ${size} @smoke @webkit`, async ({ browser, request }) => {
        // Warm the page first (a dev server compiles it on the first request); the measured visit is still the
        // browser's first — a fresh context with no cookies.
        await request.get(baseUrl() + path, { headers: bypassHeaders() }).catch(() => {});
        const ctx = await cleanContext(browser, size, "optin");
        try {
          const page = await ctx.newPage();
          const resp = await page.goto(baseUrl() + path, { waitUntil: "load", timeout: 120_000 });
          expect(resp?.status()).toBe(200);
          await expect.poll(async () => (await stripState(page))?.seen ?? null, { message: "the strip comes on screen by itself", timeout: 10_000 }).not.toBeNull();
          await page.waitForTimeout(1600); // past the strip's last settle (cookie-banner.tsx: +350 ms, +1300 ms)
          const s = await stripState(page);
          expect(s, "the strip is on the page").not.toBeNull();
          const after = Math.round((s!.seen ?? 0) - (s!.fcp ?? 0));
          test.info().annotations.push({ type: "cookie-notice", description: `${size} ${path}: ${s!.side}, on screen ${after} ms after first content` });
          expect(after, `on screen within ${BUDGET} ms of the first content`).toBeLessThanOrEqual(BUDGET);
          expect(s!.hiddenPoints, "nothing lies over the strip").toBe(0);
          expect(s!.overCta, "the strip leaves the trial button clear").toEqual([]);

          // A choice ends it: gone at once and on the next load.
          await page.locator('[data-cookie-banner] [data-consent="essential"]').first().click();
          await expect(page.locator("[data-cookie-banner]")).toHaveCount(0);
          await page.reload({ waitUntil: "load" });
          await page.waitForTimeout(1500);
          await expect(page.locator("[data-cookie-banner]"), "a choice made stays made").toHaveCount(0);
        } finally {
          await ctx.close();
        }
      });
    }
  }
});
