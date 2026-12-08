// WALK — the links a company sends to outsiders, from a company a JobFlex admin works in (2026-11-19; owner: "when we
// sent to subcontractors, to respond or submit with the code … this is what they get" — "This link is paused").
//
// The walk puts QA Co on the Free plan (a Subscription row with status FREE, as production keeps a company that has
// no paid plan; the stand's QA Co has no row at all, which no gate closes) — qa@acme.test, its owner, is a platform
// admin there: the owner's own situation. A sub's quote link (/q/<token>) and the homeowner's project page (/p/<token>) are opened by
// nobody (a fresh browser, no session):
//   admin     with a platform admin in the company: the quote form and the project page open — not "paused" — and the
//             sub's price is sent back and kept;
//   no admin  the same company with nobody of JobFlex's in it: both read "This link is paused", as the owner's rule of
//             2026-11-09 says for the Free plan (the flag is put back after);
//   phone     the quote form on a phone; the console clean.
//
// Wants on the stand: QA_BASE_URL and a SQLite DATABASE_URL (the walk adds one project, one sub and one quote request
// to QA Co, and removes them at the end).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
  return u.slice(5);
})();
// Waits up to 5 s while the app holds the file.
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 300)}`));
  return page;
}

async function main() {
  const org = sql(`select o.id from Organization o join Membership m on m.organizationId = o.id join User u on u.id = m.userId where u.email = 'qa@acme.test' limit 1;`);
  const userId = sql(`select id from User where email = 'qa@acme.test';`);
  const adminWas = sql(`select isPlatformAdmin from User where id = ${q(userId)};`);
  const plan = sql(`select plan || ':' || status from Subscription where organizationId = ${q(org)};`);
  console.log(`QA Co plan before: ${plan || "no row"} · qa@acme.test platform admin: ${adminWas}`);
  // Nobody else of JobFlex's in QA Co (the seeded roles are not admins): checked, so "no admin" means none.
  const otherAdmins = Number(sql(`select count(*) from Membership m join User u on u.id = m.userId where m.organizationId = ${q(org)} and u.isPlatformAdmin = 1 and u.id <> ${q(userId)};`));
  check("QA Co has no plan row of its own yet, and qa@acme.test is its only platform admin", !plan && adminWas === "1" && otherAdmins === 0, { plan, adminWas, otherAdmins });

  const tag = randomBytes(4).toString("hex");
  const projectId = `walk-proj-${tag}`;
  const contractorId = `walk-sub-${tag}`;
  const quoteId = `walk-quote-${tag}`;
  const quoteToken = `walkq${randomBytes(12).toString("hex")}`;
  const projectToken = `walkp${randomBytes(12).toString("hex")}`;
  const now = Date.now();
  const subId = `walk-free-${tag}`;
  sql(`insert into Subscription (id, organizationId, plan, status, provider, createdAt, updatedAt) values (${q(subId)}, ${q(org)}, 'FREE', 'FREE', 'MANUAL', ${now}, ${now});`);
  sql(`insert into Project (id, organizationId, name, publicToken, updatedAt) values (${q(projectId)}, ${q(org)}, 'Bennett kitchen remodel', ${q(projectToken)}, ${now});`);
  sql(`insert into Contractor (id, organizationId, name, updatedAt) values (${q(contractorId)}, ${q(org)}, 'Cascade Concrete', ${now});`);
  sql(`insert into ProjectSubQuote (id, organizationId, projectId, contractorId, scope, publicToken, updatedAt) values (${q(quoteId)}, ${q(org)}, ${q(projectId)}, ${q(contractorId)}, 'Foundation: footings and slab', ${q(quoteToken)}, ${now});`);
  const cleanUp = () => {
    sql(`update User set isPlatformAdmin = ${adminWas === "1" ? 1 : 0} where id = ${q(userId)};`);
    sql(`delete from ProjectSubQuote where id = ${q(quoteId)};`);
    sql(`delete from Contractor where id = ${q(contractorId)};`);
    sql(`delete from Project where id = ${q(projectId)};`);
    sql(`delete from Subscription where id = ${q(subId)};`);
  };

  const browser = await chromium.launch();
  try {
    // A fresh browser: nobody signed in — the sub and the homeowner.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = watch(await ctx.newPage());
    const paused = async (path: string) => {
      await page.goto(`${BASE}${path}`, NAV);
      await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
      return (await page.locator("[data-link-paused]").count()) > 0;
    };

    // ── a platform admin in the company ────────────────────────────────────
    check("the sub's quote link opens the quote form, not \"paused\"", !(await paused(`/q/${quoteToken}`)) && /Foundation: footings and slab/.test((await page.textContent("body")) ?? ""), (await page.textContent("body"))?.slice(0, 200));
    check("…naming the company's project", /Bennett kitchen remodel/.test((await page.textContent("body")) ?? ""));
    check("the homeowner's project page opens too", !(await paused(`/p/${projectToken}`)));
    // The sub answers with a price — the reply goes through the same rule (actions/projectSubs publicGate).
    await page.goto(`${BASE}/q/${quoteToken}`, NAV);
    await page.locator("[data-quote-price]").waitFor({ timeout: 60_000 });
    await page.waitForFunction(() => {
      const el = document.querySelector("[data-quote-send]");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    }, undefined, { timeout: 120_000 });
    await page.locator("[data-quote-price]").fill("71400");
    await page.locator("[data-quote-send]").click();
    let amount = "";
    for (let i = 0; i < 30 && !amount; i++) {
      await page.waitForTimeout(500);
      amount = sql(`select coalesce(amount, '') from ProjectSubQuote where id = ${q(quoteId)};`);
    }
    check("…and the sub sends a price back: $71,400 kept on the request", Number(amount) === 71400, amount);
    check("…no \"paused\" refusal on the way", !/This link is paused/.test((await page.textContent("body")) ?? ""));

    // ── nobody of JobFlex's in the company ────────────────────────────────
    sql(`update User set isPlatformAdmin = 0 where id = ${q(userId)};`);
    check("with no admin in the company, on the Free plan: the quote link is paused, as the plan rule says", await paused(`/q/${quoteToken}`));
    check("…and the project page", await paused(`/p/${projectToken}`));
    sql(`update User set isPlatformAdmin = ${adminWas === "1" ? 1 : 0} where id = ${q(userId)};`);
    check("the admin back in: open again", !(await paused(`/q/${quoteToken}`)));

    // ── phone ──────────────────────────────────────────────────────────────
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = watch(await phone.newPage());
    await pp.goto(`${BASE}/q/${quoteToken}`, NAV);
    await pp.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
    check("on a phone: the quote form", (await pp.locator("[data-link-paused]").count()) === 0 && /Foundation: footings and slab/.test((await pp.textContent("body")) ?? ""));
    check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 3));
  } finally {
    await browser.close();
    cleanUp();
  }
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
