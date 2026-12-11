// "CONFIRM YOUR PHONE FIRST" — THE SERVER'S HALF OF THE PHONE RULE (owner, 2026-12-10; who owes it: lib/phoneConfirm).
//
// ONE CHECK, NOT AN EDIT TO EVERY ACTION. Writes in this app go through server actions and API routes, and every one of
// them goes through the one database client (lib/db). Its write guard (lib/trialLock assertWriteAllowed) asks this module,
// before a create / update / delete on a model outside PHONE_WRITABLE, whether the request is a WRITE REQUEST (a server
// action — the `next-action` header — or an API route) of a person who still owes the phone; if so the write is refused
// with PhoneFirstError, "Confirm your phone first". The same question stops, before anything is spent or sent:
//   · the paid look-ups (lib/trialMeter takeTrialCap — every tool's address, roof, solar, AI estimate);
//   · a client's letter (lib/sdk/resend sendEmail: proposals, invoices, follow-ups, inbox replies, campaigns, invites);
//   · a text (lib/sdk/twilio sendSMS);
//   · a purchase that is charged before anything is written (lib/leadCenter/purchase, lib/aiDesk/packs).
// (Those callers reach this module through lib/phoneGateHook — never an import: they are in client bundles' graphs too.)
// Reading is never touched (a page render is not a write request, and reads are never asked about); signing in and out,
// the window itself (User, SyncState), Billing (Subscription, Organization, the cancel questions) and support stay open.
//
// The answer is worked out once per request, the first time a guarded write asks, and kept on the request's headers
// object (as lib/trialLock keeps its note). Outside a request — crons, webhooks, scripts — there is no person and nothing
// is refused; a request without a signed-in person (a webhook, a public page's action) is never refused either.
import { AsyncLocalStorage } from "node:async_hooks";
import { headers } from "next/headers";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { PHONE_FIRST } from "@/lib/phoneConfirmShared";
import { setPhoneHooks } from "@/lib/phoneGateHook";

/**
 * Thrown by a refused write. Its message is OUR WORDS for every action that catches and returns it (most do). For the
 * ones that let it propagate, a production build would hide the message behind React's generic text, so it also
 * carries Next's redirect digest: the browser lands on /dashboard, where the window that asks for the phone is open.
 */
export class PhoneFirstError extends Error {
  readonly digest = "NEXT_REDIRECT;push;/dashboard;303;";
  readonly code = "PHONE_FIRST";
  constructor() {
    super(PHONE_FIRST);
    this.name = "PhoneFirstError";
  }
}

export const isPhoneFirstError = (err: unknown): boolean => (err as { code?: string } | null)?.code === "PHONE_FIRST";

/** Models a request of a person who owes the phone may still write: sign-in and sessions, their own account and the
 *  window's marks (User, SyncState), the company's name and billing (Organization, Subscription and the cancel
 *  questions), support, and the app's own counters, logs and caches. */
export const PHONE_WRITABLE = new Set([
  "Account",
  "Session",
  "VerificationToken",
  "User",
  "NavSeen",
  "SyncState",
  "WebhookEvent",
  "PageView",
  "ActivityEvent",
  "ProductPriceCache",
  "ParcelCache",
  "ParcelMiss",
  "SolarCache",
  "Subscription",
  "SupportTicket",
  "SupportMessage",
  "Organization",
  "CancellationFeedback",
  "TrialExtensionRequest",
  "PaymentFailure",
  "EmailLog",
  "ApiSpendDaily",
  "OnboardingProgress",
  "AppDevice",
  "AppPush",
]);

// One answer per request, shared by every write of it — also by writes that run side by side (Promise.all): they wait
// for the same promise. Working it out only READS (the session, the account), so it never asks itself.
const MAP = "__jobflexPhoneGate";
const answers: WeakMap<object, Promise<boolean>> = ((globalThis as unknown as Record<string, unknown>)[MAP] as WeakMap<object, Promise<boolean>> | undefined) ?? new WeakMap<object, Promise<boolean>>();
(globalThis as unknown as Record<string, unknown>)[MAP] = answers;

async function requestHeaders(): Promise<Headers | null> {
  try {
    return (await headers()) as unknown as Headers; // outside a request (a cron, a script) it throws: nobody to ask about
  } catch {
    return null;
  }
}

/** An API route's request (its work store's route is under /api/). */
function inApiRoute(): boolean {
  try {
    const store = workAsyncStorage.getStore() as { route?: string; page?: string } | undefined;
    return Boolean(store?.route?.startsWith("/api/") || (store?.page?.startsWith("/api/") && store.page.endsWith("/route")));
  } catch {
    return false;
  }
}

// WHO IS SIGNED IN: lib/auth (and lib/orgContext) hand their session reader over when they load — every request with a
// session loads lib/auth; otherwise lib/auth is loaded here. Not a static import: lib/auth imports this module. Kept on globalThis, like the answers, so every copy of this module reads the same one.
type SessionReader = () => Promise<{ user?: { id?: string | null; principal?: string | null } | null } | null>;
const READER = "__jobflexPhoneGateSession";
export function registerPhoneGateSession(read: SessionReader): void {
  (globalThis as unknown as Record<string, unknown>)[READER] = read;
}
async function readSession() {
  const read = (globalThis as unknown as Record<string, unknown>)[READER] as SessionReader | undefined;
  if (read) return read();
  return (await import("@/lib/auth")).auth();
}

// Inside the answer's own work (the session's reads and their housekeeping writes) nothing is asked again: a write there
// would otherwise wait for the very answer it is part of.
const working = new AsyncLocalStorage<true>();

async function workOut(h: Headers): Promise<boolean> {
  return working.run(true, () => decide(h));
}

async function decide(h: Headers): Promise<boolean> {
  try {
    if (!h.get("next-action") && !inApiRoute()) return false;
    const session = await readSession().catch(() => null);
    const userId = session?.user?.id;
    if (!userId || session?.user?.principal === "INFLUENCER") return false;
    const { phoneDue } = await import("@/lib/phoneConfirm");
    return await phoneDue(userId);
  } catch (err) {
    // The rule could not be read: the write goes (the window still asks for the phone on the next page).
    console.warn("[phoneGate] could not tell; letting the write through:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** True when this request is a write request of a signed-in person who still owes the confirmed phone. */
export async function phoneLockedRequest(): Promise<boolean> {
  if (working.getStore()) return false;
  const h = await requestHeaders();
  if (!h) return false;
  let answer = answers.get(h);
  if (!answer) {
    answer = workOut(h);
    answers.set(h, answer);
  }
  return answer;
}

/** Called by the database client's write guard (lib/trialLock) before a create / update / delete. */
export async function assertPhoneWriteAllowed(model: string): Promise<void> {
  if (PHONE_WRITABLE.has(model)) return;
  if (await phoneLockedRequest()) throw new PhoneFirstError();
}

/** For what spends or sends before it writes (a paid look-up, a letter, a text, a charge): refuse in a locked request. */
export async function refuseIfPhoneDue(): Promise<void> {
  if (await phoneLockedRequest()) throw new PhoneFirstError();
}

// The database client's write guard and the senders find these through lib/phoneGateHook (they cannot import this
// module: they are reached from client bundles, and this module reads next/headers).
setPhoneHooks(assertPhoneWriteAllowed, refuseIfPhoneDue);
