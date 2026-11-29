"use client";

/* THE INVOICE SHEET — one form, every surface.
 *
 * Invoicing used to live only on the Proposals rail, driven by that page's own
 * DOM code. The Financials page now raises invoices too, on the desk and on a
 * phone, and all three ask for exactly the same two things: WHICH proposal,
 * and HOW the client may pay. So the form is a component (the ChangeOrderSheet
 * precedent — one sheet mounted from the job, the proposal and now here),
 * rather than a second and third copy of the same two fields.
 *
 * It bills the balance still owing (`installmentId: null`), which is what
 * `sendInstallmentInvoice` does with no stage named, and it only offers a rail
 * the shop can actually take money on (`getInvoiceOptions`).
 *
 * Drawn as a BlueprintSheet (2026-09-19): the Financials page's own "Add an
 * expense" dialog — caps title, mono kickers, ink fields, CANCEL / SEND
 * INVOICE. It used to be the Tailwind side panel, rendered in place, and the
 * blueprint page's `.content` resets stripped it to bare selects and text
 * buttons; the sheet now portals out of that scope and carries its own
 * stylesheet. Same state, same actions, same two questions.
 */

import * as React from "react";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { toast } from "@/components/ui/toast-store";
import { getInvoiceOptions } from "@/actions/notify";
import { InvoicePreviewSheet, type InvoiceAsk, type InvoiceSent } from "@/components/send/InvoicePreviewSheet";

export interface InvoiceTarget {
  /** Proposal id — what the invoice is raised against. */
  id: string;
  /** What the picker shows: the client and the proposal's own label. */
  label: string;
  /** What that contract still owes, in dollars. Shown under the picker so the
   *  office sees the figure before it sends, since this sheet bills the
   *  balance rather than a named stage. */
  owed?: number;
}

type Method = "card" | "bank" | "any";

export function InvoiceSheet({
  open,
  onClose,
  targets,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  /** The proposals this surface can invoice. One entry = no picker. */
  targets: InvoiceTarget[];
  /** After a successful send — the caller reloads its ledger. */
  onSent?: () => void;
}) {
  const [picked, setPicked] = React.useState("");
  /** The caller's list can arrive after the first render, so the choice is
   *  derived rather than synced: whatever was picked, if it is still on the
   *  list, else the first entry. */
  const proposalId = targets.some((t) => t.id === picked) ? picked : targets[0]?.id ?? "";
  const owed = targets.find((t) => t.id === proposalId)?.owed;
  const [method, setMethod] = React.useState<Method>("any");
  const [rails, setRails] = React.useState<{ card: boolean; bank: boolean } | null>(null);
  const [err, setErr] = React.useState("");
  /** The invoice before it goes (components/send/InvoicePreviewSheet) — it sends, this sheet only fills the ask. */
  const [preview, setPreview] = React.useState<InvoiceAsk | null>(null);

  // The rails the shop can actually take money on, read once per opening.
  React.useEffect(() => {
    if (!open || rails) return;
    let alive = true;
    void getInvoiceOptions()
      .then((o) => {
        if (!alive) return;
        setRails({ card: o.card, bank: o.bank });
        setMethod(o.card ? "card" : o.bank ? "bank" : "any");
      })
      .catch(() => {
        if (alive) setRails({ card: false, bank: false });
      });
    return () => {
      alive = false;
    };
  }, [open, rails]);

  const close = () => {
    setErr("");
    onClose();
  };

  /** The form is filled: the preview opens in this sheet's place (2026-11-28) and sends from there. */
  function review() {
    if (!proposalId) {
      setErr("Pick the proposal to invoice.");
      return;
    }
    setErr("");
    setPreview({ proposalId, installmentId: null, method });
  }

  function sent(res: InvoiceSent) {
    // Say what actually reached the client — a proposal with no email on
    // file still raises the invoice, and the contractor should know.
    const where = [res.email === "sent" ? "emailed" : null, res.sms === "sent" ? "texted" : null].filter(Boolean).join(" and ");
    // The number is the row it just wrote into the Invoices tab — name it,
    // so the contractor knows what to look for there.
    toast.success(res.number ? `${res.number} sent` : "Invoice sent", `${res.label} · $${res.amount.toLocaleString("en-US")}${where ? ` · ${where}` : " · no contact on file"}`);
    setPreview(null);
    onSent?.();
    onClose();
  }

  return (
    <>
    <BlueprintSheet
      open={open && !preview}
      onClose={close}
      title="Send an invoice"
      description="Bills the balance still owing on the proposal, on the rail you pick"
      width="min(420px, 100%)"
      footer={
        <>
          <button className="bps-btn bps-btn--ghost" type="button" onClick={close}>
            Cancel
          </button>
          <button className="bps-btn bps-btn--primary" type="button" onClick={review} disabled={!proposalId} data-invoice-review>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            <span>Preview invoice</span>
          </button>
        </>
      }
    >
      {targets.length === 0 ? (
        <p className="bps-note">
          Nothing to bill: no accepted contract has a balance owing. Accept a proposal first, and it
          appears here.
        </p>
      ) : (
        <div className="bps-form">
          <label className="bps-fld bps-fld--wide">
            <span>Proposal</span>
            <select className="bps-in" value={proposalId} onChange={(e) => setPicked(e.target.value)}>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            {owed != null ? (
              <span className="bps-hint">
                Balance owing: ${owed.toLocaleString("en-US", { maximumFractionDigits: 2 })}
              </span>
            ) : null}
          </label>

          <label className="bps-fld bps-fld--wide">
            <span>Pay by</span>
            <select className="bps-in" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
              {rails?.card !== false && <option value="card">Card</option>}
              {rails?.bank !== false && <option value="bank">Bank transfer</option>}
              <option value="any">Let the client choose</option>
            </select>
          </label>

          {err ? (
            <p className="bps-err" role="alert">
              {err}
            </p>
          ) : null}
        </div>
      )}
    </BlueprintSheet>
    <InvoicePreviewSheet ask={open ? preview : null} onClose={() => setPreview(null)} onBack={() => setPreview(null)} onSent={sent} />
    </>
  );
}
