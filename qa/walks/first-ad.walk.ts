// WALK — the first ad, kept for good (2026-11-17, multi-account plan part 2; owner's brief §4 and §17 "Permanent
// Attribution": a visitor clicks an HVAC ad, goes to Deck Studio, signs up… the original acquisition product
// remains HVAC).
//
//   browser   an HVAC ad link (utm_* + Meta's ids + fbclid) → the first-ad cookie, the landing path keeping only the
//             ad's own parameters; a Deck ad afterwards → the first ad unchanged (the old last-ad cookie moves, as
//             before); a plain visit → nothing; a page with no ad → nothing written;
//   signup    the passwordless sign-up from that browser: the pending signup carries the first ad (read by the
//             server off the request), the last ad (utm) still the Deck one;
//   later     a signed-in member coming in through a Roofing ad: kept as a later ad on their company (api/ad-touch),
//             once a day, the company's first ad untouched; a stranger's ad visit keeps nothing;
//   admin     Meta accounts shows the six products — Remodeler sixth — and the "Signups · first ad" column.
// The server half (the company's Acquisition row from that pending signup) is qa/tests/logic/first-ad-record.check.ts.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test, a platform admin on the stand), a SQLite
// DATABASE_URL. Writes FIRST_AD_PENDING=<file> (the pending signup's token) for the record check when set.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};
const BASE = baseUrl();
const NAV = { waitUntil: "load" as const, timeout: 180_000 };
const CODE = "482913";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
  return u.slice(5);
})();
const sql = (q: string) => execFileSync("sqlite3", [dbFile, q], { encoding: "utf8" }).trim();
const esc = (s: string) => s.replace(/'/g, "''");

const HVAC_AD = "/?tool=hvac&utm_source=fb&utm_medium=paid&utm_campaign=" + encodeURIComponent("HVAC — heat pump load calc") + "&utm_content=Ad%201&jf_c=220001&jf_as=330001&jf_ad=440001&fbclid=IwAR0hvacTest&gclid_x=1&email=leak%40example.com";
const DECK_AD = "/?tool=deck&utm_source=ig&utm_medium=paid&utm_campaign=" + encodeURIComponent("Deck Studio — 3D to permit") + "&utm_content=Reel%202";
const ROOF_AD = "/?tool=roof&utm_source=fb&utm_medium=paid&utm_campaign=Roof%20from%20an%20address&utm_content=Ad%203";

async function cookieOf(ctx: BrowserContext, name: string): Promise<string | null> {
  const c = (await ctx.cookies(BASE)).find((x) => x.name === name);
  return c ? decodeURIComponent(c.value) : null;
}
async function visit(page: Page, path: string) {
  await page.goto(`${BASE}${path}`, NAV);
  await page.waitForTimeout(2500); // the capture runs after paint
}

async function main() {
  const email = `first-ad-${Date.now()}@qa.jobflex.test`;
  // The ad-accounts walk's own extra product would sit beside Remodeler's place; this walk wants the six alone.
  sql(`delete from AdProduct where key='siding';`);
  const browser = await chromium.launch();

  // ── a stranger's browser ───────────────────────────────────────────────────
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await visit(page, "/");
  check("a visit with no ad writes no first ad", (await cookieOf(ctx, "jf_ft")) === null);
  await visit(page, HVAC_AD);
  const ft1 = await cookieOf(ctx, "jf_ft");
  const t1 = ft1 ? JSON.parse(ft1) : null;
  check("the HVAC ad becomes the first ad", !!t1 && t1.ids?.campaign === "220001" && t1.ids?.adset === "330001" && t1.ids?.ad === "440001" && t1.utm?.utm_source === "fb" && t1.word === "hvac", ft1);
  check("…the landing path keeps only the ad's own parameters (no email, no click ids)", !!t1 && /tool=hvac/.test(t1.path) && /jf_c=220001/.test(t1.path) && !/email|fbclid|gclid/.test(t1.path), t1?.path);
  check("…Meta's click id kept (marketing consent is the default here)", t1?.fbclid === "IwAR0hvacTest" && (t1?.clicks ?? []).includes("fbclid"));
  const ftCookie = (await ctx.cookies(BASE)).find((c) => c.name === "jf_ft");
  check("…kept for about 13 months", !!ftCookie && ftCookie.expires * 1000 - Date.now() > 360 * 86400000, ftCookie?.expires);
  await visit(page, DECK_AD);
  check("a Deck ad afterwards: the first ad is still HVAC", (await cookieOf(ctx, "jf_ft")) === ft1);
  check("…the last-ad cookie moved to Deck, as before", /3D to permit/.test(((await cookieOf(ctx, "jf_utm")) ?? "").replace(/\+/g, " ")), await cookieOf(ctx, "jf_utm"));
  check("…and a stranger's later ad keeps nothing on the server", sql(`select count(*) from AdInteraction where kind='signed-in' and utmCampaign like 'Deck Studio%';`) === "0");

  // ── the sign-up from that browser ─────────────────────────────────────────
  await page.goto(`${BASE}/auth/register?flow=otp`, NAV);
  await page.locator("#nextBtn").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1200);
  await page.fill("#company", "First Ad Co");
  await page.fill("#email", email);
  await page.click("#nextBtn");
  const coded = await page.locator("#otpCode").waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
  check("sign-up: the code screen", coded, (await page.locator("#err1").innerText().catch(() => "")).trim());
  if (coded) {
    const d = new URL(page.url()).searchParams.get("d") ?? "";
    let planted = false;
    for (let i = 0; i < 20 && !planted; i++) {
      const raw = sql(`select cursor from SyncState where key='otp:${esc(d)}';`);
      if (raw) {
        const draft = JSON.parse(raw);
        const salt = draft.code?.salt || randomBytes(8).toString("hex");
        draft.code = { salt, hash: sha(`${salt}:${CODE}`), exp: Date.now() + 10 * 60_000, tries: 0 };
        sql(`update SyncState set cursor='${esc(JSON.stringify(draft))}' where key='otp:${esc(d)}';`);
        planted = true;
      } else await page.waitForTimeout(250);
    }
    await page.fill("#otpCode", CODE);
    const plan = await page.locator("section.plan-sheet.is-in").waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
    check("sign-up: the right code opens the plan step", plan, page.url().slice(BASE.length));
    const tok = new URL(page.url()).searchParams.get("signup") ?? "";
    const raw = tok ? sql(`select cursor from SyncState where key='signup:${esc(tok)}';`) : "";
    const rec = raw ? JSON.parse(raw) : {};
    const carried = rec.firstTouch ? JSON.parse(decodeURIComponent(rec.firstTouch)) : null;
    check("the pending sign-up carries the first ad — HVAC, read off the request", carried?.ids?.campaign === "220001" && carried?.word === "hvac", rec.firstTouch);
    check("…and its last ad (utm) is still the Deck one", /3D to permit/.test(rec.utm?.utm_campaign ?? ""), rec.utm);
    if (process.env.FIRST_AD_PENDING && tok) writeFileSync(process.env.FIRST_AD_PENDING, tok);
  }
  check("no page errors in the stranger's browser", errors.length === 0, errors.slice(0, 3));
  await ctx.close();

  // ── a signed-in member through a Roofing ad (the landing sends members to /dashboard before any browser code
  //    runs — the page itself keeps the ad, lib/ads/acquisition noteMemberAdVisit) ─────────────────────────
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const org = sql(`select activeOrgId from User where email='qa@acme.test';`);
  sql(`delete from AdInteraction where organizationId='${esc(org)}';`);
  const firstBefore = sql(`select coalesce(productKey,'-') || ':' || source from Acquisition where organizationId='${esc(org)}';`);
  const member = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const mp = await member.newPage();
  // The member's browser already has a first ad (any), so the Roofing ad is a later one.
  await member.addCookies([{ name: "jf_ft", value: encodeURIComponent(JSON.stringify({ v: 1, t: Date.now() - 86400000 * 30, path: "/?tool=deck", ref: null, utm: { utm_source: "fb", utm_campaign: "Deck Studio — 3D to permit" }, ids: {}, word: "deck", clicks: [], fbclid: null })), url: BASE }]);
  await visit(mp, ROOF_AD);
  await mp.waitForTimeout(1500);
  const later = sql(`select kind || '|' || coalesce(productKey,'-') || '|' || coalesce(utmCampaign,'') || '|' || coalesce(platform,'') from AdInteraction where organizationId='${esc(org)}';`);
  check("a signed-in member's Roofing ad is kept as a later ad on their company", later === "signed-in|roof|Roof from an address|facebook", later);
  await mp.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
  await visit(mp, ROOF_AD);
  check("…the same ad again that day is not kept twice", sql(`select count(*) from AdInteraction where organizationId='${esc(org)}';`) === "1");
  check("…and the company's first ad is untouched", sql(`select coalesce(productKey,'-') || ':' || source from Acquisition where organizationId='${esc(org)}';`) === firstBefore);
  const anon = await fetch(`${BASE}/api/ad-touch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ v: 1, t: Date.now(), path: "/", ref: null, utm: { utm_source: "fb" }, ids: {}, word: null, clicks: [], fbclid: null }) });
  check("the later-ad endpoint keeps nothing for someone not signed in (204)", anon.status === 204);

  // ── admin ─────────────────────────────────────────────────────────────────
  await mp.goto(`${BASE}/admin/advertising/accounts`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await mp.locator("[data-admin-ad-accounts]").waitFor({ timeout: 60_000 });
  const keys = await mp.locator("[data-products] tbody tr").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-product")));
  check("Meta accounts: Remodeler is the sixth product (Traffic 6)", keys.slice(0, 6).join() === "deck,hvac,fence,roof,landscaping,remodeler" && /Traffic 6/.test((await mp.locator('[data-product="remodeler"]').textContent()) ?? ""), keys);
  check("…with the remodel landing words", /remodeler, remodel, remodeling, kitchen-bath/.test((await mp.locator('[data-product="remodeler"]').textContent()) ?? ""));
  check("…and the Signups · first ad column", (await mp.locator("[data-first-ad-signups]").count()) >= 6 && (await mp.locator("[data-first-ads-note]").count()) === 1);
  await member.close();
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
