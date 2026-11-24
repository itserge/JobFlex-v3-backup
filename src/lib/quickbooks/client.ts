import "server-only";
// INTUIT'S QUICKBOOKS ONLINE API, THE DOOR (2026-11-24, plan part 1). One JobFlex app on developer.intuit.com — its
// client id and secret in the platform's env — and every shop authorizes it on its own QuickBooks company
// (OAuth 2.0 authorization code; scope com.intuit.quickbooks.accounting only). Access tokens last an hour; the refresh
// token renews them, CHANGES as it does (always keep the newest), and must be used one at a time — connection.ts
// holds the lock. QUICKBOOKS_ENV picks Intuit's practice side (sandbox, the default) or real books (production).
// The stand points the four *_URL / API_BASE overrides at a fake; production never sets them.
//
// Every GET is a READ, which Intuit meters (lib/quickbooks/shared QBO_FREE_READS): the caller passes `onRead` so it is
// counted. POSTs that create or change a record are free. Nothing here logs a token, a code or QuickBooks data — only
// the status and Intuit's `intuit_tid` request id, which Intuit asks every app to log.
import { QBO_MINOR_VERSION, QBO_SCOPE, qboFaultWords, type QboEnvName } from "./shared";

export interface QboEnv {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  env: QboEnvName;
  apiBase: string;
  authUrl: string;
  tokenUrl: string;
  revokeUrl: string;
}

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function qboEnv(): QboEnv | null {
  const clientId = process.env.QUICKBOOKS_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.QUICKBOOKS_CLIENT_SECRET?.trim() ?? "";
  const redirectUri = process.env.QUICKBOOKS_REDIRECT_URI?.trim() ?? "";
  if (!clientId || !clientSecret || !redirectUri) return null;
  const env: QboEnvName = process.env.QUICKBOOKS_ENV?.trim() === "production" ? "production" : "sandbox";
  return {
    clientId,
    clientSecret,
    redirectUri,
    env,
    apiBase: trimSlash(process.env.QUICKBOOKS_API_BASE?.trim() || (env === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com")),
    authUrl: process.env.QUICKBOOKS_AUTH_URL?.trim() || "https://appcenter.intuit.com/connect/oauth2",
    tokenUrl: process.env.QUICKBOOKS_TOKEN_URL?.trim() || "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
    revokeUrl: process.env.QUICKBOOKS_REVOKE_URL?.trim() || "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
  };
}

export function qboAuthorizeUrl(env: QboEnv, state: string): string {
  const q = new URLSearchParams({ client_id: env.clientId, response_type: "code", scope: QBO_SCOPE, redirect_uri: env.redirectUri, state });
  return `${env.authUrl}?${q.toString()}`;
}

export class QboApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: string,
    public readonly intuitTid?: string | null,
  ) {
    super(message);
    this.name = "QboApiError";
  }
  /** The office's words for it. */
  get words(): string {
    return qboFaultWords(this.status, this.body);
  }
}

export interface QboTokenResponse {
  access_token: string;
  refresh_token: string;
  /** Seconds (3600). */
  expires_in?: number;
  /** Seconds the refresh token lives unused (about 100 days; each use extends it). */
  x_refresh_token_expires_in?: number;
  /** Seconds to the refresh token's hard end (five years from the first grant). */
  x_refresh_token_hard_expires_in?: number;
  token_type?: string;
}

const basic = (env: QboEnv) => `Basic ${Buffer.from(`${env.clientId}:${env.clientSecret}`).toString("base64")}`;

/** The token endpoint: a code for tokens, or a refresh token for new ones. */
export async function qboToken(env: QboEnv, form: { grant_type: "authorization_code"; code: string } | { grant_type: "refresh_token"; refresh_token: string }): Promise<QboTokenResponse> {
  const body = new URLSearchParams(form.grant_type === "authorization_code" ? { ...form, redirect_uri: env.redirectUri } : form);
  const r = await fetch(env.tokenUrl, {
    method: "POST",
    headers: {
      Authorization: basic(env),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "x-include-refresh-token-hard-expires-in": "true",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const text = await r.text();
  const tid = r.headers.get("intuit_tid");
  if (!r.ok) throw new QboApiError(r.status, `QuickBooks token request failed (${r.status})`, text.slice(0, 400), tid);
  const json = JSON.parse(text) as Partial<QboTokenResponse>;
  if (!json.access_token || !json.refresh_token) throw new QboApiError(r.status, "QuickBooks returned no tokens", undefined, tid);
  return json as QboTokenResponse;
}

/** Revoke on disconnect (the refresh token takes the access token with it). A failure is not the shop's problem. */
export async function qboRevoke(env: QboEnv, token: string): Promise<void> {
  try {
    await fetch(env.revokeUrl, {
      method: "POST",
      headers: { Authorization: basic(env), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    /* revoked or not, the connection is gone on our side */
  }
}

/** One company's API with a fresh access token. `onRead` counts every metered read. */
export class QboApi {
  constructor(
    private readonly env: QboEnv,
    private readonly realmId: string,
    private readonly accessToken: string,
    private readonly onRead: () => Promise<void> | void = () => {},
  ) {}

  private async call<T>(method: "GET" | "POST", path: string, query: Record<string, string> = {}, body?: unknown): Promise<T> {
    const url = new URL(`${this.env.apiBase}/v3/company/${encodeURIComponent(this.realmId)}${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    url.searchParams.set("minorversion", QBO_MINOR_VERSION);
    const r = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${this.accessToken}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    const text = await r.text();
    const tid = r.headers.get("intuit_tid");
    // A read Intuit answered counts against the free reads, whatever it said back.
    if (method === "GET" && r.status !== 401 && r.status !== 429) await Promise.resolve(this.onRead()).catch(() => null);
    if (!r.ok) {
      console.warn(`[quickbooks] ${method} ${path.split("?")[0]} → ${r.status}${tid ? ` intuit_tid=${tid}` : ""}`);
      throw new QboApiError(r.status, `QuickBooks ${method} failed (${r.status})`, text.slice(0, 600), tid);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** A query in Intuit's SQL-like language (one read, at most 1,000 rows). */
  async query<T>(entity: string, sql: string): Promise<T[]> {
    const r = await this.call<{ QueryResponse?: Record<string, unknown> }>("GET", "/query", { query: sql });
    const rows = r.QueryResponse?.[entity];
    return Array.isArray(rows) ? (rows as T[]) : [];
  }

  async companyName(): Promise<string> {
    const r = await this.call<{ CompanyInfo?: { CompanyName?: string; LegalName?: string } }>("GET", `/companyinfo/${encodeURIComponent(this.realmId)}`);
    return (r.CompanyInfo?.CompanyName || r.CompanyInfo?.LegalName || "").trim();
  }

  async item(id: string): Promise<QboItem | null> {
    const r = await this.call<{ Item?: QboItem }>("GET", `/item/${encodeURIComponent(id)}`);
    return r.Item ?? null;
  }

  /** A service item booked to an income account (a write — free). */
  async createServiceItem(name: string, incomeAccountId: string): Promise<QboItem> {
    const r = await this.call<{ Item?: QboItem }>("POST", "/item", {}, { Name: name, Type: "Service", IncomeAccountRef: { value: incomeAccountId } });
    if (!r.Item?.Id) throw new QboApiError(200, "QuickBooks made no item");
    return r.Item;
  }
}

export interface QboItem {
  Id: string;
  Name: string;
  Type?: string;
  Active?: boolean;
  IncomeAccountRef?: { value?: string; name?: string };
}
export interface QboAccount {
  Id: string;
  Name: string;
  FullyQualifiedName?: string;
  AccountType?: string;
  Active?: boolean;
}

/** Quote a value for Intuit's query language: single quotes around it, a quote inside escaped with a backslash. */
export function qboQuote(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
