"use client";

// THE TRUCKS TAB (2026-12-11; HVAC parts, piece 3 — admins only for now, like the workspace). It stands on the
// HVAC Stock page beside Stock · Orders · Jobs & proposals · Suppliers · Activity.
//
// A truck carries its own parts. Here the owner names the trucks, loads them from the shop's shelf, brings parts
// back, and sets what a truck already carries. The shop's shelf is the stock list's own count, as it always was;
// a truck is a second count beside it (lib/inventoryTrucks). A job takes its parts from a truck on its own page
// (the job file's Parts card).
//
// Every button that changes something asks first in the blue-tinted box, and what it did stays in the card's own
// green or rose line. Loading and counting keep their box open: a truck is filled one part after another.

import * as React from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, PackagePlus, Pencil, Plus, Trash2, Truck as TruckIcon, Undo2 } from "lucide-react";
import { countTruckStock, moveTruckStock, removeTruck, saveTruck } from "@/actions/inventoryTrucks";
import { amountWords as amount, truckWords, type Truck, type TruckBoard, type TruckPart } from "@/lib/inventoryTrucks";
import s from "./hvac-home.module.css";

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}

/** Words of ours, said as they are. */
class Plain extends Error {}

type Ask =
  | { what: "add" }
  | { what: "rename" | "remove" | "load" | "count"; truck: string }
  | { what: "back" | "recount"; truck: string; itemId: string };

const TOP = "top";
/** A number as it is typed: digits and one point. */
const typed = (v: string) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");

export function HvacTrucks({ board, canWrite }: { board: TruckBoard; /** Managers and owners; everyone else reads. */ canWrite: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = React.useState<Ask | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<{ where: string; ok: boolean; text: string } | null>(null);
  const [name, setName] = React.useState("");
  const [itemId, setItemId] = React.useState("");
  const [qty, setQty] = React.useState("");

  const open = (next: Ask, start: { name?: string; itemId?: string; qty?: string } = {}) => {
    setSaid(null);
    setName(start.name ?? "");
    setItemId(start.itemId ?? "");
    setQty(start.qty ?? "");
    setAsk(next);
  };
  /** `where` is the card that says what was done; a refusal is said at `whereBad` — the card whose box is open. */
  const run = async (where: string, fn: () => Promise<string>, keepOpen = false, whereBad = where) => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      const text = await fn();
      setSaid({ where, ok: true, text });
      if (keepOpen) { setItemId(""); setQty(""); } else setAsk(null);
    } catch (err) {
      setSaid({ where: whereBad, ok: false, text: err instanceof Plain ? err.message : "Nothing was changed. Try again." });
    } finally {
      setBusy(false);
      router.refresh();
    }
  };

  const addTruck = () =>
    run(TOP, async () => {
      const res = await saveTruck({ trade: "hvac", name });
      if (!res.ok) throw new Plain(res.error);
      return `“${res.name}” is added. Load it from the shop, or count what it already carries.`;
    });
  const renameTruck = (t: Truck) =>
    run(t.id, async () => {
      const res = await saveTruck({ trade: "hvac", id: t.id, name });
      if (!res.ok) throw new Plain(res.error);
      return `The truck is now “${res.name}”.`;
    });
  const takeTruckOff = (t: Truck) =>
    run(TOP, async () => {
      const res = await removeTruck(t.id);
      if (!res.ok) throw new Plain(res.error);
      return `“${t.name}” is removed.`;
    }, false, t.id);
  const move = (t: Truck, to: "truck" | "shop", id: string, keepOpen: boolean) =>
    run(t.id, async () => {
      const it = board.items.find((i) => i.id === id);
      if (!it) throw new Plain("Choose a part.");
      const n = Number(qty);
      if (!qty.trim() || !Number.isFinite(n) || n <= 0) throw new Plain("Type how many to move.");
      const res = await moveTruckStock({ locationId: t.id, itemId: id, quantity: n, to });
      if (!res.ok) throw new Plain(res.error);
      return to === "truck"
        ? `${amount(res.moved, it.unit)} × ${it.name} loaded on ${t.name}. ${amount(res.inShop, it.unit)} left in the shop.`
        : `${amount(res.moved, it.unit)} × ${it.name} back in the shop. ${amount(res.onTruck, it.unit)} left on ${t.name}.`;
    }, keepOpen);
  const count = (t: Truck, id: string, keepOpen: boolean) =>
    run(t.id, async () => {
      const it = board.items.find((i) => i.id === id);
      if (!it) throw new Plain("Choose a part.");
      const n = Number(qty);
      if (!qty.trim() || !Number.isFinite(n) || n < 0) throw new Plain("Type how many are on the truck now.");
      const res = await countTruckStock({ locationId: t.id, itemId: id, onTruck: n });
      if (!res.ok) throw new Plain(res.error);
      return res.onTruck === res.was ? `${t.name} already had ${amount(res.onTruck, it.unit)} × ${it.name}. Nothing changed.` : `${t.name} now carries ${amount(res.onTruck, it.unit)} × ${it.name} (was ${res.was}). The shop’s shelf is not changed.`;
    }, keepOpen);

  const inShop = board.items.filter((i) => i.inShop > 0);
  // What a button did is said on its card. A refusal while a box is open is said inside that box, right above its
  // button: on a phone the card's own line would be out of sight above it.
  const boxOpen = (where: string) => !!ask && (where === TOP ? ask.what === "add" : "truck" in ask && ask.truck === where);
  const sayAt = (where: string) =>
    said && said.where === where && (said.ok || !boxOpen(where)) ? <p className={cx("said", said.ok ? "said-ok" : "said-bad")} role="status" aria-live="polite" data-hvac-truck-said={said.ok ? "ok" : "bad"}>{said.text}</p> : null;
  const badIn = (where: string) =>
    said && !said.ok && said.where === where ? <div className={cx("said", "said-bad")} role="alert" data-hvac-truck-said="bad">{said.text}</div> : null;
  const closeBtn = (label = "Cancel") => <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => setAsk(null)}>{label}</button>;

  const partRow = (t: Truck, p: TruckPart) => (
    <li key={p.itemId} className={cx("line", "tk-part")} data-hvac-truck-part={p.itemId}>
      <span className={cx("line-n")}>{p.name}<small> · {amount(p.inShop, p.unit)} in the shop</small></span>
      <span className={cx("tk-part-r")}>
        <span className={cx("chip", "chip-go", "pt-chip")} data-hvac-truck-on>{amount(p.onTruck, p.unit)} on the truck</span>
        {canWrite ? (
          <>
            <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "back", truck: t.id, itemId: p.itemId }, { qty: String(p.onTruck) })} data-hvac-truck-back={p.itemId}><Undo2 />Back to the shop</button>
            <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "recount", truck: t.id, itemId: p.itemId }, { qty: String(p.onTruck) })} data-hvac-truck-recount={p.itemId}><ClipboardList />Count</button>
          </>
        ) : null}
      </span>
    </li>
  );

  return (
    <div className={cx("tk")} data-hvac-trucks={board.trucks.length}>
      <div className={cx("tk-top")}>
        <div>
          <h2 className={cx("tk-h")}>Trucks</h2>
          <p className={cx("card-sub")}>What rides in each truck, beside the shop’s shelf. A job can take its parts from a truck on its own page.</p>
        </div>
        {canWrite && board.trucks.length > 0 ? <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} onClick={() => open({ what: "add" })} data-hvac-truck-add><Plus />Add a truck</button> : null}
      </div>

      {sayAt(TOP)}

      {board.trucks.length === 0 && ask?.what !== "add" ? (
        <div className={cx("empty")} data-hvac-trucks-none>
          <span className={cx("empty-ic")} aria-hidden="true"><TruckIcon /></span>
          <b>No truck yet</b>
          <span>Add your trucks. Then you see what is in the shop and what rides in each truck.</span>
          {canWrite ? <div className={cx("now-acts", "tk-center")}><button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} onClick={() => open({ what: "add" })} data-hvac-truck-add><Plus />Add a truck</button></div> : null}
        </div>
      ) : null}

      {ask?.what === "add" ? (
        <form className={cx("ask", "tk-ask-top")} aria-label="Add a truck" data-hvac-truck-ask="add" onSubmit={(e) => { e.preventDefault(); void addTruck(); }}>
          <p><b>Add a truck.</b> Give it the name your crew uses: “Truck 1”, “Mike’s van”.</p>
          <div className={cx("pay-form")}>
            <label className={cx("fld", "fld-wide")}><span>Truck’s name</span><input className={cx("cust-in")} value={name} maxLength={40} autoFocus placeholder="Truck 1" onChange={(e) => setName(e.target.value)} data-hvac-truck-name-in /></label>
          </div>
          {badIn(TOP)}
          <div className={cx("now-acts")}>
            <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Add the truck"}</button>
            {closeBtn()}
          </div>
        </form>
      ) : null}

      {board.trucks.map((t) => {
        const mine = ask && "truck" in ask && ask.truck === t.id ? ask : null;
        const part = mine && "itemId" in mine ? t.parts.find((p) => p.itemId === mine.itemId) : undefined;
        return (
          <section key={t.id} className={cx("card", "tk-card")} aria-label={t.name} data-hvac-truck={t.id}>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", t.parts.length ? "tone-blue" : "tone-slate")} aria-hidden="true"><TruckIcon /></span>
                <div className={cx("card-title")} data-hvac-truck-name>{t.name}</div>
                <div className={cx("card-sub")} data-hvac-truck-words>{truckWords(t.parts)}</div>
              </div>
              {canWrite ? (
                <div className={cx("tk-acts")}>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "load", truck: t.id })} data-hvac-truck-load><PackagePlus />Load from the shop</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "count", truck: t.id })} data-hvac-truck-count><ClipboardList />Count a part</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "rename", truck: t.id }, { name: t.name })} data-hvac-truck-rename><Pencil />Rename</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={busy} onClick={() => open({ what: "remove", truck: t.id })} data-hvac-truck-remove><Trash2 />Remove</button>
                </div>
              ) : null}
            </div>

            {t.parts.length ? (
              <ul className={cx("lines")} data-hvac-truck-parts>{t.parts.map((p) => partRow(t, p))}</ul>
            ) : (
              <p className={cx("card-sub", "tk-none")}>Nothing rides on it yet. Load it from the shop, or count what it already carries.</p>
            )}

            {sayAt(t.id)}

            {mine?.what === "load" ? (
              <form className={cx("ask")} aria-label={`Load ${t.name} from the shop`} data-hvac-truck-ask="load" onSubmit={(e) => { e.preventDefault(); void move(t, "truck", itemId, true); }}>
                {inShop.length ? (
                  <>
                    <p><b>Load {t.name} from the shop.</b> Choose the part and type how many. They leave the shop’s shelf and ride on the truck. You can load one part after another.</p>
                    <div className={cx("pay-form", "tk-form")}>
                      <label className={cx("fld")}><span>Part</span>
                        <select className={cx("cust-in")} value={itemId} onChange={(e) => { setItemId(e.target.value); if (said && !said.ok) setSaid(null); }} data-hvac-truck-item>
                          <option value="">Choose a part…</option>
                          {inShop.map((i) => <option key={i.id} value={i.id}>{i.name} · {amount(i.inShop, i.unit)} in the shop</option>)}
                        </select>
                      </label>
                      <label className={cx("fld")}><span>How many</span><input className={cx("cust-in")} inputMode="decimal" placeholder="0" value={qty} onChange={(e) => { setQty(typed(e.target.value)); if (said && !said.ok) setSaid(null); }} data-hvac-truck-qty /></label>
                    </div>
                    {badIn(t.id)}
                    <div className={cx("now-acts")}>
                      <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Load the truck"}</button>
                      {closeBtn("Done")}
                    </div>
                  </>
                ) : (
                  <>
                    <p><b>The shop’s shelf is empty.</b> There is nothing to load from it. If this truck already carries parts, use “Count a part”.</p>
                    <div className={cx("now-acts")}>{closeBtn("Close")}</div>
                  </>
                )}
              </form>
            ) : null}

            {mine?.what === "count" ? (
              <form className={cx("ask")} aria-label={`Count a part on ${t.name}`} data-hvac-truck-ask="count" onSubmit={(e) => { e.preventDefault(); void count(t, itemId, true); }}>
                {board.items.length ? (
                  <>
                    <p><b>What does {t.name} carry?</b> Choose the part and type how many are on the truck now. This sets the truck’s count. The shop’s shelf is not changed.</p>
                    <div className={cx("pay-form", "tk-form")}>
                      <label className={cx("fld")}><span>Part</span>
                        <select className={cx("cust-in")} value={itemId} onChange={(e) => { setItemId(e.target.value); if (said && !said.ok) setSaid(null); }} data-hvac-truck-item>
                          <option value="">Choose a part…</option>
                          {board.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                        </select>
                      </label>
                      <label className={cx("fld")}><span>On the truck now</span><input className={cx("cust-in")} inputMode="decimal" placeholder="0" value={qty} onChange={(e) => { setQty(typed(e.target.value)); if (said && !said.ok) setSaid(null); }} data-hvac-truck-qty /></label>
                    </div>
                    {badIn(t.id)}
                    <div className={cx("now-acts")}>
                      <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Save the count"}</button>
                      {closeBtn("Done")}
                    </div>
                  </>
                ) : (
                  <>
                    <p><b>Your stock list is empty.</b> Add your parts on the Stock tab first. Then you can say what each truck carries.</p>
                    <div className={cx("now-acts")}>{closeBtn("Close")}</div>
                  </>
                )}
              </form>
            ) : null}

            {mine?.what === "back" && part ? (
              <form className={cx("ask")} aria-label={`Bring ${part.name} back to the shop`} data-hvac-truck-ask="back" onSubmit={(e) => { e.preventDefault(); void move(t, "shop", part.itemId, false); }}>
                <p><b>Bring {part.name} back to the shop?</b> {amount(part.onTruck, part.unit)} ride on {t.name}. Type how many go back on the shop’s shelf.</p>
                <div className={cx("pay-form", "tk-form")}>
                  <label className={cx("fld")}><span>How many</span><input className={cx("cust-in")} inputMode="decimal" value={qty} onChange={(e) => { setQty(typed(e.target.value)); if (said && !said.ok) setSaid(null); }} data-hvac-truck-qty /></label>
                </div>
                {badIn(t.id)}
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Back to the shop"}</button>
                  {closeBtn()}
                </div>
              </form>
            ) : null}

            {mine?.what === "recount" && part ? (
              <form className={cx("ask")} aria-label={`Count ${part.name} on ${t.name}`} data-hvac-truck-ask="recount" onSubmit={(e) => { e.preventDefault(); void count(t, part.itemId, false); }}>
                <p><b>How many {part.name} are on {t.name} now?</b> This sets the truck’s count. The shop’s shelf is not changed.</p>
                <div className={cx("pay-form", "tk-form")}>
                  <label className={cx("fld")}><span>On the truck now</span><input className={cx("cust-in")} inputMode="decimal" value={qty} onChange={(e) => { setQty(typed(e.target.value)); if (said && !said.ok) setSaid(null); }} data-hvac-truck-qty /></label>
                </div>
                {badIn(t.id)}
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Save the count"}</button>
                  {closeBtn()}
                </div>
              </form>
            ) : null}

            {mine?.what === "rename" ? (
              <form className={cx("ask")} aria-label={`Rename ${t.name}`} data-hvac-truck-ask="rename" onSubmit={(e) => { e.preventDefault(); void renameTruck(t); }}>
                <p><b>Rename this truck.</b> Its parts and its history stay with it.</p>
                <div className={cx("pay-form")}>
                  <label className={cx("fld", "fld-wide")}><span>Truck’s name</span><input className={cx("cust-in")} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-hvac-truck-name-in /></label>
                </div>
                {badIn(t.id)}
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} data-hvac-truck-yes>{busy ? "Working…" : "Save the name"}</button>
                  {closeBtn()}
                </div>
              </form>
            ) : null}

            {mine?.what === "remove" ? (
              <div className={cx("ask")} role="group" aria-label={`Remove ${t.name}`} data-hvac-truck-ask="remove">
                {t.parts.length ? (
                  <>
                    <p><b>{t.name} still carries parts.</b> Bring them back to the shop first (or count them at 0). Then the truck can be removed, and nothing is lost with it.</p>
                    <div className={cx("now-acts")}>{closeBtn("Close")}</div>
                  </>
                ) : (
                  <>
                    <p><b>Remove {t.name}?</b> It leaves this list. What it did stays in the stock history.</p>
                    {badIn(t.id)}
                    <div className={cx("now-acts")}>
                      <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={busy} onClick={() => void takeTruckOff(t)} data-hvac-truck-yes>{busy ? "Working…" : "Yes, remove it"}</button>
                      {closeBtn("Not now")}
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
