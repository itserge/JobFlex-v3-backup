// WHO A LETTER IS FROM (owner, 2026-11-22, lib/email/senders): JobFlex's own letters leave from no-reply@ with the help
// line and Reply-To support@, a company's under its own name with Reply-To the company, the team's answers from
// support@ — and no admin's or team member's address is anywhere a customer looks. Pure: no database, no mail.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/mail-senders.check.ts
import fs from "node:fs";
import path from "node:path";
import { HELP_LINE, SUPPORT_EMAIL, campaignSender, companyFrom, doorOf, isOurAddress, jobflexFrom, noReplyAddress, onlySupportAddress, resolveSender, supportFrom, withHelpLine } from "../../../src/lib/email/senders";
import { FIXTURES } from "../../../src/lib/email/fixtures";
import { renderEmail } from "../../../src/lib/email/renderEmail";
import { SUPPORT_AI_RULES } from "../../../src/lib/support/aiReply";
import { SUPPORT_HANDBOOK } from "../../../src/lib/support/handbook";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

// ── The addresses ─────────────────────────────────────────────────────────────
const on = { NO_REPLY_EMAIL: "no-reply@jobflex.app", SMTP_USER: "app@jobflex.app" };
check("one variable: NO_REPLY_EMAIL, else app@", noReplyAddress(on) === "no-reply@jobflex.app" && noReplyAddress({}) === "app@jobflex.app" && noReplyAddress({ NO_REPLY_EMAIL: "oops" }) === "app@jobflex.app" && noReplyAddress({ NO_REPLY_EMAIL: "JobFlex <No-Reply@JobFlex.app>" }) === "no-reply@jobflex.app");
check("EMAIL_FROM and FROM_EMAIL change nothing", noReplyAddress({ EMAIL_FROM: "JobFlex <x@resend.dev>", FROM_EMAIL: "y@z.test" }) === "app@jobflex.app");
check("JobFlex's own letter", jobflexFrom("JobFlex", on) === "JobFlex <no-reply@jobflex.app>" && jobflexFrom("JobFlex Team", on) === "JobFlex Team <no-reply@jobflex.app>");
check("the team's answer", supportFrom() === "JobFlex Support <support@jobflex.app>");
check("a company's letter keeps the company's name", companyFrom("Acme Roofing", on) === "Acme Roofing <no-reply@jobflex.app>" && companyFrom("", on) === "Your contractor <no-reply@jobflex.app>" && campaignSender("Acme Roofing", on) === "Acme Roofing via JobFlex <no-reply@jobflex.app>");
check("a name cannot break the header", companyFrom("Smith, Sons & Co. <x@y.test>\r\nBcc: a@b.test", on) === '"Smith, Sons & Co. x@y.test Bcc: a@b.test" <no-reply@jobflex.app>', companyFrom("Smith, Sons & Co. <x@y.test>\r\nBcc: a@b.test", on));
const own = resolveSender({}, on);
check("default: no-reply@, Reply-To support@, the help line", own.from === "JobFlex <no-reply@jobflex.app>" && own.replyTo === SUPPORT_EMAIL && own.help);
check("a letter whose answer goes to someone else has no help line", !resolveSender({ replyTo: "shop@x.test" }, on).help && resolveSender({ replyTo: "shop@x.test" }, on).from === own.from);
check("a company's letter and the team's answer have none", !resolveSender({ from: companyFrom("Acme", on), replyTo: "shop@x.test" }, on).help && !resolveSender({ from: companyFrom("Acme", on) }, on).help && !resolveSender({ from: supportFrom(), replyTo: SUPPORT_EMAIL }, on).help);
check("the outreach letter has it", resolveSender({ from: jobflexFrom("JobFlex Team", on) }, on).help);
check("our addresses", ["no-reply@jobflex.app", "support@jobflex.app", "app@jobflex.app", "JobFlex <APP@jobflex.app>"].every((a) => isOurAddress(a, on)) && !isOurAddress("dana@x.test", on));
check("the two doors", doorOf(["no-reply@jobflex.app"], on) === "no-reply" && doorOf(["No-Reply@jobflex.app", "Support <support@jobflex.app>"], on) === "support" && doorOf(["app@jobflex.app"], {}) === null && doorOf(["app@jobflex.app"], on) === null);
check("the support AI can write no other address", onlySupportAddress("Write to admin@jobflex.app or Dmitriy@JobFlex.app.") === "Write to support@jobflex.app or support@jobflex.app.");

// ── Every sample letter ───────────────────────────────────────────────────────
const strangers = (s: string) => [...new Set((s.match(/[a-z0-9._+-]+@jobflex\.app/gi) ?? []).map((x) => x.toLowerCase()))].filter((x) => x !== SUPPORT_EMAIL);
for (const f of FIXTURES) {
  const r = renderEmail(f.doc);
  const h = withHelpLine({ html: r.html, text: r.text });
  const ok = h.html.split("Need help? Reply to this email").length === 2 && h.text!.endsWith(HELP_LINE) && h.html.includes(`mailto:${SUPPORT_EMAIL}`) && withHelpLine(h).html === h.html && withHelpLine(h).text === h.text;
  if (!ok || strangers(h.html + h.text).length) check(`letter ${f.id}`, false, strangers(h.html + h.text).join() || "help line");
}
check(`all ${FIXTURES.length} sample letters take the help line once, in html and text, and show no address but support@`, bad === 0);
check("a letter that is not the house layout takes it at its foot", withHelpLine({ html: "<html><body><p>x</p></body></html>" }).html.indexOf("Need help?") < withHelpLine({ html: "<html><body><p>x</p></body></html>" }).html.indexOf("</body>") && withHelpLine({ html: "<p>x</p>" }).html.startsWith("<p>x</p>"));

// ── What the support AI is told ───────────────────────────────────────────────
check("the rules and the handbook give out support@ alone", SUPPORT_AI_RULES.includes("only JobFlex email address you may write is support@jobflex.app") && strangers(SUPPORT_HANDBOOK).every((a) => a === "no-reply@jobflex.app"), strangers(SUPPORT_HANDBOOK).join());

// ── The source ────────────────────────────────────────────────────────────────
const root = path.resolve(__dirname, "../../../src");
/** Where an address of ours other than support@ may stand: the rule itself, the team's inbox, and words the reader never sees. */
const ALLOWED: Record<string, RegExp> = {
  "lib/email/senders.ts": /^(app|no-reply|admin)@/,
  "lib/notify.ts": /^app@/, // supportRecipients: the team's own inbox, a recipient
  "lib/support/handbook.ts": /^no-reply@/,
};
const found: string[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      walk(p);
      continue;
    }
    if (!/\.(tsx?|css|json)$/.test(e.name)) continue;
    const rel = path.relative(root, p).replace(/\\/g, "/");
    const code = fs
      .readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(/\r?\n/)
      .filter((l) => !/^\s*(\/\/|\*)/.test(l))
      .map((l) => l.replace(/\s\/\/ .*$/, ""))
      .join("\n");
    for (const a of strangers(code)) if (!ALLOWED[rel]?.test(a)) found.push(`${rel}: ${a}`);
    if (/process\.env\.(EMAIL_FROM|FROM_EMAIL)\b/.test(code)) found.push(`${rel}: EMAIL_FROM / FROM_EMAIL`);
    if (/replyTo:\s*(admin|input\.admin|me|actor|session\.user)\.email/.test(code)) found.push(`${rel}: an admin's address in Reply-To`);
    if (/sendEmail\(\{[^}]*replyTo:[^}]*(t\.user\?\.email|submitterEmail|customerEmail)/.test(code)) found.push(`${rel}: a customer's address in the Reply-To of a letter to the team`);
    if (/summary:.*admin\.email/.test(code)) found.push(`${rel}: an admin's address in a company's activity`);
  }
};
walk(root);
check("no other address of ours, no second sender setting, no admin's address in the source", found.length === 0, found.join("; "));
for (const f of ["lib/adminMail/server.ts", "lib/supportThread.ts"]) check(`${f}: from support@`, /from: supportFrom\(\)/.test(fs.readFileSync(path.join(root, f), "utf8")));
check("a company's letter: its own name and its own Reply-To", /from: companyFrom\(org\.name\), replyTo,/.test(fs.readFileSync(path.join(root, "lib/email/orgSend.ts"), "utf8")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
