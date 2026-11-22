// THE ONE PUBLIC ADDRESS (2026-11-22). Every absolute link that leaves the app — a letter, a text, a Stripe return,
// a webhook we register, an OG tag — starts with what this file answers, and on the live site it answers
// https://www.jobflex.app and nothing else.
//
// Why not the request's host: Vercel runs a cron by calling the deployment's own address
// (jobflex-v3-<hash>-….vercel.app), so a letter sent from a cron carried that host, and Deployment Protection met
// the reader with Vercel's sign-in. Why not an env value alone: a missing or stray one must not change the links.
//
// No imports: the middleware (edge), a check script and a server file all read it.

/** The permanent address. Moving the domain is a change of this line. */
export const PUBLIC_ORIGIN = "https://www.jobflex.app";

/** The hosts an env value may name for the same site (the bare domain answers 308 to www). */
const OUR_HOSTS = new Set(["www.jobflex.app", "jobflex.app"]);

type Env = Record<string, string | undefined>;

/** The live site: Vercel's production deployment, wherever the request or the cron came in. */
export function isLiveSite(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || (!!env.VERCEL && !env.VERCEL_ENV);
}

const trim = (s: string) => s.trim().replace(/\/+$/, "");
const hostOf = (s: string | undefined): string | null => {
  try {
    return s?.trim() ? new URL(s.trim()).host.toLowerCase() : null;
  } catch {
    return null;
  }
};

let warned = false;
function warnOnce(why: string) {
  if (warned) return;
  warned = true;
  console.warn(`[public-url] ${why} — links use ${PUBLIC_ORIGIN}`);
}

/**
 * The public origin, no trailing slash. `requestOrigin` (the host this request came in on) is read only off the
 * live site: localhost, a stand, a preview deployment.
 */
export function publicOrigin(requestOrigin?: string | null, env: Env = process.env): string {
  if (isLiveSite(env)) {
    const host = hostOf(env.NEXT_PUBLIC_APP_URL);
    if (!host) warnOnce("NEXT_PUBLIC_APP_URL is not set in production");
    else if (!OUR_HOSTS.has(host)) warnOnce("NEXT_PUBLIC_APP_URL in production is not the site's own domain");
    return PUBLIC_ORIGIN;
  }
  if (requestOrigin) return trim(requestOrigin);
  // A preview with no request: its own address, never NEXT_PUBLIC_APP_URL (shared with production).
  if (env.VERCEL_ENV === "preview" && env.VERCEL_URL) return `https://${trim(env.VERCEL_URL)}`;
  return trim(env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
}

/** Where a request that came to the live site on a *.vercel.app host belongs, or null to serve it as it is. */
export function deploymentHostRedirect(
  req: { host: string | null; pathname: string; search: string; method: string },
  env: Env = process.env,
): string | null {
  if (env.VERCEL_ENV !== "production") return null;
  const host = (req.host ?? "").toLowerCase().split(":")[0];
  if (!host.endsWith(".vercel.app")) return null;
  // Vercel calls the crons on this host and does not follow a redirect.
  if (/^\/(api\/cron|_next|_vercel)(\/|$)/.test(req.pathname)) return null;
  // A machine's POST (a webhook, a one-click unsubscribe) is answered here: most senders do not follow a redirect.
  if (req.pathname.startsWith("/api/") && req.method !== "GET" && req.method !== "HEAD") return null;
  return `${PUBLIC_ORIGIN}${req.pathname}${req.search}`;
}
