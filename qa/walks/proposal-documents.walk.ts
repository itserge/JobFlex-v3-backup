// THE COMPANY'S TERMS, WARRANTY AND POLICIES ON ITS PROPOSALS (2026-12-08), walked on a stand: an owner uploads the
// papers in Company → Branding (a file that is none of the kinds is refused in words; the kind and the name are read
// off the file's name; a Word file says the client will download it), renames one and takes one off "every proposal";
// a proposal's editor shows them ticked the way the company set them, takes its own ticks and goes back to the usual
// set; the client's page lists them and names them under the Accept button; an acceptance made on a page that did
// not show a paper is refused until it is refreshed; the acceptance freezes exactly what was agreed to — a paper the
// company later renames or removes still reads, and opens, as accepted; a proposal accepted before there were any
// papers carries none; the phone builds of both pages carry the same; a worker cannot upload; a stranger gets nothing.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/proposal-documents.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), QA_PASS_OWNER (and QA_PASS_WORKER for the worker's check).
// QA_WALK_SHOTS = a folder for the pictures.
import { randomUUID } from "node:crypto";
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
  await page.waitForTimeout(900);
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
async function open(browser: Browser, opts: { phone?: boolean; as?: "owner" | "worker" | null } = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const as = opts.as === undefined ? "owner" : opts.as;
  const ctx = await browser.newContext({ ...(as ? { storageState: authFile(as) } : {}), ...(opts.phone ? PHONE : { viewport: DESK }) });
  return { ctx, page: watch(await ctx.newPage()) };
}
async function goto(page: Page, url: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
}
/** A server-drawn control is on the screen before React has taken it over; a press then does nothing. */
async function hydrated(page: Page, selector: string) {
  await page.locator(selector).first().waitFor({ timeout: 120_000 });
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, selector, { timeout: 120_000 });
}
const text = async (page: Page, selector: string) => ((await page.locator(selector).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();

const TAG = `d${Date.now().toString(36)}`;
const prisma = client();

async function main() {
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const me = await prisma.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = await prisma.membership.findFirst({ where: { userId: me!.id }, select: { organizationId: true } });
  const org = mem!.organizationId;
  // The stand starts with no papers: an earlier walk's are taken out (this database is the stand's own file).
  if (!/^file:/.test(process.env.DATABASE_URL ?? "")) throw new Error("this walk only runs against a stand's own database file");
  await prisma.proposalDocumentSet.deleteMany({ where: { organizationId: org } });
  await prisma.companyDocument.deleteMany({ where: { organizationId: org } });

  // ── the files: a warranty and the terms as PDFs, a policy as a Word file, and a file that is none of them ──
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docs-walk-"));
  const pdf = async (file: string, title: string) => {
    const p = await browser.newPage();
    await p.setContent(`<html><body style="font:16px Arial;margin:60px"><h1>${title}</h1><p>${"All work is done to code and to the manufacturer's instructions. ".repeat(30)}</p></body></html>`);
    await p.pdf({ path: path.join(dir, file), format: "Letter" });
    await p.close();
    return path.join(dir, file);
  };
  const warrantyPath = await pdf("Acme_Warranty_2026.pdf", "Workmanship warranty");
  const termsPath = await pdf("Terms and Conditions.pdf", "Terms and conditions");
  const policyPath = path.join(dir, "cancellation-policy.docx");
  fs.writeFileSync(policyPath, Buffer.from("PK\u0003\u0004 a stand's Word file — cancellation policy ".repeat(40)));
  const txtPath = path.join(dir, "notes.txt");
  fs.writeFileSync(txtPath, "not a document for a proposal");

  // ── the records: a client; an open proposal; one accepted long before there were any papers ──
  const cl = await prisma.client.create({ data: { organizationId: org, name: `Dana Reyes ${TAG}`, email: `dana-${TAG}@example.com` } });
  const mk = (title: string, status: string, extra: Record<string, unknown> = {}) =>
    prisma.proposal.create({
      data: { publicId: randomUUID(), organizationId: org, ownerId: me!.id, clientId: cl.id, title: `${title} ${TAG}`, status, trade: "deck", subtotal: 12000, total: 12000, sentAt: new Date(), ...extra, lineItems: { create: [{ name: "Deck, 12 x 16", quantity: 1, unitPrice: 12000, total: 12000, materialCost: 7000, laborCost: 5000 }] } },
      select: { id: true, publicId: true },
    });
  const open1 = await mk("Back deck", "SENT");
  const old = await mk("Front steps", "ACCEPTED", { acceptedAt: new Date(Date.now() - 40 * 86400000) });

  // ════ COMPANY → BRANDING ════
  const { ctx, page } = await open(browser);
  await goto(page, "/dashboard/company");
  const card = page.locator("#documents");
  await hydrated(page, "#documents [data-company-docs-add]");
  await card.scrollIntoViewIfNeeded();
  check("Company → Branding ends with the Terms, warranty & policies card, empty, with a place to upload", /Terms, warranty & policies/.test(await text(page, "#documents .card-title")) && (await card.locator("[data-company-docs-empty]").isVisible()) && (await card.locator("[data-company-docs-add]").isVisible()));
  const below = await page.evaluate(() => { const d = document.getElementById("documents")!.getBoundingClientRect().top; const others = [...document.querySelectorAll('.ppanel[data-panel="branding"] .co-card')].filter((c) => c.id !== "documents").map((c) => c.getBoundingClientRect().top); return others.every((t) => t < d); });
  check("it is the last card on the Branding tab", below);
  await shot(page, "docs-01-company-empty");

  // a file that is none of the kinds is refused in words; nothing is kept
  await card.locator("[data-company-docs-file]").setInputFiles(txtPath);
  await card.locator("[data-company-doc-upload]").waitFor({ timeout: 20_000 });
  check("a text file is refused in plain words", /PDF, a Word file or a picture/.test(await text(page, "#documents [data-company-doc-upload]")), await text(page, "#documents [data-company-doc-upload]"));
  check("nothing was kept for it", (await prisma.companyDocument.count({ where: { organizationId: org } })) === 0);

  // the warranty: its kind and its name come off the file's name
  await card.locator("[data-company-docs-file]").setInputFiles(warrantyPath);
  await card.locator('[data-company-doc][data-kind="WARRANTY"]').waitFor({ timeout: 60_000 });
  const warranty = await prisma.companyDocument.findFirst({ where: { organizationId: org, kind: "WARRANTY" } });
  check("the warranty is kept: a WARRANTY named off its file, a PDF under the company's own folder, going with every proposal", !!warranty && warranty.name === "Acme Warranty 2026" && warranty.contentType === "application/pdf" && warranty.bytes === fs.statSync(warrantyPath).size && warranty.url.includes(`company-docs/${org}/`) && warranty.attachDefault && !warranty.removedAt, warranty && { name: warranty.name, kind: warranty.kind, url: warranty.url.slice(0, 50) });
  check("the card says it was added and goes with every proposal", /Added .Acme Warranty 2026. — it goes with every proposal/.test(await text(page, "#documents [data-company-docs-note]")), await text(page, "#documents [data-company-docs-note]"));

  // the terms and the policy, together
  await card.locator("[data-company-docs-file]").setInputFiles([termsPath, policyPath]);
  await card.locator('[data-company-doc][data-kind="POLICY"]').waitFor({ timeout: 60_000 });
  await card.locator('[data-company-doc][data-kind="TERMS"]').waitFor({ timeout: 60_000 });
  const terms = await prisma.companyDocument.findFirst({ where: { organizationId: org, kind: "TERMS" } });
  const policy = await prisma.companyDocument.findFirst({ where: { organizationId: org, kind: "POLICY" } });
  check("the terms read as TERMS and the cancellation policy as a POLICY (a Word file)", !!terms && terms.name === "Terms and Conditions" && !!policy && policy.name === "Cancellation policy" && /wordprocessingml/.test(policy.contentType), { terms: terms?.name, policy: policy?.name, type: policy?.contentType });
  const order = await card.locator("[data-company-doc]").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
  check("the list reads terms, warranty, policy", order.join() === "TERMS,WARRANTY,POLICY", order);
  check("the Word file says the client will download it; the PDFs do not", /Word file — your client downloads it/.test(await text(page, '#documents [data-company-doc][data-kind="POLICY"]')) && !/Word file/.test(await text(page, '#documents [data-company-doc][data-kind="TERMS"]')));
  await shot(page, "docs-02-company-three");

  // a name is changed; one is taken off "every proposal"
  const nameIn = card.locator('[data-company-doc][data-kind="TERMS"] input[aria-label="Name your client reads"]');
  await nameIn.fill("Terms & conditions");
  await nameIn.blur();
  await page.waitForFunction(() => /Saved the name/.test(document.querySelector("#documents [data-company-docs-note]")?.textContent ?? ""), undefined, { timeout: 20_000 });
  check("a new name is saved as typed", (await prisma.companyDocument.findUnique({ where: { id: terms!.id } }))?.name === "Terms & conditions");
  await card.locator('[data-company-doc][data-kind="POLICY"] input[type="checkbox"]').uncheck();
  await page.waitForFunction(() => /only with the proposals you tick/.test(document.querySelector("#documents [data-company-docs-note]")?.textContent ?? ""), undefined, { timeout: 20_000 });
  check("the policy no longer goes with every proposal", (await prisma.companyDocument.findUnique({ where: { id: policy!.id } }))?.attachDefault === false);
  await shot(page, "docs-03-company-set");

  // the office opens its own file; a stranger does not
  const own = await ctx.request.get(`${BASE}/api/company/documents/file/${terms!.id}`);
  check("the office opens its own paper as a PDF", own.status() === 200 && /application\/pdf/.test(own.headers()["content-type"] ?? "") && (await own.body()).byteLength === fs.statSync(termsPath).size, { status: own.status(), type: own.headers()["content-type"] });
  const anon = await open(browser, { as: null });
  check("signed out, the office link answers Not found", (await anon.ctx.request.get(`${BASE}/api/company/documents/file/${terms!.id}`)).status() === 404);

  // ════ THE PROPOSAL'S EDITOR ════
  await goto(page, `/dashboard/manual-blueprint?proposal=${open1.id}`);
  const pick = page.locator("[data-proposal-docs]");
  await pick.waitFor({ timeout: 120_000 });
  await pick.scrollIntoViewIfNeeded();
  /** The tick shows at once; the write is done when the block is no longer busy. */
  const saved = () => page.waitForFunction(() => !document.querySelector("[data-proposal-docs][data-busy]"), undefined, { timeout: 20_000 });
  const ticks = async () => pick.locator("[data-proposal-doc]").evaluateAll((els) => els.map((e) => `${e.querySelector("b")?.textContent}:${e.getAttribute("data-on")}`));
  check("the editor's Show to client card lists the papers, ticked the way the company set them", (await pick.getAttribute("data-proposal-docs")) === "open" && (await ticks()).join("|") === "Terms & conditions:1|Acme Warranty 2026:1|Cancellation policy:0", await ticks());
  check("it says how many go and what accepting means", /2 of 3 go with this proposal — your client agrees to them by accepting/.test(await text(page, "[data-proposal-docs]")), await text(page, "[data-proposal-docs]"));
  await shot(page, "docs-04-editor-usual");

  await pick.locator(`[data-proposal-doc="${policy!.id}"] input`).check();
  await pick.locator("[data-proposal-docs-reset]").waitFor({ timeout: 20_000 });
  await saved();
  let set = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: open1.id } });
  check("a tick writes this proposal's own set at once", JSON.parse(set?.idsJson ?? "[]").length === 3 && /3 of 3/.test(await text(page, "[data-proposal-docs]")), set?.idsJson);
  await pick.locator(`[data-proposal-doc="${warranty!.id}"] input`).uncheck();
  await page.waitForFunction((id) => document.querySelector(`[data-proposal-doc="${id}"]`)?.getAttribute("data-on") === "0", warranty!.id, { timeout: 20_000 });
  await saved();
  set = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: open1.id } });
  check("unticking leaves that paper off this proposal only", JSON.stringify(JSON.parse(set?.idsJson ?? "[]").sort()) === JSON.stringify([terms!.id, policy!.id].sort()) && (await prisma.companyDocument.findUnique({ where: { id: warranty!.id } }))?.attachDefault === true, set?.idsJson);
  await shot(page, "docs-05-editor-own");
  await pick.locator("[data-proposal-docs-reset]").click();
  await pick.locator("[data-proposal-docs-reset]").waitFor({ state: "detached", timeout: 20_000 });
  set = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: open1.id } });
  check("Back to the usual set drops the proposal's own ticks", set?.idsJson == null && (await ticks()).join("|") === "Terms & conditions:1|Acme Warranty 2026:1|Cancellation policy:0", { ids: set?.idsJson, ticks: await ticks() });

  // ════ THE CLIENT'S PAGE ════
  const cli = await open(browser, { as: null });
  await goto(cli.page, `/portal/q/${open1.publicId}`);
  await hydrated(cli.page, "#pvActions form button[type=submit]");
  const papers = cli.page.locator("#pvPapers");
  check("the client's page has the papers under their own heading: the two that go with it", (await text(cli.page, "#pvPapers .pv-sec-h")) === "Terms & warranty" && (await papers.locator("[data-proposal-paper]").count()) === 2 && /These come with the proposal\. By accepting it, you agree to them\./.test(await text(cli.page, "#pvPapers")), await text(cli.page, "#pvPapers"));
  check("under the Accept button it says what accepting means, each paper a link", (await text(cli.page, "#pvActions [data-accept-agree]")) === "By accepting, you agree to Terms & conditions and Acme Warranty 2026." && (await cli.page.locator("#pvActions [data-accept-agree] a").count()) === 2, await text(cli.page, "#pvActions [data-accept-agree]"));
  await shot(cli.page, "docs-06-client-top");
  await papers.scrollIntoViewIfNeeded();
  await shot(cli.page, "docs-07-client-papers");
  const got = await cli.ctx.request.get(`${BASE}/api/public-quote/${open1.publicId}/document/${terms!.id}`);
  check("the client opens a paper with no sign-in: the PDF itself", got.status() === 200 && /application\/pdf/.test(got.headers()["content-type"] ?? "") && (await got.body()).byteLength === fs.statSync(termsPath).size, { status: got.status() });
  check("a paper that does not go with this proposal answers Not found", (await cli.ctx.request.get(`${BASE}/api/public-quote/${open1.publicId}/document/${policy!.id}`)).status() === 404);
  check("and so does a paper asked through another proposal", (await cli.ctx.request.get(`${BASE}/api/public-quote/${old.publicId}/document/${terms!.id}`)).status() === 404);

  // the office ticks the policy while the client's page is open: accepting there is refused until they have seen it
  await pick.locator(`[data-proposal-doc="${policy!.id}"] input`).check();
  await pick.locator("[data-proposal-docs-reset]").waitFor({ timeout: 20_000 });
  await saved();
  await cli.page.locator("#pvActions input[name=acceptanceName]").fill("Dana Reyes");
  const refusedAt = cli.page.waitForResponse((res) => res.url().includes(`/api/public-quote/${open1.publicId}/accept`), { timeout: 30_000 });
  await cli.page.locator("#pvActions form button[type=submit]").click();
  const refused = await refusedAt;
  const refusedBody = (await refused.json().catch(() => ({}))) as { error?: string };
  check("an acceptance on a page that did not show the new paper is refused, in words", refused.status() === 409 && /documents that come with this proposal changed/.test(refusedBody.error ?? "") && (await prisma.proposal.findUnique({ where: { id: open1.id } }))?.status !== "ACCEPTED" && (await prisma.proposalDocumentSet.findUnique({ where: { proposalId: open1.id } }))?.acceptedJson == null, { status: refused.status(), body: refusedBody });

  await cli.page.reload(NAV);
  await hydrated(cli.page, "#pvActions form button[type=submit]");
  check("after a refresh the page shows all three, the Word file as a download", (await text(cli.page, "#pvPapers .pv-sec-h")) === "Terms, warranty & policies" && (await papers.locator("[data-proposal-paper]").count()) === 3 && /Download/.test(await text(cli.page, `#pvPapers [data-proposal-paper="${policy!.id}"]`)) && /Open/.test(await text(cli.page, `#pvPapers [data-proposal-paper="${terms!.id}"]`)));
  const word = await cli.ctx.request.get(`${BASE}/api/public-quote/${open1.publicId}/document/${policy!.id}`);
  check("the Word file comes as a file to save", word.status() === 200 && /attachment/.test(word.headers()["content-disposition"] ?? ""), { status: word.status(), disp: word.headers()["content-disposition"] });
  await cli.page.locator("#pvActions input[name=acceptanceName]").fill("Dana Reyes");
  const okAt = cli.page.waitForResponse((res) => res.url().includes(`/api/public-quote/${open1.publicId}/accept`), { timeout: 30_000 });
  await cli.page.locator("#pvActions form button[type=submit]").click();
  check("the acceptance goes through", (await okAt).status() === 200);
  await cli.page.locator('[data-proposal-papers="accepted"]').waitFor({ timeout: 30_000 });

  const after = await prisma.proposal.findUnique({ where: { id: open1.id }, select: { status: true, acceptedAt: true } });
  set = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: open1.id } });
  const frozen = JSON.parse(set?.acceptedJson ?? "[]") as Array<{ id: string; name: string; kind: string }>;
  check("what was agreed to is frozen with the acceptance: the three papers by name, the typed name, the same moment", after?.status === "ACCEPTED" && frozen.map((d) => d.name).join("|") === "Terms & conditions|Acme Warranty 2026|Cancellation policy" && set?.acceptedName === "Dana Reyes" && !!set?.acceptedAt && set.acceptedAt.getTime() === after.acceptedAt?.getTime(), { frozen, name: set?.acceptedName });
  const ev = await prisma.activityEvent.findFirst({ where: { proposalId: open1.id, kind: "ACCEPTED" }, orderBy: { createdAt: "desc" } });
  check("the activity line names them", /Dana Reyes accepted the proposal and its Terms & conditions, Acme Warranty 2026 and Cancellation policy/.test(ev?.summary ?? "") && (JSON.parse(ev?.meta ?? "{}").documents ?? []).length === 3, ev?.summary);
  check("the client's page now says when they were accepted, and asks for nothing more", /You accepted these together with the proposal on /.test(await text(cli.page, "#pvPapers")) && (await cli.page.locator("[data-accept-agree]").count()) === 0, await text(cli.page, "#pvPapers"));
  await papers.scrollIntoViewIfNeeded();
  await shot(cli.page, "docs-08-client-accepted");

  // ════ AFTER THE ACCEPTANCE: the company renames one paper and removes another ════
  await goto(page, "/dashboard/company");
  await hydrated(page, "#documents [data-company-docs-add]");
  await card.scrollIntoViewIfNeeded();
  const rename = card.locator('[data-company-doc][data-kind="TERMS"] input[aria-label="Name your client reads"]');
  await rename.fill("Terms 2027");
  await rename.blur();
  await page.waitForFunction(() => /Saved the name/.test(document.querySelector("#documents [data-company-docs-note]")?.textContent ?? ""), undefined, { timeout: 20_000 });
  const rm = card.locator('[data-company-doc][data-kind="WARRANTY"] button', { hasText: "Remove" });
  await rm.click();
  check("Remove asks once more", /sure/i.test((await rm.textContent()) ?? ""));
  await rm.click();
  await card.locator('[data-company-doc][data-kind="WARRANTY"]').waitFor({ state: "detached", timeout: 20_000 });
  const gone = await prisma.companyDocument.findUnique({ where: { id: warranty!.id } });
  check("the warranty is off the list but its row and file are kept", !!gone?.removedAt && (await card.locator("[data-company-doc]").count()) === 2 && /proposals already accepted with it keep it/.test(await text(page, "#documents [data-company-docs-note]")));

  await cli.page.reload(NAV);
  await cli.page.locator('[data-proposal-papers="accepted"]').waitFor({ timeout: 60_000 });
  const names = await papers.locator("[data-proposal-paper] b").allTextContents();
  check("the accepted proposal still shows exactly what was agreed to — the old name, the removed warranty", names.join("|") === "Terms & conditions|Acme Warranty 2026|Cancellation policy", names);
  const still = await cli.ctx.request.get(`${BASE}/api/public-quote/${open1.publicId}/document/${warranty!.id}`);
  check("and the removed warranty still opens for that client", still.status() === 200 && (await still.body()).byteLength === fs.statSync(warrantyPath).size, { status: still.status() });

  await goto(page, `/dashboard/manual-blueprint?proposal=${open1.id}`);
  await page.locator('[data-proposal-docs="accepted"]').waitFor({ timeout: 120_000 });
  await page.locator('[data-proposal-docs="accepted"]').scrollIntoViewIfNeeded();
  check("the editor shows what the client agreed to, by whom and when — no ticks to change", /Accepted by Dana Reyes on .* — with these documents/.test(await text(page, "[data-proposal-docs-agreed]")) && (await page.locator('[data-proposal-docs="accepted"] [data-proposal-doc]').count()) === 3 && (await page.locator('[data-proposal-docs="accepted"] input[type=checkbox]').count()) === 0, await text(page, "[data-proposal-docs]"));
  await shot(page, "docs-09-editor-accepted");

  // ════ A PROPOSAL ACCEPTED BEFORE THERE WERE ANY PAPERS ════
  await goto(cli.page, `/portal/q/${old.publicId}`);
  await cli.page.locator("#pvActions").waitFor({ timeout: 60_000 });
  check("a proposal accepted before the company kept any papers carries none", (await cli.page.locator("#pvPapers").count()) === 0 && (await cli.page.locator("[data-accept-agree]").count()) === 0);

  // ════ A NEW PROPOSAL, ON A PHONE: what the company's list says today ════
  const next = await mk("Side gate", "SENT");
  const ph = await open(browser, { phone: true, as: null });
  await goto(ph.page, `/portal/q/${next.publicId}`);
  await hydrated(ph.page, ".jf-mobile-proposal-client form button[type=submit]");
  const mp = ph.page.locator(".jf-mobile-proposal-client [data-proposal-papers]");
  check("a new proposal carries the list as it stands today — only the renamed terms — on the phone's page too", (await mp.locator("[data-proposal-paper]").count()) === 1 && (await mp.locator("[data-proposal-paper] b").first().textContent()) === "Terms 2027" && /This comes with the proposal\. By accepting it, you agree to it\./.test((await mp.textContent()) ?? ""), await mp.textContent());
  check("the phone's Accept form names it", /By accepting, you agree to Terms 2027\./.test(await text(ph.page, ".jf-mobile-proposal-client [data-accept-agree]")), await text(ph.page, ".jf-mobile-proposal-client [data-accept-agree]"));
  const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("the phone's page does not scroll sideways", wide <= 1, { wide });
  await mp.scrollIntoViewIfNeeded();
  await shot(ph.page, "docs-10-phone-client");
  await ph.page.locator(".jf-mobile-proposal-client input[name=acceptanceName]").first().fill("Dana Reyes");
  const phAt = ph.page.waitForResponse((res) => res.url().includes(`/api/public-quote/${next.publicId}/accept`), { timeout: 30_000 });
  await ph.page.locator(".jf-mobile-proposal-client form button[type=submit]").first().click();
  check("the phone's acceptance goes through", (await phAt).status() === 200);
  const phSet = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: next.id } });
  check("and freezes the one paper it carried", (JSON.parse(phSet?.acceptedJson ?? "[]") as Array<{ name: string }>).map((d) => d.name).join() === "Terms 2027" && phSet?.acceptedName === "Dana Reyes", phSet?.acceptedJson);

  // ════ THE EMAIL SAYS THEY ARE THERE ════
  const mail = await mk("Pergola", "DRAFT");
  await goto(page, `/dashboard/manual-blueprint?proposal=${mail.id}`);
  await page.locator("[data-proposal-docs]").waitFor({ timeout: 120_000 });
  await page.getByRole("button", { name: /Save & send/i }).first().click();
  await page.locator("[data-send-sheet]").waitFor({ timeout: 60_000 });
  // On the desk the email is drawn beside the box as soon as it is built (the toggle is the phone's).
  await page.locator("[data-send-preview]").waitFor({ state: "attached", timeout: 60_000 });
  const html = (await page.locator("[data-send-preview]").getAttribute("srcdoc")) ?? "";
  check("the email the client gets says the paper comes with the proposal and where to read it", /Our Terms 2027 comes with this proposal — it is on your page to read before you accept\./.test(html.replace(/&mdash;|&#8212;/g, "—")), html.match(/Our Terms[^<]{0,120}/)?.[0] ?? html.slice(0, 80));
  await shot(page, "docs-12-send-box");
  await page.keyboard.press("Escape");

  // ════ THE PDF NAMES THEM ════
  const pdfRes = await cli.ctx.request.get(`${BASE}/api/public-quote/${open1.publicId}/pdf`);
  let pdfText = "";
  try {
    const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as { getDocument: (o: { data: Uint8Array }) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string }> }> }> }> } };
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdfRes.body()) }).promise;
    for (let i = 1; i <= doc.numPages; i++) pdfText += (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str ?? "").join(" ") + " ";
  } catch (err) {
    pdfText = `unreadable: ${err instanceof Error ? err.message : err}`;
  }
  check("the proposal's PDF lists the papers accepted with it", pdfRes.status() === 200 && /Accepted together with this proposal/.test(pdfText) && /Acme Warranty 2026/.test(pdfText) && /Cancellation policy/.test(pdfText), pdfText.slice(0, 160));

  // ════ THE PHONE'S COMPANY PAGE ════
  const mob = await open(browser, { phone: true });
  await goto(mob.page, "/mobile-company-v2");
  await mob.page.locator("#documents [data-company-doc]").first().waitFor({ timeout: 120_000 });
  await mob.page.locator("#documents").scrollIntoViewIfNeeded();
  const mwide = await mob.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("the phone's Company page has the same list, with the upload button, and does not scroll sideways", (await mob.page.locator("#documents [data-company-doc]").count()) === 2 && (await mob.page.locator("#documents [data-company-docs-add]").isVisible()) && mwide <= 1, { mwide });
  await shot(mob.page, "docs-11-phone-company");

  // ════ THE OFFICE MARKS ONE ACCEPTED BY HAND (the client said yes on the phone) ════
  const hand = await mk("Fence repair", "SENT");
  const more = `button[aria-label="More actions for Fence repair ${TAG}"]`;
  const markAccepted = async () => {
    await goto(mob.page, "/mobile-proposals-v2");
    await hydrated(mob.page, more);
    await mob.page.locator(more).first().click();
    await mob.page.getByRole("dialog", { name: "Proposal actions" }).getByText("Mark accepted", { exact: true }).click();
    for (let i = 0; i < 120; i++) {
      if ((await prisma.proposal.findUnique({ where: { id: hand.id }, select: { status: true } }))?.status === "ACCEPTED") return true;
      await mob.page.waitForTimeout(250);
    }
    return false;
  };
  const marked = await markAccepted();
  const handSet = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: hand.id } });
  check("marked accepted by the office, the proposal freezes the paper it carried — with no typed name", marked && (JSON.parse(handSet?.acceptedJson ?? "[]") as Array<{ name: string }>).map((d) => d.name).join() === "Terms 2027" && handSet?.acceptedName == null && !!handSet?.acceptedAt, { marked, set: handSet?.acceptedJson });
  // Opened again, every paper unticked, accepted again: the first acceptance's papers must not stay on it.
  await prisma.proposal.update({ where: { id: hand.id }, data: { status: "SENT", acceptedAt: null } });
  await prisma.proposalDocumentSet.update({ where: { proposalId: hand.id }, data: { idsJson: "[]" } });
  const again = await markAccepted();
  const handSet2 = await prisma.proposalDocumentSet.findUnique({ where: { proposalId: hand.id } });
  check("opened again and accepted with no papers, it keeps none from the first time", again && handSet2?.acceptedJson == null && handSet2?.acceptedAt == null, { again, set: handSet2?.acceptedJson });
  await mob.ctx.close();

  // ════ A WORKER CANNOT ADD ONE ════
  const w = await signInRole(browser, "worker");
  if (w.ok) {
    const wk = await open(browser, { as: "worker" });
    const no = await wk.ctx.request.post(`${BASE}/api/company/documents/upload-ticket`, { data: { name: "x.pdf", contentType: "application/pdf", bytes: 1000 } });
    check("a worker's upload is refused", no.status() === 403, { status: no.status() });
    check("a worker does not open the office link either", (await wk.ctx.request.get(`${BASE}/api/company/documents/file/${terms!.id}`)).status() === 404);
    await wk.ctx.close();
  } else console.log(`skip the worker's check — ${w.note}`);

  check("no console errors on the way", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  await ph.ctx.close();
  await cli.ctx.close();
  await anon.ctx.close();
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
