// SERVER ACTIONS THAT FAIL BEFORE OUR CODE RUNS — ONE PLACE FOR ALL OF THEM (tickets 6MBXAY / EDEGDD, 2026-11-20).
//
// Next's client turns any answer to an action POST that is not an RSC stream into a raw error: "An unexpected
// response was received from the server." (Vercel's 413), or "Server Action "…" was not found on the server" (a page
// from an older build, a POST redirected to the login page). Every form then printed those words. Three causes are
// not the form's at all, and are caught here, at window.fetch, for every action in the app:
//
//   deploy_skew      the action id is unknown to the server (x-nextjs-action-not-found, or a bare 404 text/plain):
//                    the page is from an older build. Vercel Skew Protection keeps a tab on its own build for its
//                    max age; past it, or with the feature off, this is what a stale tab gets.
//   session_expired  the sign-in cookie is gone. middleware answers an action POST without one with 401 +
//                    x-jf-auth: signin (it used to 307 it to /auth/login, whose 404 read as the skew above).
//   too_large        Vercel refused the body: 413 FUNCTION_PAYLOAD_TOO_LARGE (> 4.5 MB). Photos are shrunk in the
//                    browser before they are sent (lib/imageShrink); this is the net under that.
//
// What happens then: the fetch rejects with an ActionHaltError whose message is said for a person (so any form that
// shows `err.message` shows those words), a `jf:action-halt` window event lets the shell's banner offer Reload / Sign
// in, and the case goes to PostHog as its own event — never as one of our errors (signup-watch and the error boundary
// skip ActionHaltError, see isActionHalt).
//
// Client only. Installed once, at module load, by components/action-halt-banner.

export type ActionHaltKind = "deploy_skew" | "session_expired" | "too_large";

export const ACTION_HALT_EVENT = "jf:action-halt";

export const ACTION_HALT_WORDS: Record<ActionHaltKind, string> = {
  deploy_skew: "JobFlex was just updated. Reload to continue.",
  session_expired: "Your session expired — sign in again.",
  too_large: "That was too much to send at once (photos over 4.5 MB together). Remove a photo or two and try again.",
};

/** The error an action call rejects with when it never reached our code. `message` is for the person. */
export class ActionHaltError extends Error {
  constructor(public readonly kind: ActionHaltKind) {
    super(ACTION_HALT_WORDS[kind]);
    this.name = "ActionHaltError";
  }
}

const HALT_WORDS = new RegExp(
  Object.values(ACTION_HALT_WORDS)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|"),
);

/** True for an ActionHaltError — also by name or words, for an error that crossed a boundary and lost its class. */
export function isActionHalt(err: unknown): boolean {
  if (err instanceof ActionHaltError) return true;
  const e = err as { name?: unknown; message?: unknown } | null;
  if (e && e.name === "ActionHaltError") return true;
  const msg = typeof err === "string" ? err : typeof e?.message === "string" ? e.message : "";
  return HALT_WORDS.test(msg);
}

function headerOf(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof Headers !== "undefined" && headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const hit = headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
    return hit ? hit[1] : null;
  }
  for (const [k, v] of Object.entries(headers as Record<string, string>)) if (k.toLowerCase() === name.toLowerCase()) return v;
  return null;
}

/** Why an action's answer is a halt, or null when it is the action's own answer (good or bad). Pure. */
export function haltKindOf(res: { status: number; redirected?: boolean; url?: string; headers: { get(name: string): string | null } }): ActionHaltKind | null {
  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  if (type.startsWith("text/x-component")) return null;
  if (res.status === 413 || res.headers.get("x-vercel-error") === "FUNCTION_PAYLOAD_TOO_LARGE") return "too_large";
  if (res.status === 401 && res.headers.get("x-jf-auth") === "signin") return "session_expired";
  // A redirect the browser followed to a login page (a deployment from before the 401 rule, or another gate).
  if (res.redirected && res.url) {
    try {
      const p = new URL(res.url).pathname;
      if (p === "/auth/login" || p === "/admin/login" || p === "/influencer/login") return "session_expired";
    } catch {
      /* not a URL */
    }
  }
  if (res.headers.get("x-nextjs-action-not-found") === "1") return "deploy_skew";
  if (res.status === 404 && type.startsWith("text/plain")) return "deploy_skew";
  return null;
}

type Listener = (kind: ActionHaltKind) => void;
const listeners = new Set<Listener>();
/** Called once per halt (after the event is dispatched). For the analytics hook. */
export function onActionHalt(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let lastHalt: ActionHaltKind | null = null;
let lastHaltAt = 0;
/** True when an action halted on this page within the last `ms` — a form's own catch then reports nothing of ours. */
export function haltedWithin(ms: number): boolean {
  return lastHaltAt > 0 && Date.now() - lastHaltAt <= ms;
}
/** The most recent halt on this page, for a banner mounted after it happened. */
export function lastActionHalt(): ActionHaltKind | null {
  return lastHalt;
}

let installed = false;
/** Wrap window.fetch so every Server Action call is read on its way back. Idempotent. */
export function installActionGuard(): void {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  const original = window.fetch.bind(window);
  const guarded: typeof window.fetch = async (input, init) => {
    const isAction = (init?.method ?? "GET").toUpperCase() === "POST" && headerOf(init?.headers, "next-action") != null;
    const res = await original(input, init);
    if (!isAction) return res;
    const kind = haltKindOf(res);
    if (!kind) return res;
    lastHalt = kind;
    lastHaltAt = Date.now();
    try {
      window.dispatchEvent(new CustomEvent(ACTION_HALT_EVENT, { detail: { kind } }));
    } catch {
      /* the banner is a convenience */
    }
    for (const fn of listeners) {
      try {
        fn(kind);
      } catch {
        /* analytics never breaks the page */
      }
    }
    throw new ActionHaltError(kind);
  };
  window.fetch = guarded;
}
