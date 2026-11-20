"use client";

// THE TARIFFS, AS CARDS (owner, 2026-11-19: "With tariffs per bundle") — the packs ON SALE NOW, handed in by the
// server at the prices set in Admin → Instant roof reports (lib/roofReportShop/prices), as one radio group: the public
// page's "Buy" and a buyer's own "Add a pack" draw the same cards. Every number on a card is worked out from the
// packs themselves (the price of each report, what the pack saves) — nothing is typed here.

import { centsEach, packSaves, type ReportPack } from "@/lib/roofReportShop/shared";
import { Price } from "@/components/price/price";
import s from "./roof-report-shop.module.css";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

/** The pack a picker opens on: the pack of five when it is on sale, else the first one. */
export const firstPick = (packs: readonly ReportPack[]): ReportPack["id"] => (packs.find((p) => p.id === "five") ?? packs[0])?.id ?? "one";

export function PackPicker({ packs, value, onChange, disabled = false, label = "Pick a pack" }: { packs: readonly ReportPack[]; value: ReportPack["id"]; onChange: (id: ReportPack["id"]) => void; disabled?: boolean; label?: string }) {
  return (
    <div className={s.packs} role="radiogroup" aria-label={label} data-count={packs.length}>
      {packs.map((p) => {
        const on = p.id === value;
        const saves = packSaves(p, packs);
        return (
          <button key={p.id} type="button" role="radio" aria-checked={on} disabled={disabled} className={cx(s.pack, on && s.packOn)} onClick={() => onChange(p.id)} data-report-pack={p.id}>
            {p.id === "five" && packs.length > 2 ? <span className={s.packTag}>Most picked</span> : null}
            <span className={s.packHead}>
              <span className={s.radio} aria-hidden />
              <span className={s.packName}>{p.name}</span>
            </span>
            <span className={s.packPrice}>
              <Price cents={p.cents} />
            </span>
            <span className={s.packEach}>
              {p.reports === 1 ? (
                "one report"
              ) : (
                <>
                  <Price cents={centsEach(p)} /> a report
                </>
              )}
            </span>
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
