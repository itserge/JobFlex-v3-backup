// A PROJECT'S BUILDING PLANS (2026-11-18), walked on a stand: a plan set is uploaded on the project page (a file that
// is not a plan is refused in words), opens in the viewer sheet by sheet, downloads, is shown to the client and
// hidden again; "Ask the plan" finds the sheets that answer "Windows", reads them and gives one list — the schedule's
// numbers, a different count on the floor plan as a thing to check — whose ticked lines go on the to-buy list once;
// the list is kept ("Asked before"); a question the set cannot answer says so; "Send to subs" opens a request with
// the plan ticked and the sub's link serves the file; the plan is removed with what was kept for it. The phone page
// has the same card.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/project-plans.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), QA_PASS_OWNER; the fake model (qa/fixtures/assistant-fake-
// openai.ts) on OPENAI_BASE_URL. QA_WALK_SHOTS = a folder for the pictures.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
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
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 120_000 };
const DESK = { width: 1440, height: 1000 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string, full = false) => {
  if (!SHOTS) return;
  // The project page reveals its cards one after another; a picture taken at once is a faded one.
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}
async function open(browser: Browser, phone = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: authFile("owner"), ...(phone ? PHONE : { viewport: DESK }) });
  return { ctx, page: watch(await ctx.newPage()) };
}
async function goto(page: Page, url: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
}

/** The desk's project page shows one part at a time (2026-11-18, project-detail-blueprint/project-sections): open the one
 *  a card is in, by its tab. */
async function part(page: Page, id: string) {
  await hydrated(page, `[data-section-tab="${id}"]`);
  await page.locator(`[data-section-tab="${id}"]`).click();
  await page.locator(`[data-project-section="${id}"]`).waitFor({ timeout: 30_000 });
}

/** A server-drawn button is on the screen before React has taken it over; a press then does nothing. Wait until the
 *  element is React's (it carries the fiber's own key). */
async function hydrated(page: Page, selector: string) {
  await page.locator(selector).first().waitFor({ timeout: 120_000 });
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, selector, { timeout: 120_000 });
}

const TAG = `w${Date.now().toString(36)}`;
const prisma = client();

// ── the plan set: a cover with a few words (the reader has to LOOK at it), a floor plan with its marks, the
//    schedules. The floor plan shows W2 three times; the schedule says two — the list has to say so. ──
function sheetHtml(): string {
  const dims = Array.from({ length: 64 }, (_, i) => `<span style="left:${40 + (i % 16) * 100}px;top:${190 + Math.floor(i / 16) * 150}px">${10 + i}'-${i % 12}"</span>`).join("");
  const marks = ["W1", "W1", "W1", "W1", "W2", "W2", "W2", "W3", "D1", "D2", "D2", "D2"].map((m, i) => `<span class="mk" style="left:${120 + i * 130}px;top:${820 + (i % 3) * 60}px">${m}</span>`).join("");
  const rooms = ["KITCHEN", "DINING", "LIVING ROOM", "PRIMARY BEDROOM", "BEDROOM 2", "BATH", "MUDROOM", "GARAGE"].map((r, i) => `<span class="rm" style="left:${150 + (i % 4) * 400}px;top:${330 + Math.floor(i / 4) * 300}px">${r}</span>`).join("");
  const win = [
    ["W1", `3'-0" x 5'-0"`, "DOUBLE HUNG", "4", "TEMPERED AT BATH"],
    ["W2", `4'-0" x 4'-0"`, "CASEMENT", "2", "EGRESS"],
    ["W3", `6'-0" x 5'-0"`, "FIXED", "1", "LOW-E"],
  ];
  const door = [
    ["D1", `3'-0" x 6'-8"`, "ENTRY", "1", "FIBERGLASS"],
    ["D2", `2'-8" x 6'-8"`, "INTERIOR", "3", "SOLID CORE"],
  ];
  const table = (title: string, rows: string[][]) => `<h2>${title}</h2><table><tr><th>MARK</th><th>SIZE</th><th>TYPE</th><th>QTY</th><th>REMARKS</th></tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
  const notes = Array.from({ length: 30 }, (_, i) => `<p>${i + 1}. ALL GLAZING WITHIN 24 IN. OF A DOOR TO BE TEMPERED. VERIFY ROUGH OPENINGS WITH THE MANUFACTURER BEFORE FRAMING.</p>`).join("");
  return `<html><head><style>
    @page { size: 24in 18in; margin: 0 }
    body { margin: 0; font: 15px Arial, sans-serif }
    .sheet { position: relative; width: 24in; height: 18in; page-break-after: always; box-sizing: border-box; border: 4px solid #000; overflow: hidden }
    .sheet span { position: absolute; font-size: 12px }
    .mk { font-weight: bold; font-size: 15px !important; border: 1px solid #000; border-radius: 50%; padding: 4px }
    .rm { font-size: 20px !important; font-weight: bold }
    .tb { position: absolute; right: 20px; bottom: 20px; border: 2px solid #000; padding: 12px 18px; font-size: 22px; font-weight: bold }
    h1 { position: absolute; left: 60px; top: 40px; font-size: 44px } h2 { margin: 30px 60px 8px; font-size: 22px }
    table { margin: 0 60px; border-collapse: collapse } td, th { border: 1px solid #000; padding: 6px 16px; font-size: 15px } p { margin: 4px 60px; font-size: 12px }
  </style></head><body>
    <div class="sheet"><h1>MAPLE HOUSE</h1><div class="tb">A-0 COVER</div></div>
    <div class="sheet"><h1>MAIN FLOOR PLAN</h1>${dims}${rooms}${marks}<div class="tb">A-1 MAIN FLOOR PLAN</div></div>
    <div class="sheet"><div style="height:60px"></div>${table("WINDOW SCHEDULE", win)}${table("DOOR SCHEDULE", door)}<h2>GENERAL NOTES</h2>${notes}<div class="tb">A-5 WINDOW AND DOOR SCHEDULES</div></div>
  </body></html>`;
}

async function main() {
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const me = await prisma.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = await prisma.membership.findFirst({ where: { userId: me!.id }, select: { organizationId: true } });
  const org = mem!.organizationId;

  // ── the plan set as a PDF, and a file that is not a plan ──
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plans-walk-"));
  const pdfPath = path.join(dir, "Maple_house_permit_set.pdf");
  {
    const p = await browser.newPage();
    await p.setContent(sheetHtml());
    await p.pdf({ path: pdfPath, width: "24in", height: "18in", printBackground: true });
    await p.close();
  }
  const pdfBytes = fs.statSync(pdfPath).size;
  const txtPath = path.join(dir, "notes.txt");
  fs.writeFileSync(txtPath, "not a plan");

  // ── the records: a client's remodel with two stages, a window sub ──
  const cl = await prisma.client.create({ data: { organizationId: org, name: `Maple Family ${TAG}`, email: `maple-${TAG}@example.com` } });
  const project = await prisma.project.create({ data: { organizationId: org, name: `Maple house ${TAG}`, clientId: cl.id, kind: "NEW_BUILD" } });
  await prisma.projectStage.create({ data: { projectId: project.id, name: "Framing", position: 0 } });
  const stWin = await prisma.projectStage.create({ data: { projectId: project.id, name: "Windows and doors", position: 1 } });
  const sub = await prisma.contractor.create({ data: { organizationId: org, name: `Glass Bros ${TAG}`, trade: "Windows & Doors", email: `glass-${TAG}@example.com` } });

  const { ctx, page } = await open(browser);
  await goto(page, `/dashboard/projects/${project.id}?section=stages`);
  const card = page.locator("[data-project-plans]");
  await hydrated(page, "[data-project-plans] [data-plans-upload]");
  await card.scrollIntoViewIfNeeded();
  check("the project page has the Building plans card, empty, with a place to drop the set", (await card.getAttribute("data-plans-count")) === "0" && (await card.locator("[data-plans-drop]").count()) === 1 && (await card.locator("[data-plans-upload]").isVisible()));
  await shot(page, "plans-01-empty");

  // ── a file that is not a plan is refused in words, and nothing is kept ──
  await card.locator("[data-plans-file]").setInputFiles(txtPath);
  const refused = card.locator('[data-plans-uploading="failed"]');
  await refused.waitFor({ timeout: 20_000 });
  check("a text file is refused in plain words", /PDF or a picture/.test((await refused.textContent()) ?? ""), await refused.textContent());
  await refused.locator("button").click();
  check("nothing was kept for it", (await prisma.projectFile.count({ where: { projectId: project.id } })) === 0);

  // ── the plan set goes up and is one of the project's files ──
  await card.locator("[data-plans-file]").setInputFiles(pdfPath);
  const row = card.locator("[data-project-plan]");
  await row.waitFor({ timeout: 60_000 });
  const file = await prisma.projectFile.findFirst({ where: { projectId: project.id } });
  check("the plan is kept as the project's file: a PLAN, the office's, under the project's plans folder", !!file && file.kind === "PLAN" && !file.isLink && !file.clientVisible && file.contentType === "application/pdf" && file.bytes === pdfBytes && file.url.includes(`projects/${project.id}/plans/`), file && { kind: file.kind, bytes: file.bytes, url: file.url.slice(0, 60) });
  check("the row shows its name without the ending, the size and who added it", /Maple house permit set/.test((await row.textContent()) ?? "") && /KB|MB/.test((await row.textContent()) ?? ""), await row.textContent());
  check("the card says what it is for now", /on the project/.test((await card.locator("[data-plans-note]").textContent()) ?? ""));
  await shot(page, "plans-02-uploaded");
  const planId = file!.id;

  // ── it opens in the viewer, every sheet; it downloads; a stranger gets nothing ──
  await row.locator("[data-plan-open]").click();
  await page.locator("[data-doc-page]").nth(2).waitFor({ timeout: 60_000 });
  check("the viewer draws the set's three sheets", (await page.locator("[data-doc-page]").count()) === 3);
  const scroller = await page.locator("[data-doc-viewer] [data-doc-page]").first().evaluate((el) => { const body = el.parentElement!.parentElement!; return { fits: body.clientHeight < window.innerHeight, scrolls: body.scrollHeight > body.clientHeight }; });
  check("the sheets scroll inside the viewer's frame", scroller.fits && scroller.scrolls, scroller);
  await shot(page, "plans-03-viewer");
  await page.keyboard.press("Escape");
  await page.locator("[data-doc-page]").first().waitFor({ state: "detached", timeout: 10_000 });
  const dl = await ctx.request.get(`${BASE}/api/projects/plans/file/${planId}?download=1`);
  check("Download gives the file under its own name", dl.status() === 200 && /attachment; filename="Maple-house-permit-set\.pdf"/.test(dl.headers()["content-disposition"] ?? "") && (await dl.body()).byteLength === pdfBytes, { status: dl.status(), cd: dl.headers()["content-disposition"] });
  const anon = await browser.newContext();
  const stranger = await anon.request.get(`${BASE}/api/projects/plans/file/${planId}`);
  check("the file is not served without the office's session", stranger.status() === 404 || stranger.status() === 401 || stranger.status() === 403 || /login/.test(stranger.url()), stranger.status());
  await anon.close();

  // ── a long set: every sheet has its place, and only the ones near the screen are painted ──
  const longPath = path.join(dir, "Structural_set.pdf");
  {
    const p = await browser.newPage();
    await p.setContent(`<html><body style="margin:0;font:20px Arial">${Array.from({ length: 12 }, (_, i) => `<div style="${i < 11 ? "page-break-after:always;" : ""}height:16in;padding:0.5in;box-sizing:border-box"><h1>S-${i + 1} FRAMING PLAN</h1></div>`).join("")}</body></html>`);
    await p.pdf({ path: longPath, width: "24in", height: "18in" });
    await p.close();
  }
  await card.locator("[data-plans-file]").setInputFiles(longPath);
  const longRow = card.locator("[data-project-plan]", { hasText: "Structural set" });
  await longRow.waitFor({ timeout: 60_000 });
  check("a second plan sits beside the first, and the two can go to the subs together", (await card.locator("[data-project-plan]").count()) === 2 && (await card.locator("[data-plans-send-all]").count()) === 1);
  await longRow.locator("[data-plan-open]").click();
  await page.locator('[data-doc-page="12"]').waitFor({ state: "attached", timeout: 60_000 });
  await page.locator('[data-doc-page="1"][data-doc-painted]').waitFor({ state: "attached", timeout: 60_000 });
  const widths = () => page.locator("[data-doc-page]").evaluateAll((els) => els.map((e) => (e as HTMLCanvasElement).width));
  const atTop = await widths();
  check("a twelve-sheet set gives every sheet its place and paints only the ones near the screen", atTop.length === 12 && atTop[0] > 1 && atTop[11] === 1, atTop);
  await page.locator('[data-doc-page="12"]').scrollIntoViewIfNeeded();
  await page.locator('[data-doc-page="12"][data-doc-painted]').waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForTimeout(500);
  const atEnd = await widths();
  check("scrolled to the end, the last sheet is painted and the first is let go", atEnd[11] > 1 && atEnd[0] === 1, atEnd);
  check("the viewer counts the sheet in view", /page 1[12] of 12/.test((await page.locator("[data-doc-viewer-pages]").textContent()) ?? ""), await page.locator("[data-doc-viewer-pages]").textContent());
  await page.keyboard.press("Escape");
  await page.locator("[data-doc-page]").first().waitFor({ state: "detached", timeout: 10_000 });
  await longRow.locator("[data-plan-remove]").click();
  await longRow.locator("[data-plan-remove-yes]").click();
  await longRow.waitFor({ state: "detached", timeout: 30_000 });
  check("a plan is removed after one more press in its row, never a browser dialog", (await prisma.projectFile.count({ where: { projectId: project.id } })) === 1);

  // ── the client's page: shown, then hidden again ──
  await row.locator("[data-plan-toggle]").click();
  await card.locator('[data-project-plan][data-plan-visible="1"]').waitFor({ timeout: 30_000 });
  check("one press puts the plan on the client's page", (await prisma.projectFile.findUnique({ where: { id: planId } }))!.clientVisible === true);
  await row.locator("[data-plan-toggle]").click();
  await card.locator('[data-project-plan][data-plan-visible="0"]').waitFor({ timeout: 30_000 });
  check("and one more takes it off", (await prisma.projectFile.findUnique({ where: { id: planId } }))!.clientVisible === false);

  // ── ask the plan: windows ──
  await row.locator("[data-plan-ask-open]").click();
  const ask = page.locator("[data-plan-ask]");
  await ask.waitFor({ timeout: 30_000 });
  await ask.locator('[data-plan-ask-chip="Windows"]').waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !(document.querySelector('[data-plan-ask-chip="Windows"]') as HTMLButtonElement | null)?.disabled, undefined, { timeout: 30_000 });
  await shot(page, "plans-04-ask-empty");
  await ask.locator('[data-plan-ask-chip="Windows"]').click();
  await ask.locator("[data-plan-ask-run]").waitFor({ timeout: 20_000 }).catch(() => {});
  await shot(page, "plans-05-ask-reading");
  const list = ask.locator("[data-plan-ask-list]");
  await list.waitFor({ timeout: 180_000 });
  const rows = list.locator("[data-plan-ask-row]");
  const texts = await rows.allTextContents();
  check("the list has the schedule's three windows with their sizes", texts.length === 3 && /Window W1 — 3'-0" x 5'-0"/.test(texts[0]) && /Window W2 — 4'-0" x 4'-0"/.test(texts[1]) && /Window W3 — 6'-0" x 5'-0"/.test(texts[2]), texts);
  const qtys = await rows.locator("[data-plan-ask-qty]").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  check("the quantities are the schedule's, not the floor plan's count", qtys.join(",") === "4,2,1", qtys);
  check("the answer says it in a sentence", /7 windows in 3 sizes/.test((await list.locator("[data-plan-ask-answer]").textContent()) ?? ""), await list.locator("[data-plan-ask-answer]").textContent());
  check("the count that differs on the floor plan is a thing to check before ordering", /Window W2: the schedule says 2, the plan on p\.2 shows 3/.test((await list.locator("[data-plan-ask-check]").textContent()) ?? ""), await list.locator("[data-plan-ask-check]").textContent());
  check("each line names the sheets it was read off", /p\.2 p\.3/.test(texts[0]), texts[0]);
  await shot(page, "plans-06-ask-list", true);
  const kept = await prisma.syncState.findUnique({ where: { key: `planIndex:${planId}` } });
  const index = kept ? (JSON.parse(kept.cursor) as { pages: number; notes: Array<{ page: number; title: string; about: string }> }) : null;
  check("the set was indexed once and the index kept: the cover by a look, the other two by their own words", !!index && index.pages === 3 && /COVER SHEET \(sheet 1\)/.test(index.notes[0].title) && /MAIN FLOOR PLAN/.test(`${index.notes[1].title} ${index.notes[1].about}`) && /WINDOW SCHEDULE/.test(index.notes[2].about), index?.notes.map((n) => `${n.title} | ${n.about.slice(0, 60)}`));

  // ── onto the to-buy list: two of the three, one quantity changed, for a stage — and only once ──
  await rows.nth(1).locator('input[type="checkbox"]').uncheck();
  await rows.nth(2).locator("[data-plan-ask-qty]").fill("2");
  await list.locator("[data-plan-ask-stage]").selectOption(stWin.id);
  const buy = list.locator("[data-plan-ask-buy]");
  check("the button says how many lines go", /Put 2 on the to-buy list/i.test((await buy.textContent()) ?? ""), await buy.textContent());
  await buy.click();
  await list.locator("[data-plan-ask-added]").waitFor({ timeout: 30_000 });
  const mats = await prisma.projectMaterial.findMany({ where: { projectId: project.id }, orderBy: { name: "asc" } });
  check("two lines are on the to-buy list, from the plan, with the sizes, the quantities and the stage", mats.length === 2 && mats.every((m) => m.source === "TAKEOFF" && m.stageId === stWin.id && m.unit === "each") && /^Window W1 — 3'-0" x 5'-0" \(double hung\)$/.test(mats[0].name) && mats[0].quantity === 4 && /^Window W3 — 6'-0" x 5'-0"/.test(mats[1].name) && mats[1].quantity === 2, mats.map((m) => `${m.name} ×${m.quantity} ${m.unit} ${m.source}`));
  check("the sheet says where to order them", /2 lines are on the to-buy list/.test((await list.locator("[data-plan-ask-added]").textContent()) ?? ""), await list.locator("[data-plan-ask-added]").textContent());
  await buy.click();
  await page.waitForFunction(() => /already/.test(document.querySelector("[data-plan-ask-added]")?.textContent ?? ""), undefined, { timeout: 30_000 });
  check("pressing again buys nothing twice", (await prisma.projectMaterial.count({ where: { projectId: project.id } })) === 2);

  // ── a question the set cannot answer says so; the list asked before opens at once ──
  await ask.locator("[data-plan-ask-input]").fill("the helicopter pad lights");
  await ask.locator("[data-plan-ask-go]").click();
  await ask.locator("[data-plan-ask-aside]").waitFor({ timeout: 120_000 });
  check("a thing that is on no sheet is said, not guessed", /no sheet for a helicopter pad/.test((await ask.locator("[data-plan-ask-aside]").textContent()) ?? "") && (await ask.locator("[data-plan-ask-list]").count()) === 0, await ask.locator("[data-plan-ask-aside]").textContent());
  const savedRow = ask.locator("[data-plan-ask-saved-row]");
  check("the windows list is kept under Asked before", (await savedRow.count()) === 1 && /3 lines/.test((await savedRow.textContent()) ?? ""), await savedRow.allTextContents());
  await savedRow.click();
  check("and opens again without a read", (await ask.locator("[data-plan-ask-row]").count()) === 3 && (await ask.locator("[data-plan-ask-run]").count()) === 0);
  await ask.locator('[data-plan-ask-chip="Doors"]').click();
  await page.waitForFunction(() => /Door D1/.test(document.querySelector("[data-plan-ask-list]")?.textContent ?? ""), undefined, { timeout: 180_000 });
  const doors = await ask.locator("[data-plan-ask-row]").allTextContents();
  check("the same set answers the doors from its door schedule", doors.length === 2 && /Door D1 — 3'-0" x 6'-8"/.test(doors[0]) && /Door D2 — 2'-8" x 6'-8"/.test(doors[1]), doors);
  check("both lists are kept, the newest first", (await ask.locator("[data-plan-ask-saved-row]").count()) === 2);
  await page.keyboard.press("Escape");
  await ask.waitFor({ state: "detached", timeout: 10_000 });

  // ── send it to a sub: the request opens with the plan ticked; the sub's link serves it ──
  await page.reload(NAV);
  await hydrated(page, "[data-project-plans] [data-plan-send]");
  // the Subcontractors card is in Buying & subs, out of sight here; its sheet opens all the same
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, "[data-project-subs] [data-subs-ask]", { timeout: 120_000 });
  await card.scrollIntoViewIfNeeded();
  await card.locator("[data-plan-send]").click();
  const sheet = page.locator("[data-subs-ask-sheet]");
  await sheet.waitFor({ timeout: 30_000 });
  const tick = sheet.locator(`[data-subs-ask-plan="${planId}"] input`);
  check("Send to subs opens a request with the plan ticked, in plain sight", (await tick.count()) === 1 && (await tick.isChecked()) && /Send the building plans with it/.test((await sheet.locator("[data-subs-ask-plans]").textContent()) ?? ""));
  await shot(page, "plans-07-request");
  await sheet.locator("[data-subs-ask-stage]").selectOption(`stage:${stWin.id}`);
  await sheet.locator("[data-subs-ask-contractor]", { hasText: sub.name }).locator("input").check();
  await page.locator("[data-subs-ask-send]").click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });
  const req = await prisma.subRequest.findFirst({ where: { projectId: project.id }, orderBy: { number: "desc" } });
  check("the request carries the plan", !!req && (JSON.parse(req.fileIdsJson ?? "[]") as string[]).includes(planId), req?.fileIdsJson);
  const quote = await prisma.projectSubQuote.findFirst({ where: { projectId: project.id, contractorId: sub.id } });
  const subCtx = await browser.newContext();
  const got = await subCtx.request.get(`${BASE}/api/q/${quote!.publicToken}/file/${planId}`);
  check("the sub's own link serves the plan, with no sign-in", got.status() === 200 && /application\/pdf/.test(got.headers()["content-type"] ?? "") && (await got.body()).byteLength === pdfBytes, { status: got.status(), type: got.headers()["content-type"] });
  await subCtx.close();

  // ── any new request starts with the plans ticked ──
  await page.reload(NAV);
  await part(page, "buying");
  await hydrated(page, "[data-project-subs] [data-subs-ask]");
  await page.locator("[data-project-subs] [data-subs-ask]").click();
  await sheet.waitFor({ timeout: 30_000 });
  check("Request quotes on the Subcontractors card starts with the plan ticked too", await sheet.locator(`[data-subs-ask-plan="${planId}"] input`).isChecked());
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached", timeout: 10_000 });

  // ── the phone has the same card ──
  const ph = await open(browser, true);
  await goto(ph.page, `/dashboard/projects/${project.id}`);
  const pCard = ph.page.locator("[data-project-plans]");
  await hydrated(ph.page, "[data-project-plans] [data-plan-ask-open]");
  await pCard.scrollIntoViewIfNeeded();
  const box = await pCard.boundingBox();
  const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("the phone's project page has the card inside the screen", !!box && box.width <= 390 && box.x >= 0 && wide <= 1, { box, wide });
  const askBtn = pCard.locator("[data-plan-ask-open]");
  const ab = await askBtn.boundingBox();
  check("its buttons are thumb-sized", !!ab && ab.height >= 44, ab);
  await shot(ph.page, "plans-08-phone");
  await askBtn.click();
  await ph.page.locator("[data-plan-ask]").waitFor({ timeout: 30_000 });
  await ph.page.locator("[data-plan-ask-saved-row]").first().waitFor({ timeout: 30_000 });
  await ph.page.locator("[data-plan-ask-saved-row]").first().click();
  await ph.page.locator("[data-plan-ask-row]").first().waitFor({ timeout: 30_000 });
  await shot(ph.page, "plans-09-phone-ask");
  check("the lists asked on the desk open on the phone", (await ph.page.locator("[data-plan-ask-saved-row]").count()) === 2);
  await ph.ctx.close();

  // ── off the project, with what was kept for it ──
  await page.reload(NAV);
  await part(page, "stages");
  await hydrated(page, "[data-project-plans] [data-plan-remove]");
  await card.scrollIntoViewIfNeeded();
  await card.locator("[data-plan-remove]").click();
  await card.locator("[data-plan-remove-yes]").click();
  await card.locator("[data-project-plan]").waitFor({ state: "detached", timeout: 30_000 });
  const left = await prisma.syncState.count({ where: { key: { in: [`planIndex:${planId}`, `planAsks:${planId}`] } } });
  check("removing the plan takes its file, its index and its lists", (await prisma.projectFile.count({ where: { id: planId } })) === 0 && left === 0, { left });
  check("the to-buy lines taken off it stay", (await prisma.projectMaterial.count({ where: { projectId: project.id } })) === 2);

  check("no console errors on the way", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ctx.close();
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  await disconnect();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await disconnect().catch(() => {});
  process.exit(1);
});
