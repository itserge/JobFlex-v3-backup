"use client";
// THE MONEY LINES OF A PLAN CHANGE (owner, 2026-10-12) — what is charged today
// and what comes next, read off Stripe's preview (actions/billing
// previewPlanChange → lib/planChange), never worked out here; the booked
// YEAR → MONTH switch with its undo; and the declined-card line with the way
// to a new card. One set for the desk page, the handheld page and the
// subscription page that embeds them.
import * as React from "react";
import { useRouter } from "next/navigation";
import { cancelScheduledSwitch, type PlanChangePreviewResult } from "@/actions/billing";
import { useUpdateCard } from "@/components/v3/payment-ribbon/payment-ribbon";
import { toast } from "@/components/ui/toast-store";
import { Price } from "@/components/price/price";
import "./plan-change-notes.css";

type Preview = Extract<PlanChangePreviewResult, { ok: true }>;

/** "$95" / "$63.33" — to the cent when Stripe's number has cents. */
export function money(cents: number): string {
  const d = cents / 100;
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`;
}
export function longDay(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}
const per = (t: "MONTH" | "YEAR") => (t === "YEAR" ? "/yr" : "/mo");

/** The dialog's one sentence about the money, per route. */
export function PlanChangeMoney({ preview }: { preview: Preview }) {
  const p = preview;
  // "Add Deck Studio" ticked (lib/planChange): the add-on's own price beside the plan's.
  const deck = p.addon ? <> + Deck Studio <Price cents={p.addon.termCents} format={money} />{per(p.interval)}</> : null;
  if (p.route === "charge") {
    return (
      <p className="jf-pcn" data-plan-change-route="charge" data-due-now-cents={p.dueNowCents ?? 0} data-deck-addon={p.addon ? "1" : undefined}>
        <b>Charged today: <Price cents={p.dueNowCents ?? 0} format={money} /></b>
        {p.creditCents > 0 ? <> · includes <Price cents={p.creditCents} format={money} /> back for the unused part of your current plan</> : null}
        {" "}· then <Price cents={p.termCents} format={money} />
        {per(p.interval)}
        {deck} from {longDay(p.nextBillAt)} · paid with your card on file
      </p>
    );
  }
  if (p.route === "schedule") {
    return (
      <p className="jf-pcn" data-plan-change-route="schedule" data-due-now-cents="0" data-deck-addon={p.addon ? "1" : undefined}>
        <b>Nothing is charged today.</b> Your paid year runs to {longDay(p.switchAt)}; on that day you move to {p.planName} at{" "}
        <Price cents={p.termCents} format={money} />
        {per(p.interval)}
        {deck}. You can cancel the switch until then.
      </p>
    );
  }
  if (p.route === "trial") {
    return (
      <p className="jf-pcn" data-plan-change-route="trial" data-due-now-cents="0" data-deck-addon={p.addon ? "1" : undefined}>
        <b>Nothing is charged today.</b> Your trial runs on; the first bill is <Price cents={p.termCents} format={money} />
        {per(p.interval)}
        {deck} on {longDay(p.nextBillAt)}.
      </p>
    );
  }
  if (p.addon) {
    // A cheaper plan is switched free; the add-on is charged by itself for the rest of the period.
    return (
      <p className="jf-pcn" data-plan-change-route="free" data-due-now-cents={p.dueNowCents ?? 0} data-deck-addon="1">
        <b>{p.addon.dueNowCents ? <>Charged today: <Price cents={p.addon.dueNowCents} format={money} /> for Deck Studio</> : "Deck Studio is charged today for the rest of this period"}</b>
        {" "}· the plan switches now, this cycle is not refunded · then <Price cents={p.termCents} format={money} />
        {per(p.interval)}
        {deck} from {longDay(p.nextBillAt)}
      </p>
    );
  }
  return (
    <p className="jf-pcn" data-plan-change-route="free" data-due-now-cents="0">
      <b>Nothing is charged today.</b> Switched now · <Price cents={p.termCents} format={money} />
      {per(p.interval)} from your next bill on {longDay(p.nextBillAt)} · this cycle is not refunded.
    </p>
  );
}

/** "Switches to monthly on <date>" with the undo. */
export function ScheduledSwitchNote({
  at,
  planName,
  interval,
  className,
}: {
  at: string;
  planName: string;
  interval: "MONTH" | "YEAR";
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <div className={"jf-pcn-switch" + (className ? ` ${className}` : "")} role="status" data-scheduled-switch={at}>
      <span>
        Switches to {interval === "MONTH" ? "monthly" : "annual"} on <b>{longDay(at)}</b> · {planName}
      </span>
      <button
        type="button"
        className="jf-pcn-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await cancelScheduledSwitch().catch(() => ({ ok: false as const, error: "Couldn't cancel the switch. Try again." }));
          setBusy(false);
          if (!res.ok) {
            toast.error("Switch not cancelled", res.error);
            return;
          }
          toast.success("Switch cancelled", "You stay on your current plan.");
          router.refresh();
        }}
      >
        {busy ? "Cancelling…" : "Cancel switch"}
      </button>
    </div>
  );
}

/** "Card declined — update your card" and the button to a new card. */
export function CardDeclinedNote({ message, className }: { message: string; className?: string }) {
  const card = useUpdateCard();
  return (
    <div className={"jf-pcn-declined" + (className ? ` ${className}` : "")} role="alert" data-card-declined>
      <span>{message}</span>
      <button type="button" className="jf-pcn-btn" disabled={card.busy} onClick={() => void card.go()}>
        {card.busy ? "Opening…" : "Update card"}
      </button>
      {card.error ? <span className="jf-pcn-err">{card.error}</span> : null}
    </div>
  );
}

/** Opens the existing owner-only Stripe card form; eligibility comes from the server. */
export function UpdatePaymentCardButton({ className }: { className?: string }) {
  const card = useUpdateCard();
  const helpId = React.useId();
  return (
    <div className="jf-card-update" data-nest="">
      <button
        type="button"
        className={`jf-pcn-btn${className ? ` ${className}` : ""}`}
        disabled={card.busy}
        aria-busy={card.busy}
        aria-describedby={helpId}
        onClick={() => void card.go()}
      >
        {card.busy ? "Opening…" : "Update payment card"}
      </button>
      <p className="jf-card-update-help" id={helpId}>A new card will also be used to pay any outstanding invoices.</p>
      {card.error ? <p className="jf-pcn-err" role="alert">{card.error}</p> : null}
    </div>
  );
}
