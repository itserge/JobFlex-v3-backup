// WALK — the speaking voice after January 6 (2026-12-09, lib/sdk/speech). OpenAI shuts gpt-4o-mini-tts down on
// 2027-01-06; the voice is now made by its named replacement (gpt-realtime-2.1-mini), else gpt-audio-1.5, else the
// old voice until its last day — for platform admins first.
//
// Signed in as qa@acme.test (QA Co's owner and a platform admin on the stand):
//   · Admin → AI models: the voice's card shows the new voice for admins and the old one for everyone else, the switch
//     on "Only platform admins"; "Hear the new voice" plays one sentence of the new voice — the stand-in's realtime
//     socket spoke it, and it says it was read as written; Everyone → Save → saved; back to admins.
//   · the AI Operator's voice (GET streams, POST whole): a WAV from the new voice;
//   · with the realtime socket refusing: gpt-audio-1.5 speaks instead (an mp3);
//   · the AI desk's "Hear it": the greeting in the new voice.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin), OPENAI_BASE_URL on the stand-in
// (qa/fixtures/assistant-fake-openai.ts — its realtime socket and /__fake/speech) and QA_FAKE_OPENAI = its address,
// OPENAI_API_KEY set to anything. QA_WALK_SHOTS = a folder for the pictures.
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
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
type Spoke = { way: "realtime" | "chat" | "old"; text: string };
const spoke = async (body?: unknown): Promise<Spoke[]> => (await fetch(`${FAKE}/__fake/speech`, body ? { method: "POST", body: JSON.stringify(body) } : undefined)).json() as Promise<Spoke[]>;
const flat = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
// (textContent: the admin page upper-cases labels and buttons in CSS)

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource|WebGL|THREE\.|NotAllowedError|play\(\) request/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));
  return page;
}

async function main() {
  await spoke({ reset: true, refuse: false });
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, storageState: authFile("owner") });
  const page = watch(await ctx.newPage());

  // ── Admin → AI models ──
  await page.goto(`${BASE}/admin/ai-models`, NAV);
  const card = page.locator('[data-ai-group="voice"]');
  await card.waitFor({ timeout: 180_000 });
  const words = flat(await card.textContent());
  check("the voice's card: the new voice for platform admins, the old one for everyone else, being tried", /The voice for platform admins/.test(words) && /gpt-realtime-2\.1-mini/.test(words) && /The voice for everyone else\s*gpt-4o-mini-tts/.test(words) && /Being tried — platform admins hear gpt-realtime-2\.1-mini/.test(words), words.slice(0, 500));
  check("…the switch is on “Only platform admins” and says Jan 6 moves everyone", (await page.locator("[data-ai-voice]").getAttribute("data-voice-mode")) === "admins" && /On Jan 6 everyone moves by itself/.test(words));
  const hearBtn = page.locator("[data-ai-voice-hear]");
  check("the button that spends money says so", /costs under 1 cent/.test(flat(await hearBtn.textContent())));
  await hearBtn.click();
  const heard = page.locator("[data-ai-voice-heard]");
  await heard.waitFor({ timeout: 60_000 }).catch(() => {});
  const heardWords = flat(await heard.textContent().catch(() => ""));
  const log1 = await spoke();
  check("“Hear the new voice”: the new voice spoke it — the realtime model, read as written, with its sound to play", (await heard.getAttribute("data-model").catch(() => null)) === "gpt-realtime-2.1-mini" && /100% of the words read as written/.test(heardWords) && (await heard.locator("audio").count()) === 1 && log1.some((x) => x.way === "realtime" && /The Smith deck is ready/.test(x.text)), { heardWords, log1 });
  await card.scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "01-voice-card");
  await page.locator("[data-ai-voice] button[aria-pressed]", { hasText: /^Everyone$/ }).click();
  await page.locator("[data-ai-voice-save]").click();
  await page.locator("[data-ai-voice-saved]").waitFor({ timeout: 30_000 }).catch(() => {});
  check("Everyone → Save: saved, and the card says everyone hears the new voice", /Everyone hears the new voice now/.test(flat(await page.locator("[data-ai-voice-saved]").textContent().catch(() => ""))) && (await page.locator("[data-ai-voice]").getAttribute("data-voice-mode")) === "everyone" && /Moved — everyone hears gpt-realtime-2\.1-mini/.test(flat(await card.textContent())));
  await page.locator("[data-ai-voice] button[aria-pressed]", { hasText: /^Only platform admins$/ }).click();
  await page.locator("[data-ai-voice-save]").click();
  await page.waitForFunction(() => document.querySelector("[data-ai-voice]")?.getAttribute("data-voice-mode") === "admins", null, { timeout: 30_000 }).catch(() => {});
  check("…and back to “Only platform admins”", (await page.locator("[data-ai-voice]").getAttribute("data-voice-mode")) === "admins");

  // ── the AI Operator's voice ──
  await spoke({ reset: true });
  const get = await page.request.get(`${BASE}/api/assistant/speak?t=${encodeURIComponent("Your deck proposal went to Dana Lee.")}&n=1`);
  const getBody = await get.body();
  check("the Operator's voice, streamed: a WAV from the new voice", get.status() === 200 && /audio\/wav/.test(get.headers()["content-type"] ?? "") && getBody.subarray(0, 4).toString() === "RIFF" && getBody.length > 44, { status: get.status(), type: get.headers()["content-type"], len: getBody.length });
  const post = await page.request.post(`${BASE}/api/assistant/speak`, { data: { text: "Two jobs are on the schedule today." } });
  check("…and whole, for the phone's parts", post.status() === 200 && /audio\/wav/.test(post.headers()["content-type"] ?? ""), { status: post.status(), type: post.headers()["content-type"] });
  const log2 = await spoke();
  check("…both by the realtime model, nothing by the old voice", log2.filter((x) => x.way === "realtime").length === 2 && !log2.some((x) => x.way === "old"), log2);
  await spoke({ refuse: true, reset: true });
  const fall = await page.request.post(`${BASE}/api/assistant/speak`, { data: { text: "The crew is on site." } });
  check("the realtime model refuses: gpt-audio-1.5 speaks instead, an mp3", fall.status() === 200 && /audio\/mpeg/.test(fall.headers()["content-type"] ?? "") && (await spoke()).some((x) => x.way === "chat" && x.text === "The crew is on site."), { status: fall.status(), type: fall.headers()["content-type"] });
  await spoke({ refuse: false, reset: true });

  // ── the AI desk's "Hear it" ──
  await page.goto(`${BASE}/dashboard/phone?tab=settings&step=voice`, NAV);
  const hearDesk = page.locator("[data-desk-hear]").first();
  await hearDesk.waitFor({ timeout: 180_000 }).catch(() => {});
  if (await hearDesk.count()) {
    await hearDesk.click();
    for (let i = 0; i < 60 && !(await spoke()).length; i++) await page.waitForTimeout(500);
    const log3 = await spoke();
    check("the AI desk's “Hear it”: its greeting, in the new voice", log3.some((x) => x.way === "realtime" && x.text.length > 5), log3);
    await shot(page, "02-desk-hear");
  } else check("the AI desk's “Hear it” button is on its voice step", false, page.url());

  check("no errors in the pages' consoles", consoleErrors.length === 0, consoleErrors.slice(0, 4));
  await browser.close();
}

main()
  .catch((e) => {
    bad++;
    console.error(e);
  })
  .finally(() => {
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
