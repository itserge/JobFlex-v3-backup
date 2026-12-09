// THE OPERATOR'S OWN SCREEN — /operator (2026-12-03)
//
// The AI Operator as an app of its own: the screen that is to go to the App Store (owner, 2026-12-02/03;
// components/v3/operator-app). The same conversation, engine, ears and voice as the Operator everyone has (the panel,
// /mobile-assistant-v1).
//
// TWO LOOKS, ONE SCREEN (owner, 2026-12-07 — "only for the mobile version"):
//   · on a PHONE it is the BOARD (operator-board): his night-sky design, every request a card that moves on its own,
//     several at once, one microphone to tap, and a sheet to review before anything changes;
//   · on a DESK it stays the Blueprint conversation (operator-app, owner 2026-12-06).
// Which one is decided here, from what the browser says it is (operator-app/look), so the right one is painted first.
// `?look=board` / `?look=talk` names one outright.
//
// WHO: platform admins only, "for admin for now, for tests" (lib/assistant/open operatorAppFor) — one rule, and
// only the owner opens it. Anyone else who has the Operator lands on the Operator they have.
// On a phone it IS their Operator (owner, 2026-12-03: "mobile still same interface on ai operator"): the AI Operator
// row and the dial button come here for them (components/v3/assistant/events operatorHref), and so does the
// handheld page itself. (`?talk=1`, the dial button's own link, asks the handheld page to listen; a browser gives the
// microphone only to a tap, so this screen opens at rest all the same.)
//
// Gates: the (mobile) group layout maps this URL to /dashboard/proposals (the page every office and pipeline role
// holds and the field crew does not) and applies the dashboard's role gate. Middleware only matches /dashboard and
// /admin, so the redirect-to-login is this page's own. Every tool is gated again inside the engine, per request.
// No plan card here: a platform admin's company is never paused; the card comes with opening it to everyone.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata, Viewport } from "next";
import { NoOrgError, UnauthorizedError, requireOrg } from "@/lib/orgContext";
import { operatorAppFor } from "@/lib/assistant/open";
import { serverBuild } from "@/lib/assistant/tap";
import { operatorLook } from "@/components/v3/operator-app/look";
import { OperatorBoard } from "@/components/v3/operator-app/operator-board";
import { OperatorDesk } from "@/components/v3/operator-app/operator-desk";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Operator · JobFlex",
  description: "Run your business by talking: ask, see it done, open the result.",
};

type Search = Promise<Record<string, string | string[] | undefined>>;

async function lookOf(searchParams: Search) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  return operatorLook({ userAgent: h.get("user-agent"), mobileHint: h.get("sec-ch-ua-mobile"), look: q.look });
}

export async function generateViewport({ searchParams }: { searchParams: Search }): Promise<Viewport> {
  const { look } = await lookOf(searchParams);
  return {
    width: "device-width",
    initialScale: 1,
    maximumScale: 1,
    viewportFit: "cover",
    // (the bar above the page takes the page's own ground: the board's night — operator-board.css --opb-night — or the
    // paper — src/app/globals.css --paper; a viewport cannot read a token)
    themeColor: look === "board" ? "#04050f" : "#f2f0eb",
    // The typing sheet stays above the on-screen keyboard where the browser supports it.
    interactiveWidget: "resizes-content",
  };
}

export default async function OperatorAppPage({ searchParams }: { searchParams: Search }) {
  let userId: string;
  try {
    userId = (await requireOrg()).user.id;
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect(`/auth/login?next=${encodeURIComponent("/operator")}`);
    if (err instanceof NoOrgError) redirect("/dashboard?error=forbidden");
    throw err;
  }
  if (!(await operatorAppFor(userId))) redirect("/mobile-assistant-v1");
  const { look, named } = await lookOf(searchParams);
  // (the board is told which version of the app it came from: it opens itself again when a newer one is live)
  return look === "board" ? <OperatorBoard build={serverBuild()} /> : <OperatorDesk named={named} />;
}
