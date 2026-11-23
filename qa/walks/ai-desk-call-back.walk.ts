// THE CALLS THE AI DESK HAS PROMISED (owner, 2026-11-23: "check why ai desk didn't call back as promised to client in
// 5 min" — then "show in the ai desk scheduled calls and when"; lib/aiDesk/callBack), walked on a stand as the owner:
//   · AI desk → Calls opens with Scheduled calls: the waiting one first — when, who, the number, what about — with
//     Open lead and Don't call; under "Last two days" the ones that ended, each in its own words;
//   · AI desk setup has the Call backs card under Call new leads: on to start with, a switch that saves as it is
//     pressed, and the rules the desk keeps;
//   · the lead's page says when the desk will call back, and — when the desk could not — to call them;
//   · Don't call takes it off the list at once, in the database and on the lead's trail;
//   · on a phone the card fits the screen and its buttons are big enough for a thumb.
// Three promises are seeded on leads of the stand's company and removed at the end; the desk's settings are put back.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/ai-desk-call-back.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), the owner qa@acme.test, the AI desk on the company's plan.
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { callBackCursor, callBackKey, callBackTimeWords, parseCallBack, type CallBack } from "../../src/lib/aiDesk/callBackShared";
import { parseDeskSettings } from "../../src/lib/aiDesk/shared";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 300_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string, sel?: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  if (sel) await page.locator(sel).first().screenshot({ path: path.join(SHOTS, `${name}.png`) });
  else await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const TAG = "qa-cbwalk";
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const flat = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim();

async function main() {
  const db = client();
  const me = await db.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = me ? await db.membership.findFirst({ where: { userId: me.id }, select: { organizationId: true } }) : null;
  if (!mem) {
    console.log("skip — the stand has no qa@acme.test owner");
    await disconnect();
    return;
  }
  const orgId = mem.organizationId;
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const tz = org?.timezone || "America/New_York";
  const key = `aidesk:${orgId}`;
  const before = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  // A desk as it was before there were call backs: nothing saved about them.
  const start = { ...(before ? (JSON.parse(before.cursor) as Record<string, unknown>) : {}) };
  delete start.callBacks;
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(start) }, update: { cursor: JSON.stringify(start) } });
  const saved = async () => parseDeskSettings((await db.syncState.findUnique({ where: { key }, select: { cursor: true } }))?.cursor);

  // Three promises: one waiting, one the desk kept (no answer), one it could not place.
  const clean = async () => {
    const old = await db.lead.findMany({ where: { organizationId: orgId, email: { startsWith: TAG } }, select: { id: true } });
    await db.syncState.deleteMany({ where: { key: { in: old.map((l) => callBackKey(orgId, l.id)) } } });
    await db.activityEvent.deleteMany({ where: { leadId: { in: old.map((l) => l.id) } } });
    await db.lead.deleteMany({ where: { id: { in: old.map((l) => l.id) } } });
  };
  await clean();
  const now = new Date();
  const mk = async (name: string, phone: string, about: string, patch: Partial<CallBack>) => {
    const lead = await db.lead.create({ data: { organizationId: orgId, name, phone, email: `${TAG}-${phone.slice(-4)}@example.com`, description: about, source: "phone", status: "NEW" }, select: { id: true } });
    const cb: CallBack = { organizationId: orgId, leadId: lead.id, phone, name, about, asked: "in twenty minutes", dueAt: new Date(now.getTime() + 20 * 60_000).toISOString(), madeAt: new Date(now.getTime() - 60_000).toISOString(), fromCallSid: null, status: "waiting", note: null, callSid: null, endedAt: null, ...patch };
    await db.syncState.create({ data: { key: callBackKey(orgId, lead.id), cursor: callBackCursor(cb) } });
    return { id: lead.id, cb };
  };
  const hourAgo = new Date(now.getTime() - 3600_000).toISOString();
  const alex = await mk("Alex Morgan", "+12065550142", "Job: a new cedar deck\nAddress: 14103 302nd Street Southeast, Kent, WA 98042", {});
  const sarah = await mk("Sarah Lee", "+12065550143", "Job: a fence repair", { status: "done", note: "no answer — a voicemail was left", dueAt: hourAgo, endedAt: hourAgo });
  const mike = await mk("Mike Johnson", "+12065550144", "A roof leak over the garage", { status: "missed", note: "The desk is out of minutes — add minutes on the AI desk page", dueAt: hourAgo, endedAt: hourAgo });
  const when = callBackTimeWords(new Date(alex.cb.dueAt), now, tz);

  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) {
      console.log(`skip — ${signed.note}`);
      return;
    }
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1200 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));

    // ── AI desk → Calls ──
    await page.goto(`${BASE}/dashboard/phone`, NAV);
    const card = page.locator("[data-desk-scheduled]");
    await card.waitFor({ state: "visible", timeout: 300_000 });
    await page.waitForTimeout(800);
    check("AI desk → Calls opens with Scheduled calls, above the call log", /Scheduled calls/i.test(flat(await card.locator("h2").textContent())) && (await page.evaluate(() => {
      const c = document.querySelector("[data-desk-scheduled]");
      const log = document.querySelector("#callBody") ?? document.querySelector("#statGrid");
      return !!c && !!log && !!(c.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING);
    })));
    check("…it says what the list is", /the desk places that call itself/.test(flat(await card.textContent())));
    check("the chip counts the ones still to come", flat(await card.locator("[data-scheduled-count]").textContent()) === "1 waiting", await card.locator("[data-scheduled-count]").textContent());
    const waiting = card.locator('[data-scheduled-row="waiting"]');
    const wt = flat(await waiting.first().textContent());
    check("the waiting call: when the desk will call, in the company's time", (await waiting.count()) === 1 && wt.includes(cap(when)) && /Waiting/.test(wt), wt);
    check("…who, their number, and what it is about", /Alex Morgan/.test(wt) && /\(206\) 555-0142/.test(wt) && /Job: a new cedar deck/.test(wt) && !/14103/.test(wt), wt);
    check("…with Open lead and Don't call", (await waiting.locator("a").getAttribute("href")) === `/dashboard/leads/${alex.id}` && (await waiting.locator("[data-scheduled-cancel]").isEnabled()) && /Don.t call/.test(flat(await waiting.locator("[data-scheduled-cancel]").textContent())));
    const ended = card.locator("[data-ended] [data-scheduled-row]");
    const et = flat(await card.locator("[data-ended]").textContent());
    check("under \"Last two days\": the one the desk called, with no answer", (await ended.count()) === 2 && /Last two days/i.test(flat(await card.textContent())) && /Called — no answer/.test(et) && /Sarah Lee/.test(et) && /No answer — a voicemail was left\./.test(et), et);
    check("…and the one it could not place, with why", /Not placed — call them/.test(et) && /Mike Johnson/.test(et) && /The desk is out of minutes/.test(et), et);
    check("…neither can be called off any more", (await card.locator("[data-ended] [data-scheduled-cancel]").count()) === 0);
    await shot(page, "scheduled-desktop", "[data-desk-scheduled]");
    await shot(page, "calls-tab-desktop");

    // ── AI desk setup → Call backs ──
    await page.goto(`${BASE}/dashboard/phone?tab=settings`, NAV);
    await page.locator("[data-desk-steps]").waitFor({ timeout: 300_000 });
    const cbCard = page.locator("[data-desk-call-backs]");
    await cbCard.waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForTimeout(600);
    check("on the setup tab the list steps aside", (await page.locator("[data-desk-scheduled]").count()) === 0);
    check("AI desk setup has Call backs, under Call new leads", await page.evaluate(() => {
      const a = document.querySelector("[data-desk-lead-calls]");
      const b = document.querySelector("[data-desk-call-backs]");
      return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    const sw = cbCard.locator("[data-desk-call-backs-switch] input");
    if (!(await sw.isEnabled())) {
      console.log("skip — the stand's owner cannot manage the AI desk");
      return;
    }
    check("a desk starts with call backs on", (await sw.isChecked()) && (await saved()).callBacks.on === true);
    const rules = flat(await cbCard.textContent());
    check("the card says what the desk keeps to", /between 8 AM and 8 PM your time, within a week/.test(rules) && /calling back on a recorded line/.test(rules) && /someone on your team reached them first/.test(rules) && /your team is told to call them/.test(rules) && /Scheduled calls/.test(rules), rules);
    await shot(page, "call-backs-card", "[data-desk-call-backs]");
    await sw.click();
    await page.waitForFunction(() => /Off\. The desk promises no time/.test(document.querySelector("[data-desk-call-backs]")?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => null);
    check("turned off: saved as it is pressed, and the card says what the desk does instead", !(await sw.isChecked()) && (await saved()).callBacks.on === false && /Off\. The desk promises no time: it takes the message and says your team will call back\./.test(flat(await cbCard.textContent())), flat(await cbCard.textContent()).slice(-200));
    await sw.click();
    await page.waitForFunction(() => /On\. When a caller asks/.test(document.querySelector("[data-desk-call-backs]")?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => null);
    check("turned back on: saved", (await sw.isChecked()) && (await saved()).callBacks.on === true);

    // ── the lead's page ──
    await page.goto(`${BASE}/dashboard/leads/${alex.id}`, NAV);
    const line = page.locator("[data-lead-call-back]");
    await line.waitFor({ state: "visible", timeout: 300_000 });
    check("the lead's page says when the desk will call back", flat(await line.textContent()).includes(`The AI desk will call them back ${when}, as they asked on the phone.`) && (await line.getAttribute("data-lead-call-back")) === "info", await line.textContent());
    check("…with a way to call it off", await line.locator("[data-lead-call-back-cancel]").isVisible());
    await shot(page, "lead-waiting", "[data-lead-call-back]");
    await page.goto(`${BASE}/dashboard/leads/${mike.id}`, NAV);
    await line.waitFor({ state: "visible", timeout: 300_000 });
    check("a call back the desk could not place: the lead's page says to call them", /The AI desk could not call them back .+ — The desk is out of minutes .+\. Please call them\./.test(flat(await line.textContent())) && (await line.getAttribute("data-lead-call-back")) === "warn" && (await line.locator("[data-lead-call-back-cancel]").count()) === 0, await line.textContent());
    await page.goto(`${BASE}/dashboard/leads/${sarah.id}`, NAV);
    await page.locator("[data-lead-desk-call], [data-lead-schedule]").first().waitFor({ state: "visible", timeout: 300_000 });
    check("a call back that was made leaves no line of its own", (await line.count()) === 0);

    // ── Don't call ──
    await page.goto(`${BASE}/dashboard/phone`, NAV);
    await card.waitFor({ state: "visible", timeout: 300_000 });
    await page.waitForTimeout(800);
    await card.locator("[data-scheduled-cancel]").click();
    await page.waitForFunction(() => /None waiting/.test(document.querySelector("[data-scheduled-count]")?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => null);
    const after = parseCallBack((await db.syncState.findUnique({ where: { key: callBackKey(orgId, alex.id) }, select: { cursor: true } }))?.cursor);
    check("Don't call: called off in the database, by the team", after?.status === "cancelled" && after.note === "called off by the team", after);
    check("…the list says so at once", flat(await card.locator("[data-scheduled-count]").textContent()) === "None waiting" && /Called off\. The desk won.t call them back/.test(flat(await card.textContent())) && (await card.locator('[data-scheduled-row="waiting"]').count()) === 0, flat(await card.textContent()).slice(0, 300));
    check("…and it is on the lead's trail", (await db.activityEvent.count({ where: { leadId: alex.id, summary: { contains: "call back to Alex Morgan was called off" } } })) === 1);
    await page.reload(NAV);
    await card.waitFor({ state: "visible", timeout: 300_000 });
    await page.waitForTimeout(800);
    const again = flat(await card.textContent());
    check("after a reload: nothing is scheduled, and the one called off is among the last two days", /No calls are scheduled right now\./.test(again) && (await card.locator('[data-scheduled-row="cancelled"]').count()) === 1 && /Called off/.test(again), again.slice(0, 400));
    await shot(page, "scheduled-after-cancel", "[data-desk-scheduled]");
    await page.goto(`${BASE}/dashboard/leads/${alex.id}`, NAV);
    await page.locator("[data-lead-desk-call], [data-lead-schedule]").first().waitFor({ state: "visible", timeout: 300_000 });
    check("…the lead's page no longer says the desk will call", (await line.count()) === 0);
    check("no script error on the pages", errors.length === 0, errors);
    await ctx.close();

    // ── a phone ──
    await db.syncState.update({ where: { key: callBackKey(orgId, alex.id) }, data: { cursor: callBackCursor(alex.cb) } });
    const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(`${BASE}/dashboard/phone`, NAV);
    const pcard = pp.locator("[data-desk-scheduled]:visible").first();
    await pcard.waitFor({ state: "visible", timeout: 300_000 });
    await pp.waitForTimeout(1500);
    // (No helper functions inside evaluate: the bundler's name helper does not exist in the page.)
    const sizes = await pcard.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const buttons = Array.from(el.querySelectorAll("a, button")).map((b) => Math.round((b as HTMLElement).getBoundingClientRect().height));
      const row = el.querySelector('[data-scheduled-row="waiting"]') as HTMLElement;
      const kids = Array.from(row.children) as HTMLElement[];
      return { left: Math.round(r.left), right: Math.round(r.right), buttons, stacked: kids[1].getBoundingClientRect().top >= kids[0].getBoundingClientRect().bottom - 1, wide: document.documentElement.scrollWidth <= window.innerWidth + 1 };
    });
    check("on a phone the card fits the screen", sizes.left >= 0 && sizes.right <= 390 && sizes.wide, sizes);
    check("…a call's time, the caller and the buttons stack", sizes.stacked, sizes);
    check("…and Open lead and Don't call are big enough for a thumb (44px)", sizes.buttons.length >= 4 && sizes.buttons.every((h) => h >= 44), sizes);
    await shot(pp, "scheduled-phone", "[data-desk-scheduled]");
    await phone.close();
  } finally {
    await browser.close();
    await clean().catch(() => null);
    // The stand's desk, as it was.
    if (before) await db.syncState.update({ where: { key }, data: { cursor: before.cursor } }).catch(() => null);
    else await db.syncState.delete({ where: { key } }).catch(() => null);
    await disconnect();
    console.log(bad ? `ai-desk-call-back walk: ${bad} FAILED, ${good} ok` : `ai-desk-call-back walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
