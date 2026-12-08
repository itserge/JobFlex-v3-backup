// THE MODEL SWITCH, ON THE SERVER (2026-11-25). The rules are ./openaiModels (pure) and the reader every model call
// asks is ./openai (resolveOpenAIModel); this file is the two things that need the database and the session: the
// stored switch, and whether the request in hand is a platform admin's. ./openai imports it lazily, so a logic
// check that never touches a database never loads it.
//
// The switch is one SyncState row (`platform:ai-models`) — no table of its own, as the integrations report
// (lib/integrationsHealth) is.
import { db } from "@/lib/db";
import { MODEL_SWITCH_KEY, SWITCH_BEFORE, cleanSwitch, type ModelSwitch } from "./openaiModels";

/** The stored switch; "before" when nothing was ever saved. Throws when the database does (the caller keeps the
 *  last switch it could read). */
export async function loadModelSwitch(): Promise<ModelSwitch> {
  const row = await db.syncState.findUnique({ where: { key: MODEL_SWITCH_KEY }, select: { cursor: true } });
  if (!row) return SWITCH_BEFORE;
  try {
    return cleanSwitch(JSON.parse(row.cursor));
  } catch {
    return SWITCH_BEFORE;
  }
}

export async function saveModelSwitch(next: ModelSwitch): Promise<ModelSwitch> {
  const value = cleanSwitch(next);
  const cursor = JSON.stringify(value);
  await db.syncState.upsert({ where: { key: MODEL_SWITCH_KEY }, create: { key: MODEL_SWITCH_KEY, cursor }, update: { cursor } });
  return value;
}

/* Whether a signed-in user is a platform admin, remembered for a minute: with the switch on "admins only" every
   model call asks, and one estimate makes several. Revoking the flag takes that minute to reach here — it decides
   which model answers, never what anyone may see or do. */
const ADMIN_TTL_MS = 60_000;
const adminSeen = new Map<string, { admin: boolean; until: number }>();

/**
 * IS THIS REQUEST A PLATFORM ADMIN'S? The two doors requirePlatformAdmin knows (lib/orgContext): the admin
 * console's own sign-in (the `jf_admin` cookie) and a session whose user carries the flag. Outside a request — a
 * cron, a webhook, work finishing after the response — there is no cookie and no session, and the answer is no.
 * Never throws.
 */
export async function requestIsPlatformAdmin(): Promise<boolean> {
  try {
    const { readAdminCookie } = await import("@/lib/adminAuth");
    if (await readAdminCookie()) return true;
  } catch {
    /* no cookie to read: the session is the other door */
  }
  try {
    const { auth } = await import("@/lib/auth");
    const session = await auth();
    const id = session?.user?.id;
    if (!id || session.user.principal === "INFLUENCER") return false;
    const now = Date.now();
    const hit = adminSeen.get(id);
    if (hit && hit.until > now) return hit.admin;
    const row = await db.user.findUnique({ where: { id }, select: { isPlatformAdmin: true } });
    const admin = Boolean(row?.isPlatformAdmin);
    if (adminSeen.size > 500) adminSeen.clear();
    adminSeen.set(id, { admin, until: now + ADMIN_TTL_MS });
    return admin;
  } catch {
    return false;
  }
}
