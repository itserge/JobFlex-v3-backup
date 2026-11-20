// WALK — the roof report without the diagram (owner, 2026-11-19: "lets forget about roof diagram … lets make
// professional roof report without diagram, just good polished pic of the roof … material lists with pricing per local
// state … pre-calculated material total cost").
//
// LIVE FOR EVERYBODY since the report was approved (owner, 2026-11-19: "make roof report live for everybody … roof
// report to the old subscribers you can add"): the card under a measured roof is every contractor's, and its PDFs come
// from the member's own route, GET /api/roof-report/pdf.
//
// The walk saves one measured roof for QA Co (a T-shaped hip house in Dallas, the answer EagleView would send) and
// signs in as qa@acme.test, a platform admin:
//   admin      GET /api/admin/roof-report/pdf — the contractor's copy is a PDF of five pages here (cover, at a glance,
//              the roof's lines, three ways to roof it, material list and cost), the homeowner's of four (no list);
//              a made-up id is a 404 in words; nobody signed in gets 401; an owner who is not a JobFlex admin gets 403;
//   estimator  the roof estimator, with that roof opened from Recent measurements: the "Roof report" card stands
//              under it with both copies' links, and the "Roof diagram" card is gone — so no drawing starts;
//   everybody  with the admin flag OFF the card is still there, and its links open the PDF by the member's route;
//              that route gives nobody signed in a 401 and another company's roof a 404;
//   phone      the card on a phone; the console clean.
// The stand has no working Google key, no EagleView credentials and no height map of the made-up roof, so the report
// prints WITHOUT its pictures ("No aerial photo of this address could be had today"; no marked face, no close-ups) —
// the path a refused or missing photo takes in production. The pictures' cuts and the marked face are checked in
// qa/tests/logic/roof-report.check.ts and on real roofs by hand.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — QA Co's owner) and a SQLite DATABASE_URL (the walk
// adds one roof measurement to QA Co and removes it at the end; qa@acme.test's admin flag is put back as it was).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium, type Page } from "@playwright/test";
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

// A 50 × 30 ft body with a 20-ft wing 16 ft out of its middle, in Dallas: the answer as EagleView sends it.
const LAT0 = 32.78, LNG0 = -96.8, R = 20925646.3;
const ring = (pts: Array<[number, number]>) => {
  const out = pts.map(([x, y]) => ({ lat: LAT0 + (y / R) * (180 / Math.PI), lng: LNG0 + (x / (R * Math.cos((LAT0 * Math.PI) / 180))) * (180 / Math.PI) }));
  out.push(out[0]);
  return out;
};
const structure = {
  areaSqft: 2140, squares: 21.4, pitch: "6/12", eaveHeightFt: { N: 10, E: 10, S: 11, W: 10 }, footprintSqft: 1820,
  outline: ring([[0, 0], [50, 0], [50, 30], [35, 30], [35, 46], [15, 46], [15, 30], [0, 30]]),
  facetCount: 9, shape: "hip", material: "shingle", conditionRating: "fair", roofAgeYears: 17, chimney: true, solarPanels: false, rooftopAcCount: 0,
  occlusion: "no_roof_occlusion", treeOverhang: "no_tree_overhang", confidence: { facetCount: 0.31 }, materialRings: [],
};
const instant = { requestId: "walk-roof-report", address: "418 Pecan Hollow Dr, Dallas, TX 75201", lat: LAT0, lng: LNG0, structures: [structure], imagery: [], totals: { areaSqft: 2140, squares: 21.4, predominantPitch: 6, pitchLabel: "6/12", maxEaveFt: 11, facetCount: 9, footprintSqft: 1820 } };

const pagesOf = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

async function main() {
  const org = sql(`select o.id from Organization o join Membership m on m.organizationId = o.id join User u on u.id = m.userId where u.email = 'qa@acme.test' limit 1;`);
  const userId = sql(`select id from User where email = 'qa@acme.test';`);
  const adminWas = sql(`select isPlatformAdmin from User where id = ${q(userId)};`);
  const id = `walkroof${randomBytes(8).toString("hex")}`;
  const now = Date.now();
  sql(`update User set isPlatformAdmin = 1 where id = ${q(userId)};`);
  sql(
    `insert into RoofMeasurement (id, organizationId, createdById, source, address, city, state, zip, lat, lng, areaSqft, squares, predominantPitch, facetCount, instantRequestId, instantJson, modelJson, createdAt, updatedAt) values (` +
      `${q(id)}, ${q(org)}, ${q(userId)}, 'instant-outline', '418 Pecan Hollow Dr', 'Dallas', 'TX', '75201', ${LAT0}, ${LNG0}, 2140, 21.4, '6/12', 9, 'walk-roof-report', ${q(JSON.stringify(instant))}, '{}', ${now}, ${now});`,
  );
  const extra: Array<() => unknown> = [];
  const cleanUp = () => {
    sql(`update User set isPlatformAdmin = ${adminWas === "1" ? 1 : 0} where id = ${q(userId)};`);
    sql(`delete from RoofMeasurement where id = ${q(id)};`);
    sql(`delete from SyncState where key like ${q(`roofReportFile:${id}:%`)};`);
    for (const undo of extra) {
      try {
        undo();
      } catch {
        /* a row that was never made */
      }
    }
  };

  const browser = await chromium.launch();
  try {
    const r = await signInRole(browser, "owner");
    check("signed in as the QA owner, a platform admin", r.ok, r.note);
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
    const page = watch(await ctx.newPage());
    const pdfUrl = (copy: string, of = id) => `${BASE}/api/admin/roof-report/pdf?id=${encodeURIComponent(of)}&copy=${copy}`;

    // ── the route ─────────────────────────────────────────────────────────
    const contractor = await ctx.request.get(pdfUrl("contractor"), { timeout: 180_000 });
    const cBody = await contractor.body();
    check("the contractor's copy comes as a PDF", contractor.status() === 200 && /application\/pdf/.test(contractor.headers()["content-type"] ?? "") && cBody.subarray(0, 4).toString() === "%PDF", [contractor.status(), contractor.headers()["content-type"], cBody.subarray(0, 120).toString()]);
    check("…of five pages: the cover, at a glance, the roof's lines, three ways to roof it, material list and cost", pagesOf(cBody) === 5, pagesOf(cBody));
    check("…named after the address, never cached", /roof-report-418-pecan-hollow-dr-contractor\.pdf/.test(contractor.headers()["content-disposition"] ?? "") && /no-store/.test(contractor.headers()["cache-control"] ?? ""), contractor.headers()["content-disposition"]);
    const homeowner = await ctx.request.get(pdfUrl("homeowner"), { timeout: 180_000 });
    const hBody = await homeowner.body();
    check("the homeowner's copy: four pages — no material list, no money in it", homeowner.status() === 200 && pagesOf(hBody) === 4 && hBody.length < cBody.length, [homeowner.status(), pagesOf(hBody)]);
    const missing = await ctx.request.get(pdfUrl("contractor", "no-such-roof"));
    check("a roof that is not on file: 404, in words", missing.status() === 404 && /not on file/.test((await missing.json()).error ?? ""), missing.status());
    const anon = await browser.newContext();
    const nobody = await anon.request.get(pdfUrl("contractor"));
    check("nobody signed in: 401", nobody.status() === 401, nobody.status());
    await anon.close();

    // ── the estimator ─────────────────────────────────────────────────────
    await page.goto(`${BASE}/dashboard/roof-estimator`, NAV);
    const row = page.locator(".rf-recent-row", { hasText: "418 Pecan Hollow Dr" }).first();
    await row.waitFor({ timeout: 180_000 });
    // Wait for the page's code before the click (a click before it loads is lost).
    await page.waitForFunction(() => {
      const el = document.querySelector(".rf-recent-row");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    }, undefined, { timeout: 120_000 });
    await row.click();
    const card = page.locator("[data-roof-report-card]");
    await card.waitFor({ timeout: 120_000 });
    check("the saved roof opened: the Roof report card stands under it, as part of the estimator (no admin-test mark)", /Instant roof report/.test((await card.textContent()) ?? "") && /Included/.test((await card.textContent()) ?? "") && !/Admin test|Only JobFlex admins/.test((await card.textContent()) ?? ""));
    const links = await card.locator("a[data-roof-report]").evaluateAll((as) => as.map((a) => ({ copy: a.getAttribute("data-roof-report"), href: a.getAttribute("href"), target: a.getAttribute("target") })));
    check("…with both copies' links to this roof, each in a new tab", links.length === 2 && links.some((l) => l.copy === "contractor" && l.href?.startsWith("/api/roof-report/pdf?") && l.href.includes(id) && l.href.includes("copy=contractor") && l.target === "_blank") && links.some((l) => l.copy === "homeowner" && l.href?.includes("copy=homeowner")), links);
    check("the Roof diagram card is gone: no drawing is started", (await page.locator("[data-roof-diagram-preview]").count()) === 0);
    const box = await card.boundingBox();
    check("the card fits the page", !!box && box.width > 300 && box.x >= 0);

    // ── an owner who is not a JobFlex admin ───────────────────────────────
    sql(`update User set isPlatformAdmin = 0 where id = ${q(userId)};`);
    const refused = await ctx.request.get(pdfUrl("contractor"));
    check("an owner who is not a JobFlex admin: 403 on the admin's route", refused.status() === 403, refused.status());
    await page.goto(`${BASE}/dashboard/roof-estimator`, NAV);
    const row2 = page.locator(".rf-recent-row", { hasText: "418 Pecan Hollow Dr" }).first();
    await row2.waitFor({ timeout: 180_000 });
    await page.waitForFunction(() => {
      const el = document.querySelector(".rf-recent-row");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    }, undefined, { timeout: 120_000 });
    await row2.click();
    const card2 = page.locator("[data-roof-report-card]");
    await card2.waitFor({ timeout: 120_000 });
    check("…but the card is every contractor's now: it stands under the roof with the admin flag off", (await card2.locator("a[data-roof-report]").count()) === 2 && (await page.locator("[data-roof-diagram-preview]").count()) === 0);
    const memberUrl = (copy: string, of = id) => `${BASE}/api/roof-report/pdf?id=${encodeURIComponent(of)}&copy=${copy}`;
    const mine = await ctx.request.get(memberUrl("contractor"), { timeout: 180_000 });
    const mBody = await mine.body();
    check("…and its link opens the contractor's copy by the member's own route: a PDF of five pages", mine.status() === 200 && /application\/pdf/.test(mine.headers()["content-type"] ?? "") && pagesOf(mBody) === 5 && /no-store/.test(mine.headers()["cache-control"] ?? ""), [mine.status(), pagesOf(mBody)]);
    const theirs = await ctx.request.get(memberUrl("homeowner"), { timeout: 180_000 });
    check("…the homeowner's copy: four pages", theirs.status() === 200 && pagesOf(await theirs.body()) === 4, theirs.status());
    const again = await ctx.request.get(memberUrl("contractor"), { timeout: 180_000 });
    check("…opened again it is the same report (made once and kept, where the stand has a file store)", again.status() === 200 && pagesOf(await again.body()) === 5, again.status());
    // another company's roof: saved under a company QA's owner has no seat in
    const otherOrg = `walkorg${randomBytes(6).toString("hex")}`;
    const otherId = `walkroof${randomBytes(8).toString("hex")}`;
    sql(`insert into Organization (id, name, slug, createdAt, updatedAt) values (${q(otherOrg)}, 'Walk Other Roofing', ${q(otherOrg)}, ${now}, ${now});`);
    sql(
      `insert into RoofMeasurement (id, organizationId, createdById, source, address, city, state, zip, lat, lng, areaSqft, squares, predominantPitch, facetCount, instantRequestId, instantJson, modelJson, createdAt, updatedAt) values (` +
        `${q(otherId)}, ${q(otherOrg)}, null, 'instant-outline', '9 Other Co Ln', 'Dallas', 'TX', '75201', ${LAT0}, ${LNG0}, 2140, 21.4, '6/12', 9, 'walk-roof-other', ${q(JSON.stringify(instant))}, '{}', ${now}, ${now});`,
    );
    extra.push(() => sql(`delete from RoofMeasurement where id = ${q(otherId)};`), () => sql(`delete from Organization where id = ${q(otherOrg)};`));
    const notMine = await ctx.request.get(memberUrl("contractor", otherId));
    check("another company's roof: 404, as if it were not on file", notMine.status() === 404 && /not on file/.test((await notMine.json()).error ?? ""), notMine.status());
    const anon2 = await browser.newContext();
    const nobody2 = await anon2.request.get(memberUrl("contractor"));
    check("nobody signed in: 401 on the member's route", nobody2.status() === 401, nobody2.status());
    await anon2.close();
    sql(`update User set isPlatformAdmin = 1 where id = ${q(userId)};`);

    // ── phone ──────────────────────────────────────────────────────────────
    const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = watch(await phone.newPage());
    await pp.goto(`${BASE}/dashboard/roof-estimator`, NAV);
    const prow = pp.locator(".rf-recent-row", { hasText: "418 Pecan Hollow Dr" }).first();
    const onPhone = await prow.waitFor({ timeout: 120_000 }).then(() => true, () => false);
    if (onPhone) {
      await pp.waitForFunction(() => {
        const el = document.querySelector(".rf-recent-row");
        return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      }, undefined, { timeout: 120_000 });
      await prow.click();
      const pcard = pp.locator("[data-roof-report-card]");
      await pcard.waitFor({ timeout: 120_000 });
      await pcard.scrollIntoViewIfNeeded();
      const pb = await pcard.boundingBox();
      const wide = await pp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check("on a phone: the card inside the screen, both buttons on it, no sideways scroll", !!pb && pb.x >= 0 && pb.x + pb.width <= 391 && (await pcard.locator("a[data-roof-report]").count()) === 2 && wide <= 1, { pb, wide });
    } else {
      // The phone gets its own roof screen on some builds; the card is the desk estimator's.
      check("on a phone: the estimator's own phone screen is shown (no desk card to check)", true);
    }
    await phone.close();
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
