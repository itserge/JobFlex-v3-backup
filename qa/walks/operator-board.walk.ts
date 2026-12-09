// WALK — the Operator on a phone: the board, /operator (2026-12-07). The owner, with his design "Your business, in
// motion." (two tasks running, two complete, one waiting for him): "here is the design how it's supposed to look
// like. Only for the mobile version, and this is the design that will go later into the App Store. And this is
// multifunction at the same time. So check and make it smart … and make sure it works super fast. And wow effect."
//
// On a phone, signed in as a platform admin: the screen is the board (a desk keeps the conversation; either by name
// with ?look=); it opens on Tasks with the headline, the count line and the microphone to tap. A look-up typed in is a
// running card, then a complete one with the answer's first line and the real page to open. Three asked together are
// out TOGETHER — three running cards, each saying what it is checking, each landing its own answer; one that leans on
// another ("and text him") waits as Next and can be taken out of the line. Two changes wait for an OK at once, each
// on its own card: a bare "yes" is asked which; Confirm on one sends it and leaves the other waiting; "Don't do it"
// calls the other off; Change replaces the one changed and no other. Opened again, what waits is still there.
// SAID = DONE (2026-12-08; owner: "If I said send it, just show it you send it and just confirm it's been sent"): a
// send ordered in so many words is sent, with no question, and its card says to whom; a yes with two waiting answers
// the one asked last; Confirm works from a page of the version before the one now live (no server action is asked
// for), and such a page opens itself again when it is at rest. A build
// counts its real steps as a percentage. The microphone tapped listens and sends what was said; held, it says "Let go
// to send" and a slide off cancels. The pages follow a swipe; Results and Activity keep what was done; the menu turns
// the voice off and on. On a phone it is their AI Operator: the handheld page, the phone menu's row and the dial
// button come here. Signed out, the page is the sign-in; the crew never sees it.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin), QA Co with a "Smith roof
// replacement" proposal and a worker named Mike, the fake model (qa/fixtures/assistant-fake-openai.ts) behind
// OPENAI_BASE_URL — its address here as QA_FAKE_OPENAI — and, for the spoken part, QA_VOICE_WAV (a sentence as a
// 48 kHz mono WAV for the fake microphone). The Operator's conversation cleared first. QA_WALK_SHOTS = a folder for
// the pictures. EMAIL_DEV_OUTBOX = the stand's folder of sent emails; OPERATOR_BUILD_ID = the stand's own name for
// its version (the last part is skipped without it).
import { readdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page, type Request, type Route } from "@playwright/test";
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
const OUTBOX = process.env.EMAIL_DEV_OUTBOX || "";
const STAND_BUILD = process.env.OPERATOR_BUILD_ID || "";
const mails = () => (OUTBOX ? readdirSync(OUTBOX).filter((f) => /proposal/i.test(f)).length : -1);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: IPHONE, hasTouch: true, isMobile: true };
const shot = async (page: Page, name: string, rest = 450) => {
  if (!SHOTS) return;
  // A sheet slides in, a card rises: the picture is of the screen at rest (and without the dev server's own badge).
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(rest);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const fake = async (set?: Record<string, unknown>): Promise<unknown> => {
  const res = await fetch(`${FAKE}/__fake/ears`, set ? { method: "POST", body: JSON.stringify(set) } : undefined);
  return res.json();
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

const ROOT = ".jf-opb";
const TALK = ".jf-opx";
const words = async (page: Page, sel: string) => (await page.locator(sel).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const pageNow = async (page: Page) => (await page.locator(ROOT).getAttribute("data-opb-page")) ?? "";
/** The card of a request, by the words it was asked with. */
const card = (page: Page, asked: string) => page.locator(`${ROOT} [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: asked }) }).first();
const states = (page: Page) => page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).evaluateAll((els) => els.map((e) => `${e.getAttribute("data-state")}:${(e.querySelector(".opb-card-t")?.textContent ?? "").slice(0, 28)}`));
const count = (page: Page, state: string) => page.locator(`${ROOT} [data-opb-cards] [data-opb-task][data-state='${state}']`).count();

/** One request typed into the sheet the keyboard button opens — at a person's speed. */
async function type(page: Page, text: string) {
  await page.locator(`${ROOT} [data-opb-open='type']`).click();
  const box = page.locator(`${ROOT} [data-opb-box]`);
  await box.waitFor({ timeout: 30_000 });
  await box.pressSequentially(text, { delay: 9 });
  await page.locator(`${ROOT} [data-opb-send]`).click();
  await page.locator(`${ROOT} [data-opb-sheet='type']`).waitFor({ state: "detached", timeout: 15_000 });
}
/** …and waited for: its card is no longer running or in line. */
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
const quiet = (page: Page, timeout = 120_000) => page.waitForFunction(() => ![...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].some((e) => ["working", "next"].includes(e.getAttribute("data-state") ?? "")), undefined, { timeout });
/** Where the page in view begins: 0 when the screen is at rest on a page, never between two. */
const pageLeft = async (page: Page) => {
  await page.waitForTimeout(600);
  const now = await pageNow(page);
  return Math.round((await page.locator(`${ROOT} [data-opb-pane='${now}']`).boundingBox())?.x ?? -1);
};
const closeSheet = async (page: Page) => {
  await page.locator(`${ROOT} [data-opb-close]`).click();
  await page.locator(`${ROOT} [data-opb-sheet]`).waitFor({ state: "detached", timeout: 10_000 });
};

async function main() {
  await fake({ reset: true, pieceMs: 40 });
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", ...(WAV ? [`--use-file-for-fake-audio-capture=${WAV}%noloop`] : [])] });

  // ── who sees it, and which screen ──
  const out = await browser.newContext(PHONE);
  const anon = await out.newPage();
  await anon.goto(`${BASE}/operator`, NAV);
  check("gate: signed out, the page is the sign-in", /\/auth\/login/.test(anon.url()) && /operator/.test(decodeURIComponent(anon.url())), anon.url());
  await out.close();

  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ ...PHONE, storageState: authFile("owner"), permissions: ["microphone"] });
  const page = watch(await ctx.newPage());
  // THE LIVE EARS (2026-12-08): the connection the board opens to the live transcription service while somebody
  // speaks is played here — the page's own code runs against it, nothing leaves the machine. `mode` is what the
  // service does: refuses the connection (all through the walk, until the live steps: every request is then heard
  // the way before); hears (the words come while they are said, final when the page ends the turn — the text
  // set, once — then nobody speaks); goes mute (connected, a turn never comes back); or drops in
  // the middle of a sentence.
  const live = { mode: "refuse" as "refuse" | "hear" | "mute" | "drop" | "fussy" | "self", text: "", opened: 0, said: 0, plain: 0, sound: 0, commits: 0 };
  await page.routeWebSocket(/\/realtime\?intent=transcription/, (ws) => {
    live.opened++;
    const mode = live.mode;
    if (mode === "refuse") {
      // (a close code a page may be given: 1000, or 3000–4999 — any other is not carried out)
      void ws.close({ code: 4001, reason: "refused by the walk" });
      return;
    }
    const tell = (o: unknown) => ws.send(JSON.stringify(o));
    tell({ type: "session.created" });
    let items = 0;
    let got = 0;
    ws.onMessage((raw) => {
      let m: { type?: string; event_id?: string };
      try {
        m = JSON.parse(String(raw)) as { type?: string; event_id?: string };
      } catch {
        return;
      }
      if (m.type === "session.update") {
        live.said++;
        if (m.event_id === "jf_session_plain") live.plain++;
        // Fussy: the session as asked is refused, and the error names no message — the plain one is taken.
        if (mode === "fussy" && m.event_id !== "jf_session_plain") tell({ type: "error", error: { type: "invalid_request_error", code: "invalid_value", param: "session.audio.input.transcription.keywords", message: "Invalid keywords." } });
        else tell({ type: "session.updated" });
      } else if (m.type === "input_audio_buffer.append") {
        live.sound++;
        got++;
        if (mode === "drop" && got === 4) void ws.close({ code: 4002, reason: "dropped by the walk" });
        // Self: the service ends the turn by itself and writes it down, before the page's own commit.
        else if (mode === "self" && got === 8 && live.text) {
          tell({ type: "input_audio_buffer.committed", item_id: "self_1" });
          tell({ type: "conversation.item.input_audio_transcription.completed", item_id: "self_1", transcript: live.text });
          live.text = "";
        }
        // (the first words, while they are still being said)
        else if ((mode === "hear" || mode === "fussy") && got === 2 && items === 0 && live.text) tell({ type: "conversation.item.input_audio_transcription.delta", item_id: "live_1", delta: live.text.split(" ").slice(0, 2).join(" ") });
      } else if (m.type === "input_audio_buffer.commit") {
        live.commits++;
        if (mode === "mute" || mode === "drop") return;
        // (…so the page's commit finds the buffer empty)
        if (mode === "self") {
          tell({ type: "error", error: { type: "invalid_request_error", code: "input_audio_buffer_commit_empty", message: "Error committing input audio buffer: buffer too small.", event_id: m.event_id } });
          return;
        }
        const item = `live_${++items}`;
        tell({ type: "input_audio_buffer.committed", item_id: item });
        tell({ type: "conversation.item.input_audio_transcription.completed", item_id: item, transcript: live.text });
        // (said once: the microphone the page opens by itself after the answer hears nobody)
        live.text = "";
      }
    });
  });
  const t0 = Date.now();
  await page.goto(`${BASE}/operator`, NAV);
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 180_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  console.log(`(the board was on the screen ${Date.now() - t0} ms after the address was asked — a dev server, not a measure)`);

  check("a phone gets the board, not the conversation", (await page.locator(ROOT).count()) === 1 && (await page.locator(TALK).count()) === 0);
  check("…and the bar above the page takes the board's night", (await page.locator("meta[name='theme-color']").first().getAttribute("content")) === "#04050f", await page.locator("meta[name='theme-color']").first().getAttribute("content"));
  check("it opens on Tasks, with the headline and the count line", (await pageNow(page)) === "tasks" && /Your business, in motion\./.test(await words(page, `${ROOT} [data-opb-pane='tasks'] .opb-h1`)) && /All quiet/.test(await words(page, `${ROOT} [data-opb-count]`)), await words(page, `${ROOT} [data-opb-pane='tasks']`));
  check("…one microphone to tap, and four pages", /Tap to speak/.test(await words(page, `${ROOT} [data-opb-mic-title]`)) && (await page.locator(`${ROOT} [data-opb-tab]`).allInnerTexts()).map((t) => t.trim()).join() === "Voice,Tasks,Results,Activity", await page.locator(`${ROOT} [data-opb-tab]`).allInnerTexts());
  check("…at rest: nothing listens until the microphone is tapped", (await page.locator(ROOT).getAttribute("data-opb-phase")) === "off");
  const fits = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, v: window.innerWidth }));
  check("a phone's width: nothing scrolls sideways", fits.w <= fits.v, fits);
  const small = (p: Page) =>
    p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".jf-opb button, .jf-opb a")]
        .filter((el) => !el.closest("[inert]"))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44))
        .map(({ el, r }) => `${(el.getAttribute("aria-label") || el.innerText).slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`),
    );
  check("…and everything a finger taps is at least 44 px", (await small(page)).length === 0, await small(page));
  await shot(page, "01-open");

  // ── a plain question is answered at once, from the look-up itself — no model ──
  const chatsBefore = ((await fake()) as { chats: unknown[] }).chats.length;
  const fast0 = Date.now();
  await type(page, "What needs my attention today?");
  const today = await settled(page, "What needs my attention today");
  console.log(`(a plain question, sent to answered: ${Date.now() - fast0} ms — a dev server, not a measure)`);
  check("a plain question is answered at once: the card is complete and carries the answer's first line", (await today.getAttribute("data-state")) === "done" && /Completed/.test(await today.innerText()) && (await today.locator(".opb-card-f").innerText()).trim().length > 8, await today.innerText());
  check("…from the look-up itself: the model was not asked", ((await fake()) as { chats: unknown[] }).chats.length === chatsBefore, ((await fake()) as { chats: unknown[] }).chats.length - chatsBefore);
  const firstOpen = today.locator("a[data-opb-open-record]").first();
  check("…it offers to open a real page of JobFlex, in a new tab", /^\/dashboard\//.test((await firstOpen.getAttribute("href")) ?? "") && (await firstOpen.getAttribute("target")) === "_blank", await firstOpen.getAttribute("href"));
  await today.locator("[data-opb-card-open]").click();
  const taskSheet = page.locator(`${ROOT} [data-opb-sheet='task']`);
  await taskSheet.waitFor({ timeout: 10_000 });
  check("a tap on the card opens the whole answer, what was checked, and what usually follows", (await taskSheet.locator("[data-opb-answer]").innerText()).trim().length > 8 && (await taskSheet.locator("[data-opb-steps] li.done").count()) >= 1 && (await taskSheet.locator("[data-opb-next]").count()) >= 1, await words(page, `${ROOT} [data-opb-sheet='task']`));
  await shot(page, "02-answer");
  await page.keyboard.press("Escape");
  await taskSheet.waitFor({ state: "detached", timeout: 10_000 });
  check("Escape closes a sheet", true);

  // ── one the model answers: a running card that says what it is checking ──
  await fake({ pieceMs: 300 });
  await type(page, "Which jobs are losing money?");
  const first = card(page, "Which jobs are losing money");
  await first.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => /Check(ing|ed) /.test(document.querySelector(".jf-opb [data-opb-task][data-state='working'] [data-opb-doing]")?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => {});
  check("asked: a running card that says what it is checking, in the tool's own name", (await first.getAttribute("data-state")) === "working" && /Check(ing|ed) /.test(await first.locator("[data-opb-doing]").innerText().catch(() => "")), await first.innerText().catch(() => ""));
  check("…with no made-up percentage, and no button that pretends to pause it", !/%/.test(await first.innerText()) && (await first.locator(".opb-bar.free").count()) === 1 && !/pause/i.test(await first.innerHTML()));
  check("…and the count line and the light say one is running", /1\s*running/.test(await words(page, `${ROOT} [data-opb-count]`)) && /1 working/.test(await words(page, `${ROOT} [data-opb-status]`)), await words(page, `${ROOT} [data-opb-count]`));
  await fake({ pieceMs: 30 });
  check("…then it is complete, with its answer", (await (await settled(page, "Which jobs are losing money")).getAttribute("data-state")) === "done");

  // ── three asked together are out together ──
  await fake({ reset: true, pieceMs: 650 });
  await type(page, "How was last week?");
  await type(page, "What are we spending on?");
  await type(page, "Show my open proposals");
  const together = await page
    .waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='working']").length >= 3, undefined, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  check("three asked one after another are all running at the same time — none waits for another", together, await states(page));
  check("…the count line says so, and each card says what it is doing itself", /3\s*running/.test(await words(page, `${ROOT} [data-opb-count]`)) && (await page.locator(`${ROOT} [data-opb-task][data-state='working'] [data-opb-doing]`).count()) === 3, await words(page, `${ROOT} [data-opb-count]`));
  await page.waitForFunction(() => [...document.querySelectorAll(".jf-opb [data-opb-task][data-state='working'] [data-opb-doing]")].filter((e) => /Check(ing|ed) |Found|Finding/.test(e.textContent ?? "")).length >= 2, undefined, { timeout: 20_000 }).catch(() => {});
  const doing = await page.locator(`${ROOT} [data-opb-task][data-state='working'] [data-opb-doing]`).allInnerTexts();
  check("…their look-ups move side by side (more than one is checking something at once)", doing.filter((d) => /Check(ing|ed) |Found|Finding/.test(d)).length >= 2, doing);
  // One that leans on another waits for it.
  await type(page, "and text him");
  const lean = card(page, "And text him");
  await lean.waitFor({ timeout: 15_000 });
  check("a request that leans on another (“and text him”) waits as Next — it is not asked beside them", (await lean.getAttribute("data-state")) === "next" && /Next/.test(await lean.innerText()), await lean.innerText());
  await shot(page, "03-together", 150);
  await lean.locator("[data-opb-drop]").click();
  await lean.waitFor({ state: "detached", timeout: 10_000 });
  check("…and can be taken out of the line", (await count(page, "next")) === 0);
  await fake({ pieceMs: 30 });
  await quiet(page);
  const week = card(page, "How was last week");
  const spend = card(page, "What are we spending on");
  const props = card(page, "Show my open proposals");
  const lines = [await week.locator(".opb-card-f").innerText().catch(() => ""), await spend.locator(".opb-card-f").innerText().catch(() => ""), await props.locator(".opb-card-f").innerText().catch(() => "")].map((l) => l.trim());
  check("each lands its own answer on its own card", lines.every((l) => l.length > 6) && new Set(lines).size === 3 && /booked|spen|\$/i.test(lines[1]) && /proposal|Smith|signed/i.test(lines[2]), lines);
  check("…the one taken out of the line was never asked", (await card(page, "And text him").count()) === 0);
  // Two more plain ones, asked together: each opens its own page.
  await type(page, "How much did we make last month?");
  await type(page, "What's on tomorrow?");
  await quiet(page);
  const money = card(page, "How much did we make last month");
  const tomorrow = card(page, "What's on tomorrow");
  check("money opens the financials, the day opens the calendar or a job", (await money.locator("a[data-opb-open-record]").first().getAttribute("href")) === "/dashboard/financials" && /^\/dashboard\/(jobs\/|calendar)/.test((await tomorrow.locator("a[data-opb-open-record]").first().getAttribute("href")) ?? ""), await tomorrow.locator("a[data-opb-open-record]").first().getAttribute("href"));
  check("the count line counts what is complete", /7\s*complete/.test(await words(page, `${ROOT} [data-opb-count]`)), await words(page, `${ROOT} [data-opb-count]`));

  // ── a send said outright is sent: no question (2026-12-08; owner: "when I tell him to send proposal. It asking me
  //    say yes or no … keep it simple. If I said send it, just show it you send it and just confirm it's been sent") ──
  const mailsBefore = mails();
  await type(page, "Send the Smith proposal");
  const sentNow = await settled(page, "Send the Smith proposal");
  check("“Send the Smith proposal”: it is sent — no yes is asked for, nothing is left waiting", (await sentNow.getAttribute("data-state")) === "done" && (await count(page, "needs")) === 0, await states(page));
  check("…its card confirms it: the word is Sent, and the line begins with who it went to", /Sent to John Smith/.test((await sentNow.innerText()).replace(/\s+/g, " ")) && (await words(page, `${ROOT} [data-opb-task]:has(.opb-card-t:text-is("Send the Smith proposal")) .opb-card-foot .opb-st`)) === "Sent", await sentNow.innerText());
  await sentNow.scrollIntoViewIfNeeded().catch(() => {});
  check("…the email did go out", OUTBOX ? mails() === mailsBefore + 1 : true, { before: mailsBefore, after: mails() });
  check("…and the card opens the proposal itself", /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentNow.locator("a[data-opb-open-record='proposal']").first().getAttribute("href").catch(() => null)) ?? ""));
  await shot(page, "03b-sent-at-once");

  // ── two changes wait for an OK at once, each on its own card ──
  // (a send that is not an order to send NOW — "after the visit" — is read back, as every change was)
  await type(page, "Send the Smith proposal after the visit");
  await type(page, "Text Mike we start at seven");
  const send = card(page, "after the visit");
  const text = card(page, "Text Mike we start at seven");
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']").length >= 2, undefined, { timeout: 120_000 }).catch(() => {});
  check("two changes are read back and wait at once — the second did not expire the first", (await send.getAttribute("data-state")) === "needs" && (await text.getAttribute("data-state")) === "needs" && (await send.locator("[data-opb-review]").count()) === 1 && (await text.locator("[data-opb-review]").count()) === 1, await states(page));
  check("…they come first on the board, the count line and the Tasks tab say two", /2\s*need you/.test(await words(page, `${ROOT} [data-opb-count]`)) && (await words(page, `${ROOT} [data-opb-tab='tasks'] [data-opb-badge]`)) === "2" && (await states(page)).slice(0, 2).every((s) => s.startsWith("needs:")), await states(page));
  check("…each card says what is about to happen", /Smith/.test(await send.locator(".opb-card-f").innerText()) && /Mike/.test(await text.locator(".opb-card-f").innerText()), [await send.innerText(), await text.innerText()]);
  check("…and the screen is square on its page: nothing slid sideways while requests came and went", (await pageLeft(page)) === 0 && (await page.evaluate(() => document.querySelector(".jf-opb .opb-phone")?.scrollLeft ?? -1)) === 0, await pageLeft(page));
  await shot(page, "04-two-wait");

  // A bare yes is never guessed.
  await type(page, "yes");
  const toast = page.locator(`${ROOT} [data-opb-toast]`);
  await page.waitForFunction(() => /things are waiting/.test(document.querySelector(".jf-opb [data-opb-toast]")?.textContent ?? ""), undefined, { timeout: 60_000 }).catch(() => {});
  check("a bare “yes” with two waiting is asked which — nothing is sent on a guess", /2 things are waiting for your OK/.test(await toast.innerText()) && (await count(page, "needs")) === 2 && (await card(page, "Yes").count()) === 0, await toast.innerText());
  await shot(page, "05-which-one", 200);

  // Opened again, what waits is still there.
  await page.reload(NAV);
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']").length >= 2, undefined, { timeout: 60_000 }).catch(() => {});
  check("opened again, both still wait, and today's results are still on the board", (await count(page, "needs")) === 2 && (await count(page, "done")) >= 8, await states(page));

  // Confirm one: it is sent, the other still waits.
  await send.locator("[data-opb-review]").click();
  const review = page.locator(`${ROOT} [data-opb-sheet='review']`);
  await review.waitFor({ timeout: 10_000 });
  check("Review shows the whole of it before anything happens: Confirm, Change, Later, and a way to call it off", /Smith roof replacement/.test(await review.locator("[data-opb-readback]").innerText()) && /Needs your decision/.test(await review.innerText()) && (await review.locator("[data-opb-do]").count()) === 1 && (await review.locator("[data-opb-change]").count()) === 1 && (await review.locator("[data-opb-later]").count()) === 1 && (await review.locator("[data-opb-cancel-it]").count()) === 1 && /Nothing happens until you confirm/.test(await review.innerText()), await review.innerText());
  check("…the sheet's controls are 44 px too", (await small(page)).length === 0, await small(page));
  await shot(page, "06-review");
  await review.locator("[data-opb-later]").click();
  await review.waitFor({ state: "detached", timeout: 10_000 });
  check("Later closes it and changes nothing", (await send.getAttribute("data-state")) === "needs");
  await send.locator("[data-opb-review]").click();
  await review.waitFor({ timeout: 10_000 });
  // A PAGE OF THE VERSION BEFORE (2026-12-08; owner: "I'm just manually confirming, and it's still not sending" — a
  // new version had gone live seven minutes earlier, and a page from the one before loses its server actions): every
  // server action this page asks for is answered as a newer server would — not found. Confirm goes through all the same.
  const lostActions: string[] = [];
  const answers: string[] = [];
  const olderPage = async (route: Route) => {
    const r = route.request();
    if (r.method() === "POST" && r.headers()["next-action"]) {
      lostActions.push(r.headers()["next-action"]);
      return route.fulfill({ status: 404, headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" }, body: "Server action not found." });
    }
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/assistant/answer") answers.push(r.postData() ?? "");
    return route.fallback();
  };
  await page.route("**/*", olderPage);
  await review.locator("[data-opb-do]").click();
  await page.waitForFunction(() => [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].some((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("after the visit") && e.getAttribute("data-state") === "done"), undefined, { timeout: 120_000 }).catch(() => {});
  check("Confirm: it is sent, and its card says so", (await send.getAttribute("data-state")) === "done", await states(page));
  check("…from a page of the version before, too: the tap went to an address (one yes, once) and no server action was asked for", answers.length === 1 && /"answer":"yes"/.test(answers[0]) && lostActions.length === 0, { answers, lostActions });
  check("…the sheet it was tapped on says it was sent", !(await review.count()) || /Sent to John Smith: .?Smith roof replacement/.test((await review.innerText()).replace(/\s+/g, " ")), await review.innerText().catch(() => ""));
  await page.unroute("**/*", olderPage);
  check("…the other is untouched: it still waits for its own OK", (await text.getAttribute("data-state")) === "needs" && /1\s*needs you/.test(await words(page, `${ROOT} [data-opb-count]`)), await words(page, `${ROOT} [data-opb-count]`));
  if (await review.count()) await closeSheet(page);
  const sentOpen = send.locator("a[data-opb-open-record='proposal']").first();
  check("…and the sent one opens the proposal itself", /^\/dashboard\/proposals\/[A-Za-z0-9_-]+$/.test((await sentOpen.getAttribute("href")) ?? ""), await sentOpen.getAttribute("href").catch(() => null));
  await shot(page, "07-sent");

  // Change: the one changed is replaced, no other.
  await type(page, "Send the Smith proposal after the visit");
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']").length >= 2, undefined, { timeout: 120_000 }).catch(() => {});
  await page.locator(`${ROOT} [data-opb-task][data-state='needs']`).filter({ has: page.locator(".opb-card-t", { hasText: "after the visit" }) }).first().locator("[data-opb-review]").click();
  await review.waitFor({ timeout: 10_000 });
  await review.locator("[data-opb-change]").click();
  const changeBox = review.locator("[data-opb-change-box]");
  await changeBox.waitFor({ timeout: 10_000 });
  await changeBox.pressSequentially("Send the Smith proposal to dana@example.test", { delay: 9 });
  await shot(page, "08-change");
  await review.locator("[data-opb-change-send]").click();
  await review.waitFor({ state: "detached", timeout: 10_000 });
  const changed = await settled(page, "dana@example.test");
  // (a change made to a read-back already waiting is read back again, though its words say "send": the sheet's
  //  button is "Update it", not "Send")
  check("Change: the new read-back takes the place of the one changed — and of no other", (await changed.getAttribute("data-state")) === "needs" && /dana@example\.test/.test(await changed.locator(".opb-card-f").innerText()) && (await count(page, "needs")) === 2 && (await text.getAttribute("data-state")) === "needs", await states(page));

  // Don't do it.
  await text.locator("[data-opb-review]").click();
  await review.waitFor({ timeout: 10_000 });
  await review.locator("[data-opb-cancel-it]").click();
  await review.waitFor({ state: "detached", timeout: 30_000 });
  await text.waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  check("Don't do it: it is called off and leaves the board; the other still waits", (await text.count()) === 0 && (await count(page, "needs")) === 1, await states(page));
  await changed.locator("[data-opb-review]").click();
  await review.waitFor({ timeout: 10_000 });
  await review.locator("[data-opb-cancel-it]").click();
  await review.waitFor({ state: "detached", timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']"), undefined, { timeout: 30_000 }).catch(() => {});
  check("…and with nothing left to decide, the badge is gone", (await count(page, "needs")) === 0 && (await page.locator(`${ROOT} [data-opb-badge]`).count()) === 0, await states(page));

  // ── a yes answers the question asked last (2026-12-08; owner: "I'm saying yes, and it's not sending it" — an
  //    estimate's own "send it?" from a minute before was still waiting beside the one he was answering) ──
  await type(page, "Text Mike the gate code is 4421");
  const older = await settled(page, "Text Mike the gate code is 4421");
  // (asked clearly before the next one: lib/assistant/direct LAST_ASKED_GAP_MS)
  await page.waitForTimeout(11_000);
  await type(page, "Send the Smith proposal after the visit");
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']").length >= 2, undefined, { timeout: 120_000 }).catch(() => {});
  const asked = page.locator(`${ROOT} [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: "after the visit" }) }).first();
  const mailsThen = mails();
  await type(page, "yes");
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']").length === 1, undefined, { timeout: 60_000 }).catch(() => {});
  check("two wait, one asked well after the other: “yes” answers the one asked last — it is sent, not asked “which one?”", (await asked.getAttribute("data-state")) === "done" && (OUTBOX ? mails() === mailsThen + 1 : true) && !/things are waiting/.test(await toast.innerText().catch(() => "")), [await states(page), await toast.innerText().catch(() => "")]);
  check("…the older one is untouched: it still waits for its own answer", (await older.getAttribute("data-state")) === "needs" && (await count(page, "needs")) === 1, await states(page));
  await shot(page, "08b-yes-last-asked", 200);
  await older.locator("[data-opb-review]").click();
  await review.waitFor({ timeout: 10_000 });
  await review.locator("[data-opb-cancel-it]").click();
  await review.waitFor({ state: "detached", timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector(".jf-opb [data-opb-cards] [data-opb-task][data-state='needs']"), undefined, { timeout: 30_000 }).catch(() => {});

  // ── a newer version of the app is live: the board opens itself again — at rest, and once (2026-12-08; this screen
  //    is a home-screen app that stays open for days, so it would go on running the version it was opened with) ──
  if (STAND_BUILD) {
    await quiet(page);
    type Marked = { __opbSamePage?: boolean };
    const mark = () => page.evaluate(() => void ((window as unknown as Marked).__opbSamePage = true));
    const samePage = () => page.evaluate(() => (window as unknown as Marked).__opbSamePage === true).catch(() => false);
    // Whoever reads the conversation is told a newer version answered.
    const newer = async (route: Route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const res = await route.fetch();
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return route.fulfill({ response: res, json: body ? { ...body, build: `${STAND_BUILD}-newer` } : body });
    };
    await page.route("**/api/assistant/feed", newer);
    await mark();
    // Something is open: not now.
    await page.locator(`${ROOT} [data-opb-open='type']`).click();
    await page.locator(`${ROOT} [data-opb-box]`).waitFor({ timeout: 30_000 });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(11_000);
    check("a newer version is live, but a sheet is open: the screen stays as it is", await samePage());
    await closeSheet(page);
    await page.waitForFunction(() => (window as unknown as Marked).__opbSamePage !== true, undefined, { timeout: 30_000 }).catch(() => {});
    await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
    check("…at rest, the board opens itself again on the newer version", !(await samePage()));
    await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='done']").length >= 8, undefined, { timeout: 60_000 }).catch(() => {});
    check("…and what was done is still on the board", (await count(page, "done")) >= 8, await states(page));
    // Still told "newer" (a page that could not be brought up): it does not open itself a second time.
    await mark();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(12_000);
    check("…once for a version: it never spins", await samePage());
    await page.unroute("**/api/assistant/feed", newer);
  }

  // ── a build counts its real steps ──
  await fake({ reset: true, pieceMs: 30 });
  await type(page, "Build a deck 12 by 16 for John Smith");
  const build = card(page, "Build a deck 12 by 16");
  await build.waitFor({ timeout: 60_000 });
  const pct = await page
    .waitForFunction(() => /\d+%/.test([...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].find((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("Build a deck"))?.querySelector(".opb-card-l b")?.textContent ?? ""), undefined, { timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  if (pct) await shot(page, "09-build", 0);
  const built = await settled(page, "Build a deck 12 by 16", 240_000).catch(() => null);
  const builtState = built ? await built.getAttribute("data-state") : "";
  if (builtState === "needs") {
    // (a stand whose builds are read back first: the OK starts it)
    await built?.locator("[data-opb-review]").click();
    await review.waitFor({ timeout: 10_000 });
    await review.locator("[data-opb-do]").click();
    await page.waitForFunction(() => [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].some((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("Build a deck") && e.getAttribute("data-state") === "done"), undefined, { timeout: 240_000 }).catch(() => {});
    if (await review.count()) await closeSheet(page);
  }
  check("a build runs behind and lands as a complete card that opens what it made", (await build.getAttribute("data-state")) === "done" && /^\/dashboard\//.test((await build.locator("a[data-opb-open-record]").first().getAttribute("href").catch(() => "")) ?? ""), await build.innerText().catch(() => ""));
  check("…while it ran it showed a percentage of its own steps", pct, await build.innerText().catch(() => ""));

  // ── what it built, SHOWN (2026-12-07; owner: "when building deck need show at AI Operator … for roof estimate need
  //    to show roof when found … make smart show, interactivity, agentic") ──
  const deckShow = build.locator("[data-opb-show='deck']");
  await deckShow.waitFor({ timeout: 30_000 }).catch(() => {});
  check("the deck that was built draws itself on its card, under the words", (await deckShow.locator("path").count()) > 20 && /Deck Studio/.test(await deckShow.innerText().catch(() => "")), await deckShow.locator("path").count());
  check("…with its size standing on the drawing", /12 × 16 ft/.test(await deckShow.locator(".opb-show-tags").innerText().catch(() => "")), await deckShow.innerText().catch(() => ""));
  // (2026-12-07: what was just built is shown BY ITSELF — first on the page, the drawing at its full size, its price)
  check("…and, just built, it is shown by itself: first and large on Tasks with its price — nothing had to be opened", (await build.getAttribute("data-spot")) !== null && (await build.locator("[data-opb-show='deck'][data-size='sheet']").count()) === 1 && /^\$\d/.test(((await build.locator("[data-opb-made] [data-opb-price] > span").first().getAttribute("aria-label").catch(() => "")) ?? "").trim()) && (await build.locator("[data-opb-next]").count()) >= 1, await build.getAttribute("data-spot"));
  await page.waitForTimeout(3300);
  await shot(page, "09b-deck-shown", 0);
  await build.locator("[data-opb-card-open]").click();
  await taskSheet.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(3300);
  const nextLabels = await taskSheet.locator("[data-opb-next]").allInnerTexts();
  check("a touch on the card opens the whole of it: the drawing large, the price, what was asked", (await taskSheet.locator("[data-opb-show='deck'][data-size='sheet'] path").count()) > 20 && /^\$\d/.test((await taskSheet.locator("[data-opb-price]").innerText().catch(() => "")).trim()) && /12 × 16 ft/.test(await taskSheet.locator("[data-opb-built-facts]").innerText().catch(() => "")), await taskSheet.innerText().catch(() => ""));
  check("…and what to do next, one touch each: what is not on the deck yet, then sending it", nextLabels.includes("Add stairs") && nextLabels.includes("Send it"), nextLabels);
  check("…touching the drawing draws it again", (await taskSheet.locator("[data-opb-show-again]").count()) === 1);
  await shot(page, "09c-deck-sheet", 0);
  await closeSheet(page);

  // ── a deck changed in a person's own words: understood, done at once, SHOWN by itself (2026-12-07; owner: "he
  //    can't understand 'add steps around all 4 sides around the gazebo' … it doesn't show what it's doing … I would
  //    command with voice and everything pops up instantly") ──
  let ranBehind = 0;
  const countRuns = (r: Request) => {
    if (r.url().endsWith("/api/assistant/run")) ranBehind += 1;
  };
  page.on("request", countRuns);
  // (what a running card showed on its way is kept: it is over in a second)
  await page.evaluate(() => {
    const w = window as unknown as { __opbSeen?: { trail: string[]; think: boolean }; __opbWatch?: MutationObserver };
    w.__opbSeen = { trail: [], think: false };
    w.__opbWatch?.disconnect();
    w.__opbWatch = new MutationObserver(() => {
      const seen = w.__opbSeen!;
      if (document.querySelector(".jf-opb [data-opb-think]")) seen.think = true;
      for (const el of document.querySelectorAll(".jf-opb [data-opb-trail] > span")) {
        const t = `${el.getAttribute("data-st")}:${(el.textContent ?? "").trim()}`;
        if (!seen.trail.includes(t)) seen.trail.push(t);
      }
    });
    w.__opbWatch.observe(document.querySelector(".jf-opb")!, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await fake({ reset: true, pieceMs: 120 });
  const STEPS = "Add steps around all four sides of the deck";
  const stepsAt = Date.now();
  await type(page, STEPS);
  const stepsCard = await settled(page, STEPS, 60_000).catch(() => card(page, STEPS));
  const stepsMs = Date.now() - stepsAt;
  const seenOnWay = await page.evaluate(() => (window as unknown as { __opbSeen?: { trail: string[]; think: boolean } }).__opbSeen ?? { trail: [], think: false });
  await page.evaluate(() => (window as unknown as { __opbWatch?: MutationObserver }).__opbWatch?.disconnect());
  page.off("request", countRuns);
  const made = stepsCard.locator("[data-opb-made]");
  await made.waitFor({ timeout: 15_000 }).catch(() => {});
  const stepsText = (await stepsCard.innerText().catch(() => "")).replace(/\s+/g, " ");
  check("'add steps around all four sides' is understood and DONE inside its own request — no 'On it', no second call, no waiting for the page's next look", (await stepsCard.getAttribute("data-state")) === "done" && ranBehind === 0 && /Box steps/i.test(stepsText), `${await stepsCard.getAttribute("data-state")} · runs ${ranBehind} · ${stepsMs} ms · ${stepsText.slice(0, 300)}`);
  check("…against a house the studio makes it three sides and says why (its own rule, never guessed past)", /around 3 sides/.test(stepsText) && /house takes the fourth side/i.test(stepsText), stepsText.slice(0, 400));
  check("…while it worked the card named the studio's own steps as they happened", seenOnWay.trail.some((t) => /Deck Studio|Rate book|Priced|Saved/.test(t)), seenOnWay);
  const topCard = page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).first();
  check("what was just made stands FIRST and large on Tasks, by itself: the drawing at full size on the card", (await stepsCard.getAttribute("data-spot")) !== null && (await topCard.locator(".opb-card-t").innerText().catch(() => "")).includes("Add steps around") && (await pageNow(page)) === "tasks" && (await stepsCard.locator("[data-opb-show='deck'][data-size='sheet'] path").count()) > 20 && (await page.locator(`${ROOT} [data-opb-sheet]`).count()) === 0, `${await stepsCard.getAttribute("data-spot")} · ${await pageNow(page)}`);
  await page.waitForTimeout(1100);
  const paneTop = (await page.locator(`${ROOT} [data-opb-pane='tasks']`).boundingBox())?.y ?? 0;
  const cardTop = (await stepsCard.boundingBox())?.y ?? -999;
  check("…brought to the top of the page whole: its title is not cut by the bar above", cardTop >= paneTop && cardTop < paneTop + 40, `card ${Math.round(cardTop)} · page ${Math.round(paneTop)}`);
  await page.waitForTimeout(300);
  const priceNow = (await made.locator("[data-opb-price] > span").first().getAttribute("aria-label").catch(() => "")) ?? "";
  const priceShown = (await made.locator("[data-opb-price] > span").first().innerText().catch(() => "")).trim();
  const wasWords = (await made.locator("[data-opb-price] em").innerText().catch(() => "")).trim();
  check("…its new price counted up to where it stands, with the price before and the difference beside it", /^\$\d/.test(priceNow) && priceShown === priceNow && /^[+−]\$[\d,]+ · was \$\d/.test(wasWords), `${priceShown} / ${priceNow} · ${wasWords}`);
  check("…what was done in the studio's words, and what to do next one touch away", /Box steps/i.test(await made.locator("[data-opb-made-detail]").innerText().catch(() => "")) && (await stepsCard.locator("[data-opb-next]").count()) >= 1, await stepsCard.locator("[data-opb-next]").allInnerTexts());
  await page.waitForTimeout(2400);
  await shot(page, "09c2-change-shown", 0);
  // The next request: the card steps back to its place among the finished ones.
  await fake({ reset: true, pieceMs: 30 });
  await type(page, "Put a ceiling fan in it");
  const fanCard = await settled(page, "Put a ceiling fan in it", 60_000).catch(() => card(page, "Put a ceiling fan in it"));
  const fanText = (await fanCard.innerText().catch(() => "")).replace(/\s+/g, " ");
  check("what the studio cannot do is said in the studio's own words — a fan with no roof over the deck — and nothing is changed", ["done", "failed"].includes((await fanCard.getAttribute("data-state")) ?? "") && /roof|cover|pergola|gazebo/i.test(fanText) && (await fanCard.locator("[data-opb-made]").count()) === 0, fanText.slice(0, 300));
  check("…and the card shown large before has stepped back: one thing is the news at a time", (await stepsCard.getAttribute("data-spot")) === null);

  // A roof: the house from the air while it is measured, then the roof with the pin on it. (The stand has no map
  // key: a drawn stand-in answers for the two pictures; the build's start is held a moment so the measuring is seen.)
  const AERIAL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><rect width="640" height="640" fill="#4f6b3a"/><rect x="0" y="470" width="640" height="90" fill="#6d6f73"/><rect x="250" y="330" width="90" height="150" fill="#8a8c8f"/><g fill="#3d5a2c"><circle cx="110" cy="150" r="58"/><circle cx="540" cy="120" r="46"/><circle cx="560" cy="330" r="38"/><circle cx="90" cy="380" r="34"/></g><g stroke="#2a2d33" stroke-width="3"><polygon points="170,170 470,170 470,330 170,330" fill="#5b5f68"/><polygon points="170,170 470,170 400,250 240,250" fill="#676c76"/><polygon points="170,330 470,330 400,250 240,250" fill="#4e525b"/><line x1="240" y1="250" x2="400" y2="250"/><polygon points="360,330 470,330 470,410 360,410" fill="#585c65"/><line x1="415" y1="330" x2="415" y2="410"/></g></svg>`;
  await page.route("**/api/assistant/aerial/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: AERIAL }));
  await page.route("**/api/assistant/photo/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: AERIAL }));
  await page.route("**/api/assistant/run", async (r) => {
    await new Promise((res) => setTimeout(res, 4000));
    await r.continue().catch(() => {});
  });
  await fake({ reset: true, pieceMs: 30 });
  await type(page, "Roof estimate at 14 Oak St, Tacoma WA, 2400 sq ft, two-story, architectural shingles");
  const roof = card(page, "Roof estimate at 14 Oak St");
  await roof.waitFor({ timeout: 60_000 });
  let roofFirst = await page
    .waitForFunction(() => {
      const el = [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].find((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("Roof estimate at 14 Oak St"));
      return el && (el.getAttribute("data-state") === "needs" || el.querySelector("[data-opb-show='aerial'][data-state='ok']")) ? el.getAttribute("data-state") : null;
    }, undefined, { timeout: 60_000 })
    .then((h) => h.jsonValue() as Promise<string | null>)
    .catch(() => null);
  if (roofFirst === "needs") {
    // (a stand whose builds are read back first: the OK starts it)
    await roof.locator("[data-opb-review]").click();
    await review.waitFor({ timeout: 10_000 });
    await review.locator("[data-opb-do]").click();
    await review.waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
    roofFirst = await roof.locator("[data-opb-show='aerial'][data-state='ok']").waitFor({ timeout: 30_000 }).then(() => "working").catch(() => null);
  }
  const looking = roof.locator("[data-opb-show='aerial'][data-state='ok']");
  const sawLooking = (await looking.count()) === 1;
  if (sawLooking) await shot(page, "09d-roof-looking", 0);
  check("a roof being measured shows the house from the air at once — found, a line of light going over it", sawLooking && (await roof.locator(".opb-scan").count()) === 1 && /Found it/.test(await looking.innerText().catch(() => "")), `${roofFirst} · ${await roof.innerText().catch(() => "")}`);
  await page.waitForFunction(() => [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].some((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("Roof estimate at 14 Oak St") && e.getAttribute("data-state") === "done"), undefined, { timeout: 240_000 }).catch(() => {});
  const roofShown = roof.locator("[data-opb-show='roof'][data-state='ok']");
  await roofShown.waitFor({ timeout: 30_000 }).catch(() => {});
  check("once it is priced the card shows the roof from the air with the pin on it, the squares and the pitch", (await roofShown.count()) === 1 && (await roofShown.locator(".opb-show-pin").count()) === 1 && /\d+ squares/.test(await roofShown.innerText().catch(() => "")) && (await roof.locator(".opb-scan").count()) === 0, await roof.innerText().catch(() => ""));
  await shot(page, "09e-roof-shown", 0);
  // (just landed, it is shown large by itself: its sheet opens from the card's own words)
  await roof.locator("[data-opb-card-open]").click();
  await taskSheet.waitFor({ timeout: 10_000 });
  const near = taskSheet.locator("[data-opb-show-near]");
  await near.click();
  const roofNext = await taskSheet.locator("[data-opb-next]").allInnerTexts();
  check("in its sheet a touch brings the roof closer; the price is large, and the other material is one touch away", (await taskSheet.locator("[data-opb-show='roof'][data-near]").count()) === 1 && /^\$\d/.test((await taskSheet.locator("[data-opb-price]").innerText().catch(() => "")).trim()) && roofNext.includes("Price it in metal"), roofNext);
  await page.waitForTimeout(600);
  await shot(page, "09f-roof-sheet", 0);
  await near.click();
  await closeSheet(page);

  // ── what a hand sets on the roof page, said (2026-12-07; owner: "follows everything that you can manually modify
  //    … in a roofing studio") ──
  await fake({ reset: true, pieceMs: 30 });
  const OPTS = "Add ice and water on the whole roof, 15 percent waste and 4 sheets of plywood";
  await type(page, OPTS);
  const optsCard = card(page, "Add ice and water on the whole roof");
  await optsCard.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].some((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes("Add ice and water") && ["done", "failed", "needs"].includes(e.getAttribute("data-state") ?? "")), undefined, { timeout: 240_000 }).catch(() => {});
  const optsMade = optsCard.locator("[data-opb-made]");
  await optsMade.waitFor({ timeout: 15_000 }).catch(() => {});
  const optsText = (await optsCard.innerText().catch(() => "")).replace(/\s+/g, " ");
  check("a roof built before is changed by what a hand would set on the roof page: waste, ice and water, plywood — priced again, shown by itself", (await optsCard.getAttribute("data-state")) === "done" && (await optsCard.getAttribute("data-spot")) !== null && /15% waste/.test(optsText) && /ice & water on the whole roof/.test(optsText) && /4 sheets of plywood/.test(optsText) && /^\$\d/.test(((await optsMade.locator("[data-opb-price] > span").first().getAttribute("aria-label").catch(() => "")) ?? "").trim()), optsText.slice(0, 500));
  await page.waitForTimeout(1500);
  check("…said as a CHANGE: the price before beside the new one, and what it now carries — not the whole roof again", /^[+−]\$[\d,]+ · was \$\d/.test((await optsMade.locator("[data-opb-price] em").innerText().catch(() => "")).trim()) && /^With 15% waste/.test((await optsMade.locator("[data-opb-made-detail]").innerText().catch(() => "")).trim()), `${await optsMade.locator("[data-opb-price] em").innerText().catch(() => "")} · ${await optsMade.locator("[data-opb-made-detail]").innerText().catch(() => "")}`);
  await shot(page, "09f2-roof-options", 0);

  // ── "open me a roof proposal": the newest one, at once, shown by itself (2026-12-07; owner: "I'm asking open me a
  //    roof proposal and it couldn't open me the last roof proposal") ──
  const openChatsBefore = ((await fake()) as { chats?: unknown[] }).chats?.length ?? -1;
  const openAt = Date.now();
  await type(page, "Open me a roof proposal");
  const openCard = await settled(page, "Open me a roof proposal", 30_000).catch(() => card(page, "Open me a roof proposal"));
  const openMs = Date.now() - openAt;
  const openChatsAfter = ((await fake()) as { chats?: unknown[] }).chats?.length ?? -2;
  const openText = (await openCard.innerText().catch(() => "")).replace(/\s+/g, " ");
  const openHref = (await openCard.locator("a[data-opb-open-record='proposal']").first().getAttribute("href").catch(() => "")) ?? "";
  check("'open me a roof proposal' opens the NEWEST roof proposal — the one just changed — with no model asked and no question back", (await openCard.getAttribute("data-state")) === "done" && /Here it is: "Roof/.test(openText) && /^\/dashboard\/proposals\/[a-z0-9]+/.test(openHref) && openChatsAfter === openChatsBefore, `${openMs} ms · chats ${openChatsBefore}→${openChatsAfter} · ${openHref} · ${openText.slice(0, 240)}`);
  check("…and it is shown by itself: first on Tasks, large, with the roof from the air", (await openCard.getAttribute("data-spot")) !== null && (await optsCard.getAttribute("data-spot")) === null && (await openCard.locator("[data-opb-show][data-size='sheet']").count()) === 1, await openCard.getAttribute("data-spot"));
  await page.waitForTimeout(900);
  await shot(page, "09f3-open-roof", 0);
  await page.unroute("**/api/assistant/aerial/**");
  await page.unroute("**/api/assistant/photo/**");
  await page.unroute("**/api/assistant/run");

  // ── a card slides away (2026-12-07; owner: "make slide cards to move away, make smart agentic wow") ──
  const slideOf = (asked: string) => page.locator(`${ROOT} [data-opb-slide]`).filter({ has: page.locator(".opb-card-t", { hasText: asked }) }).first();
  const onBoard = () => page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).count();
  /** The finger goes down on a card's title and moves sideways; what it returns lifts it. */
  const slide = async (asked: string, dx: number) => {
    const el = slideOf(asked);
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    if (!b) return async () => {};
    const x = b.x + b.width / 2;
    const y = b.y + 26;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(x + (dx * i) / 10, y + (i % 2), { steps: 2 });
      await page.waitForTimeout(18);
    }
    return async () => {
      await page.mouse.up();
      await page.waitForTimeout(650);
    };
  };
  // A way off the board that can be SEEN (2026-12-07; owner: "the old cards, I cannot delete it"): the × on a
  // finished card does what the slide does, and a line under the cards says both ways.
  const fanLeft = card(page, "Put a ceiling fan in it");
  const hadWithFan = await onBoard();
  check("every finished card carries a control to clear it that can be seen, and the board says how", (await page.locator(`${ROOT} [data-opb-cards] [data-opb-task][data-state='done'] [data-opb-clear]`).count()) === (await count(page, "done")) && (await page.locator(`${ROOT} [data-opb-cards] [data-opb-task][data-state='working'] [data-opb-clear]`).count()) === 0 && /slide the card sideways/.test(await page.locator(`${ROOT} [data-opb-hint]`).innerText().catch(() => "")), await page.locator(`${ROOT} [data-opb-hint]`).innerText().catch(() => ""));
  await fanLeft.locator("[data-opb-clear]").scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "09g0-clear-x", 150);
  await fanLeft.locator("[data-opb-clear]").click();
  await page.waitForTimeout(650);
  check("a touch on it and the card is off the page — still on Results, with Undo", (await onBoard()) === hadWithFan - 1 && (await fanLeft.count()) === 0 && /still on Results/.test(await page.locator(`${ROOT} [data-opb-toast][data-opb-undo]`).innerText().catch(() => "")), `${await onBoard()} of ${hadWithFan}`);
  // (its toast, with Undo on it, is let go before a finger slides a card under it)
  await page.locator(`${ROOT} [data-opb-toast]`).waitFor({ state: "detached", timeout: 9_000 }).catch(() => {});
  const ROOF = "Roof estimate at 14 Oak St";
  const had = await onBoard();
  // A short slide means nothing: the card comes back, the page under it has not turned, and nothing was opened.
  await (await slide(ROOF, -50))();
  check("a short slide on a card means nothing: it comes back, the page has not turned under it, and it was not pressed", (await onBoard()) === had && (await pageNow(page)) === "tasks" && (await page.locator(`${ROOT} [data-opb-sheet]`).count()) === 0, `${await onBoard()} · ${await pageNow(page)}`);
  // Far enough, the strip behind it says what letting go will do.
  const lift = await slide(ROOF, -230);
  const strip = slideOf(ROOF).locator(".opb-slide-b");
  check("slid far enough, the strip behind the card says Clear — and is lit when letting go will do it", /Clear/.test(await strip.innerText().catch(() => "")) && (await strip.getAttribute("data-ready").catch(() => null)) !== null, await strip.innerText().catch(() => ""));
  await shot(page, "09g-slide", 0);
  await lift();
  const undoToast = page.locator(`${ROOT} [data-opb-toast][data-opb-undo]`);
  check("let go, the card flies off and is no longer on the page — the others close up", (await onBoard()) === had - 1 && (await slideOf(ROOF).count()) === 0 && (await pageNow(page)) === "tasks", `${await onBoard()} of ${had}`);
  check("…and a toast says it is still on Results, with Undo", /still on Results/.test(await undoToast.innerText().catch(() => "")) && /Undo/.test(await undoToast.innerText().catch(() => "")), await undoToast.innerText().catch(() => ""));
  await shot(page, "09h-slid-away", 0);
  await undoToast.click();
  await slideOf(ROOF).waitFor({ timeout: 5_000 }).catch(() => {});
  check("Undo brings it back", (await onBoard()) === had && (await slideOf(ROOF).count()) === 1, await onBoard());
  // To the right as well; and what was put away stays on Results.
  await (await slide(ROOF, 230))();
  check("a slide to the right puts it away as well", (await slideOf(ROOF).count()) === 0 && (await onBoard()) === had - 1, await onBoard());
  // (two by now: the one cleared by its × above, and this one)
  check("what is put away is remembered on this device, by the request's own id — nothing is deleted", await page.evaluate(() => { try { const v = JSON.parse(window.localStorage.getItem("jf-opb-away") ?? "[]") as unknown[]; return Array.isArray(v) && v.length === 2 && v.every((x) => Array.isArray(x) && typeof x[0] === "string" && x[0].length > 0); } catch { return false; } }), await page.evaluate(() => window.localStorage.getItem("jf-opb-away")));
  // A card that is still working gives a little and comes back: a request is never lost to a gesture.
  await fake({ reset: true, pieceMs: 700 });
  await type(page, "What needs my attention this week?");
  const busy = card(page, "What needs my attention this week");
  await busy.waitFor({ timeout: 30_000 });
  const stillRunning = (await busy.getAttribute("data-state")) === "working";
  const liftBusy = await slide("What needs my attention this week", -230);
  const busyStrip = slideOf("What needs my attention this week").locator(".opb-slide-b");
  const busyWords = await busyStrip.innerText().catch(() => "");
  const moved = await slideOf("What needs my attention this week").locator(".opb-slide-c").evaluate((e) => new DOMMatrixReadOnly(getComputedStyle(e).transform).m41).catch(() => 0);
  await liftBusy();
  check("a card that is still working gives a little, says so, and comes back — it cannot be slid away", stillRunning && /Still working/.test(busyWords) && Math.abs(moved) > 10 && Math.abs(moved) < 80 && (await slideOf("What needs my attention this week").count()) === 1, `${stillRunning} · ${busyWords} · ${moved}`);
  await fake({ pieceMs: 30 });
  await settled(page, "What needs my attention this week", 60_000).catch(() => null);
  // One touch tidies the board: everything that is over leaves; Undo brings all of it back.
  const tidy = page.locator(`${ROOT} [data-opb-tidy]`);
  const tidyWords = await tidy.innerText().catch(() => "");
  const onBefore = await onBoard();
  // (the picture is of the button as a thumb finds it: lit, under the last card)
  await tidy.scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "09i-clear-finished", 250);
  await tidy.click();
  await page.waitForTimeout(350);
  await shot(page, "09j-clearing", 0);
  await page.waitForFunction(() => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task][data-state='done']").length === 0, undefined, { timeout: 10_000 }).catch(() => {});
  check("Clear finished: one touch and everything that is over slides off the page", /Clear \d+ finished/.test(tidyWords) && onBefore >= 2 && (await count(page, "done")) === 0 && /Cleared \d+ from the board/.test(await undoToast.innerText().catch(() => "")), `${tidyWords} · ${onBefore} → ${await onBoard()}`);
  await undoToast.click();
  await page.waitForFunction((n) => document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]").length === n, onBefore, { timeout: 5_000 }).catch(() => {});
  check("…and Undo brings all of it back", (await onBoard()) === onBefore, `${await onBoard()} of ${onBefore}`);
  // (the roof put away before stays away; it comes back for the rest of the walk)
  await page.evaluate(() => window.localStorage.removeItem("jf-opb-away"));

  // ── the pages follow a swipe; Results and Activity keep what was done ──
  // (a sideways slide that starts on a card is the card's: on Tasks the pages turn from the headline, as from the tabs)
  const swipe = async (from: number, to: number) => {
    const onTasks = (await pageNow(page)) === "tasks";
    const head = onTasks ? await page.locator(`${ROOT} [data-opb-pane='tasks'] .opb-h1`).boundingBox() : null;
    const y = head ? head.y + head.height / 2 : 330;
    await page.mouse.move(from, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(from + ((to - from) * i) / 6, y + i, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(550);
  };
  await swipe(320, 60);
  check("a swipe to the left turns to the next page", (await pageNow(page)) === "results", await pageNow(page));
  const results = page.locator(`${ROOT} [data-opb-pane='results']`);
  check("Results keeps every answer, under its day, each a tap from the whole of it", /today/i.test(await results.innerText()) && (await results.locator("[data-opb-result]").count()) >= 6 && /Open me a roof proposal/.test(await results.innerText()), (await results.innerText()).replace(/\s+/g, " ").slice(0, 300));
  await shot(page, "10-results");
  await swipe(320, 60);
  check("…and again to Activity", (await pageNow(page)) === "activity", await pageNow(page));
  const activity = page.locator(`${ROOT} [data-opb-pane='activity']`);
  await activity.locator("[data-opb-activity]").first().waitFor({ timeout: 30_000 }).catch(() => {});
  const acts = (await activity.innerText()).replace(/\s+/g, " ");
  check("Activity is the line of every change it made or offered: done, cancelled, replaced", /Done/.test(acts) && /Cancelled/.test(acts) && /Expired/.test(acts) && (await activity.locator("[data-opb-activity]").count()) >= 4, acts.slice(0, 400));
  await shot(page, "11-activity");
  await swipe(60, 320);
  await swipe(60, 320);
  check("a swipe to the right turns back", (await pageNow(page)) === "tasks", await pageNow(page));
  // A drag too short to mean it springs back.
  await page.mouse.move(300, 330);
  await page.mouse.down();
  await page.mouse.move(270, 331, { steps: 3 });
  await page.mouse.up();
  check("…a short drag springs back: the screen rests on a page, never between two", (await pageNow(page)) === "tasks" && (await pageLeft(page)) === 0, await pageLeft(page));
  await page.locator(`${ROOT} [data-opb-tab='voice']`).click();
  await page.waitForTimeout(500);
  const voicePane = page.locator(`${ROOT} [data-opb-pane='voice']`);
  check("Voice shows the last thing asked and what came back, and what to try saying", (await pageNow(page)) === "voice" && (await voicePane.locator("[data-opb-talk] .mine").count()) === 1 && (await voicePane.locator("[data-opb-talk] .theirs").innerText()).trim().length > 4 && (await voicePane.locator("[data-opb-try]").count()) >= 3, (await voicePane.innerText()).slice(0, 300));
  await shot(page, "12-voice");

  // ── the menu ──
  await page.locator(`${ROOT} [data-opb-open='menu']`).click();
  const mute = page.locator(`${ROOT} [data-opb-mute]`);
  await mute.waitFor({ timeout: 15_000 });
  const before = await mute.getAttribute("aria-checked");
  await mute.click();
  check("the menu turns spoken answers off and on", (await mute.getAttribute("aria-checked")) !== before);
  await mute.click();
  check("…says how many requests the plan's cycle has used, and leads back to the Operator before, by name", /requests (used )?this cycle/.test(await words(page, `${ROOT} [data-opb-sheet='menu']`)) && (await page.locator(`${ROOT} [data-opb-classic]`).getAttribute("href")) === "/mobile-assistant-v1?classic=1", await words(page, `${ROOT} [data-opb-sheet='menu']`));
  check("…its controls are 44 px too", (await small(page)).length === 0, await small(page));
  // ITS VOICE, picked by ear (2026-12-07, the owner: "make nice voice"): ten voices in the open; a tap keeps one and
  // says a line in it — the sound asked for after the choice is kept, so it is that voice's.
  const voices = page.locator(`${ROOT} [data-opb-voices] [data-opb-voice]`);
  check("the menu shows its voices in the open — ten, each with a few words on how it sounds", (await voices.count()) === 10 && /bright and friendly/.test(await words(page, `${ROOT} [data-opb-voices]`)), await voices.count());
  const sample = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/assistant/speak" && /This is how I sound/.test(r.method() === "POST" ? (r.postData() ?? "") : decodeURIComponent(r.url())), { timeout: 20_000 }).catch(() => null);
  const coral = page.locator(`${ROOT} [data-opb-voice='coral']`);
  await coral.click();
  const pressed = await page.waitForFunction(() => document.querySelector(".jf-opb [data-opb-voice='coral']")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 10_000 }).then(() => true).catch(() => false);
  check("a tap on a voice keeps it — and says a line in it", pressed && (await sample) !== null && (await page.locator(`${ROOT} [data-opb-voice][aria-pressed='true']`).count()) === 1);
  await shot(page, "13-menu");
  await closeSheet(page);
  // (kept with the person's own settings: it is still the one after the page is opened again)
  await page.reload();
  await page.locator(`${ROOT} [data-opb-open='menu']`).click();
  await page.locator(`${ROOT} [data-opb-voices]`).waitFor({ timeout: 20_000 });
  check("…and it is still the one when the screen is opened again", (await page.waitForFunction(() => document.querySelector(".jf-opb [data-opb-voice='coral']")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 15_000 }).then(() => true).catch(() => false)));
  await closeSheet(page);

  // ── said to the microphone ──
  const mic = page.locator(`${ROOT} [data-opb-mic]`);
  const at = await mic.boundingBox();
  if (!at) throw new Error("the microphone has no place on the page");
  const cx = at.x + at.width / 2;
  const cy = at.y + at.height / 2;
  // Held: "Let go to send"; a slide off cancels, and nothing is asked.
  const cardsBefore = await page.locator(`${ROOT} [data-opb-task]`).count();
  await fake({ reset: true, text: "", pieceMs: 30 });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const heldOn = await page
    .waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening" && /Let go to send/.test(document.querySelector(".jf-opb [data-opb-mic-title]")?.textContent ?? ""), undefined, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  check("the microphone held: it listens for as long as it is held — Let go to send", heldOn, await words(page, `${ROOT} [data-opb-dock]`));
  await shot(page, "14-held", 150);
  await page.mouse.move(cx + 40, cy - 60, { steps: 3 });
  await page.mouse.move(cx + 90, cy - 140, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "off", undefined, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(600);
  check("…a slide off cancels: nothing was asked", (await page.locator(ROOT).getAttribute("data-opb-phase")) === "off" && (await page.locator(`${ROOT} [data-opb-task]`).count()) === cardsBefore, await words(page, `${ROOT} [data-opb-dock]`));
  if (WAV) {
    /** The exchange is over: the answer has been said, and the microphone it may have opened for theirs has closed
     *  again — nothing listens or speaks for a good two seconds. */
    const atRest = () =>
      page
        .waitForFunction(
          () => {
            const w = window as unknown as { __opbRestAt?: number };
            const el = document.querySelector(".jf-opb");
            if (!(el?.getAttribute("data-opb-phase") === "off" && !el.hasAttribute("data-opb-follow"))) {
              w.__opbRestAt = 0;
              return false;
            }
            if (!w.__opbRestAt) w.__opbRestAt = Date.now();
            return Date.now() - w.__opbRestAt > 2500;
          },
          undefined,
          { timeout: 90_000, polling: 100 },
        )
        .catch(() => console.log("(not at rest after 90 s — the walk went on)"));
    // (how the answer's sound is asked for, all through the spoken requests below)
    const speaks: string[] = [];
    /** Every line whose sound was asked for as a file (said now, or made ahead to be said at once). */
    const saidOut: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname !== "/api/assistant/speak") return;
      speaks.push(r.method());
      if (r.method() !== "POST") return;
      try {
        const t = (JSON.parse(r.postData() ?? "{}") as { text?: unknown }).text;
        if (typeof t === "string") saidOut.push(t);
      } catch {
        /* not ours */
      }
    });
    // Tapped: it listens, writes down what was said when the voice stops, and asks it — a card like a typed one.
    await fake({ reset: true, text: "How many proposals are waiting?", pieceMs: 30 });
    await page.locator(`${ROOT} [data-opb-tab='tasks']`).click();
    await mic.click();
    const hears = await page
      .waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening", undefined, { timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    check("the microphone tapped: it listens — Tap again to send", hears && /Listening/.test(await words(page, `${ROOT} [data-opb-mic-title]`)) && (await page.locator(`${ROOT} [data-opb-cancel]`).count()) === 1, await words(page, `${ROOT} [data-opb-dock]`));
    await shot(page, "15-listening", 150);
    const spoken = await settled(page, "How many proposals are waiting", 150_000).catch(() => null);
    check("…when the voice stops, what was said is asked — a card like a typed one, answered", spoken !== null && (await spoken.getAttribute("data-state")) === "done", await states(page));
    check("…once", (await page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: "How many proposals are waiting" }) }).count()) === 1);
    await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "off", undefined, { timeout: 30_000 }).catch(() => {});
    await shot(page, "16-spoken");
    // FAST VOICE (2026-12-07): an iPhone holds a streamed answer back about two seconds before it sounds, so there
    // its sound is asked for in whole parts (the first sentence's first) — never as a stream.
    check("on an iPhone the answer's sound is asked for as whole files, never as a stream", speaks.includes("POST") && !speaks.includes("GET"), speaks.join());
    // FAST (2026-12-07, the owner: "it is very slow not instant"). A second tap sends what was heard at once — it
    // does not wait for the voice to stop (the recording goes on for six seconds).
    await fake({ reset: true, text: "Which jobs are losing money?", pieceMs: 30 });
    const told = page.waitForRequest((r) => r.url().includes("/api/assistant/turn") && r.method() === "POST" && /"trace"/.test(r.postData() ?? "") && /"client"/.test(r.postData() ?? ""), { timeout: 40_000 }).catch(() => null);
    await mic.click();
    await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening" && document.querySelector(".jf-opb")?.hasAttribute("data-opb-voiced"), undefined, { timeout: 20_000 }).catch(() => {});
    const tappedAt = Date.now();
    await mic.click();
    const early = await card(page, "Which jobs are losing money").waitFor({ timeout: 4_000 }).then(() => true).catch(() => false);
    check("a second tap sends what was heard at once", early, `${Date.now() - tappedAt} ms · ${await words(page, `${ROOT} [data-opb-dock]`)}`);
    await settled(page, "Which jobs are losing money", 60_000).catch(() => null);
    check("…and the ears are off with it: nothing goes on listening", (await page.waitForFunction(() => ["off", "speaking"].includes(document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") ?? ""), undefined, { timeout: 15_000 }).then(() => true).catch(() => false)));
    // A slower tap (the finger down long enough for the microphone to be on already): it goes on listening on the
    // same microphone, and what was said is asked once.
    await settled(page, "Which jobs are losing money", 60_000).catch(() => null);
    await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "off", undefined, { timeout: 30_000 }).catch(() => {});
    await fake({ reset: true, text: "What reminders do I have?", pieceMs: 30 });
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(170);
    await page.mouse.up();
    const slow = await settled(page, "What reminders do I have", 60_000).catch(() => null);
    check("a slower tap listens too, and what was said is asked once", slow !== null && (await page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: "What reminders do I have" }) }).count()) === 1, await states(page));
    const sent = await told;
    const client = sent ? ((JSON.parse(sent.postData() ?? "{}") as { client?: Record<string, unknown> }).client ?? null) : null;
    check("the page tells the server its own times for the request — numbers only", client !== null && typeof client.answeredMs === "number" && Object.values(client).every((v) => v === null || typeof v === "number"), client);
    check("…and where the time went on the phone itself: the recorder's hand-over, the pieces, the first part of the sound", client !== null && typeof client.cutMs === "number" && typeof client.pieces === "number" && client.pieces >= 1 && typeof client.madeMs === "number", client);
    // (the live connection is refused all through these requests: each was written down the way before)
    check("…and that the live ears were not to be had for it, as a number — the request was heard all the same", client !== null && (client.liveFail === 2 || client.liveFail === 8) && client.liveMs === null, client);

    // A CONVERSATION (2026-12-07, the owner: "would talk to me while it's doing something, asking for anything
    // else"). A roof asked for out loud: while it is being made the Operator asks whether there is anything else,
    // and the microphone opens BY ITSELF for the answer — which is asked like any request, with no tap.
    await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "off", undefined, { timeout: 30_000 }).catch(() => {});
    check("an answer that asked nothing, with nothing being made: the microphone stays off", !(await page.locator(ROOT).getAttribute("data-opb-follow") !== null));
    await page.route("**/api/assistant/aerial/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: AERIAL }));
    await page.route("**/api/assistant/photo/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: AERIAL }));
    // (the build takes its time, as a real one does: long enough to be kept company through)
    await page.route("**/api/assistant/run", async (r) => {
      await new Promise((done) => setTimeout(done, 9000));
      await r.continue().catch(() => {});
    });
    await fake({ reset: true, text: "Roof estimate at 9 Elm St, Tacoma WA, 2000 sq ft, one story, architectural shingles", pieceMs: 30 });
    await mic.click();
    await card(page, "Roof estimate at 9 Elm St").waitFor({ timeout: 60_000 }).catch(() => {});
    // (what the pretend ears hear next — into the microphone the page opens by itself)
    await fake({ text: "What needs my attention today?" });
    const yourTurn = await page
      .waitForFunction(() => document.querySelector(".jf-opb")?.hasAttribute("data-opb-follow") && document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening", undefined, { timeout: 30_000 })
      .then(() => true)
      .catch(() => false);
    // (its own answer — "On it…" — asks nothing, so the microphone can only have opened on "anything else?"; that
    // line's sound was made ahead with the microphone's first use, long before here, so no new request shows it)
    const onIt = saidOut.filter((t) => /^On it/.test(t)).pop() ?? "";
    check("a build asked for out loud: its “On it…” is said, and asks nothing itself", onIt !== "" && !/\?/.test(saidOut.slice(saidOut.lastIndexOf(onIt)).join(" ")), saidOut.slice(-3));
    check("…then it asks whether there is anything else, and the microphone opens by itself for the answer — “Your turn…”", yourTurn && /Your turn/.test(await words(page, `${ROOT} [data-opb-mic-title]`)), await words(page, `${ROOT} [data-opb-dock]`));
    await shot(page, "16b-your-turn", 100);
    const asksBefore = await page.locator(`${ROOT} [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: "What needs my attention today" }) }).count();
    const second = await page
      .waitForFunction((n) => [...document.querySelectorAll(".jf-opb [data-opb-task]")].filter((c) => /What needs my attention today/.test(c.querySelector(".opb-card-t")?.textContent ?? "")).length > n, asksBefore, { timeout: 60_000 })
      .then(() => true)
      .catch(() => false);
    // (nobody speaks from here on)
    await fake({ text: "" });
    check("…what is said into it is asked like any request, with no tap — beside the build still being made", second, await states(page));
    await page.waitForFunction(() => !document.querySelector(".jf-opb")?.hasAttribute("data-opb-follow"), undefined, { timeout: 30_000 }).catch(() => {});
    await settled(page, "Roof estimate at 9 Elm St", 90_000).catch(() => null);
    await page.unroute("**/api/assistant/run");
    await page.unroute("**/api/assistant/aerial/**");
    await page.unroute("**/api/assistant/photo/**");
    // The roof that landed asks who it is for: the microphone opens once more; nobody speaks (the pretend ears hear
    // nothing now), and it closes without a word — no "Didn't catch that".
    // (at rest for good: the roof's own words have been said, and the microphone they opened has closed again)
    await atRest();
    check("a microphone it opened closes quietly when nobody speaks", (await page.locator(ROOT).getAttribute("data-opb-phase")) === "off" && !/Didn't catch/.test(await words(page, `${ROOT} [data-opb-dock]`)), await words(page, `${ROOT} [data-opb-dock]`));

    // LIVE LISTENING (2026-12-08, the owner's pick on a one-click question: "Live listening, OpenAI" — his phone's
    // own numbers had a request leave 2.4–3.6 s after his last word, 1.0–1.9 s of it the write-down). The microphone
    // is streamed to the live transcription service WHILE he speaks, beside the recorder; at the pause the page only
    // ends the turn and the words are there. Whatever the live connection cannot do, the way before does.
    check("with the live connection refused, every request above was still heard — and after three microphone openings in a row it could not be used on, it was left alone for the visit", live.opened >= 3 && live.opened <= 6 && live.commits === 0, live);
    const clientOf = async (asked: Promise<Request | null>) => {
      const sent = await asked;
      return sent ? ((JSON.parse(sent.postData() ?? "{}") as { client?: Record<string, unknown> }).client ?? null) : null;
    };
    const tellsItsTimes = () => page.waitForRequest((r) => r.url().includes("/api/assistant/turn") && r.method() === "POST" && /"trace"/.test(r.postData() ?? "") && /"client"/.test(r.postData() ?? ""), { timeout: 60_000 }).catch(() => null);
    const keysMade = async () => ((await (await fetch(`${FAKE}/__fake/realtime`)).json()) as { sessions: Array<{ type?: string; audio?: { input?: { turn_detection?: unknown; format?: { rate?: number }; transcription?: { model?: string; languages?: string[] } } } }> }).sessions;
    /** Tap the microphone, and be sure the recorded sentence is heard in that opening. The stand's microphone plays
     *  its file ONCE per capture (`%noloop`), and an opening that joins a capture still winding down from the one
     *  before hears only its silent end: the page then rightly sends nothing. That is the stand, not the board — the
     *  microphone is tapped shut and opened again (and the walk says so). `said`: what the live service hears. */
    const tapAndSpeak = async (said?: string) => {
      for (let n = 0; n < 3; n++) {
        if (said !== undefined) live.text = said;
        await mic.click();
        const heard = await page
          .waitForFunction(
            () => {
              const el = document.querySelector(".jf-opb");
              const phase = el?.getAttribute("data-opb-phase");
              return !!el?.hasAttribute("data-opb-voiced") || phase === "writing" || phase === "speaking";
            },
            undefined,
            { timeout: 6_000 },
          )
          .then(() => true)
          .catch(() => false);
        if (heard) return true;
        console.log(`(the stand's microphone played only silence into opening ${n + 1} — tapped shut and opened again)`);
        if ((await page.locator(ROOT).getAttribute("data-opb-phase")) === "listening") await mic.click();
        await atRest();
      }
      return false;
    };
    // (a new visit: the page asks for the live ears again)
    await page.reload(NAV);
    await mic.waitFor({ timeout: 120_000 });
    await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
    await fetch(`${FAKE}/__fake/realtime`, { method: "POST", body: JSON.stringify({ reset: true }) });
    Object.assign(live, { mode: "hear", text: "Who still owes me money?", opened: 0, said: 0, plain: 0, sound: 0, commits: 0 });
    // (the old ears hear NOTHING from here on: words can only come from the live connection)
    await fake({ reset: true, text: "", pieceMs: 30 });
    let toldLive = tellsItsTimes();
    await tapAndSpeak("Who still owes me money?");
    const whileSaid = await page
      .waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening" && /Who still/.test(document.querySelector(".jf-opb [data-opb-dock]")?.textContent ?? ""), undefined, { timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    check("live listening: the words show while they are still being said", whileSaid, await words(page, `${ROOT} [data-opb-dock]`));
    await shot(page, "16c-live-words", 0);
    const liveCard = await settled(page, "Who still owes me money", 90_000).catch(() => null);
    check("…and when the voice stops they are the request — from the live connection, while the old ears hear nothing", liveCard !== null && (await liveCard.getAttribute("data-state")) === "done", await states(page));
    let liveTimes = await clientOf(toldLive);
    check("…the page says so in its own times: how long the live words took after the turn was ended, and nothing in their way", liveTimes !== null && typeof liveTimes.liveMs === "number" && liveTimes.liveMs < 2000 && liveTimes.liveFail === null && liveTimes.heardMs === liveTimes.liveMs, liveTimes);
    check("…the session is said once more on connecting, the sound goes while it is spoken, and the page ends the turn itself", live.opened >= 1 && live.said === live.opened && live.sound > 3 && live.commits >= 1, live);
    let keys = await keysMade();
    const keyFor = keys[keys.length - 1];
    check("…with a key JobFlex made for a session that can only transcribe — 24 kHz, English, no turn detection", keys.length === 1 && keyFor?.type === "transcription" && keyFor.audio?.input?.transcription?.model === "gpt-live-transcribe" && keyFor.audio.input.format?.rate === 24000 && keyFor.audio.input.transcription.languages?.join() === "en" && !("turn_detection" in (keyFor.audio.input ?? {})), keyFor);
    // (its answer asks what they need, so the microphone opens by itself; nobody speaks, and it closes again)
    await atRest();
    check("…asked once", (await page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: "Who still owes me money" }) }).count()) === 1, await states(page));
    // Held and let go: the lift ends the turn.
    live.text = "What is on the schedule tomorrow?";
    // (each request's own times are waited for before the next is said: they are told a few seconds after its answer)
    toldLive = tellsItsTimes();
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector(".jf-opb")?.getAttribute("data-opb-phase") === "listening" && document.querySelector(".jf-opb")?.hasAttribute("data-opb-voiced"), undefined, { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.mouse.up();
    const heldCard = await settled(page, "What is on the schedule tomorrow", 90_000).catch(() => null);
    keys = await keysMade();
    liveTimes = await clientOf(toldLive);
    check("held and let go: the lift ends the turn, and the words are the live ones too — on the key kept from the tap before", heldCard !== null && live.opened >= 2 && keys.length === 1 && liveTimes !== null && typeof liveTimes.liveMs === "number" && liveTimes.liveFail === null, { live, keys: keys.length, liveTimes, cards: await states(page) });
    // AFTER THE OWNER'S FIRST REAL TRY (2026-12-08: "refused by the service", and nothing to say what). A service
    // that refuses the session as it was asked for — naming no message — is told it the plain way and still hears;
    // what it refused is in the request's own times as its code, never as words.
    await atRest();
    live.mode = "fussy";
    toldLive = tellsItsTimes();
    await tapAndSpeak("How much is still unpaid this month?");
    const fussyCard = await settled(page, "How much is still unpaid this month", 90_000).catch(() => null);
    liveTimes = await clientOf(toldLive);
    check("a service that refuses the session as asked is told it the plain way, and the request is still the live words", fussyCard !== null && live.plain >= 1 && liveTimes !== null && typeof liveTimes.liveMs === "number" && liveTimes.liveFail === null, { live, liveTimes });
    check("…and what it refused is told as the service's own code and field — an identifier, with the events seen", liveTimes !== null && liveTimes.liveErr === "none:invalid_value@session.audio.input.transcription.keywords" && typeof liveTimes.liveSeen === "number" && (liveTimes.liveSeen & 64) > 0 && (liveTimes.liveSeen & 16) > 0, liveTimes);
    // A service that ends the turn by itself has the words written down already when the page's own commit is
    // refused as empty: they are the piece's.
    await atRest();
    live.mode = "self";
    toldLive = tellsItsTimes();
    await tapAndSpeak("Is anything booked for Friday?");
    const selfCard = await settled(page, "Is anything booked for Friday", 90_000).catch(() => null);
    liveTimes = await clientOf(toldLive);
    check("a service that ends the turn by itself: its words are the request, though the page's own commit was refused as empty", selfCard !== null && liveTimes !== null && typeof liveTimes.liveMs === "number" && liveTimes.liveFail === null && liveTimes.liveErr === "commit:input_audio_buffer_commit_empty" && typeof liveTimes.liveAuto === "number" && liveTimes.liveAuto >= 1, { live, liveTimes });
    // A connection that goes quiet: the piece is written down the way before a moment later.
    await atRest();
    live.mode = "mute";
    await fake({ reset: true, text: "Did anyone call while I was out?", pieceMs: 30 });
    toldLive = tellsItsTimes();
    await tapAndSpeak();
    const muteCard = await settled(page, "Did anyone call while I was out", 90_000).catch(() => null);
    // (nobody speaks from here on)
    await fake({ text: "" });
    liveTimes = await clientOf(toldLive);
    check("a live connection that goes quiet costs the request nothing: the piece is written down the way before, a moment later", muteCard !== null && liveTimes !== null && liveTimes.liveFail === 6 && liveTimes.liveMs === null && typeof liveTimes.heardMs === "number", liveTimes ?? (await states(page)));
    // …and one that drops in the middle of a sentence.
    await atRest();
    live.mode = "drop";
    await fake({ reset: true, text: "How many jobs are open right now?", pieceMs: 30 });
    toldLive = tellsItsTimes();
    await tapAndSpeak();
    const dropCard = await settled(page, "How many jobs are open right now", 90_000).catch(() => null);
    await fake({ text: "" });
    liveTimes = await clientOf(toldLive);
    check("…and one that drops in the middle of a sentence: the same, with no wait at all", dropCard !== null && liveTimes !== null && liveTimes.liveFail === 3 && liveTimes.liveMs === null, liveTimes ?? (await states(page)));
    await atRest();
    live.mode = "refuse";
    await fake({ reset: true, pieceMs: 30 });
  } else console.log("skip talk (no QA_VOICE_WAV)");

  // ── said, not asked: a hello and a job with no job in it are answered at once, with no model ──
  await fake({ reset: true, pieceMs: 40 });
  await page.locator(`${ROOT} [data-opb-tab='tasks']`).click();
  await quiet(page).catch(() => {});
  const chats0 = ((await fake()) as { chats: unknown[] }).chats.length;
  await type(page, "Can you do a proposal?");
  const jobCard = await settled(page, "Can you do a proposal");
  check("'can you do a proposal?' is asked what job at once", (await jobCard.getAttribute("data-state")) === "done" && /What's the job/.test(await jobCard.innerText()), await jobCard.innerText());
  await type(page, "Are you here?");
  const here = await settled(page, "Are you here");
  check("'are you here?' is answered at once — with the question still open, so the thread is not lost", /I'm here\. What's the job, and about how big/.test((await here.innerText()).replace(/\s+/g, " ")), await here.innerText());
  check("…neither asked the model", ((await fake()) as { chats: unknown[] }).chats.length === chats0, ((await fake()) as { chats: unknown[] }).chats.length - chats0);
  await type(page, "Hey, what's up?");
  const up = await settled(page, "what's up");
  check("'what's up' is the Today list, from the look-up itself", (await up.getAttribute("data-state")) === "done" && ((await fake()) as { chats: unknown[] }).chats.length === chats0 && (await up.locator(".opb-card-f").innerText()).trim().length > 8, await up.innerText());

  // ── on a phone the AI Operator IS this screen, for those who have it ──
  await page.goto(`${BASE}/mobile-assistant-v1`, NAV);
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
  check("the handheld page sends them on to the board", new URL(page.url()).pathname === "/operator" && (await page.locator(".jf-operator").count()) === 0, page.url());
  await page.goto(`${BASE}/mobile-proposals-v2`, NAV);
  const dial = page.locator(".jf-opfab");
  await dial.waitFor({ timeout: 120_000 });
  await page.locator("button[aria-label='Open navigation']").click();
  const row = page.locator("a[aria-label^='AI Operator']").first();
  await row.waitFor({ timeout: 15_000 });
  check("the phone menu's AI Operator row goes to it", (await row.getAttribute("href")) === "/operator", await row.getAttribute("href"));
  await page.locator("button[aria-label='Close navigation']").first().click();
  await page.waitForTimeout(500);
  await dial.click();
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
  check("the dial button opens the board, at rest — the microphone is given only to a tap on it", new URL(page.url()).pathname === "/operator" && (await page.locator(ROOT).getAttribute("data-opb-phase")) === "off", page.url());

  // ── either screen by name; a desk keeps the conversation ──
  await page.goto(`${BASE}/operator?look=talk`, NAV);
  await page.locator(`${TALK} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  check("?look=talk is the conversation, even on a phone", (await page.locator(ROOT).count()) === 0 && (await page.locator("meta[name='theme-color']").first().getAttribute("content")) === "#f2f0eb");
  const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const wide = watch(await desk.newPage());
  await wide.goto(`${BASE}/operator`, NAV);
  await wide.locator(`${TALK} [data-opx-mic]`).waitFor({ timeout: 120_000 });
  await wide.waitForTimeout(800);
  check("a desk keeps the conversation", (await wide.locator(ROOT).count()) === 0 && (await wide.locator(TALK).count()) === 1);
  await wide.setViewportSize({ width: 420, height: 860 });
  const swapped = await wide
    .locator(`${ROOT} [data-opb-mic]`)
    .waitFor({ timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  check("…a desk window pulled as narrow as a phone gets the board", swapped && (await wide.locator(TALK).count()) === 0);
  await wide.setViewportSize({ width: 1440, height: 900 });
  await wide.goto(`${BASE}/operator?look=board`, NAV);
  await wide.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
  await wide.waitForTimeout(900);
  const frame = await wide.locator(`${ROOT} .opb-phone`).boundingBox();
  check("?look=board is the board on a desk: a phone-sized column in the middle", frame !== null && Math.round(frame.width) === 430 && Math.abs(frame.x + frame.width / 2 - 720) < 2, frame);
  if (SHOTS) await wide.screenshot({ path: path.join(SHOTS, "17-desk-board.png") });
  await desk.close();

  // ── less motion for whoever asks for it ──
  const calm = await browser.newContext({ ...PHONE, storageState: authFile("owner"), reducedMotion: "reduce" });
  const still = watch(await calm.newPage());
  await still.goto(`${BASE}/operator`, NAV);
  await still.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 120_000 });
  const moving = await still.evaluate(() => [...document.querySelectorAll(".jf-opb *")].filter((el) => getComputedStyle(el).animationName !== "none").length);
  check("asked for less motion, nothing on the board moves by itself", moving === 0, moving);
  await calm.close();

  // ── the crew never sees it ──
  const w = await signInRole(browser, "worker");
  if (w.ok) {
    const crew = await browser.newContext({ ...PHONE, storageState: authFile("worker") });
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
