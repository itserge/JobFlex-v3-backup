// WALK — the AI Operator is shown only the tools a request needs, and the tool test that says what that costs
// (2026-12-02, part 2 of the owner's speed brief: "do not hand the model thousands of irrelevant tools at once",
// "do not compromise accuracy for speed"). Measured on production first: one round of the model takes 1.41 s with
// every tool shown and 0.67 s with the look-ups alone.
//
// Switched on in Settings → AI Operator (it is off until then): a plain look-up is answered in one round with only
// the look-up tools shown; a request for a change is shown the small groups and the heavy group its words point at,
// and is still read back; a model that cannot find its tool asks for more and gets it — twice at most, then
// everything is shown. Switched off, every request is shown every tool. Admin → AI Operator has the tool test:
// every tool's example sentences asked both ways, the model's first step only, nothing changed.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin), QA Co with a "Smith roof
// replacement" proposal, the fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL — its address
// here as QA_FAKE_OPENAI. QA_WALK_SHOTS = a folder for the pictures.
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

type Chat = { maxTokens: number | null; ahead: boolean; tools: number; more?: boolean; stream: boolean };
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
const log = async (page: Page) => (await page.locator("[aria-busy]").first().innerText()).replace(/\s+/g, " ");

/** One typed request in the panel, to its end; the readout under the answer. */
async function ask(page: Page, text: string): Promise<string> {
  const box = await openPanel(page);
  const answered = page.waitForResponse(isAsk, { timeout: 120_000 });
  await box.fill(text);
  await box.press("Enter");
  await answered;
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 90_000 });
  await page.waitForTimeout(300);
  return (await page.locator("[data-operator-speed]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
}

const CARD = "[data-operator-speed-card]";
async function setTools(page: Page, tools: "fit" | "all") {
  await goto(page, "/dashboard/settings?tab=assistant");
  await page.locator(CARD).waitFor({ timeout: 90_000 });
  await page.locator(`${CARD} [data-operator-engine='new']`).click();
  await page.locator(`${CARD} [data-operator-engine='new'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-voice='classic']`).click();
  await page.locator(`${CARD} [data-operator-voice='classic'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-route='short']`).click();
  await page.locator(`${CARD} [data-operator-route='short'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-tools='${tools}']`).click();
  await page.locator(`${CARD} [data-operator-tools='${tools}'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  // The person's own switches are read again every few seconds (lib/assistant/speed).
  await page.waitForTimeout(5500);
}

async function main() {
  await fake({ reset: true, pieceMs: 60 });
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1100 } });
  const page = watch(await ctx.newPage());

  // ── switched off: every tool, every request ──
  await setTools(page, "all");
  let words = (await page.locator(CARD).innerText()).replace(/\s+/g, " ");
  check("settings: fewer tools has its own switch, and off says it is the way before", /Fewer tools/.test(words) && /shown every tool on every request, as before/.test(words), words.slice(-500));
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(1500);
  await fake({ reset: true, pieceMs: 60 });
  await ask(page, "What needs my attention today?");
  let asked = await rounds();
  const everyTool = asked[0]?.tools ?? 0;
  check("off: the model is shown every tool", asked.length === 1 && everyTool >= 90, asked);

  // ── switched on ──
  await setTools(page, "fit");
  words = (await page.locator(CARD).innerText()).replace(/\s+/g, " ");
  check("settings: on says what it does, in plain words", /shown only the tools a request seems to need, and asks for more when none fits/.test(words), words.slice(-500));
  await shot(page, "1-settings");
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(1500);

  await fake({ reset: true, pieceMs: 60 });
  const readout = await ask(page, "What needs my attention today?");
  asked = await rounds();
  check("on, a plain look-up: one round, the look-up in hand, and only the look-up tools shown", asked.length === 1 && asked[0].ahead && asked[0].tools <= 17 && asked[0].tools < everyTool / 4, asked);
  check("…and the answer is in the conversation", (await log(page)).split("What needs my attention today?").pop()!.trim().length > 10 && /1 round[,)]/.test(readout), readout);

  await fake({ reset: true, pieceMs: 60 });
  await ask(page, "Send the Smith roof proposal");
  asked = await rounds();
  // (a walk run minutes after another finds that one's client and estimate still fresh: their groups show too)
  check("on, a change: shown the small groups and what its words and the last minutes point at — fewer than every tool, none asked for", asked.length >= 2 && asked.every((c) => c.tools < everyTool * 0.75 && c.tools >= 30 && !c.more), asked.map((c) => c.tools));
  const cancel = page.getByRole("button", { name: /^Cancel$/ }).last();
  check("…and it is still read back, waiting for a yes", await cancel.isVisible().catch(() => false));
  await cancel.click();
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });

  await fake({ reset: true, pieceMs: 60 });
  await ask(page, "Build a 12 by 16 deck with a roof for Sarah");
  asked = await rounds();
  check("on, an estimate: its words bring the estimators' tools in at once — nothing asked for", asked.length >= 1 && asked.every((c) => !c.more && c.tools < everyTool * 0.75), asked.map((c) => `${c.tools}${c.more ? " more" : ""}`));
  check("…and the deck is being built", /deck/i.test((await log(page)).split("Build a 12 by 16 deck with a roof for Sarah").pop() ?? ""), (await log(page)).slice(-200));
  await page.waitForTimeout(4000);

  // ── a model that cannot find its tool asks for more — and can never go round in circles ──
  await fake({ reset: true, pieceMs: 60 });
  await ask(page, "Tell everybody we start at 7 tomorrow");
  asked = await rounds();
  const mores = asked.filter((c) => c.more).length;
  // (by now the conversation holds a client and an estimate built a moment ago: their groups are shown too)
  check("asking for more: the first step saw a shorter list and asked for more", asked[0]?.more === true && asked[0].tools < everyTool * 0.75, asked.map((c) => `${c.tools}${c.more ? " more" : ""}`));
  check("…twice at most, then every tool is shown and there is nothing left to ask for", mores >= 1 && mores <= 2 && asked[asked.length - 1].tools >= everyTool - 1 && !asked[asked.length - 1].more, asked.map((c) => `${c.tools}${c.more ? " more" : ""}`));
  const after = (await log(page)).split("Tell everybody we start at 7 tomorrow").pop() ?? "";
  check("…and the request ends with an answer, never with 'too many steps'", after.trim().length > 5 && !/too many steps/i.test(after), after.slice(0, 200));

  // ── Admin → AI Operator: the request is listed with the way it took; the tool test ──
  await goto(page, "/admin/assistant");
  const latest = page.locator("[data-speed-requests='latest']");
  await latest.waitFor({ timeout: 120_000 });
  check("admin: the request that asked for more is listed with that step", /more_tools/.test((await latest.innerText()).replace(/\s+/g, " ")), (await latest.innerText()).slice(0, 300));
  const ways = page.locator("[data-speed-ways]");
  check("admin: requests are told apart by the way they took, the fitted list among them", (await ways.count()) === 1 && /fewer tools/.test(await ways.innerText()), await ways.innerText().catch(() => "no table"));

  const test = page.locator("[data-tool-test]");
  await test.waitFor({ timeout: 60_000 });
  await fake({ reset: true });
  await test.locator("[data-tool-test-run]").click();
  await page.locator("[data-tool-test='running']").waitFor({ timeout: 30_000 });
  await page.locator("[data-tool-test='done']").waitFor({ timeout: 280_000 });
  const allRight = (await test.locator("[data-tool-test-all]").innerText()).trim();
  const fitRight = (await test.locator("[data-tool-test-fit]").innerText()).trim();
  const of = (t: string) => Number(/of (\d+)/.exec(t)?.[1] ?? 0);
  check("tool test: every tool's example sentences were asked both ways", of(allRight) >= 100 && of(allRight) === of(fitRight), { allRight, fitRight });
  const testChats = (await fake()).chats;
  check("…the model's first step only: asked whole, never as a turn told as it happens", testChats.length >= 200 && testChats.every((c) => !c.stream), { n: testChats.length });
  check("…once with every tool shown, once with a fitted list", testChats.filter((c) => c.tools >= everyTool - 1).length >= 100 && testChats.filter((c) => c.tools < everyTool * 0.75).length >= 60, { all: testChats.filter((c) => c.tools >= everyTool - 1).length, fitted: testChats.filter((c) => c.tools < everyTool * 0.75).length });
  const sameStep = (await test.locator("[data-tool-test-same-count]").innerText()).trim();
  check("…the headline is on how many sentences the first step was the same both ways", /^\d+ of \d+$/.test(sameStep) && of(sameStep) === of(allRight), sameStep);
  check("…how many differ and how often it asked for more are told", /^\d+$/.test((await test.locator("[data-tool-test-lost]").innerText()).trim()) && /^\d+$/.test((await test.locator("[data-tool-test-more]").innerText()).trim()));
  check("…with every sentence where the two ways differ, or the note that they do not", (await test.locator("[data-tool-test-diffs] tbody tr").count()) > 0 || (await test.locator("[data-tool-test-same]").count()) === 1);
  await shot(page, "2-tool-test");
  await page.reload(NAV);
  await page.locator("[data-tool-test='done']").waitFor({ timeout: 120_000 });
  check("…and the last run is still there after the page is opened again", /Last run: .* on gpt-/.test((await page.locator("[data-tool-test]").innerText()).replace(/\s+/g, " ")));

  // ── who may run it; nothing it asked is anyone's conversation ──
  const out = await browser.newContext();
  const anon = await out.request.post(`${BASE}${TEST}`, { data: { test: "tools" } });
  check("gate: nobody signed out can run the tool test", anon.status() === 403, anon.status());
  await out.close();
  await goto(page, "/dashboard");
  await openPanel(page);
  await page.waitForTimeout(800);
  check("the tool test put nothing in the conversation", !/who's on the crew\?|which sub invoices are unpaid\?/i.test(await log(page)), (await log(page)).slice(-200));

  // Left as the walks before it expect: every tool shown.
  await setTools(page, "all");
  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
