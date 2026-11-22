// The base address for links in emails, SMS, share links and payment redirects, read in a request. On the live site
// it is always lib/publicUrl PUBLIC_ORIGIN, whatever host the request or the cron came in on (2026-11-22: a cron
// comes in on the deployment's *.vercel.app address, and that host went into the letters). Off the live site
// (localhost, a stand, a preview) links point at the host the request came to. Never a trailing slash.
import { headers } from "next/headers";
import { isLiveSite, publicOrigin } from "@/lib/publicUrl";

export async function appBaseUrl(): Promise<string> {
  if (isLiveSite()) return publicOrigin();
  let origin: string | null = null;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host) {
      const proto =
        h.get("x-forwarded-proto") ?? (/^(localhost|127\.)/.test(host) ? "http" : "https");
      origin = `${proto}://${host}`;
    }
  } catch {
    // No request scope (build-time or background work): publicOrigin's env answers.
  }
  return publicOrigin(origin);
}
