// QA stand-in for src/lib/sms/verify.ts in the action checks (_actionHarness): a verification
// text (or call) is recorded, not sent, and answered as sent. Twilio Verify's own wording is kept — the
// service is named "JobFlex", so the text reads "Your JobFlex verification code is NNNNNN".
// globalThis.__qaVerifyRefuse = { code, error } makes the next send fail the way Twilio would (60205 a landline …).
const log = (globalThis.__qaSms ??= []);

async function sendVerifyCode(phone, channel = "sms") {
  const refuse = globalThis.__qaVerifyRefuse;
  if (refuse) {
    globalThis.__qaVerifyRefuse = null;
    return { ok: false, notConfigured: false, error: refuse.error || "refused", code: refuse.code };
  }
  const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
  log.push({ kind: "verify", to: phone, channel, body: `Your JobFlex verification code is ${code}`, code, at: Date.now() });
  return { ok: true };
}

async function checkVerifyCode(phone, code) {
  const last = [...log].reverse().find((m) => m.to === phone && m.kind === "verify");
  return { ok: true, approved: !!last && last.code === String(code).replace(/\D/g, "") };
}

module.exports = { sendVerifyCode, checkVerifyCode };
