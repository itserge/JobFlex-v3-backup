// THE INVESTORS' LOOK-ONLY VISIT (2026-12-10) — the rules, pure. lib/demoLock: what a guest's request may still write
// (reads always; of writes, only nobody's rows — the page-view count, the menu's marks, look-up caches, the rate
// limiter's counters), and the error a refusal throws. lib/investorDemoShared: the door's row as kept, the link a
// guest came through, and when a visit is open, closed or ended.
//
// Run: npx tsx --tsconfig tsconfig.json qa/tests/logic/investor-demo.check.ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEMO_LOCKED_PATH, DEMO_MESSAGE, DemoLockedError, demoMayWrite, demoRequest, refuseInDemo } from "../../../src/lib/demoLock";
import { DEMO_ADMIN_BACK, DEMO_GUEST_EMAIL, DEMO_LEAVE_PATH, DEMO_OFF, DEMO_VISIT_MS, cleanDemo, demoBackPath, demoBackToken, demoByAdmin, demoOverPath, demoVisitState } from "../../../src/lib/investorDemoShared";
import { QA_EMAIL_DOMAIN } from "../../../src/lib/qaEmail";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra !== "" ? " — " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : ""}`);
};

void (async () => {
  console.log("── what a guest's request may write");
  const READS = ["findMany", "findFirst", "findUnique", "count", "aggregate", "groupBy"];
  const WRITES = ["create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert", "delete", "deleteMany"];
  check("every read is allowed, on any table", ["Client", "Proposal", "User", "SyncState", "Subscription"].every((m) => READS.every((op) => demoMayWrite(m, op))));
  const COMPANY = ["Client", "Lead", "Proposal", "Job", "Project", "Invoice", "Payment", "Message", "SmsMessage", "Organization", "Membership", "Invite", "Appointment", "RoofMeasurement", "HvacEstimate"];
  check("no write on the company's own tables", COMPANY.every((m) => WRITES.every((op) => !demoMayWrite(m, op))), COMPANY.filter((m) => WRITES.some((op) => demoMayWrite(m, op))));
  check("…nor on the guest's own account, a subscription, a support ticket or the activity trail", ["User", "Account", "Session", "Subscription", "SupportTicket", "SupportMessage", "ActivityEvent", "WebhookEvent"].every((m) => WRITES.every((op) => !demoMayWrite(m, op))));
  check("nobody's rows stay writable: the page-view count, the menu's marks, look-up caches", ["PageView", "NavSeen", "ProductPriceCache", "ParcelCache", "ParcelMiss", "SolarCache"].every((m) => WRITES.every((op) => demoMayWrite(m, op))));
  check("the key→string store: only the rate limiter's counters", demoMayWrite("SyncState", "upsert", { where: { key: "rl:login:ip:1.2.3.4" }, create: { key: "rl:login:ip:1.2.3.4", cursor: "1" }, update: { cursor: "2" } }) && demoMayWrite("SyncState", "create", { data: { key: "rl:x", cursor: "1" } }) && demoMayWrite("SyncState", "delete", { where: { key: "rl:x" } }));
  check("…a setting kept there is not", !demoMayWrite("SyncState", "upsert", { where: { key: "statsHidden" }, create: { key: "statsHidden", cursor: "[]" }, update: { cursor: "[]" } }) && !demoMayWrite("SyncState", "update", { where: { key: "investorDemo" }, data: { cursor: "{}" } }) && !demoMayWrite("SyncState", "create", { data: { key: "orgTools:abc", cursor: "{}" } }));
  check("…nor a write that names no single key, or several", !demoMayWrite("SyncState", "deleteMany", { where: { key: { startsWith: "rl:" } } }) && !demoMayWrite("SyncState", "updateMany", {}) && !demoMayWrite("SyncState", "create", { data: {} }) && !demoMayWrite("SyncState", "upsert", undefined));
  check("a key that only starts like the limiter's is not the limiter's", !demoMayWrite("SyncState", "create", { data: { key: "rlx:1", cursor: "1" } }) && !demoMayWrite("SyncState", "create", { data: { key: " rl:1", cursor: "1" } }));
  check("no model named (a raw statement) is not this rule's: the client refuses those apart", demoMayWrite(undefined, "create"));

  console.log("── outside a request nothing is locked");
  check("a script, a cron or a check is no guest: no request, no lock", (await demoRequest()) === false && (await refuseInDemo().then(() => true, () => false)));

  console.log("── the refusal");
  const err = new DemoLockedError();
  check("it carries the words a guest reads", err.message === DEMO_MESSAGE && /nothing is saved, sent or charged/.test(DEMO_MESSAGE) && err.name === "DemoLockedError");
  check("…and Next's redirect to the page that says so, a page outside the app", err.digest === `NEXT_REDIRECT;push;${DEMO_LOCKED_PATH};303;` && DEMO_LOCKED_PATH === "/demo/locked" && !["/dashboard", "/admin", "/v3", "/mobile-", "/influencer", "/trade-services"].some((p) => DEMO_LOCKED_PATH.startsWith(p)));

  console.log("── the door's row");
  check("nothing kept, or rubbish: closed", JSON.stringify(cleanDemo(null)) === JSON.stringify(DEMO_OFF) && cleanDemo("on").on === false && cleanDemo({ on: "yes" }).on === false);
  check("open only with a company and a guest to open it with", cleanDemo({ on: true, orgId: "o1", userId: "u1" }).on === true && cleanDemo({ on: true, orgId: "o1" }).on === false && cleanDemo({ on: true, userId: "u1" }).on === false && cleanDemo({ on: true, orgId: " ", userId: "u1" }).on === false);
  check("closed keeps its company and guest for the next opening", (() => { const d = cleanDemo({ on: false, orgId: "o1", userId: "u1", at: "2026-12-10T00:00:00Z", by: "a@b.c" }); return !d.on && d.orgId === "o1" && d.userId === "u1" && d.by === "a@b.c"; })());

  console.log("── the link a guest came through");
  const TOKEN = "AbCdEfGh_1234567-xyz";
  check("an investor link's own page, and nothing else", demoBackPath(`/investors/${TOKEN}`) === `/investors/${TOKEN}` && demoBackToken(`/investors/${TOKEN}`) === TOKEN);
  check("not another site, not a deeper page, not a short or odd token", [`https://evil.example/investors/${TOKEN}`, `//evil.example/investors/${TOKEN}`, `/investors/${TOKEN}/platform`, "/investors/short", `/investors/${TOKEN}?x=1`, "/dashboard", null, undefined, 7].every((v) => demoBackPath(v) === null && demoBackToken(v) === null));
  check("a visit that is over goes back to that link's platform page with the reason", demoOverPath(`/investors/${TOKEN}`, "ended") === `/investors/${TOKEN}/platform?visit=ended` && demoOverPath(`/investors/${TOKEN}`, "closed") === `/investors/${TOKEN}/platform?visit=closed`);
  check("…and to the front page when the link is not one", demoOverPath("https://evil.example/", "closed") === "/" && demoOverPath(null, "ended") === "/");

  console.log("── a visit, now");
  const now = Date.parse("2026-12-10T18:00:00Z");
  const demo = cleanDemo({ on: true, orgId: "o1", userId: "guest" });
  const visit = (o: Partial<Parameters<typeof demoVisitState>[0]> = {}) => demoVisitState({ demo, userId: "guest", until: now + 60_000, linkOpen: true, now, ...o });
  check("the door open, the link live, the hours not up: open", visit() === "open");
  check("the door shut: closed", visit({ demo: cleanDemo({ on: false, orgId: "o1", userId: "guest" }) }) === "closed");
  check("the link it came through closed: closed", visit({ linkOpen: false }) === "closed");
  check("not the guest the door knows (a stamp from an earlier guest): closed", visit({ userId: "someone-else" }) === "closed");
  check("the hours up: ended — the link opens another", visit({ until: now - 1 }) === "ended" && visit({ until: now }) === "open");
  check("no end on the stamp: ended, never open for good", visit({ until: null }) === "ended" && visit({ until: undefined }) === "ended");
  check("a shut door outranks hours that are up", visit({ demo: DEMO_OFF, until: now - 1 }) === "closed");
  check("a visit lasts four hours", DEMO_VISIT_MS === 4 * 60 * 60_000);

  // AN ADMIN'S OWN LOOK (2026-12-10: "make in admin investors a link to see the platform live as well — there is no
  // way to look at it, only for those who have links"): from Admin → Investors, with no investor link.
  console.log("── an admin's own look");
  check("it goes back to Admin → Investors, and is told from a reader's visit by that", demoBackPath(DEMO_ADMIN_BACK) === "/admin/investors" && demoByAdmin(DEMO_ADMIN_BACK) && !demoByAdmin(`/investors/${TOKEN}`) && demoBackToken(DEMO_ADMIN_BACK) === null);
  check("…no other admin page, and nothing that only starts like it", ["/admin", "/admin/investors/", "/admin/investors?x=1", "/admin/users", "https://evil.example/admin/investors"].every((v) => demoBackPath(v) === null && !demoByAdmin(v)));
  check("it needs no open door and no link: open with the door shut", visit({ admin: true, linkOpen: false, demo: cleanDemo({ on: false, orgId: "o1", userId: "guest" }) }) === "open");
  check("…but still the guest the door knows, and its hours", visit({ admin: true, userId: "someone-else" }) === "closed" && visit({ admin: true, until: now - 1 }) === "ended" && visit({ admin: true, until: null }) === "ended");
  check("…and a reader's visit gains nothing from it: door shut or link closed is still closed", visit({ admin: false, demo: cleanDemo({ on: false, orgId: "o1", userId: "guest" }) }) === "closed" && visit({ linkOpen: false }) === "closed");
  check("a look whose hours are up goes to the address that puts the admin's sign-in back", demoOverPath(DEMO_ADMIN_BACK, "ended") === DEMO_LEAVE_PATH && demoOverPath(DEMO_ADMIN_BACK, "closed") === "/api/demo/leave");
  check("the guest's address is one of the QA domain: the demo company stays out of every statistic", DEMO_GUEST_EMAIL.endsWith(QA_EMAIL_DOMAIN) && DEMO_GUEST_EMAIL === "investor-guest@qa.jobflex.test");

  console.log("── every door that sends or spends asks first");
  const src = (file: string) => readFileSync(path.join(__dirname, "../../../src", file), "utf8");
  const GUARDS: Array<[string, RegExp, string]> = [
    ["lib/db.ts", /await assertDemoWrite\(model, operation, args\)/, "the database client: every model write"],
    ["lib/db.ts", /\$executeRaw\(\{ args, query \}\) \{\s*await refuseInDemo\(\);[\s\S]*\$executeRawUnsafe\(\{ args, query \}\) \{\s*await refuseInDemo\(\);/, "the database client: raw statements"],
    ["lib/orgContext.ts", /if \(session\.user\.demo \|\| session\.user\.email === DEMO_GUEST_EMAIL\) \{\s*await noteDemoRequest\(\);[\s\S]*await holdDemoOpen\(/, "every request of a guest — by its stamp or by who it is: noted, and its visit held open"],
    ["lib/sdk/openai.ts", /!== "GET"\) await refuseInDemo\(\);\s*const res = await fetch\(input, init\);/, "OpenAI: every paid request"],
    ["lib/sdk/speech.ts", /export async function makeSpeech[^{]*\{[\s\S]{0,160}await refuseInDemo\(\);/, "the voice: a whole sound"],
    ["lib/sdk/speech.ts", /export async function streamSpeech[\s\S]{0,260}await refuseInDemo\(\);/, "the voice: a stream"],
    ["lib/externalCall.ts", /!== "GET"\) await \(await import\("@\/lib\/demoLock"\)\)\.refuseInDemo\(\);/, "metered outside calls that are not a plain read"],
    ["lib/limitsEngine.ts", /export async function enforcePlanLimit\([\s\S]{0,420}await refuseInDemo\(\);/, "every counted feature"],
    ["lib/paidCaps.ts", /export async function takePaidCap[\s\S]{0,260}if \(await demoRequest\(\)\) return \{ ok: false, capped: true, error: DEMO_MESSAGE \};/, "paid calls"],
    ["lib/trialMeter.ts", /export async function enforceTrialCap[\s\S]{0,200}await refuseInDemo\(\);/, "the trial's ceilings"],
    ["lib/sdk/stripe.ts", /export async function getStripeClient\(\)[\s\S]{0,260}await refuseInDemo\(\);/, "Stripe"],
    ["lib/sdk/resend.ts", /if \(await demoRequest\(\)\) return \{ id: "demo:skipped", skipped: true as const \};/, "email"],
    ["lib/sms/send.ts", /if \(await demoRequest\(\)\) return \{ ok: true, id: "demo:skipped", status: "SKIPPED", why: "demo" \};/, "texts"],
    ["lib/sdk/twilio.ts", /export async function twilioClient[\s\S]{0,220}await refuseInDemo\(\);/, "Twilio: calls and numbers"],
    ["lib/sdk/twilio.ts", /if \(await demoRequest\(\)\) return \{ sid: "demo", skipped: true as const \};/, "Twilio: a text sent directly"],
  ];
  for (const [file, re, what] of GUARDS) check(`${what} (${file})`, re.test(src(file)));
  const auth = src("lib/auth.ts");
  check("the guest's own sign-in stamps a session look-only", /if \(account\?\.provider === DEMO_PROVIDER && user\) \{\s*token\.demo = true;/.test(auth));
  check("…and a session of the guest account that came any other way is stamped too, with its hours already up", (auth.match(/token\.demo = true/g) ?? []).length === 2 && /if \(dbUser\.email === DEMO_GUEST_EMAIL && token\.demo !== true\) \{\s*token\.demo = true;\s*token\.demoUntil = 0;\s*token\.demoBack = null;/.test(auth));
  check("…that sign-in asks the server who the reader is, never the browser", /id: DEMO_PROVIDER,[\s\S]{0,1500}guestForInvestorLink\(token\)/.test(auth) && /visitorForLink\(token\)[\s\S]{0,200}mayRead\(visitor, settings\.approveReaders\)/.test(src("lib/investorDemo.ts")));
  const enter = src("actions/investorDemo.ts");
  check("an admin's own look: the action checks the admin before anything is made, and keeps the admin's own sign-in aside", /export async function enterDemoAsAdminAction\(\): Promise<void> \{\s*await requirePlatformAdmin\(\);[\s\S]*openDemoForAdmin\(\)[\s\S]*!session\.user\.demo\) await keepOwnSession\(\);[\s\S]*signIn\(DEMO_PROVIDER, \{ ticket, redirectTo: "\/dashboard" \}\)/.test(enter));
  const tickets = src("lib/investorDemo.ts");
  check("…its ticket is kept hashed, lives two minutes and is spent by its first presentation", /const TICKET_TTL_MS = 2 \* 60_000;/.test(tickets) && /`demo-ticket:\$\{hashToken\(raw\)\}`/.test(tickets) && /await db\.syncState\.delete\(\{ where: \{ key \} \}\)\.catch\(\(\) => \{\}\);\s*try \{/.test(tickets));
  const back = src("lib/demoReturn.ts");
  check("…and only a guest's request puts a kept sign-in back: a browser signed in as somebody is left as it is", /if \(session\?\.user && !session\.user\.demo\) \{[\s\S]{0,200}return "\/dashboard";/.test(back) && /httpOnly: true, sameSite: "lax"/.test(back));

  console.log(bad ? `\n${bad} FAILED` : "\nALL PASS");
  process.exit(bad ? 1 : 0);
})();
