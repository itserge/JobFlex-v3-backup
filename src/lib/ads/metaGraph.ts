import "server-only";
// META'S MARKETING API, for the advertising accounts (2026-11-16, multi-account plan part 1). One GET with a
// timeout, one more try after a pause on a timeout / a dropped connection / HTTP 5xx, every page of a list, and
// Meta's error turned into what it means for the account (lib/ads/shared classifyMetaError). The access key goes in
// the query string to graph.facebook.com only — never into a log, an error message or a page.
//
// Outside production META_GRAPH_HOST may point at a local stand-in (the same rule as lib/metaAdSpend).
import { classifyMetaError, type AccountStatus } from "@/lib/ads/shared";

const VERSION = () => (process.env.META_GRAPH_VERSION || "v21.0").replace(/[^v0-9.]/g, "");
const HOST = () => {
  const local = process.env.META_GRAPH_HOST?.trim();
  if (local && process.env.NODE_ENV !== "production" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(local)) return local;
  return "https://graph.facebook.com";
};
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 40;

export class MetaGraphError extends Error {
  constructor(message: string, readonly kind: AccountStatus, readonly code: number | null, readonly httpStatus: number) {
    super(message);
    this.name = "MetaGraphError";
  }
}

interface GraphErrorBody { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } }

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Meta's message, short, with anything that looks like a key taken out. */
const tidy = (s: string) => s.replace(/access_token=[^&\s]+/gi, "access_token=…").replace(/\b(EAA|EAAG)[A-Za-z0-9]{10,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 200);

async function fetchOnce(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

/** One GET; a second try after a pause when Meta timed out, dropped, or answered 5xx. Throws MetaGraphError. */
async function getUrl(url: string): Promise<unknown> {
  let last: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { status, body } = await fetchOnce(url);
      const err = (body as GraphErrorBody)?.error;
      if (status >= 500 && attempt === 1 && !err?.code) { last = new Error(`HTTP ${status}`); await pause(1500); continue; }
      if (status >= 400 || err) {
        const code = typeof err?.code === "number" ? err.code : null;
        const sub = typeof err?.error_subcode === "number" ? err.error_subcode : null;
        const kind = classifyMetaError(code, sub, status);
        // Meta's transient "please retry" codes (1, 2) get the second try too.
        if (attempt === 1 && (code === 1 || code === 2)) { last = new MetaGraphError(tidy(err?.message || `HTTP ${status}`), kind, code, status); await pause(1500); continue; }
        throw new MetaGraphError(tidy(err?.error_user_msg || err?.message || `HTTP ${status}`), kind, code, status);
      }
      return body;
    } catch (e) {
      if (e instanceof MetaGraphError) throw e;
      last = e;
      if (attempt === 1) { await pause(1500); continue; }
    }
  }
  const timeout = last instanceof Error && (last.name === "TimeoutError" || last.name === "AbortError");
  throw new MetaGraphError(timeout ? "Meta took too long to answer." : last instanceof Error ? tidy(`Meta did not answer: ${last.message}`) : "Meta did not answer.", "ERROR", null, 0);
}

function urlFor(path: string, params: Record<string, string>, token: string): string {
  const q = new URLSearchParams({ ...params, access_token: token });
  return `${HOST()}/${VERSION()}/${path.replace(/^\/+/, "")}?${q.toString()}`;
}

/** One object (an ad account, a Pixel). */
export async function graphGet<T>(path: string, params: Record<string, string>, token: string): Promise<T> {
  return (await getUrl(urlFor(path, params, token))) as T;
}

/** Every page of a list edge (campaigns, insights). Throws on any page's failure — a half-read list is never kept. */
export async function graphList<T>(path: string, params: Record<string, string>, token: string, opts: { maxPages?: number } = {}): Promise<T[]> {
  const out: T[] = [];
  const most = opts.maxPages ?? MAX_PAGES;
  let next: string | undefined = urlFor(path, params, token);
  for (let page = 0; next; page++) {
    if (page >= most) throw new MetaGraphError("Meta's list is longer than JobFlex reads in one go — shorten the date range.", "ERROR", null, 0);
    const body = (await getUrl(next)) as { data?: T[]; paging?: { next?: string } };
    out.push(...(Array.isArray(body?.data) ? body.data : []));
    const n = body?.paging?.next;
    // Follow Meta's own next link only to Meta's own host (or the local stand-in).
    next = typeof n === "string" && n.startsWith(HOST()) ? n : undefined;
  }
  return out;
}

/** One POST (the Conversions API's /<pixel>/events; the ad library's videos, creatives and ads): form body, no retry —
 *  a conversion is sent once, and a second try after a timeout could count it (or make it) twice. `timeoutMs` for a
 *  call Meta answers slowly (a video it fetches by link). Throws MetaGraphError. */
export async function graphPost<T>(path: string, form: Record<string, string>, token: string, opts: { timeoutMs?: number } = {}): Promise<T> {
  const body = new URLSearchParams({ ...form, access_token: token });
  let res: Response;
  try {
    res = await fetch(`${HOST()}/${VERSION()}/${path.replace(/^\/+/, "")}`, { method: "POST", body, signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS), cache: "no-store" });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new MetaGraphError(timeout ? "Meta took too long to answer." : "Meta did not answer.", "ERROR", null, 0);
  }
  const json = (await res.json().catch(() => ({}))) as GraphErrorBody & T;
  if (!res.ok || json?.error) {
    const err = json?.error;
    const code = typeof err?.code === "number" ? err.code : null;
    throw new MetaGraphError(tidy(err?.error_user_msg || err?.message || `HTTP ${res.status}`), classifyMetaError(code, typeof err?.error_subcode === "number" ? err.error_subcode : null, res.status), code, res.status);
  }
  return json as T;
}
