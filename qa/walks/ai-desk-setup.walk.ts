// THE AI DESK'S QUICK SETUP, IN A BROWSER — the owner's case of 2026-11-22: an account saved as "d", a desk once set
// up for flooring, and a closet company's website. ("when i change … different company set up and nature looks like
// its not getting and following new set up … should say hello smartspace closet not hello D … read from web side and
// pre fill smart ai desk … more friendly and easy to set up".)
//
//   · the screen opens with Quick setup: the name callers hear (warned about while it is "d"), the website, and what
//     is on the calls now
//   · "Read my website" (ONE path since 2026-11-26, the desk audit: "one company-knowledge path with preview + Apply")
//     reads the site and SAVES NOTHING: a preview shows what the desk would say against what it says now, marked "Not
//     on your calls yet". "Only add the description to my box" and "Discard" leave the desk as it was; "Apply to the
//     desk" names the desk from the site, presets it for the site's kind of business and writes the site's words up:
//     saved, and nothing of the flooring desk left
//   · "The name callers hear" changes the hello at once; the account's own name is not touched — also a ready hello
//     that still carries a name the company dropped before (the owner's screenshot, 2026-11-22: "It's still not
//     saying hello, it's smart space"); a hello in the owner's own words is kept, and the card says so
//   · another kind of business typed, or a description not written up, is said to be "not on your calls yet"; Write
//     it professionally with another kind of business starts over from that business
//
//   NODE_PATH=$PWD/qa/node_modules npx tsx --tsconfig qa/tsconfig.json qa/walks/ai-desk-setup.walk.ts
// Wants on the stand: QA_BASE_URL, DATABASE_URL (file:), the owner qa@acme.test, the AI desk on the company's plan,
// and the stand started with OPENAI_BASE_URL=http://127.0.0.1:4712/v1 and SUB_EMAIL_ALLOW_HOST=127.0.0.1:4712 — this
// walk is both the website and the model on that port (QA_DESK_FAKE_PORT).
import http from "node:http";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { disconnect, prisma as client } from "../lib/db";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";
import { defaultGreeting, factsFor, profileFromFacts } from "../../src/lib/aiDesk/profile";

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
const shot = async (page: Page, name: string, sel?: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  if (sel) await page.locator(sel).first().screenshot({ path: path.join(SHOTS, `${name}.png`) });
  else await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};

// ── the company's website, and the model that reads it and writes the desk up ───────────────────────────────
const FAKE_PORT = Number(process.env.QA_DESK_FAKE_PORT || 4712);
const sitePage = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title></head><body><nav><a href="/site/">Home</a> <a href="/site/services">Services</a> <a href="/site/about">About us</a></nav>${body}<footer>© Hartwell Closets</footer></body></html>`;
const SITE: Record<string, string> = {
  "/site/": sitePage("Hartwell Closets", "<h1>Custom closets, built to fit</h1><p>We design and install custom closets, pantries and garage storage in Bellevue, Kirkland and Redmond.</p><p>Free in-home design consultation. Open Monday to Friday, 8 to 5.</p>"),
  "/site/services": sitePage("Services", "<h1>What we do</h1><ul><li>Walk-in closets</li><li>Reach-in closets</li><li>Pantries</li></ul><p>Most closets are installed in one day.</p>"),
  "/site/about": sitePage("About", "<h1>About us</h1><p>Family owned since 2011. Licensed, bonded and insured.</p>"),
};
const SITE_WORDS = "We design and install custom closets, pantries and garage storage in Bellevue, Kirkland and Redmond.\n\nFree in-home design consultation. We are open Monday to Friday, 8 to 5. Family owned since 2011; licensed, bonded and insured. Most closets are installed in one day.";
const WRITE_UP = "WHAT WE DO\nCustom closets, pantries and garage storage, designed and installed.\n\nWHERE\nBellevue, Kirkland and Redmond.";

async function startFake(): Promise<{ up: boolean; close: () => void }> {
  const srv = http.createServer((req, res) => {
    const url = (req.url || "").split("?")[0];
    if (req.method === "GET") {
      const html = SITE[url] ?? SITE[`${url}/`];
      res.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
      return res.end(html ?? "<h1>Not found</h1>");
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let json: { model?: string; messages?: Array<{ content?: string }> } = {};
      try {
        json = JSON.parse(body || "{}");
      } catch {
        json = {};
      }
      const system = String(json.messages?.[0]?.content ?? "");
      const content = /own website/.test(system)
        ? JSON.stringify({ description: SITE_WORDS, name: "Hartwell Closets", kind: "custom closets" })
        : /working instructions/.test(system)
          ? JSON.stringify({ profile: { knowledge: WRITE_UP, serviceArea: "Bellevue, Kirkland and Redmond" }, questions: [], samples: [] })
          : "{}";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "chatcmpl-fake", object: "chat.completion", created: 1, model: json.model ?? "fake", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  const up = await new Promise<boolean>((resolve) => {
    srv.once("error", () => resolve(false));
    srv.listen(FAKE_PORT, "127.0.0.1", () => resolve(true));
  });
  return { up, close: () => (up ? srv.close() : undefined) };
}

type Saved = { sayName?: string; business?: string; brief?: string; profile?: { greeting?: string; about?: string; knowledge?: string; services?: string[] } | null };

async function main() {
  const db = client();
  const me = await db.user.findFirst({ where: { email: "qa@acme.test" }, select: { id: true } });
  const mem = me ? await db.membership.findFirst({ where: { userId: me.id }, select: { organizationId: true } }) : null;
  if (!mem) {
    console.log("skip — the stand has no qa@acme.test owner");
    await disconnect();
    return;
  }
  const org = await db.organization.findUnique({ where: { id: mem.organizationId }, select: { name: true, website: true } });
  const key = `aidesk:${mem.organizationId}`;
  const before = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
  const saved = async (): Promise<Saved | null> => {
    const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
    return row ? (JSON.parse(row.cursor) as Saved) : null;
  };
  const fake = await startFake();
  if (!fake.up) {
    console.log(`skip — port ${FAKE_PORT} is taken: this walk has to be the website and the model there`);
    await disconnect();
    return;
  }
  // The owner's case: the account saved as "d", and a desk set up for flooring with our hello for that name.
  const flooring = profileFromFacts(factsFor({ name: "d", phone: null, address: null, website: null, trades: ["Flooring"], hours: [], services: [], bookingUrl: null, timezone: null }));
  const stale = { ...(before ? JSON.parse(before.cursor) : {}), sayName: "", business: "flooring", brief: "We install hardwood and vinyl floors.", review: [], questions: [], profile: { ...flooring, knowledge: "WHAT WE DO\nWe install hardwood, vinyl and carpet floors.", services: ["Hardwood floors", "Vinyl plank"] } };
  await db.organization.update({ where: { id: mem.organizationId }, data: { name: "d" } });
  await db.syncState.upsert({ where: { key }, create: { key, cursor: JSON.stringify(stale) }, update: { cursor: JSON.stringify(stale) } });

  const browser = await chromium.launch();
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) {
      console.log(`skip — ${signed.note}`);
      return;
    }
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1200 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    const open = async () => {
      await page.goto(`${BASE}/dashboard/phone?tab=settings&step=business`, NAV);
      await page.locator("[data-desk-steps]").waitFor({ timeout: 300_000 });
      await page.locator('[data-desk-panel="business"]').waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForTimeout(600);
    };
    await open();
    if (!(await page.locator("#desk-brief").isEnabled())) {
      console.log("skip — the stand's owner cannot manage the AI desk");
      return;
    }

    // ── the screen opens with the quick setup ──
    const quick = page.locator("[data-desk-quick]");
    const text = async (sel: string) => ((await page.locator(sel).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
    check("Quick setup is the first thing on the screen: the name callers hear, the website, one button", (await quick.isVisible()) && (await page.locator("#desk-name").isVisible()) && /Read my website/.test(await text("[data-desk-site-read]")));
    check("it says what is on the calls now", /On your calls now: flooring/.test(await text("[data-desk-on-calls]")), await text("[data-desk-on-calls]"));
    check("an account named 'd' is said plainly not to be a name to answer the phone with", /business name is “d”/.test(await text("[data-desk-name-note]")) && /Type the name callers should hear/.test(await text("[data-desk-name-note]")), await text("[data-desk-name-note]"));
    await shot(page, "1-quick-before", "[data-desk-quick]");

    // ── the website: read, PREVIEWED, and only then applied ──
    const readSite = async () => {
      // A page the dev stand has only just built takes a typed address only once it is alive: type until the button
      // answers to it.
      for (let i = 0; i < 20; i++) {
        await page.locator("#desk-quick-site").fill("");
        await page.locator("#desk-quick-site").fill(`http://127.0.0.1:${FAKE_PORT}/site/`);
        if (await page.locator("[data-desk-site-read]").isEnabled()) break;
        await page.waitForTimeout(1500);
      }
      await page.locator("[data-desk-site-read]").click();
      await page.locator("[data-desk-web-preview]").waitFor({ timeout: 120_000 });
    };
    await readSite();
    const s0 = await saved();
    check("reading the site saves nothing: the desk is still the flooring one, unnamed", s0?.business === "flooring" && !s0?.sayName && /hardwood/.test(s0?.profile?.knowledge ?? ""), { business: s0?.business, sayName: s0?.sayName });
    const preview = await text("[data-desk-web-preview]");
    check("the preview says where it came from and that it is not on the calls yet", /From 127\.0\.0\.1\S* · \d pages? read/.test(preview) && /Not on your calls yet/i.test(await text("[data-desk-web-stamp]")), preview.slice(0, 160));
    const rowOf = async (k: string) => text(`[data-web-row="${k}"]`);
    check("it shows the name callers would hear, against the one they hear now", /Hartwell Closets/.test(await rowOf("name")) && /It says now\s*d\b/i.test(await rowOf("name")), await rowOf("name"));
    check("…the kind of business, against the one on the calls now", /custom closets/.test(await rowOf("business")) && /flooring/.test(await rowOf("business")), await rowOf("business"));
    check("…and the hello it would say, word for word", (await rowOf("greeting")).includes(defaultGreeting("Hartwell Closets")), await rowOf("greeting"));
    check("it says applying replaces what the desk knows, and how much is left to check", /replaces what the desk knows now/.test(await text("[data-desk-web-check]")) && /(marked|Nothing will be left to check)/.test(await text("[data-desk-web-check]")), await text("[data-desk-web-check]"));
    await shot(page, "1b-web-preview", "[data-desk-quick]");

    // "Only add the description to my box": the site's words under the owner's, and the desk untouched.
    await page.locator("[data-desk-web-box]").click();
    await page.locator("[data-desk-web-preview]").waitFor({ state: "detached", timeout: 15_000 });
    check("only the description: it is in the box, and nothing changed on the calls", (await page.locator("#desk-brief").inputValue()).includes(SITE_WORDS) && (await saved())?.business === "flooring" && /in the box below/.test(await text("[data-desk-quick-note]")) && /Nothing changed on your calls/.test(await text("[data-desk-quick-note]")), await text("[data-desk-quick-note]"));

    // "Discard": the desk is as it was.
    await readSite();
    await page.locator("[data-desk-web-discard]").click();
    await page.locator("[data-desk-web-preview]").waitFor({ state: "detached", timeout: 15_000 });
    check("discard: the preview is gone and the desk is as it was", /Discarded/.test(await text("[data-desk-quick-note]")) && (await saved())?.business === "flooring" && !(await saved())?.sayName, await text("[data-desk-quick-note]"));
    // (The screen does not wait for the server to drop it — look for a few seconds.)
    let dropped = false;
    for (let i = 0; i < 20 && !dropped; i++) {
      dropped = (await db.syncState.findUnique({ where: { key: `deskweb:${mem.organizationId}` } })) === null;
      if (!dropped) await page.waitForTimeout(500);
    }
    check("…and the draft no longer waits on the server", dropped);

    // "Apply to the desk".
    await readSite();
    check("a draft waits on the server while the preview is open", (await db.syncState.findUnique({ where: { key: `deskweb:${mem.organizationId}` } })) !== null);
    await page.locator("[data-desk-web-apply]").click();
    await page.waitForFunction(() => /^Applied from/.test((document.querySelector("[data-desk-quick-note]")?.textContent ?? "").trim()), null, { timeout: 120_000 });
    const done = await text("[data-desk-quick-note]");
    check("it says what it did: applied from the site, who the desk answers as, what kind of business", /^Applied from 127\.0\.0\.1/.test(done) && /answers as Hartwell Closets \(custom closets\)/.test(done) && /on your calls now/.test(done), done);
    check("the preview is gone and its draft with it", (await page.locator("[data-desk-web-preview]").count()) === 0 && (await db.syncState.findUnique({ where: { key: `deskweb:${mem.organizationId}` } })) === null);
    const s1 = await saved();
    check("saved: the desk is named from the site — the account's 'd' was no name", s1?.sayName === "Hartwell Closets", s1?.sayName);
    check("saved: preset for the site's kind of business, the site's words as the description", s1?.business === "custom closets" && s1?.brief === SITE_WORDS, { business: s1?.business, brief: s1?.brief?.slice(0, 60) });
    check("saved: the hello is ours, for that name", s1?.profile?.greeting === defaultGreeting("Hartwell Closets"), s1?.profile?.greeting);
    check("saved: the write-up is the site's — nothing of the flooring desk is left", /Custom closets, pantries/.test(s1?.profile?.knowledge ?? "") && !/hardwood|vinyl|floor/i.test(JSON.stringify(s1?.profile ?? {})), JSON.stringify(s1?.profile ?? {}).slice(0, 300));
    check("the screen follows: the name, the kind of business, what is on the calls", (await page.locator("#desk-name").inputValue()) === "Hartwell Closets" && (await page.locator("#desk-business").inputValue()) === "custom closets" && /On your calls now: custom closets/.test(await text("[data-desk-on-calls]")));
    check("…and what callers hear, word for word", (await text("[data-desk-name-note]")).includes(defaultGreeting("Hartwell Closets")), await text("[data-desk-name-note]"));
    await shot(page, "2-quick-after-site", "[data-desk-quick]");

    // ── the name callers hear ──
    await page.locator("#desk-name").fill("Smart Space Closet");
    await page.locator("[data-desk-name-save]").click();
    await page.waitForFunction(() => /Callers now hear/.test(document.querySelector("[data-desk-quick-note]")?.textContent ?? ""), null, { timeout: 60_000 });
    const s2 = await saved();
    check("the name is saved with the desk, and the hello follows at once", s2?.sayName === "Smart Space Closet" && s2?.profile?.greeting === "Hello, it's Smart Space Closet on a recorded line. How can I help you?", { sayName: s2?.sayName, greeting: s2?.profile?.greeting });
    check("…the line about the company too", /^Smart Space Closet is /.test(s2?.profile?.about ?? ""), s2?.profile?.about);
    check("…and the account's own name is not touched", (await db.organization.findUnique({ where: { id: mem.organizationId }, select: { name: true } }))?.name === "d");
    check("the screen says what callers hear now", (await text("[data-desk-name-note]")).includes("Hello, it's Smart Space Closet on a recorded line."), await text("[data-desk-name-note]"));

    // ── a hello typed by hand for another name (the owner's: "Thanks for calling jobflex. Hey, I'm your AI assistant…") ──
    {
      const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
      const cur = JSON.parse(row!.cursor) as { profile: { greeting: string } };
      cur.profile.greeting = "Thanks for calling jobflex. Hey, I'm your AI assistant. How can I help you today?";
      await db.syncState.update({ where: { key }, data: { cursor: JSON.stringify(cur) } });
      await open();
      check("a hello that does not say the name callers hear is pointed out, with one button", /Your hello doesn’t say “Smart Space Closet”/.test(await text("[data-desk-hello-off]")) && /Use the standard hello/.test(await text("[data-desk-hello-fix]")), await text("[data-desk-hello-off]"));
      await shot(page, "2b-hello-off", "[data-desk-quick]");
      await page.locator("[data-desk-hello-fix]").click();
      await page.waitForFunction(() => !document.querySelector("[data-desk-hello-off]"), null, { timeout: 60_000 });
      check("one press: the standard hello for that name is saved, and the pointer is gone", (await saved())?.profile?.greeting === "Hello, it's Smart Space Closet on a recorded line. How can I help you?", (await saved())?.profile?.greeting);
    }

    // ── the owner's screenshot of 2026-11-22: the name saved, "Callers now hear SmartSpace" on the card — and the hello
    //    still "Hello, it's d", a name the company had dropped before the name was saved ──
    {
      const setDesk = async (change: (cur: { sayName: string; profile: { greeting: string; about: string } }) => void) => {
        const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
        const cur = JSON.parse(row!.cursor) as { sayName: string; profile: { greeting: string; about: string } };
        change(cur);
        await db.syncState.update({ where: { key }, data: { cursor: JSON.stringify(cur) } });
        await open();
      };
      await setDesk((cur) => {
        cur.profile.greeting = defaultGreeting("d");
        cur.profile.about = "d is a custom closets company serving Bellevue and the area around it.";
      });
      check("a ready hello for a dropped name is pointed out", /Your hello doesn’t say “Smart Space Closet”/.test(await text("[data-desk-hello-off]")), await text("[data-desk-hello-off]"));
      await page.locator("#desk-name").fill("SmartSpace");
      await page.locator("[data-desk-name-save]").click();
      await page.waitForFunction(() => /Callers now hear|saved, but/.test(document.querySelector("[data-desk-quick-note]")?.textContent ?? ""), null, { timeout: 60_000 });
      const s4 = await saved();
      check("Save the name: the hello follows, whatever name it carried", s4?.sayName === "SmartSpace" && s4?.profile?.greeting === "Hello, it's SmartSpace on a recorded line. How can I help you?", { sayName: s4?.sayName, greeting: s4?.profile?.greeting });
      check("…the line about the company too", s4?.profile?.about === "SmartSpace is a custom closets company serving Bellevue and the area around it.", s4?.profile?.about);
      check("…and the screen says so: what callers hear, no pointer left", (await text("[data-desk-name-note]")).includes("Hello, it's SmartSpace on a recorded line.") && !(await page.locator("[data-desk-hello-off]").count()) && /Callers now hear "SmartSpace"/.test(await text("[data-desk-quick-note]")), await text("[data-desk-quick-note]"));
      await shot(page, "2c-stale-name-follows", "[data-desk-quick]");
      // A hello in the owner's own words that never said a name: theirs to keep — and the card does not claim otherwise.
      const own = "Thanks for calling. How can we help today?";
      await setDesk((cur) => {
        cur.profile.greeting = own;
      });
      await page.locator("#desk-name").fill("Smart Space Closet");
      await page.locator("[data-desk-name-save]").click();
      await page.waitForFunction(() => /Callers now hear|saved, but/.test(document.querySelector("[data-desk-quick-note]")?.textContent ?? ""), null, { timeout: 60_000 });
      const s5 = await saved();
      check("a hello in the owner's own words is kept when the name is saved", s5?.sayName === "Smart Space Closet" && s5?.profile?.greeting === own, { sayName: s5?.sayName, greeting: s5?.profile?.greeting });
      check("…and the card says the hello does not say the name yet, pointing at the one button — not \"Callers now hear\"", /The name is saved, but your hello is in your own words/.test(await text("[data-desk-quick-note]")) && !/Callers now hear/.test(await text("[data-desk-quick-note]")) && (await page.locator("[data-desk-hello-fix]").isVisible()), await text("[data-desk-quick-note]"));
      await shot(page, "2d-own-words-kept", "[data-desk-quick]");
      // The standard hello also corrects a line about the company that opens with the name the old hello carried.
      await setDesk((cur) => {
        cur.profile.greeting = defaultGreeting("d");
        cur.profile.about = "d is a custom closets company.";
      });
      await page.locator("[data-desk-hello-fix]").click();
      await page.waitForFunction(() => !document.querySelector("[data-desk-hello-off]"), null, { timeout: 60_000 });
      const s6 = await saved();
      check("Use the standard hello: the hello for the name callers hear, and the line about the company with it", s6?.profile?.greeting === "Hello, it's Smart Space Closet on a recorded line. How can I help you?" && s6?.profile?.about === "Smart Space Closet is a custom closets company.", { greeting: s6?.profile?.greeting, about: s6?.profile?.about });
    }

    // ── what is typed and not on the calls yet ──
    await page.locator("#desk-business").fill("roofing");
    check("another kind of business typed: not on the calls yet, and which button puts it there", /Not on your calls yet — calls still answer as custom closets/.test(await text('[data-desk-not-live="kind"]')) && /Preset the desk/.test(await text('[data-desk-not-live="kind"]')), await text('[data-desk-not-live="kind"]'));
    await page.locator("#desk-brief").fill("We replace and repair roofs in Bellevue.");
    check("a description not written up yet: said so, by the box", /Not on your calls yet — press Write it professionally/.test(await text('[data-desk-not-live="brief"]')), await text('[data-desk-not-live="brief"]'));
    await shot(page, "3-not-live");
    await page.locator("[data-desk-compose]").click();
    await page.waitForFunction(() => !document.querySelector('[data-desk-not-live="kind"]'), null, { timeout: 120_000 });
    const s3 = await saved();
    check("Write it professionally with another kind of business starts over from that business", s3?.business === "roofing" && (s3?.profile?.services ?? []).some((x) => /roof/i.test(x)) && !(s3?.profile?.services ?? []).some((x) => /closet/i.test(x)), { business: s3?.business, services: s3?.profile?.services?.slice(0, 4) });
    check("…and keeps the name callers hear", s3?.sayName === "Smart Space Closet" && /Smart Space Closet/.test(s3?.profile?.greeting ?? ""), s3?.profile?.greeting);
    check("no script error on the page", errors.length === 0, errors);

    // ── on a phone ──
    const phone = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 } });
    const pp = await phone.newPage();
    await pp.goto(`${BASE}/dashboard/phone?tab=settings&step=business`, NAV);
    await pp.locator("[data-desk-quick]").waitFor({ timeout: 300_000 });
    await pp.waitForTimeout(600);
    check("on a phone the quick setup fits: nothing scrolls sideways", await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (SHOTS) await pp.locator("[data-desk-quick]").screenshot({ path: path.join(SHOTS, "4-quick-phone.png") });
    await phone.close();
  } finally {
    await browser.close();
    fake.close();
    // The stand's desk and the company's name, as they were.
    if (org) await db.organization.update({ where: { id: mem.organizationId }, data: { name: org.name } }).catch(() => null);
    if (before) await db.syncState.update({ where: { key }, data: { cursor: before.cursor } }).catch(() => null);
    else await db.syncState.delete({ where: { key } }).catch(() => null);
    await disconnect();
    console.log(bad ? `ai-desk-setup walk: ${bad} FAILED, ${good} ok` : `ai-desk-setup walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
