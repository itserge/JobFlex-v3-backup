// SUPPORT MAIL · A LETTER THAT CAME BACK (2026-11-22; every recipient classed 2026-12-02) — pure. What a delivery
// report (RFC 3464, what Gmail's mailer-daemon writes) says: whose address it was, the status code, and what the code
// means for that address:
//
//   · "dead"      — the ADDRESS failed for good: no such mailbox / no such domain / the account is closed (5.1.x,
//                   5.2.1, 5.4.4 "unable to route"; a bare 5.0.0 only when its words say so). Only this puts the
//                   address on the undeliverable list (lib/mailBounce) — nothing but a letter the person asked for (a
//                   sign-in code, a password reset) goes to it after that;
//   · "temporary" — 4.x.x: a full inbox, a server that did not answer, a delay. Counted only;
//   · "full"      — 5.2.2, a mailbox over its quota. Counted only;
//   · "policy"    — 5.7.x: the receiving side refused it (spam, a block list, authentication). Counted only — it says
//                   nothing about whether the address exists;
//   · "quota"     — 5.4.5 / "daily sending limit": OUR box is over its limit. Counted, and the cron logs it loud;
//   · "other"     — any other 5.x.x. Counted only.
// A dead code whose words speak of spam or policy ("5.1.1 … blocked for spam reputation") is not dead.

export type BounceClass = "dead" | "temporary" | "full" | "policy" | "quota" | "other";

export interface BounceRecipient {
  email: string;
  /** "5.1.1", "4.2.2" … ("" when the report gave none). */
  status: string;
  /** The receiving server's own words (Diagnostic-Code), at most 200 characters. */
  why: string;
  /** "failed" or "delayed" (Action). */
  action: string;
  cls: BounceClass;
}

export interface BounceReport {
  /** A delivery report at all (a delay and an unclear one count). */
  isReport: boolean;
  /** The addresses that failed for good. */
  dead: Array<{ email: string; status: string; why: string }>;
  /** Every recipient the report names, classed. */
  all: BounceRecipient[];
}

/** From the mail system, not a person. */
export const isBounceSender = (address: string | null | undefined): boolean => /^(mailer-daemon|postmaster|mail-daemon)@/i.test((address ?? "").trim());

/** The address's own permanent codes: no such mailbox, no such domain, the mailbox is closed. */
const DEAD_STATUS = /^5\.(1\.\d{1,3}|2\.1|4\.4)$/;
/** 5.0.0 says nothing by itself: the words do. */
const DEAD_WORDS = /user (is )?unknown|unknown user|no such (user|recipient|mailbox|address)|does(n't| not) exist|address (was )?not found|couldn'?t be found|could not be found|recipient (address )?rejected: (user|undeliverable)|invalid recipient|mailbox (is )?unavailable|domain .{0,60}(not found|couldn'?t be found)/i;
const NOT_THE_ADDRESS = /spam|policy|blocked|blacklist|block ?list|reputation|\brate\b|quota|full|greylist|dmarc|spf|dkim|too many|throttl/i;
/** Our own box over its sending limit (Gmail: "550 5.4.5 Daily user sending limit exceeded"). */
const OUR_QUOTA = /daily (user )?sending (quota|limit)|sending limit exceeded|user has exceeded|quota exceeded/i;

/** What one recipient's code (and words) mean — see the head of this file. */
export function classifyBounce(status: string, why = "", action = "failed"): BounceClass {
  const st = (status ?? "").trim();
  const w = why ?? "";
  if (st === "5.4.5" || (st.startsWith("5.") && OUR_QUOTA.test(w))) return "quota";
  if (st.startsWith("4.") || /^delayed\b/i.test(action)) return "temporary";
  if (!st.startsWith("5.")) return "other";
  if (st.startsWith("5.7.")) return "policy";
  if (st === "5.2.2") return "full";
  if (DEAD_STATUS.test(st)) return !NOT_THE_ADDRESS.test(w) || DEAD_WORDS.test(w) ? "dead" : "policy";
  if (st === "5.0.0" && DEAD_WORDS.test(w) && !NOT_THE_ADDRESS.test(w)) return "dead";
  return "other";
}

const clean = (v: string) => v.replace(/\r?\n[ \t]+/g, " ").trim();
const address = (v: string) => {
  const a = v.replace(/^[^;]*;/, "").replace(/[<>]/g, "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : null;
};

/** The delivery-status part of a report (`status`), read; `failedHeader` is Gmail's X-Failed-Recipients. */
export function readBounce(input: { status: string | null; text: string; failedHeader?: string | null }): BounceReport {
  const all: BounceRecipient[] = [];
  const raw = (input.status ?? "").replace(/\r\n/g, "\n");
  // One block per recipient, after the report's own.
  for (const block of raw.split(/\n\s*\n/)) {
    const field = (name: string) => {
      const m = new RegExp(`^${name}:[ \\t]*((?:.*)(?:\\n[ \\t].*)*)`, "im").exec(block);
      return m ? clean(m[1]) : "";
    };
    const to = address(field("Final-Recipient")) ?? address(field("Original-Recipient"));
    const action = field("Action").toLowerCase();
    if (!to || !/^(failed|delayed)\b/.test(action)) continue;
    const status = (/\d\.\d{1,3}\.\d{1,3}/.exec(field("Status")) ?? [""])[0];
    const why = field("Diagnostic-Code").replace(/^smtp;\s*/i, "");
    // A bare 5.0.0 with no words of its own is read by the report's text.
    const words = why || (status === "5.0.0" ? input.text.slice(0, 2000) : "");
    // A delay is never final, whatever its code says.
    const cls = /^delayed/.test(action) ? "temporary" : classifyBounce(status, words, action);
    all.push({ email: to, status, why: why.slice(0, 200), action: action.split(/\s/)[0], cls });
  }
  const dead = all.filter((r) => r.cls === "dead").map(({ email, status, why }) => ({ email, status, why }));
  return { isReport: !!raw || !!input.failedHeader?.trim(), dead, all };
}
