// Support replies through the Gmail box (2026-10-18, lib/supportMail): the plus-address, when the box may be read
// at all (production only), and every decision the cron makes on a letter — run against a fake box and a fake
// database, so it is pure: no IMAP, no Prisma, no mail. Plus the letters to support@ and no-reply@ that become tickets,
// the machines' and the bounces that don't (2026-11-22), and the preview-deployment email guard.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/support-mail.check.ts
import { readBounce } from "../../../src/lib/supportMail/bounce";
import { ATTACHMENT_NOTE, isMachineLetter, nameIn, processInbox, wordsOf, type InboxDeps, type InboxLetter, type InboxPort } from "../../../src/lib/supportMail/core";
import { mailEnvironmentAllowed, supportMailConfig } from "../../../src/lib/supportMail/config";
import { isPlusTicketAddress, plusReplyAddress, refFromSubject, ticketFromPlusAddress, trimQuoted } from "../../../src/lib/supportInbound";
import { allowedOnPreview, previewAllowList, previewRecipients } from "../../../src/lib/emailPreviewGuard";

let bad = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

(async () => {
  // ── The plus-address ──────────────────────────────────────────────────────
  const box = "app@jobflex.app";
  const secret = "s3cret";
  const T = "cmgx1abcd0001xyz";
  const reply = plusReplyAddress(T, { mailbox: box, secret });
  check("the Reply-To is the box's own plus-address with the signed ticket", /^app\+t-cmgx1abcd0001xyz-[a-f0-9]{20}@jobflex\.app$/.test(reply), reply);
  check("…reads back to its ticket, with a display name and any case", ticketFromPlusAddress(reply, { mailbox: box, secret }) === T && ticketFromPlusAddress(`"JobFlex" <${reply.toUpperCase()}>`, { mailbox: box, secret }) === T);
  check(
    "a forged signature, another box, another domain, another secret: no ticket",
    ticketFromPlusAddress(reply.replace(/-[a-f0-9]{20}@/, "-0123456789abcdef0123@"), { mailbox: box, secret }) === null &&
      ticketFromPlusAddress(reply.replace("app+", "sales+"), { mailbox: box, secret }) === null &&
      ticketFromPlusAddress(reply.replace("jobflex.app", "evil.test"), { mailbox: box, secret }) === null &&
      ticketFromPlusAddress(reply, { mailbox: box, secret: "other" }) === null &&
      ticketFromPlusAddress(box, { mailbox: box, secret }) === null,
  );
  check("a broken one still looks meant for a ticket (so it is parked, not ignored)", isPlusTicketAddress("app+t-xyz-bad@jobflex.app", box) && !isPlusTicketAddress("app@jobflex.app", box) && !isPlusTicketAddress("dana@x.test", box));
  check("[JobFlex REF] read from a subject", refFromSubject("Re: Bad sizing [JobFlex J7RCFS]") === "J7RCFS" && refFromSubject("Re: lunch") === null);
  check("a signature after '-- ' is cut", trimQuoted("Thanks, works now.\n\n-- \nDana Ray\nRay Roofing · 555-0100") === "Thanks, works now.");

  // ── Where the box may be read ─────────────────────────────────────────────
  const prod = { VERCEL_ENV: "production", SMTP_USER: box, SMTP_PASSWORD: "app-pass", AUTH_SECRET: "a" };
  check("production with the SMTP login: on, imap.gmail.com:993, the SMTP box", (() => { const c = supportMailConfig(prod); return c.ok && c.config.host === "imap.gmail.com" && c.config.port === 993 && c.config.user === box && c.config.secret === "a"; })());
  check("SUPPORT_REPLY_SECRET signs instead of AUTH_SECRET; IMAP_* override", (() => { const c = supportMailConfig({ ...prod, SUPPORT_REPLY_SECRET: "r", IMAP_HOST: "imap.x.test", IMAP_USER: "help@x.test", IMAP_PASSWORD: "p" }); return c.ok && c.config.secret === "r" && c.config.host === "imap.x.test" && c.config.user === "help@x.test"; })());
  check("a PREVIEW never reads the real box", !mailEnvironmentAllowed({ ...prod, VERCEL_ENV: "preview" }) && !supportMailConfig({ ...prod, VERCEL_ENV: "preview" }).ok);
  check("…nor a laptop, unless SUPPORT_MAIL_LOCAL=1", !supportMailConfig({ ...prod, VERCEL_ENV: undefined }).ok && supportMailConfig({ ...prod, VERCEL_ENV: undefined, SUPPORT_MAIL_LOCAL: "1" }).ok);
  check("SUPPORT_MAIL_OFF=1 switches it off even on production", !supportMailConfig({ ...prod, SUPPORT_MAIL_OFF: "1" }).ok);
  check("no password or no box: off, and says why", (() => { const a = supportMailConfig({ ...prod, SMTP_PASSWORD: "" }); const b = supportMailConfig({ ...prod, SMTP_USER: "" }); return !a.ok && /password/.test(a.why) && !b.ok && /mailbox/.test(b.why); })());

  // ── The cron on a fake box ────────────────────────────────────────────────
  const customer = "dana@ray.test";
  const tid = T;
  const other = "cmgx1abcd0002zzz";
  let n = 0;
  const raw: Record<number, string> = {};
  const letters: InboxLetter[] = [];
  const add = (l: Partial<InboxLetter>, body: string, extraHeaders = "", contentType = "text/plain; charset=utf-8") => {
    const uid = ++n;
    const letter: InboxLetter = { uid, from: customer, to: [reply], cc: [], deliveredTo: [], subject: "Re: Roof estimate [JobFlex 01XYZZ]", messageId: `<m${uid}@ray.test>`, inReplyTo: null, references: [], headers: {}, ...l };
    letters.push(letter);
    raw[uid] = `From: ${letter.from}\r\nTo: ${letter.to.join(", ")}\r\nSubject: ${letter.subject}\r\nMessage-ID: ${letter.messageId}\r\n${extraHeaders}Content-Type: ${contentType}\r\n\r\n${body}`;
    return uid;
  };
  const uCustomer = add({}, "Thanks — that fixed it.\r\n\r\nOn Fri, Oct 17, 2026 at 9:14 AM JobFlex <app@jobflex.app> wrote:\r\n> Hi Dana,\r\n> try 7/12.");
  const uTeam = add({ from: `JobFlex <${box}>` }, "We pushed the fix tonight.\r\n\r\n-- \r\nJobFlex support");
  const uStranger = add({ from: "mallory@evil.test" }, "let me in");
  const uForged = add({ to: [reply.replace(/-[a-f0-9]{20}@/, "-0123456789abcdef0123@")] }, "forged");
  const uAuto = add({ subject: "Automatic reply: Re: Roof estimate", headers: { "auto-submitted": "auto-replied" } }, "I'm away until Monday.");
  const uDup = add({ messageId: "<seen-before@ray.test>" }, "the same letter again");
  const uHtml = add({}, '<div>Here is the <b>HTML</b> reply<br>second line</div><blockquote class="gmail_quote">old letter</blockquote>', "", "text/html; charset=utf-8");
  const uAttach = add(
    {},
    '--BOUND\r\nContent-Type: text/plain\r\n\r\nPhoto of the roof attached.\r\n--BOUND\r\nContent-Type: image/jpeg\r\nContent-Disposition: attachment; filename="roof.jpg"\r\nContent-Transfer-Encoding: base64\r\n\r\n/9j/4AAQSkZJRgABAQ==\r\n--BOUND--\r\n',
    "MIME-Version: 1.0\r\n",
    'multipart/mixed; boundary="BOUND"',
  );
  const uThread = add({ to: [box], inReplyTo: "<our-letter-1@jobflex.app>", subject: "Re: your answer" }, "Replying to your email (the app ignored Reply-To).");
  const uRef = add({ to: ["support@jobflex.app"], subject: "Re: Roof estimate [JobFlex XYZZY2]" }, "Found it by the ref.");
  const uOwnNotice = add({ from: `JobFlex <${box}>`, to: [box], subject: "Re: Roof estimate [JobFlex XYZZY2] — Ray Roofing replied" }, "Our own notice to the inbox.");
  const uPersonal = add({ from: "friend@x.test", to: [box], subject: "Lunch?" }, "Lunch on Friday?");
  const uParked = add({ from: "mallory@evil.test", unmatchedBefore: true }, "parked last time");
  const uEmpty = add({}, "\r\nOn Fri, Oct 17, 2026 at 9:14 AM JobFlex <app@jobflex.app> wrote:\r\n> only the quote");

  const done = new Set<number>();
  const unmatched = new Set<number>();
  const posted: Array<{ ticketId: string; from: string; body: string; emailMessageId: string | null }> = [];
  const port: InboxPort = {
    unseen: async (limit) => letters.filter((l) => !done.has(l.uid)).slice(-limit),
    source: async (uid) => raw[uid],
    done: async (uid) => void done.add(uid),
    unmatched: async (uid) => void unmatched.add(uid),
    stopped: async (uid) => void done.add(uid),
    machine: async (uid) => void done.add(uid),
    bounced: async (uid) => void done.add(uid),
  };
  const deps: InboxDeps = {
    mailbox: box,
    secret,
    ticketByRef: async (ref) => (ref === "XYZZY2" ? other : null),
    ticketByMessageIds: async (ids) => (ids.includes("our-letter-1@jobflex.app") ? tid : null),
    sender: async (_t, address) => (address === box ? { from: "team", authorUserId: null, authorName: "JobFlex support" } : address === customer ? { from: "customer", authorUserId: "u1", authorName: "Dana Ray" } : null),
    alreadyHave: async (id) => id === "seen-before@ray.test",
    post: async (i) => {
      posted.push({ ticketId: i.ticketId, from: i.from, body: i.body, emailMessageId: i.emailMessageId });
      return true;
    },
  };
  const report = await processInbox(port, deps, { limit: 50 });
  const out = (uid: number) => report.letters.find((l) => l.uid === uid);
  const postOf = (uid: number) => posted.find((p) => p.emailMessageId === `m${uid}@ray.test`);

  check("the customer's reply joins the ticket, the quoted letter cut, marked read", out(uCustomer)?.outcome === "added" && postOf(uCustomer)?.from === "customer" && postOf(uCustomer)?.body === "Thanks — that fixed it." && done.has(uCustomer), JSON.stringify(postOf(uCustomer)));
  check("a reply from our own box is the team's message, the signature cut", out(uTeam)?.outcome === "added" && postOf(uTeam)?.from === "team" && postOf(uTeam)?.body === "We pushed the fix tonight.");
  check("a stranger's letter is parked: JobFlex/Unmatched, left unread", (out(uStranger) as { why?: string })?.why === "stranger" && unmatched.has(uStranger) && !done.has(uStranger));
  check("a forged token is parked as bad-token", (out(uForged) as { why?: string })?.why === "bad-token" && unmatched.has(uForged) && !done.has(uForged));
  check("an out-of-office is dropped (read, processed), nothing added", (out(uAuto) as { why?: string })?.why === "auto-reply" && done.has(uAuto) && !postOf(uAuto));
  check("a letter already in the conversation (its Message-ID) is dropped, not added twice", (out(uDup) as { why?: string })?.why === "duplicate" && done.has(uDup) && !posted.some((p) => p.emailMessageId === "seen-before@ray.test"));
  check("an HTML-only reply is read as text, the quoted block left out", postOf(uHtml)?.body === "Here is the HTML reply\nsecond line", JSON.stringify(postOf(uHtml)?.body));
  check("an attachment is not carried — the note says so", postOf(uAttach)?.body === `Photo of the roof attached.\n\n${ATTACHMENT_NOTE}`, JSON.stringify(postOf(uAttach)?.body));
  check("a mail app that ignored Reply-To: found by In-Reply-To (a letter we sent)", out(uThread)?.outcome === "added" && postOf(uThread)?.ticketId === tid);
  check("…or by [JobFlex REF] in the subject", out(uRef)?.outcome === "added" && postOf(uRef)?.ticketId === other);
  check("our own notice to the inbox (from the box, no plus-address) is never taken as 'the team said'", out(uOwnNotice)?.outcome === "not-ours" && !done.has(uOwnNotice) && !unmatched.has(uOwnNotice));
  check("a person's own mail in the box is not touched", out(uPersonal)?.outcome === "not-ours" && !done.has(uPersonal) && !unmatched.has(uPersonal));
  check("a letter parked by an earlier run is left to the person", out(uParked)?.outcome === "not-ours" && !postOf(uParked));
  check("a reply with nothing but the quote is parked as empty", (out(uEmpty) as { why?: string })?.why === "empty" && unmatched.has(uEmpty));
  check("the run's counts", report.checked === letters.length && report.added === 6 && report.dropped === 2 && report.unmatched === 3, JSON.stringify({ ...report, letters: undefined }));
  const again = await processInbox(port, deps, { limit: 50 });
  check("a second run adds nothing new (what was done is read; what was parked waits for a person)", again.added === 0 && posted.length === 6);
  const words = await wordsOf("Content-Type: text/plain\r\n\r\n" + "x".repeat(5000));
  check("a very long reply is clipped to the message limit", words.body.length === 4000 && words.body.endsWith("…"));

  // ── Letters to support@ and no-reply@ ─────────────────────────────────────
  {
    const since = new Date("2026-11-22T00:00:00Z");
    const after = new Date("2026-11-23T00:00:00Z");
    const box2: InboxLetter[] = [];
    const src: Record<number, string> = {};
    let k = 0;
    const put = (l: Partial<InboxLetter>, body: string, type = "text/plain; charset=utf-8") => {
      const uid = ++k;
      const letter: InboxLetter = { uid, from: "Dana Ray <dana@ray.test>", to: ["no-reply@jobflex.app"], cc: [], deliveredTo: [box], subject: "Re: Your trial ends soon", messageId: `<d${uid}@ray.test>`, inReplyTo: null, references: [], headers: {}, receivedAt: after, ...l };
      box2.push(letter);
      src[uid] = `From: ${letter.from}\r\nTo: ${letter.to.join(", ")}\r\nSubject: ${letter.subject}\r\nMessage-ID: ${letter.messageId}\r\nContent-Type: ${type}\r\n\r\n${body}`;
      return uid;
    };
    const DSN = (status: string, why: string, action = "failed") =>
      `--B\r\nContent-Type: text/plain\r\n\r\nYour message wasn't delivered.\r\n--B\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; googlemail.com\r\n\r\nFinal-Recipient: rfc822; gone@nowhere.test\r\nAction: ${action}\r\nStatus: ${status}\r\nDiagnostic-Code: smtp; ${why}\r\n--B--\r\n`;
    const dsnType = 'multipart/report; report-type=delivery-status; boundary="B"';
    const toNoReply = put({}, "How do I keep my price?\r\n\r\nOn Fri, Nov 20, 2026 at 9:14 AM JobFlex <no-reply@jobflex.app> wrote:\r\n> Your trial ends");
    const toSupport = put({ to: ["support@jobflex.app"], subject: "Cannot log in" }, "The code never came.");
    const both = put({ to: ["no-reply@jobflex.app"], cc: ["support@jobflex.app"] }, "Writing to both.");
    const old = put({ to: ["support@jobflex.app"], receivedAt: new Date("2026-11-20T00:00:00Z") }, "Written before the door opened.");
    const stop = put({}, "Unsubscribe\r\n\r\nOn Fri JobFlex wrote:\r\n> x");
    const stopSup = put({ to: ["support@jobflex.app"] }, "Please stop emailing me");
    const ooo = put({ subject: "Automatic reply: Your trial ends soon" }, "Back on Monday.");
    const bulk = put({ headers: { precedence: "bulk" } }, "Newsletter");
    const list = put({ to: ["support@jobflex.app"], headers: { "list-id": "<news.vendor.test>" } }, "Vendor news");
    const nullPath = put({ headers: { "return-path": "<>" } }, "I am on vacation");
    const dmarc = put({ from: "noreply-dmarc-support@google.com", to: ["support@jobflex.app"], subject: "Report domain: jobflex.app Submitter: google.com" }, "report");
    const bounce = put({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)", inReplyTo: "<our-letter-1@jobflex.app>" }, DSN("5.1.1", "550-5.1.1 The email account that you tried to reach does not exist."), dsnType);
    const full = put({ from: "mailer-daemon@googlemail.com", subject: "Delivery Status Notification (Failure)" }, DSN("5.2.2", "552 5.2.2 mailbox full"), dsnType);
    const notice = put({ from: "JobFlex <no-reply@jobflex.app>", to: ["support@jobflex.app"], subject: "[JobFlex XYZZY2] our own notice" }, "our own");
    const team = put({ from: "Dmitriy <dmitriy@jobflex.app>", to: ["support@jobflex.app"] }, "Fwd for the team");
    const teamOut = put({ from: "staff@gmail.test", to: ["support@jobflex.app"] }, "From my own mailbox");
    const forged = put({ to: ["support@jobflex.app"], headers: { "authentication-results": "mx.google.com; spf=fail; dmarc=fail (p=NONE)" } }, "I am the owner");
    const inTicket = put({ to: ["no-reply@jobflex.app"], inReplyTo: "<our-letter-1@jobflex.app>" }, "About my ticket.");
    const otherPerson = put({ from: "Ann <ann@x.test>", to: ["support@jobflex.app"], subject: "Re: Roof [JobFlex XYZZY2]" }, "A new person on an old subject.");
    const personal = put({ to: [box] }, "To the app box itself.");
    const empty = put({}, "\r\nOn Fri, Oct 17, 2026 at 9:14 AM JobFlex <app@jobflex.app> wrote:\r\n> only the quote");

    const state = { done: new Set<number>(), parked: new Set<number>(), stopped: new Set<number>(), machine: new Set<number>(), bounced: new Set<number>() };
    const opened: Array<{ door: string; address: string; name: string | null; subject: string; body: string }> = [];
    const acked: string[] = [];
    const unsub: string[] = [];
    const dead: string[] = [];
    const post2: string[] = [];
    const port2: InboxPort = {
      unseen: async () => box2.filter((l) => ![state.done, state.stopped, state.machine, state.bounced].some((x) => x.has(l.uid))),
      source: async (uid) => src[uid],
      done: async (uid) => void state.done.add(uid),
      unmatched: async (uid) => void state.parked.add(uid),
      stopped: async (uid) => void state.stopped.add(uid),
      machine: async (uid) => void state.machine.add(uid),
      bounced: async (uid) => void state.bounced.add(uid),
    };
    const seen = new Set<string>();
    const deps2: InboxDeps = {
      ...deps,
      sender: async (_t, a) => (a === "dana@ray.test" ? { from: "customer", authorUserId: "u1", authorName: "Dana Ray" } : null),
      alreadyHave: async () => false,
      post: async (i) => (post2.push(i.body), true),
      checked: async (key) => seen.has(key),
      markChecked: async (key) => void seen.add(key),
      unsubscribe: async (a) => void unsub.push(a),
      since,
      isTeam: async (a) => a === "staff@gmail.test",
      openTicket: async (i) => (opened.push(i), { ticketId: `t${opened.length}` }),
      acknowledge: async (i) => (acked.includes(i.address) ? false : (acked.push(i.address), true)),
      bounced: async (b) => (dead.push(b.email), true),
    };
    const r = await processInbox(port2, deps2, { limit: 100 });
    const o = (uid: number) => r.letters.find((l) => l.uid === uid) as { outcome: string; why?: string; door?: string; told?: boolean } | undefined;
    const made = (uid: number) => opened.find((x) => src[uid].includes(x.body));
    check("a letter to no-reply@ becomes a ticket from its writer, the quote cut, the subject kept", o(toNoReply)?.outcome === "opened" && made(toNoReply)?.door === "no-reply" && made(toNoReply)?.address === "dana@ray.test" && made(toNoReply)?.name === "Dana Ray" && made(toNoReply)?.subject === "Re: Your trial ends soon" && made(toNoReply)?.body === "How do I keep my price?" && state.done.has(toNoReply));
    check("…and one note goes back; a letter to support@ is a ticket with no note", o(toNoReply)?.told === true && acked.length === 1 && o(toSupport)?.outcome === "opened" && o(toSupport)?.door === "support" && o(toSupport)?.told === false);
    check("written to both: support's", o(both)?.door === "support");
    check("what lay in support@ before the door opened is a person's", o(old)?.outcome === "not-ours" && !state.done.has(old) && !state.parked.has(old));
    check("'unsubscribe' to either address unsubscribes and makes no ticket", o(stop)?.outcome === "unsubscribed" && o(stopSup)?.outcome === "unsubscribed" && unsub.length === 2 && !opened.some((x) => /unsubscribe|stop emailing/i.test(x.body)));
    check("machines make nothing and get no answer: out-of-office, bulk, null return-path (no-reply@ — filed)", [ooo, bulk, nullPath].every((u) => o(u)?.outcome === "machine" && state.machine.has(u)));
    check("…a list and a DMARC report at support@ are left for a person", [list, dmarc].every((u) => o(u)?.outcome === "not-ours" && !state.done.has(u) && !state.parked.has(u)));
    check("a bounce is never a ticket: the dead address is listed, the report filed", o(bounce)?.outcome === "bounce" && dead.join() === "gone@nowhere.test" && state.bounced.has(bounce));
    check("a full mailbox lists nobody", o(full)?.outcome === "bounce" && state.bounced.has(full) && dead.length === 1);
    check("our own notice to support@ (from no-reply@, with a ref) is not a letter to us", o(notice)?.outcome === "not-ours" && !state.parked.has(notice));
    check("the team's own letters to support@ are the team's", o(team)?.outcome === "not-ours" && o(teamOut)?.outcome === "not-ours");
    check("a letter Google says is forged is parked, never a ticket", o(forged)?.outcome === "unmatched" && o(forged)?.why === "forged" && state.parked.has(forged));
    check("an answer in an existing ticket joins it, whatever address it came to", o(inTicket)?.outcome === "added" && post2.includes("About my ticket."));
    check("another person on an old subject gets a ticket of their own", o(otherPerson)?.outcome === "opened" && opened.some((x) => x.address === "ann@x.test"));
    check("the app@ box itself is as it was", o(personal)?.outcome === "not-ours" && !state.done.has(personal));
    check("nothing but a quote is parked", o(empty)?.outcome === "unmatched" && o(empty)?.why === "empty");
    check("counts", r.opened === 4 && r.unsubscribed === 2 && r.bounces === 2 && r.added === 1, JSON.stringify({ ...r, letters: undefined }));
    const before = opened.length;
    const r2 = await processInbox(port2, deps2, { limit: 100 });
    check("a second run opens nothing", r2.opened === 0 && opened.length === before && acked.length === 1);
    check("a group of our own (support@ as a Google Group) is not a machine", !isMachineLetter({ subject: "Help", from: "a@b.test", headers: { "list-id": "<support.jobflex.app>", precedence: "list" } }) && isMachineLetter({ subject: "Help", from: "a@b.test", headers: { precedence: "list" } }));
    check("the writer's name", nameIn('"Dana Ray" <d@x.test>') === "Dana Ray" && nameIn("d@x.test") === null && nameIn("d@x.test <d@x.test>") === null);
    check("bounces: gone / unknown listed; policy, quota, delay, 4.x not", readBounce({ status: "Final-Recipient: rfc822; a@b.test\nAction: failed\nStatus: 5.0.0\nDiagnostic-Code: smtp; 550 User unknown", text: "" }).dead.length === 1 && [["5.7.1", "blocked by policy"], ["5.2.2", "full"], ["4.4.1", "timeout"], ["5.1.1", "550 blocked for spam reputation"]].every(([st, why]) => readBounce({ status: `Final-Recipient: rfc822; a@b.test\nAction: failed\nStatus: ${st}\nDiagnostic-Code: smtp; ${why}`, text: "" }).dead.length === 0) && readBounce({ status: "Final-Recipient: rfc822; a@b.test\nAction: delayed\nStatus: 5.1.1", text: "" }).dead.length === 0);
  }

  // ── Email from a preview deployment ───────────────────────────────────────
  check("production and local: no filtering", previewRecipients(["dana@ray.test"], { VERCEL_ENV: "production" }) === null && previewRecipients(["dana@ray.test"], {}) === null);
  check("a preview sends only to @jobflex.app by default", JSON.stringify(previewRecipients(["dana@ray.test", "Ivan <app@jobflex.app>"], { VERCEL_ENV: "preview" })) === JSON.stringify(["Ivan <app@jobflex.app>"]) && previewRecipients(["dana@ray.test"], { VERCEL_ENV: "preview" })?.length === 0);
  check("PREVIEW_EMAIL_ALLOW: single addresses and whole domains", JSON.stringify(previewAllowList({ PREVIEW_EMAIL_ALLOW: " Me@Gmail.com , @qa.test " })) === JSON.stringify(["me@gmail.com", "@qa.test"]) && allowedOnPreview("ME@gmail.com", ["me@gmail.com"]) && allowedOnPreview("x@qa.test", ["@qa.test"]) && !allowedOnPreview("x@evilqa.test", ["@qa.test"]));

  console.log(bad ? `\n${bad} FAILED` : "\nall passed");
  process.exit(bad ? 1 : 0);
})();
