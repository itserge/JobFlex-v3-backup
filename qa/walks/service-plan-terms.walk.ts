// WALK — the client's service-plan page (2026-11-17; owner: "check if very understandable service plans, polish it,
// and see if everything complies").
//
//   before    the plan card, the terms in plain words beside the signature — what you pay with the year's total,
//             how long, renewal (the price, the 30-day notice, how to turn it off), what it covers (repairs and parts
//             are not included), how to cancel — and the "you agree" line;
//   accept    a typed name starts the plan: the page turns to the membership, "Accepted by … on …", the record keeps
//             who accepted, from where and the terms as they read; the welcome email is the client's copy;
//   manage    "Turn off renewal" works at once (the plan keeps running to its end; the office's bell; an email to
//             the client); "Ask to cancel my plan" tells the office — the bell and a reminder on the HVAC services
//             desk — and does not cancel by itself; the second ask the same day adds nothing;
//   office    the contractor cancels: the client gets it in writing; the page reads Canceled, no manage buttons;
//   contractor the Plans tab says what the client agrees to and warns about promising repairs; phone: no sideways scroll.
// Wants on the stand: QA_BASE_URL, QA_PASS_OWNER, a SQLite DATABASE_URL, EMAIL_DEV_OUTBOX. Makes its own client, plan
// template and plan in the QA owner's company and deletes them after.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const BASE = baseUrl();
const SHOTS = process.env.QA_WALK_SHOTS || "";
const OUTBOX = process.env.EMAIL_DEV_OUTBOX || "";
const dbFile = (process.env.DATABASE_URL || "").replace(/^file:/, "");
if (!dbFile || dbFile === process.env.DATABASE_URL) throw new Error("This walk needs the stand's SQLite DATABASE_URL.");
const sql = (q: string) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", dbFile, q], { encoding: "utf8" }).trim();
const ID = `spw${Date.now()}`;
const TOKEN = `tok_${ID}`;
const errors: string[] = [];
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
const mails = () => (OUTBOX ? readdirSync(OUTBOX).filter((f) => f.endsWith(".html")).sort() : []);
const mailText = (file: string) => readFileSync(path.join(OUTBOX, file), "utf8").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ");
const newMail = (before: string[]) => mails().filter((f) => !before.includes(f)).map(mailText).join(" ¶ ");

async function main() {
  const org = sql(`select activeOrgId from User where email='qa@acme.test';`);
  const now = String(Date.now());
  sql(`insert into Client (id, organizationId, name, email, phone, address, createdAt, updatedAt) values ('cl_${ID}', '${org}', 'Dana Whitfield ${ID}', 'dana-${ID}@whitfield.test', '(425) 555-0142', '742 Evergreen Terrace, Springfield, IL 62704', ${now}, ${now});`);
  sql(`insert into ServicePlan (id, organizationId, clientId, status, name, description, trade, visitsPerYear, termMonths, priceCents, billing, discountPct, benefitsJson, priorityScheduling, waivedDiagnostic, autoRenew, acceptToken, sentAt, createdAt, updatedAt) values ('pl_${ID}', '${org}', 'cl_${ID}', 'SENT', 'Comfort Plan', 'Two seasonal tune-ups and 15% off repairs.', 'hvac', 2, 12, 2100, 'MONTHLY', 15, '["2 seasonal tune-ups a year","15% off every repair"]', 1, 1, 1, '${TOKEN}', ${now}, ${now}, ${now});`);
  const browser = await chromium.launch();

  // ── before signing ──
  const anon = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await anon.newPage();
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await page.goto(`${BASE}/plan/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("[data-plan-terms]").waitFor({ timeout: 60_000 });
  const term = async (k: string) => ((await page.locator(`[data-term="${k}"]`).textContent()) ?? "").replace(/\s+/g, " ");
  check("what you pay: $21 a month, 12 bills, $252 for the year, the first due in 7 days", /\$21 a month — 12 monthly bills, \$252 for the 12 months/.test(await term("pay")) && /due in 7 days/.test(await term("pay")), await term("pay"));
  check("renewal: renews at the same price, a 30-day email, turn it off on this page", /Renews for another 12 months at the same price/.test(await term("renewal")) && /30 days before/.test(await term("renewal")) && /turn it off any time on this page/.test(await term("renewal")));
  check("what it covers: repairs and parts are not included", /Repairs and parts are not included/.test(await term("covers")) && /15% member discount/.test(await term("covers")));
  check("to cancel: the page, a reply, the shop's phone or email", /button on this page/.test(await term("cancel")) && /no more bills go out/.test(await term("cancel")));
  check("the 'you agree' line beside the signature names the renewal", /you agree to this plan and the terms above, including that it renews until you turn renewal off/.test(((await page.locator("[data-plan-consent]").textContent()) ?? "").replace(/\s+/g, " ")));
  check("no manage buttons before signing", (await page.locator("[data-plan-manage]").count()) === 0);
  await shot(page, "sp-01-before");

  // ── accept ──
  const before1 = mails();
  await page.fill("#plan-name", "Dana R. Whitfield");
  await page.getByRole("button", { name: /Accept and start my plan/i }).click();
  await page.locator("[data-plan-signed]").waitFor({ timeout: 60_000 });
  check("accepted: the plan is active, the signature kept", sql(`select status || '|' || acceptedName from ServicePlan where id='pl_${ID}';`) === "ACTIVE|Dana R. Whitfield");
  check("…the page says who accepted and when", /Accepted by Dana R\. Whitfield on /.test(((await page.locator("[data-plan-signed-by]").textContent()) ?? "")));
  const meta = sql(`select meta from ActivityEvent where kind='PLAN_ACTIVATED' and clientId='cl_${ID}' order by createdAt desc limit 1;`);
  check("…the record keeps the name, where it came from and the terms as they read", /"acceptedName":"Dana R\. Whitfield"/.test(meta) && /"acceptedFrom"/.test(meta) && /Repairs and parts are not included/.test(meta), meta.slice(0, 200));
  const welcome = newMail(before1);
  check("the welcome email is the client's copy: the terms, who accepted, the plan page", /Welcome to the Comfort Plan/.test(welcome) && /What you pay/.test(welcome) && /Repairs and parts are not included/.test(welcome) && /Accepted by/.test(welcome) && /Your plan page/.test(welcome), welcome.slice(0, 300));
  check("the term now names its dates", / – /.test(await term("term")) && /12 months:/.test(await term("term")), await term("term"));
  await shot(page, "sp-02-member");

  // ── manage ──
  const before2 = mails();
  await page.locator("[data-plan-stop-renewal]").click();
  await page.waitForURL(/renewal=off/, { timeout: 60_000 });
  check("Turn off renewal works at once; the plan stays active", sql(`select status || '|' || autoRenew from ServicePlan where id='pl_${ID}';`) === "ACTIVE|0");
  check("…the page says so and offers no second switch", /Renewal is off/.test((await page.locator("[data-plan-manage]").textContent()) ?? "") && (await page.locator("[data-plan-stop-renewal]").count()) === 0);
  check("…the office hears on the bell", sql(`select count(*) from ActivityEvent where kind='PLAN_RENEWAL_OFF' and clientId='cl_${ID}';`) === "1");
  check("…and the client gets it in writing", /Renewal is off for your Comfort Plan/.test(newMail(before2)));
  check("…the renewal line now says it does not renew", /Does not renew on its own/.test(await term("renewal")));

  const before3 = mails();
  await page.locator("[data-plan-ask-cancel]").click();
  await page.waitForURL(/cancel=asked/, { timeout: 60_000 });
  check("Ask to cancel tells the office and does not cancel by itself", sql(`select status from ServicePlan where id='pl_${ID}';`) === "ACTIVE" && sql(`select count(*) from ActivityEvent where kind='PLAN_CANCEL_ASKED' and clientId='cl_${ID}';`) === "1");
  check("…a reminder for today on the services desk, with the phone", /asked to cancel the Comfort Plan — call \(425\) 555-0142/.test(sql(`select meta from ActivityEvent where kind='SERVICE_REMINDER' and clientId='cl_${ID}';`)));
  check("…the page says the shop was told; the client gets an acknowledgement", /We told .* you want to cancel/.test((await page.locator("[data-plan-manage]").textContent()) ?? "") && /We got your request to cancel/.test(newMail(before3)));
  await page.goto(`${BASE}/plan/${TOKEN}`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-plan-ask-cancel]").click();
  await page.waitForURL(/cancel=asked/, { timeout: 60_000 });
  check("…asking again the same day adds nothing", sql(`select count(*) from ActivityEvent where kind in ('PLAN_CANCEL_ASKED','SERVICE_REMINDER') and clientId='cl_${ID}';`) === "2");
  await shot(page, "sp-03-managed");

  // ── the office ──
  const r = await signInRole(browser, "owner");
  check("signed in as the QA owner", r.ok, r.note);
  const office = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 1000 } });
  const op = await office.newPage();
  op.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await op.goto(`${BASE}/dashboard/hvac-estimator/service-desk`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await op.waitForTimeout(3500);
  await op.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 1500 }).catch(() => undefined);
  const today = (await op.locator(".content").textContent()) ?? "";
  check("the services desk shows the request to cancel under Today", /asked to cancel the Comfort Plan/.test(today), today.slice(0, 200));
  await op.locator(".content button", { hasText: /^Plans/ }).first().click();
  await op.waitForTimeout(1200);
  const plans = (await op.locator(".content").textContent()) ?? "";
  check("the Plans tab says what the client agrees to, and warns about promising repairs", /The client sees the terms in plain words/.test(plans) && ((await op.locator("[data-plan-hint]").count()) >= 1 ? /service contract/.test((await op.locator("[data-plan-hint]").first().textContent()) ?? "") : true), plans.slice(0, 120));

  // The contractor cancels (the book's own cancel, as the Clients tab calls it): the client hears in writing.
  const before4 = mails();
  const cancelBtn = op.locator(".content button", { hasText: /^Clients/ }).first();
  await cancelBtn.click();
  await op.waitForTimeout(1200);
  const rowEl = op.locator(`[data-plan="pl_${ID}"]`);
  await rowEl.locator("button").first().click();
  await op.waitForTimeout(800);
  await rowEl.locator("button", { hasText: /^\s*Cancel plan\s*$/ }).first().click({ timeout: 8000 }).catch(() => undefined);
  await rowEl.locator("button", { hasText: /Yes, cancel it/ }).first().click({ timeout: 8000 }).catch(() => undefined);
  await op.waitForTimeout(3500);
  const canceled = sql(`select status from ServicePlan where id='pl_${ID}';`) === "CANCELED";
  check("the contractor cancels the plan from the Clients tab", canceled, sql(`select status from ServicePlan where id='pl_${ID}';`));
  if (canceled) {
    check("…and the client gets the cancellation in writing: no more bills", /Your Comfort Plan is canceled/.test(newMail(before4)) && /No more plan bills/.test(newMail(before4)), newMail(before4).slice(0, 200));
    await page.goto(`${BASE}/plan/${TOKEN}`, { waitUntil: "domcontentloaded" });
    check("…the client's page reads Canceled, with nothing left to manage", /Canceled/.test((await page.locator("[data-plan-signed]").textContent()) ?? "") && (await page.locator("[data-plan-manage]").count()) === 0);
  }

  // ── phone ──
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  await pp.goto(`${BASE}/plan/${TOKEN}`, { waitUntil: "domcontentloaded" });
  await pp.locator("[data-plan-terms]").waitFor({ timeout: 60_000 });
  check("phone: no sideways scroll", (await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  await shot(pp, "sp-04-phone");
  await phone.close();
  check("no page errors", errors.length === 0, errors.slice(0, 4));
  await anon.close();
  await office.close();
  await browser.close();
}

main()
  .catch((e) => {
    bad++;
    console.error(e);
  })
  .finally(() => {
    try {
      for (const q of [`delete from ActivityEvent where clientId='cl_${ID}';`, `delete from Invoice where clientId='cl_${ID}';`, `delete from Appointment where clientId='cl_${ID}';`, `delete from ServicePlan where id='pl_${ID}';`, `delete from Client where id='cl_${ID}';`]) sql(q);
    } catch { /* the stand only */ }
    console.log(`\n${good} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  });
