// GET /api/integrations/quickbooks/connect — the owner or a manager sends JobFlex to Intuit to be authorized on the
// shop's QuickBooks company (2026-11-24, QuickBooks plan part 1). The OAuth state rides in an encrypted cookie with
// the workspace and the person, as Ramp's does; the callback checks all three. While the Intuit app is on its
// practice side (QUICKBOOKS_ENV=sandbox), only JobFlex staff may start it.
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireManager } from "@/lib/orgContext";
import { encryptSecret, isSecretBoxConfigured } from "@/lib/crypto/secretBox";
import { qboAuthorizeUrl, qboEnv } from "@/lib/quickbooks/client";
import { qboOpenToUser } from "@/lib/quickbooks/connection";
import { MINUTE, rateLimitShared } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { organizationId, user } = await requireManager();
    const env = qboEnv();
    if (!env || !isSecretBoxConfigured()) return NextResponse.json({ error: "QuickBooks is not switched on for this platform yet." }, { status: 403 });
    if (!(await qboOpenToUser(user.id))) return NextResponse.json({ error: "QuickBooks is not open to every shop yet." }, { status: 403 });
    if (!(await rateLimitShared(`qbo:oauth:${user.id}`, 10, 10 * MINUTE)).ok) return NextResponse.json({ error: "Please wait before connecting again." }, { status: 429 });
    const redirect = new URL(env.redirectUri);
    if (req.nextUrl.origin !== redirect.origin) return NextResponse.redirect(new URL("/api/integrations/quickbooks/connect", redirect.origin));
    const state = crypto.randomBytes(32).toString("base64url");
    const response = NextResponse.redirect(qboAuthorizeUrl(env, state));
    response.cookies.set("jf_qbo_oauth", encryptSecret(JSON.stringify({ state, organizationId, actorId: user.id, expiresAt: Date.now() + 10 * MINUTE })), {
      httpOnly: true,
      sameSite: "lax",
      secure: redirect.protocol === "https:",
      path: "/api/integrations/quickbooks",
      maxAge: 600,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "Sign in as a workspace owner or manager to connect QuickBooks." }, { status: 401 });
  }
}
