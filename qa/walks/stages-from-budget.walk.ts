// STAGES FROM THE BUDGET (2026-11-18), walked on a stand: the Budget card's head has "Upload or paste a budget" and
// it opens the reader; the empty Stages card offers "Build the stages from a budget" first; a pasted budget becomes
// stages in the order a building goes up — Foundation with its figure and its steps, backfill among them, two
// framing lines one stage, the contingency and the fee left out with the reason; a name, a tick and a step are
// changed and Build makes the stages with their tasks and weights and sets the cost budget in the same press; each
// stage shows what the budget holds for it; a line added to the budget later is offered on the Budget card ("1 of
// its lines has no stage yet") and built without doubling the stages already there; the phone has the same.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/stages-from-budget.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), QA_PASS_OWNER. QA_WALK_SHOTS = a folder for the pictures.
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
const DESK = { width: 1440, height: 1100 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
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
async function hydrated(page: Page, selector: string) {
  await page.locator(selector).first().waitFor({ timeout: 120_000 });
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, selector, { timeout: 120_000 });
}
async function goto(page: Page, url: string, ready: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
  await hydrated(page, ready);
}

/** The desk's project page shows one part at a time (2026-11-18, project-detail-blueprint/project-sections): open the one
 *  a card is in, by its tab. */
async function part(page: Page, id: string) {
  await hydrated(page, `[data-section-tab="${id}"]`);
  await page.locator(`[data-section-tab="${id}"]`).click();
  await page.locator(`[data-project-section="${id}"]`).waitFor({ timeout: 30_000 });
}

const TAG = `w${Date.now().toString(36)}`;
const prisma = client();

const BUDGET = `Permits & impact fees 9,250
Site prep & excavation 14,000
Foundation 20,000
Framing lumber 42,000
Framing labor 30,000
Roofing 16,400
Plumbing 21,000
Solar array 18,000
Contractor fee 40,000`;

async function main() {
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const me = await prisma.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = await prisma.membership.findFirst({ where: { userId: me!.id }, select: { organizationId: true } });
  const org = mem!.organizationId;
  const cl = await prisma.client.create({ data: { organizationId: org, name: `Oak Family ${TAG}`, email: `oak-${TAG}@example.com` } });
  const project = await prisma.project.create({ data: { organizationId: org, name: `Oak build ${TAG}`, clientId: cl.id, kind: "REMODEL" } });

  const { ctx, page } = await open(browser);
  await goto(page, `/dashboard/projects/${project.id}?section=stages`, "[data-project-stages] [data-stages-from-budget]");
  const stagesCard = page.locator("[data-project-stages]");
  const budgetCard = page.locator('section[aria-label="Budget"]');

  // ── the upload is one press from the Budget card's head ──
  await part(page, "money");
  await budgetCard.scrollIntoViewIfNeeded();
  const head = budgetCard.locator("[data-budget-upload-head]");
  check("the Budget card's head has Upload or paste a budget", (await head.count()) === 1 && /Upload or paste a budget/i.test((await head.textContent()) ?? ""));
  check("with no budget yet the empty card leads with the upload", /Upload or paste a budget/i.test((await budgetCard.locator("[data-empty-import]").textContent()) ?? ""));
  await shot(page, "sfb-01-budget-card");
  await head.click();
  await budgetCard.locator('textarea[aria-label="The budget, pasted"]').waitFor({ timeout: 30_000 });
  check("and it opens the reader — a box to paste into and a file button", (await budgetCard.locator("[data-budget-upload]").count()) === 1);
  await head.click();

  // ── the Stages card offers the budget first ──
  await part(page, "stages");
  await stagesCard.scrollIntoViewIfNeeded();
  const offer = stagesCard.locator("[data-stages-budget-offer]");
  check("the empty Stages card offers the budget before the templates", (await offer.count()) === 1 && /Have a budget or a cost list\?/.test((await offer.textContent()) ?? "") && /backfill/i.test((await offer.textContent()) ?? ""), await offer.textContent());
  await shot(page, "sfb-02-stages-empty");
  await offer.locator("[data-stages-from-budget]").click();
  const sheet = page.locator("[data-sfb]");
  await sheet.waitFor({ timeout: 30_000 });
  check("the sheet says how it works in three lines and asks for the list", (await sheet.getAttribute("data-sfb-step")) === "list" && (await sheet.locator("[data-sfb-how] li").count()) === 3 && (await sheet.locator("[data-sfb-own]").count()) === 0);
  await sheet.locator("[data-sfb-text]").fill(BUDGET);
  await shot(page, "sfb-03-paste");
  await sheet.locator("[data-sfb-read]").click();
  await sheet.locator("[data-sfb-row]").first().waitFor({ timeout: 60_000 });

  // ── the stages it makes ──
  const rows = sheet.locator("[data-sfb-row]");
  const names = await rows.locator("[data-sfb-name]").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  check("each line of work is a stage, in the order a building goes up — the two framing lines one stage", names.join(" > ") === "Permits & impact fees > Site prep & excavation > Foundation > Framing > Roofing > Plumbing > Solar array > Contractor fee", names.join(" > "));
  const foundation = rows.nth(2);
  check("Foundation carries its $20,000 and its steps, backfill among them", /\$20,000/.test((await foundation.locator("[data-sfb-amount]").textContent()) ?? "") && /Backfill and compact/.test((await foundation.locator("[data-sfb-steps]").textContent()) ?? "") && /footings/i.test((await foundation.locator("[data-sfb-steps]").textContent()) ?? ""), await foundation.locator("[data-sfb-steps]").textContent());
  check("Framing is $72,000 from the two lines, and says so", /\$72,000/.test((await rows.nth(3).textContent()) ?? "") && /One stage from 2 lines: Framing lumber, Framing labor/.test((await rows.nth(3).textContent()) ?? ""), await rows.nth(3).textContent());
  const fee = rows.nth(7);
  check("the builder's fee is listed, left out, with the reason", (await fee.getAttribute("data-sfb-on")) === "0" && /Left out: the builder's own fee/.test((await fee.textContent()) ?? ""), await fee.textContent());
  check("a work the book does not know is still a stage", (await rows.nth(6).getAttribute("data-sfb-on")) === "1" && (await rows.nth(6).getAttribute("data-sfb-known")) === "0");
  check("the count and the sum are said, and what is left out", /7 stages/.test((await sheet.locator("[data-sfb-sum]").textContent()) ?? "") && /\$170,650/.test((await sheet.locator("[data-sfb-sum]").textContent()) ?? "") && /1 line is money only, left out/.test((await sheet.locator("[data-sfb-sum]").textContent()) ?? ""), await sheet.locator("[data-sfb-sum]").textContent());
  check("with no budget on the project yet, the list is also set as its cost budget", await sheet.locator("[data-sfb-save-budget]").isChecked());
  await shot(page, "sfb-04-stages");

  // ── change a name, a tick and a step, then build ──
  await rows.nth(6).locator("[data-sfb-name]").fill("Solar");
  await rows.nth(6).locator("[data-sfb-add-step]").fill("Mount the rails");
  await rows.nth(6).locator("[data-sfb-add-step]").press("Enter");
  await rows.nth(0).locator("[data-sfb-tick]").uncheck();
  const roofSteps = rows.nth(4).locator("[data-sfb-steps] button");
  const roofBefore = await roofSteps.count();
  await roofSteps.first().click();
  check("a step is taken out with one press, another typed in", (await roofSteps.count()) === roofBefore - 1 && /Mount the rails/.test((await rows.nth(6).locator("[data-sfb-steps]").textContent()) ?? ""));
  const build = page.locator("[data-sfb-build]");
  check("the button counts the stages", /Build 6 stages/i.test((await build.textContent()) ?? ""), await build.textContent());
  await build.click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });
  await stagesCard.locator("[data-stage-row]").nth(5).waitFor({ timeout: 60_000 });

  const made = await prisma.projectStage.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" }, include: { tasks: { orderBy: { position: "asc" } } } });
  const weights = made.reduce((n, s) => n + s.weight, 0);
  check("six stages are on the project, in order, with their steps as tasks", made.map((s) => s.name).join(" > ") === "Site prep & excavation > Foundation > Framing > Roofing > Plumbing > Solar" && made[1].tasks.length === 6 && made[1].tasks.some((t) => /Backfill/.test(t.title)) && made[3].tasks.length === roofBefore - 1 && made[5].tasks.map((t) => t.title).join() === "Mount the rails", made.map((s) => `${s.name}:${s.tasks.length}`));
  check("each weighs its share of the cost: the weights add to one and framing is the heaviest", Math.abs(weights - 1) < 1e-6 && made[2].weight === Math.max(...made.map((s) => s.weight)) && Math.abs(made[1].weight - 20_000 / 161_400) < 1e-6, made.map((s) => s.weight.toFixed(4)));
  const saved = await prisma.projectBudgetLine.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } });
  const proj = await prisma.project.findUnique({ where: { id: project.id }, select: { budget: true } });
  check("the same press set the cost budget: every cost line under its own name, the fee out", saved.length === 8 && saved.some((l) => l.category === "Foundation" && l.amount === 20_000) && saved.some((l) => l.category === "Framing lumber") && !saved.some((l) => /fee$/i.test(l.category) && /contractor/i.test(l.category)) && proj!.budget === 170_650, { n: saved.length, budget: proj!.budget, names: saved.map((l) => l.category) });
  const note = (await stagesCard.locator("[data-stages-built]").textContent()) ?? "";
  check("the card says what was built and that the budget is set", /6 stages built from the budget/.test(note) && /cost budget is set at \$170,650/.test(note), note);
  const rowsOnCard = stagesCard.locator("[data-stage-row]");
  check("each stage shows what the budget holds for it", /budget \$20,000/.test((await rowsOnCard.nth(1).locator("[data-stage-budget]").textContent()) ?? "") && /budget \$72,000/.test((await rowsOnCard.nth(2).locator("[data-stage-budget]").textContent()) ?? ""), await rowsOnCard.locator("[data-stage-budget]").allTextContents());
  await shot(page, "sfb-05-built");

  // ── a line added to the budget later: offered on the Budget card, built without doubling ──
  await prisma.projectBudgetLine.create({ data: { projectId: project.id, category: "Drywall", amount: 12_000, position: 40 } });
  await prisma.project.update({ where: { id: project.id }, data: { budget: 182_650 } });
  await page.reload(NAV);
  await part(page, "money");
  await hydrated(page, "[data-budget-build-stages]");
  await budgetCard.scrollIntoViewIfNeeded();
  const strip = budgetCard.locator("[data-budget-to-stages]");
  // Permits was unticked the first time and Drywall is new: two lines of work have no stage.
  check("the Budget card says which of its lines have no stage yet", /This budget names the work/.test((await strip.textContent()) ?? "") && /2 of its lines have no stage yet/.test((await strip.textContent()) ?? ""), await strip.textContent());
  await shot(page, "sfb-06-budget-strip");
  await strip.locator("[data-budget-build-stages]").click();
  await sheet.waitFor({ timeout: 30_000 });
  check("its button opens the sheet with the project's own budget on offer", (await sheet.locator("[data-sfb-own]").count()) === 1 && /already has a budget by work/.test((await sheet.locator("[data-sfb-own]").textContent()) ?? ""));
  await sheet.locator("[data-sfb-use-project]").click();
  await sheet.locator("[data-sfb-row]").first().waitFor({ timeout: 30_000 });
  check("from the project's own budget there is nothing to save twice", (await sheet.locator("[data-sfb-also]").count()) === 0);
  await page.locator("[data-sfb-build]").click();
  await sheet.waitFor({ state: "detached", timeout: 60_000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-project-stages] [data-stage-row]").length === 8, undefined, { timeout: 60_000 });
  const after = await prisma.projectStage.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } });
  check("only the missing ones are added — no stage twice", after.length === 8 && after.filter((s) => /framing/i.test(s.name)).length === 1 && after.slice(6).map((s) => s.name).sort().join() === "Drywall,Permits & impact fees", after.map((s) => s.name));
  check("and the card says how many were there already", /2 stages built from the budget/.test((await stagesCard.locator("[data-stages-built]").textContent()) ?? "") && /already had a stage/.test((await stagesCard.locator("[data-stages-built]").textContent()) ?? ""), await stagesCard.locator("[data-stages-built]").textContent());
  await page.reload(NAV);
  await part(page, "money");
  check("with a stage for every line the Budget card stops offering", (await budgetCard.locator("[data-budget-to-stages]").count()) === 0);

  // ── the phone ──
  const ph = await open(browser, true);
  await goto(ph.page, `/dashboard/projects/${project.id}`, "[data-project-stages] [data-stages-from-budget]");
  await ph.page.locator("[data-project-stages] [data-stages-from-budget]").click();
  const pSheet = ph.page.locator("[data-sfb]");
  await pSheet.waitFor({ timeout: 30_000 });
  await pSheet.locator("[data-sfb-use-project]").click();
  await pSheet.locator("[data-sfb-row]").first().waitFor({ timeout: 30_000 });
  const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("the sheet fits the phone", wide <= 1, wide);
  await shot(ph.page, "sfb-07-phone");
  await ph.ctx.close();

  check("no console errors on the way", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ctx.close();
  await browser.close();
  await disconnect();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await disconnect().catch(() => {});
  process.exit(1);
});
