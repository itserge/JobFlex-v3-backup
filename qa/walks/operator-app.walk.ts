// WALK — the Operator's own screen, /operator (2026-12-03). The owner, with two demos of the screen that is to be the
// App Store app: "we need to start implementing this interface. For admin for now, for tests … listen to all commands
// like current AI operator … when the results coming back it should show as well, and offer to open it, actual
// proposal or deck or anything."
//
// On a phone-sized screen, signed in as a platform admin: the board opens with the conversation as cards; a look-up
// typed in becomes a working card that says what it is checking, then a result that opens the real page and offers
// the next step; a change is read back and waits under "Needs your OK" — Do it sends it, and the card opens the
// proposal; a request asked while another is out waits as "Next" (and can be taken out of the line, never asked);
// a result that lands while another page is open says so; Results filters by kind; the bell lists the activity. A
// sentence said to the orb is a request like a typed one, and its answer is spoken. Signed out, the page is the
// sign-in; the crew never sees it. On a phone it is their AI Operator: the handheld page sends them on, the phone
// menu's row and the dial button come here (listening, from the dial), and the menu leads back to the one before.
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
const card = (page: Page, asked: string) => page.locator(`${ROOT} .opx-card`, { has: page.locator("h3", { hasText: asked }) }).first();
const words = async (page: Page, sel: string) => (await page.locator(sel).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();

/** One request typed into the sheet the keyboard button opens. */
async function type(page: Page, text: string) {
  await page.locator(`${ROOT} [data-opx-open='type']`).click();
  const box = page.locator(`${ROOT} [data-opx-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.fill(text);
  await page.locator(`${ROOT} [data-opx-send]`).click();
  await page.locator(`${ROOT} [data-opx-sheet='type']`).waitFor({ state: "detached", timeout: 15_000 });
}
/** …and waited for: its card is no longer working. */
async function settled(page: Page, asked: string, timeout = 120_000) {
  const c = card(page, asked);
  await c.waitFor({ timeout });
  await page.waitForFunction(
    (t) => {
      const cards = [...document.querySelectorAll(".jf-opx .opx-card")].filter((el) => (el.querySelector("h3")?.textContent ?? "").includes(t));
      return cards.length > 0 && cards.every((el) => !["working", "next"].includes(el.getAttribute("data-state") ?? ""));
    },
    asked,
    { timeout },
  );
  return c;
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
  await page.locator(`${ROOT} [data-opx-orb]`).waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => !/Reading/.test(document.querySelector(".jf-opx [data-opx-count]")?.textContent ?? "Reading"), undefined, { timeout: 60_000 });

  // ── the board as it opens ──
  check("the screen opens: the orb, the dock and three pages", (await page.locator(`${ROOT} [data-opx-mic]`).count()) === 1 && (await page.locator(`${ROOT} .opx-tabs button`).count()) === 3 && /Your business, in motion\./.test(await words(page, `${ROOT} .opx-head`)));
  check("…it says it is ready", /Ready/.test(await words(page, `${ROOT} [data-opx-status]`)), await words(page, `${ROOT} [data-opx-status]`));
  check("…and there is something to try", (await page.locator(`${ROOT} [data-opx-section='try'] button`).count()) >= 3);
  const fits = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, v: window.innerWidth }));
  check("a phone's width: nothing scrolls sideways", fits.w <= fits.v, fits);
  await shot(page, "1-home");

  // ── a look-up: a working card, then a result that opens the real page ──
  await fake({ pieceMs: 220 });
  await type(page, "What needs my attention today?");
  const working = card(page, "What needs my attention today");
  await working.waitFor({ timeout: 60_000 });
  await page.locator(`${ROOT} .opx-card[data-state='working']`).first().waitFor({ timeout: 30_000 });
  check("asked: a working card at once, under Working now", (await page.locator(`${ROOT} [data-opx-section='working'] .opx-card[data-state='working']`).count()) === 1);
  check("…the status and the dock say a request is in progress", /Working/.test(await words(page, `${ROOT} [data-opx-status]`)) && /1 request in progress/.test(await words(page, `${ROOT} [data-opx-dock]`)), await words(page, `${ROOT} [data-opx-dock]`));
  await page.locator(`${ROOT} .opx-card[data-state='working'] .opx-line.live`, { hasText: /Check(ing|ed) · / }).waitFor({ timeout: 30_000 }).catch(() => {});
  check("…and it says what it is checking, in the tool's own name", /Check(ing|ed) · /.test(await words(page, `${ROOT} .opx-card[data-state='working'] .opx-line.live`)), await words(page, `${ROOT} .opx-card[data-state='working']`));
  await shot(page, "2-working");
  await fake({ pieceMs: 40 });
  const today = await settled(page, "What needs my attention today");
  check("answered: the card is done, with the answer's first line and how long it took", (await today.getAttribute("data-state")) === "done" && (await today.locator(".opx-line").innerText()).trim().length > 10 && /took \d/.test(await today.locator(".opx-meta").innerText()), await today.innerText());
  const firstOpen = today.locator("a[data-opx-open-record]").first();
  check("…it offers to open a real page of JobFlex, in a new tab", /^\/dashboard\//.test((await firstOpen.getAttribute("href")) ?? "") && (await firstOpen.getAttribute("target")) === "_blank", await firstOpen.getAttribute("href"));
  check("…under Coming back to you, with nothing left working", (await page.locator(`${ROOT} [data-opx-section='back'] .opx-card[data-state='done']`).count()) >= 1 && (await page.locator(`${ROOT} [data-opx-section='working']`).count()) === 0);
  await shot(page, "3-answer");

  // …the whole answer, what was done for it, and everything it names
  await today.locator("h3 button").click();
  const detail = page.locator(`${ROOT} [data-opx-sheet='detail']`);
  await detail.waitFor({ timeout: 15_000 });
  const detailWords = (await detail.innerText()).replace(/\s+/g, " ");
  check("the card opens to the whole answer, their own words and what was looked up", /You asked/i.test(detailWords) && /What needs my attention today/.test(detailWords) && /The answer/i.test(detailWords) && /What I did/i.test(detailWords) && /Today/.test(detailWords), detailWords.slice(0, 400));
  await shot(page, "4-detail");
  await detail.locator("[data-opx-close]").click();
  await detail.waitFor({ state: "detached" });

  // ── a change: read back, waits for a yes, then opens the proposal ──
  await type(page, "Send the Smith proposal");
  const need = page.locator(`${ROOT} [data-opx-section='needs'] [data-opx-need]`).first();
  await need.waitFor({ timeout: 120_000 });
  const needWords = (await need.innerText()).replace(/\s+/g, " ");
  check("a change is not done: it is read back under Needs your OK, with Do it and Cancel", /Needs your decision/.test(needWords) && /Smith/.test(needWords) && (await need.locator("[data-opx-do]").count()) === 1 && (await need.locator("[data-opx-cancel]").count()) === 1 && !/Tap Do it/.test(needWords), needWords.slice(0, 300));
  check("…the count line, the status and the page's badge all say one needs you", /1 needs you/.test(await words(page, `${ROOT} [data-opx-count]`)) && /Needs you/.test(await words(page, `${ROOT} [data-opx-status]`)) && /1/.test(await words(page, `${ROOT} [data-opx-tabbtn='needs'] i`)), await words(page, `${ROOT} [data-opx-count]`));
  await need.scrollIntoViewIfNeeded();
  await shot(page, "5-needs");
  await page.locator(`${ROOT} [data-opx-tabbtn='needs']`).click();
  check("the Needs you page shows the same one, in full", /One decision away\./.test(await words(page, `${ROOT} .opx-head`)) && (await page.locator(`${ROOT} [data-opx-need]`).count()) === 1);
  await shot(page, "6-needs-page");
  await page.locator(`${ROOT} [data-opx-need] [data-opx-do]`).click();
  // The card stays, its buttons at rest, until the answer is back — then it is no longer something that waits.
  await page.locator(`${ROOT} [data-opx-need]`).waitFor({ state: "detached", timeout: 120_000 });
  check("Do it: nothing waits any more, and it is among what was taken care of", /Nothing waits for you\./.test(await words(page, `${ROOT} .opx-head`)) && /Send the Smith proposal/.test(await words(page, `${ROOT} [data-opx-section='taken']`)), await words(page, `${ROOT} .opx-scroll`));
  await page.locator(`${ROOT} [data-opx-tabbtn='voice']`).click();
  const sent = await settled(page, "Send the Smith proposal");
  const sentOpen = sent.locator("a[data-opx-open-record='proposal']").first();
  check("…the card is done and opens the proposal itself", (await sent.getAttribute("data-state")) === "done" && /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentOpen.getAttribute("href")) ?? ""), await sent.innerText());
  check("…and offers the step that usually follows", (await sent.locator("[data-opx-next]").count()) >= 1, await sent.innerText());
  await sent.scrollIntoViewIfNeeded();
  await shot(page, "7-sent");

  // ── asked while another is out: it waits its turn, and can be taken out of the line ──
  await fake({ reset: true, pieceMs: 320 });
  await type(page, "How much did we make last month?");
  await page.locator(`${ROOT} .opx-card[data-state='working']`).first().waitFor({ timeout: 30_000 });
  await type(page, "What's on tomorrow?");
  await type(page, "Do we have a client named Smith?");
  await page.locator(`${ROOT} .opx-card[data-state='next']`).nth(1).waitFor({ timeout: 15_000 });
  check("two asked while one is out wait as Next, in order — nothing is refused", (await page.locator(`${ROOT} .opx-card[data-state='next']`).count()) === 2 && (await page.locator(`${ROOT} .opx-card[data-state='working']`).count()) === 1 && /3 working/.test(await words(page, `${ROOT} [data-opx-count]`)) && /3 requests in progress/.test(await words(page, `${ROOT} [data-opx-dock]`)), await words(page, `${ROOT} [data-opx-count]`));
  await shot(page, "8-line");
  await card(page, "Do we have a client named Smith").locator(".opx-x").click();
  check("one taken out of the line is gone", (await card(page, "Do we have a client named Smith").count()) === 0 && (await page.locator(`${ROOT} .opx-card[data-state='next']`).count()) === 1);
  await fake({ pieceMs: 40 });
  await settled(page, "How much did we make last month");
  const tomorrow = await settled(page, "What's on tomorrow");
  check("the line is served in order, each to its own answer", (await card(page, "How much did we make last month").getAttribute("data-state")) === "done" && (await tomorrow.getAttribute("data-state")) === "done");
  // Had it been asked, the conversation would hold it: it is on no card and nowhere in the activity.
  await page.locator(`${ROOT} [data-opx-open='activity']`).click();
  const afterLine = (await page.locator(`${ROOT} [data-opx-sheet='activity']`).innerText()).replace(/\s+/g, " ");
  check("…and the one taken out was never asked", !/client named Smith/i.test(afterLine) && /What's on tomorrow/.test(afterLine), afterLine.slice(0, 300));
  await page.locator(`${ROOT} [data-opx-sheet='activity'] [data-opx-close]`).click();
  await page.locator(`${ROOT} [data-opx-sheet='activity']`).waitFor({ state: "detached", timeout: 10_000 });
  const moneyOpen = (await card(page, "How much did we make last month").locator("a[data-opx-open-record]").first().getAttribute("href")) ?? "";
  const tomorrowOpen = (await tomorrow.locator("a[data-opx-open-record]").first().getAttribute("href")) ?? "";
  check("a schedule opens the calendar or the job on it; money opens the financials", /^\/dashboard\/(jobs\/|calendar)/.test(tomorrowOpen) && moneyOpen === "/dashboard/financials", { tomorrowOpen, moneyOpen });

  // ── a result that lands while another page is open says so ──
  await fake({ pieceMs: 260 });
  await type(page, "What needs my attention today?");
  await page.locator(`${ROOT} [data-opx-tabbtn='results']`).click();
  const toast = page.locator(`${ROOT} [data-opx-toast]`);
  await toast.waitFor({ timeout: 120_000 });
  check("on another page, a result that arrives says so and offers to open it", /New result from your operator/.test(await toast.innerText()) && /Open/.test(await toast.innerText()), await toast.innerText());
  check("…and it is about the request just answered, never an older one", /What needs my attention today/.test(await toast.innerText()) && (await page.locator(`${ROOT} .opx-card[data-state='working']`).count()) === 0 && !/in progress/.test(await words(page, `${ROOT} [data-opx-dock]`)), `${await toast.innerText()} | ${await words(page, `${ROOT} [data-opx-dock]`)}`);
  await shot(page, "9-arrived");
  await toast.click();
  await page.locator(`${ROOT} [data-opx-sheet='detail']`).waitFor({ timeout: 15_000 });
  check("…and the note opens that result", /The answer/i.test(await words(page, `${ROOT} [data-opx-sheet='detail']`)));
  await page.locator(`${ROOT} [data-opx-sheet='detail'] [data-opx-close]`).click();
  await fake({ pieceMs: 40 });

  // ── Results, by kind ──
  const all = await page.locator(`${ROOT} [data-opx-section='results'] .opx-card`).count();
  const filters = page.locator(`${ROOT} .opx-filters button`);
  check("Results keeps everything that came back, with a filter for each kind there is", all >= 4 && (await filters.count()) >= 3 && /Fresh from your operator\./.test(await words(page, `${ROOT} .opx-head`)), { all, filters: await filters.allInnerTexts() });
  await shot(page, "10-results");
  await filters.filter({ hasText: "Money" }).first().click();
  const money = await page.locator(`${ROOT} [data-opx-section='results'] .opx-card`).count();
  check("…a filter shows only its kind", money >= 1 && money < all && (await page.locator(`${ROOT} [data-opx-section='results'] .opx-card:not([data-kind='money'])`).count()) === 0, { money, all });
  await filters.filter({ hasText: "All results" }).first().click();

  // ── the bell and the menu ──
  await page.locator(`${ROOT} [data-opx-open='activity']`).click();
  const activity = page.locator(`${ROOT} [data-opx-sheet='activity']`);
  await activity.waitFor({ timeout: 15_000 });
  check("the bell lists everything asked and done, newest first, with what was looked up", (await activity.locator("li").count()) >= 4 && /What needs my attention today/.test(await activity.locator("li").first().innerText()) && /Today/.test(await activity.innerText()), (await activity.innerText()).slice(0, 300));
  await shot(page, "11-activity");
  await activity.locator("[data-opx-close]").click();
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const mute = page.locator(`${ROOT} [data-opx-mute]`);
  await mute.waitFor({ timeout: 15_000 });
  const before = await mute.getAttribute("aria-pressed");
  await mute.click();
  check("the menu turns spoken answers off and on", (await mute.getAttribute("aria-pressed")) !== before);
  await mute.click();
  check("…and says how many requests the plan's cycle has used", /requests (used )?this cycle/.test(await words(page, `${ROOT} [data-opx-sheet='menu']`)), await words(page, `${ROOT} [data-opx-sheet='menu']`));
  await page.keyboard.press("Escape");
  await page.locator(`${ROOT} [data-opx-sheet='menu']`).waitFor({ state: "detached", timeout: 10_000 });
  check("Escape closes a sheet", true);

  // ── said to the orb ──
  if (WAV) {
    await page.locator(`${ROOT} [data-opx-tabbtn='voice']`).click();
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    await page.locator(`${ROOT} [data-opx-orb]`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "off") !== "off", undefined, { timeout: 30_000 });
    // (a short sentence is heard at once: by now it may be written down already, or being answered)
    check("a tap on the orb: the conversation is on, and the status says where it is", /Listening|Hearing|Connecting|Writing|Working|Speaking/.test(await words(page, `${ROOT} [data-opx-status]`)) && (await page.locator(`${ROOT} [data-opx-orb]`).getAttribute("aria-pressed")) === "true", await words(page, `${ROOT} [data-opx-status]`));
    await shot(page, "12-listening");
    const spoken = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("what was said is a request like a typed one: its own card, answered", spoken !== null && (await spoken.getAttribute("data-state")) === "done", await words(page, `${ROOT} .opx-scroll`));
    const said = (await fake()).chats.length;
    check("…and the model was asked for it", said >= 1, said);
    await shot(page, "13-spoken");
    await page.locator(`${ROOT} [data-opx-mic]`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "") === "off", undefined, { timeout: 30_000 });
    check("a tap again ends the conversation", (await page.locator(`${ROOT} [data-opx-orb]`).getAttribute("aria-pressed")) === "false");
  } else console.log("skip talk (no QA_VOICE_WAV)");

  // ── on a phone the AI Operator IS this screen, for those who have it (owner, 2026-12-03: "mobile still same
  //    interface on ai operator") ──
  await page.goto(`${BASE}/mobile-assistant-v1`, NAV);
  await page.locator(`${ROOT} [data-opx-orb]`).waitFor({ timeout: 120_000 });
  check("the handheld page sends them on to the new screen", new URL(page.url()).pathname === "/operator" && (await page.locator(".jf-operator").count()) === 0, page.url());
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const classic = page.locator(`${ROOT} [data-opx-classic]`);
  await classic.waitFor({ timeout: 15_000 });
  check("its menu leads back to the Operator before, by name", (await classic.getAttribute("href")) === "/mobile-assistant-v1?classic=1", await classic.getAttribute("href"));
  await shot(page, "15-menu-classic");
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
  await shot(page, "16-phone-menu");
  await page.locator("button[aria-label='Close navigation']").first().click();
  await page.waitForTimeout(500);
  if (WAV) {
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    const at = await dial.boundingBox();
    if (!at) throw new Error("the dial button has no place on the page");
    // Held, as for the sheet before it: for them there is no sheet, the finger up goes to the new screen.
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(650);
    const sheetOver = await page.locator(".jf-operator.is-overlay").count();
    await page.mouse.up();
    await page.locator(`${ROOT} [data-opx-orb]`).waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "off") !== "off", undefined, { timeout: 30_000 }).catch(() => {});
    const phase = (await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "off";
    check("the dial button, tapped or held: the new screen, listening — never the sheet before it", new URL(page.url()).pathname === "/operator" && sheetOver === 0 && phase !== "off", { url: page.url(), sheetOver, phase });
    await page.waitForFunction(() => window.location.search === "", undefined, { timeout: 15_000 }).catch(() => {});
    check("…and the address is the screen's own again, so a refresh does not start the microphone", new URL(page.url()).search === "", page.url());
    await shot(page, "17-from-dial");
    await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    if (((await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "off") !== "off") await page.locator(`${ROOT} [data-opx-mic]`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "") === "off", undefined, { timeout: 30_000 }).catch(() => {});
    check("…ended like any other conversation", ((await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "") === "off");
  } else console.log("skip the dial's talk (no QA_VOICE_WAV)");

  // ── on a desk: the same phone-sized column, framed ──
  const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const wide = watch(await desk.newPage());
  await wide.goto(`${BASE}/operator`, NAV);
  await wide.locator(`${ROOT} [data-opx-orb]`).waitFor({ timeout: 120_000 });
  await wide.waitForTimeout(1200);
  const box = await wide.locator(`${ROOT} .opx-phone`).boundingBox();
  check("on a desk it is the same column, in the middle", box !== null && Math.round(box.width) === 440 && Math.abs(box.x + box.width / 2 - 720) < 2, box);
  if (SHOTS) await wide.screenshot({ path: path.join(SHOTS, "14-desk.png") });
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
