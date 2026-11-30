import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { consentModeFor } from "@/lib/consent";
import { CONSENT_MOMENTS, countConsent, countryOf, type ConsentMoment } from "@/lib/consentStats";
import { withdrawCapiConsent } from "@/lib/ads/capi";
import { isBotUa } from "@/lib/traffic-visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// THE COOKIE BANNER'S MOMENTS (owner, 2026-11-30; lib/consentStats): the banner posts "shown" once per browser and
// each choice as it is made. Counted per day, country and model — nothing about the person is kept. The answer names
// the country (Vercel's header, two letters) so the page's own analytics event can carry it where analytics is
// allowed. A refusal by a signed-in company owner also takes the consent off what was kept for Meta's server events
// (lib/ads/capi withdrawCapiConsent), so "Do not sell or share" reaches the Purchase that Stripe brings later.
export async function POST(req: Request) {
  const country = countryOf(req.headers.get("x-vercel-ip-country"));
  const mode = consentModeFor(country);
  try {
    const raw = await req.text();
    if (raw.length > 120) return NextResponse.json({ country, mode });
    const body = JSON.parse(raw) as { ev?: unknown };
    const ev = typeof body.ev === "string" && (CONSENT_MOMENTS as readonly string[]).includes(body.ev) ? (body.ev as ConsentMoment) : null;
    if (ev && !isBotUa(req.headers.get("user-agent") ?? "")) {
      await countConsent(ev, mode, country);
      if (ev === "essential" || ev === "dns") {
        const session = await auth().catch(() => null);
        const userId = session?.user?.id;
        if (userId) {
          const owned = await db.membership.findMany({ where: { userId, role: "OWNER", organization: { deletedAt: null } }, select: { organizationId: true }, take: 5 }).catch(() => []);
          for (const m of owned) await withdrawCapiConsent(m.organizationId);
        }
      }
    }
  } catch {
    /* a count lost is a count lost — never an error to the page */
  }
  return NextResponse.json({ country, mode }, { headers: { "cache-control": "no-store" } });
}
