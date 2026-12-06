// WALK — the Operator's own screen, /operator (2026-12-03; a conversation, 2026-12-06). The owner, with two demos of the
// screen that is to be the App Store app: "we need to start implementing this interface. For admin for now, for tests …
// when the results coming back it should show as well, and offer to open it, actual proposal or deck or anything." — and
// of how it looks now: "when you come in, there's gonna be empty screen, and like hold to talk … a small message card,
// it will fill out the words that I'm saying … we should place the card above the message, so it looks like it's
// working on something. for now remove the live voice feature".
//
// On a phone-sized screen, signed in as a platform admin: the screen opens empty, with the button; a look-up typed in
// is their words, a working card that says what it is checking, then the answer UNDER the card and what to open; a
// change is read back and waits with Do it, Change and Cancel — Do it sends it, and it opens the proposal; a request
// asked while another is out waits its turn (and can be taken out of the line, never asked); Messages keeps every
// request; opened again, the screen is empty again; the menu turns the voice off and on. The button held shows a small
// message that fills with the words, and what was said is a request like a typed one; a tap sends nothing. Signed out,
// the page is the sign-in; the crew never sees it. On a phone it is their AI Operator: the handheld page sends them on,
// the phone menu's row and the dial button come here, and the menu leads back to the one before.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin), QA Co with a "Smith roof
// replacement" proposal, the fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL — its address
// here as QA_FAKE_OPENAI — and, for the spoken part, QA_VOICE_WAV (a sentence as a 48 kHz mono WAV for the fake
// microphone). QA_WALK_SHOTS = a folder for the pictures.
import path from "node:path";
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
const FAKE = (process.env.QA_FAKE_OPENAI || "http://127.0.0.1:4601").replace(/\/$/, "");
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const WAV = process.env.QA_VOICE_WAV || "";
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  // A sheet slides in, a note rises: the picture is of the screen at rest (and without the dev server's own badge).
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

type Chat = { maxTokens: number | null };
const fake = async (set?: Record<string, unknown>): Promise<{ chats: Chat[] }> => {
  const res = await fetch(`${FAKE}/__fake/ears`, set ? { method: "POST", body: JSON.stringify(set) } : undefined);
  return (await res.json()) as { chats: Chat[] };
};

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|WebGL|THREE\./i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}

const ROOT = ".jf-opx";
const words = async (page: Page, sel: string) => (await page.locator(sel).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const view = async (page: Page) => (await page.locator(ROOT).getAttribute("data-opx-view")) ?? "";
/** This visit's newest request. */
const newest = (page: Page) => page.locator(`${ROOT} [data-opx-thread='now'] [data-opx-turn]`).last();

/** One request typed into the sheet the Type button opens. */
async function type(page: Page, text: string) {
  await page.locator(`${ROOT} [data-opx-hint='type']`).click();
  const box = page.locator(`${ROOT} [data-opx-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.fill(text);
  await page.locator(`${ROOT} [data-opx-send]`).click();
  await page.locator(`${ROOT} [data-opx-sheet='type']`).waitFor({ state: "detached", timeout: 15_000 });
}
/** …and waited for: the newest request is that one, and no longer working. */
async function settled(page: Page, asked: string, timeout = 120_000) {
  await page.waitForFunction(
    (t) => {
      const turns = document.querySelectorAll(".jf-opx [data-opx-thread='now'] [data-opx-turn]");
      const turn = turns[turns.length - 1];
      return (turn?.querySelector(".opx-bub.mine")?.textContent ?? "").includes(t) && !["working", "next"].includes(turn?.getAttribute("data-state") ?? "working");
    },
    asked,
    { timeout },
  );
  return newest(page);
}

async function main() {
  await fake({ reset: true, pieceMs: 40 });
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", ...(WAV ? [`--use-file-for-fake-audio-capture=${WAV}%noloop`] : [])] });

  // ── who sees it ──
  const out = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const anon = await out.newPage();
  await anon.goto(`${BASE}/operator`, NAV);
  check("gate: signed out, the page is the sign-in", /\/auth\/login/.test(anon.url()) && /operator/.test(decodeURIComponent(anon.url())), anon.url());
  await out.close();

  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ["microphone"] });
  const page = watch(await ctx.newPage());
  await page.goto(`${BASE}/operator`, NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});

  // ── the screen as it opens ──
  check("the screen opens empty: the button, and nothing on the paper", (await words(page, `${ROOT} .opx-body`)) === "" && /Hold to talk/i.test(await words(page, `${ROOT} [data-opx-deck]`)), await words(page, `${ROOT} .opx-body`));
  check("…no live voice: Type, the button, Messages", (await words(page, `${ROOT} [data-opx-deck]`)).replace(/\s+/g, " ").toLowerCase() === "type hold to talk messages", await words(page, `${ROOT} [data-opx-deck]`));
  const fits = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, v: window.innerWidth }));
  check("a phone's width: nothing scrolls sideways", fits.w <= fits.v, fits);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".jf-opx button, .jf-opx a")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44))
      .map(({ el, r }) => `${(el.getAttribute("aria-label") || el.innerText).slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  check("…and everything a finger taps is at least 44 px", small.length === 0, small);
  await shot(page, "1-empty");

  // ── a look-up: their words, a working card, then the answer under the card and the real page ──
  await fake({ pieceMs: 220 });
  await type(page, "What needs my attention today?");
  const working = page.locator(`${ROOT} [data-opx-task][data-state='working']`).first();
  await working.waitFor({ timeout: 60_000 });
  check("asked: their words, and a working card under them", /What needs my attention today/.test(await words(page, `${ROOT} .opx-bub.mine`)) && /Working/i.test(await words(page, `${ROOT} [data-opx-task] .opx-stamp`)));
  await working.locator(".opx-jt", { hasText: /Checking / }).waitFor({ timeout: 30_000 }).catch(() => {});
  check("…the card says what it is checking, in the tool's own name", /Check(ing|ed) /.test(await words(page, `${ROOT} [data-opx-task]`)), await words(page, `${ROOT} [data-opx-task]`));
  check("…with no count of steps on it, and no button that pretends to stop it", !/\b\d+ (of|out of) \d+\b/.test(await words(page, `${ROOT} [data-opx-task]`)) && (await page.locator(`${ROOT} [data-opx-task] button`).count()) === 0);
  await shot(page, "2-working");
  await fake({ pieceMs: 40 });
  const today = await settled(page, "What needs my attention today");
  check("answered: the card is done and says what was checked", (await today.getAttribute("data-state")) === "done" && /Checked /.test(await today.locator(".opx-jt").innerText()) && /^done$/i.test(await today.locator(".opx-stamp").innerText()), await today.innerText());
  const order = await today.evaluate((el) => [...el.children].map((c) => (c.matches(".opx-bub.mine") ? "mine" : c.matches(".opx-job") ? "card" : c.matches("[data-opx-answer]") ? "answer" : "rest")).join(" "));
  check("…in order: their words, the card, the answer", order.startsWith("mine card answer"), order);
  const firstOpen = today.locator("a[data-opx-open-record]").first();
  check("…it offers to open a real page of JobFlex, in a new tab", /^\/dashboard\//.test((await firstOpen.getAttribute("href")) ?? "") && (await firstOpen.getAttribute("target")) === "_blank", await firstOpen.getAttribute("href"));
  await shot(page, "3-answer");

  // ── a change: read back, waits for a yes, then opens the proposal ──
  await type(page, "Send the Smith proposal");
  const need = page.locator(`${ROOT} [data-opx-need]`).first();
  await need.waitFor({ timeout: 120_000 });
  const needWords = (await newest(page).innerText()).replace(/\s+/g, " ");
  check("a change is not done: it is read back, with Do it, Change and Cancel under it", /Needs your OK/i.test(needWords) && /Smith/.test(needWords) && (await need.locator("[data-opx-do]").count()) === 1 && (await need.locator("[data-opx-change]").count()) === 1 && (await need.locator("[data-opx-cancel]").count()) === 1, needWords);
  await shot(page, "4-needs");
  await page.reload(NAV);
  await need.waitFor({ timeout: 120_000 });
  check("opened again, what waits for their OK is on the screen — and nothing else", (await page.locator(`${ROOT} [data-opx-turn]`).count()) === 1, await words(page, `${ROOT} .opx-body`));
  await need.locator("[data-opx-do]").click();
  await need.waitFor({ state: "detached", timeout: 30_000 });
  const sent = await page.waitForFunction(() => document.querySelector(".jf-opx [data-opx-turn]")?.getAttribute("data-state") === "done", undefined, { timeout: 120_000 }).then(() => newest(page));
  check("Do it: it is done, and the card says so", /^(done|set)$/i.test(await sent.locator(".opx-stamp").innerText()), await sent.innerText());
  const sentOpen = sent.locator("a[data-opx-open-record='proposal']").first();
  check("…it opens the proposal itself", /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentOpen.getAttribute("href")) ?? ""), await sentOpen.getAttribute("href"));
  check("…and offers the step that usually follows", (await sent.locator("[data-opx-next]").count()) >= 1, await sent.innerText());
  await shot(page, "5-sent");

  // ── asked while another is out: it waits its turn, and can be taken out of the line ──
  await fake({ reset: true, pieceMs: 320 });
  await type(page, "How much did we make last month?");
  await page.locator(`${ROOT} [data-opx-turn][data-state='working']`).first().waitFor({ timeout: 30_000 });
  await type(page, "What's on tomorrow?");
  await type(page, "Do we have a client named Smith?");
  check("two asked while one is out wait their turn, in order — nothing is refused", (await page.locator(`${ROOT} [data-opx-turn][data-state='next']`).count()) === 2 && /client named Smith/.test(await newest(page).innerText()), await words(page, `${ROOT} .opx-body`));
  await shot(page, "6-line");
  await newest(page).locator("[data-opx-drop]").click();
  await page.waitForFunction(() => !/client named Smith/.test(document.querySelector(".jf-opx .opx-body")?.textContent ?? ""), undefined, { timeout: 15_000 });
  check("one taken out of the line is gone", true);
  await fake({ pieceMs: 40 });
  await settled(page, "What's on tomorrow");
  const turns = page.locator(`${ROOT} [data-opx-thread='now'] [data-opx-turn]`);
  const money = turns.filter({ hasText: "How much did we make last month" }).first();
  check("the line is served in order, each to its own answer", (await words(page, `${ROOT} .opx-body`)).indexOf("How much did we make") < (await words(page, `${ROOT} .opx-body`)).indexOf("What's on tomorrow") && (await money.getAttribute("data-state")) === "done");
  const moneyOpen = (await money.locator("a[data-opx-open-record]").first().getAttribute("href")) ?? "";
  const tomorrowOpen = (await newest(page).locator("a[data-opx-open-record]").first().getAttribute("href")) ?? "";
  check("a schedule opens the calendar or the job on it; money opens the financials", /^\/dashboard\/(jobs\/|calendar)/.test(tomorrowOpen) && moneyOpen === "/dashboard/financials", { tomorrowOpen, moneyOpen });

  // ── Messages keeps them all; the screen opened again is empty again ──
  await page.locator(`${ROOT} [data-opx-hint='messages']`).click();
  const past = page.locator(`${ROOT} [data-opx-thread='all']`);
  await past.waitFor({ timeout: 15_000 });
  const kept = (await past.innerText()).replace(/\s+/g, " ");
  check("Messages keeps every request: their words, the card and the answer", (await view(page)) === "all" && /What needs my attention today/.test(kept) && /Send the Smith proposal/.test(kept) && /What's on tomorrow/.test(kept) && (await past.locator("[data-opx-task][data-state='done']").count()) >= 3, kept.slice(-300));
  check("…and the one taken out of the line was never asked", !/client named Smith/i.test(kept));
  await shot(page, "7-messages");
  await page.locator(`${ROOT} [data-opx-back]`).click();
  check("…and back leads to the conversation", (await view(page)) === "now");
  await page.reload(NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  check("opened again, the screen is empty again", (await words(page, `${ROOT} .opx-body`)) === "", await words(page, `${ROOT} .opx-body`));

  // ── the menu ──
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const mute = page.locator(`${ROOT} [data-opx-mute]`);
  await mute.waitFor({ timeout: 15_000 });
  const before = await mute.getAttribute("aria-checked");
  await mute.click();
  check("the menu turns spoken answers off and on", (await mute.getAttribute("aria-checked")) !== before);
  await mute.click();
  check("…and says how many requests the plan's cycle has used", /requests (used )?this cycle/.test(await words(page, `${ROOT} [data-opx-sheet='menu']`)), await words(page, `${ROOT} [data-opx-sheet='menu']`));
  await shot(page, "8-menu");
  await page.keyboard.press("Escape");
  await page.locator(`${ROOT} [data-opx-sheet='menu']`).waitFor({ state: "detached", timeout: 10_000 });
  check("Escape closes a sheet", true);

  // ── said to the button ──
  const mic = page.locator(`${ROOT} [data-opx-mic]`);
  await mic.click();
  await page.locator(`${ROOT} [data-opx-note]`).waitFor({ timeout: 10_000 });
  check("a tap sends nothing: it says how the button works", /Hold the button/.test(await words(page, `${ROOT} [data-opx-note]`)) && (await page.locator(`${ROOT} [data-opx-turn]`).count()) === 0, await words(page, `${ROOT} [data-opx-note]`));
  if (WAV) {
    // Held: the ears are on for as long as it is, a small message fills with the words; let go, and it is sent.
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    const at = await mic.boundingBox();
    if (!at) throw new Error("the button has no place on the page");
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.locator(`${ROOT}[data-opx-held]`).waitFor({ timeout: 30_000 });
    const hearing = page.locator(`${ROOT} [data-opx-hearing]`);
    await hearing.waitFor({ timeout: 15_000 });
    check("the button held: a small message listens — Let go to send, with Cancel and Send beside it", /Let go to send/i.test(await words(page, `${ROOT} [data-opx-deck]`)) && (await page.locator(`${ROOT} [data-opx-hint='cancel']`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-hint='send']`).count()) === 1, await words(page, `${ROOT} [data-opx-deck]`));
    await page.waitForFunction(() => /proposals/.test(document.querySelector(".jf-opx [data-opx-hearing]")?.textContent ?? ""), undefined, { timeout: 8_000 }).catch(() => {});
    check("…and it fills with the words while the button is still held", /proposals/.test(await words(page, `${ROOT} [data-opx-hearing]`)) && (await page.locator(`${ROOT}[data-opx-held]`).count()) === 1, await words(page, `${ROOT} [data-opx-hearing]`));
    await shot(page, "9-held");
    await page.mouse.up();
    const held = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("let go: what was said is a request like a typed one, answered", held !== null && (await held.getAttribute("data-state")) === "done" && (await hearing.count()) === 0, await words(page, `${ROOT} .opx-body`));
    check("…once", (await page.locator(`${ROOT} [data-opx-turn]`).count()) === 1, await words(page, `${ROOT} .opx-body`));
    await shot(page, "10-spoken");
  } else console.log("skip talk (no QA_VOICE_WAV)");

  // ── on a phone the AI Operator IS this screen, for those who have it (owner, 2026-12-03: "mobile still same
  //    interface on ai operator") ──
  await page.goto(`${BASE}/mobile-assistant-v1`, NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  check("the handheld page sends them on to the new screen", new URL(page.url()).pathname === "/operator" && (await page.locator(".jf-operator").count()) === 0, page.url());
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const classic = page.locator(`${ROOT} [data-opx-classic]`);
  await classic.waitFor({ timeout: 15_000 });
  check("its menu leads back to the Operator before, by name", (await classic.getAttribute("href")) === "/mobile-assistant-v1?classic=1", await classic.getAttribute("href"));
  await shot(page, "11-menu-classic");
  await classic.click();
  await page.locator(".jf-operator.is-page").waitFor({ timeout: 120_000 });
  check("…which opens as it was, and stays", new URL(page.url()).pathname === "/mobile-assistant-v1" && (await page.locator(ROOT).count()) === 0, page.url());

  await page.goto(`${BASE}/mobile-proposals-v2`, NAV);
  const dial = page.locator(".jf-opfab");
  await dial.waitFor({ timeout: 120_000 });
  await page.locator("button[aria-label='Open navigation']").click();
  const row = page.locator("a[aria-label^='AI Operator']").first();
  await row.waitFor({ timeout: 15_000 });
  check("the phone menu's AI Operator row goes to the new screen", (await row.getAttribute("href")) === "/operator", await row.getAttribute("href"));
  await shot(page, "12-phone-menu");
  await page.locator("button[aria-label='Close navigation']").first().click();
  await page.waitForTimeout(500);
  // Held, as for the sheet before it: for them there is no sheet, the finger up goes to the new screen — at rest.
  const dialAt = await dial.boundingBox();
  if (!dialAt) throw new Error("the dial button has no place on the page");
  await page.mouse.move(dialAt.x + dialAt.width / 2, dialAt.y + dialAt.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  const sheetOver = await page.locator(".jf-operator.is-overlay").count();
  await page.mouse.up();
  await mic.waitFor({ timeout: 120_000 });
  const phase = (await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "";
  check("the dial button, tapped or held: the new screen, at rest — never the sheet before it", new URL(page.url()).pathname === "/operator" && sheetOver === 0 && phase === "off", { url: page.url(), sheetOver, phase });

  // ── on a desk: the same phone-sized column, framed ──
  const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const wide = watch(await desk.newPage());
  await wide.goto(`${BASE}/operator`, NAV);
  await wide.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await wide.waitForTimeout(1200);
  const box = await wide.locator(`${ROOT} .opx-phone`).boundingBox();
  check("on a desk it is the same column, in the middle", box !== null && Math.round(box.width) === 440 && Math.abs(box.x + box.width / 2 - 720) < 2, box);
  if (SHOTS) await wide.screenshot({ path: path.join(SHOTS, "13-desk.png") });
  await desk.close();

  // ── the crew never sees it ──
  const w = await signInRole(browser, "worker");
  if (w.ok) {
    const crew = await browser.newContext({ storageState: authFile("worker"), viewport: { width: 390, height: 844 } });
    const cp = await crew.newPage();
    await cp.goto(`${BASE}/operator`, NAV);
    await cp.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
    check("gate: the crew is sent away, never shown the Operator's screen", (await cp.locator(ROOT).count()) === 0 && !/\/operator$/.test(new URL(cp.url()).pathname), cp.url());
    await crew.close();
  } else console.log(`skip crew gate (${w.note})`);

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
