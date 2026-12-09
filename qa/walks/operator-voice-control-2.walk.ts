// WALK — voice control, part 2, on the Operator's phone board (2026-12-09). The owner: "full control to follow up
// leads … full voice control of CRM, control everything with voice."
//
// On a phone, signed in as a platform admin, each request typed as it would be said:
//   · "Have the AI desk call Dana Lee tomorrow at 10 and tell her …" — read back with its time; Confirm → the card says
//     Set, with when; nothing is dialled. "What have I set for later?" lists it.
//   · "Note on Dana Lee: …" — read back word for word; Confirm → noted; the lead's page shows it in its trail.
//   · "I'll take Dana Lee's lead" — read back; Confirm → hers is yours.
//   · "Pause the AI desk" / "Turn the AI desk back on" — read back with what pausing means; Confirm → done.
//   · "Mark Olga Petrova's message urgent" — done at once (the Inbox's own button).
//   · "Ask Olga Petrova if we can text her" — read back; Confirm → the email goes with her link. Her page (no sign-in):
//     the box is not ticked for her, the button waits for her tick; she ticks and presses → "Texts are on", her yes kept.
//
// Wants on the stand: as qa/walks/operator-voice-control.walk.ts, after .cache/voice-seed.ts AND .cache/voice2-seed.ts
// (stand only: Dana's lead new and nobody's, Olga's yes to texts removed, a conversation with Olga, the desk on).
// DATABASE_URL = the stand's own database (read here for Dana's page and Olga's yes; one write: her link is given no
// conversation, so the thank-you text — the one text in this flow — is never sent from the stand).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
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
const FAKE = (process.env.QA_FAKE_OPENAI || "http://127.0.0.1:4601").replace(/\/$/, "");
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const OUTBOX = process.env.EMAIL_DEV_OUTBOX || "";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: IPHONE, hasTouch: true, isMobile: true };
const shot = async (page: Page, name: string, rest = 450) => {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(rest);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
const placed = async (): Promise<unknown[]> => (await fetch(`${FAKE}/__fake/calls`)).json() as Promise<unknown[]>;
const db = new PrismaClient();

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|WebGL|THREE\./i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}

const ROOT = ".jf-opb";
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const card = (page: Page, asked: string) => page.locator(`${ROOT} [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: asked }) }).first();
const states = (page: Page) => page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).evaluateAll((els) => els.map((e) => `${e.getAttribute("data-state")}:${(e.querySelector(".opb-card-t")?.textContent ?? "").slice(0, 34)}`));
const foot = async (page: Page, asked: string) => flat(await card(page, asked).locator(".opb-card-foot .opb-st").innerText().catch(() => ""));

async function type(page: Page, text: string) {
  await page.locator(`${ROOT} [data-opb-open='type']`).click();
  const box = page.locator(`${ROOT} [data-opb-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.pressSequentially(text, { delay: 9 });
  await page.locator(`${ROOT} [data-opb-send]`).click();
  await page.locator(`${ROOT} [data-opb-sheet='type']`).waitFor({ state: "detached", timeout: 15_000 });
}
async function settled(page: Page, asked: string, timeout = 120_000) {
  await page.waitForFunction(
    (t) => {
      const el = [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].find((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes(t));
      return Boolean(el) && !["working", "next"].includes(el?.getAttribute("data-state") ?? "working");
    },
    asked,
    { timeout },
  );
  return card(page, asked);
}
const says = (page: Page, asked: string, words: string, timeout = 30_000) =>
  page
    .waitForFunction(
      ([t, w]) => {
        const el = [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].find((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes(t));
        return (el?.textContent ?? "").replace(/\s+/g, " ").includes(w);
      },
      [asked, words] as const,
      { timeout },
    )
    .then(() => true)
    .catch(() => false);
async function review(page: Page, asked: string): Promise<string> {
  await card(page, asked).locator("[data-opb-review]").click();
  const sheet = page.locator(`${ROOT} [data-opb-sheet='review']`);
  await sheet.waitFor({ timeout: 10_000 });
  return flat(await sheet.locator("[data-opb-readback]").innerText());
}
async function confirm(page: Page) {
  const sheet = page.locator(`${ROOT} [data-opb-sheet='review']`);
  await sheet.locator("[data-opb-do]").click();
  await page.waitForTimeout(1500);
  if (await sheet.count()) await page.locator(`${ROOT} [data-opb-close]`).click().catch(() => {});
  await sheet.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
}
/** Ask, read back, confirm — and the card's words after. */
async function askAndConfirm(page: Page, words: string, asked: string, shotName?: string): Promise<{ readback: string; after: string }> {
  await type(page, words);
  const c = await settled(page, asked);
  const readback = (await c.getAttribute("data-state")) === "needs" ? await review(page, asked) : "";
  if (shotName) await shot(page, shotName);
  if (readback) await confirm(page);
  await settled(page, asked);
  await page.waitForTimeout(800);
  return { readback, after: flat(await card(page, asked).innerText().catch(() => "")) };
}

async function main() {
  await fetch(`${FAKE}/__fake/ears`, { method: "POST", body: JSON.stringify({ reset: true, pieceMs: 30 }) });
  await fetch(`${FAKE}/__fake/calls`, { method: "DELETE" });
  const org = await db.organization.findFirst({ where: { slug: "qa-co" }, select: { id: true, name: true } });
  const dana = org ? await db.lead.findFirst({ where: { organizationId: org.id, name: "Dana Lee" }, select: { id: true } }) : null;
  if (!org || !dana) throw new Error("run .cache/voice-seed.ts and .cache/voice2-seed.ts first");
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ ...PHONE, storageState: authFile("owner") });
  const page = watch(await ctx.newPage());
  await page.goto(`${BASE}/operator`, NAV);
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 180_000 });

  // ── a call set for tomorrow at 10 ──
  const later = await askAndConfirm(page, "Have the AI desk call Dana Lee tomorrow at 10 and tell her we're on for Friday", "Have the AI desk call Dana Lee tomorrow", "01-later-readback");
  check("“…call Dana Lee tomorrow at 10…”: read back with the time where it said now", /Have the AI desk call Dana Lee \(lead\) at \(206\) 555-0142 tomorrow at 10:00 AM — to: "We're on for Friday\."/.test(later.readback), later.readback || (await states(page)));
  check("Confirm: the card says Set, with who and when — and nothing is dialled", (await says(page, "Have the AI desk call Dana Lee tomorrow", "Set — the AI desk calls Dana Lee tomorrow at 10:00 AM")) && (await foot(page, "Have the AI desk call Dana Lee tomorrow")) === "Set" && (await placed()).length === 0, { foot: await foot(page, "Have the AI desk call Dana Lee tomorrow"), after: later.after });
  await card(page, "Have the AI desk call Dana Lee tomorrow").scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "02-later-set");
  await type(page, "What have I set for later?");
  const setList = flat(await (await settled(page, "What have I set for later")).innerText());
  check("“What have I set for later?” lists the call, with when", /10:00 AM: AI desk call to Dana Lee/.test(setList), setList);

  // ── a note, a lead taken ──
  const note = await askAndConfirm(page, "Note on Dana Lee: wants composite, call after 5 PM", "Note on Dana Lee");
  check("“Note on Dana Lee: …”: read back word for word; Confirm → noted", note.readback === 'Note on Dana Lee (lead): "Wants composite, call after 5 PM."' && /Noted on Dana Lee's lead\./.test(note.after), note);
  const take = await askAndConfirm(page, "I'll take Dana Lee's lead", "I'll take Dana Lee");
  check("“I'll take Dana Lee's lead”: read back; Confirm → it's yours", take.readback === "Take Dana Lee's lead yourself." && /Dana Lee's lead is yours now\./.test(take.after), take);

  // ── the desk's switches ──
  const pause = await askAndConfirm(page, "Pause the AI desk", "Pause the AI desk", "03-desk-pause-readback");
  check("“Pause the AI desk”: read back with what pausing means; Confirm → paused", /^Pause the AI desk — calls ring your phone or take a message/.test(pause.readback) && /The AI desk is paused\./.test(pause.after), pause);
  const back = await askAndConfirm(page, "Turn the AI desk back on", "Turn the AI desk back on");
  check("“Turn the AI desk back on”", /The AI desk is back on\./.test(back.after), back);

  // ── the Inbox's button, at once ──
  await type(page, "Mark Olga Petrova's message urgent");
  const urgent = flat(await (await settled(page, "Mark Olga Petrova's message urgent")).innerText());
  check("“Mark Olga Petrova's message urgent”: done at once, no read-back", /Olga Petrova's conversation is marked urgent\./.test(urgent), urgent);

  // ── "can we text you?" ──
  const before = OUTBOX ? readdirSync(OUTBOX).length : 0;
  const askText = await askAndConfirm(page, "Ask Olga Petrova if we can text her", "Ask Olga Petrova if we can text", "04-ask-text-readback");
  check("“Ask Olga Petrova if we can text her”: read back — her email, her number, her own tap; Confirm → sent", /^Email Olga Petrova \(client\) at olga\.petrova@example\.test, asking if you may text them at \(206\) 555-0143\./.test(askText.readback) && /Sent — Olga Petrova got an email asking if you may text them\./.test(askText.after), askText);
  const mail = OUTBOX ? readdirSync(OUTBOX).filter((f) => /-text-you/.test(f)).sort().pop() : undefined;
  const html = mail ? readFileSync(path.join(OUTBOX, mail), "utf8") : "";
  const token = /\/t\/([A-Za-z0-9_-]{16,})/.exec(html)?.[1] ?? "";
  check("…the email went, with her link", OUTBOX ? readdirSync(OUTBOX).length > before && token.length >= 16 : true, mail);
  // (her link is given no conversation, so the thank-you text is not sent from the stand)
  const row = await db.syncState.findUnique({ where: { key: `txtok:${token}` } });
  if (row?.cursor) await db.syncState.update({ where: { key: row.key }, data: { cursor: JSON.stringify({ ...JSON.parse(row.cursor), threadId: null }) } });
  const her = await browser.newContext({ ...PHONE });
  const herPage = watch(await her.newPage());
  await herPage.goto(`${BASE}/t/${token}`, NAV);
  await herPage.locator("[data-texts-ask]").waitFor({ timeout: 60_000 });
  // (textContent: the page's headings are upper-cased by CSS)
  const askWords = flat((await herPage.locator(".jf-book").textContent()) ?? "");
  check("her page: the company, \"Can we text you?\", her number, SmartBook's words", /Can we text you\?/.test(askWords) && /\(206\) 555-0143/.test(askWords) && /Message and data rates may apply\. Reply STOP to opt out\./.test(askWords), askWords);
  check("…nothing is ticked for her, and the button waits for her tick", !(await herPage.locator("[data-texts-ok]").isChecked()) && (await herPage.locator("[data-texts-yes]").isDisabled()));
  await shot(herPage, "05-consent-page");
  await herPage.locator("[data-texts-ok]").check();
  await herPage.locator("[data-texts-yes]").click();
  await herPage.locator("[data-texts-on]").waitFor({ timeout: 30_000 });
  check("she ticks it and presses: \"Texts are on\" — and her yes is kept", /Texts are on/.test(flat((await herPage.locator(".jf-book").textContent()) ?? "")) && !!(await db.syncState.findUnique({ where: { key: `smsok:${org.id}:+12065550143` } })));
  await shot(herPage, "06-consent-yes");
  await her.close();

  // ── the note on the lead's own page ──
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState: authFile("owner") });
  const deskPage = watch(await desk.newPage());
  await deskPage.goto(`${BASE}/dashboard/leads/${dana.id}`, NAV);
  const noteRow = deskPage.locator("[data-lead-note]").first();
  await noteRow.waitFor({ timeout: 120_000 }).catch(() => {});
  check("the lead's page shows the note in its trail", /Wants composite, call after 5 PM\./.test(flat(await noteRow.innerText().catch(() => ""))), flat(await noteRow.innerText().catch(() => "")));
  await noteRow.scrollIntoViewIfNeeded().catch(() => {});
  await shot(deskPage, "07-lead-note");
  await desk.close();

  check("no errors in the pages' consoles", consoleErrors.length === 0, consoleErrors.slice(0, 4));
  await browser.close();
}

main()
  .catch((e) => {
    bad++;
    console.error(e);
  })
  .finally(async () => {
    await db.$disconnect();
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
