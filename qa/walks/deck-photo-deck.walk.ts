// WALK — AI Photo to Deck in Deck Studio (owner, 2026-11-20: "a contractor uploads a photograph of a desired deck,
// confirms the essential dimensions, and JobFlex automatically creates a similar, fully editable 3D deck inside the
// existing Deck Studio … only for admin Deck Studio to test after it's done").
//
// The button in the studio's top bar; the window: a file that is not a JPG/PNG/WEBP refused in words, a picture with no
// deck in it refused, the reference photo shown, the note, Generate and its progress; the size step: the note's sizes
// taken as said, an estimate named so, an empty box refused; the deck built in the studio's own 3D with the photo over
// its corner, the line above the picture saying it is not confirmed; "Back to my deck" and the photo's deck opened again
// from the drafts; a proposal asked for before the design is confirmed opens the review instead; the review (its
// lists, Confirm); a size changed by hand and the price following; the window on a phone with no sideways scroll.
// WHICH AI READ THE PHOTO is said to a platform admin only (owner, 2026-11-21: "Don't show it to users"): the admin
// sees it on the size step and in the review.
// WALK_ROLE=member: the same studio for an account that is not a platform admin — no button; and a deck made from a
// photo (the admin walk's, run first on the same stand) opens with its strip and its review, and nothing of the reader.
//
// THE READ IS REAL: the stand's server needs an Anthropic key (ANTHROPIC_API_KEY) — two reads a walk, a few cents each.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin for the default role), PD_PHOTO = a
// photo of a deck (JPG/PNG/WEBP; not in the repo), QA_WALK_SHOTS = a folder for the pictures.
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile } from "../lib/roles";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 180_000 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const PHOTO = process.env.PD_PHOTO || "";
const ROLE = process.env.WALK_ROLE === "member" ? "member" : "admin";
const NOTE = "Create a deck similar to this photograph. Make it 16 feet wide and 12 feet deep, with composite decking, black railings, and stairs on the right side.";
const shot = async (page: Page, name: string, full = false) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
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
async function open(browser: Browser, phone = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: authFile("owner"), ...(phone ? PHONE : { viewport: { width: 1440, height: 900 } }) });
  return { ctx, page: watch(await ctx.newPage()) };
}
async function goto(page: Page, url: string) {
  await page.goto(`${BASE}${url}`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 2500 }).catch(() => {});
  await page.locator(".v1-top").first().waitFor({ timeout: 180_000 });
}
const text = async (page: Page, sel: string) => ((await page.locator(sel).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
/** The size line over the 3D — its words only (lib/deck/steadyFacts lays an unseen copy of it under them). */
const facts = (page: Page) => text(page, "[data-deck-view-facts] .v1-view-facts-words");
const price = async (page: Page) => Number((await text(page, "[data-v1-price]")).replace(/[^0-9.]/g, ""));
/** A picture with no deck in it: a sky and a red ball, drawn in the browser. */
async function noDeckPicture(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const g = c.getContext("2d")!;
    const sky = g.createLinearGradient(0, 0, 0, 480);
    sky.addColorStop(0, "#5b9bd5");
    sky.addColorStop(1, "#cfe3f5");
    g.fillStyle = sky;
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = "#c0392b";
    g.beginPath();
    g.arc(320, 240, 90, 0, Math.PI * 2);
    g.fill();
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  return Buffer.from(data, "base64");
}

async function member(browser: Browser) {
  const { ctx, page } = await open(browser);
  await goto(page, "/dashboard/deck-estimator");
  check("not a platform admin: the studio opens with no AI Photo to Deck button", (await page.locator("[data-photo-deck-open]").count()) === 0);
  await shot(page, "pd-member-1440");
  // A deck an admin made from a photo, opened by the shop's own user: the strip and the review, and not a word of
  // which AI read it (the admin walk leaves that deck first among the drafts).
  await page.locator("[data-deck-drafts]").click();
  const drafts = page.locator("[data-deck-draft]");
  await drafts.first().waitFor({ timeout: 30_000 }).catch(() => {});
  const ids = await drafts.evaluateAll((els) => els.map((e) => e.getAttribute("data-deck-draft") ?? ""));
  let found = false;
  for (const id of ids.slice(0, 6)) {
    await goto(page, `/dashboard/deck-estimator?draft=${id}`);
    found = await page.locator("[data-photo-deck-strip]").waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    if (found) break;
  }
  check("a deck made from a photo is among the drafts (run the admin walk first on this stand)", found, ids.length);
  if (found) {
    await page.waitForTimeout(1500);
    const stripWords = await text(page, "[data-photo-deck-strip]");
    check("…its strip says Made from a photo, and nothing of which AI read it", /Made from a photo/.test(stripWords) && !/read by|claude|gpt|openai/i.test(stripWords) && (await page.locator("[data-photo-deck-strip-reader]").count()) === 0, stripWords);
    await page.locator("[data-photo-deck-review-open]").click();
    const review = page.locator("[data-photo-deck-review]");
    await review.waitFor({ timeout: 10_000 });
    const reviewWords = ((await review.textContent()) ?? "").replace(/\s+/g, " ");
    check("…and its review names no model and no server key", (await page.locator("[data-photo-deck-review-reader]").count()) === 0 && !/read by|not Claude|gpt-|claude-|OpenAI|ANTHROPIC/i.test(reviewWords), reviewWords.slice(0, 200));
    await shot(page, "pd-member-review-1440");
  }
  await ctx.close();
}

async function admin(browser: Browser) {
  if (!PHOTO || !fs.existsSync(PHOTO)) throw new Error("PD_PHOTO: a photo of a deck to read");
  const { ctx, page } = await open(browser);
  await goto(page, "/dashboard/deck-estimator");
  const btn = page.locator("[data-photo-deck-open]");
  check("an admin's studio: AI Photo to Deck in the top bar", (await btn.count()) === 1 && /AI Photo to Deck/.test((await btn.textContent()) ?? ""));
  const before = await price(page);
  await btn.click();
  const dlg = page.locator("[data-photo-deck-dialog]");
  await dlg.waitFor();
  check("the window opens on the photo step; Generate waits for a photo", (await dlg.getAttribute("data-photo-deck-step")) === "pick" && (await page.locator("[data-photo-deck-generate]").isDisabled()));
  await shot(page, "pd-1-window-1440");

  // A file that is not a picture of the kinds taken.
  await page.locator("[data-photo-deck-file]").setInputFiles({ name: "deck.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a....") });
  check("a GIF is refused in words, before anything is sent", /JPG, PNG or WEBP/.test(await text(page, "[data-photo-deck-error]")), await text(page, "[data-photo-deck-error]"));

  // A picture with no deck in it: read, and refused.
  await page.locator("[data-photo-deck-file]").setInputFiles({ name: "sky.jpg", mimeType: "image/jpeg", buffer: await noDeckPicture(page) });
  await page.locator("[data-photo-deck-preview] img").waitFor();
  await page.locator("[data-photo-deck-generate]").click();
  check("Generate shows its progress in words", /Looking at the deck|Reading/.test(await text(page, "[data-photo-deck-busy]")));
  await page.locator("[data-photo-deck-error]").waitFor({ timeout: 240_000 });
  check("a picture with no deck in it is refused in words; nothing is built", /can't find a deck/i.test(await text(page, "[data-photo-deck-error]")) && (await page.locator("[data-photo-deck-strip]").count()) === 0, await text(page, "[data-photo-deck-error]"));

  // The deck photo and the note.
  await page.locator("[data-photo-deck-change]").click();
  await page.locator("[data-photo-deck-file]").setInputFiles(PHOTO);
  await page.locator("[data-photo-deck-preview] img").waitFor();
  const shown = await page.locator("[data-photo-deck-preview] img").evaluate((img: HTMLImageElement) => img.naturalWidth);
  check("the photo is shown as it will be sent (at most 1,800 px)", shown > 200 && shown <= 1800, shown);
  await page.locator("[data-photo-deck-ask]").fill(NOTE);
  await shot(page, "pd-2-photo-and-note-1440");
  const t0 = Date.now();
  await page.locator("[data-photo-deck-generate]").click();
  await page.locator("[data-photo-deck-sizes]").waitFor({ timeout: 240_000 });
  console.log(`     (read in ${Math.round((Date.now() - t0) / 1000)} s)`);
  check("read: the size step, with what was seen", (await dlg.getAttribute("data-photo-deck-step")) === "sizes" && (await text(page, "[data-photo-deck-saw]")).length > 20);
  const readBy = await text(page, "[data-photo-deck-read-by], [data-photo-deck-not-claude]");
  check("an admin is told which AI read it, on the size step", /Read by |Claude/.test(readBy), readBy);
  const w = page.locator("[data-photo-deck-size='width']");
  const d = page.locator("[data-photo-deck-size='depth']");
  const h = page.locator("[data-photo-deck-size='height']");
  check("the note's sizes are taken as said: 16 ft by 12 ft", (await w.inputValue()) === "16" && (await d.inputValue()) === "12", [await w.inputValue(), await d.inputValue()]);
  const hv = await h.inputValue();
  const estimate = (await page.locator("[data-photo-deck-estimate='height']").count()) === 1;
  check("the height: an estimate named so, or an empty box to type — never an unmarked guess", (hv !== "" && estimate) || (hv === "" && !estimate), { hv, estimate });
  await shot(page, "pd-3-sizes-1440");
  await w.fill("");
  await page.locator("[data-photo-deck-build]").click();
  check("an empty size is refused, the box named", /width/i.test(await text(page, "[data-photo-deck-error]")) && (await w.getAttribute("aria-invalid")) === "true");
  await w.fill("16");
  if (hv === "") await h.fill("36");
  await page.locator("[data-photo-deck-build]").click();
  await dlg.waitFor({ state: "detached", timeout: 60_000 });

  // The deck, in the studio's own 3D.
  const strip = page.locator("[data-photo-deck-strip]");
  await strip.waitFor();
  await page.waitForTimeout(2500);
  check("built: the line above the picture says it is made from a photo, not confirmed yet", (await strip.getAttribute("data-photo-deck-confirmed")) === "no" && /Made from a photo/.test(await text(page, "[data-photo-deck-strip]")));
  check("the reference photo over the corner of the 3D", await page.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>("[data-photo-deck-pip] img"); return !!i && i.complete && i.naturalWidth > 0; }, undefined, { timeout: 30_000 }).then(() => true).catch(() => false));
  check("the 3D says the size confirmed: 16 by 12", /16.*12/.test(await facts(page)), await facts(page));
  const built = await price(page);
  check("the studio priced it (its own estimate)", built > 1000 && built !== before, { before, built });
  await shot(page, "pd-4-built-1440");

  // Saved by itself; back to the deck that was open; the photo's deck opened again from the drafts.
  await page.waitForTimeout(4000);
  await page.locator("[data-photo-deck-undo]").click();
  await page.waitForTimeout(800);
  check("Back to my deck: the deck that was open before, with nothing of the photo", (await strip.count()) === 0);
  await page.locator("[data-deck-drafts]").click();
  await page.locator("[data-deck-draft]").first().waitFor({ timeout: 30_000 });
  const draftId = await page.locator("[data-deck-draft]").first().getAttribute("data-deck-draft");
  await goto(page, `/dashboard/deck-estimator?draft=${draftId}`);
  await strip.waitFor({ timeout: 60_000 });
  check("the photo's deck opens again from the drafts: photo, notes and all", (await strip.getAttribute("data-photo-deck-confirmed")) === "no" && /16.*12/.test(await facts(page)));
  const loaded = await page
    .waitForFunction(() => { const i = document.querySelector<HTMLImageElement>("[data-photo-deck-pip] img"); return !!i && i.complete && i.naturalWidth > 0; }, undefined, { timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  check("…its reference photo comes back from the shop's private files", loaded);

  // A proposal before the design is confirmed: the review, not the proposal.
  await page.locator("[data-v1-foot-convert]").click();
  const review = page.locator("[data-photo-deck-review]");
  await review.waitFor({ timeout: 10_000 });
  check("Save as proposal before the design is confirmed opens the review, asking for it", /confirm the design first/.test(await text(page, "[data-photo-deck-ask-confirm]")) && /deck-estimator/.test(page.url()));
  const lists = await review.locator(".v1-pd-list-title").allTextContents();
  check("the review lists what was seen, assumed and what to check", lists.some((l) => /Plain in the photo/.test(l)) && lists.some((l) => /Assumed/.test(l)), lists);
  check("…and tells an admin which AI read the photo", /read by \S+/.test(await text(page, "[data-photo-deck-review] .v1-hp-head .v1-meta")), await text(page, "[data-photo-deck-review] .v1-hp-head .v1-meta"));
  await shot(page, "pd-5-review-1440");
  await page.locator("[data-photo-deck-confirm]").click();
  await review.waitFor({ state: "detached" });
  check("confirmed: the line says so", (await strip.getAttribute("data-photo-deck-confirmed")) === "yes");

  // Edited by hand: the estimate follows.
  const p1 = await price(page);
  const along = page.getByRole("group", { name: "Along the house" }).first();
  await along.scrollIntoViewIfNeeded();
  await along.getByRole("button", { name: "Along the house: more" }).click();
  await along.getByRole("button", { name: "Along the house: more" }).click();
  await page.waitForTimeout(1500);
  const p2 = await price(page);
  check("2 ft wider by hand: 18 by 12, and the price follows", /18.*12/.test(await facts(page)) && p2 > p1, { p1, p2, facts: await facts(page) });
  await ctx.close();

  // The window on a phone.
  const ph = await open(browser, true);
  await goto(ph.page, "/dashboard/deck-estimator");
  await ph.page.locator("[data-photo-deck-open]").click();
  await ph.page.locator("[data-photo-deck-dialog]").waitFor();
  const wide = await ph.page.evaluate(() => document.scrollingElement!.scrollWidth);
  const tall = await ph.page.locator("[data-photo-deck-generate]").boundingBox();
  check("on a phone: the window fits, no sideways scroll, a 44-px Generate", wide <= 390 && !!tall && tall.height >= 44, { wide, tall });
  await shot(ph.page, "pd-6-window-390");
  await ph.ctx.close();
}

async function main() {
  const browser = await chromium.launch();
  try {
    if (ROLE === "member") await member(browser);
    else await admin(browser);
  } finally {
    await browser.close();
  }
  if (consoleErrors.length) console.log("console errors:\n  " + [...new Set(consoleErrors)].slice(0, 12).join("\n  "));
  check("no errors in the browser's console", consoleErrors.length === 0);
  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
