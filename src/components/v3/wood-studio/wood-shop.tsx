"use client";

// WOOD STUDIO · MY WOODSHOP, WOOD INVENTORY, WOOD LIBRARY (2026-11-20). The shop's real machines (picked from the
// catalog with the makers' figures to confirm, or entered by hand), its people and their rates, its money settings
// and its price book; the boards on its racks; and the woods the studio knows, with the handbook's figures.

import * as React from "react";
import { MACHINE_GROUPS, MACHINE_KINDS, SKILLS, kindDef, machineName, missingLimits, unconfirmed, type FieldDef, type Machine, type MachineKind, type ShopProfile, type Worker } from "@/lib/wood/machines";
import { CATALOG_CHECKED, catalogRow, machineFromCatalog, searchCatalog } from "@/lib/wood/machineCatalog";
import { CLIMATES, climateOf, emcPct, seasonalMove, stabilityWord } from "@/lib/wood/movement";
import { REF_PRICE_SOURCE, SPECIES, WOOD_DATA_SOURCE, densityLbFt3, hardnessWord, speciesName, speciesOf } from "@/lib/wood/species";
import type { Inventory, StockItem, StockKind } from "@/lib/wood/inventory";
import { cleanItem, freeQty, itemBf, itemWords } from "@/lib/wood/inventory";
import { planProject } from "@/lib/wood/plan";
import { QUARTERS, fmtIn, money, pctWords, roundTo, shortId } from "@/lib/wood/units";
import type { WoodDesign } from "@/lib/wood/design";
import { ArrowRight, Plus, Ruler } from "lucide-react";
import { Check, LenField, NumField, Pick, Seg, WoodPick, Note, SectionHead, SubTabs } from "./wood-fields";
import type { Update } from "./wood-studio";
import type { WoodProject } from "@/lib/wood/store";
import s from "./wood-studio.module.css";

type Plan = ReturnType<typeof planProject>;

// ── My woodshop ──────────────────────────────────────────────────────────────────────────────────────────────

export function ShopTab({ shop, setShop, status, plan, goBuild }: { shop: ShopProfile; setShop: (s: ShopProfile) => void; status: string; plan: Plan; goBuild: () => void }) {
  const [q, setQ] = React.useState("");
  const [kind, setKind] = React.useState<MachineKind | "">("");
  const found = q.trim() || kind ? searchCatalog(q, kind || null, 10) : [];
  const missing = missingLimits(shop);
  const toCheck = unconfirmed(shop);
  const setMachine = (id: string, fn: (m: Machine) => Machine) => setShop({ ...shop, machines: shop.machines.map((m) => (m.id === id ? fn(m) : m)) });
  const addMachine = (m: Machine) => setShop({ ...shop, machines: [...shop.machines, m] });
  // three views of one shop (2026-11-25, the owner's design): its machines, its people, its money
  const [view, setView] = React.useState<"equipment" | "team" | "overhead">("equipment");
  return (
    <div className={s.section} data-wood-shop-tab="">
      <SectionHead title="My woodshop" sub="Equipment, people and rates shared across all your designs."><span className={s.hint}>{status}</span></SectionHead>
      <SubTabs value={view} onChange={setView} label="My woodshop" name="shop" options={[{ id: "equipment", label: `Equipment (${shop.machines.length})` }, { id: "team", label: `Team (${shop.workers.length})` }, { id: "overhead", label: "Overhead & prices" }]} />
      {view === "equipment" ? (
        <>
          <section className={s.card} data-wood-shop="">
            <div className={s.cardHead}><h2>My virtual woodshop</h2></div>
        <div className={s.row2}>
          <label className={s.field}><span>Shop name</span><input className={s.input} value={shop.name} onChange={(e) => setShop({ ...shop, name: e.target.value })} /></label>
          <Seg label="Your experience" name="skill" value={shop.skill} options={SKILLS.map((x) => ({ id: x.id, label: x.label }))} onChange={(v) => setShop({ ...shop, skill: v })} />
        </div>
        <p className={s.hint}>{SKILLS.find((x) => x.id === shop.skill)?.note} Every plan is checked against the machines below: a limit you have not entered is never assumed — the plan says what to fill in.</p>
        {missing.length ? <Note tone="warn" title={`${missing.length} limit${missing.length === 1 ? "" : "s"} to fill in first`}>{missing.slice(0, 6).map((x) => `${machineName(x.machine)}: ${x.field.label.toLowerCase()}`).join(" · ")}</Note> : null}
        {toCheck.length ? <Note tone="info" title={`${toCheck.length} figure${toCheck.length === 1 ? "" : "s"} from the catalog to check on your machines`}>Picked from the makers’ published figures — check each against your own machine and press Confirm.</Note> : null}
          </section>
          <div className={`${s.cols} ${s.colsEven}`}>
            <section className={s.card} data-wood-catalog="">
              <div className={s.cardHead}><h2>Equipment catalogue</h2><span className={s.label}>checked {CATALOG_CHECKED}</span></div>
        <div className={s.row2}>
          <label className={s.field}><span>Maker or model</span><input className={s.input} value={q} placeholder="e.g. DW735, SawStop, Festool" data-wood-catalog-q="" onChange={(e) => setQ(e.target.value)} /></label>
          <Pick label="Kind" value={kind} options={[{ id: "" as const, label: "Any kind" }, ...MACHINE_KINDS.map((k) => ({ id: k.kind, label: k.label }))]} onChange={(v) => setKind(v)} />
        </div>
        {found.length ? (
          <div className={s.results}>
            {found.map((r) => (
              <button key={r.id} type="button" className={s.result} data-wood-catalog-pick={r.id} onClick={() => { addMachine(machineFromCatalog(r, shortId("m"))); setQ(""); }}>
                <span><b>{r.maker} {r.model}</b> · {r.name}<br /><span className={s.hint}>{kindDef(r.kind).label} · {Object.entries(r.specs).filter(([, v]) => typeof v === "number").map(([k, v]) => `${kindDef(r.kind).fields.find((f) => f.key === k)?.label.toLowerCase() ?? k} ${v}`).join(" · ")}</span></span>
                <span className={s.label}>Add</span>
              </button>
            ))}
          </div>
        ) : q.trim() ? <p className={s.hint}>Not in the catalog — add it by hand below and type its figures from its manual.</p> : !kind ? <p className={s.hint}>Type a maker or a model, or pick a kind, to see the catalogue.</p> : null}
        <div className={s.headActions}>
          <select className={s.select} style={{ width: "auto" }} value="" data-wood-add-kind="" aria-label="Add a machine by hand" onChange={(e) => {
            const k = e.target.value as MachineKind;
            if (!k) return;
            const def = kindDef(k);
            const specs: Machine["specs"] = {};
            for (const f of def.fields) specs[f.key] = f.type === "bool" ? false : f.type === "list" ? [] : null;
            addMachine({ id: shortId("m"), kind: k, maker: "", model: "", label: "", specs, toConfirm: [], catalogId: null, costPerHour: null, note: "" });
          }}>
            <option value="">Add by hand…</option>
            {MACHINE_GROUPS.map((g) => <optgroup key={g} label={g}>{MACHINE_KINDS.filter((k) => k.group === g).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>)}
          </select>
        </div>
            </section>
            <section className={s.card} data-wood-machines="">
              <div className={s.cardHead}><h2>Equipment in your shop</h2><span className={s.label}>{shop.machines.length}</span></div>
              {shop.machines.length ? MACHINE_GROUPS.map((g) => {
                const ms = shop.machines.filter((m) => kindDef(m.kind).group === g);
                if (!ms.length) return null;
                return (
                  <div key={g} className={s.colStack} style={{ gap: 10 }}>
                    <div className={s.groupTitle}><span>{g}</span><span>{ms.length}</span></div>
            {ms.map((m) => <MachineCard key={m.id} m={m} set={(fn) => setMachine(m.id, fn)} remove={() => setShop({ ...shop, machines: shop.machines.filter((x) => x.id !== m.id) })} />)}
                  </div>
                );
              }) : <p className={s.soft}>Your equipment list is empty. Add a machine from the catalogue and every plan is made for it.</p>}
              <div><button type="button" className={s.btn} onClick={goBuild} data-wood-review-build=""><ArrowRight aria-hidden="true" />Review build requirements</button></div>
            </section>
          </div>
        </>
      ) : null}
      {view === "team" ? (
      <section className={s.card} data-wood-people="">
        <div className={s.cardHead}><h2>People</h2></div>
        {shop.workers.map((w, i) => (
          <div key={w.id} className={s.row4} style={{ alignItems: "end" }}>
            <label className={s.field}><span>Name</span><input className={s.input} value={w.name} onChange={(e) => setWorker(shop, setShop, i, { ...w, name: e.target.value })} /></label>
            <NumField label="Cost an hour" name={`rate-${i}`} value={w.rate} allowEmpty prefix="$" min={0} max={1000} step={0.01} onChange={(v) => setWorker(shop, setShop, i, { ...w, rate: v })} hint={w.rate === null ? "Not set: labor is unpriced" : undefined} />
            <NumField label="Hours a day" value={w.hoursPerDay} min={1} max={16} step={0.5} onChange={(v) => setWorker(shop, setShop, i, { ...w, hoursPerDay: v ?? 8 })} />
            <div className={s.field}>
              <Pick label="Experience" value={w.skill} options={SKILLS.map((x) => ({ id: x.id, label: x.label }))} onChange={(v) => setWorker(shop, setShop, i, { ...w, skill: v })} />
              {shop.workers.length > 1 ? <button type="button" className={s.quiet} onClick={() => setShop({ ...shop, workers: shop.workers.filter((_, k) => k !== i) })}>Remove</button> : null}
            </div>
          </div>
        ))}
        <div><button type="button" className={`${s.btn} ${s.small}`} onClick={() => setShop({ ...shop, workers: [...shop.workers, { id: shortId("w"), name: `Worker ${shop.workers.length + 1}`, rate: null, skill: "intermediate", hoursPerDay: 8 }] })}>Add a person</button></div>
        <p className={s.hint}>Each person’s own rate prices their own hours. A step needing two pairs of hands counts both people’s time.</p>
      </section>
      ) : null}
      {view === "overhead" ? (
        <>
      <section className={s.card} data-wood-money="">
        <div className={s.cardHead}><h2>Money</h2></div>
        <div className={s.row3}>
          <NumField label="Overhead a labor hour" value={shop.money.overheadPerLaborHour} prefix="$" min={0} max={1000} step={0.01} hint="Rent, power, insurance, tools, spread over your hours." onChange={(v) => setShop({ ...shop, money: { ...shop.money, overheadPerLaborHour: v ?? 0 } })} />
          <NumField label="Target margin" value={shop.money.targetMarginPct} suffix="%" min={0} max={95} onChange={(v) => setShop({ ...shop, money: { ...shop.money, targetMarginPct: v ?? 30 } })} />
          <NumField label="Contingency" value={shop.money.contingencyPct} suffix="%" min={0} max={100} onChange={(v) => setShop({ ...shop, money: { ...shop.money, contingencyPct: v ?? 0 } })} />
          <NumField label="Extra lumber for waste" value={shop.money.wastePct} suffix="%" min={0} max={100} hint="On top of the cut plan's own offcuts." onChange={(v) => setShop({ ...shop, money: { ...shop.money, wastePct: v ?? 0 } })} />
          <NumField label="Sanding and supplies" value={shop.money.suppliesPerSqFt} allowEmpty prefix="$" suffix="a sq ft" min={0} max={100} step={0.01} onChange={(v) => setShop({ ...shop, money: { ...shop.money, suppliesPerSqFt: v } })} />
          <NumField label="Your pace" value={shop.timeFactor} suffix="× the time book" min={0.3} max={3} step={0.05} hint="Learned from your finished jobs (Profit → actuals)." onChange={(v) => setShop({ ...shop, timeFactor: v ?? 1 })} />
        </div>
      </section>

      <section className={s.card} data-wood-setup="">
        <div className={s.cardHead}><h2>How the shop cuts</h2></div>
        <div className={s.row3}>
          <LenField label="Saw kerf" value={shop.setup.kerfIn} min={0.03} max={0.25} hint="Full-kerf blade 1/8, thin-kerf 3/32." onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, kerfIn: v } })} />
          <LenField label="Milling allowance" value={shop.setup.millingAllowanceIn} min={0} max={1} hint="Off a rough board's thickness: 4/4 → 3/4." onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, millingAllowanceIn: v } })} />
          <LenField label="Cut long by" value={shop.setup.lengthAllowanceIn} min={0} max={6} onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, lengthAllowanceIn: v } })} />
          <LenField label="Cut wide by" value={shop.setup.widthAllowanceIn} min={0} max={2} onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, widthAllowanceIn: v } })} />
          <LenField label="Checked ends cut off" value={shop.setup.endTrimIn} min={0} max={6} onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, endTrimIn: v } })} />
          <NumField label="Wood moisture in the shop" value={shop.setup.shopMcPct} suffix="%" min={4} max={20} step={0.5} hint="A pin meter tells; 6–9% for kiln-dried stock in a heated shop." onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, shopMcPct: v ?? 8 } })} />
        </div>
        <Pick label="Where the pieces will live" name="climate" value={shop.setup.climateId} options={CLIMATES.map((c) => ({ id: c.id, label: `${c.label} (${c.rhLowPct}–${c.rhHighPct}% humidity)` }))} hint={climateOf(shop.setup.climateId).note} onChange={(v) => setShop({ ...shop, setup: { ...shop.setup, climateId: v } })} />
      </section>

      <section className={s.card} data-wood-prices="">
        <div className={s.cardHead}><h2>Your prices</h2><span className={s.label}>{Object.keys(shop.prices).length} kept</span></div>
        {Object.keys(shop.prices).length ? (
          <div className={s.tableWrap}><table className={s.t}><tbody>{Object.entries(shop.prices).map(([k, v]) => (
            <tr key={k}><td>{priceKeyWords(k)}</td><td className={s.r}>{money(v)}</td><td><button type="button" className={s.quiet} onClick={() => { const p = { ...shop.prices }; delete p[k]; setShop({ ...shop, prices: p }); }}>Remove</button></td></tr>
          ))}</tbody></table></div>
        ) : <p className={s.hint}>None yet. Type a price on any unpriced line under Profit and it is kept here for every project.</p>}
        <LumberPrice shop={shop} setShop={setShop} />
        <p className={s.hint}>Used in this plan: {plan.money.lines.filter((l) => l.key).length} priced lines; {plan.money.missing.length} without a price.</p>
      </section>
        </>
      ) : null}
    </div>
  );
}

function priceKeyWords(k: string): string {
  const [kind, ...rest] = k.split(":");
  const tail = rest.join(":");
  if (kind === "lumber") {
    const [sp, q] = tail.split(":");
    return `${speciesName(sp)} lumber, ${q} — a board foot`;
  }
  if (kind === "hw") return `${tail} — each`;
  if (kind === "glue") return `${tail} glue — a gallon`;
  if (kind === "finish") return `${tail} — a container`;
  if (kind === "epoxy") return `${tail} — a gallon`;
  return k;
}

function LumberPrice({ shop, setShop }: { shop: ShopProfile; setShop: (s: ShopProfile) => void }) {
  const [sp, setSp] = React.useState<string | null>("walnut");
  const [q, setQ] = React.useState<"4/4" | "8/4">("4/4");
  const [v, setV] = React.useState<number | null>(null);
  return (
    <div className={s.row4} style={{ alignItems: "end" }}>
      <WoodPick label="Your lumber price" value={sp} onChange={setSp} />
      <Pick label="Thickness" value={q} options={[{ id: "4/4", label: "4/4 and 5/4" }, { id: "8/4", label: "6/4 and thicker" }]} onChange={setQ} />
      <NumField label="A board foot" value={v} allowEmpty prefix="$" min={0} max={500} step={0.01} onChange={setV} />
      <div><button type="button" className={`${s.btn} ${s.small}`} disabled={!sp || v === null} onClick={() => sp && v !== null && setShop({ ...shop, prices: { ...shop.prices, [`lumber:${sp}:${q}`]: v } })}>Keep it</button></div>
    </div>
  );
}

function setWorker(shop: ShopProfile, setShop: (s: ShopProfile) => void, i: number, w: Worker) {
  setShop({ ...shop, workers: shop.workers.map((x, k) => (k === i ? w : x)) });
}

function MachineCard({ m, set, remove }: { m: Machine; set: (fn: (m: Machine) => Machine) => void; remove: () => void }) {
  const def = kindDef(m.kind);
  const row = catalogRow(m.catalogId);
  const field = (f: FieldDef) => {
    const v = m.specs[f.key];
    const toConfirm = m.toConfirm.includes(f.key);
    const put = (x: Machine["specs"][string]) => set((mm) => ({ ...mm, specs: { ...mm.specs, [f.key]: x }, toConfirm: mm.toConfirm.filter((k) => k !== f.key) }));
    if (f.type === "bool") return <Check key={f.key} label={f.label} checked={v === true} onChange={put} />;
    if (f.type === "choice") return <Pick key={f.key} label={f.label} value={(typeof v === "string" ? v : "") as string} options={[{ id: "", label: "—" }, ...(f.options ?? [])]} onChange={(x) => put(x || null)} />;
    if (f.type === "list") {
      const have = Array.isArray(v) ? v : [];
      return (
        <div key={f.key} className={s.field} style={{ gridColumn: "1 / -1" }}>
          <span>{f.label}</span>
          <div className={s.chips}>{(f.options ?? []).map((o) => <label key={o.id} className={s.chip}><input type="checkbox" checked={have.includes(o.id)} onChange={(e) => put(e.target.checked ? [...have, o.id] : have.filter((x) => x !== o.id))} />{o.label}</label>)}</div>
        </div>
      );
    }
    const unit = f.unit === "mm" ? "mm" : f.unit === "w" ? "W" : f.unit === "count" ? "" : "in.";
    return (
      <div key={f.key} className={s.field}>
        {f.unit === "in" || !f.unit ? (
          <LenField label={`${f.label}${f.key_ ? " *" : ""}`} name={`${m.kind}-${f.key}`} value={typeof v === "number" ? v : 0} min={0} max={600} onChange={(x) => put(x > 0 ? x : null)} hint={typeof v !== "number" ? "Not entered" : undefined} />
        ) : (
          <NumField label={`${f.label}${f.key_ ? " *" : ""}`} name={`${m.kind}-${f.key}`} value={typeof v === "number" ? v : null} allowEmpty suffix={unit} min={0} max={100000} step={f.unit === "count" ? 1 : 0.1} onChange={(x) => put(x && x > 0 ? x : null)} />
        )}
        {toConfirm ? <span className={s.confirm}>From the maker — <button type="button" className={s.quiet} data-wood-confirm={`${m.kind}-${f.key}`} onClick={() => set((mm) => ({ ...mm, toConfirm: mm.toConfirm.filter((k) => k !== f.key) }))}>Confirm it matches yours</button></span> : null}
      </div>
    );
  };
  return (
    <div className={s.machine} data-wood-machine={m.kind}>
      <div className={s.machineHead}>
        <b>{def.label}{m.maker || m.model ? ` — ${[m.maker, m.model].filter(Boolean).join(" ")}` : ""}</b>
        <button type="button" className={s.quiet} onClick={remove}>Remove</button>
      </div>
      {!m.catalogId ? (
        <div className={s.row2}>
          <label className={s.field}><span>Maker</span><input className={s.input} value={m.maker} onChange={(e) => set((mm) => ({ ...mm, maker: e.target.value }))} /></label>
          <label className={s.field}><span>Model</span><input className={s.input} value={m.model} onChange={(e) => set((mm) => ({ ...mm, model: e.target.value }))} /></label>
        </div>
      ) : null}
      {def.hint ? <p className={s.hint}>{def.hint}</p> : null}
      <div className={s.row3}>{def.fields.map(field)}</div>
      <NumField label="Running cost an hour (optional)" value={m.costPerHour} allowEmpty prefix="$" min={0} max={1000} step={0.01} hint="Blades, belts, bits, power: charged to the hours the plan uses it." onChange={(x) => set((mm) => ({ ...mm, costPerHour: x }))} />
      {row ? <p className={s.hint}>Figures from <a href={row.source.url} target="_blank" rel="noopener noreferrer">{row.source.kind === "maker" ? "the maker's page" : row.source.kind === "manual" ? "the manual" : "a retailer's copy of the maker's table"}</a>: “{row.source.quote}”{row.note ? ` ${row.note}` : ""}</p> : null}
    </div>
  );
}

// ── Wood inventory ───────────────────────────────────────────────────────────────────────────────────────────

const blankItem = (): Partial<StockItem> => ({ kind: "lumber", species: "walnut", t: 1, surfaced: false, w: 6, l: 96, qty: 1, cost: null, supplier: "", location: "", defects: [], measured: true, note: "", reserved: [], mcPct: null, sawn: null });

export function InventoryTab({ inv, setInv, status, plan, meta, goCut }: { inv: Inventory; setInv: (i: Inventory) => void; status: string; plan: Plan; meta: { id: string | null; title: string }; goCut: () => void }) {
  const [draft, setDraft] = React.useState<Partial<StockItem>>(blankItem());
  const [editing, setEditing] = React.useState<string | null>(null);
  const [cost, setCost] = React.useState<{ amount: number | null; per: "bf" | "piece" | "sheet" }>({ amount: null, per: "bf" });
  const [defFrom, setDefFrom] = React.useState<number>(0);
  const [defTo, setDefTo] = React.useState<number>(0);
  const save = () => {
    const item = cleanItem({ ...draft, id: editing ?? shortId("s"), cost: cost.amount !== null ? { amount: cost.amount, per: cost.per } : null, addedAt: draft.addedAt ?? new Date().toISOString() });
    if (!item) return;
    setInv({ ...inv, items: editing ? inv.items.map((x) => (x.id === editing ? item : x)) : [item, ...inv.items] });
    setDraft(blankItem());
    setCost({ amount: null, per: "bf" });
    setEditing(null);
  };
  const offcuts = plan.cut.boards.flatMap((b) => b.offcuts.map((o) => ({ ...o, species: b.species, from: b.id })));
  const totalBf = inv.items.reduce((a, it) => a + itemBf(it) * it.qty, 0);
  const qOpts = [...QUARTERS.map((q) => ({ id: String(q.roughIn), label: `${q.label} rough (${q.roughIn} in.)` })), { id: "other", label: "Other / surfaced…" }];
  const tIsQuarter = QUARTERS.some((q) => q.roughIn === draft.t) && !draft.surfaced;
  // two views (2026-11-25, the owner's design): what is on the racks, and what this piece still needs bought
  const [view, setView] = React.useState<"hand" | "buy">("hand");
  const [adding, setAdding] = React.useState(false);
  const formOpen = adding || editing !== null || !inv.items.length;
  const buyBf = plan.cut.buy.reduce((a, b) => a + b.bf, 0);
  return (
    <div className={s.section} data-wood-inventory-tab="">
      <SectionHead title="Wood inventory" sub="Measured stock, offcuts and the wood still needed for this piece."><span className={s.hint}>{status}</span></SectionHead>
      <SubTabs value={view} onChange={setView} label="Wood inventory" name="inventory" options={[{ id: "hand", label: `On hand (${inv.items.length})` }, { id: "buy", label: `To buy (${plan.cut.buy.length})` }]} />
      <div className={s.cols}>
        <div className={s.colStack}>
          {view === "hand" ? (
            <>
              {formOpen ? (
                <section className={s.card} data-wood-inv-form="">
                  <div className={s.cardHead}><h2>{editing ? "Edit a board" : "Add wood"}</h2>{adding && !editing && inv.items.length ? <button type="button" className={s.quiet} onClick={() => setAdding(false)}>Close</button> : null}</div>
        <div className={s.row3}>
          <Pick label="Kind" value={(draft.kind ?? "lumber") as StockKind} options={[{ id: "lumber", label: "Lumber" }, { id: "slab", label: "Slab" }, { id: "plywood", label: "Plywood" }, { id: "offcut", label: "Offcut" }]} onChange={(v) => setDraft({ ...draft, kind: v })} />
          <WoodPick label="Wood" name="inv-species" value={draft.species ?? "walnut"} onChange={(v) => v && setDraft({ ...draft, species: v })} />
          <NumField label="How many" value={draft.qty ?? 1} min={1} max={999} onChange={(v) => setDraft({ ...draft, qty: v ?? 1 })} />
        </div>
        <div className={s.row3}>
          {draft.kind === "lumber" || !draft.kind ? <Pick label="Thickness" name="inv-t" value={tIsQuarter ? String(draft.t) : "other"} options={qOpts} onChange={(v) => setDraft(v === "other" ? { ...draft, surfaced: true } : { ...draft, t: Number(v), surfaced: false })} /> : null}
          {draft.kind !== "lumber" || !tIsQuarter ? <LenField label="Thickness" name="inv-thick" value={draft.t ?? 1} min={0.1} max={12} onChange={(v) => setDraft({ ...draft, t: v })} /> : null}
          <LenField label="Width" name="inv-w" value={draft.w ?? 6} min={0.25} max={96} onChange={(v) => setDraft({ ...draft, w: v })} />
          <LenField label="Length" name="inv-l" value={draft.l ?? 96} min={1} max={600} onChange={(v) => setDraft({ ...draft, l: v })} />
        </div>
        <div className={s.row3}>
          <NumField label="What it cost" value={cost.amount} allowEmpty prefix="$" min={0} max={100000} step={0.01} onChange={(v) => setCost({ ...cost, amount: v })} />
          <Pick label="Per" value={cost.per} options={[{ id: "bf", label: "board foot" }, { id: "piece", label: "piece" }, { id: "sheet", label: "sheet" }]} onChange={(v) => setCost({ ...cost, per: v })} />
          <NumField label="Moisture (if metered)" value={draft.mcPct ?? null} allowEmpty suffix="%" min={0} max={60} step={0.5} onChange={(v) => setDraft({ ...draft, mcPct: v })} />
        </div>
        <div className={s.row3}>
          <label className={s.field}><span>Supplier</span><input className={s.input} value={draft.supplier ?? ""} onChange={(e) => setDraft({ ...draft, supplier: e.target.value })} /></label>
          <label className={s.field}><span>Where it is</span><input className={s.input} value={draft.location ?? ""} placeholder="Rack A" onChange={(e) => setDraft({ ...draft, location: e.target.value })} /></label>
          <Pick label="Sawn" value={(draft.sawn ?? "") as "" | "flat" | "quarter" | "rift" | "mixed"} options={[{ id: "", label: "Not known" }, { id: "flat", label: "Flat-sawn" }, { id: "quarter", label: "Quartersawn" }, { id: "rift", label: "Rift-sawn" }, { id: "mixed", label: "Mixed" }]} onChange={(v) => setDraft({ ...draft, sawn: v || null })} />
        </div>
        <div className={s.field}>
          <span>Defects (the cut list works around them)</span>
          <div className={s.chips}>{(draft.defects ?? []).map((d, i) => <span key={i} className={s.chip}>{fmtIn(d.fromIn)}–{fmtIn(d.toIn)}{d.note ? ` ${d.note}` : ""}<button type="button" onClick={() => setDraft({ ...draft, defects: (draft.defects ?? []).filter((_, k) => k !== i) })}>×</button></span>)}</div>
          <div className={s.row3}>
            <LenField label="From (along the board)" value={defFrom} min={0} max={600} onChange={setDefFrom} />
            <LenField label="To" value={defTo} min={0} max={600} onChange={setDefTo} />
            <div className={s.field}><span>&nbsp;</span><button type="button" className={`${s.btn} ${s.small}`} disabled={defTo <= defFrom} onClick={() => setDraft({ ...draft, defects: [...(draft.defects ?? []), { fromIn: defFrom, toIn: defTo, note: "" }] })}>Add a defect</button></div>
          </div>
        </div>
        <Check label="Its size was measured (not estimated from a photo or by eye)" checked={draft.measured !== false} onChange={(v) => setDraft({ ...draft, measured: v })} />
        <div className={s.headActions}>
          <button type="button" className={`${s.btn} ${s.primary}`} onClick={save} data-wood-inv-add="">{editing ? "Save the board" : "Add to inventory"}</button>
          {editing ? <button type="button" className={s.quiet} onClick={() => { setEditing(null); setDraft(blankItem()); }}>Cancel</button> : null}
        </div>
                </section>
              ) : null}
              <section className={s.card} data-wood-inv-list="">
                <div className={s.cardHead}>
                  <h2>Available stock</h2>
                  <div className={s.headActions}>
                    <span className={s.label}>{inv.items.length} lines · {roundTo(totalBf, 1)} bd ft</span>
                    {!formOpen ? <button type="button" className={`${s.btn} ${s.small} ${s.primary}`} onClick={() => setAdding(true)} data-wood-inv-open=""><Plus aria-hidden="true" />Add stock</button> : null}
                  </div>
                </div>
        {inv.items.length ? (
          <div className={s.tableWrap}>
            <table className={s.t}>
              <thead><tr><th>Wood</th><th>Size</th><th className={s.r}>Qty</th><th className={s.r}>Free</th><th>Where</th><th>Cost</th><th>Notes</th><th /></tr></thead>
              <tbody>{inv.items.map((it) => (
                <tr key={it.id} data-wood-inv-row={it.id}>
                  <td><b>{speciesName(it.species)}</b><div className={s.hint}>{it.kind}</div></td>
                  <td>{itemWords(it)}{!it.measured ? <div className={s.tWarn}>size not measured</div> : null}</td>
                  <td className={s.r}>{it.qty}</td>
                  <td className={s.r}>{freeQty(it, null)}</td>
                  <td className={s.soft}>{it.location || "—"}</td>
                  <td className={s.soft}>{it.cost ? `${money(it.cost.amount)} / ${it.cost.per}` : "—"}</td>
                  <td className={s.soft}>{[it.defects.length ? `${it.defects.length} defect${it.defects.length === 1 ? "" : "s"}` : "", it.mcPct !== null ? `${it.mcPct}% MC` : "", ...it.reserved.map((r) => `${r.qty} for ${r.title}`)].filter(Boolean).join(" · ")}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className={`${s.btn} ${s.small}`} onClick={() => { setEditing(it.id); setDraft(it); setCost({ amount: it.cost?.amount ?? null, per: it.cost?.per ?? "bf" }); }}>Edit</button>{" "}
                    {it.reserved.length ? <button type="button" className={`${s.btn} ${s.small}`} onClick={() => setInv({ ...inv, items: inv.items.map((x) => (x.id === it.id ? { ...x, reserved: [] } : x)) })}>Release</button> : null}{" "}
                    <button type="button" className={`${s.btn} ${s.small} ${s.danger}`} onClick={() => setInv({ ...inv, items: inv.items.filter((x) => x.id !== it.id) })}>Remove</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className={s.hint}>No wood yet. Add your boards and the cut list lays parts out on them first, around their defects.</p>}
              </section>
      {offcuts.length ? (
        <section className={s.card} data-wood-offcuts="">
          <div className={s.cardHead}><h2>Offcuts this project leaves</h2><span className={s.label}>{offcuts.length}</span></div>
          <p className={s.soft}>{offcuts.map((o) => `${speciesName(o.species)} ${fmtIn(o.t)} × ${fmtIn(o.w)} × ${fmtIn(o.l)}`).join(" · ")}</p>
          <div className={s.headActions}>
            <button type="button" className={s.btn} data-wood-built="" disabled={!meta.id} onClick={() => {
              // built: the boards set aside for this project are used up, its offcuts come back as offcuts
              const used = new Map<string, number>();
              for (const b of plan.cut.boards) if (b.stockId) used.set(b.stockId, (used.get(b.stockId) ?? 0) + 1);
              const items = inv.items.map((it) => (used.has(it.id) ? { ...it, qty: Math.max(0, it.qty - used.get(it.id)!), reserved: it.reserved.filter((r) => r.projectId !== meta.id) } : it)).filter((it) => it.qty > 0);
              const back = offcuts.map((o) => cleanItem({ id: shortId("o"), kind: "offcut", species: o.species, t: o.t, w: o.w, l: o.l, qty: 1, measured: false, note: `Offcut from ${meta.title || "a project"}`, fromProject: meta.id, addedAt: new Date().toISOString(), reserved: [], defects: [] })).filter((x): x is StockItem => x !== null);
              setInv({ ...inv, items: [...back, ...items] });
            }}>It’s built: take its boards out, add its offcuts</button>
            {!meta.id ? <span className={s.hint}>Save the project first.</span> : <span className={s.hint}>Offcuts come in marked ”not measured” — measure the ones you keep.</span>}
          </div>
        </section>
      ) : null}
            </>
          ) : (
            <section className={s.card} data-wood-inv-buy="">
              <div className={s.cardHead}><h2>To buy for this piece</h2><span className={s.label}>{roundTo(buyBf, 1)} bd ft</span></div>
              <div className={s.list}>
                {plan.cut.buy.length ? plan.cut.buy.map((b) => (
                  <span key={`${b.species}-${b.quarter}`}><b>{b.what}</b> · {b.boards} board{b.boards === 1 ? "" : "s"} · {b.bf} bd ft · {b.pay !== null ? `about ${money(b.pay)} at the yard (reference)${b.cost !== null && b.cost < b.pay ? `; this job carries ${money(b.cost)}` : ""}` : "price needed"}<br /><span className={s.hint}>{b.note}</span></span>
                )) : <span className={s.hint}>Nothing — it all comes from your boards.</span>}
              </div>
            </section>
          )}
        </div>
        <section className={s.card} data-wood-inv-summary="">
          <div className={s.cardHead}><h2>{meta.title || plan.design.title}</h2></div>
          <p className={s.soft}>{speciesName(plan.design.species)} · rough lumber volume</p>
          <div className={s.kvs}>
            <div className={s.kv}><span>Design requirement</span><b>{roundTo(plan.cut.chargedBf, 1)} bd ft</b></div>
            <div className={s.kv}><span>On your racks</span><b>{roundTo(totalBf, 1)} bd ft</b></div>
            <div className={s.kv}><span>To buy, in whole boards</span><b>{roundTo(buyBf, 1)} bd ft</b></div>
          </div>
          <p className={s.hint}>The requirement carries the cut plan’s waste ({pctWords(plan.cut.wastePct, 0)}). Check board sizes, grain and defects against the cut list.</p>
          <div><button type="button" className={s.btn} onClick={goCut} data-wood-open-cut=""><Ruler aria-hidden="true" />Open cut list</button></div>
        </section>
      </div>
    </div>
  );
}

// ── Wood library ─────────────────────────────────────────────────────────────────────────────────────────────

export function LibraryTab({ design, update, shop, inv }: { design: WoodDesign; update: Update; shop: ShopProfile; inv: Inventory }) {
  const [q, setQ] = React.useState("");
  const [cmp, setCmp] = React.useState<string[]>(() => [design.species, "white-oak", "cherry"].filter((v, i, a) => a.indexOf(v) === i));
  const climate = climateOf(shop.setup.climateId);
  const list = SPECIES.filter((x) => !q.trim() || `${x.name} ${x.uses}`.toLowerCase().includes(q.toLowerCase()));
  const rows = React.useMemo(() => cmp.map((id) => {
    const p = planProject({ ...design, species: id, ...(design.kind === "board" ? { board: { ...design.board, woods: design.board.woods.map((w, i) => (i === 0 || w === design.species ? id : w)) } } : {}) }, shop, inv, null);
    return { id, p };
  }), [cmp, design, shop, inv]);
  return (
    <div className={s.section} data-wood-library-tab="">
      <SectionHead title="Wood library" sub="The woods the studio knows, with the handbook’s figures — and this design worked out in each." />
      <section className={s.card} data-wood-compare="">
        <div className={s.cardHead}><h2>This design in other woods</h2><span className={s.label}>the whole plan, worked out for each</span></div>
        <div className={s.tableWrap}>
          <table className={s.t}>
            <thead><tr><th>Wood</th><th className={s.r}>Wood cost</th><th className={s.r}>Total cost</th><th className={s.r}>Profit</th><th className={s.r}>Weight</th><th>Hardness</th><th>Moves</th><th /></tr></thead>
            <tbody>{rows.map(({ id, p }) => {
              const sp = speciesOf(id);
              const mv = p.checks.find((c) => c.id === "move-top");
              const w = p.model.parts.reduce((a, x) => a + (x.material === "wood" ? (x.t * x.w * x.l * x.qty * (densityLbFt3(speciesOf(x.species)) ?? 40)) / 1728 : 0), 0);
              return (
                <tr key={id}>
                  <td><i className={s.swatch} style={{ background: sp?.look.early, marginRight: 6 }} /><b>{speciesName(id)}</b></td>
                  <td className={s.r}>{money(p.money.byGroup.materials)}</td>
                  <td className={s.r}>{money(p.money.totalCost)}</td>
                  <td className={s.r}>{p.money.profit !== null ? money(p.money.profit) : "—"}</td>
                  <td className={s.r}>{roundTo(w, 0)} lb</td>
                  <td>{hardnessWord(sp ?? null) ?? "not listed"}</td>
                  <td className={s.soft}>{mv ? mv.title.replace(/^The top moves about /, "").replace(/ across.*$/, "") : sp ? stabilityWord(sp) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{id !== design.species ? <button type="button" className={`${s.btn} ${s.small}`} onClick={() => update((d) => { d.species = id; })}>Use it</button> : <span className={s.label}>Now</span>}{" "}{cmp.length > 1 ? <button type="button" className={s.quiet} onClick={() => setCmp(cmp.filter((x) => x !== id))}>×</button> : null}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <div style={{ maxWidth: 320 }}><WoodPick label="Compare another" value={null} allowNone onChange={(v) => v && !cmp.includes(v) && setCmp([...cmp, v].slice(-5))} /></div>
        <p className={s.hint}>Wood costs use your prices, else the reference list ({REF_PRICE_SOURCE.retailer}, {REF_PRICE_SOURCE.readOn}). Switch the 3D to see each wood: Use it, then Design.</p>
      </section>

      <section className={s.card} data-wood-library="">
        <div className={s.cardHead}><h2>Every wood</h2><span className={s.label}>{SPECIES.length} woods</span></div>
        <label className={s.field}><span>Find</span><input className={s.input} value={q} placeholder="walnut, outdoor, cutting board…" onChange={(e) => setQ(e.target.value)} /></label>
        <div className={s.tableWrap}>
          <table className={s.t}>
            <thead><tr><th>Wood</th><th className={s.r}>Janka</th><th className={s.r}>Weight</th><th>Stability</th><th className={s.r}>36 in. top moves</th><th>Cutting board</th><th className={s.r}>Reference 4/4</th><th>Good for</th></tr></thead>
            <tbody>{list.map((x) => {
              const mv = seasonalMove(x.id, 36, "flat", climate, shop.setup.shopMcPct);
              const d = densityLbFt3(x);
              return (
                <tr key={x.id} data-wood-species-row={x.id}>
                  <td><i className={s.swatch} style={{ background: x.look.early, marginRight: 6 }} /><b>{x.name}</b><div className={s.hint}>{x.origin === "imported" ? "imported" : x.group}</div></td>
                  <td className={s.r}>{x.janka !== null ? `${x.janka} lbf` : "not listed"}</td>
                  <td className={s.r}>{d !== null ? `${roundTo(d, 0)} lb/ft³` : "—"}</td>
                  <td>{stabilityWord(x)}</td>
                  <td className={s.r}>{mv ? fmtIn(mv.totalIn) : "—"}</td>
                  <td className={x.board === "good" ? s.tOk : x.board === "avoid" ? s.tRisk : s.tWarn}>{x.board === "good" ? "good" : x.board === "avoid" ? "avoid" : "with care"}</td>
                  <td className={s.r}>{x.price?.q4 !== null && x.price?.q4 !== undefined ? `$${x.price.q4.toFixed(2)}` : "—"}</td>
                  <td className={s.soft}>{x.uses}<details><summary className={s.hint}>Working, finishing, cautions</summary><p className={s.hint}>{x.working} {x.finishing} {x.cautions}</p></details></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <p className={s.hint}>Shrinkage, movement coefficients, specific gravity, strength and Janka hardness: {WOOD_DATA_SOURCE.name}, {WOOD_DATA_SOURCE.tables}. Movement for a 36 in. flat-sawn top, {climate.label.toLowerCase()}: {roundTo(emcPct(climate.rhLowPct), 1)}–{roundTo(emcPct(climate.rhHighPct), 1)}% moisture content through the year. Reference prices: {REF_PRICE_SOURCE.retailer}, {REF_PRICE_SOURCE.readOn} ({REF_PRICE_SOURCE.basis}) — a reference, never a live price.</p>
      </section>
    </div>
  );
}

export type { WoodProject };