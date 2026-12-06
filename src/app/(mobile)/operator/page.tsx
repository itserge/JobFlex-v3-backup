// THE OPERATOR'S OWN SCREEN — /operator (2026-12-03)
//
// The AI Operator as an app of its own: the screen that is to go to the App Store (owner, 2026-12-02/03;
// components/v3/operator-app). Its look is the Stage, in Blueprint (owner, 2026-12-06 — it replaced the night-glass
// screen of his two demos). The same conversation, engine, ears and voice as the Operator everyone has (the panel,
// /mobile-assistant-v1) — shown one request at a time, each a card that opens the real record.
//
// WHO: platform admins only, "for admin for now, for tests" (lib/assistant/open operatorAppFor) — one rule, and
// only the owner opens it. Anyone else who has the Operator lands on the Operator they have.
// On a phone it IS their Operator (owner, 2026-12-03: "mobile still same interface on ai operator"): the AI Operator
// row and the dial button come here for them (components/v3/assistant/events operatorHref), and so does the
// handheld page itself. `?talk=1` — the dial button on another page, tapped — opens it listening.
//
// Gates: the (mobile) group layout maps this URL to /dashboard/proposals (the page every office and pipeline role
// holds and the field crew does not) and applies the dashboard's role gate. Middleware only matches /dashboard and
// /admin, so the redirect-to-login is this page's own. Every tool is gated again inside the engine, per request.
// No plan card here: a platform admin's company is never paused; the card comes with opening it to everyone.

import { redirect } from "next/navigation";
import type { Metadata, Viewport } from "next";
import { NoOrgError, UnauthorizedError, requireOrg } from "@/lib/orgContext";
import { operatorAppFor } from "@/lib/assistant/open";
import { OperatorApp } from "@/components/v3/operator-app/operator-app";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Operator · JobFlex",
  description: "Run your business by talking: ask, see it done, open the result.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  // (the paper — src/app/globals.css --paper; a viewport cannot read a token)
  themeColor: "#f2f0eb",
  // The typing sheet stays above the on-screen keyboard where the browser supports it.
  interactiveWidget: "resizes-content",
};

export default async function OperatorAppPage({ searchParams }: { searchParams: Promise<{ talk?: string | string[] }> }) {
  const sp = await searchParams;
  let userId: string;
  try {
    userId = (await requireOrg()).user.id;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect(`/auth/login?next=${encodeURIComponent("/operator")}`);
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (!(await operatorAppFor(userId))) redirect("/mobile-assistant-v1");
  return <OperatorApp talk={sp.talk === "1"} />;
}
