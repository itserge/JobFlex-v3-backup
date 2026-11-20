// THE COMPLIMENTARY PLAN IS KEPT APART FROM THE STATISTICS (owner, 2026-11-19: "Do not count a complimentary accounts
// into the statistic. And into the investors link. It should be separate totally. Only we will add and count when
// somebody sign up for any paid tools." — lib/compPlan/stats), walked on a stand as the platform admin:
//   · the overview counts no complimentary-only company and says how many are kept apart;
//   · the signups list does not list one — it is named under the list, "kept apart";
//   · the offer's panel (Admin → Trials) carries its own ads and says the rule;
//   · the investors' figures page states the rule and what is kept apart today;
//   · the company starts a paid plan → it is in the signups list, dated that day, and in the overview's count.
// The stand's company is put back as it was.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/comp-stats.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), an owner who is a platform admin, and at least one company
// that claimed the complimentary plan and bought nothing (qa/walks/comp-plan.walk.ts leaves some).
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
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
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 240_000 };
const DESK = { width: 1440, height: 1100 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const COMP_ONLY = { plan: "COMPLIMENTARY", externalSubId: null, externalCustomerId: null };
const compKey = (id: string) => `compPlan:${id}`;

async function main() {
  const db = client();
  const comp = await db.organization.findFirst({ where: { deletedAt: null, subscription: { is: COMP_ONLY } }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true, subscription: true } });
  if (!comp?.subscription) { console.log("skip — no complimentary-only company on this stand (run qa/walks/comp-plan.walk.ts first)"); await disconnect(); return; }
  const mark = await db.syncState.findUnique({ where: { key: compKey(comp.id) }, select: { cursor: true } });
  if (!mark) { console.log("skip — the company has no mark"); await disconnect(); return; }
  const subWas = comp.subscription;
  const apart = () => db.organization.count({ where: { deletedAt: null, subscription: { is: COMP_ONLY } } });
  const counted = () => db.organization.count({ where: { NOT: { subscription: { is: COMP_ONLY } } } });

  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) { console.log(`skip — ${signed.note}`); return; }
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: DESK });
    const page = await ctx.newPage();
    const text = async (sel: string) => ((await page.locator(sel).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
    const listed = () => page.locator('[class*="ledgerRow"]').evaluateAll((els, name) => els.filter((e) => (e.textContent ?? "").includes(name as string)).map((e) => (e.textContent ?? "").replace(/\s+/g, " ").slice(0, 160)), comp.name);

    // ── the overview ──
    await page.goto(`${BASE}/admin`, NAV);
    await page.locator(".kpi-lbl", { hasText: "Organizations" }).first().waitFor({ timeout: 240_000 });
    const orgKpi = async () => Number((await text('.kpi:has(.kpi-lbl:text-is("Organizations")) .kpi-val')).replace(/\D/g, ""));
    const [nApart, nCounted] = [await apart(), await counted()];
    check("the overview's Organizations count leaves the complimentary-only companies out", (await orgKpi()) === nCounted, { shown: await orgKpi(), counted: nCounted, apart: nApart });
    check("…and says how many are kept apart", new RegExp(`\\+ ${nApart} Complimentary, kept apart`).test(await text("[data-comp-apart]")), await text("[data-comp-apart]"));
    await shot(page, "1-overview");

    // ── the signups list ──
    await page.goto(`${BASE}/admin/traffic/signups`, NAV);
    await page.locator("details[data-comp-apart]").waitFor({ timeout: 240_000 });
    check("the signups list does not list a complimentary-only company", (await listed()).length === 0, await listed());
    const since = new Date(Date.now() - 30 * 86_400_000);
    const inSpan = await db.organization.count({ where: { deletedAt: null, createdAt: { gte: since }, subscription: { is: COMP_ONLY } } });
    check("under the list: the complimentary plan's companies of the span, kept apart", new RegExp(`Complimentary plan · ${inSpan} · kept apart`).test(await text("details[data-comp-apart] summary")), await text("details[data-comp-apart] summary"));
    await page.locator("details[data-comp-apart] summary").click();
    check("…named there, with the rule", (await text("details[data-comp-apart]")).includes(comp.name) && /in no count and no figure/.test(await text("details[data-comp-apart]")), (await text("details[data-comp-apart]")).slice(0, 200));
    await shot(page, "2-signups");

    // ── the offer's own panel ──
    await page.goto(`${BASE}/admin/trials`, NAV);
    await page.locator('[data-comp-n="ads"]').waitFor({ timeout: 240_000 });
    check("the offer's panel carries its own ads", (await text('[data-comp-n="ads"]')).length > 0, await text('[data-comp-n="ads"]'));
    const panel = await text("[data-comp-offer]");
    check("…and says the rule: in no statistic until a paid plan, and how to name the campaign", /Kept apart:/.test(panel) && /Complimentary, Thanksgiving or Giveaway/.test(panel) && /cost per customer/.test(panel), panel.slice(0, 120));
    await shot(page, "3-panel");

    // ── the investors' figures ──
    await page.goto(`${BASE}/admin/investors`, NAV);
    const method = page.locator('[data-method="complimentary"]');
    await method.first().waitFor({ state: "attached", timeout: 240_000 });
    const words = ((await method.first().textContent()) ?? "").replace(/\s+/g, " ");
    check("the investors' page states the rule", /The free Complimentary plan is kept apart/.test(words) && /counted as a signup from the day it starts a paid plan/.test(words), words.slice(0, 160));
    check("…and, to the admin, what is kept apart today", new RegExp(`Kept apart today: ${nApart} compan`).test(words), words.slice(-160));
    await shot(page, "4-investors");

    // ── it starts a paid plan: the mirror's row, and the moment on its mark (as lib/subscriptionRecord writes them) ──
    const paidAt = new Date();
    await db.subscription.update({ where: { organizationId: comp.id }, data: { plan: "TOOLS-SOLO", status: "TRIALING", provider: "STRIPE", externalCustomerId: "cus_walk_comp_stats", externalSubId: "sub_walk_comp_stats", trialEndsAt: new Date(paidAt.getTime() + 7 * 86_400_000) } });
    await db.syncState.update({ where: { key: compKey(comp.id) }, data: { cursor: JSON.stringify({ ...(JSON.parse(mark.cursor) as object), paidAt: paidAt.toISOString() }) } });
    try {
      await page.goto(`${BASE}/admin/traffic/signups`, NAV);
      await page.locator('[class*="ledgerRow"]').first().waitFor({ timeout: 240_000 });
      const rows = await listed();
      check("with a paid plan started, the company is in the signups list", rows.length === 1, rows);
      // The row's own time (the page's clock): the minute the paid plan started — not the minute the company was made.
      const whenShown = await page.locator('[class*="ledgerRow"]', { hasText: comp.name }).first().locator('[class*="ledgerWhen"] b').first().textContent().then((t) => (t ?? "").replace(/\s+/g, " ").trim());
      const words = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d).replace(/\s+/g, " ");
      check("…dated the minute it started the paid plan, not the day it took the free plan", whenShown === words(paidAt) && whenShown !== words(comp.createdAt), { shown: whenShown, paid: words(paidAt), made: words(comp.createdAt) });
      const under = (await page.locator("details[data-comp-apart]").count()) ? await text("details[data-comp-apart]") : "";
      check("…and no longer among the ones kept apart", !under.includes(comp.name), under.slice(0, 160));
      await shot(page, "5-signups-after");
      await page.goto(`${BASE}/admin`, NAV);
      await page.locator(".kpi-lbl", { hasText: "Organizations" }).first().waitFor({ timeout: 240_000 });
      check("the overview counts it now", (await orgKpi()) === nCounted + 1, { shown: await orgKpi(), was: nCounted });
    } finally {
      await db.subscription.update({ where: { organizationId: comp.id }, data: { plan: subWas.plan, status: subWas.status, provider: subWas.provider, externalCustomerId: subWas.externalCustomerId, externalSubId: subWas.externalSubId, trialEndsAt: subWas.trialEndsAt } });
      await db.syncState.update({ where: { key: compKey(comp.id) }, data: { cursor: mark.cursor } });
    }
    await ctx.close();
  } finally {
    await browser.close();
    await disconnect();
  }
  console.log(bad ? `\ncomp-stats walk: ${bad} FAILED, ${good} ok` : `\ncomp-stats walk: ${good} checks ok`);
  process.exit(bad ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await disconnect().catch(() => undefined); process.exit(1); });
