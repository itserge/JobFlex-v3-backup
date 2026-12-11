"use client";

// SUPPLIERS OF ONE PART (2026-12-11; HVAC parts, piece 5 — admins only for now, like the workspace). The panel
// under a part's own form, in the Stock page's side sheet: the part's main supplier — the one in the form above,
// as it always was — and the others it can be bought from, each with its own part number and price
// (lib/inventorySuppliers). From here another supplier is added, changed, taken off, or made the main one.
//
// Which part is open comes from the sheet (inventory-shared StockItemContext); the suppliers come from the page.
// Every button that changes something asks first, and what it did stays in the panel's own green or rose line. A
// refusal is said inside the open box, right above its button.

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowUpToLine, Plus, Trash2 } from "lucide-react";
import { makeMainSupplier, removeOtherSupplier, saveOtherSupplier } from "@/actions/inventorySuppliers";
import { StockItemContext } from "@/components/v3/inventory-blueprint/inventory-shared";
import { shortDate } from "@/lib/format";
import { againstMain, partOffers, perUnitWords, priceWords, type PartOffer } from "@/lib/inventorySuppliers";
import type { PartSuppliersData } from "@/lib/inventorySuppliersServer";
import s from "./hvac-part-suppliers.module.css";

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");

/** Words of ours, said as they are. */
class Plain extends Error {}

type Ask = { what: "add" } | { what: "edit" | "main" | "remove"; supplierId: string };
/** A price as it is typed: digits and one point. */
const typed = (v: string) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");

export function HvacPartSuppliers({ data, canWrite }: { data: PartSuppliersData; /** Managers and owners; everyone else reads. */ canWrite: boolean }) {
  const itemId = React.useContext(StockItemContext);
  const router = useRouter();
  const [ask, setAsk] = React.useState<Ask | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [supplierId, setSupplierId] = React.useState("");
  const [sku, setSku] = React.useState("");
  const [cost, setCost] = React.useState("");

  const item = itemId ? data.items[itemId] : undefined;
  if (!itemId || !item) return null;

  const offers = partOffers(item, item.others, data.suppliers);
  const main = offers.find((o) => o.main) ?? null;
  const rest = offers.filter((o) => !o.main);
  const free = data.suppliers.filter((x) => x.id !== item.supplierId && !item.others.some((o) => o.supplierId === x.id));

  const open = (next: Ask, start: { supplierId?: string; sku?: string; cost?: string } = {}) => {
    setSaid(null);
    setSupplierId(start.supplierId ?? "");
    setSku(start.sku ?? "");
    setCost(start.cost ?? "");
    setAsk(next);
  };
  const run = async (fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      const text = await fn();
      setSaid({ ok: true, text });
      setAsk(null);
    } catch (err) {
      setSaid({ ok: false, text: err instanceof Plain ? err.message : "Nothing was changed. Try again." });
    } finally {
      setBusy(false);
      router.refresh();
    }
  };
  const save = (id: string) =>
    run(async () => {
      if (!id) throw new Plain("Choose a supplier.");
      const price = cost.trim() ? Number(cost) : null;
      if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Plain("Type the price as a number, or leave it empty.");
      const res = await saveOtherSupplier({ itemId, supplierId: id, sku, cost: price });
      if (!res.ok) throw new Plain(res.error);
      return `${res.supplierName} ${res.added ? "is added as another supplier of this part" : "is saved"}${res.cost != null ? `: ${perUnitWords(res.cost, item.unit)}` : ""}.`;
    });
  const makeMain = (o: PartOffer) =>
    run(async () => {
      const res = await makeMainSupplier({ itemId, supplierId: o.supplierId });
      if (!res.ok) throw new Plain(res.error);
      return `${res.supplierName} is now the main supplier of this part.${res.was ? ` ${res.was} stays as another supplier.` : ""}${res.lastCost != null ? ` The part’s cost is ${priceWords(res.lastCost)}.` : ""}`;
    });
  const remove = (o: PartOffer) =>
    run(async () => {
      const res = await removeOtherSupplier({ itemId, supplierId: o.supplierId });
      if (!res.ok) throw new Plain(res.error);
      return `${res.supplierName} is taken off this part.`;
    });

  const facts = (o: PartOffer) => [o.sku ? `no. ${o.sku}` : "no part number", o.cost != null ? perUnitWords(o.cost, item.unit) : "price not known", o.costAt ? `price of ${shortDate(o.costAt)}` : null].filter(Boolean).join(" · ");
  const badIn = said && !said.ok && ask ? <div className={cx("ps-said", "ps-bad")} role="alert" data-hvac-ps-said="bad">{said.text}</div> : null;
  const close = (label = "Cancel") => <button type="button" className={cx("ps-btn")} disabled={busy} onClick={() => setAsk(null)}>{label}</button>;
  const fields = (
    <>
      <label className={cx("ps-fld")}>Their part number<input className={cx("ps-in")} value={sku} maxLength={60} placeholder="Optional" onChange={(e) => setSku(e.target.value)} data-hvac-ps-sku /></label>
      <label className={cx("ps-fld")}>{item.unit === "each" || !item.unit ? "Their price for one" : `Their price per ${item.unit}`}<input className={cx("ps-in")} inputMode="decimal" value={cost} placeholder="0.00" onChange={(e) => { setCost(typed(e.target.value)); if (said && !said.ok) setSaid(null); }} data-hvac-ps-cost /></label>
    </>
  );

  return (
    <section className={cx("ps")} aria-label="Suppliers of this part" data-hvac-part-suppliers={itemId}>
      <h3 className={cx("ps-t")}>Suppliers of this part</h3>
      <p className={cx("ps-sub")}>The main supplier is the one in the form above. Add the others you buy this part from, each with its own part number and price. On a job you then choose who to order from.</p>

      {offers.length ? (
        <ul className={cx("ps-list")} data-hvac-ps-list>
          {main ? (
            <li className={cx("ps-row")} data-hvac-ps-row="main">
              <span className={cx("ps-who")}><b>{main.supplierName}<span className={cx("ps-tag")}>Main supplier</span></b><small>{facts(main)}</small></span>
            </li>
          ) : null}
          {rest.map((o) => {
            const vs = againstMain(offers, o);
            return (
              <li key={o.supplierId} className={cx("ps-row")} data-hvac-ps-row={o.supplierId}>
                <span className={cx("ps-who")}>
                  <b>{o.supplierName}{vs && "less" in vs ? <span className={cx("ps-tag", "ps-less")} data-hvac-ps-vs="less">{priceWords(vs.less)} less</span> : vs && "more" in vs ? <span className={cx("ps-tag", "ps-more")} data-hvac-ps-vs="more">{priceWords(vs.more)} more</span> : null}</b>
                  <small>{facts(o)}</small>
                </span>
                {canWrite ? (
                  <span className={cx("ps-acts")}>
                    <button type="button" className={cx("ps-btn")} disabled={busy} onClick={() => open({ what: "main", supplierId: o.supplierId })} data-hvac-ps-main={o.supplierId}><ArrowUpToLine />Make it the main one</button>
                    <button type="button" className={cx("ps-btn")} disabled={busy} onClick={() => open({ what: "edit", supplierId: o.supplierId }, { sku: o.sku ?? "", cost: o.cost != null ? String(o.cost) : "" })} data-hvac-ps-edit={o.supplierId}>Change</button>
                    <button type="button" className={cx("ps-btn")} disabled={busy} onClick={() => open({ what: "remove", supplierId: o.supplierId })} data-hvac-ps-remove={o.supplierId}><Trash2 />Remove</button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={cx("ps-none")} data-hvac-ps-none>This part has no supplier yet. Choose its main supplier in the form above, or add one here.</p>
      )}

      {said && (said.ok || !ask) ? <p className={cx("ps-said", said.ok ? "ps-ok" : "ps-bad")} role="status" aria-live="polite" data-hvac-ps-said={said.ok ? "ok" : "bad"}>{said.text}</p> : null}

      {canWrite && !ask ? (
        <div className={cx("ps-add")}>
          <button type="button" className={cx("ps-btn")} disabled={busy || free.length === 0} onClick={() => open({ what: "add" })} data-hvac-ps-add><Plus />Add another supplier</button>
          {free.length === 0 ? <p className={cx("ps-sub")} data-hvac-ps-nofree>{data.suppliers.length ? "Every supplier you have is already on this part." : "You have no supplier yet."} Add a new one with “Add supplier” on the Stock page.</p> : null}
        </div>
      ) : null}

      {ask?.what === "add" ? (
        <form className={cx("ps-ask")} aria-label="Add another supplier" data-hvac-ps-ask="add" onSubmit={(e) => { e.preventDefault(); void save(supplierId); }}>
          <p><b>Add another supplier of this part.</b> Choose who sells it, and type their own part number and their price. Both can be added later.</p>
          <div className={cx("ps-form")}>
            <label className={cx("ps-fld", "ps-wide")}>Supplier
              <select className={cx("ps-in")} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); if (said && !said.ok) setSaid(null); }} data-hvac-ps-supplier>
                <option value="">Choose a supplier…</option>
                {free.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
            {fields}
          </div>
          {badIn}
          <div className={cx("ps-row-acts")}>
            <button type="submit" className={cx("ps-btn", "ps-primary")} disabled={busy} data-hvac-ps-yes>{busy ? "Working…" : "Add the supplier"}</button>
            {close()}
          </div>
        </form>
      ) : null}

      {rest.filter((o) => ask && ask.what !== "add" && ask.supplierId === o.supplierId).map((o) => (
        ask?.what === "edit" ? (
          <form key={o.supplierId} className={cx("ps-ask")} aria-label={`Change ${o.supplierName}`} data-hvac-ps-ask="edit" onSubmit={(e) => { e.preventDefault(); void save(o.supplierId); }}>
            <p><b>{o.supplierName}: their part number and their price.</b> A changed price is dated today.</p>
            <div className={cx("ps-form")}>{fields}</div>
            {badIn}
            <div className={cx("ps-row-acts")}>
              <button type="submit" className={cx("ps-btn", "ps-primary")} disabled={busy} data-hvac-ps-yes>{busy ? "Working…" : "Save"}</button>
              {close()}
            </div>
          </form>
        ) : ask?.what === "main" ? (
          <div key={o.supplierId} className={cx("ps-ask")} role="group" aria-label={`Make ${o.supplierName} the main supplier`} data-hvac-ps-ask="main">
            <p><b>Make {o.supplierName} the main supplier of this part?</b> New orders for it go to {o.supplierName}{o.cost != null ? `, and the part’s cost becomes ${priceWords(o.cost)}` : ""}. {main ? `${main.supplierName} stays as another supplier. ` : ""}The count on your shelf and the part’s history do not change.</p>
            {badIn}
            <div className={cx("ps-row-acts")}>
              <button type="button" className={cx("ps-btn", "ps-primary")} disabled={busy} onClick={() => void makeMain(o)} data-hvac-ps-yes>{busy ? "Working…" : "Yes, make it the main one"}</button>
              {close("Not now")}
            </div>
          </div>
        ) : (
          <div key={o.supplierId} className={cx("ps-ask")} role="group" aria-label={`Remove ${o.supplierName}`} data-hvac-ps-ask="remove">
            <p><b>Take {o.supplierName} off this part?</b> Its part number and price for this part are forgotten. The supplier itself stays in your list.</p>
            {badIn}
            <div className={cx("ps-row-acts")}>
              <button type="button" className={cx("ps-btn", "ps-primary")} disabled={busy} onClick={() => void remove(o)} data-hvac-ps-yes>{busy ? "Working…" : "Yes, take it off"}</button>
              {close("Not now")}
            </div>
          </div>
        )
      ))}
    </section>
  );
}
