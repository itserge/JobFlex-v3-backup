"use client";

// THE TARIFFS, AS CARDS (owner, 2026-11-19: "With tariffs per bundle") — the three packs of lib/roofReportShop/shared
// as one radio group: the public page's "Buy" and a buyer's own "Add a pack" draw the same cards. Every number on a
// card is worked out from the tariff itself (the price of each report, what the pack saves) — nothing is typed here.

import { REPORT_PACKS, centsEach, dollars, packSaves, type ReportPack } from "@/lib/roofReportShop/shared";
import s from "./roof-report-shop.module.css";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

export function PackPicker({ value, onChange, disabled = false, label = "Pick a pack" }: { value: ReportPack["id"]; onChange: (id: ReportPack["id"]) => void; disabled?: boolean; label?: string }) {
  return (
    <div className={s.packs} role="radiogroup" aria-label={label}>
      {REPORT_PACKS.map((p) => {
        const on = p.id === value;
        const saves = packSaves(p);
        return (
          <button key={p.id} type="button" role="radio" aria-checked={on} disabled={disabled} className={cx(s.pack, on && s.packOn)} onClick={() => onChange(p.id)} data-report-pack={p.id}>
            {p.id === "five" ? <span className={s.packTag}>Most picked</span> : null}
            <span className={s.packHead}>
              <span className={s.radio} aria-hidden />
              <span className={s.packName}>{p.name}</span>
            </span>
            <span className={s.packPrice}>{dollars(p.cents)}</span>
            <span className={s.packEach}>{p.reports === 1 ? "one report" : `${dollars(centsEach(p))} a report`}</span>
            <span className={s.packFoot}>
              <span>{p.blurb}</span>
              {saves > 0 ? <b>{`Save ${saves}%`}</b> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
