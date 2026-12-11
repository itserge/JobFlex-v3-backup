// THE OWNER'S MOBILE PHONE, CONFIRMED BEFORE WORK (owner, 2026-12-10): the date boundary and the server's refusal.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/phone-confirm.check.ts
//
// The REAL server actions (actions/clients createClient, actions/proposals saveProposal, actions/phoneConfirm) called as
// chosen people on the local dev database (../_lib/_actionHarness: network OFF, every key blank; Twilio Verify is its
// stand-in, _stubs/sms-verify.js — nothing is texted or called). Throwaway accounts and companies, removed at the end.
//   · who owes it (lib/phoneConfirm): an owner made at or after PHONE_CONFIRM_SINCE — not one made before it, not a team
//     member, not a platform admin, not a sign-up by text (its number signs in: lib/phoneLogin);
//   · the window (lib/emailFix): "Step 2 of 2" after the email's code, the phone step alone once the email is confirmed,
//     nothing for an account made before the boundary;
//   · THE SERVER (lib/phoneGate): a server action of such an owner — called directly, with no window in the way —
//     creates no client and no proposal and answers "Confirm your phone first"; a paid look-up, a client's letter and a
//     text are refused before anything is spent or sent; reads, the window's own writes, and requests that are not a
//     server action (a page render, a cron) still go; an older account is never refused;
//   · the code (actions/phoneConfirm): a wrong number, a landline (60205 → "call me" offered), "send again" before 30 s,
//     a wrong code, a call instead of a text; the right code confirms it, User.phone is the number, and the same
//     actions now go through.
import { actAs, check, outcome, sentSms, setHeaders, summary } from "../_lib/_actionHarness";
import { randomBytes } from "node:crypto";
import { db } from "../../../src/lib/db";
import { createClient } from "../../../src/actions/clients";
import { saveProposal } from "../../../src/actions/proposals";
import { checkPhoneCode, sendPhoneCode } from "../../../src/actions/phoneConfirm";
import { PHONE_CONFIRM_SINCE, phoneDueWhy, phoneConfirmedKey, phoneDraftKey, phoneExempt } from "../../../src/lib/phoneConfirm";
import { DEMO_GUEST_EMAIL } from "../../../src/lib/investorDemoShared";
import { PHONE_FIRST, parsePhone } from "../../../src/lib/phoneConfirmShared";
import { phoneLockedRequest, refuseIfPhoneDue } from "../../../src/lib/phoneGate";
import { emailFixView } from "../../../src/lib/emailFix";
import { takeTrialCap } from "../../../src/lib/trialMeter";
import { sendEmail } from "../../../src/lib/sdk/resend";
import { sendSMS } from "../../../src/lib/sdk/twilio";

const rid = () => randomBytes(5).toString("hex");
const tag = rid();
const users: string[] = [];
const orgs: string[] = [];
const AFTER = new Date(PHONE_CONFIRM_SINCE.getTime() + 3_600_000);
const BEFORE = new Date(PHONE_CONFIRM_SINCE.getTime() - 86_400_000);
// A network of its own per run (the texts' brake per network), removed at the end with the rest of the brakes' rows.
// (Outside Next, lib/rateLimit clientIp reads no header and answers "local": that network's brake rows are cleared too.)
const IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const ACTION = { "next-action": "qa-phone-confirm", "x-forwarded-for": IP };
// A QA number (the fictional 555-01XX lines) — the stand-in records it, nothing leaves.
const PHONE = "(202) 555-01" + String(10 + Math.floor(Math.random() * 80));

async function person(label: string, opts: { email?: string; createdAt?: Date; verified?: boolean; admin?: boolean; role?: string | null; phone?: string } = {}) {
  const u = await db.user.create({
    data: {
      email: opts.email ?? `phone-confirm-${tag}-${label}@phone-check.test`,
      name: `QA Phone ${label}`,
      createdAt: opts.createdAt ?? AFTER,
      isPlatformAdmin: !!opts.admin,
      ...(opts.verified === false ? {} : { emailVerified: new Date() }),
      ...(opts.phone ? { phone: opts.phone } : {}),
    },
    select: { id: true },
  });
  users.push(u.id);
  if (opts.role !== null) {
    const o = await db.organization.create({ data: { name: `QA Phone ${tag} ${label}`, slug: `phone-confirm-${tag}-${label}`, isInternal: true }, select: { id: true } });
    orgs.push(o.id);
    await db.membership.create({ data: { userId: u.id, organizationId: o.id, role: opts.role ?? "OWNER" } });
    await db.user.update({ where: { id: u.id }, data: { activeOrgId: o.id } });
    return { id: u.id, org: o.id };
  }
  return { id: u.id, org: null as string | null };
}
const clientsOf = (org: string) => db.client.count({ where: { organizationId: org } });
const proposalsOf = (org: string) => db.proposal.count({ where: { organizationId: org } });

(async () => {
  await db.syncState.deleteMany({ where: { key: { in: ["rl:otp-sms-ip:local", "rl:otp-sms-ip-day:local"] } } });
  // ── Who owes it: the boundary and the exceptions ──────────────────────────────────────────────
  const owner = await person("owner");
  const old = await person("old", { createdAt: BEFORE });
  const edge = await person("edge", { createdAt: PHONE_CONFIRM_SINCE });
  const admin = await person("admin", { admin: true });
  const member = await person("member", { role: null });
  await db.membership.create({ data: { userId: member.id, organizationId: owner.org!, role: "MANAGER" } });
  await db.user.update({ where: { id: member.id }, data: { activeOrgId: owner.org } });
  const texted = await person("texted", { phone: "+12025550188" });
  await db.syncState.upsert({ where: { key: "phone-login:+12025550188" }, create: { key: "phone-login:+12025550188", cursor: JSON.stringify({ userId: texted.id, at: new Date().toISOString() }) }, update: { cursor: JSON.stringify({ userId: texted.id, at: new Date().toISOString() }) } });
  const unconfirmedEmail = await person("unconfirmed", { verified: false });

  check("an owner made after the boundary owes the phone", (await phoneDueWhy(owner.id)).due === true);
  check("…made exactly at the boundary too", (await phoneDueWhy(edge.id)).due === true);
  check("an owner made before the boundary owes nothing", (await phoneDueWhy(old.id)).due === false && (await phoneDueWhy(old.id) as { reason: string }).reason === "before");
  check("a platform admin owes nothing", (await phoneDueWhy(admin.id) as { reason?: string }).reason === "admin");
  check("an invited team member (no company of their own) owes nothing", (await phoneDueWhy(member.id) as { reason?: string }).reason === "not-owner");
  check("a sign-up by text owes nothing: its number signs in by its code", (await phoneDueWhy(texted.id) as { reason?: string }).reason === "confirmed");

  // ── The window ─────────────────────────────────────────────────────────────────────────────────
  const vPhone = await emailFixView(owner.id, { owner: true, organizationId: owner.org });
  check("email confirmed, phone owed: the window is the phone step, and cannot be closed", vPhone?.state === "phone" && vPhone.mandatory === true && vPhone.askPhone === true, vPhone);
  const vBoth = await emailFixView(unconfirmedEmail.id, { owner: true, organizationId: unconfirmedEmail.org });
  check("email not confirmed yet: the email's step first, the phone after it", vBoth?.state === "unconfirmed" && vBoth.mandatory === true && vBoth.askPhone === true, vBoth);
  check("made before the boundary: no window at all", (await emailFixView(old.id, { owner: true, organizationId: old.org })) === null);
  check("a sign-up by text: no phone step", (await emailFixView(texted.id, { owner: true, organizationId: texted.org })) === null);

  // ── Not a person's own account: the QA Lab and the investors' demo guest (owner, 2026-12-10) ─────
  // The demo guest (a link's reader, and an admin's own look from Admin → Investors, both signed in as it) is a QA
  // address; so are the checks' accounts. Made after the boundary and owning a company, they still owe nothing.
  check("the investors' demo guest's address is exempt", phoneExempt(DEMO_GUEST_EMAIL));
  check("the agents' QA owner (qa@acme.test) is exempt, whenever re-seeded", phoneExempt("QA@acme.test"));
  check("…and an ordinary address is not", !phoneExempt(`someone-${tag}@phone-check.test`));
  const qaOwner = await person("qa", { email: `phone-confirm-${tag}-qa@qa.jobflex.test` });
  check("a QA Lab owner made after the boundary owes nothing", (await phoneDueWhy(qaOwner.id) as { reason?: string }).reason === "qa");
  check("…no window", (await emailFixView(qaOwner.id, { owner: true, organizationId: qaOwner.org })) === null);
  actAs({ id: qaOwner.id, activeOrgId: qaOwner.org });
  setHeaders({ ...ACTION });
  check("…its server action is not a locked one", !(await phoneLockedRequest()));
  const cq = await outcome(() => createClient({ name: "QA Phone Exempt Client", email: `client-qa-${tag}@qa.jobflex.test` }));
  check("…createClient, called directly, goes", !cq.refused && (await clientsOf(qaOwner.org!)) === 1, cq.text);

  // ── The server: a direct server-action call is refused ────────────────────────────────────────
  actAs({ id: owner.id, activeOrgId: owner.org });
  setHeaders(ACTION);
  check("the request is a locked one (a server action of an owner who owes the phone)", await phoneLockedRequest());
  const c1 = await outcome(() => createClient({ name: "QA Phone Client", email: `client-${tag}@qa.jobflex.test` }));
  check("createClient, called directly: refused with “Confirm your phone first”", c1.refused && c1.text.includes(PHONE_FIRST), c1.text);
  check("…and no client was made", (await clientsOf(owner.org!)) === 0);
  const p1 = await outcome(() => saveProposal({ title: "QA Phone Proposal", lineItems: [] }));
  check("saveProposal, called directly: refused with “Confirm your phone first”", p1.refused && p1.text.includes(PHONE_FIRST), p1.text);
  check("…and no proposal was made", (await proposalsOf(owner.org!)) === 0);
  const cap = await outcome(() => takeTrialCap(owner.org!, "propertyLookup" as never));
  check("a paid look-up (lib/trialMeter takeTrialCap) is refused before it counts", cap.refused && cap.text.includes(PHONE_FIRST), cap.text);
  const mail = await outcome(() => sendEmail({ to: `client-${tag}@qa.jobflex.test`, subject: "x", html: "x", kind: "proposal", mailClass: "transactional" }));
  check("a client's letter (kind proposal) is refused before it goes", mail.refused && mail.text.includes(PHONE_FIRST), mail.text);
  const sms = await outcome(() => sendSMS("+12025550177", "hello"));
  check("a text (lib/sdk/twilio sendSMS) is refused before it goes", sms.refused && sms.text.includes(PHONE_FIRST), sms.text);
  check("reading still works in a locked request", (await outcome(() => db.client.findMany({ where: { organizationId: owner.org! } }))).refused === false);
  check("the window's own writes (User, SyncState) still go", !(await outcome(() => db.user.update({ where: { id: owner.id }, data: { name: "QA Phone owner" } }))).refused);
  setHeaders({});
  check("not a server action (a page render, a cron): nothing refused", !(await phoneLockedRequest()) && !(await outcome(() => refuseIfPhoneDue())).refused);

  // An older account, the same direct call: never refused for the phone.
  actAs({ id: old.id, activeOrgId: old.org });
  setHeaders(ACTION);
  const c0 = await outcome(() => createClient({ name: "QA Phone Old Client" }));
  check("an account made before the boundary: createClient goes", !c0.refused && (await clientsOf(old.org!)) === 1, c0.text);
  // A team member in the owner's company: not refused either (the rule is the owner's own).
  actAs({ id: member.id, activeOrgId: owner.org });
  check("a team member's server action is not refused for the phone", !(await phoneLockedRequest()));

  // ── The code ───────────────────────────────────────────────────────────────────────────────────
  actAs({ id: owner.id, activeOrgId: owner.org });
  check("the number's parser: a US number, +1 written or not, E.164", parsePhone("US", "(202) 555-0123").ok && (parsePhone("US", "1 202 555 0123") as { e164: string }).e164 === "+12025550123" && (parsePhone("GB", "07400 123456") as { e164: string }).e164 === "+447400123456");
  const bad = await outcome(() => sendPhoneCode({ country: "US", number: "555-12" }));
  check("a wrong number: refused on the number's box", bad.refused && (bad.value as { field?: string })?.field === "number", bad.text);
  const notUs = await outcome(() => sendPhoneCode({ country: "US", number: "876 555 0123" }));
  check("a +1 number outside the US and Canada: told to pick its country", notUs.refused && /Pick its country/i.test(notUs.text), notUs.text);
  (globalThis as unknown as { __qaVerifyRefuse: unknown }).__qaVerifyRefuse = { code: 60205, error: "landline" };
  const land = await outcome(() => sendPhoneCode({ country: "US", number: PHONE }));
  check("a landline (Twilio 60205): refused, and the call is offered", land.refused && (land.value as { noTexts?: boolean })?.noTexts === true && /landline/i.test(land.text), land.text);
  const before = sentSms().length;
  const sent = await outcome(() => sendPhoneCode({ country: "US", number: PHONE }));
  const e164 = (parsePhone("US", PHONE) as { e164: string }).e164;
  check("a mobile: the code goes by text through Verify", !sent.refused && sentSms().length === before + 1 && sentSms().at(-1)?.channel === "sms" && sentSms().at(-1)?.to === e164, sent.text);
  const again = await outcome(() => sendPhoneCode({ country: "US", number: PHONE, channel: "call" }));
  check("“send again” before 30 s: refused, with when", again.refused && typeof (again.value as { resendAt?: number })?.resendAt === "number", again.text);
  const draft = await db.syncState.findUnique({ where: { key: phoneDraftKey(owner.id) } });
  await db.syncState.update({ where: { key: phoneDraftKey(owner.id) }, data: { cursor: JSON.stringify({ ...JSON.parse(draft!.cursor), sentAt: Date.now() - 31_000 }) } });
  const call = await outcome(() => sendPhoneCode({ country: "US", number: PHONE, channel: "call" }));
  check("after 30 s, “Call me with the code”: Verify's call channel", !call.refused && sentSms().at(-1)?.channel === "call", call.text);
  const code = (sentSms().at(-1) as unknown as { code: string }).code;
  const wrong = await outcome(() => checkPhoneCode({ code: code === "000000" ? "111111" : "000000" }));
  check("a wrong code: refused, with the tries left", wrong.refused && /tries left/.test(wrong.text), wrong.text);
  check("…still owed, still refused", (await phoneDueWhy(owner.id)).due === true);
  // Same request headers object is not reused by the stand-in; a new "request":
  setHeaders({ ...ACTION, "x-req": "2" });
  const right = await outcome(() => checkPhoneCode({ code }));
  const row = await db.user.findUnique({ where: { id: owner.id }, select: { phone: true, smsPhone: true } });
  check("the right code: confirmed; User.phone is the number, the texting consent untouched", !right.refused && row?.phone === e164 && !row?.smsPhone, right.text);
  check("…kept in SyncState phoneConfirmed:<user>", !!(await db.syncState.findUnique({ where: { key: phoneConfirmedKey(owner.id) } })));
  check("…the window is gone", (await emailFixView(owner.id, { owner: true, organizationId: owner.org })) === null);
  setHeaders({ ...ACTION, "x-req": "3" });
  const c2 = await outcome(() => createClient({ name: "QA Phone Client" }));
  check("after the code: createClient goes", !c2.refused && (await clientsOf(owner.org!)) === 1, c2.text);
  const p2 = await outcome(() => saveProposal({ title: "QA Phone Proposal", lineItems: [] }));
  check("after the code: saveProposal goes", !p2.refused && (await proposalsOf(owner.org!)) === 1, p2.text);

  // ── Cleanup ────────────────────────────────────────────────────────────────────────────────────
  setHeaders({});
  await cleanup();
  process.exit(summary() ? 1 : 0);
})().catch(async (err) => {
  console.error(err);
  await cleanup().catch(() => undefined);
  process.exit(1);
});

async function cleanup() {
  await db.proposal.deleteMany({ where: { organizationId: { in: orgs } } }).catch(() => undefined);
  await db.client.deleteMany({ where: { organizationId: { in: orgs } } }).catch(() => undefined);
  await db.activityEvent.deleteMany({ where: { organizationId: { in: orgs } } }).catch(() => undefined);
  const e164 = (parsePhone("US", PHONE) as { e164: string }).e164;
  const brakes = [IP, e164, ...users, "otp-sms-ip:local", "otp-sms-ip-day:local"].map((x) => ({ key: { startsWith: "rl:", contains: x } }));
  await db.syncState.deleteMany({ where: { OR: [{ key: { in: users.flatMap((u) => [phoneConfirmedKey(u), phoneDraftKey(u)]) } }, { key: "phone-login:+12025550188" }, ...brakes] } }).catch(() => undefined);
  await db.membership.deleteMany({ where: { organizationId: { in: orgs } } }).catch(() => undefined);
  await db.organization.deleteMany({ where: { id: { in: orgs } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: users } } }).catch(() => undefined);
}
