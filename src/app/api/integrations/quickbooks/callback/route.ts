// GET /api/integrations/quickbooks/callback — Intuit sends the owner back with a code and the QuickBooks company's
// id, realmId (2026-11-24, QuickBooks plan part 1). The code becomes the company's tokens, the company's name is
// read (one read), and the card opens on the setup questions. Connecting the same company again keeps the setup;
// another company starts it over. Intuit asks for a redirect, never a page, here.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireManager } from "@/lib/orgContext";
import { decryptSecret } from "@/lib/crypto/secretBox";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { QboApi, qboEnv, qboToken } from "@/lib/quickbooks/client";
import { countQboRead, qboConnectionFromTokens, qboOpenToUser, readQboConnection, writeQboConnection } from "@/lib/quickbooks/connection";

export const dynamic = "force-dynamic";

const safeEqual = (a: string, b: string) => a.length === b.length && a.split("").every((ch, i) => ch === b[i]);

export async function GET(req: NextRequest) {
  const env = qboEnv();
  const base = env ? new URL(env.redirectUri).origin : req.nextUrl.origin;
  const back = (status: string) => {
    const response = NextResponse.redirect(new URL(`/dashboard/settings?tab=integrations&sub=quickbooks&quickbooks=${status}`, base));
    response.cookies.set("jf_qbo_oauth", "", { path: "/api/integrations/quickbooks", maxAge: 0 });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  try {
    if (!env) return back("failed");
    const cookie = req.cookies.get("jf_qbo_oauth")?.value;
    const state = req.nextUrl.searchParams.get("state");
    if (!cookie || !state) return back("invalid_state");
    const saved = z.object({ state: z.string(), organizationId: z.string(), actorId: z.string(), expiresAt: z.number() }).parse(JSON.parse(decryptSecret(cookie)));
    const { organizationId, user } = await requireManager();
    if (!safeEqual(state, saved.state) || saved.expiresAt < Date.now() || saved.organizationId !== organizationId || saved.actorId !== user.id) return back("invalid_state");
    if (!(await qboOpenToUser(user.id))) return back("failed");
    if (req.nextUrl.searchParams.has("error")) return back("denied");
    const code = req.nextUrl.searchParams.get("code");
    const realmId = req.nextUrl.searchParams.get("realmId");
    if (!code || !realmId || !/^\d{1,32}$/.test(realmId)) return back("denied");
    const now = Date.now();
    const t = await qboToken(env, { grant_type: "authorization_code", code });
    const companyName = await new QboApi(env, realmId, t.access_token, countQboRead).companyName().catch(() => "");
    const before = await readQboConnection(organizationId);
    await writeQboConnection(
      organizationId,
      qboConnectionFromTokens(
        {
          realmId,
          companyName: companyName || "QuickBooks company",
          env: env.env,
          connectedAt: new Date(now).toISOString(),
          actorId: user.id,
          lastError: null,
          setup: before?.realmId === realmId ? before.setup : null,
        },
        t,
        now,
      ),
    );
    await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Connected QuickBooks — ${companyName || "the company"}${env.env === "sandbox" ? " (Intuit practice company)" : ""}`, meta: { area: "quickbooks" } });
    return back("connected");
  } catch {
    // No codes, tokens or QuickBooks answers in the log.
    return back("failed");
  }
}
