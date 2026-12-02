// WHERE THE COOKIE STRIP MAY STAND, AND WHO NEVER SEES IT (owner, 2026-11-30; cookie-banner.tsx). Plain DOM reads —
// no page has to know about the strip: it finds what already holds the bottom edge and stands above it.

/** localStorage: this browser has been counted as "shown" (lib/consentStats). */
export const SEEN_KEY = "jf_cb_seen";
/** localStorage: the strip has opened once on the signed-in pages; it does not open there by itself again. */
const APP_KEY = "jf_cb_app";

/** The pages a signed-in person works in. There the strip opens once; the public pages show it until a choice. */
const APP_PREFIXES = ["/dashboard", "/admin", "/mobile-", "/v3", "/studio", "/influencer", "/trade-services"];

/** False when this is a signed-in page that has shown the strip before; marks the first time. */
export function onceInApp(path: string): boolean {
  if (!APP_PREFIXES.some((p) => path === p || path.startsWith(p.endsWith("-") ? p : p + "/"))) return true;
  try {
    if (window.localStorage.getItem(APP_KEY)) return false;
    window.localStorage.setItem(APP_KEY, "1");
  } catch {
    /* storage blocked: shown on each load there */
  }
  return true;
}

// Search and social robots, link previews, page testers. An automated browser (navigator.webdriver) is the demo
// films' recorder and the QA Lab — neither is a visitor.
const ROBOT_UA = /\bbot\b|bot\/|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|whatsapp|telegram|slackbot|discordbot|linkedinbot|twitterbot|pinterest|embedly|preview|headless|lighthouse|pagespeed|gtmetrix|prerender|phantomjs|puppeteer|playwright|selenium/i;

/** The strip never opens by itself here: a robot, an automated browser, a page inside a frame. */
export function bannerOff(): boolean {
  try {
    if (navigator.webdriver) return true;
    if (ROBOT_UA.test(navigator.userAgent || "")) return true;
    if (window.self !== window.top) return true;
  } catch {
    return true; // a frame we may not look out of
  }
  return false;
}

/** One of the strip's moments to api/consent; resolves the visitor's country (two letters, "" when unknown). */
export async function noteConsentMoment(ev: "shown" | "accept" | "essential" | "dns"): Promise<string> {
  try {
    const r = await fetch("/api/consent", { method: "POST", body: JSON.stringify({ ev }), keepalive: true, credentials: "same-origin" });
    const j = (await r.json()) as { country?: unknown };
    return typeof j.country === "string" && /^[A-Z]{2}$/.test(j.country) && j.country !== "ZZ" ? j.country : "";
  } catch {
    return "";
  }
}

const visiblePart = (r: DOMRect, vh: number) => Math.min(r.bottom, vh) - Math.max(r.top, 0);

/** The positioned box that holds `node` at the bottom edge: the outermost fixed / sticky / absolute element between
 *  the node and its nearest fixed-or-sticky ancestor that shows on less than 90% of the screen's height (a sheet
 *  inside a full-screen layer is the sheet, not the layer). Null when the node is ordinary page content. */
function holder(node: Element, self: Element, vh: number): Element | null {
  let found: Element | null = null;
  let pinned = false;
  for (let el: Element | null = node; el && el !== document.documentElement && el !== document.body; el = el.parentElement) {
    if (el === self) return null;
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" || pos === "sticky" || pos === "absolute") {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && visiblePart(r, vh) < vh * 0.9) found = el;
    }
    if (pos === "fixed" || pos === "sticky") {
      pinned = true;
      break;
    }
  }
  return pinned ? found : null;
}

/** The y above which the bottom of the screen is free between `left` and `right`: the screen's height when nothing
 *  holds the bottom edge, else the top of what does (a sticky bar, a sheet, a tab bar, a floating button — stacked
 *  ones too). */
export function bottomFloor(self: Element, left: number, right: number, vh: number): number {
  let floor = vh;
  const xs = [left + 14, (left + right) / 2, right - 14];
  for (let pass = 0; pass < 4; pass++) {
    let next = floor;
    for (const x of xs) {
      for (const node of document.elementsFromPoint(x, floor - 5)) {
        const box = holder(node, self, vh);
        if (!box) continue;
        const r = box.getBoundingClientRect();
        if (r.bottom >= floor - 3 && r.top > 0 && r.top < next) next = r.top;
      }
    }
    if (next >= floor) break;
    floor = next;
  }
  return floor;
}

/** What the strip must not cover when it opens: the page's main button (the landings' trial button, a form's submit),
 *  a form's fields, and anything a page marks `data-cookie-keep`. */
const KEPT = 'a[data-cta], .lp-trial-cta, button[type="submit"], input:not([type="hidden"]), textarea, select, [data-cookie-keep]';

/** The page's main buttons alone (the landings' trial button): what the strip may stand right above. */
const MAIN = "a[data-cta], .lp-trial-cta";

/** On a client's page (lib/outsidePages) every button and the signature box are kept clear — Accept, Sign, Pay. */
const KEPT_OUTSIDE = `${KEPT}, button, [role="button"], a[class*="btn"], canvas`;

/** True when a strip between y `top` and `bottom` (x `left`…`right`) would lie over one of those, as the page stands.
 *  `everyButton`: the wider list of a client's page. */
export function coversKept(self: Element, left: number, right: number, top: number, bottom: number, everyButton = false): boolean {
  return under(self, everyButton ? KEPT_OUTSIDE : KEPT, left, right, top, bottom).length > 0;
}

/** The page's main buttons (MAIN) that a strip between y `top` and `bottom` would lie over. */
export function mainButtonsUnder(self: Element, left: number, right: number, top: number, bottom: number): Element[] {
  return under(self, MAIN, left, right, top, bottom);
}

/** True while `el` is on the page and a strip between those edges would lie over it. */
export function overlaps(el: Element, left: number, right: number, top: number, bottom: number): boolean {
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width >= 8 && r.height >= 8 && r.bottom > top && r.top < bottom && r.right > left && r.left < right;
}

function under(self: Element, selector: string, left: number, right: number, top: number, bottom: number): Element[] {
  const hit: Element[] = [];
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (self.contains(el) || !overlaps(el, left, right, top, bottom)) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) continue;
    hit.push(el);
  }
  return hit;
}
