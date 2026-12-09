// WALK — voice control, part 1, on the Operator's phone board (2026-12-08). The owner: "teach AI operator when you say
// to him use AI desk and call this and this lead or person, or send SMS to the client so that it would do it, because
// right now he cannot do it … also teach him how to give user quick overview of his business, make him talk smart."
//
// On a phone, signed in as a platform admin, each request typed as it would be said:
//   · "Have the AI desk call Olga Petrova and tell her …" — read back (who, a client, the number, the words), nothing
//     dialled before the yes; Confirm → the phone company is asked for ONE call from the desk's number; the card says
//     Calling; the call is answered and a message taken (played by qa/fixtures/desk-call-ends.ts) → the SAME card now
//     says what she said, without the page being touched.
//   · "Use the AI desk to call the lead Dana Lee" — a lead's own call (about their request); nobody picks up → the
//     card says so.
//   · a call to a name on no record is refused in words; so is a client called with no reason.
//   · "Send an SMS to Olga Petrova that …" — she never agreed to texts: no read-back, the reason, and the email offered.
//   · "Email Olga Petrova that …" — read back word for word; Confirm → sent, the card says Sent, the email is in the
//     outbox.
//   · "Give me a quick overview of my business" — one answer that opens with the money sentence.
//   · "What calls did the desk make today?" — both calls, each with how it went.
//
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER (qa@acme.test a platform admin); QA Co with a client "Olga Petrova"
// and a lead "Dana Lee" (US numbers), the AI desk set up with a number, the company's clock inside 8 AM–8 PM; the
// fake model (qa/fixtures/assistant-fake-openai.ts) behind OPENAI_BASE_URL and TWILIO_API_BASE — its address here as
// QA_FAKE_OPENAI — with TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE_NUMBER / VOICE_SERVER_URL /
// VOICE_SERVER_SECRET set to stand-only values. The Operator's conversation and the desk's calls cleared first.
// QA_WALK_SHOTS = a folder for the pictures. EMAIL_DEV_OUTBOX = the stand's folder of sent emails.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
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
const OUTBOX = process.env.EMAIL_DEV_OUTBOX || "";
const REPO = path.join(__dirname, "../..");
const mails = () => (OUTBOX ? readdirSync(OUTBOX).length : -1);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: IPHONE, hasTouch: true, isMobile: true };
const shot = async (page: Page, name: string, rest = 450) => {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(rest);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
type Placed = { To: string; From: string; Url: string; sid: string };
const placed = async (): Promise<Placed[]> => (await fetch(`${FAKE}/__fake/calls`)).json() as Promise<Placed[]>;
/** What the phone company and the voice server would send back, played through the app's own functions. */
const callEnds = (who: "client" | "lead", what: string) => execFileSync("npx", ["--no-install", "tsx", "--tsconfig", "tsconfig.json", "qa/fixtures/desk-call-ends.ts", who, what], { cwd: REPO, env: process.env, encoding: "utf8", timeout: 120_000 }).trim();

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
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** The card of a request, by words from what was asked. */
const card = (page: Page, asked: string) => page.locator(`${ROOT} [data-opb-task]`).filter({ has: page.locator(".opb-card-t", { hasText: asked }) }).first();
const states = (page: Page) => page.locator(`${ROOT} [data-opb-cards] [data-opb-task]`).evaluateAll((els) => els.map((e) => `${e.getAttribute("data-state")}:${(e.querySelector(".opb-card-t")?.textContent ?? "").slice(0, 34)}`));
const foot = async (page: Page, asked: string) => flat(await card(page, asked).locator(".opb-card-foot .opb-st").innerText().catch(() => ""));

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
/** The card says these words — waited for, with no tap: the page reads the conversation by itself. */
const says = (page: Page, asked: string, words: string, timeout = 30_000) =>
  page
    .waitForFunction(
      ([t, w]) => {
        const el = [...document.querySelectorAll(".jf-opb [data-opb-cards] [data-opb-task]")].find((e) => (e.querySelector(".opb-card-t")?.textContent ?? "").includes(t));
        return (el?.textContent ?? "").replace(/\s+/g, " ").includes(w);
      },
      [asked, words] as const,
      { timeout },
    )
    .then(() => true)
    .catch(() => false);
/** Review & confirm on a waiting card: the read-back as the sheet shows it; then the yes. */
async function review(page: Page, asked: string): Promise<string> {
  await card(page, asked).locator("[data-opb-review]").click();
  const sheet = page.locator(`${ROOT} [data-opb-sheet='review']`);
  await sheet.waitFor({ timeout: 10_000 });
  return flat(await sheet.locator("[data-opb-readback]").innerText());
}
async function confirm(page: Page) {
  const sheet = page.locator(`${ROOT} [data-opb-sheet='review']`);
  await sheet.locator("[data-opb-do]").click();
  await page.waitForTimeout(1500);
  if (await sheet.count()) await page.locator(`${ROOT} [data-opb-close]`).click().catch(() => {});
  await sheet.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
}

async function main() {
  await fetch(`${FAKE}/__fake/ears`, { method: "POST", body: JSON.stringify({ reset: true, pieceMs: 30 }) });
  await fetch(`${FAKE}/__fake/calls`, { method: "DELETE" });
  const browser = await chromium.launch();
  const r = await signInRole(browser, "owner");
  if (!r.ok) throw new Error(`sign in: ${r.note}`);
  const ctx = await browser.newContext({ ...PHONE, storageState: authFile("owner") });
  const page = watch(await ctx.newPage());
  await page.goto(`${BASE}/operator`, NAV);
  await page.locator(`${ROOT} [data-opb-mic]`).waitFor({ timeout: 180_000 });

  // ── a client, called with the team's words ──
  const CALL = "Have the AI desk call Olga Petrova and tell her we are running an hour late";
  await type(page, CALL);
  const call = await settled(page, "Have the AI desk call Olga");
  check("“Have the AI desk call Olga Petrova and tell her…”: it waits for an OK — nothing is dialled on the words alone", (await call.getAttribute("data-state")) === "needs" && (await placed()).length === 0, await states(page));
  const rb = await review(page, "Have the AI desk call Olga");
  check("the read-back says who, that she is a client, the number, the words, and that it is an AI on a recorded line", /Have the AI desk call Olga Petrova \(client\) at \(206\) 555-0143 now — to: "We are running an hour late\."/.test(rb) && /It says it is an AI assistant on a recorded line\./.test(rb), rb);
  await shot(page, "01-call-readback");
  await confirm(page);
  await settled(page, "Have the AI desk call Olga");
  const out = await placed();
  check("Confirm: the phone company is asked for ONE call — her number, the client-call address", out.length === 1 && out[0].To === "+12065550143" && /\/api\/twilio\/voice\/client-call\?c=/.test(out[0].Url), out);
  check("…the card says the desk is calling, and its foot says Calling — not Completed", (await says(page, "Have the AI desk call Olga", "The AI desk is calling Olga Petrova now")) && (await foot(page, "Have the AI desk call Olga")) === "Calling", { foot: await foot(page, "Have the AI desk call Olga"), text: flat(await call.innerText()) });
  await shot(page, "02-calling");
  // She answers; the desk takes her message. Nothing on the page is touched.
  console.log(`    ${callEnds("client", "No problem, 3 PM works")}`);
  const heard = await says(page, "Have the AI desk call Olga", '"No problem, 3 PM works" — Olga Petrova told the AI desk.', 25_000);
  check("the call ends: the SAME card now says what she said — on its face, by itself", heard, flat(await call.innerText()));
  check("…and its foot is Completed", (await foot(page, "Have the AI desk call Olga")) === "Completed", await foot(page, "Have the AI desk call Olga"));
  await call.scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "03-call-result");

  // ── a lead, called about their own request; nobody picks up ──
  await type(page, "Use the AI desk to call the lead Dana Lee");
  const lead = await settled(page, "Use the AI desk to call the lead");
  const rbLead = (await lead.getAttribute("data-state")) === "needs" ? await review(page, "Use the AI desk to call the lead") : "";
  check("“Use the AI desk to call the lead Dana Lee”: read back as a lead's call, about what they sent", /Have the AI desk call Dana Lee \(lead\) at \(206\) 555-0142 now — about the request they sent, to set up a visit\./.test(rbLead), rbLead || (await states(page)));
  await confirm(page);
  await settled(page, "Use the AI desk to call the lead");
  const out2 = await placed();
  check("Confirm: a second call, to the lead-call address", out2.length === 2 && out2[1].To === "+12065550142" && /\/api\/twilio\/voice\/lead-call\?l=/.test(out2[1].Url), out2);
  console.log(`    ${callEnds("lead", "no-answer")}`);
  check("nobody picks up: the card says so, by itself", await says(page, "Use the AI desk to call the lead", "Dana Lee didn't pick up the AI desk's call.", 25_000), flat(await lead.innerText()));

  // ── refused in words, before any read-back ──
  await type(page, "Have the AI desk call Zed Nobody and tell him hello");
  const nobody = await settled(page, "Have the AI desk call Zed");
  check("a name on no record is not called: the Operator says so, and nothing waits", /I can't find a client or a lead named Zed Nobody/.test(flat(await nobody.innerText())) && (await nobody.getAttribute("data-state")) === "done" && (await placed()).length === 2, flat(await nobody.innerText()));
  await type(page, "Use the AI desk to call the client Sarah Lee");
  const noReason = await settled(page, "Use the AI desk to call the client");
  check("a client is not called without a reason: it asks what to tell them", /What should the desk tell or ask Sarah Lee\?/.test(flat(await noReason.innerText())) && (await placed()).length === 2, flat(await noReason.innerText()));

  // ── a text needs the person's own yes; an email goes ──
  await type(page, "Send an SMS to Olga Petrova that we are running an hour late");
  const sms = await settled(page, "Send an SMS to Olga");
  check("“Send an SMS to Olga Petrova…” — she never agreed to texts: no read-back; the card's face gives the reason", (await sms.getAttribute("data-state")) === "done" && /Olga Petrova hasn't agreed to get texts from your number yet, so a text can't go to them\./.test(flat(await sms.innerText())), flat(await sms.innerText()));
  await sms.locator(".opb-card-t").click().catch(() => {});
  await page.locator(`${ROOT} [data-opb-sheet]`).waitFor({ timeout: 10_000 }).catch(() => {});
  const smsWords = flat(await page.locator(`${ROOT} [data-opb-sheet]`).innerText().catch(() => ""));
  check("…and the whole answer offers the email instead — and (part 2) the one-tap question for her yes", /I can email them at olga\.petrova@example\.test instead, or email them a one-tap question asking if you may text them — want me to\?/.test(smsWords), smsWords);
  await shot(page, "04-text-refused");
  await page.locator(`${ROOT} [data-opb-close]`).click().catch(() => {});
  await page.locator(`${ROOT} [data-opb-sheet]`).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  const before = mails();
  await type(page, "Email Olga Petrova that we are running an hour late");
  const mail = await settled(page, "Email Olga Petrova");
  const rbMail = (await mail.getAttribute("data-state")) === "needs" ? await review(page, "Email Olga Petrova") : "";
  check("“Email Olga Petrova that…”: read back word for word — an email is not sent on the words alone", rbMail === `Email Olga Petrova (client): "Hi Olga — we are running an hour late."`, rbMail || (await states(page)));
  await shot(page, "05-email-readback");
  await confirm(page);
  await settled(page, "Email Olga Petrova");
  check("Confirm: it is sent — the card says so, and its foot says Sent", (await says(page, "Email Olga Petrova", "Sent — the email went to Olga Petrova.")) && (await foot(page, "Email Olga Petrova")) === "Sent", { foot: await foot(page, "Email Olga Petrova"), text: flat(await mail.innerText()) });
  check("…and the email did go out", OUTBOX ? mails() === before + 1 : true, { before, after: mails() });

  // ── the business in one breath ──
  await type(page, "Give me a quick overview of my business");
  const over = await settled(page, "Give me a quick overview");
  const overWords = flat(await over.innerText());
  check("“Give me a quick overview of my business”: one answer that opens with the money — collected, owed, out for a decision", (await over.getAttribute("data-state")) === "done" && /\$[\d,]+ (?:collected this month|still owed|out for a decision)/.test(overWords), overWords);
  await over.locator(".opb-card-t").click().catch(() => {});
  await page.locator(`${ROOT} [data-opb-sheet]`).waitFor({ timeout: 10_000 }).catch(() => {});
  await shot(page, "06-overview");
  await page.locator(`${ROOT} [data-opb-close]`).click().catch(() => {});
  await page.locator(`${ROOT} [data-opb-sheet]`).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});

  // ── the desk's calls, read back ──
  await type(page, "What calls did the desk make today?");
  const calls = await settled(page, "What calls did the desk make");
  await calls.locator(".opb-card-t").click().catch(() => {});
  const sheet = page.locator(`${ROOT} [data-opb-sheet]`);
  await sheet.waitFor({ timeout: 10_000 }).catch(() => {});
  const callsWords = flat(await sheet.innerText().catch(() => ""));
  check("“What calls did the desk make today?”: both calls, each with who and how it went", /2 desk calls/.test(callsWords) && /the desk called Dana Lee/i.test(callsWords) && /the desk called Olga Petrova/i.test(callsWords) && !/555-0143/.test(callsWords), callsWords);
  await shot(page, "07-desk-calls");
  await page.locator(`${ROOT} [data-opb-close]`).click().catch(() => {});

  check("no errors in the page's console", consoleErrors.length === 0, consoleErrors.slice(0, 4));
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
