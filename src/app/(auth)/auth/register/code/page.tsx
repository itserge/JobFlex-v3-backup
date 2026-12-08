// /auth/register/code?k=… — the "Continue in browser" button in the code email
// (lib/signupOtp, 2026-10-10). It does what typing the code does, in whatever
// browser the mail app opened it: a new address goes on to the plan step of
// its sign-up, an address with an account is signed in. Same framed card as
// /auth/register/confirm.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ContinueWithCode } from "./continue-with-code";
import { linkDraftPixel } from "@/lib/signupOtp";
import { pixelLive } from "@/lib/ads/pixelPick";
import { keptPixel } from "@/lib/ads/visitorPixel";
import { MetaPixelHint } from "@/components/meta-pixel-hint";

export const metadata: Metadata = {
  title: "JobFlex · Continue",
  description: "Continue your JobFlex sign-up.",
  robots: { index: false },
};

export default async function CodeLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  /* THE SIGN-UP'S META PIXEL (2026-11-18, lib/ads/visitorPixel): the browser the mail app opens loads the Pixel the
     sign-up's first browser was bound to — read off the draft, nothing redeemed here. */
  const k = (await searchParams).k;
  const px = pixelLive() ? await keptPixel(await linkDraftPixel(typeof k === "string" ? k : null), "code link") : null;
  return (
    <>
      <MetaPixelHint pixel={px} />
      <Suspense fallback={null}>
        <ContinueWithCode />
      </Suspense>
    </>
  );
}
