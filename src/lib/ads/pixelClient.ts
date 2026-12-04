// THE PAGE'S ONE PIXEL, FROM THE BROWSER'S SIDE (2026-11-18, lib/ads/pixelPick). The layout's snippet initialises one
// Pixel and leaves its id on window.__jfPixel; every event after the PageView goes through sendPixelEvent, which waits
// for that Pixel and sends to it BY ID (fbq trackSingle / trackSingleCustom) — an event never reaches an account the
// person is not bound to. Nothing happens where the Pixel is not on the page (preview, local, QA Lab).
//
// CONSENT (owner, 2026-11-30; lib/consent): no event without marketing consent AT THE MOMENT IT HAPPENS — an event that
// came up while marketing was off is dropped, never held for a later yes.
import { effectiveConsent } from "@/lib/consent";
import { isOutsidePage } from "@/lib/outsidePages";

type Fbq = (...args: unknown[]) => void;
type PixelWindow = Window & { __jfPixel?: string; fbq?: Fbq };

const STANDARD = new Set(["PageView", "Lead", "CompleteRegistration", "StartTrial", "Purchase", "Subscribe", "Contact", "ViewContent", "InitiateCheckout"]);
const COUNTED: Record<string, string> = { Lead: "Lead", StartTrial: "StartTrial" };

/** The Pixel this page initialised, or null before the snippet ran (or where there is none, or while marketing is
 *  refused). */
export function pagePixel(): string | null {
  if (typeof window === "undefined") return null;
  if (!effectiveConsent().marketing) return null;
  // A client's, homeowner's, crew member's or partner's page (lib/outsidePages): never, even in a tab that loaded it.
  if (isOutsidePage(window.location.pathname)) return null;
  const px = (window as PixelWindow).__jfPixel;
  return typeof px === "string" && /^\d{10,20}$/.test(px) ? px : null;
}

/** Calls `cb` with the page's Pixel once the snippet has initialised it — at once when it has, else within `waitMs`
 *  (the snippet waits for the map up to 3 s). Never called where the Pixel is not on the page. Returns a cancel. */
export function whenPixel(cb: (px: string, fbq: Fbq) => void, waitMs = 10_000): () => void {
  if (typeof window === "undefined") return () => undefined;
  let done = false;
  let timer = 0;
  const started = Date.now();
  const tick = () => {
    if (done) return;
    const px = pagePixel();
    const fbq = (window as PixelWindow).fbq;
    if (px && typeof fbq === "function") {
      done = true;
      cb(px, fbq);
      return;
    }
    if (Date.now() - started < waitMs) timer = window.setTimeout(tick, 200);
  };
  tick();
  return () => {
    done = true;
    window.clearTimeout(timer);
  };
}

/** One event to the page's Pixel only. `pixel`: the Pixel it must go to (a company's) — when the page's is another,
 *  nothing is sent (logged once). Resolves true when sent. */
export function sendPixelEvent(
  name: string,
  data?: Record<string, unknown>,
  opts: { eventId?: string; pixel?: string | null; waitMs?: number } = {},
): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (!effectiveConsent().marketing || isOutsidePage(window.location.pathname)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: boolean) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    whenPixel((px, fbq) => {
      if (opts.pixel && opts.pixel !== px) {
        console.info(`[metaPixel] ${name} held: this page's Pixel is ${px}, the company's is ${opts.pixel}`);
        finish(false);
        return;
      }
      const method = STANDARD.has(name) ? "trackSingle" : "trackSingleCustom";
      const args: unknown[] = [method, px, name, data ?? {}];
      if (opts.eventId) args.push({ eventID: opts.eventId });
      fbq(...args);
      const counted = COUNTED[name];
      if (counted) {
        try {
          navigator.sendBeacon("/api/pixel-beacon", JSON.stringify({ px, ev: counted }));
        } catch {
          /* the panel's count only */
        }
      }
      finish(true);
    }, opts.waitMs);
    // Not on the page (or never came): nothing sent.
    window.setTimeout(() => finish(false), (opts.waitMs ?? 10_000) + 400);
  });
}
