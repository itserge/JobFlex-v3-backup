// THE UNDELIVERABLE LIST (2026-12-02, lib/mailBounce): what a delivery report's code means (lib/supportMail/bounce),
// what the support-mail cron does with a letter from mailer-daemon (lib/supportMail/core — never a ticket, never a
// reply, a dead address listed, every code counted), and which letters still go to a listed address
// (lib/mailBounceShared — only the ones the person asked for). Pure: a fake box and fake deps, no IMAP, no Prisma.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/mail-bounce.check.ts
import { classifyBounce, isBounceSender, readBounce } from "../../../src/lib/supportMail/bounce";
import { processInbox, type InboxDeps, type InboxLetter, type InboxPort } from "../../../src/lib/supportMail/core";
import { bounceFromLegacy, bounceWords, deliverableAmong, isRequestedKind } from "../../../src/lib/mailBounceShared";

let bad = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

/** One recipient's block, as Gmail's mailer-daemon writes it. */
const block = (status: string, why: string, action = "failed", to = "gone@nowhere.test") =>
  `Reporting-MTA: dns; googlemail.com\n\nFinal-Recipient: rfc822; ${to}\nAction: ${action}\nStatus: ${status}\nDiagnostic-Code: smtp; ${why}`;
const one = (status: string, why: string, action = "failed") => readBounce({ status: block(status, why, action), text: "" });

(async () => {
  // ── The codes ─────────────────────────────────────────────────────────────
  const r511 = one("5.1.1", "550-5.1.1 The email account that you tried to reach does not exist. Please try 550-5.1.1 double-checking the recipient's email address for typos");
  check("5.1.1 (Gmail NoSuchUser): the address does not exist — dead, listed", r511.dead.length === 1 && r511.dead[0].email === "gone@nowhere.test" && r511.all[0].cls === "dead" && r511.all[0].status === "5.1.1");
  const r571 = one("5.7.1", "550 5.7.1 Message rejected due to local policy");
  check("5.7.1 (policy): counted, never listed", r571.dead.length === 0 && r571.all[0].cls === "policy");
  const r571words = one("5.7.1", "550 No mailbox by that name is currently available");
  check("5.7.1 even with 'no mailbox' words: policy (a 5.7 says nothing sure about the address)", r571words.dead.length === 0 && r571words.all[0].cls === "policy");
  const r545 = one("5.4.5", "550 5.4.5 Daily user sending limit exceeded.");
  check("5.4.5 (our daily sending limit): quota — counted, nobody listed", r545.dead.length === 0 && r545.all[0].cls === "quota");
  check("…the limit's words on another 5.x code are quota too", classifyBounce("5.7.0", "Daily user sending quota exceeded") === "quota");
  const r422 = one("4.2.2", "452-4.2.2 The recipient's inbox is out of storage space.", "delayed");
  check("4.2.2 delayed: temporary — only counted", r422.dead.length === 0 && r422.all[0].cls === "temporary" && r422.all[0].action === "delayed");
  const r422f = one("4.2.2", "452-4.2.2 The recipient's inbox is out of storage space.", "failed");
  check("4.2.2 given up (Action: failed): still temporary, never listed", r422f.dead.length === 0 && r422f.all[0].cls === "temporary");
  check("4.4.1 (no answer from the host): temporary", one("4.4.1", "The recipient server did not accept our requests to connect.").all[0].cls === "temporary");
  check("5.1.2 (no such domain) and 5.1.10 (null MX): dead", one("5.1.2", "DNS Error: Domain name not found: gmail.con").all[0].cls === "dead" && one("5.1.10", "The domain example.com doesn't receive email according to the administrator: returned Null MX").all[0].cls === "dead");
  check("5.2.1 (account disabled): dead; 5.2.2 (mailbox full): full, not listed", one("5.2.1", "552 The email account that you tried to reach is disabled.").all[0].cls === "dead" && one("5.2.2", "552 mailbox full").all[0].cls === "full");
  check("5.1.1 whose words speak of spam: not dead", one("5.1.1", "550 blocked for spam reputation").dead.length === 0);
  check("a bare 5.0.0 is dead only by its words", readBounce({ status: block("5.0.0", "550 User unknown"), text: "" }).dead.length === 1 && readBounce({ status: block("5.0.0", "550 rejected"), text: "" }).dead.length === 0);
  check("a delayed report is never dead, whatever its code", one("5.1.1", "user unknown", "delayed").dead.length === 0);
  const multi = readBounce({ status: `${block("5.1.1", "does not exist", "failed", "a@x.test")}\n\n${block("4.2.2", "full", "delayed", "b@x.test").split("\n\n")[1]}`, text: "" });
  check("several recipients: each classed on its own", multi.all.length === 2 && multi.dead.map((d) => d.email).join() === "a@x.test" && multi.all[1].cls === "temporary");

  // ── Who is a mail system ──────────────────────────────────────────────────
  check("mailer-daemon / postmaster are mail systems; a person is not", isBounceSender("mailer-daemon@googlemail.com") && isBounceSender("POSTMASTER@outlook.com") && !isBounceSender("dana@ray.test") && !isBounceSender("mailer-daemon-fan@ray.test"));

  // ── The cron on a fake box ────────────────────────────────────────────────
  const box = "app@jobflex.app";
  const letters: InboxLetter[] = [];
  const src: Record<number, string> = {};
  let k = 0;
  const put = (l: Partial<InboxLetter>, body: string, type = "text/plain; charset=utf-8") => {
    const uid = ++k;
    const letter: InboxLetter = { uid, from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", to: [box], cc: [], deliveredTo: [box], subject: "Delivery Status Notification (Failure)", messageId: `<b${uid}@mail.gmail.com>`, inReplyTo: "<our-letter-1@jobflex.app>", references: ["<our-letter-1@jobflex.app>"], headers: {}, receivedAt: new Date("2026-12-02T10:00:00Z"), ...l };
    letters.push(letter);
    src[uid] = `From: ${letter.from}\r\nTo: ${letter.to.join(", ")}\r\nSubject: ${letter.subject}\r\nMessage-ID: ${letter.messageId}\r\nContent-Type: ${type}\r\n\r\n${body}`;
    return uid;
  };
  const DSN = (status: string, why: string, action = "failed", to = "gone@nowhere.test") =>
    `--B\r\nContent-Type: text/plain\r\n\r\nAddress not found. Your message wasn't delivered.\r\n--B\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; googlemail.com\r\n\r\nFinal-Recipient: rfc822; ${to}\r\nAction: ${action}\r\nStatus: ${status}\r\nDiagnostic-Code: smtp; ${why}\r\n--B--\r\n`;
  const dsnType = 'multipart/report; report-type=delivery-status; boundary="B"';
  const u511 = put({}, DSN("5.1.1", "550-5.1.1 The email account that you tried to reach does not exist."), dsnType);
  const u571 = put({}, DSN("5.7.1", "550 5.7.1 rejected by policy", "failed", "policy@x.test"), dsnType);
  const u545 = put({}, DSN("5.4.5", "550 5.4.5 Daily user sending limit exceeded", "failed", "anyone@x.test"), dsnType);
  const u422 = put({ subject: "Delivery Status Notification (Delay)" }, DSN("4.2.2", "452-4.2.2 inbox out of storage", "delayed", "full@x.test"), dsnType);
  const uPost = put({ from: "Postmaster <postmaster@outlook.com>", subject: "Undeliverable: Your trial ends soon" }, DSN("5.1.1", "550 5.1.1 RESOLVER.ADR.RecipNotFound; not found", "failed", "gone2@contoso.test"), dsnType);
  const uOdd = put({ subject: "Delivery Status Notification (Failure)" }, "We're writing to let you know that the group you tried to contact (info) may not exist.");
  // A PERSON quoting a bounce to support@: an ordinary letter, never a bounce.
  const uPerson = put({ from: "Dana Ray <dana@ray.test>", to: ["support@jobflex.app"], subject: "Got this: 550 5.1.1 user unknown", inReplyTo: null, references: [] }, "My client's email bounced with 550 5.1.1 — what do I do?");

  const filed = new Set<number>();
  const state = { done: new Set<number>(), parked: new Set<number>() };
  const port: InboxPort = {
    unseen: async () => letters.filter((l) => !filed.has(l.uid) && !state.done.has(l.uid)),
    source: async (uid) => src[uid],
    done: async (uid) => void state.done.add(uid),
    unmatched: async (uid) => void state.parked.add(uid),
    stopped: async (uid) => void state.done.add(uid),
    machine: async (uid) => void state.done.add(uid),
    bounced: async (uid) => void filed.add(uid),
  };
  const listed: Array<{ email: string; status: string }> = [];
  const seen: Array<{ email: string; status: string; cls: string }> = [];
  const opened: Array<{ address: string; body: string }> = [];
  const posted: string[] = [];
  const unsub: string[] = [];
  const deps: InboxDeps = {
    mailbox: box,
    secret: "s3cret",
    ticketByRef: async () => null,
    // Every bounce answers a letter of ours that IS in a ticket: still never a reply on it.
    ticketByMessageIds: async (ids) => (ids.includes("our-letter-1@jobflex.app") ? "ticket-1" : null),
    sender: async () => ({ from: "customer", authorUserId: "u1", authorName: "Dana Ray" }),
    alreadyHave: async () => false,
    post: async (i) => (posted.push(i.body), true),
    checked: async () => false,
    markChecked: async () => undefined,
    unsubscribe: async (a) => void unsub.push(a),
    since: new Date("2026-12-01T00:00:00Z"),
    isTeam: async () => false,
    openTicket: async (i) => (opened.push({ address: i.address, body: i.body }), { ticketId: `t${opened.length}` }),
    acknowledge: async () => false,
    bounced: async (b) => (listed.push({ email: b.email, status: b.status }), true),
    bounceSeen: async (r) => void seen.push({ email: r.email, status: r.status, cls: r.cls }),
  };
  const rep = await processInbox(port, deps, { limit: 50 });
  const out = (uid: number) => rep.letters.find((l) => l.uid === uid);
  check("5.1.1 from mailer-daemon: a bounce, the address listed, the report filed", out(u511)?.outcome === "bounce" && listed.some((l) => l.email === "gone@nowhere.test" && l.status === "5.1.1") && filed.has(u511));
  check("postmaster (Outlook's 5.1.1): the same", out(uPost)?.outcome === "bounce" && listed.some((l) => l.email === "gone2@contoso.test") && filed.has(uPost));
  check("5.7.1, 5.4.5, 4.2.2: filed as bounces, nobody listed, each counted by its code", [u571, u545, u422].every((u) => out(u)?.outcome === "bounce" && filed.has(u)) && listed.length === 2 && ["5.7.1:policy", "5.4.5:quota", "4.2.2:temporary"].every((x) => seen.some((s) => `${s.status}:${s.cls}` === x)));
  check("every recipient of every report is counted (dead ones too)", seen.length === 5 && seen.filter((s) => s.cls === "dead").length === 2);
  check("a mailer-daemon letter that is not a report: left for a person, never a ticket", out(uOdd)?.outcome === "not-ours" && !filed.has(uOdd) && !state.done.has(uOdd));
  check("no letter from a mail system became a ticket, a reply on one, or a stop", opened.every((o) => o.address === "dana@ray.test") && posted.length === 0 && unsub.length === 0);
  check("a person quoting '550 5.1.1' to support@ is a person's ticket, not a bounce", out(uPerson)?.outcome === "opened" && opened.length === 1 && !listed.some((l) => l.email === "dana@ray.test"));
  check("the run's counts", rep.bounces === 5 && rep.undeliverable === 2 && rep.temporary === 1 && rep.opened === 1, JSON.stringify({ ...rep, letters: undefined }));

  // ── Which letters still go to a listed address ────────────────────────────
  const dead = new Set(["gone@nowhere.test"]);
  check("a sign-in code and a password reset still go (the person asked for them)", deliverableAmong(["gone@nowhere.test"], dead, "otp").length === 1 && deliverableAmong(["gone@nowhere.test"], dead, "password-reset").length === 1 && isRequestedKind("otp") && !isRequestedKind("invoice"));
  check("bills, receipts, dunning, a company's proposal, welcome, marketing: not", (["invoice", "receipt", "dunning", "proposal", "welcome", "campaign", "follow-up", "security", "other"] as const).every((kind) => deliverableAmong(["gone@nowhere.test"], dead, kind).length === 0) && deliverableAmong(["gone@nowhere.test"], dead, undefined).length === 0);
  check("only the listed address leaves a letter to several; any case, a display name", JSON.stringify(deliverableAmong(["Gone <GONE@nowhere.test>", "dana@ray.test"], dead, "invoice")) === JSON.stringify(["dana@ray.test"]));
  check("an empty list stops nothing", deliverableAmong(["gone@nowhere.test"], new Set(), "invoice").length === 1);

  // ── The old do-not-email bounce rows and the words ────────────────────────
  const legacy = bounceFromLegacy("gone@nowhere.test", "Our letter came back: 5.1.1 — 550-5.1.1 The email account that you tried to reach does not exist.", "2026-11-26T20:30:23.004Z");
  check("a do-not-email row of source 'bounce' reads as the undeliverable list's", legacy.code === "5.1.1" && legacy.why.startsWith("550-5.1.1") && legacy.from === "legacy");
  check("the words shown", bounceWords({ code: "5.1.1" }) === "Address does not exist" && bounceWords({ code: "5.1.2" }) === "Email domain does not exist" && bounceWords({ code: "5.2.1" }) === "Mailbox is closed");

  console.log(bad ? `\n${bad} FAILED` : "\nall ok");
  process.exit(bad ? 1 : 0);
})();
