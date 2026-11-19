// /thanksgiving — THE COMPLIMENTARY PLAN'S LANDING PAGE (owner, 2026-11-19: "build landing page url for this
// complimentary plan to advertise … say Thanksgiving complimentary plan … saying that even with this plan you can run
// your business"; lib/compPlan). The ONLY way into the plan: the sign-up form on this page (company name and email,
// a six-digit code — or Google) makes the account on the complimentary plan with no card and no plan step
// (actions/signupCheckout finishComplimentarySignup).
//
// Not in the sitemap and marked noindex: the page is reached from its ads, not from a search. Dynamic — it reads the
// offer's switch (Admin → Trials), the visit's campaign, a Google return (`?gsu=`) and the emailed button's return
// (`?signup=`).
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { detectInAppBrowser } from "@/lib/inAppBrowser";
import { readGoogleSignup } from "@/lib/googleSignup";
import { DISPOSABLE_EMAIL_MESSAGE, isDisposableEmail } from "@/lib/disposableEmail";
import { offerOpenNow, readCompOffer } from "@/lib/compPlan/server";
import { COMP_LANDING_PATH, COMP_OFFER_TITLE, compDay, compEndsAt } from "@/lib/compPlan/shared";
import { SITE_URL } from "@/lib/siteUrl";
import { storedTrialOffer } from "@/lib/trialOffer";
import { UTM_COOKIE, hasUtm, parseUtmCookie, pickFbclid, pickUtm } from "@/components/v3/landing-e/landing-variants";
import { CompLanding } from "@/components/v3/comp-landing/comp-landing";

export const dynamic = "force-dynamic";

const title = "Thanksgiving Complimentary plan — run your contracting business on JobFlex, free for 2 years";
const description = "Proposals, clients, calendar, your logo on everything and your numbers — free for two years, no card needed. Our Thanksgiving thank-you to contractors.";

export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  alternates: { canonical: `${SITE_URL}${COMP_LANDING_PATH}` },
  openGraph: { type: "website", url: `${SITE_URL}${COMP_LANDING_PATH}`, siteName: "JobFlex", title, description },
};

/* The form sits in the first screen on a phone: a tap into a field must not zoom the page. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

export default async function ThanksgivingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const jar = await cookies();
  const utmFromQuery = pickUtm(sp);
  const utm = hasUtm(utmFromQuery) ? utmFromQuery : parseUtmCookie(jar.get(UTM_COOKIE)?.value);
  const fbclid = pickFbclid(sp) ?? null;

  const offer = await readCompOffer();
  const open = offerOpenNow(offer);

  // The return from Google (lib/googleSignup googleSignupReturnUrl): the address Google proved, read here so the first
  // paint is already the company-name step.
  const gsu = typeof sp.gsu === "string" ? sp.gsu : null;
  let google: { handle: string; email: string; name: string } | null = null;
  let initialError: string | null = sp.gerr === "disposable" ? DISPOSABLE_EMAIL_MESSAGE : null;
  if (gsu) {
    const identity = await readGoogleSignup(gsu);
    if (identity && isDisposableEmail(identity.email)) initialError = DISPOSABLE_EMAIL_MESSAGE;
    else if (identity) google = { handle: gsu, email: identity.email, name: identity.name ?? "" };
    else initialError = "Your Google sign-in expired. Continue with Google again.";
  }

  // Somebody who already has a company here: the offer is a new company's.
  let account: string | null = null;
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (userId && session.user.principal !== "INFLUENCER") {
      const m = await db.membership.findFirst({ where: { userId, organization: { deletedAt: null } }, select: { id: true } });
      if (m && !google) account = session.user.email ?? "your account";
    }
  } catch {
    /* a session read hiccup: the page draws for a visitor */
  }
  // Signed in by the page's own Google button (its callbackUrl): the account is theirs already — on to the app.
  if (account && sp.from === "google") redirect("/dashboard");

  const now = new Date();
  return (
    <CompLanding
      title={COMP_OFFER_TITLE}
      open={open}
      closesOn={open && offer.closesAt ? compDay(offer.closesAt) : null}
      freeUntil={compDay(compEndsAt(now))}
      trialDays={storedTrialOffer().days}
      utm={hasUtm(utm) ? utm : null}
      fbclid={fbclid}
      google={google}
      signupToken={typeof sp.signup === "string" ? sp.signup.slice(0, 80) : null}
      account={account}
      initialError={initialError}
      inApp={detectInAppBrowser((await headers()).get("user-agent"))}
    />
  );
}
