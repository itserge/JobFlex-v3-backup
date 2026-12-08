"use client";

// WOOD STUDIO · CUT LIST & DRAWINGS, BUILD PLAN, PROFIT (2026-11-20). Three views of the same plan (lib/wood/plan):
// what to cut from which board (and what to buy), how to build it in this shop and how long it takes, and what it
// costs against what it sells for.

import * as React from "react";
import type { planProject } from "@/lib/wood/plan";
import { suggestions } from "@/lib/wood/plan";
import type { ShopProfile } from "@/lib/wood/machines";
import type { Inventory, StockItem } from "@/lib/wood/inventory";
import { cutRows } from "@/lib/wood/cutlist";
import { PHASES } from "@/lib/wood/operations";
import { MONEY_GROUPS, compareActual, type MoneyLine } from "@/lib/wood/money";
import { boardSvg, cutListCsv, cutPlanSvg, piecesDxf, viewSvg, views } from "@/lib/wood/drawings";
import { speciesName } from "@/lib/wood/species";
import { fmtIn, minutesWords, money, pctWords, roundTo } from "@/lib/wood/units";
import { whenWords } from "@/lib/wood/schedule";
import { saveWoodActuals } from "@/actions/woodStudio";
import type { WoodProject } from "@/lib/wood/store";
import { Wood3D } from "./wood-3d";
import { ArrowLeft, Download, Layers } from "lucide-react";
import { guideFor } from "@/lib/wood/guide";
import { BuildGuide } from "./wood-guide";
import { Note, NumField, SectionHead, download } from "./wood-fields";
import type { Update } from "./wood-studio";
import s from "./wood-studio.module.css";

type Plan = ReturnType<typeof planProject>;
type Meta = { id: string | null; title: string; rev: number; revisions: WoodProject["revisions"]; actuals: WoodProject["actuals"]; estLaborHours: number | null };

const slug = (t: string) => (t || "wood-studio").replace(/[^\w-]+/g, "-").toLowerCase();

// ── Cut list & drawings ──────────────────────────────────────────────────────────────────────────────────────

export function CutTab({ plan, inv, setInv, meta, invStatus, goInventory }: { plan: Plan; inv: Inventory; setInv: (i: Inventory) => void; meta: Meta; invStatus: string; goInventory: () => void }) {
  const rows = cutRows(plan.cut, plan.model);
  const vs = React.useMemo(() => views(plan.model), [plan.model]);
  const stockBoards = plan.cut.boards.filter((b) => b.source === "stock");
  const reserve = () => {
    if (!meta.id) return;
    const need = new Map<string, number>();
    for (const b of stockBoards) if (b.stockId) need.set(b.stockId, (need.get(b.stockId) ?? 0) + 1);
    setInv({ ...inv, items: inv.items.map((it): StockItem => (need.has(it.id) ? { ...it, reserved: [...it.reserved.filter((r) => r.projectId !== meta.id), { projectId: meta.id!, title: meta.title || plan.design.title, qty: need.get(it.id)! }] } : it)) });
  };
  const reserved = meta.id ? inv.items.some((it) => it.reserved.some((r) => r.projectId === meta.id)) : false;
  // one panel, three views of the same cut plan (2026-11-25, the owner's design): the parts, the boards, the drawings
  const [show, setShow] = React.useState<"parts" | "boards" | "drawings">("parts");
  const buyBf = plan.cut.buy.reduce((a, b) => a + b.bf, 0);
  return (
    <div className={s.section} data-wood-cut="">
      <SectionHead title="Cut list & drawings" sub={`Finished dimensions for ${plan.design.title || "this piece"}.`}>
        {show === "parts" ? <button type="button" className={s.btn} onClick={() => download(`${slug(plan.design.title)}-cut-list.csv`, cutListCsv(plan.cut, plan.model), "text/csv")}><Download aria-hidden="true" />Cut list · CSV</button> : null}
        {show === "boards" ? (
          <>
            <button type="button" className={s.btn} onClick={() => download(`${slug(plan.design.title)}-boards.svg`, cutPlanSvg(plan.cut), "image/svg+xml")}><Download aria-hidden="true" />Diagrams · SVG</button>
            <button type="button" className={s.btn} data-wood-dxf="" onClick={() => download(`${slug(plan.design.title)}-parts.dxf`, piecesDxf(plan.cut), "application/dxf")}><Download aria-hidden="true" />Part outlines · DXF</button>
          </>
        ) : null}
        {show === "drawings" ? <button type="button" className={s.btn} onClick={() => download(`${slug(plan.design.title)}-drawings.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${vs.length * 420}">${vs.map((v, i) => `<g transform="translate(0 ${i * 420})">${viewSvg(v, 600).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>`).join("")}</svg>`, "image/svg+xml")}><Download aria-hidden="true" />Drawings · SVG</button> : null}
      </SectionHead>
      <div className={s.cols}>
        <section className={s.card} data-wood-cutlist="">
          <div className={s.cardHead}>
            <h2>{show === "parts" ? "Part schedule" : show === "boards" ? "Cutting diagrams" : "Drawings"}</h2>
            <div className={s.seg} role="group" aria-label="What to show" data-wood-cut-show="">
              <button type="button" aria-pressed={show === "parts"} onClick={() => setShow("parts")} data-value="parts">Parts</button>
              <button type="button" aria-pressed={show === "boards"} onClick={() => setShow("boards")} data-value="boards">Boards</button>
              <button type="button" aria-pressed={show === "drawings"} onClick={() => setShow("drawings")} data-value="drawings">Drawings</button>
            </div>
          </div>
          {show === "parts" ? (
            <>
        <div className={s.tableWrap}>
          <table className={s.t}>
            <thead><tr><th>Part</th><th>Name</th><th>Wood</th><th className={s.r}>Qty</th><th className={s.r}>Finished T × W × L</th><th className={s.r}>Cut at</th><th>From</th><th>Note</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <td><span className={s.lab}>{r.label}</span></td>
                  <td><b>{r.name}</b></td>
                  <td>{speciesName(r.species)}</td>
                  <td className={s.r}>{r.qty}</td>
                  <td className={s.r}>{fmtIn(r.t)} × {fmtIn(r.w)} × {fmtIn(r.l)}</td>
                  <td className={s.r}>{fmtIn(r.cutW)} × {fmtIn(r.cutL)}</td>
                  <td>{r.quarter ?? (r.part?.material === "plywood" ? "plywood" : "glue up")}</td>
                  <td className={s.soft}>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
              <div><span className={`${s.stamp} ${plan.cut.verified ? s.tOk : s.tWarn}`}>{plan.cut.verified ? "Laid out on your measured boards" : "Approximate layout"}</span></div>
        {plan.model.parts.filter((p) => p.bought).length ? <p className={s.hint}>Bought, not cut: {plan.model.parts.filter((p) => p.bought).map((p) => `${p.qty} × ${p.name.toLowerCase()}`).join(", ")}.</p> : null}
        {plan.cut.unplaced.map((u) => <Note key={u.piece.id} tone="risk" title={`${u.piece.label} · ${u.piece.name}`}>{u.why}</Note>)}
        {plan.cut.assumptions.map((a) => <p key={a} className={s.hint}>{a}</p>)}
            </>
          ) : null}
          {show === "boards" ? (
            <div className={s.colStack} data-wood-diagrams="">
        <p className={s.hint}>Grey: the checked ends cut off. Red hatching: defects you marked. Each part is drawn at its cut size, its label as in the cut list. The DXF holds each part’s outline at full size for a CNC or laser program — outlines only, no tool paths.</p>
        <div className={s.boards}>
          {plan.cut.boards.map((b) => <div key={b.id} className={s.boardSvg} dangerouslySetInnerHTML={{ __html: boardSvg(b) }} />)}
        </div>
            </div>
          ) : null}
          {show === "drawings" ? (
            <div className={s.grid3} data-wood-drawings="">
          {vs.map((v) => <div key={v.name} className={s.boardSvg} dangerouslySetInnerHTML={{ __html: viewSvg(v, 560) }} />)}
            </div>
          ) : null}
        </section>
        <section className={s.card} data-wood-buy="">
          <div className={s.cardHead}><h2>Lumber requirements</h2></div>
          <div className={s.kvs}>
            <div className={s.kv}><span>Finished volume</span><b>{roundTo(plan.cut.partsBf, 1)} bd ft</b></div>
            <div className={s.kv}><span>Waste</span><b>{pctWords(plan.cut.wastePct, 0)}</b></div>
            <div className={s.kv}><span>Rough with waste</span><b>{roundTo(plan.cut.chargedBf, 1)} bd ft</b></div>
            <div className={s.kv}><span>To buy, in whole boards</span><b>{roundTo(buyBf, 1)} bd ft</b></div>
          </div>
          <div className={s.list}>
            <h3>From your inventory</h3>
            {stockBoards.length ? stockBoards.map((b) => <span key={b.id} className={s.soft}>{b.id} · {speciesName(b.species)} {b.label}</span>) : <span className={s.hint}>None of your boards fits — add yours under Wood inventory.</span>}
            {stockBoards.length && meta.id ? <div className={s.headActions}><button type="button" className={`${s.btn} ${s.small}`} disabled={reserved} onClick={reserve} data-wood-reserve="">{reserved ? "Set aside for this project" : "Set these boards aside for this project"}</button><span className={s.hint}>{invStatus}</span></div> : stockBoards.length ? <span className={s.hint}>Save the project to set its boards aside.</span> : null}
          </div>
          <div className={s.list}>
            <h3>To buy</h3>
            {plan.cut.buy.length ? plan.cut.buy.map((b) => (
              <span key={`${b.species}-${b.quarter}`}><b>{b.what}</b> · {b.boards} board{b.boards === 1 ? "" : "s"} · {b.bf} bd ft · {b.pay !== null ? `about ${money(b.pay)} at the yard (reference)${b.cost !== null && b.cost < b.pay ? `; this job carries ${money(b.cost)}` : ""}` : "price needed"}<br /><span className={s.hint}>{b.note}</span></span>
            )) : <span className={s.hint}>Nothing — it all comes from your boards.</span>}
          </div>
          <div><button type="button" className={s.btn} onClick={goInventory} data-wood-open-inventory=""><Layers aria-hidden="true" />Open the wood inventory</button></div>
        </section>
      </div>
    </div>
  );
}

// ── Build plan ───────────────────────────────────────────────────────────────────────────────────────────────

export function BuildTab({ plan, shop, labels, projectId, goDesign, goShop }: { plan: Plan; shop: ShopProfile; labels: Map<string, string>; projectId: string | null; goDesign: () => void; goShop: () => void }) {
  // the guide first (2026-11-24): one step at a time, animated, in a beginner's words; the full plan one tap away
  const [view, setView] = React.useState<"guide" | "plan">("guide");
  const guide = React.useMemo(() => guideFor(plan), [plan]);
  const stages = guide.reduce((a, g) => a + g.stages.length, 0);
  return (
    <div className={s.section}>
      <SectionHead title="How to build it" sub={`${plan.design.title || "This piece"} · ${guide.length} operation${guide.length === 1 ? "" : "s"} · ${stages} illustrated stage${stages === 1 ? "" : "s"}`}>
        <button type="button" className={s.btn} onClick={goDesign} data-wood-back-design=""><ArrowLeft aria-hidden="true" />Back to design</button>
      </SectionHead>
      <div className={`${s.seg} ${s.segSolid}`} role="group" aria-label="How to show the plan" data-wood-build-view="">
        <button type="button" aria-pressed={view === "guide"} onClick={() => setView("guide")} data-wood-view="guide">Step by step (animated)</button>
        <button type="button" aria-pressed={view === "plan"} onClick={() => setView("plan")} data-wood-view="plan">Full plan &amp; schedule</button>
      </div>
      {view === "guide" ? <BuildGuide plan={plan} guide={guide} labels={labels} projectId={projectId} goShop={goShop} /> : <FullPlan plan={plan} shop={shop} labels={labels} />}
    </div>
  );
}

function FullPlan({ plan, shop, labels }: { plan: Plan; shop: ShopProfile; labels: Map<string, string> }) {
  const [explode, setExplode] = React.useState(0.6);
  const slots = new Map(plan.sched.slots.map((x) => [x.stepId, x]));
  const span = Math.max(1, plan.sched.elapsedMin);
  const r = plan.ready;
  let n = 0;
  return (
    <div className={s.section}>
      <section className={s.card} data-wood-ready="">
        <div className={s.cardHead}>
          <h2>Can your shop build it?</h2>
          <span className={`${s.stamp} ${r.ready ? s.tOk : r.blocked.length ? s.tRisk : s.tWarn}`} data-wood-ready-state={r.ready ? "ready" : r.blocked.length ? "blocked" : "confirm"}>{r.ready ? "Ready for production" : r.blocked.length ? `${r.blocked.length} step${r.blocked.length === 1 ? "" : "s"} blocked` : `${r.confirm.length} to confirm`}</span>
        </div>
        {r.blocked.map((st) => <Note key={st.id} tone="risk" title={st.title}>{st.unblock.length ? st.unblock.join(" · Or: ") : st.choice.words}. Or send this step out to a shop that has the machine.</Note>)}
        {r.confirm.map((st) => <Note key={st.id} tone="warn" title={st.title}>{st.choice.words}</Note>)}
        {r.ready ? <p className={s.soft}>Every step has a way in your shop, on figures you entered or confirmed.</p> : <p className={s.hint}>A plan is ready for production only when every step can be done on a machine whose limits you entered or confirmed — fill them in under My woodshop.</p>}
        <div className={s.facts}>
          <div className={s.fact}><span>Labor</span><b>{roundTo(plan.sched.laborMin / 60, 1)} h</b><span>every person’s time</span></div>
          <div className={s.fact}><span>Elapsed</span><b>{plan.sched.days} days</b><span>{plan.sched.workDays} working days</span></div>
          <div className={s.fact}><span>Waiting</span><b>{roundTo(plan.sched.waitMin / 60, 0)} h</b><span>glue, finish, epoxy</span></div>
          <div className={s.fact}><span>People</span><b>{shop.workers.length}</b><span>{plan.sched.byWorker.map((w) => `${w.worker.name} ${roundTo(w.minutes / 60, 1)} h`).join(" · ")}</span></div>
        </div>
        <p className={s.hint}>Labor hours are what the job costs; elapsed days are how long it takes — work Monday to Friday from 8:00, waits run day and night. A second person helps only by doing another step at the same time, never by making one step go twice as fast. Minutes are estimates at an {shop.skill === "pro" ? "experienced" : shop.skill === "beginner" ? "unhurried beginner's" : "intermediate"} pace{shop.timeFactor !== 1 ? `, times your own factor ${shop.timeFactor}` : ""}.</p>
      </section>

      <section className={s.card} data-wood-assembly="">
        <div className={s.cardHead}><h2>How it goes together</h2><label className={s.check}>Pull apart <input type="range" min={0} max={1} step={0.05} value={explode} onChange={(e) => setExplode(Number(e.target.value))} aria-label="Pull the parts apart" style={{ width: 160 }} /></label></div>
        <Wood3D model={plan.model} design={plan.design} labels={labels} explode={explode} backdrop="studio" quality="work" ariaLabel="The parts pulled apart" />
      </section>

      <div className={s.steps} data-wood-steps="">
        {PHASES.map((ph) => {
          const list = plan.steps.filter((x) => x.phase === ph.id);
          if (!list.length) return null;
          return (
            <React.Fragment key={ph.id}>
              <div className={s.phase}>{ph.label}</div>
              {list.map((st) => {
                n++;
                const sl = slots.get(st.id);
                const tone = st.choice.state === "ok" ? s.tOk : st.choice.state === "confirm" ? s.tWarn : s.tRisk;
                return (
                  <div key={st.id} className={s.step} data-wood-step={st.id} data-state={st.choice.state}>
                    <span className={`${s.sn} ${tone}`}>{n}</span>
                    <div style={{ minWidth: 0 }}>
                      <h4>{st.title}</h4>
                      <div className={s.way}>{st.choice.way ? st.choice.way.label : st.choice.words}{st.choice.aboveSkill ? " · harder than your level" : ""}{st.people > 1 ? ` · ${shop.workers.length > 1 ? "two people" : "needs a second pair of hands"}` : ""}</div>
                      {sl ? <div className={s.gantt} aria-hidden="true"><i style={{ left: `${(sl.start / span) * 100}%`, width: `${Math.max(0.6, ((sl.end - sl.start) / span) * 100)}%` }} />{st.waitMin ? <i data-wait="" style={{ left: `${(sl.end / span) * 100}%`, width: `${Math.min(100 - (sl.end / span) * 100, (st.waitMin / span) * 100)}%` }} /> : null}</div> : null}
                    </div>
                    <div className={s.time}>
                      <b>{minutesWords(st.laborMin)}</b>
                      {st.waitMin ? <div className={s.tWarn}>then wait {minutesWords(st.waitMin)}</div> : null}
                      {sl ? <div className={s.hint}>{whenWords(sl.start)}</div> : null}
                    </div>
                    <details>
                      <summary>How</summary>
                      <div style={{ display: "grid", gap: 6, paddingTop: 4 }}>
                        <p>{st.detail}</p>
                        {st.parts ? <p className={s.hint}>Parts: {st.parts}</p> : null}
                        {st.settings.length ? <p className={s.mono}>{st.settings.join(" · ")}</p> : null}
                        {st.waitWhy ? <p className={s.hint}>Wait: {st.waitWhy}.{st.waitSource?.url ? <> <a href={st.waitSource.url} target="_blank" rel="noopener noreferrer">The maker’s sheet</a></> : null}</p> : null}
                        {st.safety.map((x) => <Note key={x} tone="warn" title="Safety">{x}</Note>)}
                        {st.choice.results.length > 1 ? <p className={s.hint}>Other ways: {st.choice.results.filter((x) => x.way.id !== st.choice.way?.id).map((x) => `${x.way.label} (${x.state === "ok" ? "you can" : x.state === "confirm" ? "to confirm" : `needs ${x.needs.filter((q) => q.state === "missing").map((q) => q.words).join(", ")}`})`).join("; ")}.</p> : null}
                      </div>
                    </details>
                  </div>
                );
              })}
            </React.Fragment>
          );
        })}
      </div>
      <p className={s.hint}>Safety notes are reminders, not a complete safe procedure: follow each machine’s manual and your own judgement.</p>
    </div>
  );
}

// ── Profit ───────────────────────────────────────────────────────────────────────────────────────────────────

export function ProfitTab({ plan, shop, setShop, inv, update, meta, setMeta, shopStatus }: { plan: Plan; shop: ShopProfile; setShop: (s: ShopProfile) => void; inv: Inventory; update: Update; meta: Meta; setMeta: React.Dispatch<React.SetStateAction<Meta>>; shopStatus: string }) {
  const m = plan.money;
  const sug = React.useMemo(() => suggestions(plan, shop, inv, meta.id), [plan, shop, inv, meta.id]);
  const setPrice = (key: string, v: number | null) => {
    const prices = { ...shop.prices };
    if (v === null) delete prices[key];
    else prices[key] = v;
    setShop({ ...shop, prices });
  };
  const [act, setAct] = React.useState(meta.actuals ?? { laborHours: null, materials: null, other: null, price: plan.design.sell.price, finishedAt: null, note: "" });
  const [pace, setPace] = React.useState<number | null>(null);
  const [saving, setSaving] = React.useState("");
  const cmp = meta.actuals ? compareActual(m, meta.actuals) : null;
  return (
    <div className={s.section}>
      <SectionHead title="Profit" sub="What the job costs against what it sells for, before production.">
        <span className={`${s.stamp} ${m.complete ? s.tOk : s.tWarn}`}>{m.complete ? "Every cost priced" : `${m.missing.length} cost${m.missing.length === 1 ? "" : "s"} not priced`}</span>
      </SectionHead>
      <div className={s.cols}>
        <section className={s.card} data-wood-lines="">
          <div className={s.cardHead}><h2>Cost breakdown</h2><span className={s.hint}>{shopStatus}</span></div>
        <div className={s.tableWrap}>
          <table className={s.t}>
            <thead><tr><th>What</th><th>How much</th><th>Price from</th><th className={s.r}>Amount</th></tr></thead>
            <tbody>
              {MONEY_GROUPS.map((g) => {
                const ls = m.lines.filter((l) => l.group === g.id);
                if (!ls.length) return null;
                return (
                  <React.Fragment key={g.id}>
                    <tr><td colSpan={4} className={s.label} style={{ paddingTop: 12 }}>{g.label} · {money(m.byGroup[g.id])}</td></tr>
                    {ls.map((l, i) => <LineRow key={`${l.name}-${i}`} l={l} shop={shop} setPrice={setPrice} />)}
                  </React.Fragment>
                );
              })}
              <tr className={s.total}><td colSpan={3}>Total estimated cost{m.complete ? "" : " (priced lines only)"}</td><td className={s.r}>{money(m.totalCost)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className={s.hint}>Labor comes from the build plan’s hours at each person’s own rate (My woodshop → People). Overhead, contingency, waste and supplies are your own figures (My woodshop → Money). A price typed here is kept in your shop’s price book for every project.</p>
        </section>
        <div className={s.colStack}>
          <section className={s.card} data-wood-profit="">
            <div className={s.cardHead}><h2>Selling price</h2></div>
            <div className={s.row2}>
          <NumField label="Selling price, each" value={plan.design.sell.price} allowEmpty prefix="$" min={0} max={1000000} step={0.01} onChange={(v) => update((d) => { d.sell.price = v; })} />
          <NumField label="Target margin" name="target" value={shop.money.targetMarginPct} min={0} max={95} suffix="%" onChange={(v) => setShop({ ...shop, money: { ...shop.money, targetMarginPct: v ?? 30 } })} />
            </div>
            <div className={s.kvs}>
              <div className={s.kv}><span>Price for that margin{m.qty > 1 ? ", each" : ""}</span><b data-wood-target-price="">{m.priceForTarget !== null ? money(m.priceForTarget) : "—"}</b></div>
              <div className={s.kv}><span>Selling price{m.qty > 1 ? ` · ${m.qty}` : ""}</span><b>{m.revenue !== null ? money(m.revenue) : "—"}</b></div>
              <div className={s.kv}><span>Estimated cost</span><b data-wood-total="">{money(m.totalCost)}</b></div>
              <div className={s.kv}><span>Profit</span><b className={m.profit !== null && m.profit < 0 ? s.tRisk : s.tOk} data-wood-profit-value="">{m.profit !== null ? money(m.profit) : "—"}</b></div>
              <div className={s.kv}><span>Margin{m.markup !== null ? ` · markup ${pctWords(m.markup)}` : ""}</span><b data-wood-margin="">{m.margin !== null ? pctWords(m.margin) : "—"}</b></div>
            </div>
        {m.warnings.map((w) => <Note key={w.text} tone={w.tone === "rose" ? "risk" : "warn"} title={w.text} />)}
            <p className={s.hint}>Price for that margin = cost ÷ (1 − {roundTo(m.targetMargin, 2)}). Total estimated cost = materials + labor + equipment + consumables + hardware + overhead + outsourcing + contingency. Profit = selling price − cost. Gross project margin = profit ÷ selling price (shown only with a price). Markup = profit ÷ cost. This is the job’s gross margin, not the business’s net profit.</p>
          </section>
      {sug.length ? (
        <section className={s.card} data-wood-suggestions="">
          <div className={s.cardHead}><h2>To improve the margin</h2><span className={s.label}>each worked out on the whole plan</span></div>
          {sug.map((x) => (
            <div key={x.id} className={s.machineHead}>
              <div style={{ minWidth: 0 }}><b>{x.title}</b><div className={s.hint}>{x.text}</div></div>
              <span style={{ display: "flex", gap: 10, alignItems: "center" }}>{x.gain !== null ? <b className={s.tOk}>+{money(x.gain)}</b> : null}<button type="button" className={`${s.btn} ${s.small}`} data-wood-apply={x.id} onClick={() => update((d) => { const next = x.patch(JSON.parse(JSON.stringify(d))); Object.assign(d, next); })}>Apply</button></span>
            </div>
          ))}
        </section>
      ) : null}
        </div>
      </div>

      <section className={s.card} data-wood-actuals="">
        <div className={s.cardHead}><h2>Estimated against actual</h2><span className={s.label}>after it is built</span></div>
        {!meta.id ? <p className={s.hint}>Save the project first.</p> : (
          <>
            <div className={s.row4}>
              <NumField label="Actual labor" value={act.laborHours} allowEmpty suffix="h" min={0} max={10000} step={0.25} onChange={(v) => setAct({ ...act, laborHours: v })} />
              <NumField label="Actual materials" value={act.materials} allowEmpty prefix="$" min={0} max={1000000} step={0.01} onChange={(v) => setAct({ ...act, materials: v })} />
              <NumField label="Other actual costs" value={act.other} allowEmpty prefix="$" min={0} max={1000000} step={0.01} onChange={(v) => setAct({ ...act, other: v })} />
              <NumField label="Sold for" value={act.price} allowEmpty prefix="$" min={0} max={1000000} step={0.01} onChange={(v) => setAct({ ...act, price: v })} />
            </div>
            <div className={s.headActions}>
              <button type="button" className={`${s.btn} ${s.primary}`} onClick={async () => {
                setSaving("Saving…");
                const r = await saveWoodActuals(meta.id!, { ...act, finishedAt: act.finishedAt ?? new Date().toISOString() }, m.laborHours);
                if (!r.ok) return setSaving(r.error);
                setMeta((x) => ({ ...x, actuals: r.project.actuals, estLaborHours: r.project.estLaborHours }));
                setPace(r.pace);
                setSaving("Saved");
              }}>Save the actuals</button>
              <span className={s.hint}>{saving}</span>
            </div>
            {cmp ? (
              <div className={s.tableWrap}>
                <table className={s.t}>
                  <thead><tr><th /><th className={s.r}>Estimated</th><th className={s.r}>Actual</th><th className={s.r}>Difference</th></tr></thead>
                  <tbody>{cmp.rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className={s.r}>{r.est === null ? "—" : r.name.includes("hours") || r.name.includes("%") ? r.est : money(r.est)}</td><td className={s.r}>{r.act === null ? "—" : r.name.includes("hours") || r.name.includes("%") ? r.act : money(r.act)}</td><td className={s.r}>{r.diff === null ? "—" : `${r.diff > 0 ? "+" : ""}${r.name.includes("hours") || r.name.includes("%") ? r.diff : money(r.diff)}`}</td></tr>)}</tbody>
                </table>
              </div>
            ) : null}
            {pace !== null ? <Note tone="info" title={`Your finished jobs took ${pace}× the time book on average`}><button type="button" className={`${s.btn} ${s.small}`} onClick={() => setShop({ ...shop, timeFactor: pace })}>Use {pace}× for future estimates</button></Note> : <p className={s.hint}>With two or more finished jobs, the studio offers your own pace for future estimates — you decide whether to use it.</p>}
          </>
        )}
      </section>
    </div>
  );
}

function LineRow({ l, shop, setPrice }: { l: MoneyLine; shop: ShopProfile; setPrice: (k: string, v: number | null) => void }) {
  const tag = { inventory: "your inventory", yours: "your price", reference: "reference list", needed: "price needed", computed: "worked out" }[l.from];
  return (
    <tr data-wood-line={l.from}>
      <td><b>{l.name}</b>{l.note ? <div className={s.hint}>{l.note}</div> : null}</td>
      <td className={s.soft}>{l.qty}</td>
      <td className={l.from === "needed" ? s.tWarn : l.from === "reference" ? s.tInfo : s.soft}>{tag}</td>
      <td className={s.r}>
        {l.amount !== null ? money(l.amount) : l.key ? (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input className={s.input} style={{ width: 90 }} inputMode="decimal" placeholder="$" aria-label={`Your price ${l.unitWords ?? ""} for ${l.name}`} data-wood-price-key={l.key} onKeyDown={(e) => { if (e.key === "Enter") { const v = Number((e.target as HTMLInputElement).value.replace(/[$,]/g, "")); if (Number.isFinite(v) && v >= 0) setPrice(l.key!, v); } }} onBlur={(e) => { const t = e.target.value.trim(); if (!t) return; const v = Number(t.replace(/[$,]/g, "")); if (Number.isFinite(v) && v >= 0) setPrice(l.key!, v); }} />
            <span className={s.hint}>{l.unitWords}</span>
          </span>
        ) : "—"}
        {l.key && shop.prices[l.key] !== undefined ? <div><button type="button" className={s.quiet} onClick={() => setPrice(l.key!, null)}>clear your price</button></div> : null}
      </td>
    </tr>
  );
}
