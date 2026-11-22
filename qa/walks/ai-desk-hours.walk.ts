// THE HOURS THE AI DESK KEEPS (owner, 2026-11-22: "can't find where to set in the AI desk time to call to AI desk from
// what time to what time or 24 hours any time" — "both"; lib/aiDesk/answerHours), walked on a stand as the owner:
//   · Phone & forwarding → "When the desk answers": Any time (24 hours) is how a desk starts; Only these hours opens a
//     row per day, Monday first; nothing is saved until Save hours; a night (6 PM to 8 AM) says it runs to the next
//     morning; saved, the section says what a call would get right now, on the company's clock; a week with every
//     day off is refused in words; Any time saves as it is picked and keeps the hours;
//   · Call new leads → "Calling hours": 9 AM–7 PM, Monday to Saturday to start with; From and To offer only
//     8 AM–8 PM; each change is saved as it is made and the card's rule says the new hours; the last day can't be
//     switched off;
//   · on a phone the hours fit the screen and every control is big enough for a thumb.
// The stand's desk is put back as it was.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/ai-desk-hours.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), the owner qa@acme.test, the AI desk on the company's plan.
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { deskAnswersAt, type DeskAnswerHours, type LeadCallHours } from "../../src/lib/aiDesk/answerHours";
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

async function main() {
  const db = client();
  const me = await db.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = me ? await db.membership.findFirst({ where: { userId: me.id }, select: { organizationId: true } }) : null;
  if (!mem) {
    console.log("skip — the stand has no qa@acme.test owner");
    await disconnect();
    return;
  }
  const org = await db.organization.findUnique({ where: { id: mem.organizationId }, select: { timezone: true } });
  const tz = org?.timezone || "America/New_York";
  const key = `aidesk:${mem.organizationId}`;
  const before = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  // A desk as it was before there were hours: any time, lead calls off with nothing set.
  const start = { ...(before ? (JSON.parse(before.cursor) as Record<string, unknown>) : {}) };
  delete start.answerHours;
  start.leadCalls = { on: false, afterMinutes: 10 };
  start.paused = false;
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(start) }, update: { cursor: JSON.stringify(start) } });
  const saved = async () => parseDeskSettings((await db.syncState.findUnique({ where: { key }, select: { cursor: true } }))?.cursor);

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
    const open = async () => {
      await page.goto(`${BASE}/dashboard/phone?tab=settings&step=numbers`, NAV);
      await page.locator("[data-desk-steps]").waitFor({ timeout: 300_000 });
      await page.locator('[data-desk-panel="numbers"]').waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForTimeout(600);
    };
    await open();
    const sec = page.locator("[data-desk-answer-hours]");
    const any = sec.locator('[data-answer-hours-btn="any"]');
    const only = sec.locator('[data-answer-hours-btn="hours"]');
    if (!(await any.isEnabled())) {
      console.log("skip — the stand's owner cannot manage the AI desk");
      return;
    }

    // ── when the desk answers ──
    check("'When the desk answers' sits under 'Who answers'", await page.evaluate(() => {
      const who = document.querySelector('[data-mode-btn="ANSWER"]');
      const when = document.querySelector("[data-desk-answer-hours]");
      return !!who && !!when && !!(who.compareDocumentPosition(when) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    check("a desk starts on Any time (24 hours)", (await any.getAttribute("aria-pressed")) === "true" && (await only.getAttribute("aria-pressed")) === "false" && /Any time \(24 hours\)/.test((await any.textContent()) ?? "") && (await sec.getAttribute("data-desk-answer-hours")) === "any");
    check("…with no hours to fill in", (await sec.locator("[data-answer-hours-edit]").count()) === 0);
    check("'The desk answers every call' no longer promises round the clock by itself", !/around the clock/.test((await page.locator('[data-mode-btn="ANSWER"]').textContent()) ?? ""));
    check("'Only these hours' says where a call goes outside them", /Outside them, calls (ring |take a message)/.test((await only.textContent()) ?? ""), await only.textContent());
    await shot(page, "hours-any", "[data-desk-answer-hours]");

    await only.click();
    const rows = sec.locator("[data-answer-day]");
    await rows.first().waitFor({ state: "visible", timeout: 30_000 });
    const order = await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.answerDay).join());
    check("Only these hours: a row a day, Monday first", order === "1,2,3,4,5,6,0", order);
    check("…each day 8 AM to 6 PM to start from", (await rows.first().locator('input[type="time"]').nth(0).inputValue()) === "08:00" && (await rows.first().locator('input[type="time"]').nth(1).inputValue()) === "18:00");
    check("…the company's own clock is named, and where to change it", /Your company.s time: .+ there now\. The time zone is changed in the Booking step\./.test((await sec.locator("[data-answer-hours-edit]").textContent()) ?? ""));
    check("…nothing is saved yet, and it says so", (await sec.locator("[data-answer-hours-unsaved]").isVisible()) && !(await saved()).answerHours.limited && (await sec.getAttribute("data-desk-answer-hours")) === "any");

    // Saturday and Sunday off; Monday is the night.
    await sec.locator('[data-answer-day="6"] input[type="checkbox"]').uncheck();
    await sec.locator('[data-answer-day="0"] input[type="checkbox"]').uncheck();
    check("a day switched off shows no times", (await sec.locator('[data-answer-day="6"] input[type="time"]').count()) === 0 && /Off/.test((await sec.locator('[data-answer-day="6"]').textContent()) ?? ""), await sec.locator('[data-answer-day="6"]').textContent());
    const monday = sec.locator('[data-answer-day="1"]');
    await monday.locator('input[type="time"]').nth(0).fill("18:00");
    await monday.locator('input[type="time"]').nth(1).fill("08:00");
    check("6 PM to 8 AM says it runs to the next morning", /Until 8 AM the next morning/.test((await monday.locator("[data-answer-day-hint]").textContent().catch(() => "")) ?? ""), await monday.textContent());
    check("…a daytime row says nothing extra", (await sec.locator('[data-answer-day="2"] [data-answer-day-hint]').count()) === 0);
    await shot(page, "hours-editing", "[data-desk-answer-hours]");
    await sec.locator("[data-answer-hours-save]").click();
    await page.waitForFunction(() => document.querySelector("[data-desk-answer-hours]")?.getAttribute("data-desk-answer-hours") === "hours", null, { timeout: 60_000 });
    await page.waitForTimeout(600);
    const want: DeskAnswerHours = { limited: true, days: [null, { from: "18:00", to: "08:00" }, { from: "08:00", to: "18:00" }, { from: "08:00", to: "18:00" }, { from: "08:00", to: "18:00" }, { from: "08:00", to: "18:00" }, null] };
    check("Save hours: the desk's settings hold them", JSON.stringify((await saved()).answerHours) === JSON.stringify(want), (await saved()).answerHours);
    check("…it says so, and nothing is left unsaved", /Saved\. The desk answers only in these hours\./.test((await sec.textContent()) ?? "") && (await sec.locator("[data-answer-hours-unsaved]").count()) === 0 && (await sec.locator("[data-answer-hours-save]").isDisabled()));
    const nowLine = sec.locator("[data-answer-hours-now]");
    const answering = deskAnswersAt(want, new Date(), tz);
    check("…and what a call would get right now, on the company's clock", (await nowLine.getAttribute("data-answer-hours-now")) === (answering ? "yes" : "no") && (answering ? /there now: the desk is answering\./ : /there now: outside the desk.s hours, so calls (ring |take a message)/).test((await nowLine.textContent()) ?? ""), await nowLine.textContent());
    const status = ((await page.locator("[data-desk-live] > span").first().textContent().catch(() => "")) ?? "").trim();
    if (/^Live/.test(status)) check("the desk's status line says the hours", /Mon 6 PM – 8 AM the next morning, Tue–Fri 8 AM – 6 PM/.test(status), status);
    else console.log(`note — the stand's desk is not live ("${status.slice(0, 80)}"), so its status line is not read here (ai-desk-overview.check.ts reads it)`);
    await shot(page, "hours-saved", "[data-desk-answer-hours]");

    await open();
    check("after a reload: Only these hours is picked, the rows as saved", (await only.getAttribute("aria-pressed")) === "true" && (await monday.locator('input[type="time"]').nth(0).inputValue()) === "18:00" && !(await sec.locator('[data-answer-day="0"] input[type="checkbox"]').isChecked()) && (await sec.locator('[data-answer-day="3"] input[type="checkbox"]').isChecked()));

    for (const d of [1, 2, 3, 4, 5]) await sec.locator(`[data-answer-day="${d}"] input[type="checkbox"]`).uncheck();
    await sec.locator("[data-answer-hours-save]").click();
    await page.waitForFunction(() => /at least one day/.test(document.querySelector("[data-desk-answer-hours]")?.textContent ?? ""), null, { timeout: 60_000 }).catch(() => {});
    check("every day off is refused in words, and nothing changes", /Pick at least one day — or choose Any time\./.test((await sec.textContent()) ?? "") && JSON.stringify((await saved()).answerHours) === JSON.stringify(want));

    await any.click();
    await page.waitForFunction(() => document.querySelector("[data-desk-answer-hours]")?.getAttribute("data-desk-answer-hours") === "any", null, { timeout: 60_000 });
    await page.waitForTimeout(600);
    const back = (await saved()).answerHours;
    check("Any time saves as it is picked — and keeps the hours for another day", !back.limited && JSON.stringify(back.days) === JSON.stringify(want.days) && /Saved\. The desk answers any time, day and night\./.test((await sec.textContent()) ?? ""), back);
    check("…the hours fold away, and there is no 'right now' line", (await sec.locator("[data-answer-hours-edit]").count()) === 0 && (await nowLine.count()) === 0);
    await only.click();
    check("…picked again, they are the ones kept", (await monday.locator('input[type="time"]').nth(0).inputValue()) === "18:00" && !(await sec.locator('[data-answer-day="6"] input[type="checkbox"]').isChecked()));
    await any.click();

    // ── the hours it calls new leads in ──
    const card = page.locator("[data-desk-lead-calls]");
    await card.scrollIntoViewIfNeeded();
    const from = card.locator("[data-lead-call-from]");
    const to = card.locator("[data-lead-call-to]");
    const rule = card.locator("[data-lead-call-rule]");
    const days = async () => card.locator("[data-lead-call-day]").evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.leadCallDay}${e.getAttribute("aria-pressed") === "true" ? "+" : "-"}`).join(" "));
    const settle = async () => {
      await page.waitForFunction(() => !(document.querySelector("[data-lead-call-from]") as HTMLSelectElement | null)?.disabled, null, { timeout: 60_000 });
      await page.waitForTimeout(400);
    };
    check("Call new leads has its calling hours: 9 AM to 7 PM to start with", (await from.inputValue()) === "540" && (await to.inputValue()) === "1140");
    check("…Monday to Saturday, Monday first, Sunday off", (await days()) === "1+ 2+ 3+ 4+ 5+ 6+ 0-", await days());
    check("…and the card's rule says them", /Calls 9 AM–7 PM your time, Monday to Saturday\./.test((await rule.textContent()) ?? ""), await rule.textContent());
    const fromOptions = await from.locator("option").evaluateAll((els) => els.map((e) => Number((e as HTMLOptionElement).value)));
    const toOptions = await to.locator("option").evaluateAll((els) => els.map((e) => Number((e as HTMLOptionElement).value)));
    check("no time before 8 AM or after 8 PM can be picked — never round the clock", Math.min(...fromOptions) === 480 && Math.max(...toOptions) === 1200 && Math.max(...fromOptions) < 1140 && Math.min(...toOptions) > 540, { fromOptions, toOptions });
    check("…and the card says why", /Any hours between 8 AM and 8 PM/.test((await card.locator("[data-desk-lead-call-hours]").textContent()) ?? ""));
    await shot(page, "lead-hours-start", "[data-desk-lead-calls]");

    await from.selectOption("600");
    await settle();
    await to.selectOption("900");
    await settle();
    await card.locator('[data-lead-call-day="0"]').click();
    await settle();
    await card.locator('[data-lead-call-day="6"]').click();
    await settle();
    const wantCalls: LeadCallHours = { from: 600, to: 900, days: [true, true, true, true, true, true, false] };
    const lc = (await saved()).leadCalls;
    check("each change is saved as it is made: 10 AM–3 PM, Sunday on, Saturday off", JSON.stringify(lc.hours) === JSON.stringify(wantCalls) && !lc.on && lc.afterMinutes === 10, lc);
    check("…the rule on the card follows", /Calls 10 AM–3 PM your time, Mon–Fri and Sun\./.test((await rule.textContent()) ?? ""), await rule.textContent());
    check("…and says the switch is still off", /The switch is off/.test((await card.textContent()) ?? ""));
    const toAfter = await to.locator("option").evaluateAll((els) => els.map((e) => Number((e as HTMLOptionElement).value)));
    check("the end can only be after the start", Math.min(...toAfter) === 630, toAfter);
    for (const d of [0, 1, 2, 3, 4]) {
      await card.locator(`[data-lead-call-day="${d}"]`).click();
      await settle();
    }
    check("the last day can't be switched off", (await days()) === "1- 2- 3- 4- 5+ 6- 0-" && (await card.locator('[data-lead-call-day="5"]').isDisabled()) && (await saved()).leadCalls.hours.days.join() === "false,false,false,false,false,true,false", await days());
    check("…'Fridays only'", /Calls 10 AM–3 PM your time, Fridays only\./.test((await rule.textContent()) ?? ""), await rule.textContent());
    await shot(page, "lead-hours-changed", "[data-desk-lead-calls]");
    await open();
    check("after a reload the calling hours are as saved", (await from.inputValue()) === "600" && (await to.inputValue()) === "900" && (await days()) === "1- 2- 3- 4- 5+ 6- 0-");
    check("no script error on the page", errors.length === 0, errors);
    await ctx.close();

    // ── a phone ──
    const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(`${BASE}/dashboard/phone?tab=settings&step=numbers`, NAV);
    await pp.locator("[data-desk-steps]").first().waitFor({ timeout: 300_000 });
    await pp.waitForTimeout(1500);
    const psec = pp.locator("[data-desk-answer-hours]:visible").first();
    if (await psec.count()) {
      await psec.scrollIntoViewIfNeeded();
      await psec.locator('[data-answer-hours-btn="hours"]').click();
      await psec.locator("[data-answer-day]").first().waitFor({ state: "visible", timeout: 30_000 });
      // (No helper functions inside evaluate: the bundler's name helper does not exist in the page.)
      const sizes = await psec.evaluate((el) => {
        const heights: Record<string, number[]> = {};
        for (const [k, sel] of [["buttons", "[data-answer-hours-btn]"], ["times", 'input[type="time"]'], ["save", "[data-answer-hours-save]"]]) heights[k] = Array.from(el.querySelectorAll(sel)).map((e) => Math.round((e as HTMLElement).getBoundingClientRect().height));
        const row = el.querySelector("[data-answer-day]") as HTMLElement;
        const times = row.querySelector('input[type="time"]')!.parentElement as HTMLElement;
        return { buttons: heights.buttons, times: heights.times, save: heights.save, timesBelow: times.getBoundingClientRect().top > (row.querySelector("span") as HTMLElement).getBoundingClientRect().bottom - 1, wide: document.documentElement.scrollWidth <= window.innerWidth + 1, right: Math.round(el.getBoundingClientRect().right) };
      });
      check("on a phone the two choices, the times and Save are big enough for a thumb (44px)", [...sizes.buttons, ...sizes.times, ...sizes.save].every((v) => v >= 44), sizes);
      check("…a day's times drop under its name", sizes.timesBelow, sizes);
      check("…and the page does not scroll sideways", sizes.wide && sizes.right <= 390, sizes);
      await shot(pp, "phone-hours");
    } else console.log("skip (the phone part) — the handheld page draws the desk's numbers elsewhere on this stand");
    await phone.close();
  } finally {
    await browser.close();
    // The stand's desk, as it was.
    if (before) await db.syncState.update({ where: { key }, data: { cursor: before.cursor } }).catch(() => null);
    else await db.syncState.delete({ where: { key } }).catch(() => null);
    await disconnect();
    console.log(bad ? `ai-desk-hours walk: ${bad} FAILED, ${good} ok` : `ai-desk-hours walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
