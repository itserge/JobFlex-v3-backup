"use client";

// THE QUICK REPAIR (2026-12-10; the HVAC workspace, part 1 — admins only for now).
//
// A service call priced on one screen, the way the owner's design starts a repair: who and where, the unit, the
// tasks, the price. It is the estimator's own "Service / repair" job asked in one place (lib/hvac/quickRepair —
// the same service menu, rate card, engine and ledger), so the money is the estimator's to the cent. "Make the
// job" saves the estimate and makes the proposal with the estimator's own actions, then opens the job file.
// The unit comes from the customer's equipment on file; a unit typed here is put on their file. A service plan's
// promises are kept: a waived diagnostic is $0 on the bill, and the member's percent is said before the proposal
// applies it.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Calculator, Check, Plus, Receipt, ShieldCheck, User, Wrench } from "lucide-react";
import { toast } from "@/components/ui/Toast";
import { EQUIPMENT_KINDS, equipmentLabel } from "@/lib/equipment";
import { resolveStateCode, stateFromAddress } from "@/lib/pricing/salesTax";
import { DEFAULT_RATE_CARD, type HvacRateCard } from "@/lib/hvac/ledger";
import type { CatalogItem } from "@/lib/hvac/types";
import { unitLine } from "@/lib/hvac/jobFile";
import { priceRepair, repairMenu, repairModel, type RepairUnit } from "@/lib/hvac/quickRepair";
import type { RepairStart } from "@/lib/hvac/quickRepairServer";
import { convertHvacEstimateToProposal, getHvacRateCard, listHvacCatalog, saveHvacEstimate } from "@/actions/hvacEstimator";
import { saveClientEquipment } from "@/actions/equipment";
import s from "./hvac-home.module.css";

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}
const money2 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = (n: number) => (Math.abs(n - Math.round(n)) < 0.005 ? `$${Math.round(n).toLocaleString("en-US")}` : money2(n));

type NewUnit = { kind: string; brand: string; model: string; serial: string; yearMade: string };
const NO_UNIT: NewUnit = { kind: "split-ac-furnace", brand: "", model: "", serial: "", yearMade: "" };

export function HvacQuickRepair({ start }: { start: RepairStart }) {
  const router = useRouter();
  const { client, units, plan } = start;
  const [address, setAddress] = React.useState(client?.address ?? "");
  // The unit: one on file, one typed here, or none yet.
  const [unitSel, setUnitSel] = React.useState<string>(units[0]?.id ?? "none");
  const [typed, setTyped] = React.useState<NewUnit>(NO_UNIT);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [lbs, setLbs] = React.useState("");
  const [q, setQ] = React.useState("");
  const [group, setGroup] = React.useState<string>("all");
  const [prices, setPrices] = React.useState<{ card: HvacRateCard; catalog: CatalogItem[] } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<string | null>(null);

  // The shop's own prices: the rate card (with its service menu) and the catalog, as the estimator loads them.
  React.useEffect(() => {
    let alive = true;
    void Promise.all([getHvacRateCard().catch(() => ({ card: DEFAULT_RATE_CARD, own: false })), listHvacCatalog().catch(() => ({ items: [] as CatalogItem[] }))]).then(([c, k]) => {
      if (alive) setPrices({ card: c.card, catalog: k.items });
    });
    return () => { alive = false; };
  }, []);

  const state = React.useMemo(() => stateFromAddress(address) ?? resolveStateCode(client?.state ?? null), [address, client?.state]);
  const year = Number(typed.yearMade);
  const unit: RepairUnit | null = React.useMemo(() => {
    if (unitSel === "none") return null;
    if (unitSel === "new") return { kind: typed.kind, brand: typed.brand, model: typed.model, serial: typed.serial, yearMade: Number.isFinite(year) && year > 1950 ? year : null };
    return units.find((u) => u.id === unitSel) ?? null;
  }, [unitSel, typed, year, units]);

  // The warranty still running on the unit picked from the file (the HVAC closeout records it).
  const underWarranty = units.find((u) => u.id === unitSel)?.warranty ?? null;

  const ready = !!prices && address.trim().length > 4 && !!state;
  const model = React.useMemo(() => (ready && state ? repairModel({ address, state, unit }) : null), [ready, address, state, unit]);
  const menu = React.useMemo(() => (model && prices ? repairMenu(model, prices.card) : null), [model, prices]);
  const perLbPicked = !!menu && menu.groups.some((g) => g.tasks.some((t) => t.perLb && picked.includes(t.id)));
  const pounds = Number(lbs);
  const quote = React.useMemo(
    () => (ready && state && prices ? priceRepair({ address, state, unit, taskIds: picked, refrigerantLb: perLbPicked && pounds > 0 ? pounds : undefined, card: prices.card, catalog: prices.catalog, plan }) : null),
    [ready, address, state, unit, picked, perLbPicked, pounds, prices, plan],
  );

  // On the screen a task's part sits under its labor, and the labor says it is labor — the bill reads task by task.
  // (The proposal keeps the ledger's own order and names, as the estimator's does.)
  const billed = React.useMemo(() => {
    if (!quote) return [];
    const parts = new Map(quote.lines.filter((l) => l.side === "part").map((l) => [l.id, l]));
    const out: Array<(typeof quote.lines)[number] & { shown: string }> = [];
    for (const l of quote.lines.filter((x) => x.side === "labor")) {
      const task = l.id.startsWith("l-svc-") ? l.id.slice(6) : null;
      out.push({ ...l, shown: task ? `${l.name} · labor` : l.name });
      const part = task ? parts.get(`m-svc-${task}`) : l.id === "l-refr" ? parts.get("m-refr") : undefined;
      if (part) { out.push({ ...part, shown: part.name }); parts.delete(part.id); }
    }
    for (const p of parts.values()) out.push({ ...p, shown: p.name });
    return out;
  }, [quote]);

  const shown = React.useMemo(() => {
    if (!menu) return [];
    const t = q.trim().toLowerCase();
    return menu.groups
      .filter((g) => group === "all" || g.group === group)
      .map((g) => ({ ...g, tasks: t ? g.tasks.filter((x) => `${x.title} ${x.includes} ${x.part?.name ?? ""}`.toLowerCase().includes(t)) : g.tasks }))
      .filter((g) => g.tasks.length);
  }, [menu, q, group]);
  const total = menu ? menu.groups.reduce((a, g) => a + g.tasks.length, 0) : 0;
  // A task picked for another kind of unit leaves the bill when the unit changes: say so rather than keep a line the menu no longer shows.
  React.useEffect(() => {
    if (!menu) return;
    const on = new Set(menu.groups.flatMap((g) => g.tasks.map((t) => t.id)));
    setPicked((p) => (p.every((id) => on.has(id)) ? p : p.filter((id) => on.has(id))));
  }, [menu]);

  const toggle = (id: string) => { setSaid(null); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };

  const make = async () => {
    if (!quote || !state || busy) return;
    setBusy(true);
    setSaid(null);
    try {
      // A unit typed here goes on the customer's file first, serial and all — the estimate only keeps the kind and the plate.
      if (unitSel === "new" && client && (typed.brand.trim() || typed.model.trim() || typed.serial.trim())) {
        const fd = new FormData();
        fd.set("clientId", client.id);
        fd.set("kind", typed.kind);
        for (const [k, v] of [["brand", typed.brand], ["model", typed.model], ["serial", typed.serial], ["yearMade", Number.isFinite(year) && year > 1950 ? String(year) : ""]] as const) if (v.trim()) fd.set(k, v.trim());
        fd.set("source", "typed");
        await saveClientEquipment(fd).catch(() => undefined);
      }
      const L = quote.ledger;
      const saved = await saveHvacEstimate({
        address: address.trim(),
        siteFacts: { address: address.trim(), state, sources: {} },
        model: quote.model,
        engine: quote.engine,
        draft: { job: "service", input: quote.input, title: L.title, scope: L.scope, materials: L.materials, labor: L.labor, assumptions: L.assumptions },
      });
      if (!saved.ok) throw new Error(saved.error);
      await convertHvacEstimateToProposal({ estimateId: saved.id, clientId: client?.id ?? undefined, title: L.title, scope: L.scope, materials: L.materials, labor: L.labor });
      toast.success("The job is made");
      router.push(`/dashboard/hvac-estimator/job/${saved.id}` as Route);
    } catch (err) {
      const text = err instanceof Error && err.message && err.message.length < 240 ? err.message : "The job could not be made. Nothing was saved twice — try again.";
      setSaid(text);
      toast.error("The job was not made", text);
      setBusy(false);
    }
  };

  const fullHref = `/dashboard/hvac-estimator?job=service${client ? `&client=${encodeURIComponent(client.id)}` : ""}`;

  return (
    <div className={cx("home")} data-hvac-quick-repair>
      <header className={cx("hero", "hero-tool")}>
        <div className={cx("hero-main")}>
          <span className={cx("hero-k")}><Wrench />Service / repair</span>
          <h1 className={cx("page-title")}>New repair</h1>
          <p className={cx("page-sub")}>The unit, the tasks, the price — on one screen. One visit carries one diagnostic fee, whatever the number of tasks.</p>
        </div>
        <div className={cx("hero-side")}>
          <div className={cx("hero-acts")}>
            <Link href={fullHref as Route} className={cx("btn", "btn-glass", "btn-sm")} data-hvac-repair-full><Calculator />Full estimator</Link>
            <Link href={"/dashboard/hvac-estimator" as Route} className={cx("btn", "btn-glass", "btn-sm")} data-hvac-to-home><ArrowLeft />HVAC home</Link>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of our own, from /public */}
          <div className={cx("hero-art")}><img src="/hvac/jobs/service.svg" alt="" width={240} height={145} /></div>
        </div>
      </header>

      <div className={cx("file-grid")}>
        <div className={cx("file-main")}>
          <section className={cx("card")} aria-label="Who and where" data-hvac-repair-who>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-solid")} aria-hidden="true">1</span>
                <div className={cx("card-title")}>Who and where</div>
              </div>
            </div>
            <dl className={cx("rec")}>
              <div><dt><User />Customer</dt><dd>{client ? client.name : <>No customer picked — <Link className={cx("link")} href={"/dashboard/hvac-estimator" as Route}>pick one on the HVAC home</Link>, or go on and add them on the proposal.</>}</dd></div>
              {plan ? (
                <div><dt><ShieldCheck />Service plan</dt><dd data-hvac-repair-plan>
                  <b>{plan.name}</b>{plan.discountPct > 0 ? ` · ${plan.discountPct}% off` : ""}{plan.waivedDiagnostic ? ` · no diagnostic fee${plan.waiverName ? ` (${plan.waiverName})` : ""}` : ""}
                </dd></div>
              ) : null}
            </dl>
            <label className={cx("fld", "qr-addr")}><span>Address of the job, with the state</span>
              <input id="hvac-repair-address" className={cx("cust-in")} autoComplete="off" placeholder="1208 Maple Ridge Dr, Lake Stevens, WA 98258" value={address} onChange={(e) => { setAddress(e.target.value); setSaid(null); }} />
            </label>
            {address.trim().length > 4 && !state ? <p className={cx("said", "said-bad")} data-hvac-repair-nostate>End the address with the state, for example “WA”. The labor prices and the tax come from it.</p> : null}
          </section>

          <section className={cx("card")} aria-label="The unit" data-hvac-repair-unit>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-solid")} aria-hidden="true">2</span>
                <div className={cx("card-title")}>The unit</div>
                <div className={cx("card-sub")}>{units.length ? "On this customer's file. The menu below shows the work that fits the one you pick." : client ? "Nothing on this customer's file yet. Type the unit — it goes on their file with this job." : "Type the unit, or skip it."}</div>
              </div>
            </div>
            <div className={cx("units")} role="radiogroup" aria-label="Which unit">
              {units.map((u) => (
                <button key={u.id} type="button" role="radio" aria-checked={unitSel === u.id} className={cx("unit", unitSel === u.id && "unit-on")} onClick={() => setUnitSel(u.id)} data-hvac-repair-unit-opt={u.id}>
                  <b>{unitLine(u, equipmentLabel) ?? equipmentLabel(u.kind)}</b>
                  {u.label || u.location ? <span>{[u.label, u.location].filter(Boolean).join(" · ")}</span> : null}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={unitSel === "new"} className={cx("unit", unitSel === "new" && "unit-on")} onClick={() => setUnitSel("new")} data-hvac-repair-unit-opt="new">
                <b>{units.length ? "Another unit" : "Type the unit"}</b><span>Kind, brand, model, serial</span>
              </button>
              <button type="button" role="radio" aria-checked={unitSel === "none"} className={cx("unit", unitSel === "none" && "unit-on")} onClick={() => setUnitSel("none")} data-hvac-repair-unit-opt="none">
                <b>Not known yet</b><span>The whole menu is offered</span>
              </button>
            </div>
            {underWarranty ? <p className={cx("said", "said-warn")} data-hvac-repair-warranty>This unit is under warranty: {underWarranty}. Check what it covers before you charge for the repair.</p> : null}
            {unitSel === "new" && (
              <div className={cx("pay-form", "qr-unit-form")} data-hvac-repair-unit-form>
                <label className={cx("fld")}><span>Kind</span>
                  <select id="hvac-repair-kind" className={cx("cust-in")} value={typed.kind} onChange={(e) => setTyped({ ...typed, kind: e.target.value })}>
                    {EQUIPMENT_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                  </select>
                </label>
                <label className={cx("fld")}><span>Brand</span><input id="hvac-repair-brand" className={cx("cust-in")} maxLength={60} placeholder="Trane" value={typed.brand} onChange={(e) => setTyped({ ...typed, brand: e.target.value })} /></label>
                <label className={cx("fld")}><span>Model</span><input id="hvac-repair-model" className={cx("cust-in")} maxLength={60} placeholder="4TTR6036" value={typed.model} onChange={(e) => setTyped({ ...typed, model: e.target.value })} /></label>
                <label className={cx("fld")}><span>Serial</span><input id="hvac-repair-serial" className={cx("cust-in")} maxLength={60} value={typed.serial} onChange={(e) => setTyped({ ...typed, serial: e.target.value })} /></label>
                <label className={cx("fld")}><span>Year made</span><input id="hvac-repair-year" className={cx("cust-in")} inputMode="numeric" maxLength={4} placeholder="2014" value={typed.yearMade} onChange={(e) => setTyped({ ...typed, yearMade: e.target.value.replace(/[^0-9]/g, "") })} /></label>
              </div>
            )}
          </section>

          <section className={cx("card")} aria-label="The work" data-hvac-repair-work>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-solid")} aria-hidden="true">3</span>
                <div className={cx("card-title")}>The work</div>
                <div className={cx("card-sub")}>{menu ? `${total} tasks from your service menu, at your prices. Pick one or several.` : !prices ? "Loading your service menu…" : "Type the address with its state to see your prices for this market."}</div>
              </div>
              <Link href={"/dashboard/hvac-estimator/inventory?tab=services" as Route} className={cx("link")}>Edit my prices</Link>
            </div>
            {menu && (
              <>
                {menu.notes.map((n) => <p key={n} className={cx("said", "said-warn")} data-hvac-repair-note>{n}</p>)}
                <div className={cx("qr-find")}>
                  <input id="hvac-repair-search" className={cx("cust-in")} type="search" autoComplete="off" placeholder="Search a task or a part — capacitor, igniter, drain…" value={q} onChange={(e) => setQ(e.target.value)} />
                  <select id="hvac-repair-group" className={cx("cust-in")} value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
                    <option value="all">All groups</option>
                    {menu.groups.map((g) => <option key={g.group} value={g.group}>{g.title}</option>)}
                  </select>
                </div>
                {shown.length === 0 ? (
                  <div className={cx("empty")}><b>No task by that name</b><span>Try another word, or pick “All groups”.</span></div>
                ) : (
                  shown.map((g) => (
                    <div key={g.group} className={cx("tgroup")}>
                      <div className={cx("cust-k", "tgroup-k")}>{g.title}</div>
                      <ul className={cx("lines")}>
                        {g.tasks.map((t) => {
                          const on = picked.includes(t.id);
                          return (
                            <li key={t.id} className={cx("task", on && "task-on")}>
                              <button type="button" className={cx("task-b")} aria-pressed={on} onClick={() => toggle(t.id)} data-hvac-repair-task={t.id}>
                                <span className={cx("task-mark")}>{on ? <Check /> : <Plus />}</span>
                                <span className={cx("task-txt")}>
                                  <b>{t.title}{menu.recommended.includes(t.id) ? <em> · the yearly visit for this unit</em> : null}</b>
                                  <small>{t.perLb ? `By the pound: ${money0(menu.perLb.labor)} labor + ${money0(menu.perLb.refrigerant)} refrigerant a pound` : `${money0(t.labor)} labor${t.part ? ` + ${money0(t.part.price)} · ${t.part.name}` : " · no separate part"}${t.includesDiagnostic ? " · includes the inspection" : ""}`}</small>
                                </span>
                                <span className={cx("task-price")}>{t.perLb ? `${money0(menu.perLb.labor + menu.perLb.refrigerant)}/lb` : money0(t.labor + (t.part?.price ?? 0))}</span>
                              </button>
                              {on && t.perLb && (
                                <label className={cx("fld", "task-lbs")}><span>Pounds added</span>
                                  <input id="hvac-repair-lbs" className={cx("cust-in")} inputMode="decimal" placeholder="2.5" value={lbs} onChange={(e) => setLbs(e.target.value.replace(/[^0-9.]/g, ""))} />
                                </label>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))
                )}
              </>
            )}
          </section>
        </div>

        <aside className={cx("file-side", "qr-side")}>
          <section className={cx("card", "now")} aria-label="The price" data-hvac-repair-price>
            <div className={cx("now-k")}><Receipt />The price</div>
            {!quote ? (
              <p className={cx("card-sub")}>{!prices ? "Loading your prices…" : "Type the address with its state, then pick the work."}</p>
            ) : (
              <>
                <ul className={cx("lines", "qr-lines")}>
                  {billed.map((l) => (
                    <li key={l.id} className={cx("line")} data-hvac-repair-line={l.id}>
                      <span className={cx("line-n")}>{l.shown}{l.quantity !== 1 ? <small> · {l.quantity} × {money2(l.unitPrice)}</small> : null}</span>
                      <b>{money2(l.total)}</b>
                    </li>
                  ))}
                </ul>
                <dl className={cx("sums")}>
                  <div className={cx("sums-t")}><dt>Before tax</dt><dd data-hvac-repair-subtotal>{money2(quote.subtotal)}</dd></div>
                  {quote.member ? <div><dt>{quote.member.plan} · {quote.member.pct}% off</dt><dd data-hvac-repair-member>−{money2(quote.member.off)}</dd></div> : null}
                  {quote.member ? <div><dt>After the plan's discount</dt><dd data-hvac-repair-after>{money2(quote.member.after)}</dd></div> : null}
                </dl>
                <p className={cx("card-sub", "qr-fine")}>{quote.member ? "The plan's discount goes on when the proposal is made. " : ""}Tax is added on the proposal, by the job's state.</p>
                {quote.waivedBy ? <p className={cx("said", "said-ok")} data-hvac-repair-waived>No diagnostic fee: the {quote.waivedBy} covers it.</p> : null}
                {quote.advice ? <p className={cx("said", "said-warn")} data-hvac-repair-advice>{quote.advice}</p> : null}
                {quote.onlyVisit && !picked.length ? <p className={cx("card-sub", "qr-fine")}>Nothing picked yet: this is the visit alone.</p> : null}
                {perLbPicked && !(pounds > 0) ? <p className={cx("said", "said-warn")}>Type the pounds of refrigerant to put the recharge on the bill.</p> : null}
              </>
            )}
            <p className={cx("said", said ? "said-bad" : "said-none")} role="status" aria-live="polite" data-hvac-repair-said>{said ?? ""}</p>
            <div className={cx("now-acts")}>
              <button type="button" className={cx("btn", "btn-primary", "qr-make")} disabled={!quote || busy} onClick={() => void make()} data-hvac-repair-make>{busy ? "Making the job…" : <>Make the job<ArrowRight /></>}</button>
            </div>
            <p className={cx("card-sub", "qr-fine")}>Saves the estimate, makes the proposal and opens the job file. Nothing is sent to the customer.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
