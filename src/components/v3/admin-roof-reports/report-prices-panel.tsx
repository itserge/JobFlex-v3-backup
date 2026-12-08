"use client";

// THE INSTANT ROOF REPORT'S PRICES on Admin → Instant roof reports (owner, 2026-11-20: "where we can adjust the
// pricing at any time"). Three prices, and for the two packs whether they are on sale. Beside each: what one report
// costs the buyer in that pack, what it saves against single reports, and what JobFlex keeps of a report after the
// roof's cost and the card's fee — so a price is never set blind. The rules are checked as it is typed and again on
// the server (lib/roofReportShop/shared priceProblems). Drawn with the Base + Tools price panel's own styles.
import { useMemo, useState } from "react";
import { saveRoofReportPrices } from "@/actions/adminRoofReports";
import {
  BUNDLE_IDS, REPORT_PACKS, REPORT_SHOP_PATH, ROOF_COST_CENTS, allPacksFor, centsEach, centsFromText, dollars, keptPerReport, packSaves, packsFor, priceProblems,
  type ReportPack, type ReportPriceSetting,
} from "@/lib/roofReportShop/shared";
import s from "@/components/v3/admin-plans/tool-prices.module.css";
import own from "./admin-roof-reports.module.css";

const plain = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

export function ReportPricesPanel({ initial }: { initial: ReportPriceSetting }) {
  const [setting, setSetting] = useState(initial);
  const [values, setValues] = useState<Record<ReportPack["id"], string>>(() => ({ one: plain(initial.cents.one), five: plain(initial.cents.five), twenty: plain(initial.cents.twenty) }));
  const [off, setOff] = useState<Array<ReportPack["id"]>>(initial.off);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const { draft, bad } = useMemo(() => {
    const cents = { ...setting.cents };
    const wrong: string[] = [];
    for (const p of REPORT_PACKS) {
      const c = centsFromText(values[p.id] ?? "");
      if (c === null) wrong.push(`${p.name}: type a price like 9.99.`);
      else cents[p.id] = c;
    }
    return { draft: { cents, off }, bad: wrong };
  }, [values, off, setting.cents]);
  const live = bad.length ? bad : priceProblems(draft);
  const rows = allPacksFor(draft);
  const onSale = packsFor(draft);
  const changed = (id: ReportPack["id"]) => centsFromText(values[id] ?? "") !== setting.cents[id] || off.includes(id) !== setting.off.includes(id);
  const dirty = REPORT_PACKS.some((p) => changed(p.id));

  const save = async () => {
    if (busy || live.length) return;
    setBusy(true);
    setProblems([]);
    setSaved(false);
    try {
      const res = await saveRoofReportPrices(draft);
      if (res.ok) {
        setSetting(res.setting);
        setValues({ one: plain(res.setting.cents.one), five: plain(res.setting.cents.five), twenty: plain(res.setting.cents.twenty) });
        setOff(res.setting.off);
        setSaved(true);
      } else setProblems(res.problems);
    } catch {
      setProblems(["The prices could not be saved. Try again."]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${s.panel} rv`} aria-label="Instant roof report prices" data-report-prices>
      <div className={s.head}>
        <div>
          <div className={s.kicker}>Instant roof report · sold on {REPORT_SHOP_PATH}</div>
          <h2 className={s.title}>Prices</h2>
        </div>
        <span className={s.note} data-report-prices-saved>
          {setting.source === "admin" ? `Saved${setting.at ? ` ${when(setting.at)}` : ""}${setting.by ? ` by ${setting.by}` : ""}.` : "The starting prices; nothing changed here yet."}
        </span>
      </div>
      <p className={s.note} id="rp-note">
        Change a price and press Save. Within about ten seconds every page shows it (the buy page, the landing page, Pricing, Build your plan) and Stripe charges it. Reports already bought are not touched. A changed line is outlined in blue.
      </p>
      <div className={own.priceRows}>
        {rows.map((p) => {
          const id = `rp-${p.id}`;
          const typed = centsFromText(values[p.id] ?? "");
          const bundle = BUNDLE_IDS.includes(p.id);
          const kept = typed === null ? null : keptPerReport(p);
          return (
            <div className={own.priceRow} key={p.id} data-report-price-row={p.id} data-off={!p.on}>
              <label htmlFor={id} className={own.priceName}>
                {p.name}
                <small>{p.reports === 1 ? "1 report" : `${p.reports} reports`}</small>
              </label>
              <div className={s.money} data-changed={changed(p.id)}>
                <span>$</span>
                <input
                  id={id}
                  inputMode="decimal"
                  value={values[p.id] ?? ""}
                  onChange={(e) => {
                    setSaved(false);
                    setValues((v) => ({ ...v, [p.id]: e.target.value }));
                  }}
                  aria-describedby="rp-note"
                  data-report-price={p.id}
                />
              </div>
              <span className={own.priceFacts}>
                {typed === null ? (
                  "—"
                ) : (
                  <>
                    <b>{p.reports === 1 ? "one report" : `${dollars(centsEach(p))} a report`}</b>
                    {p.reports > 1 && p.on ? ` · saves the buyer ${packSaves(p, onSale)}%` : ""}
                    {kept !== null ? ` · you keep about ${dollars(Math.max(0, kept))} a report` : ""}
                  </>
                )}
              </span>
              {bundle ? (
                <label className={own.onSale}>
                  <input
                    type="checkbox"
                    checked={p.on}
                    onChange={(e) => {
                      setSaved(false);
                      setOff((list) => (e.target.checked ? list.filter((x) => x !== p.id) : [...list.filter((x) => x !== p.id), p.id]));
                    }}
                    data-report-on-sale={p.id}
                  />
                  On sale
                </label>
              ) : (
                <span className={own.onSaleAlways}>Always on sale</span>
              )}
            </div>
          );
        })}
      </div>
      <p className={s.note}>
        “You keep” is the price of one report less the roof (about {dollars(ROOF_COST_CENTS)} to measure) and the card&apos;s fee. A pack must cost less a report than a single report, and no report may sell under cost; the form says so before it saves.
      </p>
      {(problems.length > 0 || live.length > 0) && (
        <p className={s.err} role="alert" data-report-prices-problem>
          {(problems.length ? problems : live).join(" ")}
        </p>
      )}
      <div className={s.foot}>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || live.length > 0 || !dirty} data-report-prices-save>
          {busy ? "Saving…" : "Save prices"}
        </button>
        {saved && (
          <p className={s.ok} data-report-prices-ok>
            Saved. The pages show the new prices within about ten seconds.
          </p>
        )}
      </div>
    </section>
  );
}
