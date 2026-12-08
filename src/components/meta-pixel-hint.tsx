// THE SERVER'S WORD ON THE PERSON'S PIXEL (2026-11-18, lib/ads/pixelPick): `<meta name="jf-pixel">` on a page whose
// person the server knows — a signed-in company (the dashboard), a pending sign-up (the register page). The layout's
// Pixel snippet reads it first: that Pixel is the one initialised, and the browser is bound to it. React hoists the tag
// into <head>. Nothing when there is no Pixel to name.
import { PIXEL_HINT_NAME, isPixelId } from "@/lib/ads/pixelPick";

export function MetaPixelHint({ pixel }: { pixel: string | null | undefined }) {
  return isPixelId(pixel) ? <meta name={PIXEL_HINT_NAME} content={pixel} /> : null;
}
