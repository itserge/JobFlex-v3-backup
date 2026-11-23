// SUPPORT MAIL · A LETTER THAT CAME BACK (2026-11-22) — pure. What a delivery report (RFC 3464, what Gmail's
// mailer-daemon writes) says: whose address it was, and whether the ADDRESS is what failed for good. Only that puts it
// on the do-not-email list (source "bounce"): a full mailbox, a delay, a spam or policy refusal, a server that was down
// say nothing about the address.

export interface BounceReport {
  /** A delivery report at all (a delay and an unclear one count). */
  isReport: boolean;
  /** The addresses that failed for good. */
  dead: Array<{ email: string; status: string; why: string }>;
}

/** From the mail system, not a person. */
export const isBounceSender = (address: string | null | undefined): boolean => /^(mailer-daemon|postmaster|mail-daemon)@/i.test((address ?? "").trim());

/** The address's own permanent codes: no such mailbox, no such domain, the mailbox is closed. */
const DEAD_STATUS = /^5\.(1\.(0|1|2|3|10)|2\.1|4\.4)$/;
/** 5.0.0 says nothing by itself: the words do. */
const DEAD_WORDS = /user (is )?unknown|unknown user|no such (user|recipient|mailbox|address)|does(n't| not) exist|address (was )?not found|couldn'?t be found|could not be found|recipient (address )?rejected: (user|undeliverable)|invalid recipient|mailbox (is )?unavailable|domain .{0,60}(not found|couldn'?t be found)/i;
const NOT_THE_ADDRESS = /spam|policy|blocked|blacklist|block ?list|reputation|rate|quota|full|greylist|dmarc|spf|dkim|too many|throttl/i;

const clean = (v: string) => v.replace(/\r?\n[ \t]+/g, " ").trim();
const address = (v: string) => {
  const a = v.replace(/^[^;]*;/, "").replace(/[<>]/g, "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : null;
};

/** The delivery-status part of a report (`status`), read; `failedHeader` is Gmail's X-Failed-Recipients. */
export function readBounce(input: { status: string | null; text: string; failedHeader?: string | null }): BounceReport {
  const dead: BounceReport["dead"] = [];
  const raw = (input.status ?? "").replace(/\r\n/g, "\n");
  // One block per recipient, after the report's own.
  for (const block of raw.split(/\n\s*\n/)) {
    const field = (name: string) => {
      const m = new RegExp(`^${name}:[ \\t]*((?:.*)(?:\\n[ \\t].*)*)`, "im").exec(block);
      return m ? clean(m[1]) : "";
    };
    const to = address(field("Final-Recipient")) ?? address(field("Original-Recipient"));
    if (!to || !/^failed\b/i.test(field("Action"))) continue;
    const status = (/\d\.\d{1,3}\.\d{1,3}/.exec(field("Status")) ?? [""])[0];
    const why = field("Diagnostic-Code").replace(/^smtp;\s*/i, "");
    if (!status.startsWith("5.")) continue;
    const words = why || input.text.slice(0, 2000);
    const gone = DEAD_STATUS.test(status) ? !NOT_THE_ADDRESS.test(why) || DEAD_WORDS.test(why) : status === "5.0.0" && DEAD_WORDS.test(words) && !NOT_THE_ADDRESS.test(why);
    if (gone) dead.push({ email: to, status, why: why.slice(0, 200) });
  }
  return { isReport: !!raw || !!input.failedHeader?.trim(), dead };
}
