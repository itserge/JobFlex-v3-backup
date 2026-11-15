// NO PASSWORD ON THE SIGN-UP (owner, 2026-11-15 — CLAUDE.md "No password sign-up"). The owner pressed the deck
// landing's trial button and was shown a form with Google and TWO password fields: the old password sign-up, which
// the register page drew whenever the "straight to Professional" plan came back empty (a catalogue read that failed)
// and the passwordless switch was off. That form is gone; this guards it never comes back, against a PRODUCTION
// build (../_lib/_prod-server):
//   · every combination of the switches that touch the sign-up — Admin → Trials' plan rule (pick / auto), the Plans
//     switch (Classic / Base + Tools), the trial's card (card / no card) and the retired steps row (`signupFlow`:
//     3-step, passwordless) — each with the links and cookies that used to choose a form: `?flow=off`, the
//     `jf_signup_flow` cookie, `?view=app`, the deck landing's `?industry=decking&edition=deck`, `?plan=`, a refused
//     step 1 (`?e1=`), a stale Google handle (`?gsu=`), `?checkout=pick`; at 1440 and at 390 (iPhone, Instagram):
//     not one `input[type=password]` anywhere in the page, and step 1 is the passwordless form (#step1 with an email
//     or phone field);
//   · with QA_DATABASE_URL (a COPY of dev.db — the check renames a table in it and puts it back): the plan catalogue
//     unreadable (PricingPlan renamed) under "auto" — step 1 is still the passwordless form, with no "$0" price line.
// The switches' rows are put back as they were. Nothing is submitted; no mail, no Stripe.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/signup/signup-no-password.check.ts
// QA_NOPW_URL=http://localhost:NNNN uses a server already up (no build, no start; it must read the same database).
import type { ChildProcess } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { ensureBuild, playwright, startServer, stopServer } from "../_lib/_prod-server";

const PORT = Number(process.env.QA_NOPW_PORT || 3318);
const BASE = (process.env.QA_NOPW_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const DB_URL = process.env.QA_DATABASE_URL || "";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const IG_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 356.0.0.21.107 (iPhone15,3; iOS 18_1; en_US; en; scale=3.00; 1290x2796; 653423171)";
const db = new PrismaClient(DB_URL ? { datasources: { db: { url: DB_URL } } } : undefined);
let bad = 0;
const check = (name: string, ok: boolean, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };
const note = (name: string, extra = "") => console.log(`note ${name}${extra ? " — " + extra : ""}`);
const octet = () => 1 + Math.floor(Math.random() * 250);
// The switches read through a ten-second cache per server instance.
const CACHE_WAIT_MS = 11_000;

const KEYS = ["signupPlan", "pricingModel", "trialPolicy", "signupFlow"] as const;
type Combo = { plan: "pick" | "auto"; pricing: "classic" | "tools"; card: boolean; flow: "3-step" | "passwordless" };
const at = () => new Date().toISOString();
function rows(c: Combo): Record<(typeof KEYS)[number], object> {
  return {
    signupPlan: { mode: c.plan, by: "signup-no-password.check", at: at() },
    pricingModel: { mode: c.pricing, by: "signup-no-password.check", at: at(), onSince: c.pricing === "tools" ? at() : null },
    trialPolicy: { requiresCard: c.card, by: "signup-no-password.check", at: at() },
    // The retired steps switch: nothing may read it any more — a 3-step row is the old password default.
    signupFlow: c.flow === "passwordless" ? { steps: 2, passwordless: true, by: "signup-no-password.check", at: at() } : { steps: 3, by: "signup-no-password.check", at: at() },
  };
}
async function setCombo(c: Combo) {
  const r = rows(c);
  for (const k of KEYS) {
    const cursor = JSON.stringify(r[k]);
    await db.syncState.upsert({ where: { key: k }, create: { key: k, cursor }, update: { cursor } });
  }
  await new Promise((res) => setTimeout(res, CACHE_WAIT_MS));
}

type Kind = "desk" | "phone" | "ig";
type Visit = { path: string; kind: Kind; cookie?: { name: string; value: string } };
const VISITS: Visit[] = [
  { path: "/auth/register", kind: "desk" },
  { path: "/auth/register?industry=decking&edition=deck", kind: "phone" },
  { path: "/auth/register?industry=decking&edition=deck&flow=off", kind: "desk", cookie: { name: "jf_signup_flow", value: "off" } },
  { path: "/auth/register?flow=off&view=app&industry=roofing", kind: "phone" },
  { path: "/auth/register?plan=professional&e1=taken&name=No%20Password&email=nopw%40example.test", kind: "desk" },
  { path: "/auth/register?gsu=not-a-handle&checkout=pick", kind: "ig" },
];

async function look(browser: any, v: Visit): Promise<{ pw: number; step1: boolean; contact: boolean; price0: boolean; errs: string[] }> {
  const phone = v.kind !== "desk";
  const ctx = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: phone,
    hasTouch: phone,
    deviceScaleFactor: phone ? 2 : 1,
    userAgent: v.kind === "desk" ? DESK : v.kind === "ig" ? IG_IOS : IPHONE,
    locale: "en-US",
  });
  const host = new URL(BASE).hostname;
  const cookies = [{ name: "jf_consent", value: encodeURIComponent(JSON.stringify({ v: 1, at: at(), analytics: false, marketing: false, ack: true })), domain: host, path: "/" }];
  if (v.cookie) cookies.push({ ...v.cookie, domain: host, path: "/" });
  await ctx.addCookies(cookies);
  const ip = `10.${octet()}.${octet()}.${octet()}`;
  await ctx.route("**/*", (route: any) => {
    const u = route.request().url();
    if (u.startsWith(BASE)) return route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": ip } });
    if (/facebook\.(com|net)|posthog|googletagmanager|google-analytics|doubleclick|accounts\.google\.com|checkout\.stripe\.com/.test(u)) return route.fulfill({ status: 204, body: "" });
    return route.continue();
  });
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e: any) => errs.push("pageerror: " + String(e?.message || e).slice(0, 200)));
  page.on("response", (r: any) => { if (r.status() >= 500 && r.url().startsWith(BASE)) errs.push(`HTTP ${r.status()} ${r.url().slice(BASE.length)}`); });
  try {
    await page.goto(BASE + v.path, { waitUntil: "load", timeout: 180000 });
    await page.waitForTimeout(1500);
    // After hydration, and after the Email | Phone switch is pressed where there is one: still no password anywhere.
    const phoneSwitch = page.locator('#step1 [role="tab"], #step1 button').filter({ hasText: /^Phone$/ }).first();
    if (await phoneSwitch.count()) await phoneSwitch.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      pw: document.querySelectorAll('input[type="password"]').length,
      step1: !!document.querySelector("#step1"),
      contact: !!document.querySelector('#step1 input[type="email"], #step1 #email, #step1 #mobile'),
      price0: /\$0 \(with this plan\)|then \$0\b/.test(document.querySelector("#step1")?.textContent ?? ""),
    }));
    return { ...r, errs };
  } finally {
    await ctx.close();
  }
}

async function main() {
  const pw = playwright();
  let server: ChildProcess | null = null;
  const before = new Map<string, string | null>();
  for (const k of KEYS) before.set(k, (await db.syncState.findUnique({ where: { key: k } }))?.cursor ?? null);
  let renamed = false;
  try {
    if (!process.env.QA_NOPW_URL) {
      ensureBuild(note);
      server = await startServer(PORT, { STRIPE_SECRET_KEY: "", RESEND_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", SMTP_PASSWORD: "", ...(DB_URL ? { DATABASE_URL: DB_URL } : {}) }, "QA_NOPW_PORT");
    }
    const browser = await pw.chromium.launch({ channel: "chrome", args: ["--disable-blink-features=AutomationControlled"] }).catch(() => pw.chromium.launch());
    try {
      for (const plan of ["pick", "auto"] as const)
        for (const pricing of ["classic", "tools"] as const)
          for (const card of [true, false])
            for (const flow of ["3-step", "passwordless"] as const) {
              const c: Combo = { plan, pricing, card, flow };
              const label = `${plan} · ${pricing} · ${card ? "card" : "no card"} · old row ${flow}`;
              await setCombo(c);
              for (const v of VISITS) {
                const r = await look(browser, v);
                check(`[${label}] ${v.kind} ${v.path}${v.cookie ? ` +${v.cookie.name}=${v.cookie.value}` : ""}: no password field, the passwordless step 1`, r.pw === 0 && r.step1 && r.contact && r.errs.length === 0, JSON.stringify(r));
              }
            }

      // The catalogue unreadable — only on a copy of the database (the table is renamed and put back).
      if (DB_URL && /^file:/.test(DB_URL) && !/[\\/]dev\.db$/.test(DB_URL.replace(/\?.*$/, ""))) {
        await db.$executeRawUnsafe('ALTER TABLE "PricingPlan" RENAME TO "PricingPlan_qa_off"');
        renamed = true;
        for (const card of [true, false]) {
          await setCombo({ plan: "auto", pricing: "classic", card, flow: "3-step" });
          for (const v of VISITS.slice(0, 2)) {
            const r = await look(browser, v);
            check(`[catalogue unreadable · auto · ${card ? "card" : "no card"}] ${v.kind} ${v.path}: the passwordless step 1, no password, no "$0" price`, r.pw === 0 && r.step1 && r.contact && !r.price0 && r.errs.length === 0, JSON.stringify(r));
          }
        }
      } else note("catalogue failure", "skipped — set QA_DATABASE_URL=file:<a copy of dev.db> to run it (the check renames PricingPlan in it)");
    } finally {
      await browser.close();
    }
  } finally {
    if (renamed) await db.$executeRawUnsafe('ALTER TABLE "PricingPlan_qa_off" RENAME TO "PricingPlan"').catch((e) => console.error("PUT PricingPlan BACK BY HAND:", e));
    for (const k of KEYS) {
      const cursor = before.get(k);
      if (cursor === null || cursor === undefined) await db.syncState.deleteMany({ where: { key: k } });
      else await db.syncState.upsert({ where: { key: k }, create: { key: k, cursor }, update: { cursor } });
    }
    stopServer(server);
    await db.$disconnect();
  }
  if (bad) {
    console.log(`\n${bad} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
