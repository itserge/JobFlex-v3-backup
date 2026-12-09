"use client";

import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PortalPayModel } from "@/lib/payments/portalModel";
import { proposalAcceptanceSchema } from "@/lib/proposalAcceptance";
import { PaymentCenter, paymentActionLabel } from "./payment-center";
import styles from "./proposal-decision.module.css";

const noSubscription = () => () => {};

/**
 * The client's decision — typed name, Accept, Decline — inline in the intro
 * card, and the same decision in a bar at the foot of the screen once the
 * reader has scrolled PAST the inline form (owner, 2026-09-26). The bar used
 * to rise whenever the form was not fully in view, so on a proposal with
 * pictures it covered the page at the very top, before the reader had reached
 * the decision at all. It stays mounted and slides in and out on a CSS
 * transition; `inert` keeps it out of the tab order while it is down.
 */
/** A paper the client agrees to by accepting — the company's terms, warranty or policy (lib/companyDocs). */
export type DecisionPaper = { id: string; name: string; href: string };

export function ProposalDecision({ settled, busy, model, acceptedMessage, onAccept, onDecline, papers = [] }: {
  /** The papers that come with the proposal: named, and linked, right under the Accept button. */
  papers?: DecisionPaper[];
  settled: string | null;
  busy: boolean;
  model: PortalPayModel;
  acceptedMessage: ReactNode;
  onAccept: (name: string) => Promise<void>;
  onDecline: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [past, setPast] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const id = useId();
  // The bar is portalled to <body>, which the server render does not have.
  const isClient = useSyncExternalStore(noSubscription, () => true, () => false);
  const canPay = settled === "accepted" && model.remainingMinor > 0 && model.anyWay;
  const positive = settled === "accepted" || settled === "paid";
  const visible = !settled || positive;
  const stickyAvailable = !settled || canPay;
  const shown = past && stickyAvailable;

  useEffect(() => {
    const el = anchor.current;
    if (!el || !stickyAvailable || !("IntersectionObserver" in window)) return;
    // PAST = wholly above the viewport. A form still below the fold has not
    // been reached yet, so it does not raise the bar.
    const observer = new IntersectionObserver(([entry]) => {
      setPast(!entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0));
    }, { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [stickyAvailable, settled]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parsed = proposalAcceptanceSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    setError("");
    await onAccept(parsed.data.name);
  }

  function content(sticky: boolean) {
    if (positive) return <div className={styles.settled}>
      <div className={styles.confirmation}>{sticky ? <span className={styles.stamp}>✓ Accepted — thank you</span> : acceptedMessage}</div>
      {canPay && <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy} onClick={() => setPayOpen(true)} aria-haspopup="dialog">{paymentActionLabel(model)}</button>}
    </div>;
    const fieldId = id + (sticky ? "-sticky" : "-inline");
    return <form className={styles.form} onSubmit={submit} noValidate>
      <label className={styles.label} htmlFor={fieldId}>Your full name</label>
      <div className={styles.row}>
        <input id={fieldId} className={styles.input} name="acceptanceName" autoComplete="name" required maxLength={120} value={name} disabled={busy}
          placeholder="Type your name to accept" aria-invalid={Boolean(error)} aria-describedby={error ? fieldId + "-error" : undefined}
          onChange={(event) => { setName(event.target.value); setError(""); }} />
        <div className={styles.actions}>
          <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={busy}>{busy ? "Accepting…" : "Accept proposal"}</button>
          <button type="button" className={`${styles.btn} ${styles.decline}`} disabled={busy} onClick={onDecline}>Decline</button>
        </div>
      </div>
      {error && <p className={styles.error} id={fieldId + "-error"} role="alert">{error}</p>}
      {papers.length > 0 && <p className={styles.agree} data-accept-agree>
        By accepting, you agree to{" "}
        {papers.map((p, i) => <Fragment key={p.id}>
          {i === 0 ? "" : i === papers.length - 1 ? " and " : ", "}
          <a href={p.href} target="_blank" rel="noreferrer">{p.name}</a>
        </Fragment>)}.
      </p>}
    </form>;
  }

  if (!visible) return null;
  return <>
    <div ref={anchor} className={styles.inline}>{content(false)}</div>
    {isClient && stickyAvailable && createPortal(
      <div className={styles.bar} data-shown={shown ? "" : undefined} inert={!shown} role="region" aria-label="Proposal actions">
        {content(true)}
      </div>,
      document.body,
    )}
    {payOpen && <PaymentCenter model={model} onClose={() => setPayOpen(false)} />}
  </>;
}
