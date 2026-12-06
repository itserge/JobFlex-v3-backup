// WALK — the Operator's own screen, /operator (2026-12-03; the Stage screen, 2026-12-06). The owner, with two demos
// of the screen that is to be the App Store app: "we need to start implementing this interface. For admin for now,
// for tests … listen to all commands like current AI operator … when the results coming back it should show as well,
// and offer to open it, actual proposal or deck or anything." — and, of the design it now wears: the two-stage
// messages with a card per request ("it has the status on it, it has the icon on it, and it shows if it's been done
// or not"), no step count, and the prompts gone the moment the button is held.
//
// On a phone-sized screen, signed in as a platform admin: the screen opens on "Just say the word." with the button
// and three counts; a look-up typed in is followed on the stage — their words, a working card that says what it is
// checking, then the answer, what to open and the next step; Messages keeps every request with its card; a change is
// read back and waits under "Needs you" — Do it sends it, and the card opens the proposal; a request asked while
// another is out waits as "Next" (and can be taken out of the line, never asked); a result that lands while they look
// at something else says so; the menu turns the voice off and on. The button held hears for as long as it is held
// (the prompts leave, the live words come in) and what was said is a request like a typed one; a tap is a live
// conversation. Signed out, the page is the sign-in; the crew never sees it. On a phone it is their AI Operator: the
// handheld page sends them on, the phone menu's row and the dial button come here (listening, from the dial), and the
// menu leads back to the one before.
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
const count = async (page: Page, seg: "needs" | "working" | "done") => Number((await words(page, `${ROOT} [data-opx-seg='${seg}'] b`)) || "-1");
/** The request the stage shows: its card, under their own words. */
const staged = (page: Page) => page.locator(`${ROOT} .opx-body [data-opx-task]`).first();
const home = async (page: Page) => {
  const back = page.locator(`${ROOT} [data-opx-home]`);
  if (await back.count()) await back.click();
  await page.locator(`${ROOT}[data-opx-view='home']`).waitFor({ timeout: 15_000 });
};

/** One request typed into the sheet the Type button opens. */
async function type(page: Page, text: string) {
  await page.locator(`${ROOT} [data-opx-hint='type']`).click();
  const box = page.locator(`${ROOT} [data-opx-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.fill(text);
  await page.locator(`${ROOT} [data-opx-send]`).click();
  await page.locator(`${ROOT} [data-opx-sheet='type']`).waitFor({ state: "detached", timeout: 15_000 });
}
/** …and waited for: the stage follows it, and its card is no longer working. */
async function settled(page: Page, asked: string, timeout = 120_000) {
  await page.waitForFunction(
    (t) => {
      const root = document.querySelector(".jf-opx");
      const at = root?.getAttribute("data-opx-view") ?? "";
      if (at === "home" || at === "thread") return false;
      const mine = root?.querySelector(".opx-body .opx-bub.mine")?.textContent ?? "";
      const state = root?.querySelector(".opx-body [data-opx-task]")?.getAttribute("data-state") ?? "";
      return mine.includes(t) && !["working", "next"].includes(state);
    },
    asked,
    { timeout },
  );
  return staged(page);
}
/** A request opened from Messages: its card there leads to its own page of the stage. */
async function fromMessages(page: Page, asked: string) {
  if ((await view(page)) !== "thread") await page.locator(`${ROOT} [data-opx-open='thread']`).click();
  await page.locator(`${ROOT} [data-opx-thread]`).waitFor({ timeout: 15_000 });
  await page.locator(`${ROOT} .opx-msg`, { has: page.locator(".opx-bub.mine", { hasText: asked }) }).last().locator("[data-opx-go]").click();
  await page.waitForFunction((t) => (document.querySelector(".jf-opx .opx-body .opx-bub.mine")?.textContent ?? "").includes(t) && document.querySelector(".jf-opx")?.getAttribute("data-opx-view") !== "thread", asked, { timeout: 15_000 });
  return staged(page);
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
  await page.waitForFunction(() => !/Reading/.test(document.querySelector(".jf-opx [data-opx-status]")?.textContent ?? "Reading"), undefined, { timeout: 60_000 });

  // ── the screen as it opens ──
  check("the screen opens: the button, three counts and the word to say", (await page.locator(`${ROOT} [data-opx-mic]`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-seg]`).count()) === 3 && /Just say the word\./i.test(await words(page, `${ROOT} .opx-big`)) && /Hold to talk/i.test(await words(page, `${ROOT} [data-opx-deck]`)), await words(page, `${ROOT} [data-opx-deck]`));
  check("…it says it is ready", /Ready/.test(await words(page, `${ROOT} [data-opx-status]`)), await words(page, `${ROOT} [data-opx-status]`));
  check("…and there is something to say", (await page.locator(`${ROOT} [data-opx-section='try'] button`).count()) >= 3);
  const fits = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, v: window.innerWidth }));
  check("a phone's width: nothing scrolls sideways", fits.w <= fits.v, fits);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".jf-opx button, .jf-opx a")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44))
      .map(({ el, r }) => `${(el.getAttribute("aria-label") || el.innerText).slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  check("…and everything a finger taps is at least 44 px", small.length === 0, small);
  await shot(page, "1-home");

  // ── a look-up: followed on the stage — a working card, then the answer and the real page ──
  await fake({ pieceMs: 220 });
  await type(page, "What needs my attention today?");
  await page.locator(`${ROOT} .opx-body [data-opx-task][data-state='working']`).first().waitFor({ timeout: 60_000 });
  check("asked: the stage goes to it at once — their words, and a working card under them", (await view(page)) === "working" && /What needs my attention today/.test(await words(page, `${ROOT} .opx-body .opx-bub.mine`)) && /Working/i.test(await words(page, `${ROOT} .opx-body [data-opx-task] .opx-stamp`)));
  check("…the status and the count say a request is being worked on", /Working on 1 request/.test(await words(page, `${ROOT} [data-opx-status]`)) && (await count(page, "working")) === 1 && (await page.locator(`${ROOT} [data-opx-seg='working']`).getAttribute("aria-pressed")) === "true", await words(page, `${ROOT} [data-opx-status]`));
  await page.locator(`${ROOT} .opx-body [data-opx-task][data-state='working'] .opx-jt`, { hasText: /Checking / }).waitFor({ timeout: 30_000 }).catch(() => {});
  check("…and the card says what it is checking, in the tool's own name", /Check(ing|ed) /.test(await words(page, `${ROOT} .opx-body [data-opx-task][data-state='working']`)), await words(page, `${ROOT} .opx-body [data-opx-task]`));
  check("…with no count of steps on it, and no button that pretends to stop it", !/\b\d+ (of|out of) \d+\b/.test(await words(page, `${ROOT} .opx-body [data-opx-task]`)) && (await page.locator(`${ROOT} .opx-body [data-opx-task] button`).count()) === 0);
  await shot(page, "2-working");
  await fake({ pieceMs: 40 });
  const today = await settled(page, "What needs my attention today");
  check("answered: the card is done, says what was checked and how long it took", (await today.getAttribute("data-state")) === "done" && /Checked /.test(await today.locator(".opx-jt").innerText()) && /Took \d/.test(await today.innerText()), await today.innerText());
  check("…the answer is under it, whole", (await words(page, `${ROOT} [data-opx-answer]`)).length > 10, await words(page, `${ROOT} [data-opx-answer]`));
  const firstOpen = page.locator(`${ROOT} .opx-body a[data-opx-open-record]`).first();
  check("…it offers to open a real page of JobFlex, in a new tab", /^\/dashboard\//.test((await firstOpen.getAttribute("href")) ?? "") && (await firstOpen.getAttribute("target")) === "_blank", await firstOpen.getAttribute("href"));
  check("…and it is under Done today, with nothing left working", (await view(page)) === "done" && (await count(page, "done")) >= 1 && (await count(page, "working")) === 0);
  await shot(page, "3-answer");

  // …home keeps the newest as a card, and Messages keeps them all
  await home(page);
  const front = page.locator(`${ROOT} [data-opx-section='today'] [data-opx-task]`);
  check("home shows the newest request as a card: what it is, where it stands, and the way in", (await front.count()) === 1 && (await front.getAttribute("data-state")) === "done" && /Open it/.test(await front.innerText()), await front.innerText());
  await page.locator(`${ROOT} [data-opx-all]`).click();
  const thread = page.locator(`${ROOT} [data-opx-thread]`);
  await thread.waitFor({ timeout: 15_000 });
  const lastMsg = thread.locator(".opx-msg").last();
  check("Messages keeps every request: their words, its card, and the first line of the answer", /What needs my attention today/.test(await lastMsg.locator(".opx-bub.mine").innerText()) && (await lastMsg.locator("[data-opx-task][data-state='done']").count()) === 1 && (await lastMsg.locator(".opx-bub.theirs").innerText()).trim().length > 10, await lastMsg.innerText());
  await shot(page, "4-messages");
  await fromMessages(page, "What needs my attention today");
  check("…and a card there opens that request, whole", (await words(page, `${ROOT} [data-opx-answer]`)).length > 10 && ["done", "one"].includes(await view(page)), await view(page));
  await home(page);

  // ── a change: read back, waits for a yes, then opens the proposal ──
  await type(page, "Send the Smith proposal");
  const need = page.locator(`${ROOT} [data-opx-need]`).first();
  await need.waitFor({ timeout: 120_000 });
  const needCard = staged(page);
  const needWords = (await needCard.innerText()).replace(/\s+/g, " ");
  check("a change is not done: it is read back under Needs you, with Do it, Change and Cancel", (await view(page)) === "needs" && /Needs your OK/i.test(needWords) && /Smith/.test(needWords) && (await need.locator("[data-opx-do]").count()) === 1 && (await need.locator("[data-opx-change]").count()) === 1 && (await need.locator("[data-opx-cancel]").count()) === 1, needWords);
  check("…the status and the count both say one needs you", /1 needs your OK/.test(await words(page, `${ROOT} [data-opx-status]`)) && (await count(page, "needs")) === 1 && (await page.locator(`${ROOT} [data-opx-seg='needs'] b[data-hot]`).count()) === 1, await words(page, `${ROOT} [data-opx-status]`));
  await shot(page, "5-needs");
  await home(page);
  const waits = page.locator(`${ROOT} [data-opx-section='today'] [data-opx-task][data-state='needs']`);
  check("home shows the one that waits, with Review", (await waits.count()) === 1 && /Review/.test(await waits.innerText()), await words(page, `${ROOT} [data-opx-section='today']`));
  await shot(page, "6-needs-home");
  await waits.locator("[data-opx-go]").click();
  await need.waitFor({ timeout: 15_000 });
  await need.locator("[data-opx-do]").click();
  // The card stays, its buttons at rest, until the answer is back — then it is no longer something that waits.
  await need.waitFor({ state: "detached", timeout: 120_000 });
  const sent = await settled(page, "Send the Smith proposal");
  check("Do it: nothing waits any more, and the stage stays on that request", (await count(page, "needs")) === 0 && (await sent.getAttribute("data-state")) === "done", await sent.innerText());
  const sentOpen = page.locator(`${ROOT} .opx-body a[data-opx-open-record='proposal']`).first();
  check("…it opens the proposal itself", /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentOpen.getAttribute("href")) ?? ""), await sentOpen.getAttribute("href"));
  check("…and offers the step that usually follows", (await page.locator(`${ROOT} .opx-body [data-opx-next]`).count()) >= 1, await words(page, `${ROOT} .opx-body`));
  await shot(page, "7-sent");

  // ── asked while another is out: it waits its turn, and can be taken out of the line ──
  await fake({ reset: true, pieceMs: 320 });
  await type(page, "How much did we make last month?");
  await page.locator(`${ROOT} .opx-body [data-opx-task][data-state='working']`).first().waitFor({ timeout: 30_000 });
  await type(page, "What's on tomorrow?");
  await type(page, "Do we have a client named Smith?");
  await page.waitForFunction(() => /3 of 3/.test(document.querySelector(".jf-opx [data-opx-pager]")?.textContent ?? ""), undefined, { timeout: 15_000 });
  check("two asked while one is out wait as Next, in order — nothing is refused", (await count(page, "working")) === 3 && /Working on 3 requests/.test(await words(page, `${ROOT} [data-opx-status]`)) && (await staged(page).getAttribute("data-state")) === "next" && /client named Smith/.test(await words(page, `${ROOT} .opx-body .opx-bub.mine`)), await words(page, `${ROOT} [data-opx-pager]`));
  await shot(page, "8-line");
  await page.locator(`${ROOT} .opx-body [data-opx-drop]`).click();
  await page.waitForFunction(() => (document.querySelector(".jf-opx [data-opx-seg='working'] b")?.textContent ?? "") === "2", undefined, { timeout: 15_000 });
  check("one taken out of the line is gone", !/client named Smith/.test(await words(page, `${ROOT} .opx-body`)) && (await count(page, "working")) === 2);
  await fake({ pieceMs: 40 });
  await page.waitForFunction(() => (document.querySelector(".jf-opx [data-opx-seg='working'] b")?.textContent ?? "") === "0", undefined, { timeout: 120_000 });
  await home(page);
  await page.locator(`${ROOT} [data-opx-open='thread']`).click();
  await thread.waitFor({ timeout: 15_000 });
  const afterLine = (await thread.innerText()).replace(/\s+/g, " ");
  check("the line is served in order, each to its own answer", afterLine.indexOf("How much did we make last month") >= 0 && afterLine.indexOf("How much did we make last month") < afterLine.indexOf("What's on tomorrow") && (await thread.locator("[data-opx-task][data-state='working'], [data-opx-task][data-state='next']").count()) === 0, afterLine.slice(-300));
  // Had it been asked, the conversation would hold it: it is nowhere in the messages.
  check("…and the one taken out was never asked", !/client named Smith/i.test(afterLine));
  const moneyOpen = (await (await fromMessages(page, "How much did we make last month")).page().locator(`${ROOT} .opx-body a[data-opx-open-record]`).first().getAttribute("href")) ?? "";
  const tomorrowOpen = (await (await fromMessages(page, "What's on tomorrow")).page().locator(`${ROOT} .opx-body a[data-opx-open-record]`).first().getAttribute("href")) ?? "";
  check("a schedule opens the calendar or the job on it; money opens the financials", /^\/dashboard\/(jobs\/|calendar)/.test(tomorrowOpen) && moneyOpen === "/dashboard/financials", { tomorrowOpen, moneyOpen });
  await home(page);

  // ── a result that lands while they look at something else says so ──
  await fake({ pieceMs: 260 });
  await type(page, "What needs my attention today?");
  await page.locator(`${ROOT} [data-opx-seg='needs']`).click();
  const toast = page.locator(`${ROOT} [data-opx-toast]`);
  await toast.waitFor({ timeout: 120_000 });
  check("looking elsewhere, a result that arrives says so and offers to open it", /New result from your operator/.test(await toast.innerText()) && /Open/.test(await toast.innerText()), await toast.innerText());
  check("…and it is about the request just answered, with nothing left working", /Checked /.test(await toast.innerText()) && (await count(page, "working")) === 0, await toast.innerText());
  await shot(page, "9-arrived");
  await toast.click();
  await settled(page, "What needs my attention today");
  check("…and the note opens that result", (await words(page, `${ROOT} [data-opx-answer]`)).length > 10 && (await toast.count()) === 0);
  await fake({ pieceMs: 40 });
  await home(page);

  // ── the menu ──
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const mute = page.locator(`${ROOT} [data-opx-mute]`);
  await mute.waitFor({ timeout: 15_000 });
  const before = await mute.getAttribute("aria-checked");
  await mute.click();
  check("the menu turns spoken answers off and on", (await mute.getAttribute("aria-checked")) !== before);
  await mute.click();
  check("…and says how many requests the plan's cycle has used", /requests (used )?this cycle/.test(await words(page, `${ROOT} [data-opx-sheet='menu']`)), await words(page, `${ROOT} [data-opx-sheet='menu']`));
  await shot(page, "10-menu");
  await page.keyboard.press("Escape");
  await page.locator(`${ROOT} [data-opx-sheet='menu']`).waitFor({ state: "detached", timeout: 10_000 });
  check("Escape closes a sheet", true);

  // ── said to the button ──
  if (WAV) {
    // Held: the ears are on for as long as it is, the prompts leave and the live words come in; let go, and it is sent.
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    const mic = page.locator(`${ROOT} [data-opx-mic]`);
    const at = await mic.boundingBox();
    if (!at) throw new Error("the button has no place on the page");
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.locator(`${ROOT}[data-opx-held]`).waitFor({ timeout: 30_000 });
    await page.locator(`${ROOT} [data-opx-hearing]`).waitFor({ timeout: 15_000 });
    check("the button held: it listens, and says so — Let go to send, with Cancel and Send beside it", /Let go to send/i.test(await words(page, `${ROOT} [data-opx-deck]`)) && (await page.locator(`${ROOT} [data-opx-hint='cancel']`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-hint='send']`).count()) === 1 && /Listening/.test(await words(page, `${ROOT} [data-opx-status]`)), await words(page, `${ROOT} [data-opx-deck]`));
    check("…the word to say and the things to say are gone, the live words in their place", (await page.locator(`${ROOT} .opx-big`).count()) === 0 && (await page.locator(`${ROOT} [data-opx-section='try']`).count()) === 0 && (await page.locator(`${ROOT} [data-opx-caption]`).count()) === 1);
    await shot(page, "11-held");
    await page.waitForTimeout(1400);
    await page.mouse.up();
    const held = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("let go: what was said is a request like a typed one — its own card, answered", held !== null && (await held.getAttribute("data-state")) === "done", await words(page, `${ROOT} .opx-body`));
    check("…and the button is at rest again", ((await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "") === "off" && /Hold to talk/i.test(await words(page, `${ROOT} [data-opx-deck]`)));
    await shot(page, "12-spoken");
    await home(page);

    // Tapped (or Live voice): a conversation, until it is ended.
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    await page.locator(`${ROOT} [data-opx-hint='live']`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "off") !== "off", undefined, { timeout: 30_000 });
    // (a short sentence is heard at once: by now it may be written down already, or being answered)
    check("Live voice: the conversation is on, and the status says where it is", /Listening|Hearing|Connecting|Writing|Working|Speaking/.test(await words(page, `${ROOT} [data-opx-status]`)) && (await mic.getAttribute("aria-pressed")) === "true" && /Tap to end/i.test(await words(page, `${ROOT} [data-opx-deck]`)), await words(page, `${ROOT} [data-opx-status]`));
    await shot(page, "13-live");
    const spoken = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("…what is said in it is answered the same way", spoken !== null && (await spoken.getAttribute("data-state")) === "done", await words(page, `${ROOT} .opx-body`));
    const said = (await fake()).chats.length;
    check("…and the model was asked for it", said >= 1, said);
    await page.locator(`${ROOT} [data-opx-hint='end']`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "") === "off", undefined, { timeout: 30_000 });
    check("End closes the conversation", (await mic.getAttribute("aria-pressed")) === "false");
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
    await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "off") !== "off", undefined, { timeout: 30_000 }).catch(() => {});
    const phase = (await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "off";
    check("the dial button, tapped or held: the new screen, listening — never the sheet before it", new URL(page.url()).pathname === "/operator" && sheetOver === 0 && phase !== "off", { url: page.url(), sheetOver, phase });
    await page.waitForFunction(() => window.location.search === "", undefined, { timeout: 15_000 }).catch(() => {});
    check("…and the address is the screen's own again, so a refresh does not start the microphone", new URL(page.url()).search === "", page.url());
    await shot(page, "17-from-dial");
    await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    if (((await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "off") !== "off") await page.locator(`${ROOT} [data-opx-hint='end']`).click();
    await page.waitForFunction(() => (document.querySelector(".jf-opx")?.getAttribute("data-opx-phase") ?? "") === "off", undefined, { timeout: 30_000 }).catch(() => {});
    check("…ended like any other conversation", ((await page.locator(ROOT).getAttribute("data-opx-phase")) ?? "") === "off");
  } else console.log("skip the dial's talk (no QA_VOICE_WAV)");

  // ── on a desk: the same phone-sized column, framed ──
  const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const wide = watch(await desk.newPage());
  await wide.goto(`${BASE}/operator`, NAV);
  await wide.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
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
