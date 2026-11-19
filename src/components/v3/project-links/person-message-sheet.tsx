"use client";

// MESSAGE A PERSON ON THE PROJECT, FROM JOBFLEX (2026-11-18 — owner: "if I want to text a subcontractor … it
// redirects me to the phone SMS … so we don't have to switch to any different devices for emailing, texting. It
// should be working all from one place."). One sheet for the project page: opened by Text or Email beside a person
// on the Overview's People list, and by Message on a sub's row.
//
//   · EMAIL — typed here, sent through the company's own email.
//   · TEXT  — typed here, sent from the company's own texting number. That number may text someone outside the team
//     only after they agreed (lib/sms/consent). A sub who has not: the sheet says so, and offers the two ways on —
//     "They told me it's OK to text them" (kept with the office person's name and the day) or "Text from my own
//     phone" with the words carried over. A sub can also tick it themselves on their quote page.
//
// A subcontractor goes through actions/projectMessage; the project's client through the client record's own
// actions/clientMessage (the same Message the client page has). Calling stays the phone's (owner, 2026-11-18).

import { useEffect, useState } from "react";
import { messageSub, setSubTexts, subChannels } from "@/actions/projectMessage";
import { clientChannels, messageClient } from "@/actions/clientMessage";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { smsHref } from "@/lib/projectSubs/flow";
import { MESSAGE_MAX, consentWords, phoneWords, sentWords, textBlock, type MessageChannel, type PersonChannels } from "@/lib/projectMessage/shared";
import r from "./request-sheet.module.css";
import s from "./person-message.module.css";

export type MessageTarget = { kind: "sub"; contractorId: string; name: string } | { kind: "client"; clientId: string; name: string };
export type MessageOpen = { to: MessageTarget; channel: MessageChannel };

export function PersonMessageSheet({ open, projectId, projectName, onClose }: { open: MessageOpen | null; projectId: string | null; projectName: string; onClose: () => void }) {
  // One mount per opening: words typed to one person never show for the next.
  return open ? <Body key={`${open.to.kind}:${open.to.kind === "sub" ? open.to.contractorId : open.to.clientId}:${open.channel}`} open={open} projectId={projectId} projectName={projectName} onClose={onClose} /> : null;
}

function Body({ open, projectId, projectName, onClose }: { open: MessageOpen; projectId: string | null; projectName: string; onClose: () => void }) {
  const to = open.to;
  const [channel, setChannel] = useState<MessageChannel>(open.channel);
  const [ch, setCh] = useState<PersonChannels | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [subject, setSubject] = useState(projectName ? `${projectName} — ` : "");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  // What can reach them, asked once when the sheet opens.
  useEffect(() => {
    let dead = false;
    const load = async (): Promise<PersonChannels | null> => {
      if (to.kind === "sub") return subChannels(to.contractorId);
      const c = await clientChannels(to.clientId);
      // The client's own rules are the client record's: the send says so if a yes is missing.
      return { name: to.name, email: c.email, phone: c.phone, from: null, text: !c.phone ? "no-phone" : c.smsConfigured ? "ok" : "off", consent: null };
    };
    load()
      .then((x) => {
        if (dead) return;
        if (!x) return setLoadErr(`${to.name} is not on your list any more — reload the page.`);
        setCh(x);
        // Opened on a channel they cannot be reached on: the other one, when there is one.
        if (open.channel === "sms" && !x.phone && x.email) setChannel("email");
        if (open.channel === "email" && !x.email && x.phone) setChannel("sms");
      })
      .catch(() => !dead && setLoadErr("Couldn't load how to reach them — close this and try again."));
    return () => {
      dead = true;
    };
  }, [to, open.channel]);

  const block = ch && channel === "sms" ? textBlock(ch.text, to.name) : null;
  // On a test copy texting is off: the send still goes as far as the rules, so the trail shows what would have gone.
  const canSend = !!ch && !!body.trim() && (channel === "email" ? !!ch.email : !block || ch.text === "off");
  const max = channel === "sms" ? MESSAGE_MAX.sms : MESSAGE_MAX.email;

  async function recordYes(yes: boolean) {
    if (to.kind !== "sub") return;
    setBusy("yes");
    setErr(null);
    try {
      const x = await setSubTexts({ contractorId: to.contractorId, yes, projectId });
      if (!x.ok) setErr(x.error);
      else if (x.channels) setCh(x.channels);
    } catch {
      setErr("That didn't go through — try again.");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!canSend || busy) return;
    setBusy("send");
    setErr(null);
    try {
      if (to.kind === "sub") {
        const x = await messageSub({ contractorId: to.contractorId, projectId, channel, subject: channel === "email" ? subject.trim() || null : null, body });
        if (!x.ok) return setErr(x.error);
        setSent(sentWords(channel, to.name, x.delivered));
      } else {
        const x = await messageClient({ clientId: to.clientId, channel, subject: channel === "email" ? subject.trim() : undefined, body });
        if ("code" in x) return setErr("This month's texts are used up — they start again next month.");
        setSent(sentWords(channel, to.name, x.delivered));
      }
      setBody("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <BlueprintSheet
      open
      onClose={() => busy === null && onClose()}
      title={`Message ${to.name}`}
      description="Typed here and sent from JobFlex — no switching to your phone or your mail app."
      width="min(680px, 100%)"
      footer={
        <>
          <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={onClose}>
            {sent ? "Done" : "Cancel"}
          </button>
          <button type="button" className="bps-btn bps-btn--primary" disabled={!canSend || busy !== null} onClick={() => void send()} data-msg-send>
            {busy === "send" ? "Sending…" : channel === "email" ? "Send the email" : "Send the text"}
          </button>
        </>
      }
    >
      <div className={r.sheet} data-msg-sheet data-msg-channel={channel} data-msg-text-state={ch?.text ?? ""}>
        <div className={s.tabs} role="tablist" aria-label="How to send it">
          <button type="button" role="tab" aria-selected={channel === "email"} className={`${s.tab} ${channel === "email" ? s.tabOn : ""}`} onClick={() => { setChannel("email"); setErr(null); setSent(null); }} data-msg-tab="email">
            <b>Email</b>
            <span>{ch ? (ch.email ?? "no email on file") : "…"}</span>
          </button>
          <button type="button" role="tab" aria-selected={channel === "sms"} className={`${s.tab} ${channel === "sms" ? s.tabOn : ""}`} onClick={() => { setChannel("sms"); setErr(null); setSent(null); }} data-msg-tab="sms">
            <b>Text</b>
            <span>{ch ? (ch.phone ? phoneWords(ch.phone) || ch.phone : "no mobile on file") : "…"}</span>
          </button>
        </div>

        {loadErr ? (
          <p className="bps-err" role="alert">
            {loadErr}
          </p>
        ) : null}

        {ch && channel === "email" ? (
          ch.email ? (
            <>
              <label className={r.part}>
                <span className={r.lab}>Subject</span>
                <input className={r.input} value={subject} maxLength={MESSAGE_MAX.subject} onChange={(e) => setSubject(e.target.value)} data-msg-subject />
              </label>
              <p className={r.hint} data-msg-how>
                Goes from your company&apos;s email. {to.name}&apos;s answer comes back to your company&apos;s email.
              </p>
            </>
          ) : (
            <p className={s.block} data-msg-block>
              {to.name} has no email on file — add one on their card, or text them.
            </p>
          )
        ) : null}

        {ch && channel === "sms" ? (
          block ? (
            <div className={s.block} data-msg-block={ch.text}>
              <p>{block.words}</p>
              {block.fix === "consent" && to.kind === "sub" ? (
                <>
                  <label className={s.yes} data-msg-yes>
                    <input type="checkbox" checked={busy === "yes"} disabled={busy !== null} onChange={() => void recordYes(true)} data-msg-yes-tick />
                    <span>
                      <b>{to.name} told me it&apos;s OK to text them.</b> Saved with your name and today&apos;s date. They can also tick it themselves on their quote page.
                    </span>
                  </label>
                  {smsHref(ch.phone, body || " ") ? (
                    <p className={s.or}>
                      Or{" "}
                      <a href={smsHref(ch.phone, body) ?? undefined} data-msg-own-phone>
                        text them from your own phone
                      </a>{" "}
                      — it opens your Messages with these words.
                    </p>
                  ) : null}
                </>
              ) : null}
              {block.fix === "settings" ? (
                <a className="bps-btn bps-btn--ghost" href="/dashboard/texting" data-msg-settings>
                  Open the Texting page
                </a>
              ) : null}
              {block.fix === "plan" ? (
                <a className="bps-btn bps-btn--ghost" href="/dashboard/upgrade">
                  See the plans
                </a>
              ) : null}
            </div>
          ) : (
            <p className={r.hint} data-msg-how>
              Goes from your company&apos;s number{ch.from ? ` ${phoneWords(ch.from)}` : ""}. {to.name}&apos;s answer shows in the Inbox, and you get it by text too.
              {ch.consent ? ` ${consentWords(ch.consent, to.name)}` : ""}{" "}
              {ch.consent && to.kind === "sub" ? (
                <button type="button" className={s.link} disabled={busy !== null} onClick={() => void recordYes(false)} data-msg-yes-off>
                  Turn their texts off
                </button>
              ) : null}
            </p>
          )
        ) : null}

        {ch && (channel === "email" ? ch.email : ch.phone) ? (
          <label className={r.part}>
            <span className={r.lab}>
              The message
              {channel === "sms" ? ` · ${body.length}/${max}` : ""}
            </span>
            <textarea className={r.input} rows={channel === "sms" ? 4 : 8} maxLength={max} value={body} onChange={(e) => { setBody(e.target.value); setSent(null); }} placeholder={channel === "sms" ? "A short text — who you are and what you need." : "Write the email."} autoFocus data-msg-body />
          </label>
        ) : null}

        {sent ? (
          <p className={s.sent} role="status" data-msg-sent>
            {sent}
          </p>
        ) : null}
        {err ? (
          <p className="bps-err" role="alert" data-msg-err>
            {err}
          </p>
        ) : null}
      </div>
    </BlueprintSheet>
  );
}
