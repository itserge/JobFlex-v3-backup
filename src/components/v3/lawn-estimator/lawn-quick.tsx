"use client";
// (2026-11-20: three more rows — gravel to put down, paving to pressure wash, a roof to wash or treat.)
// THE QUICK ESTIMATE'S YARD (lawn estimator, 2026-11-17 — owner: "instead of looking into the address, for example, if
// the person knows exactly … just add like a manual simple estimate. Make it smart"). No map: three rows — grass to
// mow, bark and beds, ground to clear — each with sizes to tap (a small yard, a medium one, half an acre …) and a box
// for the exact square feet. The address is not needed; typed (with the address finder's suggestions), it sets the
// season, the sales tax, the city's prices and the yard's place on the route. The prices beside it are the same
// panel as the map's.
import * as React from "react";
import { MapPinned } from "lucide-react";
import s from "./lawn.module.css";
import { SHAPE_STYLE } from "./shape-style";
import { attachPlacesSuggest } from "@/components/v3/blueprint-shell/places-suggest";
import { QUICK_SIZES } from "@/lib/lawn/job";
import type { Words } from "./words";

/** The yard typed in: where it is (for the season, the tax, the city's prices, the route) and its three numbers. */
export type Manual = { address: string; state: string | null; factor: number; placeName: string; own: boolean; at: { lat: number; lng: number } | null; lawn: number; bed: number; clear: number; /** Absent on a quick estimate kept before 2026-11-20. */ gravel?: number; wash?: number; roof?: number };

const ROWS = [
  { k: "lawn", kind: "lawn" },
  { k: "bed", kind: "bed" },
  { k: "clear", kind: "clear" },
  { k: "gravel", kind: "gravel" },
  { k: "wash", kind: "wash" },
  { k: "roof", kind: "roof" },
] as const;

export function QuickYard({ manual, w, onChange, onAddress, onMap }: { manual: Manual; w: Words; onChange: (m: Manual) => void; onAddress: (text: string) => void; onMap: () => void }) {
  const addr = React.useRef<HTMLInputElement>(null);
  const tell = React.useRef(onAddress);
  React.useEffect(() => {
    tell.current = onAddress;
  });
  React.useEffect(() => {
    if (!addr.current) return;
    return attachPlacesSuggest(addr.current, { onPick: (place) => !place.typed && tell.current(place.formatted) });
  }, []);
  return (
    <section className={s.card} data-lawn-quick-yard>
      <div className={s.head}>
        <div>
          <div className={s.cardTitle}>{w.quickYard}</div>
          <p className={s.cardSub}>{w.quickTyped}</p>
        </div>
      </div>
      <div className={s.body} style={{ gap: 14 }}>
        {ROWS.map(({ k, kind }) => (
          <div key={k} className={s.quickRow} data-lawn-quick-row={k}>
            {k === "gravel" ? <span className={`${s.lbl} ${s.quickMore}`}>{w.quickMore}</span> : null}
            <span className={s.quickName}>
              <i style={{ background: SHAPE_STYLE[kind].fill }} />
              {w.quickRow[k]}
            </span>
            <div className={s.quickChips} role="group" aria-label={w.quickRow[k]}>
              {QUICK_SIZES[k].map((size, i) => (
                <button key={size} type="button" className={`${s.quickChip} ${(manual[k] ?? 0) === size ? s.quickChipOn : ""}`} onClick={() => onChange({ ...manual, [k]: size })} aria-pressed={(manual[k] ?? 0) === size} data-lawn-quick-size={`${k}:${size}`}>
                  <b>{w.quickSize[k][i]}</b>
                  <span>{size ? `${size.toLocaleString("en-US")} ${w.sqft}` : "—"}</span>
                </button>
              ))}
            </div>
            <label className={s.quickBox}>
              <input
                className={s.in}
                inputMode="numeric"
                value={manual[k] ? String(manual[k]) : ""}
                placeholder="0"
                onChange={(e) => onChange({ ...manual, [k]: Math.max(0, Math.min(2_000_000, Math.round(Number(e.target.value.replace(/[^0-9]/g, "")) || 0))) })}
                aria-label={`${w.quickRow[k]}, ${w.sqft}`}
                data-lawn-quick-input={k}
              />
              <span className={s.mono}>{w.sqft}</span>
            </label>
          </div>
        ))}
        <label className={s.field}>
          <span className={s.lbl}>
            {w.quickAddr} · <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 600 }}>{w.quickAddrHint}</span>
          </span>
          <input ref={addr} className={s.in} defaultValue={manual.address} placeholder={w.addressHint} autoComplete="off" onBlur={(e) => onAddress(e.target.value)} data-lawn-quick-address />
        </label>
        <button type="button" className={s.link} onClick={onMap} data-lawn-quick-to-map>
          <MapPinned size={13} aria-hidden="true" style={{ verticalAlign: -2, marginRight: 4 }} />
          {w.toMap}
        </button>
      </div>
    </section>
  );
}
