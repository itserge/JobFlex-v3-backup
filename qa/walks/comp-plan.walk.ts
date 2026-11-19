// THE COMPLIMENTARY PLAN (2026-11-19, lib/compPlan), walked on a stand as a stranger from an ad: the offer's page
// (/thanksgiving) says what the plan is; company name and email, the six-digit code — and the account opens on the
// plan with no card and no plan step. Inside: the plan's pages open (Proposals, Clients, Calendar, Company,
// Financials, Tutorials, Subscription), every other row is drawn with a padlock and opens the tool's PREVIEW (its
// words, its tutorial, what it costs, one button to the plans); the Subscription page names the plan, the day it ends,
// what it holds and — the new plans on sale — the builder. The same on a phone. Then the rules: the same mailbox
// cannot take a second plan, a sign-up that did not start on the page cannot finish as one, and a closed offer takes
// nobody.
//   set -a; source <stand.env>; set +a
//   QA_DEV_LOG=<the dev server's output file> NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/comp-plan.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:); QA_DEV_LOG — the file the dev server prints to (a sign-up's
// code is printed there outside production: "[otp] signup code for <email>: 123456"). QA_WALK_SHOTS = a folder for
// the pictures.
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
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
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const DESK = { width: 1440, height: 1100 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const DEV_LOG = process.env.QA_DEV_LOG || "";
/** The Stripe stand-in's file (the dev server's STRIPE_MOCK_FILE): with it the walk also buys a paid plan from the
 *  builder and lets it end; without it that part is skipped and said so. */
const MOCK = process.env.QA_STRIPE_MOCK || "";
/** The folder the dev server keeps its letters in (EMAIL_DEV_OUTBOX): with it the walk also presses the code letter's own button. */
const OUTBOX = process.env.EMAIL_DEV_OUTBOX || "";
const shot = async (page: Page, name: string, full = false) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|posthog|accounts\.google/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}
async function hydrated(page: Page, selector: string) {
  await page.locator(selector).first().waitFor({ timeout: 180_000 });
  await page.waitForFunction((sel) => { const el = document.querySelector(sel); return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")); }, selector, { timeout: 180_000 });
}
/** The code the dev server printed for this address (the newest one). */
async function codeFor(email: string): Promise<string> {
  const line = `code for ${email}: `;
  for (let i = 0; i < 60; i++) {
    const text = DEV_LOG && fs.existsSync(DEV_LOG) ? fs.readFileSync(DEV_LOG, "utf8") : "";
    const at = text.lastIndexOf(line);
    if (at >= 0) {
      const code = text.slice(at + line.length, at + line.length + 6);
      if (/^\d{6}$/.test(code)) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no code printed for ${email} — is QA_DEV_LOG the dev server's output?`);
}
const body = async (page: Page) => ((await page.locator("body").textContent()) ?? "").replace(/\s+/g, " ");

async function main() {
  const prisma = client();
  const stamp = Date.now().toString(36);
  const email = `compwalk${stamp}@example.com`;
  const company = `Harvest Remodeling ${stamp}`;
  // The stand's sign-up brakes count this machine: cleared, so a re-run is never refused for the run before it.
  await prisma.syncState.deleteMany({ where: { key: { startsWith: "rl:" } } }).catch(() => {});
  // A fresh stand-in has none of the prices an earlier run cached: forget them, or its checkout names a price it never made.
  if (MOCK) await prisma.syncState.deleteMany({ where: { OR: [{ key: { startsWith: "stripePrice:" } }, { key: { startsWith: "stripeProduct:" } }] } }).catch(() => {});
  const offerBefore = await prisma.syncState.findUnique({ where: { key: "compOffer" } });
  const modelBefore = await prisma.syncState.findUnique({ where: { key: "pricingModel" } });
  await prisma.syncState.deleteMany({ where: { key: "compOffer" } });
  // The new plans on sale, as in production: the Subscription page draws the builder.
  await prisma.syncState.upsert({ where: { key: "pricingModel" }, create: { key: "pricingModel", cursor: JSON.stringify({ mode: "tools", updatedAt: new Date().toISOString(), by: "walk" }) }, update: { cursor: JSON.stringify({ mode: "tools", updatedAt: new Date().toISOString(), by: "walk" }) } });

  const browser: Browser = await chromium.launch();
  let orgId = "";
  try {
    // ── the offer's page, as a stranger ──
    const ctx = await browser.newContext({ viewport: DESK });
    const page = watch(await ctx.newPage());
    await page.goto(`${BASE}/thanksgiving?utm_source=facebook&utm_campaign=thanksgiving`, NAV);
    await hydrated(page, "[data-comp-form] [data-comp-go]");
    const land = await body(page);
    check("the page says the plan: Thanksgiving, free for 2 years, no card", /Thanksgiving Complimentary plan/.test(land) && /Free for 2 years/i.test(land) && /No card/.test(land), land.slice(0, 200));
    check("it says you can run your business on it, and lists what it holds", /Even on this plan, you can run your business/.test(land) && ["Proposals", "Clients", "Calendar", "Your company", "Financials", "Tutorials"].every((w) => land.includes(w)));
    check("it says what is locked and that a paid plan can be left", /with a padlock/.test(land) && /back on your Complimentary plan/.test(land));
    const formText = (await page.locator("[data-comp-form]").textContent()) ?? "";
    check("the sign-up says what it is: Complimentary sign-up, its stamp, no card and no plan to pick, and its button", /Complimentary sign-up/.test(formText) && /Complimentary · \$0/.test(formText) && /No card\. No plan to pick\./.test(formText) && /Create my Complimentary account/.test((await page.locator("[data-comp-go]").textContent()) ?? ""), formText.slice(0, 200));
    check("the bar's one button is the complimentary sign-up, and there is no Pricing link", /Complimentary plan/.test((await page.locator("[data-comp-nav-cta]").textContent()) ?? "") && (await page.locator('header a[href*="/pricing"]').count()) === 0);
    check("the page wears the landing's own design (its root, its bar, its hero)", (await page.locator(".jf-lp header.lp-nav").count()) === 1 && (await page.locator(".jf-lp section.lp-hero .lp-bg--ridge").count()) === 1);
    check("the visit is marked as the offer's, for half an hour", (await ctx.cookies()).some((c) => c.name === "jf_offer" && c.value === "thanksgiving"));
    const robots = await page.locator('meta[name="robots"]').getAttribute("content");
    check("the page is kept out of search (noindex)", /noindex/.test(robots ?? ""), robots);
    await shot(page, "comp-01-landing", true);

    await page.locator("[data-comp-go]").click();
    check("an empty form is refused in words", /Enter your company name/.test((await page.locator("[data-comp-error]").textContent()) ?? ""));
    await page.locator("[data-comp-company]").fill(company);
    await page.locator("[data-comp-email]").fill(email);
    await page.locator("[data-comp-go]").click();
    await page.locator("[data-comp-code-input]").waitFor({ timeout: 60_000 });
    check("the code step names the address", ((await page.locator("[data-comp-code]").textContent()) ?? "").includes(email));
    await shot(page, "comp-02-code");
    await page.locator("[data-comp-code-input]").fill("000000");
    await page.locator("[data-comp-error]").waitFor({ timeout: 30_000 });
    check("a wrong code is refused", /isn't right|not right|incorrect|wrong/i.test((await page.locator("[data-comp-error]").textContent()) ?? ""), await page.locator("[data-comp-error]").textContent());
    await page.locator("[data-comp-code-input]").fill(await codeFor(email));
    await page.waitForURL(/\/dashboard/, { timeout: 180_000 });
    check("the right code opens the app — no plan step, no card page", /\/dashboard/.test(page.url()), page.url());

    // ── what was written ──
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, emailVerified: true, memberships: { select: { organizationId: true, role: true } } } });
    orgId = user?.memberships[0]?.organizationId ?? "";
    const sub = orgId ? await prisma.subscription.findUnique({ where: { organizationId: orgId } }) : null;
    check("the account: an owner with a proven address", !!user?.emailVerified && user.memberships[0]?.role === "OWNER");
    check("its subscription: COMPLIMENTARY, FREE, MANUAL, no Stripe ids, no dates", sub?.plan === "COMPLIMENTARY" && sub.status === "FREE" && sub.provider === "MANUAL" && !sub.externalSubId && !sub.externalCustomerId && !sub.trialEndsAt && !sub.currentPeriodEnd, sub);
    const mark = await prisma.syncState.findUnique({ where: { key: `compPlan:${orgId}` } });
    const rec = mark ? (JSON.parse(mark.cursor) as { offer: string; since: string; endsAt: string }) : null;
    const years = rec ? (Date.parse(rec.endsAt) - Date.parse(rec.since)) / (365.25 * 86_400_000) : 0;
    check("its mark: the Thanksgiving offer, two years to the day", rec?.offer === "thanksgiving" && Math.abs(years - 2) < 0.01 && new Date(rec.endsAt).getUTCFullYear() === new Date(rec.since).getUTCFullYear() + 2, rec);
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, utmSource: true, utmCampaign: true } });
    check("the company is named as typed and keeps the ad's campaign", org?.name === company && org.utmSource === "facebook" && org.utmCampaign === "thanksgiving", org);

    // The trial statistics leave out a company that took no trial: Admin → Trials does not list it.
    const early = await signInRole(browser, "owner");
    if (early.ok) {
      const adminCtx = await browser.newContext({ storageState: authFile("owner"), viewport: DESK });
      const admin = watch(await adminCtx.newPage());
      await admin.goto(`${BASE}/admin/trials`, NAV);
      await hydrated(admin, "[data-comp-offer] [data-comp-offer-close]");
      const listed = ((await admin.locator("body").textContent()) ?? "").includes(company);
      check("a company that only ever held the complimentary plan is not on the trial watch", !listed);
      await adminCtx.close();
    }

    // ── inside: the menu ──
    const nameAsk = page.locator('[data-phone-setup="name"]');
    if (await nameAsk.first().waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)) {
      await page.getByPlaceholder("First and last").fill("Pat Harvest");
      await page.locator("#pssSaveName").click();
      await nameAsk.first().waitFor({ state: "detached", timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 4000 }).catch(() => {});
    await page.locator("aside .sb-link, nav .sb-link").first().waitFor({ timeout: 120_000 });
    const rows = await page.locator(".sb-link").evaluateAll((els) => els.map((e) => ({ label: (e.textContent ?? "").replace(/\s+/g, " ").trim(), href: e.getAttribute("href") ?? "", locked: e.classList.contains("sb-lockd") })));
    const lockedHrefs = rows.filter((r) => r.locked).map((r) => r.href);
    const openHrefs = rows.filter((r) => !r.locked).map((r) => r.href);
    check("the plan's pages are open in the menu", ["/dashboard", "/dashboard/proposals", "/dashboard/clients", "/dashboard/calendar", "/dashboard/company", "/dashboard/financials", "/dashboard/subscription"].every((h) => openHrefs.includes(h)), openHrefs);
    check("every other tool is drawn with a padlock, not hidden", ["/dashboard/leads", "/dashboard/crm", "/dashboard/pipeline", "/dashboard/projects", "/dashboard/advanced-ai", "/dashboard/roof-estimator", "/dashboard/fence-estimator", "/dashboard/jobs", "/dashboard/workers", "/dashboard/phone", "/dashboard/texting", "/dashboard/messages", "/dashboard/reviews", "/dashboard/reports"].every((h) => lockedHrefs.includes(h)), { locked: lockedHrefs });
    // The Overview never sends a new company to a closed tool first.
    await page.locator("#firstRun").waitFor({ timeout: 60_000 }).catch(() => {});
    const firstRun = page.locator("#firstRun");
    check("the Overview's first step is the manual proposal, in its own words", (await firstRun.locator('a[data-cta="first-run"]').getAttribute("href").catch(() => null)) === "/dashboard/manual-blueprint" && /Add your lines and your prices/.test((await firstRun.textContent().catch(() => "")) ?? ""), await firstRun.textContent().catch(() => "no card"));
    check("its proposal button is Manual proposal; Smart Proposal is not put forward as a button", (await page.locator('.page-actions a[href="/dashboard/advanced-ai"]').count()) === 0 && /btn-primary/.test((await page.locator("[data-overview-manual]").getAttribute("class")) ?? ""));
    check("no Lead Center nag while Leads is closed", !/Homeowner leads near you/.test(await body(page)));
    await shot(page, "comp-03-dashboard");

    // ── a closed page: its preview ──
    await page.goto(`${BASE}/dashboard/roof-estimator`, NAV);
    await hydrated(page, "[data-comp-preview] [data-comp-preview-go]");
    const roof = (await page.locator("[data-comp-preview]").textContent()) ?? "";
    check("the roof estimator opens its preview: the name, what it does, three lines", /Complimentary plan · preview/i.test(roof) && /Roof estimator/.test(roof) && /measured from the air/.test(roof) && /Good \/ Better \/ Best/.test(roof), roof.slice(0, 300));
    await page.waitForFunction(() => /\$49\/mo/.test(document.querySelector("[data-comp-preview-price]")?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => {});
    const price = (await page.locator("[data-comp-preview-price]").textContent()) ?? "";
    check("it says what the tool costs and what it rides on", /Roof estimator is \$49\/mo, added to any paid plan \(from \$39\.99\/mo\)/.test(price), price);
    await page.waitForFunction(() => /free for 7 days/.test(document.querySelector("[data-comp-preview]")?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => {});
    const roofNow = (await page.locator("[data-comp-preview]").textContent()) ?? "";
    check("it says a paid plan starts free and can be left", /Try a paid plan free for 7 days/.test(roofNow) && /back on your Complimentary plan/.test(roofNow), roofNow.slice(-260));
    check("its button goes to the plans on the Subscription page", (await page.locator("[data-comp-preview-go]").getAttribute("href")) === "/dashboard/subscription#plans");
    await shot(page, "comp-04-preview-roof");

    await page.goto(`${BASE}/dashboard/crm`, NAV);
    await hydrated(page, "[data-comp-preview] [data-comp-preview-go]");
    const crm = (await page.locator("[data-comp-preview]").textContent()) ?? "";
    check("CRM — a base page no other plan closes — shows its preview with its tutorial", /CRM/.test(crm) && /Follow-ups that send themselves/.test(crm) && /Comes with Basic/.test(crm) && (await page.locator('[data-comp-preview-film="crm"]').count()) === 1, crm.slice(0, 260));
    await shot(page, "comp-05-preview-crm");
    for (const [href, word] of [["/dashboard/projects", "Projects"], ["/dashboard/jobs", "Jobs"], ["/dashboard/leads", "Leads"], ["/dashboard/advanced-ai", "Smart Proposal"], ["/dashboard/workers", "Workers"], ["/dashboard/texting", "Texting"], ["/dashboard/reports", "Reports"], ["/dashboard/pipeline", "Smart CRM"]] as const) {
      await page.goto(`${BASE}${href}`, NAV);
      const got = await page.locator("[data-comp-preview]").first().waitFor({ timeout: 120_000 }).then(() => true).catch(() => false);
      const text = got ? ((await page.locator("[data-comp-preview]").textContent()) ?? "") : await body(page);
      check(`${href} is closed and shows the ${word} preview`, got && text.includes(word), text.slice(0, 160));
    }

    // ── the plan's own pages open ──
    for (const [href, ready] of [["/dashboard/proposals", "main, .content"], ["/dashboard/clients", "main, .content"], ["/dashboard/calendar", "main, .content"], ["/dashboard/company", "main, .content"], ["/dashboard/financials", "main, .content"], ["/dashboard/tutorials", "main, .content"]] as const) {
      await page.goto(`${BASE}${href}`, NAV);
      await page.locator(ready).first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(1500);
      const text = await body(page);
      check(`${href} opens (no preview, no "plan has ended")`, (await page.locator("[data-comp-preview]").count()) === 0 && !/plan has ended|isn't in your plan|This page couldn’t load|Something went wrong/i.test(text), text.slice(0, 160));
    }
    await page.goto(`${BASE}/dashboard/company`, NAV);
    await shot(page, "comp-06-company");

    // ── the Subscription page ──
    await page.goto(`${BASE}/dashboard/subscription`, NAV);
    await hydrated(page, "[data-comp-plan]");
    const subPage = await body(page);
    const until = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(rec!.endsAt));
    check("Subscription names the plan Complimentary, $0, with the day it ends", /Your plan\s*Complimentary/i.test(subPage) && /\$0/.test(subPage) && subPage.includes(`Free until ${until}`), subPage.slice(0, 400));
    check("it never says Free, ended or payment", !/On Free since|plan has ended|Payment failed|Your trial/i.test(subPage));
    check("the plan's card lists what it has and what a paid plan adds", /What you have/.test(subPage) && /What a paid plan adds/.test(subPage) && /Try any paid plan free for 7 days/.test(subPage));
    check("usage shows the proposals of the month against ten", /Proposals created\s*0 \/ 10/.test(subPage), subPage.match(/Proposals created.{0,20}/)?.[0]);
    await hydrated(page, "[data-comp-upgrade] [data-comp-upgrade-start]");
    const up = (await page.locator("[data-comp-upgrade]").textContent()) ?? "";
    check("the builder is there: the four sizes, Basic picked, the trial button", ["Basic", "Professional", "Advanced", "Complete"].every((w) => up.includes(w)) && (await page.locator('[data-comp-upgrade-start="tools-basic"]').count()) === 1 && /Start 7-day free trial/.test(up), up.slice(0, 200));
    check("the complimentary plan is on no price card", !/Complimentary/.test((await page.locator("[data-comp-upgrade] [data-tools-size], [data-comp-upgrade] button").allTextContents()).join(" ")));
    await shot(page, "comp-07-subscription", true);

    // ── a paid plan from the builder, and the way back ──
    if (!MOCK) console.log("skip the paid plan from the builder — no QA_STRIPE_MOCK (start the dev server with STRIPE_MOCK_FILE and name the same file here)");
    else {
      await page.locator('[data-comp-upgrade] [data-tools-tile="roof"]').click();
      await page.waitForFunction(() => document.querySelector("[data-comp-upgrade] [data-tools-builder]")?.getAttribute("data-picks") === "roof", null, { timeout: 15_000 }).catch(() => {});
      const total = (await page.locator("[data-comp-upgrade] [data-tools-total]").textContent()) ?? "";
      check("the builder prices Basic with the roof estimator ticked", /88\.99/.test(total), total);
      await page.route("https://checkout.stripe.mock/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Stripe's card page (stand-in)</body></html>" }));
      await page.locator("[data-comp-upgrade-start]").click();
      await page.waitForURL(/checkout\.stripe\.mock/, { timeout: 120_000 });
      const sessionId = new URL(page.url()).pathname.split("/").pop() ?? "";
      const store = JSON.parse(fs.readFileSync(MOCK, "utf8")) as { calls: Array<{ method: string; args: unknown[] }> };
      const asked = store.calls.filter((c) => c.method === "checkout.sessions.create").pop()?.args[0] as
        | { mode?: string; payment_method_types?: string[]; customer_email?: string; client_reference_id?: string; line_items?: unknown[]; metadata: Record<string, string>; subscription_data: { trial_period_days?: number; metadata: Record<string, string> } }
        | undefined;
      check("Stripe was asked for a card page of this company's: a subscription, cards only, the owner's address", asked?.mode === "subscription" && JSON.stringify(asked.payment_method_types) === '["card"]' && asked.customer_email === email && asked.client_reference_id === orgId, asked && { mode: asked.mode, pm: asked.payment_method_types, email: asked.customer_email });
      check("with seven free days, the size and the tool as two lines, and the company named on the subscription", asked?.subscription_data?.trial_period_days === 7 && asked.line_items?.length === 2 && asked.subscription_data.metadata.organizationId === orgId && asked.subscription_data.metadata.planSlug === "tools-basic" && asked.subscription_data.metadata.mainTool === "roof" && asked.metadata.jf_purpose === "comp-upgrade", asked?.subscription_data);
      const { completeMockCheckout } = await import("../../src/lib/sdk/stripeMock");
      const paid = completeMockCheckout(MOCK, sessionId);
      await page.goto(paid.successUrl.replace(/^https?:\/\/[^/]+/, BASE), NAV);
      await page.locator('[data-comp-upgrade-notice="done"]').waitFor({ timeout: 180_000 });
      const notice = (await page.locator("[data-comp-upgrade-notice]").textContent()) ?? "";
      check("back from the card page: Basic is on, the free days named, nothing charged", /Basic is on/.test(notice) && /free days run until/.test(notice) && /nothing is charged before then/.test(notice), notice);
      const after = await prisma.subscription.findUnique({ where: { organizationId: orgId } });
      check("the subscription is Stripe's now: TOOLS-BASIC, TRIALING, its ids kept", after?.plan === "TOOLS-BASIC" && after.status === "TRIALING" && after.provider === "STRIPE" && after.externalSubId === paid.subscriptionId && after.externalCustomerId === paid.customerId, after);
      const toolsRow = await prisma.syncState.findUnique({ where: { key: `orgTools:${orgId}` } });
      const tools = toolsRow ? (JSON.parse(toolsRow.cursor) as { plan: string; main: string | null; subId: string | null }) : null;
      check("the shop's tools record: Basic, the roof estimator its main tool", tools?.plan === "basic" && tools.main === "roof" && tools.subId === paid.subscriptionId, tools);
      check("the two-year mark is kept through the paid plan", !!(await prisma.syncState.findUnique({ where: { key: `compPlan:${orgId}` } })));
      await page.goto(`${BASE}/dashboard/roof-estimator`, NAV);
      await page.waitForTimeout(4000);
      check("the roof estimator opens now — no preview", (await page.locator("[data-comp-preview]").count()) === 0 && !/isn't on your plan|plan has ended/i.test(await body(page)));
      await page.goto(`${BASE}/dashboard/crm`, NAV);
      await page.waitForTimeout(3000);
      check("so does the CRM, which every paid plan holds", (await page.locator("[data-comp-preview]").count()) === 0);
      await shot(page, "comp-13-after-upgrade");

      // The plan ends (a trial nobody kept, a cancellation): back on the complimentary plan, not on Free.
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { status: "CANCELED", canceledAt: new Date(), currentPeriodEnd: new Date(Date.now() - 4 * 86_400_000), trialEndsAt: null } });
      await page.goto(`${BASE}/dashboard/subscription`, NAV);
      await hydrated(page, "[data-comp-plan]");
      const backText = await body(page);
      check("when the paid plan ends the company is back on Complimentary, and the page says so", /Your plan\s*Complimentary/i.test(backText) && /Your Basic plan ended, so you are back on the Complimentary plan/.test(backText) && !/On Free since/.test(backText), backText.slice(0, 300));
      check("no second free trial is promised", /Cancel a paid plan any time/.test(backText) && !/free for 7 days/.test(backText));
      await hydrated(page, "[data-comp-upgrade] [data-comp-upgrade-start]");
      check("the builder's button now starts the plan outright", /Start Basic/.test((await page.locator("[data-comp-upgrade-start]").textContent()) ?? ""), await page.locator("[data-comp-upgrade-start]").textContent());
      await shot(page, "comp-14-back-on-complimentary");
      await page.goto(`${BASE}/dashboard/roof-estimator`, NAV);
      check("and the roof estimator is its preview again", await page.locator("[data-comp-preview]").first().waitFor({ timeout: 120_000 }).then(() => true).catch(() => false));
    }

    // ── the public price lists never offer it ──
    const anon = await browser.newContext({ viewport: DESK });
    const visitor = watch(await anon.newPage());
    await visitor.goto(`${BASE}/pricing`, NAV);
    await visitor.waitForTimeout(2500);
    check("/pricing does not list the complimentary plan", !/Complimentary/i.test(await body(visitor)));
    await visitor.goto(`${BASE}/`, NAV);
    await visitor.waitForTimeout(2500);
    check("the home page does not list it either", !/Complimentary/i.test(await body(visitor)));

    // ── the rules ──
    // The same mailbox (Gmail-style "+tag" folded) cannot take a second plan: the address has an account, so the code signs it in.
    await visitor.goto(`${BASE}/thanksgiving`, NAV);
    await hydrated(visitor, "[data-comp-form] [data-comp-go]");
    await visitor.locator("[data-comp-company]").fill("Second Try LLC");
    await visitor.locator("[data-comp-email]").fill(email);
    await visitor.locator("[data-comp-go]").click();
    await visitor.locator("[data-comp-code-input]").waitFor({ timeout: 60_000 });
    await visitor.locator("[data-comp-code-input]").fill(await codeFor(email));
    await visitor.waitForURL(/\/dashboard/, { timeout: 180_000 });
    const orgs = await prisma.membership.count({ where: { user: { email } } });
    check("the same address again is signed in to its company — no second company", orgs === 1, orgs);
    await anon.close();

    // ── back from Google with a new address: the company-name step, then the account (Google's own page is not walked) ──
    {
      const { createHash, randomBytes } = await import("node:crypto");
      const handle = randomBytes(24).toString("base64url");
      const gEmail = `compgoogle${stamp}@example.com`;
      await prisma.syncState.create({ data: { key: `google-signup:${createHash("sha256").update(handle).digest("hex")}`, cursor: JSON.stringify({ email: gEmail, name: "Robin Maple", image: null, at: Date.now() }) } });
      const gCtx = await browser.newContext({ viewport: DESK });
      const g = watch(await gCtx.newPage());
      await g.goto(`${BASE}/thanksgiving?gsu=${handle}&utm_source=google`, NAV);
      await hydrated(g, "[data-comp-google] [data-comp-google-go]");
      check("the Google return opens on the company-name step, the address named", ((await g.locator("[data-comp-google]").textContent()) ?? "").includes(gEmail));
      await g.locator("[data-comp-first-field]").fill(`Maple Decks ${stamp}`);
      await g.locator("[data-comp-google-go]").click();
      await g.waitForURL(/\/dashboard/, { timeout: 180_000 });
      const gUser = await prisma.user.findUnique({ where: { email: gEmail }, select: { name: true, hashedPassword: true, emailVerified: true, memberships: { select: { organizationId: true } } } });
      const gSub = gUser?.memberships[0] ? await prisma.subscription.findUnique({ where: { organizationId: gUser.memberships[0].organizationId } }) : null;
      check("its account is Google's person on the complimentary plan, no password and no card", gUser?.name === "Robin Maple" && gUser.hashedPassword === null && !!gUser.emailVerified && gSub?.plan === "COMPLIMENTARY" && gSub.status === "FREE" && !gSub.externalCustomerId, { gUser, gSub });
      await gCtx.close();
    }

    // ── the emailed button's return, and the rule that the offer's page is the only way in ──
    {
      const { randomUUID } = await import("node:crypto");
      const pending = async (mail: string, offer: boolean) => {
        const token = randomUUID();
        await prisma.syncState.create({ data: { key: `signup:${token}`, cursor: JSON.stringify({ trialOffer: { variant: "b", days: 7 }, name: `Link Co ${stamp}`, businessName: `Link Co ${stamp}`, email: mail, tradeTypes: [], signupVariant: "e", attribution: null, customPages: [], hashedPassword: null, viaGoogle: false, image: null, createdAt: Date.now(), emailVerifiedAt: Date.now(), personNameUnset: true, signupMode: "passwordless", ...(offer ? { offer: "thanksgiving" } : {}) }) } });
        return token;
      };
      const lCtx = await browser.newContext({ viewport: DESK });
      const l = watch(await lCtx.newPage());
      // A proven sign-up that started on the ordinary sign-up page cannot be finished as a complimentary plan.
      const plainMail = `compplain${stamp}@example.com`;
      await l.goto(`${BASE}/thanksgiving?signup=${await pending(plainMail, false)}`, NAV);
      await l.locator("[data-comp-error]").waitFor({ timeout: 120_000 });
      check("a sign-up that did not start on the offer's page is refused, and no account is made", /did not start on the offer's page/.test((await l.locator("[data-comp-error]").textContent()) ?? "") && (await prisma.user.count({ where: { email: plainMail } })) === 0, await l.locator("[data-comp-error]").textContent());
      // One that did — opened at the sign-up page's own address (a reload, a link opened later) — goes back to the offer's page and is finished there.
      const linkMail = `complink${stamp}@example.com`;
      await l.goto(`${BASE}/auth/register?signup=${await pending(linkMail, true)}`, NAV);
      await l.waitForURL(/\/dashboard/, { timeout: 180_000 });
      const linkUser = await prisma.user.findUnique({ where: { email: linkMail }, select: { memberships: { select: { organizationId: true } } } });
      const linkSub = linkUser?.memberships[0] ? await prisma.subscription.findUnique({ where: { organizationId: linkUser.memberships[0].organizationId } }) : null;
      check("the offer's own sign-up, reopened at the sign-up page, never sees a plan step: its account opens on the plan", linkSub?.plan === "COMPLIMENTARY" && linkSub.status === "FREE", linkSub);
      await lCtx.close();
    }

    // ── the code letter's own button, opened in another browser (the mail app's) ──
    if (!OUTBOX) console.log("skip the letter's button — no EMAIL_DEV_OUTBOX (the folder the dev server keeps its letters in)");
    else {
      const bCtx = await browser.newContext({ viewport: DESK });
      const bPage = watch(await bCtx.newPage());
      const bMail = `compbutton${stamp}@example.com`;
      await bPage.goto(`${BASE}/thanksgiving`, NAV);
      await hydrated(bPage, "[data-comp-form] [data-comp-go]");
      await bPage.locator("[data-comp-company]").fill(`Button Co ${stamp}`);
      await bPage.locator("[data-comp-email]").fill(bMail);
      await bPage.locator("[data-comp-go]").click();
      await bPage.locator("[data-comp-code-input]").waitFor({ timeout: 60_000 });
      const code = await codeFor(bMail);
      let link = "";
      for (let i = 0; i < 40 && !link; i++) {
        const file = fs.readdirSync(OUTBOX).filter((f) => f.includes(`${code}-is-your-JobFlex-code`)).sort().pop();
        const html = file ? fs.readFileSync(path.join(OUTBOX, file), "utf8") : "";
        const at = html.indexOf("/auth/register/code?k=");
        if (at >= 0) link = html.slice(at, html.indexOf('"', at)).replace(/&amp;/g, "&");
        else await new Promise((r) => setTimeout(r, 500));
      }
      const mailCtx = await browser.newContext({ viewport: DESK });
      const mailTab = watch(await mailCtx.newPage());
      if (link) {
        await mailTab.goto(`${BASE}${link}`, NAV);
        await mailTab.waitForURL(/\/dashboard/, { timeout: 180_000 }).catch(() => {});
      }
      const bUser = await prisma.user.findUnique({ where: { email: bMail }, select: { memberships: { select: { organizationId: true } } } });
      const bSub = bUser?.memberships[0] ? await prisma.subscription.findUnique({ where: { organizationId: bUser.memberships[0].organizationId } }) : null;
      check("the letter's button, in a browser that never saw the page, opens the app on the complimentary plan — not the plan step", !!link && /\/dashboard/.test(mailTab.url()) && bSub?.plan === "COMPLIMENTARY" && bSub.status === "FREE", { link: !!link, url: mailTab.url(), bSub });
      await mailCtx.close();
      await bCtx.close();
    }

    // ── the ordinary sign-up page, reached by a visitor who came for the complimentary plan ──
    {
      const { randomUUID, createHash, randomBytes } = await import("node:crypto");
      const plainPending = async (mail: string) => {
        const token = randomUUID();
        await prisma.syncState.create({ data: { key: `signup:${token}`, cursor: JSON.stringify({ trialOffer: { variant: "b", days: 7 }, name: `Plan Step Co ${stamp}`, businessName: `Plan Step Co ${stamp}`, email: mail, tradeTypes: [], signupVariant: "e", attribution: null, customPages: [], hashedPassword: null, viaGoogle: false, image: null, createdAt: Date.now(), emailVerifiedAt: Date.now(), personNameUnset: true, signupMode: "passwordless" }) } });
        return token;
      };
      // No mark: the sign-up page is exactly as it was — its plan step, no bar.
      const plain = await browser.newContext({ viewport: DESK });
      const reg = watch(await plain.newPage());
      const noMarkMail = `compnomark${stamp}@example.com`;
      await reg.goto(`${BASE}/auth/register?signup=${await plainPending(noMarkMail)}`, NAV);
      await reg.waitForTimeout(6000);
      check("without the offer's mark the sign-up page has no complimentary bar and stays on its plan step", (await reg.locator("[data-comp-bar]").count()) === 0 && /\/auth\/register/.test(reg.url()) && (await prisma.user.count({ where: { email: noMarkMail } })) === 0);
      await plain.close();

      // The owner's case: he came from the offer's page and found himself on the plan step. With the visit's mark the
      // plan step carries the bar, and its one button finishes this same sign-up as a complimentary account.
      const marked = await browser.newContext({ viewport: DESK });
      await marked.addCookies([{ name: "jf_offer", value: "thanksgiving", url: BASE }]);
      const step = watch(await marked.newPage());
      await step.goto(`${BASE}/auth/register`, NAV);
      await hydrated(step, '[data-comp-bar="link"] [data-comp-bar-go]');
      check("on the sign-up page's first step the bar points back to the complimentary sign-up", /Here for the Complimentary plan\?/.test((await step.locator("[data-comp-bar]").textContent()) ?? "") && ((await step.locator("[data-comp-bar-go]").getAttribute("href")) ?? "").startsWith("/thanksgiving"));
      await shot(step, "comp-17-signup-page-bar");
      const stepMail = `compstep${stamp}@example.com`;
      await step.goto(`${BASE}/auth/register?signup=${await plainPending(stepMail)}`, NAV);
      await hydrated(step, '[data-comp-bar="claim"] [data-comp-bar-go]');
      check("on the plan step the bar offers the complimentary account in one button", /Skip the plan and the card/.test((await step.locator("[data-comp-bar]").textContent()) ?? "") && /Create my Complimentary account/.test((await step.locator("[data-comp-bar-go]").textContent()) ?? ""));
      await shot(step, "comp-18-plan-step-bar");
      await step.locator("[data-comp-bar-go]").click();
      await step.waitForURL(/\/dashboard/, { timeout: 180_000 });
      const stepUser = await prisma.user.findUnique({ where: { email: stepMail }, select: { memberships: { select: { organizationId: true } } } });
      const stepSub = stepUser?.memberships[0] ? await prisma.subscription.findUnique({ where: { organizationId: stepUser.memberships[0].organizationId } }) : null;
      check("pressing it makes the account on the complimentary plan — no plan picked, no card page", stepSub?.plan === "COMPLIMENTARY" && stepSub.status === "FREE" && !stepSub.externalCustomerId, stepSub);
      await marked.close();

      // A new Google address that lands on the sign-up page inside the visit goes back to the offer's page.
      const g2 = await browser.newContext({ viewport: DESK });
      await g2.addCookies([{ name: "jf_offer", value: "thanksgiving", url: BASE }]);
      const gp = watch(await g2.newPage());
      const handle = randomBytes(24).toString("base64url");
      const g2Mail = `compgoogle2${stamp}@example.com`;
      await prisma.syncState.create({ data: { key: `google-signup:${createHash("sha256").update(handle).digest("hex")}`, cursor: JSON.stringify({ email: g2Mail, name: "Sam Cedar", image: null, at: Date.now() }) } });
      await gp.goto(`${BASE}/auth/register?gsu=${handle}`, NAV);
      await gp.locator("[data-comp-google]").waitFor({ timeout: 120_000 }).catch(() => {});
      check("a new Google address sent to the sign-up page comes back to the offer's page, at its company step", /\/thanksgiving/.test(gp.url()) && ((await gp.locator("[data-comp-google]").textContent().catch(() => "")) ?? "").includes(g2Mail), gp.url());
      await g2.close();
    }

    // ── Admin → Trials: the offer's panel ──
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) console.log(`skip the admin panel — ${signed.note}`);
    else {
      const adminCtx = await browser.newContext({ storageState: authFile("owner"), viewport: DESK });
      const admin = watch(await adminCtx.newPage());
      await admin.goto(`${BASE}/admin/trials`, NAV);
      await hydrated(admin, "[data-comp-offer] [data-comp-offer-close]");
      await admin.locator("[data-comp-offer]").scrollIntoViewIfNeeded();
      const panel = (await admin.locator("[data-comp-offer]").textContent()) ?? "";
      const claimed = Number(((await admin.locator('[data-comp-n="claimed"]').textContent()) ?? "").trim().split(" ")[0]);
      check("the admin's panel: the offer is open, the page's address to advertise, and who claimed it", (await admin.locator("[data-comp-offer]").getAttribute("data-comp-offer")) === "open" && /\/thanksgiving/.test((await admin.locator("[data-comp-url]").textContent()) ?? "") && claimed >= 1, panel.slice(0, 260));
      if (MOCK) check("it counts the company that started a paid plan", /^[1-9]/.test(((await admin.locator('[data-comp-n="paid"]').textContent()) ?? "").trim()), await admin.locator('[data-comp-n="paid"]').textContent());
      await shot(admin, "comp-15-admin-panel");
      await admin.locator("[data-comp-offer-close]").click();
      await admin.waitForFunction(() => document.querySelector("[data-comp-offer]")?.getAttribute("data-comp-offer") === "closed", null, { timeout: 30_000 }).catch(() => {});
      check("Closed is saved from the panel", (await admin.locator("[data-comp-offer]").getAttribute("data-comp-offer")) === "closed");
      await adminCtx.close();
    }
    // A closed offer takes nobody.
    await prisma.syncState.upsert({ where: { key: "compOffer" }, create: { key: "compOffer", cursor: JSON.stringify({ open: false, closesAt: null }) }, update: { cursor: JSON.stringify({ open: false, closesAt: null }) } });
    const anon2 = await browser.newContext({ viewport: DESK });
    const late = watch(await anon2.newPage());
    await late.goto(`${BASE}/thanksgiving`, NAV);
    await late.locator("[data-comp-closed]").waitFor({ timeout: 120_000 });
    check("a closed offer: the page says it has ended and offers the ordinary trial", /This offer has ended/.test(await body(late)) && (await late.locator("[data-comp-form]").count()) === 0);
    await shot(late, "comp-08-closed");
    await anon2.close();
    await prisma.syncState.deleteMany({ where: { key: "compOffer" } });

    // ── a phone ──
    const phoneCtx = await browser.newContext({ ...PHONE });
    const phone = watch(await phoneCtx.newPage());
    await phone.goto(`${BASE}/thanksgiving`, NAV);
    await hydrated(phone, "[data-comp-form] [data-comp-go]");
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("the page fits a phone: no sideways scroll", wide <= 1, wide);
    const formTop = await phone.locator("[data-comp-form]").evaluate((el) => el.getBoundingClientRect().top);
    check("the claim form starts within the first two screens of a phone", formTop < 844 * 2, Math.round(formTop));
    await shot(phone, "comp-09-phone-landing");
    await phone.locator("[data-comp-form]").scrollIntoViewIfNeeded();
    await shot(phone, "comp-10-phone-form");
    await phoneCtx.close();

    const phoneIn = await browser.newContext({ ...PHONE, storageState: await ctx.storageState() });
    const ph = watch(await phoneIn.newPage());
    await ph.goto(`${BASE}/dashboard/roof-estimator`, NAV);
    await ph.locator("[data-comp-preview]").first().waitFor({ timeout: 180_000 });
    check("a closed page on the phone shows the same preview", /Roof estimator/.test((await ph.locator("[data-comp-preview]").textContent()) ?? ""));
    const wide2 = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("the preview fits the phone", wide2 <= 1, wide2);
    await shot(ph, "comp-11-phone-preview");
    await ph.goto(`${BASE}/dashboard`, NAV);
    await ph.locator('#firstRun a[data-cta="first-run"]').first().waitFor({ timeout: 180_000 }).catch(() => {});
    check("the phone's Overview starts with the manual proposal too", (await ph.locator('#firstRun a[data-cta="first-run"]').first().getAttribute("href").catch(() => null)) === "/dashboard/manual-blueprint");
    await shot(ph, "comp-16-phone-overview");
    await ph.goto(`${BASE}/dashboard/subscription`, NAV);
    await ph.locator("[data-comp-plan]").first().waitFor({ timeout: 180_000 });
    await ph.waitForTimeout(1500);
    check("the phone's Subscription page has the plan's card and the builder", (await ph.locator("[data-comp-plan]").count()) >= 1 && (await ph.locator("[data-comp-upgrade]").count()) >= 1);
    await ph.locator("[data-comp-plan]").first().scrollIntoViewIfNeeded();
    await shot(ph, "comp-12-phone-subscription");
    await phoneIn.close();
    await ctx.close();

    check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 6));
  } finally {
    await browser.close();
    // The stand as it was.
    if (offerBefore) await prisma.syncState.upsert({ where: { key: "compOffer" }, create: { key: "compOffer", cursor: offerBefore.cursor }, update: { cursor: offerBefore.cursor } });
    else await prisma.syncState.deleteMany({ where: { key: "compOffer" } });
    if (modelBefore) await prisma.syncState.update({ where: { key: "pricingModel" }, data: { cursor: modelBefore.cursor } });
    else await prisma.syncState.deleteMany({ where: { key: "pricingModel" } });
    await disconnect();
  }
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
