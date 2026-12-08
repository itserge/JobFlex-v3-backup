"use client";

// SHOW THE CUSTOMER (2026-11-17 — owner: "very useful, and wow"). The design step is the contractor's page; this is
// the same estimate turned round for the homeowner at the kitchen table: Good · Better · Best as three plain cards
// with the whole-job price, what each one means to live with, what comes with it, and "how we sized it" — why the
// number can be believed. Full screen, big type, nothing to edit; a tap on a card puts that unit on the estimate.
// The words are lib/hvac/customerView (pure, tested); nothing here works anything out.

import * as React from "react";
import { CUSTOMER_FOOTNOTE, type CustomerCard } from "@/lib/hvac/customerView";

const money = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Math.round(v));

export function CustomerView({ cards, checked, address, onPick, onClose, cx }: {
  cards: CustomerCard[];
  checked: string[];
  address: string;
  onPick: (itemId: string) => void;
  onClose: () => void;
  cx: (...n: Array<string | false | null | undefined>) => string;
}) {
  // A native <dialog> opened with showModal(): the browser's top layer, above the dashboard's sidebar and top bar
  // (the page's content area is a stacking context of its own, so a fixed layer inside it opened UNDER them), with
  // the focus kept inside and Escape handled — and still in its place in the tree, so the page's tokens reach it.
  const box = React.useRef<HTMLDialogElement>(null);
  // The page hands a new onClose each time it draws (a card chosen redraws it): kept in a ref so the dialog is
  // opened once, and not again under the customer's finger.
  const close = React.useRef(onClose);
  React.useEffect(() => { close.current = onClose; });
  React.useEffect(() => {
    const d = box.current;
    if (!d) return;
    // The button that opened it gets the focus back (the dialog is taken out of the page while open, so the
    // browser's own hand-back has nowhere to land).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) d.showModal();
    // The dashboard scales its whole page with `zoom` (the shell's fluid scale), and zoom rescales a fixed box too:
    // 100vw came out about a tenth narrower than the screen, with the column off-centre. Measured, and made up.
    const fit = () => {
      d.style.width = "100vw";
      d.style.height = "100dvh";
      const r = d.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return;
      const kx = window.innerWidth / r.width;
      const ky = window.innerHeight / r.height;
      if (Math.abs(kx - 1) > 0.005) d.style.width = `${100 * kx}vw`;
      if (Math.abs(ky - 1) > 0.005) d.style.height = `${100 * ky}dvh`;
    };
    fit();
    window.addEventListener("resize", fit);
    // The page behind must not scroll under the customer's finger.
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", fit);
      document.body.style.overflow = was;
      if (d.open) d.close();
      opener?.focus();
    };
  }, []);
  const street = address.split(",")[0]?.trim();
  return (
    <dialog ref={box} className={cx("cv")} aria-label="Your options" data-customer-view onCancel={(e) => { e.preventDefault(); close.current(); }}>
      <div className={cx("cv-in")}>
        <div className={cx("cv-head")}>
          <div>
            {street && <div className={cx("cv-k")}>{street}</div>}
            <h2 className={cx("cv-title")}>{cards.length > 1 ? "Your options" : "Your system"}</h2>
          </div>
          <button type="button" className={cx("btn")} onClick={onClose} data-customer-close>Back to the estimate</button>
        </div>
        <div className={cx("cv-cards")} data-customer-cards>
          {cards.map((c) => (
            <section key={c.itemId} className={cx("cv-card", c.on && "on")} data-customer-card={c.tier} data-on={c.on ? "1" : undefined}>
              <div className={cx("cv-top")}>
                {cards.length > 1 && <span className={cx("cv-tier")}>{c.label}</span>}
                {c.recommended && <span className={cx("cv-rec")} data-customer-recommended>Recommended for this home</span>}
              </div>
              <h3 className={cx("cv-kind")}>{c.kind}</h3>
              <div className={cx("cv-unit")}>{c.unit}{c.size ? ` · ${c.size}` : ""}</div>
              <ul className={cx("cv-points")}>
                {c.points.map((p) => <li key={p}>{p}</li>)}
              </ul>
              {c.includes.length > 0 && (
                <div className={cx("cv-inc")}>
                  <div className={cx("cv-inc-k")}>Comes with</div>
                  <ul>{c.includes.map((x) => <li key={x}>{x}</li>)}</ul>
                </div>
              )}
              <div className={cx("cv-foot")}>
                <div className={cx("cv-price")} data-customer-price>{money(c.price)}</div>
                <div className={cx("cv-price-k")}>the whole job, before tax</div>
                {cards.length > 1 && (c.on
                  ? <div className={cx("cv-on")} role="status">On the estimate</div>
                  : <button type="button" className={cx("btn", "btn-primary")} onClick={() => onPick(c.itemId)} data-customer-choose={c.tier}>Choose {c.label}</button>)}
              </div>
            </section>
          ))}
        </div>
        {checked.length > 0 && (
          <section className={cx("cv-how")} data-customer-how>
            <h3 className={cx("cv-how-t")}>How we sized it</h3>
            <ul>{checked.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
        )}
        <p className={cx("cv-note")}>{CUSTOMER_FOOTNOTE}</p>
      </div>
    </dialog>
  );
}
