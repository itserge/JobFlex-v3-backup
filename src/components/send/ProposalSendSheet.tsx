"use client";

/* THE SEND BOX (owner, 2026-11-28: "when I send a proposal and decide later to give a discount, make an option to send
 * it updated … when sending emails give the option to send a message, or a ready message, professional — and if it's a
 * discount say hey, here is a discount for you. Make it smart" — and "he needs to re-accept, the updated client").
 *
 * One sheet for every place a proposal is sent by hand: the Proposals page, the builder's Save & send, the phone.
 *   · who it goes to — the address typed here is written onto the client record by the send (lib/proposals/sendCore);
 *   · what changed since the client last saw it, said in one line (a discount, an update, nothing);
 *   · a client who had accepted: "Ask them to accept the update" (on by default — his choice);
 *   · the message — the ready one that fits, picked for them, or their own words;
 *   · the email itself, exactly as the client gets it (actions/proposals previewProposalSend).
 * Nothing goes until Send.
 */

import * as React from "react";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { previewProposalSend, sendProposal, type ProposalSendPreview } from "@/actions/proposals";
import { ensureCompanyName } from "@/components/company-name/company-name-gate";
import { ReadyMessages, sendError, WIDE } from "./ReadyMessages";
import "./send-sheets.css";

export interface ProposalSendTarget {
  id: string;
  title: string;
  /** The client on the proposal; null = none yet, and the box asks for a name. */
  clientId: string | null;
  clientName: string | null;
  clientEmail: string | null;
}

export type ProposalSent = Awaited<ReturnType<typeof sendProposal>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function usd(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 === 0 ? 0 : 2 }).format(n);
}

function firstName(s: string | null | undefined): string {
  return (s ?? "").trim().split(/\s+/)[0] || "the client";
}

/** The line under the address — what the send does with it (the Proposals page's words, 2026-10-13). */
function addressNote(t: ProposalSendTarget, typed: string): string {
  if (!typed) {
    return t.clientId
      ? `${t.clientName ?? "This client"} has no email on file. Add it here and it is saved on their client record — or leave it empty to mark the proposal sent without an email.`
      : "This proposal has no client yet. Add their name and email — they are added to your clients and the proposal is filed under them.";
  }
  if (t.clientId && t.clientEmail && typed.toLowerCase() !== t.clientEmail.toLowerCase()) return `This also changes ${t.clientName ?? "the client"}'s email on their client record.`;
  if (!t.clientEmail) return t.clientId ? `Saved on ${t.clientName ?? "the client"}'s client record, then sent.` : "Added to your clients, then sent.";
  return "";
}

/** What changed, in one line, and the tone of its plate. */
function changeLine(pv: ProposalSendPreview, reaccept: boolean, who: string): { tone: string; text: React.ReactNode } | null {
  const c = pv.change;
  const since = c.seenOn ? ` on ${c.seenOn}` : "";
  if (pv.signed === "done") {
    return { tone: "signed", text: <>The work is finished or paid, so this goes as <b>a copy for their records</b>. A change to the work goes as a change order.</> };
  }
  if (pv.signed === "accepted" && !pv.canReopen) {
    return { tone: "signed", text: <>{who} already accepted it and nothing changed — they get <b>a copy for their records</b>.</> };
  }
  if (pv.signed === "accepted" && !reaccept) {
    return { tone: "signed", text: <>It changed since {who} accepted it. Sent as <b>a copy</b> — it stays accepted.</> };
  }
  if (c.kind === "discount" && c.was != null) {
    return { tone: "discount", text: <>Since you sent it{since}: {usd(c.was)} → <b>{usd(c.now)}</b>. That&apos;s <b>{usd(c.off)} off</b> — the email says &ldquo;Good news — here is a discount for you&rdquo;.</> };
  }
  if (c.kind === "updated") {
    const moved = c.was != null && Math.round(c.was * 100) !== Math.round(c.now * 100);
    return { tone: "updated", text: <>Changed since you sent it{since}{moved ? <>: {usd(c.was!)} → <b>{usd(c.now)}</b></> : null}. The email says it&apos;s <b>the updated proposal</b>.</> };
  }
  if (c.kind === "same") return { tone: "same", text: <>Sent before{since} and nothing changed — it goes again as it is.</> };
  return null;
}

interface SendSheetProps {
  open: boolean;
  target: ProposalSendTarget | null;
  onClose: () => void;
  /** After the send went — the caller updates its row or its panel. */
  onSent: (r: ProposalSent) => void;
}

/** Each opening is a fresh sheet (keyed by the proposal), so nothing typed for one proposal is left on the next. */
export function ProposalSendSheet({ open, target, onClose, onSent }: SendSheetProps) {
  if (!open || !target) return null;
  return <SendSheet key={target.id} target={target} onClose={onClose} onSent={onSent} />;
}

function SendSheet({ target, onClose, onSent }: { target: ProposalSendTarget; onClose: () => void; onSent: (r: ProposalSent) => void }) {
  const [email, setEmail] = React.useState(target.clientEmail ?? "");
  const [name, setName] = React.useState("");
  /** null until the first preview fills it with the ready message that fits. */
  const [message, setMessage] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [edited, setEdited] = React.useState(false);
  const [reaccept, setReaccept] = React.useState(true);
  const [pv, setPv] = React.useState<ProposalSendPreview | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [showMail, setShowMail] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  /** The preview could not be built — the send still works, with the house words. */
  const [pvErr, setPvErr] = React.useState("");
  const seq = React.useRef(0);
  const id = target.id;

  // The preview follows the box: at once on opening, then a moment after typing stops.
  React.useEffect(() => {
    const n = ++seq.current;
    const typed = email.trim();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await previewProposalSend(id, {
          message: message ?? undefined,
          reaccept,
          email: typed && EMAIL.test(typed) ? typed : undefined,
          name: name.trim() || undefined,
        });
        if (n !== seq.current) return;
        setPv(r);
        if (message === null) {
          setMessage(r.message);
          setPicked(r.suggested);
        } else if (!edited && picked) {
          // A ready message follows the choices it depends on (accept again or not) until it is edited by hand.
          const m = r.messages.find((x) => x.id === picked);
          if (m && m.body !== message) setMessage(m.body);
        }
        setPvErr("");
      } catch (e) {
        if (n === seq.current) setPvErr(sendError(e, "Couldn't load the preview."));
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, message === null ? 0 : 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `edited` and `picked` are read, not watched
  }, [id, message, reaccept, email, name]);

  const close = () => {
    if (busy) return;
    onClose();
  };

  async function send() {
    const typed = email.trim();
    if (typed && !EMAIL.test(typed)) {
      setErr("That email address doesn't look right — check it and try again.");
      return;
    }
    // The first send to a client names the business first (lib/orgName).
    if (!(await ensureCompanyName())) return;
    setBusy(true);
    setErr("");
    try {
      const r = await sendProposal(target.id, typed ? { email: typed, name: name.trim() } : undefined, {
        ...(message != null ? { message } : {}),
        reaccept,
      });
      onSent(r);
    } catch (e) {
      // The send refuses BEFORE writing when the email provider fails — still unsent, so the sheet stays.
      setErr(sendError(e, "Couldn't send — try again."));
    } finally {
      setBusy(false);
    }
  }

  const typed = email.trim();
  const who = firstName(name || target.clientName);
  const line = pv ? changeLine(pv, reaccept, who) : null;
  const note = addressNote(target, typed);
  // A copy of a signed proposal comes back as "same" (actions/proposals previewProposalSend), so this is an update the
  // client is asked to look at.
  const update = pv?.change.kind === "discount" || pv?.change.kind === "updated";
  const label = busy ? (typed ? "Sending…" : "Saving…") : !typed ? "Mark as sent" : update ? "Send the update" : "Send proposal";

  return (
    <BlueprintSheet
      open
      onClose={close}
      title={pv && pv.change.kind !== "first" ? `Send "${target.title}" again` : `Send "${target.title}"`}
      description="A branded email with the proposal link. Nothing goes until you press Send."
      width={WIDE}
      footer={
        <>
          <button className="bps-btn bps-btn--ghost" type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="bps-btn bps-btn--primary" type="button" onClick={() => void send()} disabled={busy} data-send-proposal>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            <span>{label}</span>
          </button>
        </>
      }
    >
      {/* TWO COLUMNS WHEN THERE IS ROOM (owner, 2026-11-29: "too small pop out for email, make smart"): the words on
          the left, the email itself on the right — always shown, following the typing. A phone or the project page's
          side panel is too narrow: one column, the email behind "Preview the email" (send-sheets.css, a container
          query on the sheet's own width). */}
      <div className="snd-split" data-send-sheet>
      <div className="snd-split-grid">
      <div className="snd-stack">
        <div className="snd-row">
          {!target.clientId ? (
            <label className="bps-fld">
              <span>Client name</span>
              <input className="bps-in" type="text" autoComplete="off" placeholder="Jane Cooper" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </label>
          ) : null}
          <label className="bps-fld">
            <span>Client email</span>
            <input
              className="bps-in"
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="client@example.com"
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void send();
                }
              }}
              data-send-email
            />
          </label>
        </div>
        {note ? <p className="bps-note">{note}</p> : null}

        {line ? (
          <p className={`snd-change snd-change--${line.tone}`} data-send-change={pv?.change.kind}>
            {line.text}
          </p>
        ) : null}

        {pv?.canReopen ? (
          <label className="snd-check" data-send-reaccept>
            <input type="checkbox" checked={reaccept} disabled={busy} onChange={(e) => setReaccept(e.target.checked)} />
            <span>
              <b>Ask {who} to accept the update</b>
              <span>
                {`They accepted${pv.acceptedOn ? ` on ${pv.acceptedOn}` : ""}. It goes back to waiting for their OK — money they paid stays paid and the job stays on your list. Untick to send it as a copy and keep it accepted.`}
              </span>
            </span>
          </label>
        ) : null}

        {message !== null && pv ? (
          <ReadyMessages
            messages={pv.messages}
            value={message}
            disabled={busy}
            onChange={(text, chip) => {
              setMessage(text);
              setPicked(chip);
              setEdited(chip === null);
            }}
            hint="Pick a ready message or write your own — it goes in the email above the prices and the button."
          />
        ) : (
          <p className="bps-note">{pvErr || "Getting the message ready…"}</p>
        )}

        {pv?.text ? <p className="bps-hint">{pv.text}</p> : null}

        {err ? (
          <p className="bps-err" role="alert">
            {err}
          </p>
        ) : null}
      </div>

        <div className={`snd-mail snd-col-mail${showMail ? "" : " is-collapsed"}`}>
          <button type="button" className="snd-toggle" onClick={() => setShowMail((v) => !v)} disabled={!pv} aria-expanded={showMail} data-send-preview-toggle>
            {showMail ? "Hide the email" : "Preview the email"}
          </button>
          <div className="snd-mail-body">
            <span className="snd-mail-k">The email {who === "the client" ? "the client gets" : `${who} gets`}</span>
            {pv ? (
              <>
                <div className="snd-mail-head">
                  <span className="snd-subj">{pv.subject}</span>
                  <span className="bps-hint">To: {typed || "nobody — no email, it is marked sent"}</span>
                </div>
                <iframe className={`snd-frame${loading ? " is-stale" : ""}`} title="The email the client gets" srcDoc={pv.html} sandbox="" data-send-preview />
              </>
            ) : (
              <p className="bps-note">{pvErr || "Building the email…"}</p>
            )}
          </div>
        </div>
      </div>
      </div>
    </BlueprintSheet>
  );
}
