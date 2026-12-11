// WALK — the Operator's own screen, /operator (2026-12-03; a conversation, 2026-12-06). The owner, with two demos of the
// screen that is to be the App Store app: "we need to start implementing this interface. For admin for now, for tests …
// when the results coming back it should show as well, and offer to open it, actual proposal or deck or anything." — and
// of how it looks now: "when you come in, there's gonna be empty screen, and like hold to talk … a small message card,
// it will fill out the words that I'm saying … we should place the card above the message, so it looks like it's
// working on something. for now remove the live voice feature".
//
// (2026-12-07: on a phone /operator is the BOARD now — qa/walks/operator-board.walk.ts; this is the conversation a desk
// keeps, opened by name with ?look=talk so it can still be walked at a phone's width.)
//
// (2026-12-08, the owner after an evening with it on a laptop: "before you send the message and if the AI operator is
// empty, first it will show tap, speak, ask about … it's supposed to be really short. And when I clip hold, it's not
// supposed to be hold, but it's supposed to be tap … I wanted to respond to me … with the text and with the voice … in
// the corner … the turn off voice … this individual square where it shows the things I ask … I do not want to see those
// little link texts like open proposal … the respond buttons like send it or did they open it." 2026-12-09: "AI
// operator is not supposed to squish the job flex" — and the same day: "move the ai operator on the right side and it
// will be connected fully to the sides … remove the word that appear besides the badge … after the Checked … Done …
// it should animation it disappears … type a question from the bottom text field … only text field … but send button
// there … buttons like push or do it are supposed to create new message instead of working with existing card from
// the top messages".)
//
// On a phone-sized screen, signed in as a platform admin: the screen opens with one short line of what to ask, and at
// its foot one field and one button; a look-up typed in is their words, a working card that says what it is checking
// (its stamp alone), then the answer UNDER the card and what it is about as small cards, each the way to its page — no
// line of links, no suggested next requests — and once it is over the card folds away; a change is read back and
// waits with Do it, Change and Cancel — Do it is a message of its own at the bottom that sends it, its card the
// proposal, and the read-back above settles; a request
// asked while another is out waits its turn (and can be taken out of the line, never asked); Conversations keeps every
// request; opened again, it is the conversation as it was, and a new one is kept beside it (five at most); the speaker in the corner turns the voice off and on. The button
// TAPPED listens and shows a small message that fills with the words; tapped again, what was said is a request like a
// typed one. Signed out, the page is the sign-in; the crew never sees it. Its menu leads back to the Operator before.
// On a laptop, the sidebar's AI Operator row opens it against the window's right edge, top to bottom, over the page —
// and the page under it does not move.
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

/** One request typed into the field at the foot, and sent with the button that turned into Send. */
async function type(page: Page, text: string) {
  const box = page.locator(`${ROOT} [data-opx-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.fill(text);
  await page.locator(`${ROOT} [data-opx-send]`).click();
  await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>(".jf-opx [data-opx-box]")?.value === "", undefined, { timeout: 15_000 });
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
  await page.goto(`${BASE}/operator?look=talk`, NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});

  // ── the screen as it opens ──
  const HELLO = /^Tap and ask Proposals, your calendar, clients, money — you’ll hear it and see it here\.$/;
  check("the screen opens with one short line of what to ask, and the button", HELLO.test(await words(page, `${ROOT} .opx-body`)) && (await page.locator(`${ROOT} [data-opx-mic]`).getAttribute("aria-label")) === "Tap to talk", await words(page, `${ROOT} .opx-body`));
  check("…its foot is one field and one button — no captions, no live voice", (await words(page, `${ROOT} [data-opx-deck]`)) === "" && (await page.locator(`${ROOT} [data-opx-deck] textarea[data-opx-box]`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-deck] button`).count()) === 1, await words(page, `${ROOT} [data-opx-deck]`));
  await page.locator(`${ROOT} [data-opx-box]`).fill("x");
  check("…the button is Send once something is typed, the microphone again once it is empty", (await page.locator(`${ROOT} [data-opx-send]`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-mic]`).count()) === 0);
  await page.locator(`${ROOT} [data-opx-box]`).fill("");
  check("…Messages is a square in the head", (await page.locator(`${ROOT} .opx-hd [data-opx-messages]`).count()) === 1);
  check("…and the voice's switch in the corner, on", (await page.locator(`${ROOT} .opx-hd [data-opx-mute]`).getAttribute("aria-checked")) === "true");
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
  const doneSeen = await today.locator("[data-opx-task] .opx-stamp", { hasText: /^done$/i }).waitFor({ timeout: 1500 }).then(() => true).catch(() => false);
  await today.locator("[data-opx-task]").waitFor({ state: "detached", timeout: 5_000 }).catch(() => {});
  check("answered: the card says Done a moment, then folds away", (await today.getAttribute("data-state")) === "done" && (await today.locator("[data-opx-task]").count()) === 0, { doneSeen, words: await today.innerText() });
  const order = await today.evaluate((el) => [...el.children].map((c) => (c.matches(".opx-bub.mine") ? "mine" : c.matches(".opx-fold") ? "card" : c.matches("[data-opx-answer]") ? "answer" : "rest")).join(" "));
  check("…what is left: their words, then the answer", order.startsWith("mine answer"), order);
  check("…with no line of links and no suggested next requests under it", (await today.locator("[data-opx-open-record], [data-opx-next]").count()) === 0, await today.innerText());
  const firstCard = today.locator("a[data-opx-card]").first();
  if (await firstCard.count()) {
    const at = await today.evaluate((el) => [...el.children].findIndex((c) => c.matches("[data-opx-cards]")) > [...el.children].findIndex((c) => c.matches("[data-opx-answer]")));
    check("…what it is about comes as cards under the answer, each a real page of JobFlex in a new tab", at && /^\/dashboard\//.test((await firstCard.getAttribute("href")) ?? "") && (await firstCard.getAttribute("target")) === "_blank", await firstCard.getAttribute("href"));
  } else console.log("skip today's cards (nothing on the stand needs attention today)");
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
  const sent = await settled(page, "Do it");
  check("Do it is a message of its own at the bottom, and what it did is told under it", (await sent.getAttribute("data-state")) === "done" && (await sent.locator(".opx-bub.mine").innerText()) === "Do it" && /sent/i.test(await sent.locator("[data-opx-answer]").innerText()), await sent.innerText());
  const readBack = page.locator(`${ROOT} [data-opx-thread='now'] [data-opx-turn][data-answered]`);
  check("…the read-back above it settles: its words stay, its buttons and its card go", (await readBack.count()) === 1 && /Smith/.test(await readBack.innerText()) && (await readBack.locator("[data-opx-need], [data-opx-task]").count()) === 0, await words(page, `${ROOT} .opx-body`));
  const sentCard = sent.locator("a[data-opx-card='proposal']").first();
  check("…its card is the proposal itself, by its name, on its own page", /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentCard.getAttribute("href")) ?? "") && /Smith/.test(await sentCard.innerText()), await sentCard.getAttribute("href"));
  check("…and offers no next request ('Did they open it?' is not a button)", (await sent.locator("[data-opx-next], [data-opx-open-record]").count()) === 0, await sent.innerText());
  await shot(page, "5-sent");

  // ── asked while another is out: it waits its turn, and can be taken out of the line ──
  await fake({ reset: true, pieceMs: 320 });
  // (more than the plain question, so the model answers it: the plain one is answered at once, with nothing to wait behind)
  await type(page, "How much did we make last month, roughly?");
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
  const moneyCard = money.locator("a[data-opx-card='money']").first();
  check("money is one card of its figures, on the financials", (await moneyCard.getAttribute("href")) === "/dashboard/financials" && (await moneyCard.locator(".opx-cfig > span").count()) >= 2, await money.innerText());
  const tomorrowCards = newest(page).locator("a[data-opx-card]");
  const tomorrowHrefs = await tomorrowCards.evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
  check("a schedule's cards are its visits and jobs, each on its own page", tomorrowHrefs.every((h) => /^\/dashboard\/(jobs\/|visits\/|calendar$)/.test(h)), tomorrowHrefs);

  // ── the conversation is kept, and opened again whole; five conversations are kept (owner, 2026-12-10) ──
  await page.locator(`${ROOT} [data-opx-messages]`).click();
  const list = page.locator(`${ROOT} [data-opx-thread='all']`);
  await list.waitFor({ timeout: 15_000 });
  check("Conversations lists the one open, with a way to start another", (await view(page)) === "all" && (await list.locator("[data-opx-conv][aria-current]").count()) === 1 && (await list.locator("[data-opx-new]").count()) === 1, (await list.innerText()).slice(0, 300));
  await shot(page, "7-conversations");
  await page.locator(`${ROOT} [data-opx-back]`).click();
  check("…and back leads to the conversation", (await view(page)) === "now");
  await page.reload(NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  const again = (await words(page, `${ROOT} .opx-body`)).replace(/\s+/g, " ");
  check("opened again, the screen is the conversation as it was — never empty", /What needs my attention today/.test(again) && /Send the Smith proposal/.test(again) && /What's on tomorrow/.test(again) && !HELLO.test(again) && !/client named Smith/i.test(again), again.slice(-300));
  await page.locator(`${ROOT} [data-opx-messages]`).click();
  await page.locator(`${ROOT} [data-opx-new]`).click();
  await page.locator(`${ROOT} [data-opx-hello]`).waitFor({ timeout: 15_000 });
  check("a new conversation starts empty", HELLO.test(await words(page, `${ROOT} .opx-body`)));
  await page.locator(`${ROOT} [data-opx-messages]`).click();
  const two = page.locator(`${ROOT} [data-opx-thread='all'] [data-opx-conv]`);
  check("…and the one before it is kept in the list", (await two.count()) === 2);
  await two.nth(1).click();
  await page.locator(`${ROOT} [data-opx-turn]`).first().waitFor({ timeout: 15_000 });
  check("…and opens again with its words", /What needs my attention today/.test(await words(page, `${ROOT} .opx-body`)));

  // ── the voice's switch, in the corner ──
  const mute = page.locator(`${ROOT} .opx-hd [data-opx-mute]`);
  await mute.click();
  check("the speaker in the corner turns spoken answers off…", (await mute.getAttribute("aria-checked")) === "false" && /off/i.test((await mute.getAttribute("title")) ?? ""));
  await page.reload(NAV);
  await page.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  check("…and it stays off", (await page.locator(`${ROOT} .opx-hd [data-opx-mute]`).getAttribute("aria-checked")) === "false");
  await page.locator(`${ROOT} .opx-hd [data-opx-mute]`).click();
  check("…and on again", (await page.locator(`${ROOT} .opx-hd [data-opx-mute]`).getAttribute("aria-checked")) === "true");

  // ── the menu ──
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  await page.locator(`${ROOT} [data-opx-sheet='menu']`).waitFor({ timeout: 15_000 });
  check("the menu says how many requests the plan's cycle has used, and has no second voice switch", (await page.locator(`${ROOT} [data-opx-sheet='menu'] [data-opx-mute]`).count()) === 0 && /requests (used )?this cycle/.test(await words(page, `${ROOT} [data-opx-sheet='menu']`)), await words(page, `${ROOT} [data-opx-sheet='menu']`));
  await shot(page, "8-menu");
  await page.keyboard.press("Escape");
  await page.locator(`${ROOT} [data-opx-sheet='menu']`).waitFor({ state: "detached", timeout: 10_000 });
  check("Escape closes a sheet", true);

  // ── said to the button: tap, talk, tap again ──
  const mic = page.locator(`${ROOT} [data-opx-mic]`);
  await mic.click();
  await page.locator(`${ROOT}[data-opx-on]`).waitFor({ timeout: 30_000 });
  check("a tap listens: a small message, the field is the listening, the button is Send, Cancel beside it", (await mic.getAttribute("title")) === "Tap to send" && (await page.locator(`${ROOT} [data-opx-stop]`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-deck] .opx-wave`).count()) === 1 && (await page.locator(`${ROOT} [data-opx-hearing]`).count()) === 1, await mic.getAttribute("title"));
  await page.locator(`${ROOT} [data-opx-stop]`).click();
  await page.locator(`${ROOT}[data-opx-on]`).waitFor({ state: "detached", timeout: 15_000 });
  check("…Cancel stops listening and sends nothing", (await page.locator(`${ROOT} [data-opx-turn]`).count()) === 0 && (await mic.getAttribute("aria-label")) === "Tap to talk", await words(page, `${ROOT} .opx-body`));
  if (WAV) {
    // Tapped: the ears are on, a small message fills with the words; tapped again, it is sent.
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 40 });
    await mic.click();
    await page.locator(`${ROOT}[data-opx-on]`).waitFor({ timeout: 30_000 });
    const hearing = page.locator(`${ROOT} [data-opx-hearing]`);
    await hearing.waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => /proposals/.test(document.querySelector(".jf-opx [data-opx-hearing]")?.textContent ?? ""), undefined, { timeout: 8_000 }).catch(() => {});
    check("…and it fills with the words while it listens", /proposals/.test(await words(page, `${ROOT} [data-opx-hearing]`)) && (await page.locator(`${ROOT}[data-opx-on]`).count()) === 1, await words(page, `${ROOT} [data-opx-hearing]`));
    await shot(page, "9-listening");
    await mic.click();
    const held = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("tapped again: what was said is a request like a typed one, answered", held !== null && (await held.getAttribute("data-state")) === "done" && (await hearing.count()) === 0, await words(page, `${ROOT} .opx-body`));
    check("…once", (await page.locator(`${ROOT} [data-opx-turn]`).count()) === 1, await words(page, `${ROOT} .opx-body`));
    await shot(page, "10-spoken");
  } else console.log("skip talk (no QA_VOICE_WAV)");

  // (On a phone the AI Operator is the board now — the handheld page, the phone menu's row and the dial button are
  // walked in qa/walks/operator-board.walk.ts. From this screen's menu, the Operator before is still a tap away.)
  await page.locator(`${ROOT} [data-opx-open='menu']`).click();
  const classic = page.locator(`${ROOT} [data-opx-classic]`);
  await classic.waitFor({ timeout: 15_000 });
  check("its menu leads back to the Operator before, by name", (await classic.getAttribute("href")) === "/mobile-assistant-v1?classic=1", await classic.getAttribute("href"));
  await shot(page, "11-menu-classic");
  await classic.click();
  await page.locator(".jf-operator.is-page").waitFor({ timeout: 120_000 });
  check("…which opens as it was, and stays", new URL(page.url()).pathname === "/mobile-assistant-v1" && (await page.locator(ROOT).count()) === 0, page.url());

  // ── on a desk: the same phone-sized column, framed ──
  const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const wide = watch(await desk.newPage());
  await wide.goto(`${BASE}/operator`, NAV);
  await wide.locator(`${ROOT} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await wide.waitForTimeout(1200);
  const box = await wide.locator(`${ROOT} .opx-phone`).boundingBox();
  check("on a desk it is the same column, in the middle", box !== null && Math.round(box.width) === 440 && Math.abs(box.x + box.width / 2 - 720) < 2, box);
  if (SHOTS) await wide.screenshot({ path: path.join(SHOTS, "13-desk.png") });

  // ── on a laptop, from the sidebar: against the right edge, top to bottom, and the page does not move (2026-12-09) ──
  await wide.goto(`${BASE}/dashboard`, NAV);
  const door = wide.locator("button[data-opx-door]").first();
  await door.waitFor({ timeout: 120_000 });
  await wide.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  const pageAt = () => wide.evaluate(() => ({ pad: getComputedStyle(document.body).paddingRight, w: document.querySelector("main")?.getBoundingClientRect().width ?? 0 }));
  const before = await pageAt();
  await door.click();
  const panelBox = wide.locator(".jf-opx.opx-panel");
  await panelBox.waitFor({ timeout: 60_000 });
  await wide.waitForTimeout(400);
  const pb = await panelBox.boundingBox();
  const after = await pageAt();
  const marks = await wide.evaluate(() => ({ op: document.documentElement.hasAttribute("data-operator-open"), old: document.documentElement.hasAttribute("data-assistant-open") }));
  // (the shell scales the whole page on some widths — the panel's own width is its CSS one, 380px)
  const cssWidth = await panelBox.evaluate((el) => Math.round(parseFloat(getComputedStyle(el).width)));
  const edge = await panelBox.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { right: Math.round(document.documentElement.clientWidth - r.right), top: Math.round(r.top), bottom: Math.round(window.innerHeight - r.bottom) };
  });
  check("the sidebar's AI Operator opens it against the window's right edge, top to bottom", pb !== null && edge.right === 0 && edge.top === 0 && edge.bottom === 0 && cssWidth === 380 && marks.op && !marks.old, { pb, edge, cssWidth, marks });
  check("…and the page under it keeps its width — nothing is pushed", after.pad === before.pad && Math.abs(after.w - before.w) < 1, { before, after });
  check("…the corner's Operator plate steps out while it is up", (await wide.locator(".jfsup-fab--op").first().isVisible().catch(() => false)) === false);
  const helpAt = await wide.evaluate(() => [...document.querySelectorAll<HTMLElement>(".jfsup, .jfsup-fab")].map((el) => getComputedStyle(el).right));
  check("…and the Help corner stands left of it, never under it", helpAt.length > 0 && helpAt.every((r) => r === "402px"), helpAt);
  if (SHOTS) await wide.screenshot({ path: path.join(SHOTS, "14-laptop-panel.png") });
  await wide.keyboard.press("Escape");
  await panelBox.waitFor({ state: "detached", timeout: 15_000 });
  check("…and Escape closes it", !(await wide.evaluate(() => document.documentElement.hasAttribute("data-operator-open"))));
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
