// CONFIRMING THE ADDRESS AFTER THE MONEY (owner, 2026-12-02): nobody confirms an address without the right code.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/email-confirm.check.ts
//
// The REAL server action (actions/emailFix confirmEmailFix) called as chosen people on the local dev database
// (../_lib/_actionHarness: network OFF, every mail and payment key blank — nothing is sent). A throwaway account with an
// unconfirmed address, a code draft whose six digits only this check knows, and then every way round the code:
//   · no session, another person's session, a wrong code, an expired code, a used-up code → refused, still unconfirmed;
//   · the right code from its own session → confirmed, and when the draft is for a corrected address, the account's
//     address is that one: the old address no longer names any account (no sign-in by it), the new one does;
//   · until then letters still go to it (owner's correction: only a bounce holds them — lib/sdk/resend heldAmong), and
//     the dashboard's window is the mandatory one (lib/emailFix); after, no window.
// Plus the one rule in code: emailVerified is written only by the known proofs.
import { actAs, check, outcome, summary } from "../_lib/_actionHarness";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { db } from "../../../src/lib/db";
import { confirmEmailFix } from "../../../src/actions/emailFix";
import { saveDraft, newDraftToken, type OtpDraft } from "../../../src/lib/signupOtp";
import { hashToken } from "../../../src/lib/tokens";
import { heldAmong } from "../../../src/lib/sdk/resend";
import { emailFixView } from "../../../src/lib/emailFix";
import { EMAIL_CONFIRM_SINCE } from "../../../src/lib/emailConfirm";

const ROOT = path.resolve(__dirname, "../../..");
const rid = () => randomBytes(5).toString("hex");
const made: string[] = [];

/** A throwaway account; `createdAt` before or after the boundary (lib/emailConfirm EMAIL_CONFIRM_SINCE). */
const AFTER = new Date(EMAIL_CONFIRM_SINCE.getTime() + 3_600_000);
const BEFORE = new Date(EMAIL_CONFIRM_SINCE.getTime() - 86_400_000);
async function user(email: string, verified = false, createdAt = AFTER) {
  const u = await db.user.create({ data: { email, name: "QA Confirm", createdAt, ...(verified ? { emailVerified: new Date() } : {}) }, select: { id: true } });
  made.push(u.id);
  return u.id;
}
/** A confirm draft for `forUser` to `email` whose code is `code` — the way lib/signupOtp sendCode stores one. */
async function draft(forUser: string, email: string, code: string, opts: { expired?: boolean; tries?: number } = {}) {
  const token = newDraftToken();
  const salt = randomBytes(16).toString("hex");
  const d: OtpDraft = {
    v: 1, kind: "confirm", email, name: "QA Confirm", forUser, createdAt: Date.now(), lastSentAt: Date.now(), linkHash: null,
    code: { salt, hash: hashToken(`${salt}:${code}`), exp: Date.now() + (opts.expired ? -60_000 : 600_000), tries: opts.tries ?? 0 },
  } as OtpDraft;
  await saveDraft(token, d);
  return token;
}
const verified = async (id: string) => Boolean((await db.user.findUnique({ where: { id }, select: { emailVerified: true } }))?.emailVerified);

(async () => {
  const tag = rid();
  const oldEmail = `email-confirm-${tag}@qa.jobflex.test`;
  const newEmail = `email-confirm-${tag}-fixed@qa.jobflex.test`;
  const me = await user(oldEmail);
  const other = await user(`email-confirm-${tag}-other@qa.jobflex.test`, true);
  const right = "482913";

  // ── The boundary (owner, 2026-12-02): made before it = confirmed; after it = the mandatory window ─────────
  const view = await emailFixView(me, { owner: false });
  check("made after the boundary, unconfirmed: the window is the mandatory one", view?.mandatory === true && view.state === "unconfirmed");
  const oldOne = await user(`email-confirm-${tag}-old@qa.jobflex.test`, false, BEFORE);
  check("made before the boundary, unconfirmed: no window at all", (await emailFixView(oldOne, { owner: true })) === null);
  const oldBounced = await user(`email-confirm-${tag}-oldb@qa.jobflex.test`, false, BEFORE);
  await db.syncState.create({ data: { key: `mailBounce:email-confirm-${tag}-oldb@qa.jobflex.test`, cursor: JSON.stringify({ code: "5.1.1", why: "does not exist", at: new Date().toISOString(), first: new Date().toISOString(), count: 1 }) } });
  const vb = await emailFixView(oldBounced, { owner: true });
  check("made before the boundary, bounced: the window opens by itself and can be closed", vb?.state === "bounced" && vb.mandatory === false && vb.autoOpen === true);
  check("the boundary is the same instant on both sides of it", (await emailFixView((await user(`email-confirm-${tag}-edge@qa.jobflex.test`, false, EMAIL_CONFIRM_SINCE)), { owner: false }))?.mandatory === true);

  // ── Letters: held only after a bounce ─────────────────────────────────
  check("unconfirmed but never bounced: trial, payment, receipt and welcome letters still go", (await Promise.all((["dunning", "invoice", "receipt", "welcome", "other"] as const).map((k) => heldAmong([oldEmail], k)))).every((h) => h.size === 0));
  await db.syncState.create({ data: { key: `mailBounce:${oldEmail}`, cursor: JSON.stringify({ code: "5.1.1", why: "does not exist", at: new Date().toISOString(), first: new Date().toISOString(), count: 1 }) } });
  check("…once it bounced: they are held; a code, a password reset and an invite still go", (await heldAmong([oldEmail], "dunning")).get(oldEmail) === "bounce" && (await heldAmong([oldEmail], "receipt")).size === 1 && (await heldAmong([oldEmail], "otp")).size === 0 && (await heldAmong([oldEmail], "password-reset")).size === 0 && (await heldAmong([oldEmail], "invite")).size === 0);

  // ── Every way round the code ───────────────────────────────────────────
  const t1 = await draft(me, newEmail, right);
  actAs(null);
  check("no session, right code: refused", (await outcome(() => confirmEmailFix({ draft: t1, code: right }))).refused && !(await verified(me)));
  actAs({ id: other });
  check("another person's session, right code: refused", (await outcome(() => confirmEmailFix({ draft: t1, code: right }))).refused && !(await verified(me)));
  actAs({ id: me });
  const wrong = await outcome(() => confirmEmailFix({ draft: t1, code: "000000" }));
  check("a wrong code: refused, in words, still unconfirmed", wrong.refused && /isn't right|tries left/.test(wrong.text) && !(await verified(me)), wrong.text);
  check("a malformed code / a made-up draft: refused", (await outcome(() => confirmEmailFix({ draft: t1, code: "12ab" }))).refused && (await outcome(() => confirmEmailFix({ draft: newDraftToken(), code: right }))).refused && !(await verified(me)));
  const t2 = await draft(me, newEmail, right, { expired: true });
  const expired = await outcome(() => confirmEmailFix({ draft: t2, code: right }));
  check("an expired code: refused, says so", expired.refused && /expired/.test(expired.text) && !(await verified(me)), expired.text);
  const t3 = await draft(me, newEmail, right, { tries: 4 });
  const burned = await outcome(() => confirmEmailFix({ draft: t3, code: "111111" }));
  const after = await outcome(() => confirmEmailFix({ draft: t3, code: right }));
  check("the fifth wrong try burns the code: even the right one is refused after", burned.refused && after.refused && !(await verified(me)), after.text);

  // ── The right code ─────────────────────────────────────────────────────
  const ok = await outcome(() => confirmEmailFix({ draft: t1, code: right }));
  const row = await db.user.findUnique({ where: { id: me }, select: { email: true, emailVerified: true } });
  check("the right code from its own session: confirmed, the corrected address is the account's", !ok.refused && !!row?.emailVerified && row.email === newEmail && (ok.value as { changed?: boolean })?.changed === true, ok.text);
  check("the old address names no account any more (no sign-in by it); the new one does", !(await db.user.findUnique({ where: { email: oldEmail } })) && (await db.user.findUnique({ where: { email: newEmail }, select: { id: true } }))?.id === me);
  check("…and the code cannot be used twice", (await outcome(() => confirmEmailFix({ draft: t1, code: right }))).refused);
  check("after: nothing held for the new address, no window", (await heldAmong([newEmail], "invoice")).size === 0 && (await emailFixView(me, { owner: false })) === null);

  // ── Who writes emailVerified ───────────────────────────────────────────
  const ALLOWED = new Set(["src/lib/emailProof.ts", "src/lib/accountClaim.ts", "src/lib/signupOtp.ts", "src/actions/signupCheckout.ts", "src/actions/team.ts", "src/actions/workers.ts"]);
  const writers: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f) && /emailVerified:\s*(new Date|now\b)/.test(readFileSync(p, "utf8"))) writers.push(path.relative(ROOT, p).split(path.sep).join("/"));
    }
  };
  walk(path.join(ROOT, "src"));
  check("emailVerified is set only by a code, Google, or an emailed invite link", writers.every((w) => ALLOWED.has(w)), writers.filter((w) => !ALLOWED.has(w)));
  const action = readFileSync(path.join(ROOT, "src/actions/emailFix.ts"), "utf8");
  const fn = action.slice(action.indexOf("export async function confirmEmailFix"));
  check("confirmEmailFix checks the code on the server before it proves anything", fn.indexOf("checkConfirmCode(") > 0 && fn.indexOf("checkConfirmCode(") < fn.indexOf("proveEmail("));

  await db.syncState.deleteMany({ where: { key: { startsWith: "otp:" }, cursor: { contains: `email-confirm-${tag}` } } }).catch(() => undefined);
  await db.syncState.deleteMany({ where: { key: { in: [`mailBounce:${oldEmail}`, `mailBounce:email-confirm-${tag}-oldb@qa.jobflex.test`] } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: made } } });
  process.exit(summary() ? 1 : 0);
})().catch(async (err) => {
  console.error(err);
  await db.user.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
  process.exit(1);
});
