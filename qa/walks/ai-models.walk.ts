// WALK — Admin → AI models (2026-11-25): the page, the one-cent check, and THE SWITCH that moves the main AI off the
// model OpenAI shuts down on 2027-01-14.
//
// qa@acme.test is QA Co's owner and a platform admin on the stand — the founder's own situation. The stand-in for
// OpenAI (qa/fixtures/ai-models-fake-openai.ts) writes every chat request down, so the walk reads WHICH MODEL was
// asked and WHAT IT WAS SENT:
//   page      the four groups in the order they stop, the days left, what runs on what, and whether this key may
//             call each replacement (the stand-in refuses one, to see "cannot use it yet");
//   check     the button that spends money says so; its three requests pass, on the right models, in the shapes the
//             gpt-6 family accepts (no temperature, a tool only with its thinking off);
//   switch    admins only → an admin's SmartHelp question is answered by the new model and a contractor's by the
//             model before; everyone → the contractor's too; the model before → back, in one save;
//   refused   a model this key may not call is never switched to: the save says so and changes nothing;
//   phone     the page at 390 × 844 — no sideways scroll, buttons a thumb can hit; the console clean.
//
// "A contractor" is the same account with its admin flag taken off in the stand's database (tests sign in only as
// qa@acme.test); the server remembers who is an admin for a minute, so the walk waits that minute once.
//
// Wants on the stand: QA_BASE_URL, a SQLite DATABASE_URL, OPENAI_MODEL=gpt-4.1 (production's setting),
// OPENAI_BASE_URL on the stand-in and QA_FAKE_OPENAI=<its address>. Leaves the switch off.
import { execFileSync } from "node:child_process";
import { chromium, type Browser, type Page } from "@playwright/test";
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
const FAKE = (process.env.QA_FAKE_OPENAI || "").replace(/\/+$/, "");
const SHOTS = process.env.CAP_OUT || "";
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const dbFile = (() => {
  const u = process.env.DATABASE_URL || "";
  if (!u.startsWith("file:")) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
  return u.slice(5);
})();
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const KEY = "platform:ai-models";
const stored = () => {
  const raw = sql(`select cursor from SyncState where key = '${KEY}';`);
  return raw ? (JSON.parse(raw) as { mode: string; model: string; by: string | null }) : null;
};

type Seen = { model: string; temperature: boolean; seed: boolean; effort: string | null; tools: boolean; format: string | null; picture: boolean; refused: string | null };
const fake = async (path: string, body?: unknown) => {
  const r = await fetch(`${FAKE}${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
};
const seenLog = async () => (await fake("/__fake/log")) as Seen[];

const consoleErrors: string[] = [];
const NOISE = /Download the React DevTools|\[HMR\]|\[Fast Refresh\]|favicon|webpack-hmr|_next\/static\/.*\.map|Failed to load resource/i;
function watch(page: Page): Page {
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 300)}`));
  return page;
}
// The admin shell scrolls inside itself, so a "full page" picture is one screen: each card is pictured on its own.
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  const cards = page.locator("[data-ai-switch], [data-ai-group]");
  for (let i = 0; i < (await cards.count()); i++) await cards.nth(i).screenshot({ path: `${SHOTS}/${name}-card${i}.png` }).catch(() => {});
};

const root = (page: Page) => page.locator("[data-ai-models]");
async function openAdmin(page: Page) {
  await page.goto(`${BASE}/admin/ai-models`, NAV);
  await root(page).waitFor({ timeout: 120_000 });
}
/** Picks who gets the new model and which one, saves, and waits for the answer (saved, or an error). */
async function setSwitch(page: Page, who: RegExp, model?: string): Promise<"saved" | "error" | "nothing"> {
  const card = page.locator("[data-ai-switch]");
  await card.getByRole("group", { name: "Who gets the new model" }).getByRole("button", { name: who }).click();
  if (model) await card.getByRole("group", { name: "Which new model" }).getByRole("button", { name: model, exact: true }).click();
  const save = page.locator("[data-ai-save]");
  if (await save.isDisabled()) return "nothing";
  await save.click();
  const done = page.locator("[data-ai-saved]");
  const err = page.locator("[data-ai-error]");
  await Promise.race([done.waitFor({ timeout: 60_000 }), err.waitFor({ timeout: 60_000 })]).catch(() => {});
  return (await done.isVisible().catch(() => false)) ? "saved" : (await err.isVisible().catch(() => false)) ? "error" : "nothing";
}

// ── SmartHelp: one question, so one request reaches the model ───────────────────────────────────────────────────
const panelOf = (page: Page) => page.locator("aside[aria-labelledby]").filter({ has: page.getByRole("heading", { name: "SmartHelp" }) });
async function askSmartHelp(browser: Browser, question: string): Promise<Seen | null> {
  const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
  const page = watch(await ctx.newPage());
  try {
    await fake("/__fake/reset", {});
    await page.goto(`${BASE}/dashboard`, NAV);
    const skip = page.locator("[data-tour-root]").getByRole("button", { name: /^(Not now|Skip tour)$/ });
    if (await skip.waitFor({ timeout: 6_000 }).then(() => true, () => false)) {
      await skip.click();
      await page.locator("[data-tour-root]").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    }
    await page.locator('[data-tour="smarthelp"]:visible').first().click({ timeout: 60_000 });
    await panelOf(page).waitFor({ timeout: 30_000 });
    const box = panelOf(page).getByLabel("Ask SmartHelp a question");
    await box.fill(question);
    await box.press("Enter");
    // The request is what the walk reads: wait for it to be written down, not for the answer's wording.
    for (let i = 0; i < 90; i++) {
      const log = await seenLog();
      if (log.length) return log[log.length - 1];
      await page.waitForTimeout(500);
    }
    return null;
  } finally {
    await ctx.close();
  }
}

async function main() {
  if (!FAKE) throw new Error("This walk needs QA_FAKE_OPENAI (the stand-in's address).");
  const userId = sql(`select id from User where email = 'qa@acme.test';`);
  const adminWas = sql(`select isPlatformAdmin from User where id = '${userId}';`);
  const setAdmin = (on: boolean) => sql(`update User set isPlatformAdmin = ${on ? 1 : 0} where id = '${userId}';`);
  const cleanUp = () => {
    sql(`delete from SyncState where key = '${KEY}';`);
    setAdmin(adminWas === "1");
  };
  sql(`delete from SyncState where key = '${KEY}';`);
  setAdmin(true);
  await fake("/__fake/no", { models: ["gpt-realtime-2.1-mini"] });
  await fake("/__fake/reset", {});

  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    check("sign in as qa@acme.test", signed.ok, signed.note);
    if (!signed.ok) return;
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 } });
    const page = watch(await ctx.newPage());

    // ── The page ──────────────────────────────────────────────────────────────────────────────────────────────
    await openAdmin(page);
    check("the admin menu has the row, lit on its page", await page.locator('a[href="/admin/ai-models"]').first().isVisible());
    const groups = await page.locator("[data-ai-group]").evaluateAll((els) => els.map((e) => e.getAttribute("data-ai-group")));
    check("four groups, in the order they stop: voice, main AI, live calls, listening", groups.join() === "voice,main,calls,ears", groups);
    const days = await page.locator("[data-ai-days]").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-ai-days"))));
    check("each says its days left, the soonest first", days.length === 4 && days.every((d, i) => Number.isFinite(d) && (i === 0 || d >= days[i - 1])), days);
    const main = page.locator('[data-ai-group="main"]');
    const mainText = (await main.innerText()).replace(/\s+/g, " ");
    check("the main AI runs on gpt-4.1 here, as on production, and that stops Jan 14, 2027 → gpt-6-luna", /Everything that writes or reads words gpt-4\.1 Jan 14, 2027 gpt-6-luna/.test(mainText), mainText.slice(0, 400));
    check("with the switch never touched: ready to try, everyone on the model before", (await root(page).getAttribute("data-switch")) === "before" && /Ready to try/i.test(mainText) && /Never changed/.test(await page.locator("[data-ai-set]").innerText()), mainText.slice(0, 200));
    check("this key may call gpt-6-luna and gpt-6.1-sol", (await main.locator('[data-ai-target="gpt-6-luna"]').getAttribute("data-access")) === "yes" && (await main.locator('[data-ai-target="gpt-6.1-sol"]').getAttribute("data-access")) === "yes");
    const calls = page.locator('[data-ai-group="calls"]');
    check("a replacement this key may not call says so, in words", (await calls.locator('[data-ai-target="gpt-realtime-2.1-mini"]').getAttribute("data-access")) === "no" && /this account cannot use it yet/i.test(await calls.locator('[data-ai-target="gpt-realtime-2.1-mini"]').innerText()));
    const voiceText = (await page.locator('[data-ai-group="voice"]').innerText()).replace(/\s+/g, " ");
    // (2026-12-09, lib/sdk/speech: the voice moved — the new one for platform admins, the old one for everyone else until Jan 6)
    check("the speaking voice: the new voice for platform admins, the old one for everyone else, who hears it, and what happens if nothing is done", /The voice for platform admins/i.test(voiceText) && /gpt-realtime-2\.1-mini/i.test(voiceText) && /The voice for everyone else\s*gpt-4o-mini-tts/i.test(voiceText) && /Who hears the new voice/i.test(voiceText) && /If nothing is done:/.test(voiceText), voiceText.slice(0, 600));
    check("a use already on a model that is staying says so", /Staying/.test(await page.locator('[data-ai-group="ears"]').innerText()));
    check("opening the page asked the model nothing (no chat request)", (await seenLog()).length === 0);
    await shot(page, "1-page");

    // ── The one-cent check ────────────────────────────────────────────────────────────────────────────────────
    const checkBtn = page.locator("[data-ai-check]");
    check("the button that spends money says what it costs", /costs under 1 cent/i.test(await checkBtn.innerText()));
    await checkBtn.click();
    const results = page.locator("[data-ai-results]");
    await results.waitFor({ timeout: 90_000 });
    check("all three requests pass", (await results.getAttribute("data-passed")) === "3" && (await results.locator('[data-ok="yes"]').count()) === 3, await results.innerText());
    const log = await seenLog();
    const shape = log.find((r) => r.format === "json_schema");
    const tool = log.find((r) => r.tools);
    const pic = log.find((r) => r.picture);
    check("the schema answer: gpt-6-luna, no temperature, no seed, thinking brief", !!shape && shape.model === "gpt-6-luna" && !shape.temperature && !shape.seed && shape.effort === "low", shape);
    check("the tool call: gpt-6-luna with its thinking off", !!tool && tool.model === "gpt-6-luna" && tool.effort === "none" && !tool.temperature, tool);
    check("the picture: read by gpt-6.1-sol, not the small model", !!pic && pic.model === "gpt-6.1-sol" && !pic.temperature && pic.effort === "low", pic);
    check("exactly three requests, none refused", log.length === 3 && log.every((r) => !r.refused), log);
    await shot(page, "2-check");

    // ── The switch ────────────────────────────────────────────────────────────────────────────────────────────
    check("Save is off until something is changed", await page.locator("[data-ai-save]").isDisabled());
    check("admins only: saved", (await setSwitch(page, /only platform admins/)) === "saved" && /Platform admins now run on gpt-6-luna; everyone else stays on gpt-4\.1/.test(await page.locator("[data-ai-saved]").innerText()));
    const a = stored();
    check("the switch is one stored row: admins, gpt-6-luna, and who set it", a?.mode === "admins" && a?.model === "gpt-6-luna" && !!a?.by, a);
    check("the page says who is on what", (await root(page).getAttribute("data-switch")) === "admins" && /Being tried/i.test(await main.innerText()));
    await shot(page, "3-admins-only");

    setAdmin(false);
    const contractor = await askSmartHelp(browser, "How do I set up the AI desk?");
    check("admins only: a contractor's question is answered by the model before, sent what it always was", contractor?.model === "gpt-4.1" && contractor.temperature && contractor.effort === null && !contractor.refused, contractor);
    setAdmin(true);
    console.log("     (waiting 62 s: the server remembers who is an admin for a minute)");
    await page.waitForTimeout(62_000);
    const admin = await askSmartHelp(browser, "How do I set up the AI desk?");
    check("admins only: an admin's question is answered by the new model, with no temperature", admin?.model === "gpt-6-luna" && !admin.temperature && admin.effort === "low" && !admin.refused, admin);

    await openAdmin(page);
    check("everyone: saved", (await setSwitch(page, /New model — everyone/)) === "saved" && /Everyone now runs on gpt-6-luna/.test(await page.locator("[data-ai-saved]").innerText()));
    setAdmin(false);
    const all = await askSmartHelp(browser, "How do I set up the AI desk?");
    check("everyone: a contractor's question is answered by the new model too", all?.model === "gpt-6-luna" && !all.temperature && !all.refused, all);
    setAdmin(true);
    await openAdmin(page);
    check("the page reads “Moved”", /Moved — everyone runs on gpt-6-luna/i.test(await main.innerText()));

    // ── A model this key may not call ─────────────────────────────────────────────────────────────────────────
    await fake("/__fake/no", { models: ["gpt-realtime-2.1-mini", "gpt-6.1-sol"] });
    const refused = await setSwitch(page, /New model — everyone/, "gpt-6.1-sol");
    check("a model this key may not call is not switched to: the page says why", refused === "error" && /cannot use gpt-6\.1-sol yet, so nothing was changed/.test(await page.locator("[data-ai-error]").innerText()));
    check("…and the stored switch is untouched", stored()?.model === "gpt-6-luna" && stored()?.mode === "everyone", stored());
    await fake("/__fake/no", { models: ["gpt-realtime-2.1-mini"] });

    // ── Back, in one save ─────────────────────────────────────────────────────────────────────────────────────
    await openAdmin(page);
    check("the model before: saved", (await setSwitch(page, /^Model before$/)) === "saved" && /Everyone runs on gpt-4\.1/.test(await page.locator("[data-ai-saved]").innerText()));
    const back = await askSmartHelp(browser, "How do I set up the AI desk?");
    check("one save brings the model before back, for an admin too", back?.model === "gpt-4.1" && back.temperature && !back.refused, back);

    // ── A phone ───────────────────────────────────────────────────────────────────────────────────────────────
    const phoneCtx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const phone = watch(await phoneCtx.newPage());
    await openAdmin(phone);
    // The admin shell scrolls inside itself, so the document's own width proves nothing: every part of the page is measured.
    const past = await phone.evaluate(() =>
      [...document.querySelectorAll("[data-ai-models], [data-ai-models] *")]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter((x) => x.r.width > 0 && x.r.right > window.innerWidth + 1)
        .slice(0, 5)
        .map((x) => `${x.el.tagName.toLowerCase()}.${(x.el.getAttribute("class") ?? "").slice(0, 40)} → ${Math.round(x.r.right)}`),
    );
    check("phone: nothing on the page reaches past the screen's edge", past.length === 0, past);
    const small = await phone.locator("[data-ai-models] button:visible").evaluateAll((els) => els.map((e) => ({ t: (e.textContent ?? "").trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter((b) => b.h < 44));
    check("phone: every button is at least 44 px tall", small.length === 0, small);
    check("phone: a group's rows carry their own labels", await phone.locator('[data-ai-group="main"] [role="row"]').nth(1).evaluate((el) => getComputedStyle(el.querySelector('[role="cell"]:nth-child(2)')!, "::before").content.includes("Runs on today")));
    await shot(phone, "4-phone");
    await phoneCtx.close();

    check("the console stayed clean", consoleErrors.length === 0, consoleErrors.slice(0, 5));
    await ctx.close();
  } finally {
    cleanUp();
    await browser.close();
  }
}

main()
  .then(() => {
    console.log(bad ? `\n${bad} check(s) FAILED (${good} ok)` : `\nall ${good} checks passed`);
    process.exit(bad ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
