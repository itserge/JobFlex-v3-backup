// WALK — every request to the AI Operator is timed stage by stage under one Trace ID (2026-12-02, the owner's brief:
// "measure the time of every stage … a unique Trace ID for every command … p50, p95 and p99 … a baseline before
// optimizing").
//
// A request made in the panel comes back with its Trace ID — in the X-Operator-Trace header and on the answer's last
// line — and the readout under the answer ends with it. The page then tells its own times for that request, once.
// Admin → AI Operator shows the request in its Speed section: counted, split into stages, checked against the
// targets, and listed by its Trace ID with what it did. A tap on Cancel is timed too. Nobody signed out can add
// times, a trace takes them only once, and nothing that is not a Trace ID is accepted.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin, on the new engine), QA Co with a
// "Smith roof replacement" proposal, the fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL —
// its address here as QA_FAKE_OPENAI. QA_WALK_SHOTS = a folder for the pictures.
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
const TRACE = /^op_[0-9a-f]{16}$/;
const TURN = "/api/assistant/turn";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const fake = async (set: Record<string, unknown>) => {
  await fetch(`${FAKE}/__fake/ears`, { method: "POST", body: JSON.stringify(set) });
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
async function openPanel(page: Page) {
  const box = page.getByPlaceholder(/Ask or tell JobFlex|Or type here/).first();
  if (!(await box.isVisible().catch(() => false))) await page.locator("button[aria-label^='AI Operator']").first().click();
  await box.waitFor({ timeout: 60_000 });
  return box;
}
const isAsk = (r: Response) => r.url().endsWith(TURN) && r.request().method() === "POST" && /"text"/.test(r.request().postData() ?? "");
const isTimes = (r: Response) => r.url().endsWith(TURN) && r.request().method() === "POST" && /"client"/.test(r.request().postData() ?? "");

/** One typed request: its Trace ID from the header, and the page's own report of its times — sent under the id the
 *  page read off the answer's last line (a streamed answer's body is the page's to read, not the walk's). */
async function ask(page: Page, text: string): Promise<{ header: string; line: string; times: { sent: Record<string, unknown>; ok: unknown } | null }> {
  const box = await openPanel(page);
  const answered = page.waitForResponse(isAsk, { timeout: 120_000 });
  const told = page.waitForResponse(isTimes, { timeout: 30_000 }).catch(() => null);
  await box.fill(text);
  await box.press("Enter");
  const res = await answered;
  const header = res.headers()["x-operator-trace"] ?? "";
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 90_000 });
  const t = await told;
  const times = t ? { sent: JSON.parse(t.request().postData() ?? "{}") as Record<string, unknown>, ok: ((await t.json().catch(() => ({}))) as { ok?: unknown }).ok } : null;
  return { header, line: typeof times?.sent.trace === "string" ? times.sent.trace : "", times };
}

async function main() {
  await fake({ reset: true, pieceMs: 60 });
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1100 } });
  const page = watch(await ctx.newPage());

  // The new engine and the way of talking before the live line (whatever an earlier run left): the readout shows.
  await goto(page, "/dashboard/settings?tab=assistant");
  const CARD = "[data-operator-speed-card]";
  await page.locator(CARD).waitFor({ timeout: 90_000 });
  await page.locator(`${CARD} [data-operator-engine='new']`).click();
  await page.locator(`${CARD} [data-operator-engine='new'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.locator(`${CARD} [data-operator-voice='classic']`).click();
  await page.locator(`${CARD} [data-operator-voice='classic'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(5500);

  // ── a look-up: its Trace ID comes back three ways ──
  await goto(page, "/dashboard");
  const a = await ask(page, "What needs my attention today?");
  check("look-up: the answer carries a Trace ID in its header", TRACE.test(a.header), a.header);
  check("look-up: …and the same one on its last line, where the page read it", a.line === a.header, a);
  const readout = (await page.locator("[data-operator-speed]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
  check("look-up: the readout under the answer ends with it", readout.endsWith(a.header) && /^Speed test · answered in/.test(readout), readout);
  check("look-up: the page then tells its own times for that request", a.times !== null && a.times.sent.trace === a.header, a.times);
  const client = (a.times?.sent.client ?? {}) as Record<string, unknown>;
  check("look-up: typed, so there is no wait after a last word — only how long the answer took to arrive", client.sentMs === null && typeof client.answeredMs === "number" && (client.answeredMs as number) > 0, client);
  check("look-up: the server kept them", a.times?.ok === true, a.times);
  await shot(page, "1-readout");

  // ── a change read back, then Cancel: both are requests, both are timed ──
  const b = await ask(page, "Send the Smith roof proposal");
  check("change: its own Trace ID, a different one", TRACE.test(b.header) && b.header !== a.header, b.header);
  const cancel = page.getByRole("button", { name: /^Cancel$/ }).last();
  await cancel.waitFor({ timeout: 30_000 });
  await cancel.click();
  await page.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
  await page.waitForTimeout(1500);

  // ── who may add times ──
  const again = await ctx.request.post(`${BASE}${TURN}`, { data: { trace: a.header, client: { answeredMs: 5 } } });
  check("times: a trace takes them once — a second telling changes nothing", again.status() === 200 && ((await again.json()) as { ok?: unknown }).ok === false);
  const junk = await ctx.request.post(`${BASE}${TURN}`, { data: { trace: "op_not-a-trace", client: { answeredMs: 5 } } });
  check("times: what is not a Trace ID is not taken", junk.status() === 200 && ((await junk.json()) as { ok?: unknown }).ok === false);
  const out = await browser.newContext();
  const anon = await out.request.post(`${BASE}${TURN}`, { data: { trace: b.header, client: { answeredMs: 5 } } });
  check("times: nobody signed out can add any", anon.status() === 403, anon.status());
  await out.close();

  // ── Admin → AI Operator → Speed ──
  await goto(page, "/admin/assistant");
  const speed = page.locator("[data-speed-card='ready']");
  await speed.waitFor({ timeout: 120_000 });
  await speed.locator("[data-speed-period='24h']").click();
  const n = Number((await speed.locator("[data-speed-n]").innerText()).trim());
  check("admin: the requests just made are counted", n >= 3, n);
  check("admin: a typical answer time is shown, measured", /\d/.test(await speed.locator("[data-speed-p50]").innerText()));
  const stages = (await speed.locator("[data-speed-stages]").innerText()).replace(/\s+/g, " ");
  check("admin: the time is split into its stages, the model's among them", /The AI model \(all its rounds\)/.test(stages) && /Who is asking/.test(stages) && /JobFlex's own work/.test(stages) && /Share of a typical request/i.test(stages), stages.slice(0, 200));
  const details = (await speed.locator("[data-speed-details]").innerText()).replace(/\s+/g, " ");
  check("admin: rounds of the model and database queries per request are told", /Rounds of the model per request \d/.test(details) && /Database queries per request \d+/.test(details), details.slice(0, 300));
  const voice = (await speed.locator("[data-speed-voice]").innerText()).replace(/\s+/g, " ");
  check("admin: the page's own clock is there for the request that told it", /From the request going out to the answer arriving \d/.test(voice), voice.slice(0, 300));
  const targets = speed.locator("[data-speed-targets]");
  check("admin: every target is listed with what was measured", (await targets.locator("[data-speed-target]").count()) === 5);
  // (the chip's words are capitalised by the page's style: read as written, not as shown)
  const voiceRow = ((await targets.locator("[data-speed-target='voice']").textContent()) ?? "").replace(/\s+/g, " ");
  const voiceCells = await targets.locator("[data-speed-target='voice'] td").allTextContents();
  const spokenTimed = Number((voiceCells[3] ?? "").trim());
  check("admin: a target nothing was measured for reads 'Not measured' — never 'Met'", spokenTimed === 0 ? /Not measured/.test(voiceRow) : /Met|Not met/.test(voiceRow) && !/Not measured/.test(voiceRow), voiceRow);
  const latest = speed.locator("[data-speed-requests='latest']");
  const rowOf = async (id: string) => ((await latest.locator("tr", { hasText: id }).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
  check("admin: the look-up is among the latest requests, by its Trace ID, with the tool it called", /today/.test(await rowOf(a.header)), await rowOf(a.header));
  check("admin: the change is listed with its two steps", /find → send_proposal/.test(await rowOf(b.header)), await rowOf(b.header));
  const newest = ((await latest.locator("tbody tr").first().textContent()) ?? "").replace(/\s+/g, " ");
  check("admin: the tap on Cancel is a timed request too — the newest one, answered without the model", /a yes, a no or an undo/.test(newest) && /\d+ queries/.test(newest), newest);
  check("admin: the week's slowest requests are listed too", (await speed.locator("[data-speed-requests='slowest'] tbody tr").count()) >= 1);
  check("admin: none of the words asked or answered are on the page", !/attention today|Smith roof/i.test(await speed.innerText()));
  await shot(page, "2-admin-speed");
  await speed.locator("[data-speed-period='30d']").click();
  check("admin: the month counts at least as many as the day", Number((await speed.locator("[data-speed-n]").innerText()).trim()) >= n);

  check("no errors in the browser's console", consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await browser.close();
  console.log(`\n${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
