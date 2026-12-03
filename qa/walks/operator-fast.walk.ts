// WALK — the AI Operator's short way to an answer, and the speed test that proves it (2026-12-02, part 2 of the
// owner's speed brief: "for simple commands use the shortest path", "show the real speed before and after").
//
// With the short way on, a plainly simple question is looked up at once and the model is asked ONE time, with the
// result in front of it; the page still shows what was checked. A change, or anything that is not a plain look-up,
// goes the long way untouched. Switched off, every request goes the long way. When the AI service will not take a
// look-up made ahead, the same request is asked again without it and the short way rests. Admin → AI Operator has a
// Speed test: eight everyday questions asked both ways, a row at a time, nothing put in the conversation; it is a
// platform admin's, from this site.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin), QA Co with a "Smith roof
// replacement" proposal, the fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL — its address
// here as QA_FAKE_OPENAI. QA_WALK_SHOTS = a folder for the pictures. Run it on a freshly started server: its last
// part leaves the short way resting for ten minutes.
import path from "node:path";
import { chromium, type Page, type Response } from "@playwright/test";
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
const TURN = "/api/assistant/turn";
const TEST = "/api/assistant/speed-test";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};

type Chat = { model: string; stream: boolean; maxTokens: number | null; ahead: boolean; tools: number; more?: boolean };
const fake = async (set?: Record<string, unknown>): Promise<{ chats: Chat[] }> => {
  const res = await fetch(`${FAKE}/__fake/ears`, set ? { method: "POST", body: JSON.stringify(set) } : undefined);
  return (await res.json()) as { chats: Chat[] };
};
/** The model's rounds since the fake was last reset — without the small getting-ready question. */
const rounds = async () => (await fake()).chats.filter((c) => c.maxTokens === null);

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
async function openPanel(page: Page) {
  const box = page.getByPlaceholder(/Ask or tell JobFlex|Or type here/).first();
  if (!(await box.isVisible().catch(() => false))) await page.locator("button[aria-label^='AI Operator']").first().click();
  await box.waitFor({ timeout: 60_000 });
  return box;
}
const isAsk = (r: Response) => r.url().endsWith(TURN) && r.request().method() === "POST" && /"text"/.test(r.request().postData() ?? "");

/** One typed request in the panel: the steps the page showed while it ran, and the readout under the answer. */
async function ask(page: Page, text: string): Promise<{ steps: string[]; readout: string }> {
  const box = await openPanel(page);
  const seen = page.evaluate(async () => {
    const out: string[] = [];
    const t0 = performance.now();
    let started = false;
    // No helper functions in here: the page is handed this text as it stands.
    while (performance.now() - t0 < 90_000) {
      const live = document.querySelector("[data-operator-live]");
      if (live) started = true;
      for (const el of document.querySelectorAll("[data-operator-step]")) {
        const line = (el.textContent ?? "").trim();
        if (line && !out.includes(line)) out.push(line);
      }
      if (started && !live) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    return out;
  });
  const answered = page.waitForResponse(isAsk, { timeout: 120_000 });
  await box.fill(text);
  await box.press("Enter");
  await answered;
  const steps = await seen;
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 90_000 });
  await page.waitForTimeout(300);
  const readout = (await page.locator("[data-operator-speed]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
  return { steps, readout };
}

const CARD = "[data-operator-speed-card]";
async function setWay(page: Page, way: "short" | "all", tools: "fit" | "all" = "all") {
  await goto(page, "/dashboard/settings?tab=assistant");
  await page.locator(CARD).waitFor({ timeout: 90_000 });
  await page.locator(`${CARD} [data-operator-engine='new']`).click();
  await page.locator(`${CARD} [data-operator-engine='new'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-voice='classic']`).click();
  await page.locator(`${CARD} [data-operator-voice='classic'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-route='${way}']`).click();
  await page.locator(`${CARD} [data-operator-route='${way}'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-tools='${tools}']`).click();
  await page.locator(`${CARD} [data-operator-tools='${tools}'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  // The person's own switches are read again every few seconds (lib/assistant/speed).
  await page.waitForTimeout(5500);
}

async function main() {
  await fake({ reset: true, pieceMs: 80 });
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1100 } });
  const page = watch(await ctx.newPage());

  // ── the switch ──
  await setWay(page, "short");
  const words = (await page.locator(CARD).innerText()).replace(/\s+/g, " ");
  check("settings: the short way has its own switch, and says what it does in plain words", /Short way/.test(words) && /looked up at once and the AI is asked one time instead of two/.test(words), words.slice(-400));
  await shot(page, "1-settings");

  // ── a plain look-up, the short way ──
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(1500);
  await fake({ reset: true, pieceMs: 80 });
  let a = await ask(page, "What needs my attention today?");
  let asked = await rounds();
  check("short way: the model is asked once", asked.length === 1, asked);
  check("…with the look-up already in front of it", asked[0]?.ahead === true, asked);
  check("…and the page still shows what was checked, ticked", a.steps.some((x) => /^Check(ing|ed) · Today/.test(x)), a.steps);
  check("…the readout says one round", /1 round[,)]/.test(a.readout), a.readout);
  const log = async () => (await page.locator("[aria-busy]").first().innerText()).replace(/\s+/g, " ");
  check("…and the answer is in the conversation", (await log()).split("What needs my attention today?").pop()!.trim().length > 10, (await log()).slice(-300));
  await shot(page, "2-short-way");

  await fake({ reset: true, pieceMs: 80 });
  a = await ask(page, "What's on tomorrow?");
  asked = await rounds();
  check("short way: tomorrow's schedule too — once, look-up in hand", asked.length === 1 && asked[0].ahead === true && a.steps.some((x) => /Schedule/.test(x)), { asked, steps: a.steps });

  // ── a change is never guessed at ──
  await fake({ reset: true, pieceMs: 80 });
  a = await ask(page, "Send the Smith roof proposal");
  asked = await rounds();
  check("a change: nothing is looked up ahead — the model reads the request as before", asked.length >= 2 && asked.every((c) => !c.ahead), asked);
  const cancel = page.getByRole("button", { name: /^Cancel$/ }).last();
  check("…and it is still read back, waiting for a yes", await cancel.isVisible().catch(() => false));
  await cancel.click();
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });

  // ── switched off: the long way ──
  await setWay(page, "all");
  await goto(page, "/dashboard");
  await fake({ reset: true, pieceMs: 80 });
  a = await ask(page, "What needs my attention today?");
  asked = await rounds();
  check("switched off: two rounds, nothing looked up ahead", asked.length === 2 && asked.every((c) => !c.ahead), asked);
  check("…the readout says two rounds", /2 rounds[,)]/.test(a.readout), a.readout);
  await setWay(page, "short");

  // ── the speed test ──
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(800);
  const before = await log();
  await goto(page, "/admin/assistant");
  const test = page.locator("[data-speed-test]");
  await test.waitFor({ timeout: 120_000 });
  await fake({ reset: true, pieceMs: 40 });
  await test.locator("[data-speed-test-run]").click();
  await page.locator("[data-speed-test='running']").waitFor({ timeout: 30_000 });
  const during = (await test.locator("[data-speed-test-run]").innerText()).trim();
  check("speed test: the button says it is asking, and how far it is", /Asking… \d+ of 24/i.test(during), during);
  await page.locator("[data-speed-test='done']").waitFor({ timeout: 240_000 });
  const rowsEl = test.locator("[data-speed-test-rows] tbody tr");
  check("speed test: eight questions, each asked three ways", (await rowsEl.count()) === 8 && (await rowsEl.first().locator("td").count()) === 5);
  check("…seven of them looked up ahead on the short way, one left for the model to read", (await test.locator("[data-speed-test-row='ahead']").count()) === 7 && (await test.locator("[data-speed-test-row='plain']").count()) === 1, await test.locator("[data-speed-test-row='ahead']").count());
  const first = ((await rowsEl.first().textContent()) ?? "").replace(/\s+/g, " ");
  check("…a plain look-up: two rounds the long way, one the short way with the look-up made ahead", /2 rounds/.test(first) && /1 round · ahead/.test(first), first);
  check("…with what was saved, and what it looked up", /\d+% less|the same|\d+% more/.test(first) && /today/.test(first), first);
  const long = (await test.locator("[data-speed-test-long]").innerText()).trim();
  const short = (await test.locator("[data-speed-test-short]").innerText()).trim();
  check("…typical times for both ways are shown, measured", /\d/.test(long) && /\d/.test(short), { long, short });
  const testChats = await rounds();
  // (a look-up in hand that did not settle the question is followed by the model's own: its next round carries it too)
  check("…asked with the model for real: every way, the short one with look-ups in hand", testChats.length >= 30 && testChats.filter((c) => c.ahead).length >= 7, { n: testChats.length, ahead: testChats.filter((c) => c.ahead).length });
  // The third way: the short way with only the tools the request needs shown.
  const fitted = testChats.filter((c) => c.tools <= 45);
  const allTools = testChats.filter((c) => c.tools >= 90);
  check("…and the short way asked again with only the tools each request needs shown", fitted.length >= 8 && allTools.length >= 15 && fitted.filter((c) => c.ahead).length >= 7 && fitted.filter((c) => c.ahead).every((c) => c.tools <= 17), { fitted: fitted.length, all: allTools.length, sizes: [...new Set(fitted.map((c) => c.tools))] });
  const roundAll = (await test.locator("[data-speed-test-round-all]").innerText()).trim();
  const roundFit = (await test.locator("[data-speed-test-round-fit]").innerText()).trim();
  check("…one round with all the tools against one with fewer, both measured, and the plain look-ups with both on", /\d/.test(roundAll) && /\d/.test(roundFit) && /\d/.test((await test.locator("[data-speed-test-fit]").innerText()).trim()), { roundAll, roundFit });
  const third = ((await rowsEl.first().locator("td").nth(3).textContent()) ?? "").replace(/\s+/g, " ");
  check("…the third column says how it was asked: one round, the look-up in hand, how many tools were shown", /1 round · ahead · \d+ tools/.test(third), third);
  check("…and what the AI read per round is told for both", /tokens with all its tools/.test((await test.locator("[data-speed-test-reads]").innerText()).replace(/\s+/g, " ")));
  check("…the last run is said under the title", /Last run: .* on gpt-/.test((await test.innerText()).replace(/\s+/g, " ")));
  await shot(page, "3-speed-test");
  await page.reload(NAV);
  await page.locator("[data-speed-test='done']").waitFor({ timeout: 120_000 });
  check("…and is still there after the page is opened again", (await page.locator("[data-speed-test-rows] tbody tr").count()) === 8);
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(800);
  check("…nothing it asked is in the conversation", (await log()) === before || !/How was last week\?/.test(await log()), (await log()).slice(-200));

  // ── who may run it ──
  const out = await browser.newContext();
  const anon = await out.request.post(`${BASE}${TEST}`);
  check("gate: nobody signed out can run the speed test", anon.status() === 403, anon.status());
  await out.close();
  const other = await ctx.request.post(`${BASE}${TEST}`, { headers: { origin: "https://example.com" } });
  check("gate: not from another site, signed in or not", other.status() === 403, other.status());

  // ── the AI service will not take a look-up made ahead ──
  await fake({ reset: true, pieceMs: 60, refuseAhead: true });
  a = await ask(page, "How much did we make last month?");
  asked = await rounds();
  check("refused: the first try carried the look-up and was refused", asked[0]?.ahead === true, asked);
  // (refused as a stream it is tried whole, as any refused round is — refused again, the look-up is dropped)
  const without = asked.findIndex((c) => !c.ahead);
  check("…the same request is asked again without it, and answered the long way", without >= 1 && asked.length - without === 2 && asked.slice(without).every((c) => !c.ahead) && /2 rounds[,)]/.test(a.readout), { asked, readout: a.readout });
  check("…as a stream, like any other: the refusal is not held against streaming", asked.slice(without).every((c) => c.stream), asked);
  check("…the answer still comes", (await log()).split("How much did we make last month?").pop()!.trim().length > 10, (await log()).slice(-300));
  await fake({ reset: true, pieceMs: 60 });
  await ask(page, "What needs my attention today?");
  asked = await rounds();
  check("…and the short way is left alone for a while after it", asked.length === 2 && asked.every((c) => !c.ahead), asked);

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
