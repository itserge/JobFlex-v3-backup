// QuickBooks Online, part 1 — the connection (2026-11-24, lib/quickbooks): who sees the card (staff only while the
// Intuit app is on its practice side), the sign-in address JobFlex sends people to, when the hour-long token is
// renewed, the setup's start date, the monthly read count against Intuit's free 500,000, and Intuit's refusals in
// the office's words.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/quickbooks.check.ts
import {
  QBO_FREE_READS, QBO_MINOR_VERSION, QBO_SCOPE, qboDayWords, qboFaultWords, qboMonthKey, qboNeedsRefresh, qboOpenTo, qboReadsLevel, qboReadsWords, qboStartDateOk, qboTodayIn,
} from "../../../src/lib/quickbooks/shared";
import { qboAuthorizeUrl, qboEnv, qboQuote, type QboEnv } from "../../../src/lib/quickbooks/client";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── who sees it ──
check("practice side: JobFlex staff see it", qboOpenTo("sandbox", true));
check("practice side: a shop does not", !qboOpenTo("sandbox", false));
check("live side: every shop sees it", qboOpenTo("production", false) && qboOpenTo("production", true));
check("no Intuit app: only staff (to read 'coming soon')", qboOpenTo(null, true) && !qboOpenTo(null, false));

// ── the env and the sign-in address ──
const saved = { ...process.env };
for (const k of Object.keys(process.env)) if (k.startsWith("QUICKBOOKS_")) delete process.env[k];
check("no keys = no Intuit app", qboEnv() === null);
process.env.QUICKBOOKS_CLIENT_ID = "AB123";
process.env.QUICKBOOKS_CLIENT_SECRET = "s3cret";
process.env.QUICKBOOKS_REDIRECT_URI = "https://www.jobflex.app/api/integrations/quickbooks/callback";
const sandbox = qboEnv() as QboEnv;
check("keys without QUICKBOOKS_ENV = the practice side", sandbox?.env === "sandbox" && sandbox.apiBase === "https://sandbox-quickbooks.api.intuit.com", sandbox);
process.env.QUICKBOOKS_ENV = "production";
const live = qboEnv() as QboEnv;
check("QUICKBOOKS_ENV=production = real books", live.env === "production" && live.apiBase === "https://quickbooks.api.intuit.com", live);
check("Intuit's sign-in, token and revoke addresses", live.authUrl === "https://appcenter.intuit.com/connect/oauth2" && live.tokenUrl === "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer" && live.revokeUrl === "https://developer.api.intuit.com/v2/oauth2/tokens/revoke");
const url = new URL(qboAuthorizeUrl(live, "st4te"));
check("the sign-in asks for accounting only", url.searchParams.get("scope") === QBO_SCOPE && QBO_SCOPE === "com.intuit.quickbooks.accounting");
check("the sign-in carries the client id, a code request, the callback and the state", url.searchParams.get("client_id") === "AB123" && url.searchParams.get("response_type") === "code" && url.searchParams.get("redirect_uri") === process.env.QUICKBOOKS_REDIRECT_URI && url.searchParams.get("state") === "st4te");
check("never the secret in the address", !url.toString().includes("s3cret"));
process.env.QUICKBOOKS_API_BASE = "http://127.0.0.1:3199/";
check("the stand's fake replaces the API base (trailing slash dropped)", qboEnv()?.apiBase === "http://127.0.0.1:3199");
for (const k of Object.keys(process.env)) if (k.startsWith("QUICKBOOKS_")) delete process.env[k];
Object.assign(process.env, saved);
check("Intuit's minor version is 75 or above", Number(QBO_MINOR_VERSION) >= 75);

// ── the hour-long token ──
const now = Date.parse("2026-11-24T18:00:00Z");
check("an hour left: no renewal", !qboNeedsRefresh(now + 60 * 60_000, now));
check("six minutes left: no renewal yet", !qboNeedsRefresh(now + 6 * 60_000, now));
check("four minutes left: renew", qboNeedsRefresh(now + 4 * 60_000, now));
check("already ended: renew", qboNeedsRefresh(now - 1, now));

// ── the start date ──
check("today is a start date", qboStartDateOk("2026-11-24", "2026-11-24"));
check("a month back is fine", qboStartDateOk("2026-10-24", "2026-11-24"));
check("a year back is fine", qboStartDateOk("2025-11-24", "2026-11-24"));
check("two years back is not", !qboStartDateOk("2024-11-24", "2026-11-24"));
check("two years ahead is not", !qboStartDateOk("2028-11-24", "2026-11-24"));
check("Feb 30 is not a day", !qboStartDateOk("2026-02-30", "2026-11-24"));
check("a time is not a date", !qboStartDateOk("2026-11-24T00:00", "2026-11-24"));
check("the day reads as that day", qboDayWords("2026-11-24") === "Nov 24, 2026", qboDayWords("2026-11-24"));
check("today in Los Angeles at 7 PM Nov 24 Pacific = Nov 24 (UTC is already the 25th)", qboTodayIn("America/Los_Angeles", new Date("2026-11-25T03:00:00Z")) === "2026-11-24");
check("a bad zone falls back to UTC", qboTodayIn("Mars/Olympus", new Date("2026-11-25T03:00:00Z")) === "2026-11-25");

// ── the free reads ──
check("reads are counted by month", qboMonthKey(new Date("2026-11-30T23:59:00Z")) === "2026-11" && qboMonthKey(new Date("2026-12-01T00:00:00Z")) === "2026-12");
check("the free reads are 500,000", QBO_FREE_READS === 500_000);
check("under 60% is fine", qboReadsLevel(299_999) === "ok");
check("60% warns", qboReadsLevel(300_000) === "warn");
check("past the free reads is over", qboReadsLevel(500_000) === "over");
check("the reads line says the share", qboReadsWords(50_000).startsWith("50,000 of 500,000 free QuickBooks reads used this month (10%)"), qboReadsWords(50_000));

// ── Intuit's query language ──
check("a plain name is quoted", qboQuote("JobFlex work") === "'JobFlex work'");
check("an apostrophe is escaped", qboQuote("Bob's Fence") === "'Bob\\'s Fence'", qboQuote("Bob's Fence"));
check("a backslash is escaped first", qboQuote("a\\b") === "'a\\\\b'", qboQuote("a\\b"));

// ── refusals in words ──
check("401 = connect again", qboFaultWords(401, "") === "QuickBooks signed JobFlex out. Connect again.");
check("429 = busy", qboFaultWords(429, "").includes("busy"));
check("a duplicate name", qboFaultWords(400, JSON.stringify({ Fault: { Error: [{ Message: "Duplicate Name Exists Error", code: "6240" }] } })) === "QuickBooks already has a product or service with that name.");
check("Intuit's own message is passed on", qboFaultWords(400, JSON.stringify({ Fault: { Error: [{ Message: "Invalid Reference Id", code: "2500" }] } })) === "QuickBooks said: Invalid Reference Id");
check("a 500 = didn't answer", qboFaultWords(503, "<html>") === "QuickBooks didn't answer. Try again in a minute.");
check("an unreadable 400 says the status", qboFaultWords(400, "oops") === "QuickBooks refused the request (400).");

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
