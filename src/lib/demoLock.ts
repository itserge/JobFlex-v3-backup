// THE INVESTORS' LOOK-ONLY VISIT (owner, 2026-12-10: "add to the investors link … the option to go and look at the
// platform with no password — it just opens the platform with all the tools we have … just to navigate and see what
// the platform is about"; chose "Look only"). A reader of the investor link is signed in as a guest of the made-up
// demo company (lib/investorDemo) — and that session may OPEN everything and CHANGE nothing:
//
//   · the database client (lib/db) refuses every create / update / delete of a guest's request, on the one client
//     every page, action and route shares, so no action has to remember it. A short list of housekeeping rows stays
//     writable (below) — the page-view count, the "seen" marks of the menu, look-up caches, the rate limiter;
//   · nothing leaves and nothing is spent: the senders and the paid doors ask refuseInDemo() / demoRequest() first —
//     email (lib/sdk/resend), texts and calls (lib/sms/send, lib/sdk/twilio), every OpenAI request (lib/sdk/openai,
//     lib/sdk/speech), every metered outside call (lib/externalCall), the plan's counted features and paid caps
//     (lib/limitsEngine, lib/paidCaps, lib/trialMeter), and Stripe (lib/sdk/stripe).
//
// WHO IS A GUEST is read from the session itself: the sign-in (lib/auth, provider "investor-guest") stamps `demo` on
// the session token, which only the server can write. It is read once a request — from the session cookie here, or
// noted by requireUser (lib/orgContext) — and kept against the request's own headers object, the same object for every
// `headers()` call within one request (lib/trialLock keeps its note the same way). Outside a request (crons, webhooks,
// scripts) `headers()` throws and nothing is ever locked. No database import here: lib/db imports this module.

/** What a guest reads when something is refused. */
export const DEMO_MESSAGE = "This is a demo company: you can open everything, and nothing is saved, sent or charged.";

/** Where a refusal lands when nothing caught it: a page of its own, outside the app's shell, so it can never be the
 *  page that was refused. */
export const DEMO_LOCKED_PATH = "/demo/locked";

/**
 * The error a refused write or send throws. It carries OUR TEXT for every action that catches and returns the message
 * (most do). For the ones that let it go, it also carries Next's redirect digest — as lib/trialLock's does — so the
 * browser lands on the page that says what happened instead of React's generic error.
 */
export class DemoLockedError extends Error {
  readonly digest = `NEXT_REDIRECT;push;${DEMO_LOCKED_PATH};303;`;
  constructor() {
    super(DEMO_MESSAGE);
    this.name = "DemoLockedError";
  }
}

// ON globalThis, like lib/trialLock's map and the database client: the client's guard and requireUser's note must
// share ONE map, whichever copy of this module each reached.
const NOTE_MAP = "__jobflexDemoNoted";
const noted: WeakMap<object, boolean> = ((globalThis as unknown as Record<string, unknown>)[NOTE_MAP] as WeakMap<object, boolean> | undefined) ?? new WeakMap<object, boolean>();
(globalThis as unknown as Record<string, unknown>)[NOTE_MAP] = noted;

async function requestHeaders(): Promise<Headers | null> {
  try {
    const { headers } = await import("next/headers");
    return (await headers()) as unknown as Headers;
  } catch {
    return null;
  }
}

/** Called by requireUser when the session is a guest's: this request is look-only. */
export async function noteDemoRequest(): Promise<void> {
  const h = await requestHeaders();
  if (h) noted.set(h, true);
}

/** True when the current request is a guest's. Read once a request; false outside one. */
export async function demoRequest(): Promise<boolean> {
  const h = await requestHeaders();
  if (!h) return false;
  const known = noted.get(h);
  if (known !== undefined) return known;
  let demo = false;
  try {
    const cookie = h.get("cookie") ?? "";
    if (cookie.includes("authjs.session-token")) {
      // The same cookie rules the middleware reads the session by.
      const secureCookie = cookie.includes("__Secure-authjs.session-token") || (process.env.NEXTAUTH_URL ?? "").startsWith("https://");
      const cookieName = secureCookie ? "__Secure-authjs.session-token" : "authjs.session-token";
      const { getToken } = await import("next-auth/jwt");
      // The secret Auth.js signs with (AUTH_SECRET, else NEXTAUTH_SECRET); the other one too when a server holds both
      // and they differ — the middleware names them the other way round.
      const secrets = [...new Set([process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET].filter((v): v is string => !!v))];
      for (const secret of secrets) {
        const token = await getToken({ req: { headers: h } as unknown as Request, secret, salt: cookieName, secureCookie, cookieName }).catch(() => null);
        if (token) {
          demo = token.demo === true;
          break;
        }
      }
    }
  } catch {
    // A cookie that does not decode is no session at all: requireUser turns it away.
    demo = false;
  }
  noted.set(h, demo);
  return demo;
}

/** Refuse, in a guest's request, something that sends, spends or changes. */
export async function refuseInDemo(): Promise<void> {
  if (await demoRequest()) throw new DemoLockedError();
}

const WRITE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert", "delete", "deleteMany"]);

/** Rows a guest's request may still write: nobody's data — the page-view count, the menu's "seen" marks, look-up
 *  caches. A guest's own account (User) and everything of the company's are not among them. */
const DEMO_WRITABLE = new Set(["NavSeen", "PageView", "ProductPriceCache", "ParcelCache", "ParcelMiss", "SolarCache"]);

/** …and of the key→string store (SyncState), only the rate limiter's counters (lib/rateLimit). Its other rows are
 *  settings. */
const DEMO_SYNC_PREFIXES = ["rl:"];

/** The one key a SyncState write names, or null when it names several or none. */
function syncKey(args: unknown): string | null {
  const a = (args ?? {}) as { where?: { key?: unknown }; data?: { key?: unknown }; create?: { key?: unknown } };
  const key = a.where?.key ?? a.create?.key ?? a.data?.key;
  return typeof key === "string" ? key : null;
}

/** The rule itself, pure: may a guest's request run this operation? Reads always; writes only on the rows above. */
export function demoMayWrite(model: string | undefined, operation: string, args?: unknown): boolean {
  if (!model || !WRITE_OPERATIONS.has(operation)) return true;
  if (DEMO_WRITABLE.has(model)) return true;
  if (model === "SyncState") {
    const key = syncKey(args);
    return key !== null && DEMO_SYNC_PREFIXES.some((p) => key.startsWith(p));
  }
  return false;
}

/** Called by the database client before every model operation. A read costs one set lookup. */
export async function assertDemoWrite(model: string | undefined, operation: string, args?: unknown): Promise<void> {
  if (demoMayWrite(model, operation, args)) return;
  if (!(await demoRequest())) return;
  console.warn(`[demo] refused ${model}.${operation}`);
  throw new DemoLockedError();
}
