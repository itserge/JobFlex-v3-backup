// WALK — the AI Operator answers as it works (owner, 2026-11-22, with a competitor's ad of an AI on a live call:
// "the AI operator is so slow … make it work beautiful and responsive as it shows on this video").
//
// A request is told as it happens (/api/assistant/turn, lib/assistant/stream): under the person's own words each
// look-up shows the moment it starts and is ticked when it ends, the answer's words appear as they are written, a
// change's read-back shows the moment it is planned; on a spoken turn it says "One sec." the moment a look-up starts
// and the answer the moment its words exist. When the API will not stream, a turn runs whole as it always did; a
// request whose page went away still runs to its end; another site cannot start one.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin, on the new engine), QA Co with a
// "Smith roof replacement" proposal, the fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL —
// its address here as QA_FAKE_OPENAI — and QA_VOICE_WAV, a spoken sentence as a 48 kHz mono WAV for the fake
// microphone (the spoken turn is skipped without it). QA_WALK_SHOTS = a folder for the pictures. Run it on a freshly
// started server: the last part leaves streaming resting for ten minutes.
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
const WAV = process.env.QA_VOICE_WAV || "";
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

type Chat = { model: string; parallel: boolean | null; stream: boolean; maxTokens: number | null };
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
async function goto(page: Page, url: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.waitForLoadState("networkidle", { timeout: 120_000 }).catch(() => {});
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 4000 }).catch(() => {});
}

const SPEED = "[data-operator-speed]";
const CARD = "[data-operator-speed-card]";

async function openPanel(page: Page) {
  const box = page.getByPlaceholder(/Ask or tell JobFlex|Or type here/).first();
  if (!(await box.isVisible().catch(() => false))) await page.locator("button[aria-label^='AI Operator']").first().click();
  await box.waitFor({ timeout: 60_000 });
  return box;
}

type Seen = { running: string[]; done: string[]; words: string[]; early: string; liveAtOnce: boolean; ms: { step: number | null; words: number | null; over: number | null } };
/** Watches one request from inside the page: what the live block showed, and when. Start it, then send. */
function watchTurn(page: Page): Promise<Seen> {
  return page.evaluate(async () => {
    const out = { running: [] as string[], done: [] as string[], words: [] as string[], early: "", liveAtOnce: false, ms: { step: null as number | null, words: null as number | null, over: null as number | null } };
    const t0 = performance.now();
    let started = 0;
    // No helper functions in here: the page is handed this text as it stands.
    while (performance.now() - t0 < 90_000) {
      const live = document.querySelector("[data-operator-live]");
      if (live && !started) started = performance.now();
      for (const el of document.querySelectorAll("[data-operator-step]")) {
        const line = (el.textContent ?? "").trim();
        const list = el.getAttribute("data-operator-step") === "done" ? out.done : out.running;
        if (!list.includes(line)) list.push(line);
      }
      if (out.running.length && out.ms.step === null) out.ms.step = Math.round(performance.now() - started);
      const w = (document.querySelector("[data-operator-words]")?.textContent ?? "").trim();
      if (w && out.words[out.words.length - 1] !== w) {
        out.words.push(w);
        if (out.ms.words === null) out.ms.words = Math.round(performance.now() - started);
      }
      const e = (document.querySelector("[data-operator-early]")?.textContent ?? "").trim();
      if (e) out.early = e;
      if (started && !live) {
        out.ms.over = Math.round(performance.now() - started);
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    out.liveAtOnce = started > 0;
    return out;
  });
}
/** One typed request in the desk panel, watched. */
async function typed(page: Page, text: string): Promise<Seen> {
  const box = await openPanel(page);
  const seen = watchTurn(page);
  await box.fill(text);
  await box.press("Enter");
  const s = await seen;
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 90_000 });
  await page.waitForTimeout(250);
  return s;
}
const grows = (words: string[]) => words.length >= 2 && words.every((w, i) => i === 0 || w.startsWith(words[i - 1]) || words[i - 1].startsWith(w.slice(0, 8)));

async function main() {
  // Pieces 220 ms apart: slow enough to see each thing happen, as a real model's round is.
  await fake({ reset: true, pieceMs: 220, text: "What needs my attention today?" });
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", ...(WAV ? [`--use-file-for-fake-audio-capture=${WAV}%noloop`] : [])] });
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 }, permissions: ["microphone"] });
  // Every sound the page starts, in order (a clip made ahead is a blob:, a reply read out is the speak route).
  // A blob is named by what it holds: the silent clip that unlocks the voice is a WAV, a made-ahead clip an MP3.
  await ctx.addInitScript(`
    window.__plays = [];
    (() => {
      const kinds = new Map();
      const make = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => {
        const u = make(b);
        kinds.set(u, (b && b.type) || "?");
        return u;
      };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const src = String(this.src);
        window.__plays.push(src.startsWith("blob:") ? "blob:" + (kinds.get(src) || "?") : src.slice(0, 240));
        return play.call(this);
      };
    })();
  `);
  const page = watch(await ctx.newPage());

  // The new engine (whatever an earlier run left).
  await goto(page, "/dashboard/settings?tab=assistant");
  await page.locator(CARD).waitFor({ timeout: 90_000 });
  await page.locator(`${CARD} [data-operator-engine='new']`).click();
  await page.locator(`${CARD} [data-operator-engine='new'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  // The conversation these checks are about is the one before the live voice line (operator-live-call.walk has that one).
  await page.locator(`${CARD} [data-operator-voice='classic']`).click();
  await page.locator(`${CARD} [data-operator-voice='classic'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  // These checks are about the long way — the model picks the look-up, then words the answer (operator-fast.walk has the short one).
  await page.locator(`${CARD} [data-operator-route='all']`).click();
  await page.locator(`${CARD} [data-operator-route='all'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(5500);

  // ── the panel opens: the server gets ready before the first request ──
  await fake({ reset: true, pieceMs: 220 });
  await goto(page, "/dashboard");
  await openPanel(page);
  // (the route's first use on a stand is also its compile)
  let f = await fake();
  for (let i = 0; i < 60 && !f.chats.some((c) => c.maxTokens !== null); i++) {
    await page.waitForTimeout(1000);
    f = await fake();
  }
  const prime = f.chats.find((c) => c.maxTokens !== null);
  check("opening: the server asks the model one small question to get ready (the same model, no answer kept)", !!prime && prime.model === "gpt-6-luna" && prime.maxTokens === 16 && prime.stream === false, f.chats);
  check("opening: nothing is put in the conversation by it", (await page.locator("[aria-busy]").first().innerText()).includes("Hello.") === false);

  // ── a typed look-up, told as it happens ──
  let s = await typed(page, "What needs my attention today?");
  check("look-up: the live block is there the moment the request goes", s.liveAtOnce);
  check("look-up: it says what it is checking while it checks", s.running.some((x) => /^Checking · \S/.test(x)), s);
  check("look-up: the check is ticked when it ends", s.done.some((x) => /^Checked · \S/.test(x)), s);
  check("look-up: the answer appears a piece at a time", grows(s.words), s.words);
  check("look-up: the step shows well before the answer is over", s.ms.step !== null && s.ms.over !== null && s.ms.step < s.ms.over - 600, s.ms);
  const log = () => page.locator("[aria-busy]").first().innerText();
  const last = s.words[s.words.length - 1] ?? "";
  check("look-up: what was written is the answer left in the conversation", last.length > 8 && (await log()).replace(/\s+/g, " ").includes(last.replace(/\s+/g, " ").slice(0, 40)), { last, log: (await log()).slice(-300) });
  check("look-up: the live block is gone when the answer is in", (await page.locator("[data-operator-live]").count()) === 0);
  const line = await page.locator(SPEED).first().innerText().catch(() => "");
  check("look-up: the readout says how long the model was waited for before its first word", /model \d+\.\d s, \d+\.\d s of it before its first word, \d rounds?, gpt-6-luna/.test(line), line);
  f = await fake();
  const turnChats = f.chats.filter((c) => c.maxTokens === null);
  check("look-up: every round was asked as a stream", turnChats.length >= 2 && turnChats.every((c) => c.stream), turnChats);

  // A picture of a turn in the middle of it.
  {
    const box = await openPanel(page);
    await box.fill("What needs my attention today?");
    await box.press("Enter");
    await page.locator('[data-operator-step="running"]').first().waitFor({ timeout: 30_000 }).catch(() => {});
    await shot(page, "1-desk-checking");
    await page.locator("[data-operator-words]").first().waitFor({ timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(500);
    await shot(page, "2-desk-writing");
    await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 90_000 });
  }

  // ── a change: its read-back shows the moment it is planned ──
  s = await typed(page, "send the Smith roof proposal");
  check("change: it looks the proposal up first, and says so", s.running.some((x) => /^Checking · /.test(x)), s.running);
  check("change: getting the change ready is a step of its own", [...s.running, ...s.done].some((x) => /Send a proposal/.test(x)), s);
  check("change: the read-back is on the screen before the turn is over", /Smith/i.test(s.early), s.early);
  const doIt = page.getByRole("button", { name: /^Do it$/ });
  check("change: the card with Do it and Cancel is there at the end — once", (await doIt.count()) === 1, await doIt.count());
  await shot(page, "3-desk-readback");
  await page.getByRole("button", { name: /^Cancel$/ }).first().click();
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
  check("change: Cancel still calls it off", /won't do (it|any of it)/i.test(await log()), (await log()).slice(-200));

  // ── a request whose page went away still runs to its end ──
  {
    const first = await page.evaluate(async () => {
      const res = await fetch("/api/assistant/turn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Which proposals are unsigned?" }) });
      const reader = res.body!.getReader();
      const one = await reader.read();
      await reader.cancel();
      return { status: res.status, type: res.headers.get("content-type"), first: new TextDecoder().decode(one.value ?? new Uint8Array()).split("\n")[0] };
    });
    check("gone: the route answers a line at a time", first.status === 200 && /ndjson/.test(first.type ?? "") && /^\{"t":"step"/.test(first.first), first);
    await page.waitForTimeout(6000);
    await goto(page, "/dashboard");
    await openPanel(page);
    await page.waitForTimeout(1500);
    const text = (await log()).replace(/\s+/g, " ");
    const at = text.lastIndexOf("Which proposals are unsigned?");
    check("gone: the request and its answer are both in the conversation afterwards", at >= 0 && text.slice(at + 30).trim().length > 10, text.slice(-260));
  }

  // ── who may start a turn ──
  {
    const anon = await fetch(`${BASE}/api/assistant/turn`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "What's on tomorrow?" }) });
    check("gate: not signed in → refused", anon.status === 403, anon.status);
    const other = await ctx.request.post(`${BASE}/api/assistant/turn`, { headers: { "Content-Type": "application/json", Origin: "https://elsewhere.example" }, data: { text: "What's on tomorrow?" } });
    check("gate: asked from another site → refused, signed in or not", other.status() === 403, other.status());
    const empty = await ctx.request.post(`${BASE}/api/assistant/turn`, { headers: { "Content-Type": "application/json" }, data: { text: "   " } });
    check("gate: nothing asked → nothing started", empty.status() === 400, empty.status());
    const before = (await fake()).chats.length;
    const warm = await ctx.request.post(`${BASE}/api/assistant/turn`, { headers: { "Content-Type": "application/json" }, data: { warm: true } });
    await page.waitForTimeout(1500);
    check("ready: asked again within minutes, the model is not asked again", warm.status() === 200 && (await fake()).chats.length === before, { status: warm.status(), before, after: (await fake()).chats.length });
  }

  // ── a spoken turn: "One sec." the moment the look-up starts, then the answer ──
  if (WAV) {
    await fake({ reset: true, pieceMs: 220, text: "What needs my attention today?" });
    await goto(page, "/dashboard");
    await openPanel(page);
    await page.evaluate(() => {
      (window as unknown as { __plays: string[] }).__plays = [];
    });
    await page.getByRole("button", { name: /Talk to the AI Operator/ }).click();
    const spoken = page.locator(SPEED, { hasText: "from your last word" }).first();
    await spoken.waitFor({ timeout: 90_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const plays = await page.evaluate(() => (window as unknown as { __plays: string[] }).__plays);
    const ack = plays.findIndex((p) => p === "blob:audio/mpeg");
    const answer = plays.findIndex((p) => /\/api\/assistant\/speak\?t=/.test(p));
    check("talk: it says a made-ahead 'one sec' the moment the look-up starts", ack >= 0, plays);
    check("talk: … and the answer after it, once", answer > ack && plays.filter((p) => /\/api\/assistant\/speak\?t=/.test(p)).length === 1, plays);
    const st = await page.locator(SPEED).first().innerText().catch(() => "");
    check("talk: the answer's own sound is the one timed", /voice after \d+\.\d s/.test(st), st);
    await shot(page, "4-desk-spoken");
    await page.getByRole("button", { name: /Stop talking/ }).click().catch(() => {});
  } else console.log("skip talk (no QA_VOICE_WAV)");

  // ── the phone's sheet ──
  {
    await fake({ reset: true, pieceMs: 220 });
    const pctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const phone = watch(await pctx.newPage());
    await goto(phone, "/mobile-assistant-v1");
    await phone.getByRole("button", { name: "Type" }).first().click({ timeout: 60_000 });
    const seen = watchTurn(phone);
    await phone.getByPlaceholder("Type it…").fill("What needs my attention today?");
    await phone.getByRole("button", { name: "Send", exact: true }).click();
    await phone.locator('[data-operator-step="running"]').first().waitFor({ timeout: 30_000 }).catch(() => {});
    await shot(phone, "5-phone-checking");
    await phone.locator("[data-operator-words]").first().waitFor({ timeout: 30_000 }).catch(() => {});
    await phone.waitForTimeout(450);
    await shot(phone, "6-phone-writing");
    const wideMid = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const ps = await seen;
    check("phone: the sheet says what it is checking, ticks it, and writes the answer as it comes", ps.running.some((x) => /^Checking · /.test(x)) && ps.done.some((x) => /^Checked · /.test(x)) && grows(ps.words), ps);
    check("phone: nothing pushes the sheet sideways while it works", wideMid <= 1, wideMid);
    await phone.locator(".op-speed").waitFor({ timeout: 60_000 }).catch(() => {});
    check("phone: the answer is in, the live block gone", (await phone.locator("[data-operator-live]").count()) === 0 && /Speed test · answered in/.test(await phone.locator(".op-speed").innerText().catch(() => "")));
    await shot(phone, "7-phone-answered");
    await pctx.close();
  }

  // ── the way back: the API will not stream ──
  await fake({ reset: true, pieceMs: 150, refuseStream: true });
  await goto(page, "/dashboard");
  s = await typed(page, "What needs my attention today?");
  f = await fake();
  const kinds = f.chats.filter((c) => c.maxTokens === null).map((c) => (c.stream ? "stream" : "whole"));
  check("no streaming: refused as a stream, the round is asked whole — and the rest of the turn too", kinds[0] === "stream" && kinds[1] === "whole" && kinds.slice(2).every((k) => k === "whole"), kinds);
  check("no streaming: the answer still comes", (await log()).replace(/\s+/g, " ").split("What needs my attention today?").pop()!.trim().length > 10, (await log()).slice(-300));
  check("no streaming: the look-up is still shown as a step", [...s.running, ...s.done].some((x) => /^Check(ing|ed) · /.test(x)), s);
  await fake({ refuseStream: false });
  await typed(page, "What needs my attention today?");
  f = await fake();
  const after = f.chats.filter((c) => c.maxTokens === null).slice(kinds.length);
  check("no streaming: left alone for a while after a refusal", after.length >= 1 && after.every((c) => !c.stream), after);

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
