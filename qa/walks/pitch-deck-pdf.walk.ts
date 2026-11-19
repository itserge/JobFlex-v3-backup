// WALK — the pitch deck as a PDF, and its links (2026-11-18; owner: "pull out the pitch deck from the investors link,
// in a separate PDF file … that we would send it to anyone we want", "add Founder … and … Co-founder CEO", "add a
// custom link as well, to send the link to anyone").
//
//   panel     /admin/investors: the founders' box with the owner's two founders, the two downloads, "A link to send";
//   download  with today's figures and without — a PDF each, the day in its name, the figure pages only in the first;
//             a signed-out caller gets nothing;
//   team      a single dash in the founders' box takes the team page off; the founders come back when it is cleared;
//   link      a named link opens the PDF with no sign-in, on a computer and on a phone; opens are counted; a link made
//             with figures warns first and carries the figure pages; a closed link and a made-up one say "not active";
//   untouched the investor link's own words (the raise, what's next) are the same after the walk;
//   phone     no sideways scroll.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test — a platform admin on the stand) and a SQLite
// DATABASE_URL (the walk empties the deck's links and its own rate-limit rows first). QA_WALK_SHOTS = a folder for
// the pictures.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { askLines, splitLines } from "../../src/lib/investorPitchShared";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 120_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const PAGE = "/admin/investors";

const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL (it empties the deck's links).");
  return u.slice(5);
})();
const sql = (q: string) => execFileSync("sqlite3", [dbFile, q], { encoding: "utf8" }).trim();

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 600)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}

/** The pages a PDF holds: its page objects, counted. */
const pagesIn = (buf: Buffer) => (buf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
const isPdf = (buf: Buffer) => buf.subarray(0, 5).toString("latin1") === "%PDF-";

async function panel(page: Page) {
  await page.goto(`${BASE}${PAGE}`, NAV);
  const p = page.locator("[data-pitch-words]");
  await p.waitFor({ timeout: 120_000 });
  await p.scrollIntoViewIfNeeded();
  // The buttons answer only once the page's code has loaded: wait for a box to take typing.
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLTextAreaElement>('[data-pitch-box="team"]');
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, undefined, { timeout: 120_000 });
  return p;
}

async function main() {
  // A clean start: the deck's own rows only, on the stand's own file.
  sql(`delete from SyncState where key = 'pitchDeckLinks' or key like 'pitchDeckOpen:%' or key like 'rl:pitch-deck:%';`);
  const pitchBefore = sql(`select cursor from SyncState where key = 'investorPitch';`);
  // What the investor link shows of the saved words: the raise (the owner's, else the first draft) and what's next.
  const wordsOf = (cursor: string) => {
    try {
      const v = JSON.parse(cursor || "{}") as { ask?: string; roadmap?: string };
      return JSON.stringify([askLines(v.ask ?? ""), splitLines(v.roadmap ?? "")]);
    } catch {
      return "?";
    }
  };

  const browser: Browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner (a platform admin on the stand)", r.ok, r.note);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const page = watch(await ctx.newPage());

  // ── the panel ──────────────────────────────────────────────────────────────
  const p = await panel(page);
  const teamBox = p.locator('[data-pitch-box="team"]');
  const teamText = await teamBox.inputValue();
  check("the founders' box holds the owner's two founders", /Dmitriy Apetenok — Founder, CPO & CTO/.test(teamText) && /Serge Ermolov — Co-founder, CEO/.test(teamText), teamText);
  check("…and says it is on the PDF only", /PDF only/.test((await p.textContent()) ?? "") && /never on the investor link/.test((await p.textContent()) ?? ""));
  check("two downloads: with today's figures, and without", (await p.locator("[data-pitch-pdf-figures]").getAttribute("href")) === "/api/admin/investors/pitch-deck" && (await p.locator("[data-pitch-pdf-plain]").getAttribute("href")) === "/api/admin/investors/pitch-deck?figures=0");
  check("no link yet", (await p.locator("[data-pitch-links-empty]").count()) === 1);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "01-panel.png") });

  // ── the downloads ──────────────────────────────────────────────────────────
  const full = await ctx.request.get(`${BASE}/api/admin/investors/pitch-deck`, { timeout: 120_000 });
  const fullBody = await full.body();
  const today = new Date().toISOString().slice(0, 4);
  check("with figures: a PDF", full.status() === 200 && full.headers()["content-type"] === "application/pdf" && isPdf(fullBody), [full.status(), full.headers()["content-type"]]);
  check("…a file to keep, the day in its name", new RegExp(`^attachment; filename="JobFlex-pitch-deck-${today}-\\d\\d-\\d\\d\\.pdf"$`).test(full.headers()["content-disposition"] ?? ""), full.headers()["content-disposition"]);
  check("…never kept by a browser or a proxy", /no-store/.test(full.headers()["cache-control"] ?? ""));
  const plain = await ctx.request.get(`${BASE}/api/admin/investors/pitch-deck?figures=0`, { timeout: 120_000 });
  const plainBody = await plain.body();
  const figurePages = pagesIn(fullBody) - pagesIn(plainBody);
  check("without figures: a PDF, named so", plain.status() === 200 && isPdf(plainBody) && /-no-figures\.pdf"$/.test(plain.headers()["content-disposition"] ?? ""), plain.headers()["content-disposition"]);
  check("…without the figure pages (four, or five when MRR is read)", figurePages === 4 || figurePages === 5, [pagesIn(fullBody), pagesIn(plainBody)]);
  check("the screens are in the file", plainBody.length > 600_000, plainBody.length);
  const anon = await browser.newContext();
  const refused = await anon.request.get(`${BASE}/api/admin/investors/pitch-deck`, { timeout: 60_000, maxRedirects: 0 });
  check("a signed-out caller gets no file", refused.status() === 401 && !isPdf(await refused.body()), refused.status());

  // ── the team page ──────────────────────────────────────────────────────────
  await teamBox.fill("-");
  check("a change to the founders asks to be saved first", /Save the words first/.test((await p.locator("[data-pitch-pdf]").textContent()) ?? ""));
  await p.locator("[data-pitch-save]").click();
  await page.getByText("Saved — the Pitch deck shows it now.").waitFor({ timeout: 30_000 });
  const noTeam = await (await ctx.request.get(`${BASE}/api/admin/investors/pitch-deck?figures=0`, { timeout: 120_000 })).body();
  check("a single dash takes the team page off", pagesIn(noTeam) === pagesIn(plainBody) - 1, [pagesIn(noTeam), pagesIn(plainBody)]);
  await teamBox.fill("");
  await p.locator("[data-pitch-save]").click();
  await page.getByText("Saved — the Pitch deck shows it now.").waitFor({ timeout: 30_000 });
  check("cleared, the box shows the founders again", /Dmitriy Apetenok/.test(await teamBox.inputValue()));
  const teamBack = await (await ctx.request.get(`${BASE}/api/admin/investors/pitch-deck?figures=0`, { timeout: 120_000 })).body();
  check("…and the team page is back", pagesIn(teamBack) === pagesIn(plainBody));

  // ── a link to send ─────────────────────────────────────────────────────────
  await p.locator("[data-pitch-link-name]").fill("Acme Capital (NY)");
  check("the name shows how the link will read", /\/pitch\/acme-capital-ny-…/.test((await p.locator("[data-pitch-links]").textContent()) ?? ""));
  check("without figures is the choice a link starts on", await p.locator('[data-pitch-link-kind="plain"]').isChecked());
  await p.locator("[data-pitch-link-make]").click();
  const row = p.locator("[data-pitch-link]").first();
  await row.waitFor({ timeout: 30_000 });
  const url = await row.locator("[data-pitch-link-url]").inputValue();
  check("a link is made, named for whom it is for", /\/pitch\/acme-capital-ny-[a-z2-9]{10}$/.test(url) && url.startsWith(BASE), url);
  check("…marked without figures, not opened yet", /Without figures/.test((await row.textContent()) ?? "") && /not opened yet/.test((await row.textContent()) ?? ""));
  check("the name box is empty again", (await p.locator("[data-pitch-link-name]").inputValue()) === "");

  const opened = await anon.request.get(url, { timeout: 120_000, maxRedirects: 0 });
  const openedBody = await opened.body();
  check("anyone with the link gets the PDF — no sign-in, no door", opened.status() === 200 && opened.headers()["content-type"] === "application/pdf" && isPdf(openedBody), opened.status());
  check("…shown in the browser, not saved as a file", /^inline; filename="JobFlex-pitch-deck-.*-no-figures\.pdf"$/.test(opened.headers()["content-disposition"] ?? ""), opened.headers()["content-disposition"]);
  check("…the same pages as the download without figures", pagesIn(openedBody) === pagesIn(plainBody), [pagesIn(openedBody), pagesIn(plainBody)]);
  check("…and search engines are told to stay out", /noindex/.test(opened.headers()["x-robots-tag"] ?? ""));
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
  const onPhone = await phone.request.get(url, { timeout: 120_000, maxRedirects: 0 });
  check("a phone gets the same file, not sent elsewhere", onPhone.status() === 200 && isPdf(await onPhone.body()), onPhone.status());

  // The count is written after the answer has gone out: give it a moment.
  let counted = "";
  for (let i = 0; i < 20 && !/opened 2 times/.test(counted); i++) {
    await page.waitForTimeout(500);
    await panel(page);
    counted = (await page.locator("[data-pitch-link]").first().textContent()) ?? "";
  }
  check("both opens are counted", /opened 2 times, last /.test(counted), counted);
  if (SHOTS) await page.locator("[data-pitch-words]").screenshot({ path: path.join(SHOTS, "02-link.png") });

  // ── a link with the figures ────────────────────────────────────────────────
  const p2 = page.locator("[data-pitch-words]");
  check("no warning while the choice is without figures", (await p2.locator("[data-pitch-link-warn]").count()) === 0);
  await p2.locator('[data-pitch-link-kind="figures"]').check();
  check("with figures warns what anyone with the link will see", /paying customers, MRR, ad spend/.test((await p2.locator("[data-pitch-link-warn]").textContent()) ?? ""));
  await p2.locator("[data-pitch-link-make]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-pitch-link]").length === 2, undefined, { timeout: 30_000 });
  const figRow = p2.locator("[data-pitch-link]").first();
  const figUrl = await figRow.locator("[data-pitch-link-url]").inputValue();
  check("a link with no name is ten signs", /\/pitch\/[a-z2-9]{10}$/.test(figUrl) && /No name/.test((await figRow.textContent()) ?? "") && /With figures/.test((await figRow.textContent()) ?? ""), figUrl);
  const figOpened = await (await anon.request.get(figUrl, { timeout: 120_000 })).body();
  check("…and opens the deck with the figure pages", isPdf(figOpened) && pagesIn(figOpened) === pagesIn(fullBody), [pagesIn(figOpened), pagesIn(fullBody)]);

  // ── closing ────────────────────────────────────────────────────────────────
  await figRow.locator("[data-pitch-link-close]").click();
  check("Close asks first", (await figRow.locator("[data-pitch-link-close-yes]").count()) === 1);
  await figRow.locator("[data-pitch-link-close-yes]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-pitch-link]").length === 1, undefined, { timeout: 30_000 });
  const closed = await anon.request.get(figUrl, { timeout: 60_000 });
  check("a closed link says it is not active, and gives no file", closed.status() === 404 && /not active/.test(await closed.text()), closed.status());
  check("the other link still opens", isPdf(await (await anon.request.get(url, { timeout: 120_000 })).body()));
  const madeUp = await anon.request.get(`${BASE}/pitch/acme-capital-ny-aaaaaaaaaa`, { timeout: 60_000 });
  const nameOnly = await anon.request.get(`${BASE}/pitch/acme-capital-ny`, { timeout: 60_000 });
  check("a made-up ending, or the name alone, opens nothing", madeUp.status() === 404 && nameOnly.status() === 404, [madeUp.status(), nameOnly.status()]);

  // ── untouched, and the phone ───────────────────────────────────────────────
  check("the investor link's own words — the raise, what's next — are as they were", wordsOf(sql(`select cursor from SyncState where key = 'investorPitch';`)) === wordsOf(pitchBefore));
  const small = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const sp = watch(await small.newPage());
  await panel(sp);
  const over = await sp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("phone: no sideways scroll", over <= 1, over);
  if (SHOTS) await sp.locator("[data-pitch-words]").screenshot({ path: path.join(SHOTS, "03-phone.png") });

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 4));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
