// A CALL'S RECORDING PLAYS FROM JOBFLEX — NO TWILIO SIGN-IN (owner, 2026-11-22: opening a call on the Calls page put
// up the browser's "Sign in — https://api.twilio.com" box; lib/aiDesk/recording, /api/phone/recording/[id]). Walked on
// a stand as the company's owner, with this walk standing in for Twilio — and, like Twilio, answering a recording
// only to the account's own sign-in (401 and "sign in" to anyone else):
//   · a call with a recorded message opens with its Recording player, and the browser never asks Twilio for anything
//     — the player's address is JobFlex's own;
//   · that address answers with the audio, and with the byte range a player asks for (Safari needs it);
//   · pressing play plays it — the clock moves, no "Recording unavailable";
//   · Twilio's address, account and token are nowhere in the page;
//   · signed out, another company's call, a call with no recording, or a stored address that is not this account's
//     recording: Not found — and JobFlex's Twilio access is sent nowhere.
// The rows it adds are removed at the end.
//   set -a; source <stand.env>; set +a
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/ai-desk-recording.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), the owner qa@acme.test, and the app started with
// TWILIO_ACCOUNT_SID (AC + 32 hex), TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER and TWILIO_API_BASE=http://127.0.0.1:4733
// (QA_TWILIO_FAKE_PORT) — stand-in values, never a real account's. Started any other way, it says so and skips.
import http from "node:http";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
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
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 300_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const FAKE_PORT = Number(process.env.QA_TWILIO_FAKE_PORT || 4733);
const AC = process.env.TWILIO_ACCOUNT_SID || "";
const TOKEN = process.env.TWILIO_AUTH_TOKEN || "";
const RE = `RE${"a1b2c3d4".repeat(4)}`;
const TAG = "CAqa-recording";

/** About two seconds of silence as an MP3: MPEG-1 Layer III frames (128 kbps, 44.1 kHz) with nothing in them. */
function silentMp3(frames = 77): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00], 0);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const MP3 = silentMp3();

/** Twilio, as far as a recording goes: the audio to the account's own sign-in, 401 + "sign in" to anyone else. */
function startFake(): Promise<{ asked: Array<{ path: string; auth: "ok" | "none" | "wrong" }>; close: () => void } | null> {
  const asked: Array<{ path: string; auth: "ok" | "none" | "wrong" }> = [];
  const want = `Basic ${Buffer.from(`${AC}:${TOKEN}`).toString("base64")}`;
  const srv = http.createServer((req, res) => {
    const got = req.headers.authorization;
    const auth = got === want ? "ok" : got ? "wrong" : "none";
    const url = (req.url || "").split("?")[0];
    asked.push({ path: url, auth });
    if (auth !== "ok") {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Twilio API"', "content-type": "application/json" });
      return res.end('{"code":20003,"message":"Authenticate"}');
    }
    if (url === `/2010-04-01/Accounts/${AC}/Recordings/${RE}.mp3`) {
      res.writeHead(200, { "content-type": "audio/mpeg", "content-length": String(MP3.length), "accept-ranges": "none" });
      return res.end(MP3);
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end('{"code":20404,"message":"Not found"}');
  });
  return new Promise((resolve) => {
    srv.once("error", () => resolve(null));
    srv.listen(FAKE_PORT, "127.0.0.1", () => resolve({ asked, close: () => srv.close() }));
  });
}

async function main() {
  if (!/^AC[0-9a-f]{32}$/.test(AC) || !TOKEN || !/127\.0\.0\.1|localhost/.test(process.env.TWILIO_API_BASE || "")) {
    console.log("skip — the stand was not started with a stand-in for Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_API_BASE on this machine)");
    return;
  }
  const db = client();
  const me = await db.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = me ? await db.membership.findFirst({ where: { userId: me.id }, select: { organizationId: true } }) : null;
  if (!mem) {
    console.log("skip — the stand has no qa@acme.test owner");
    await disconnect();
    return;
  }
  const fake = await startFake();
  if (!fake) {
    console.log(`skip — port ${FAKE_PORT} is taken, so this walk can't stand in for Twilio`);
    await disconnect();
    return;
  }
  const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${AC}/Recordings/${RE}.mp3`;
  await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: TAG } } });
  await db.organization.deleteMany({ where: { slug: "qa-recording-other" } });
  const other = await db.organization.create({ data: { name: "QA Other Co", slug: "qa-recording-other" } });
  const row = (organizationId: string, n: number, recordingUrl: string | null) =>
    db.aiPhoneCall.create({ data: { organizationId, direction: "INBOUND", fromNumber: "+12065550123", toNumber: "+18665550199", status: "COMPLETED", durationSeconds: 2, recordingUrl, callSid: `${TAG}${n}`, endedAt: new Date() } });
  const mine = await row(mem.organizationId, 1, twilioUrl);
  const theirs = await row(other.id, 2, twilioUrl);
  const none = await row(mem.organizationId, 3, null);
  const elsewhere = await row(mem.organizationId, 4, `http://127.0.0.1:${FAKE_PORT}/2010-04-01/Accounts/${AC}/Recordings/${RE}.mp3`);
  const otherAccount = await row(mem.organizationId, 5, twilioUrl.replace(AC, `AC${"f".repeat(32)}`));

  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) {
      console.log(`skip — ${signed.note}`);
      return;
    }
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1100 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    const dialogs: string[] = [];
    const twilioAsked: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    page.on("request", (r) => {
      if (/twilio\.com/i.test(r.url()) || r.url().includes(`:${FAKE_PORT}/`)) twilioAsked.push(r.url());
    });
    await page.goto(`${BASE}/dashboard/phone`, NAV);
    const rowSel = `tr[data-call="${mine.id}"]`;
    await page.locator(rowSel).waitFor({ timeout: 300_000 });
    await page.waitForTimeout(800);
    // A company new to JobFlex is offered the first-estimate tour, and its scrim takes every click: "Not now".
    const tour = page.locator("[data-tour-root] button", { hasText: /not now/i }).first();
    if (await tour.isVisible().catch(() => false)) {
      await tour.click();
      await page.waitForTimeout(600);
    }

    // ── the call opens with its player, and Twilio is never asked by the browser ──
    await page.locator(rowSel).click();
    await page.locator("#playBtn").waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForTimeout(1500);
    check("a call with a recorded message opens with its Recording player", (await page.locator("#playBtn").isVisible()) && /Recording/.test((await page.locator("#sheet").textContent()) ?? ""));
    check("the browser asks Twilio for nothing — so there is no sign-in box to show", twilioAsked.length === 0 && dialogs.length === 0, { twilioAsked, dialogs });
    const fromPage = fake.asked.filter((a) => a.auth !== "ok");
    check("…and nothing reaches Twilio without JobFlex's own access", fromPage.length === 0, fromPage);
    const html = await page.content();
    check("Twilio's address, account and token are nowhere in the page", !html.includes("api.twilio.com") && !html.includes(AC) && !html.includes(TOKEN) && !html.includes(RE));
    await shot(page, "call-open");

    // ── JobFlex's own address answers with the audio ──
    const own = `/api/phone/recording/${mine.id}`;
    const whole = await page.request.get(`${BASE}${own}`);
    const body = await whole.body();
    check("JobFlex's own address answers with the audio", whole.status() === 200 && whole.headers()["content-type"] === "audio/mpeg" && body.length === MP3.length && body.equals(MP3), { status: whole.status(), type: whole.headers()["content-type"], bytes: body.length });
    check("…kept in this reader's browser only, and said to take byte ranges", /private/.test(whole.headers()["cache-control"] ?? "") && whole.headers()["accept-ranges"] === "bytes", whole.headers());
    const part = await page.request.get(`${BASE}${own}`, { headers: { Range: "bytes=100-199" } });
    const partBody = await part.body();
    check("a byte range a player asks for is answered as one (206)", part.status() === 206 && part.headers()["content-range"] === `bytes 100-199/${MP3.length}` && partBody.length === 100 && partBody.equals(MP3.subarray(100, 200)), { status: part.status(), range: part.headers()["content-range"], bytes: partBody.length });
    const first = await page.request.get(`${BASE}${own}`, { headers: { Range: "bytes=0-" } });
    check("…'bytes=0-', how a player starts, gets the whole of it as a range", first.status() === 206 && first.headers()["content-range"] === `bytes 0-${MP3.length - 1}/${MP3.length}`);
    const past = await page.request.get(`${BASE}${own}`, { headers: { Range: `bytes=${MP3.length + 10}-` } });
    check("…a range past the end is refused as one (416)", past.status() === 416 && past.headers()["content-range"] === `bytes */${MP3.length}`);
    check("each of those was fetched from Twilio with the account's sign-in", fake.asked.length >= 3 && fake.asked.every((a) => a.auth === "ok" && a.path.endsWith(`${RE}.mp3`)), fake.asked);

    // ── it plays ──
    const src = await page.evaluate((want) => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.includes(want)), own);
    check("the player loaded JobFlex's own address", src.length > 0 && src.every((s) => s.startsWith(BASE)), src);
    await page.locator("#playBtn").click();
    await page.waitForFunction(() => /^0:0[12] \//.test(document.querySelector("#playTime")?.textContent ?? "") || /unavailable/i.test(document.querySelector("#playTime")?.textContent ?? ""), null, { timeout: 15_000 }).catch(() => {});
    const clock = ((await page.locator("#playTime").textContent()) ?? "").trim();
    check("pressing play plays it: the clock moves, nothing is 'unavailable'", /^0:0[12] \//.test(clock) && !/unavailable/i.test(clock), clock);
    check("…and the recording's length reads as a time, in whole seconds", /^0:0[12] \/ 0:02$/.test(clock), clock);
    check("still no question from the browser, no script error", dialogs.length === 0 && twilioAsked.length === 0 && errors.length === 0, { dialogs, twilioAsked, errors });
    await shot(page, "call-playing");

    // ── what is not this reader's to hear ──
    const before = fake.asked.length;
    const status = async (id: string) => (await page.request.get(`${BASE}/api/phone/recording/${id}`)).status();
    check("another company's call: Not found", (await status(theirs.id)) === 404);
    check("a call with no recording: Not found", (await status(none.id)) === 404);
    check("a stored address that is not Twilio's: Not found", (await status(elsewhere.id)) === 404);
    check("a recording of another Twilio account: Not found", (await status(otherAccount.id)) === 404);
    check("a call that does not exist, or an id that is not one: Not found", (await status("cmnothere000000000000000")) === 404 && (await status("..%2F..%2Fadmin")) === 404);
    const out = await browser.newContext();
    const anon = await out.request.get(`${BASE}${own}`);
    check("signed out: Not found — the recording is not on the open web", anon.status() === 404, anon.status());
    await out.close();
    check("…and for none of those was Twilio asked at all — the account's access went nowhere", fake.asked.length === before, fake.asked.slice(before));
    await ctx.close();
  } finally {
    await browser.close();
    fake.close();
    await db.aiPhoneCall.deleteMany({ where: { callSid: { startsWith: TAG } } }).catch(() => null);
    await db.organization.delete({ where: { id: other.id } }).catch(() => null);
    await disconnect();
    console.log(bad ? `ai-desk-recording walk: ${bad} FAILED, ${good} ok` : `ai-desk-recording walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
