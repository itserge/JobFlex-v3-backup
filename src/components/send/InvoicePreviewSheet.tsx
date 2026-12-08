"use client";

/* THE INVOICE BEFORE IT GOES (owner, 2026-11-28: "also when sending an invoice show a preview before. Make it smart").
 *
 * Every invoice button used to send at the click — the rail picked, the email and the text gone. Now the click opens
 * this sheet: who it goes to, the amount, the text, a ready message that fits the stage (a deposit, the next stage,
 * the job finished — lib/proposals/sendMessages) or the office's own words, and the email exactly as the client gets
 * it (lib/payments/invoices previewInvoice). Send invoice sends it; Back goes back to the choice.
 */

import * as React from "react";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { previewInstallmentInvoice, sendInstallmentInvoice } from "@/actions/notify";
import { ReadyMessages, sendError, WIDE } from "./ReadyMessages";
import "./send-sheets.css";

export interface InvoiceAsk {
  proposalId: string;
  /** The stage; null = the balance still owing. */
  installmentId: string | null;
  method: "card" | "bank" | "any";
  /** "1 of 2" when a caller invoices several in a row. */
  step?: string;
}

export type InvoiceSent = Awaited<ReturnType<typeof sendInstallmentInvoice>>;
type InvoicePreview = Awaited<ReturnType<typeof previewInstallmentInvoice>>;

const RAIL: Record<InvoiceAsk["method"], string> = {
  card: "Card — pay online",
  bank: "Bank transfer",
  any: "Client's choice",
};

function usd(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 === 0 ? 0 : 2 }).format(n);
}

interface PreviewProps {
  /** What to invoice; null = closed. */
  ask: InvoiceAsk | null;
  onClose: () => void;
  /** After it went (`ok` true) — the caller stamps its row and says so. */
  onSent: (r: InvoiceSent, ask: InvoiceAsk) => void;
  /** Back to where the rail was picked; absent = Cancel only. */
  onBack?: () => void;
}

/** Each invoice is a fresh sheet (keyed by what it bills), so a message typed for one never rides on the next. */
export function InvoicePreviewSheet({ ask, ...rest }: PreviewProps) {
  if (!ask) return null;
  return <PreviewSheet key={`${ask.proposalId}|${ask.installmentId ?? ""}|${ask.method}|${ask.step ?? ""}`} ask={ask} {...rest} />;
}

function PreviewSheet({ ask, onClose, onSent, onBack }: Omit<PreviewProps, "ask"> & { ask: InvoiceAsk }) {
  const [pv, setPv] = React.useState<InvoicePreview | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const seq = React.useRef(0);

  // At once on opening, then a moment after typing stops.
  React.useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await previewInstallmentInvoice(ask.proposalId, ask.installmentId, ask.method, message);
        if (n !== seq.current) return;
        setPv(r);
        if (!r.ok) setErr(r.error ?? "This invoice can't be sent.");
        else {
          setErr("");
          if (message === null) setMessage(r.message);
        }
      } catch (e) {
        if (n === seq.current) setErr(sendError(e, "Couldn't load the preview."));
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, message === null ? 0 : 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sheet is keyed by `ask`, so it never changes here
  }, [message]);

  const close = () => {
    if (busy) return;
    onClose();
  };

  async function send() {
    if (!pv?.ok) return;
    setBusy(true);
    setErr("");
    try {
      const r = await sendInstallmentInvoice(ask.proposalId, ask.installmentId, ask.method, message);
      if (!r.ok) {
        setErr(r.error ?? "Couldn't send the invoice.");
        return;
      }
      onSent(r, ask);
    } catch (e) {
      setErr(sendError(e, "Couldn't send the invoice."));
    } finally {
      setBusy(false);
    }
  }

  const ok = Boolean(pv?.ok);
  return (
    <BlueprintSheet
      open
      onClose={close}
      title={pv?.ok ? `Invoice · ${pv.label}` : "Invoice"}
      description="Check it before it goes — this is exactly what the client gets."
      width={WIDE}
      footer={
        <>
          <button className="bps-btn bps-btn--ghost" type="button" onClick={onBack ?? close} disabled={busy} data-invoice-back>
            {onBack ? "Back" : "Cancel"}
          </button>
          <button className="bps-btn bps-btn--primary" type="button" onClick={() => void send()} disabled={busy || !ok} data-invoice-send-now>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            <span>{busy ? "Sending…" : pv?.ok ? `Send invoice · ${usd(pv.amount)}` : "Send invoice"}</span>
          </button>
        </>
      }
    >
      {/* Two columns when there is room (2026-11-29, "too small … make smart"): the facts and the words on the left,
          the email on the right; one column on a phone or in the side panel (send-sheets.css). */}
      <div className="snd-split" data-invoice-preview>
      <div className="snd-split-grid">
      <div className="snd-stack">
        {ask.step ? <span className="snd-step">{ask.step}</span> : null}
        {!pv && !err ? <p className="bps-note">Building the invoice…</p> : null}
        {pv?.ok ? (
          <>
            <dl className="snd-facts">
              <dt>Amount</dt>
              <dd>
                <b>{usd(pv.amount)}</b> · {pv.label}
                {pv.dueDate ? ` · due ${pv.dueDate}` : ""}
              </dd>
              <dt>Pay by</dt>
              <dd>{RAIL[ask.method]}</dd>
              <dt>Email</dt>
              <dd>{pv.to ?? "No email on the client's record — only the text goes."}</dd>
              <dt>Text</dt>
              <dd>
                {pv.text ? (
                  <>
                    {pv.text.to}, if they agreed to texts
                    <span className="snd-sms">&ldquo;{pv.text.body}&rdquo;</span>
                  </>
                ) : (
                  pv.textWhy
                )}
              </dd>
            </dl>

            {message !== null ? (
              <ReadyMessages
                messages={pv.messages}
                value={message}
                disabled={busy}
                onChange={(text) => setMessage(text)}
                hint={ask.method === "bank" ? "Your bank-transfer details follow the message in the email." : "The pay button comes right after the message."}
              />
            ) : null}

          </>
        ) : null}

        {err ? (
          <p className="bps-err" role="alert">
            {err}
          </p>
        ) : null}
      </div>
        {pv?.ok && pv.to ? (
          <div className="snd-mail snd-col-mail">
            <div className="snd-mail-body">
              <span className="snd-mail-k">The email the client gets</span>
              <div className="snd-mail-head">
                <span className="snd-subj">{pv.subject}</span>
                <span className="bps-hint">To: {pv.to}</span>
              </div>
              <iframe className={`snd-frame${loading ? " is-stale" : ""}`} title="The invoice email the client gets" srcDoc={pv.html} sandbox="" data-invoice-preview-mail />
            </div>
          </div>
        ) : null}
      </div>
      </div>
    </BlueprintSheet>
  );
}
