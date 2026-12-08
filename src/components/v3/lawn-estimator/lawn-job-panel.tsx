"use client";
// THE JOB AND ITS PRICES (lawn estimator, 2026-11-17 — owner: "they just need it as simple as possible, to see the
// pricing, and they can adjust it as well. And if it's just a one-time job, they should understand this. Or if they
// want to offer the plan like a weekly"). Two cards ask what the job is — a one-time job or a regular service — each
// with its price already on it; under them, what's included, every price with a − and a + and a box to type over;
// the ground to clear asks what stands on it; the sum is in the job's colour.
import * as React from "react";
import { Axe, Check, ChevronDown, Droplets, Fence, Flower2, Home, Layers, Leaf, Mountain, Repeat, Scissors, ShieldCheck, ShowerHead, Shovel, Shrub, Snowflake, Sparkles, SprayCan, Sprout, TreePine, Waves, Wind, Zap } from "lucide-react";
import s from "./lawn.module.css";
import { MOWERS, type JobType, type LawnQuote, type LawnSettings, type Mower, type PricedService, type ServiceId, type ServiceOptions } from "@/lib/lawn/pricing";
import { stepPrice, typedPrice, type JobTotals } from "@/lib/lawn/job";
import { saveLawnSettings } from "@/actions/lawnEstimator";
import type { Words } from "./words";
import { ClearingBox } from "./lawn-clearing";
import { GravelBox, RoofBox } from "./lawn-work-boxes";
import type { ClearingRead } from "@/lib/lawn/clearing";

export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 || Number.isInteger(n) ? 0 : 2 });

/** A number that runs to its new value instead of jumping (a third of a second; at once for reduced motion). */
export function useCountUp(target: number): number {
  const [v, setV] = React.useState(target);
  const at = React.useRef(target);
  React.useEffect(() => {
    const a = at.current;
    if (a === target) return;
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = still ? 1 : Math.min(1, (t - t0) / 320);
      const x = a + (target - a) * (1 - (1 - k) ** 3);
      at.current = k === 1 ? target : x;
      setV(at.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}
export function Money({ n }: { n: number }) {
  const v = useCountUp(n);
  return <>{usd(v === n ? n : Math.round(v))}</>;
}

const ICON: Record<ServiceId, { icon: React.ComponentType<{ size?: number }>; tone?: "bark" | "water" | "clear" | "sun" | "stone" | "roof" }> = {
  mow: { icon: Scissors },
  fert: { icon: SprayCan, tone: "sun" },
  aerate: { icon: Wind },
  overseed: { icon: Sprout },
  dethatch: { icon: Layers },
  springCleanup: { icon: Flower2, tone: "sun" },
  fallCleanup: { icon: Leaf, tone: "bark" },
  mulch: { icon: Shovel, tone: "bark" },
  bedWeeding: { icon: Shrub, tone: "bark" },
  shrubs: { icon: TreePine },
  hedges: { icon: Fence },
  irrigationStart: { icon: Droplets, tone: "water" },
  irrigationBlowout: { icon: Waves, tone: "water" },
  gutters: { icon: Home, tone: "water" },
  snow: { icon: Snowflake, tone: "water" },
  clearing: { icon: Axe, tone: "clear" },
  gravel: { icon: Mountain, tone: "stone" },
  pressureWash: { icon: ShowerHead, tone: "water" },
  roofWash: { icon: Sparkles, tone: "roof" },
  roofTreat: { icon: ShieldCheck, tone: "roof" },
};
/** The work that was drawn for its own sake leads the list (it is why the estimate is being made), in this order;
 *  the yard's season follows as it was. */
const LEADS: ServiceId[] = ["clearing", "gravel", "pressureWash", "roofWash", "roofTreat"];
const lead = (id: ServiceId) => (LEADS.includes(id) ? LEADS.indexOf(id) : LEADS.length);

/** A price to change: − and + step it, the box takes a typed one; emptied, it goes back to the estimator's. */
function PriceEdit({ value, own, label, w, onChange }: { value: number; own: boolean; label: string; w: Words; onChange: (p: number | null) => void }) {
  const [text, setText] = React.useState<string | null>(null);
  const commit = () => {
    if (text == null) return;
    const p = typedPrice(text);
    setText(null);
    if (p == null || p !== value) onChange(p);
  };
  return (
    <span className={`${s.priceBox} ${own ? s.priceOwn : ""}`}>
      <button type="button" className={s.priceBtn} onClick={() => onChange(stepPrice(value, -1))} aria-label={w.lower} data-lawn-price-down>
        −
      </button>
      <input
        className={s.priceVal}
        inputMode="decimal"
        aria-label={label}
        value={text ?? usd(value)}
        onFocus={(e) => {
          setText(String(value));
          const el = e.currentTarget;
          // Only while it still has the caret: select() on a box already left would take the focus back.
          requestAnimationFrame(() => document.activeElement === el && el.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(null);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        data-lawn-price
      />
      <button type="button" className={s.priceBtn} onClick={() => onChange(stepPrice(value, 1))} aria-label={w.raise} data-lawn-price-up>
        +
      </button>
    </span>
  );
}

export function JobPanel(props: {
  w: Words;
  /** The job picked, or null while neither card is. */
  jobType: JobType | null;
  /** An area is drawn (a one-time job can be priced); there is grass or a bed to come back to (a regular service can). */
  canOnce: boolean;
  canPlan: boolean;
  onJob: (t: JobType) => void;
  totalsOnce: JobTotals;
  totalsPlan: JobTotals;
  quote: LawnQuote | null;
  chosen: Set<ServiceId>;
  lines: PricedService[];
  totals: JobTotals | null;
  visits: number;
  onToggle: (id: ServiceId) => void;
  onPrice: (id: ServiceId, price: number | null) => void;
  options: ServiceOptions;
  setOptions: (o: ServiceOptions) => void;
  clearSqft: number;
  /** Where gravel goes, and the roofs drawn (seen from above) — each asks its own questions when there is any. */
  gravelSqft: number;
  roofSqft: number;
  /** What the tree-height map reads on the ground to clear (null with no map there, or a quick estimate). */
  clearingRead: ClearingRead | null;
  stateCode: string | null;
  ownRate: boolean;
  /** The quick estimate (no map): the empty hints say to pick a size or type the square feet, not to draw. */
  quick?: boolean;
}) {
  const { w, jobType, quote, chosen, lines, totals, options, setOptions } = props;
  const services = quote ? [...quote.services].sort((a, b) => lead(a.id) - lead(b.id)) : [];
  const card = (t: JobType, disabled: boolean) => {
    const on = jobType === t;
    const tt = t === "once" ? props.totalsOnce : props.totalsPlan;
    return (
      <button type="button" className={`${s.jobCard} ${t === "once" ? s.jobOnce : s.jobPlan} ${on ? s.jobOn : ""}`} onClick={() => props.onJob(t)} disabled={disabled} aria-pressed={on} data-lawn-job={t} data-lawn-job-on={on ? "1" : "0"}>
        <span className={s.jobCheck} title={w.picked}>
          <Check size={14} aria-hidden="true" />
        </span>
        <span className={s.jobName}>
          {t === "once" ? <Zap size={15} aria-hidden="true" /> : <Repeat size={15} aria-hidden="true" />}
          {t === "once" ? w.once : w.plan}
        </span>
        <span className={s.jobLine}>{disabled && t === "plan" && props.canOnce ? (props.quick ? w.planNeedsGrassQuick : w.planNeedsGrass) : t === "once" ? w.onceLine : w.planLine}</span>
        {disabled ? null : t === "once" ? (
          <>
            <span className={s.jobPrice} data-lawn-job-price="once">
              <Money n={tt.total} />
            </span>
            <span className={s.jobPriceSub}>{w.total}</span>
          </>
        ) : (
          <>
            <span className={s.jobPrice} data-lawn-job-price="plan">
              <Money n={tt.monthly} />
            </span>
            <span className={s.jobPriceSub}>
              {w.aMonth}
              {tt.perVisit != null ? ` · ${usd(tt.perVisit)} ${w.aVisit}` : ""}
            </span>
          </>
        )}
      </button>
    );
  };
  return (
    <section className={s.card} data-lawn-services>
      <div className={s.head}>
        <div>
          <div className={s.cardTitle}>{w.jobTitle}</div>
          {quote ? <p className={s.cardSub}>{w.crewLine(MOWERS.find((x) => x.id === quote.mower)?.name ?? "", w.level[quote.difficulty.level] ?? quote.difficulty.level, usd(quote.rate), props.ownRate)}</p> : null}
        </div>
      </div>
      <div className={s.body}>
        <div className={s.jobCards} role="group" aria-label={w.jobTitle}>
          {card("once", !props.canOnce)}
          {card("plan", !props.canPlan)}
        </div>
        {!jobType || !quote ? (
          <p className={s.note} data-lawn-pick-job>
            {props.canOnce ? w.pickJobHint : props.quick ? w.nothingYetQuick : w.nothingYet}
          </p>
        ) : (
          <>
            {jobType === "plan" ? (
              <div className={s.row}>
                <span className={s.lbl}>{w.howOften}</span>
                <div className={s.seg} role="group" aria-label={w.howOften}>
                  <button type="button" className={`${s.segB} ${options.frequency === "weekly" ? s.on : ""}`} onClick={() => setOptions({ ...options, frequency: "weekly" })} data-lawn-weekly>
                    {w.weekly}
                  </button>
                  <button type="button" className={`${s.segB} ${options.frequency === "biweekly" ? s.on : ""}`} onClick={() => setOptions({ ...options, frequency: "biweekly" })} data-lawn-biweekly>
                    {w.biweekly}
                  </button>
                </div>
                <span className={s.mono}>{w.cutsYear(quote.visits)}</span>
              </div>
            ) : null}
            {props.clearSqft > 0 ? <ClearingBox w={w} sqft={props.clearSqft} read={props.clearingRead} stateCode={props.stateCode} options={options} setOptions={setOptions} /> : null}
            {props.gravelSqft > 0 ? <GravelBox w={w} sqft={props.gravelSqft} options={options} setOptions={setOptions} /> : null}
            {props.roofSqft > 0 ? <RoofBox w={w} planSqft={props.roofSqft} options={options} setOptions={setOptions} /> : null}
            <div className={s.areasHead}>
              <span className={s.lbl}>{w.included}</span>
              <span className={s.mono}>{w.tapPrice}</span>
            </div>
            <div className={s.svcList}>
              {services.map((x) => {
                const on = chosen.has(x.id);
                const qty = lines.find((l) => l.id === x.id)?.qty ?? x.qty;
                const I = ICON[x.id];
                const Icon = I.icon;
                const tone = I.tone === "bark" ? s.toneBark : I.tone === "water" ? s.toneWater : I.tone === "clear" ? s.toneClear : I.tone === "sun" ? s.toneSun : I.tone === "stone" ? s.toneStone : I.tone === "roof" ? s.toneRoof : "";
                const m = x.market;
                const where = m ? (x.unitPrice < m.low * 0.85 ? "under" : x.unitPrice > m.high * 1.15 ? "over" : "in") : null;
                const names = w.svc[x.id];
                const tickId = `lawn-svc-${x.id}`;
                return (
                  <div key={x.id} className={`${s.svcRow} ${on ? "" : s.svcOff}`} data-lawn-service={x.id} data-lawn-service-on={on ? "1" : "0"}>
                    <input id={tickId} type="checkbox" className={s.svcTick} checked={on} onChange={() => props.onToggle(x.id)} />
                    <span className={`${s.svcIcon} ${tone}`} aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <label htmlFor={tickId} className={s.svcText}>
                      <span className={s.svcName2}>{names.name}</span>
                      <span className={s.svcLine}>{names.line}</span>
                    </label>
                    <span className={s.price}>
                      <PriceEdit value={x.unitPrice} own={x.suggested != null} label={w.priceFor(names.name)} w={w} onChange={(p) => props.onPrice(x.id, p)} />
                      <span className={s.priceUnit}>
                        {w.unit[x.unit] ?? x.unit}
                        {qty !== 1 ? ` × ${qty}` : ""}
                      </span>
                    </span>
                    {on && (m || x.suggested != null) ? (
                      <span className={s.svcFoot}>
                        {x.suggested != null ? (
                          <>
                            <span className={`${s.tag} ${s.tagOwn}`}>{w.yourPrice}</span>
                            <button type="button" className={s.link} onClick={() => props.onPrice(x.id, null)} data-lawn-price-reset>
                              {w.backTo(usd(x.suggested))}
                            </button>
                          </>
                        ) : null}
                        {m && where ? (
                          <span className={`${s.tag} ${where === "in" ? s.tagGood : s.tagWarn}`} title={m.basis}>
                            {w.market} {usd(m.low)}–{usd(m.high)} · {where === "in" ? w.inMarket : where === "under" ? w.underMarket : w.overMarket}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <details className={s.fold} style={{ borderWidth: 1.5 }}>
              <summary>
                <span className={s.lbl}>{w.moreDetails}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </summary>
              <div className={s.foldBody}>
                <div className={s.fields}>
                  <Num2 label={w.d.fert} value={options.fertRounds} onChange={(v) => setOptions({ ...options, fertRounds: v })} max={10} />
                  <label className={s.field}>
                    <span className={s.lbl}>{w.d.mulch}</span>
                    <select className={s.in} value={options.mulchDepthIn} onChange={(e) => setOptions({ ...options, mulchDepthIn: e.target.value === "3" ? 3 : 2 })}>
                      <option value={2}>{w.d.mulch2}</option>
                      <option value={3}>{w.d.mulch3}</option>
                    </select>
                  </label>
                  <Num2 label={w.d.shrubS} value={options.shrubs.small} onChange={(v) => setOptions({ ...options, shrubs: { ...options.shrubs, small: v } })} max={500} />
                  <Num2 label={w.d.shrubM} value={options.shrubs.medium} onChange={(v) => setOptions({ ...options, shrubs: { ...options.shrubs, medium: v } })} max={500} />
                  <Num2 label={w.d.shrubL} value={options.shrubs.large} onChange={(v) => setOptions({ ...options, shrubs: { ...options.shrubs, large: v } })} max={500} />
                  <Num2 label={w.d.hedge} value={options.hedgeFaceSqft} onChange={(v) => setOptions({ ...options, hedgeFaceSqft: v })} max={100000} />
                  <Num2 label={w.d.zones} value={options.irrigationZones} onChange={(v) => setOptions({ ...options, irrigationZones: v })} max={60} />
                  <Num2 label={w.d.stories} value={options.stories} onChange={(v) => setOptions({ ...options, stories: Math.max(1, v) })} max={4} />
                  <Num2 label={w.d.snow} value={options.snowPushes} onChange={(v) => setOptions({ ...options, snowPushes: v })} max={60} />
                </div>
              </div>
            </details>
            {totals ? (
              <dl className={`${s.sum} ${jobType === "once" ? s.sumOnce : s.sumPlan}`} data-lawn-totals data-lawn-totals-job={jobType}>
                {jobType === "once" ? (
                  <>
                    <dt className={s.sumTop}>{w.jobTotal}</dt>
                    <dd className={s.sumBig} data-lawn-once-total>
                      <Money n={totals.total} />
                    </dd>
                  </>
                ) : (
                  <>
                    <dt className={s.sumTop}>
                      {w.plan} · {w.aMonth}
                    </dt>
                    <dd className={s.sumBig} data-lawn-monthly>
                      <Money n={totals.monthly} />
                    </dd>
                    {totals.perVisit != null ? (
                      <>
                        <dt>{w.eachVisit}</dt>
                        <dd>{usd(totals.perVisit)}</dd>
                      </>
                    ) : null}
                    <dt>{w.visitsYear}</dt>
                    <dd>{props.visits}</dd>
                    <dt>{w.theYear}</dt>
                    <dd data-lawn-season>{usd(totals.season)}</dd>
                    {totals.oneTime > 0 ? (
                      <>
                        <dt>{w.billedApart}</dt>
                        <dd data-lawn-apart>{usd(totals.oneTime)}</dd>
                      </>
                    ) : null}
                  </>
                )}
                <dt>{w.tax}</dt>
                <dd style={{ fontWeight: 700, fontSize: 12.5 }}>{totals.taxable > 0 ? w.taxOn : w.taxNone}</dd>
              </dl>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function Num2({ label, value, onChange, max }: { label: string; value: number; onChange: (v: number) => void; max: number }) {
  return (
    <label className={s.field}>
      <span className={s.lbl}>{label}</span>
      <input className={s.in} inputMode="numeric" value={String(value)} onChange={(e) => onChange(Math.max(0, Math.min(max, Math.round(Number(e.target.value.replace(/[^0-9.]/g, "")) || 0))))} />
    </label>
  );
}

/** The company's own rates: every price follows them. */
export function RatesCard({ settings, own, w, onSaved }: { settings: LawnSettings; own: boolean; w: Words; onSaved: (s: LawnSettings) => void }) {
  const [d, setD] = React.useState<LawnSettings>(settings);
  const [msg, setMsg] = React.useState<string | null>(null);
  const n = (k: keyof LawnSettings, label: string) => (
    <label className={s.field}>
      <span className={s.lbl}>{label}</span>
      <input className={s.in} inputMode="decimal" value={String(d[k] as number)} onChange={(e) => setD({ ...d, [k]: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })} />
    </label>
  );
  return (
    <div className={s.card} style={{ padding: 12 }} data-lawn-rates>
      <p className={s.note}>{own ? w.r.own : w.r.notOwn}</p>
      <div className={s.fields} style={{ marginTop: 8 }}>
        {n("ratePerPersonHour", w.r.rate)}
        {n("crewSize", w.r.crew)}
        {n("minimumStop", w.r.minStop)}
        {n("stopMinutes", w.r.stopMin)}
        {n("mulchCostPerYd", w.r.mulchCost)}
        {n("deliveryFee", w.r.delivery)}
        {n("fertCostPer1000", w.r.fertCost)}
        {n("seedCostPer1000", w.r.seedCost)}
        {n("materialMarkupPct", w.r.markup)}
        {n("haulFee", w.r.haul)}
        {n("equipmentFee", w.r.equip)}
        {n("gravelCostPerYd", w.r.gravelCost)}
        {n("washPerSqft", w.r.washSqft)}
        {n("roofWashPerSqft", w.r.roofWashSqft)}
        {n("roofTreatPerSqft", w.r.roofTreatSqft)}
      </div>
      <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
        <span className={s.lbl}>{w.r.mowers}</span>
        <div className={s.row}>
          {MOWERS.map((m) => (
            <label key={m.id} className={s.tool} style={{ fontSize: 12.5, fontWeight: 700 }}>
              <input type="checkbox" checked={d.mowers.includes(m.id)} onChange={(e) => setD({ ...d, mowers: e.target.checked ? [...d.mowers, m.id as Mower] : d.mowers.filter((x) => x !== m.id) })} />
              {m.name}
            </label>
          ))}
        </div>
      </div>
      <div className={s.row} style={{ marginTop: 10 }}>
        <button
          type="button"
          className={`${s.btn} ${s.btnSm} ${s.btnLawn}`}
          onClick={async () => {
            const r = await saveLawnSettings(d);
            if (r.ok) {
              onSaved(r.settings);
              setMsg(w.r.ratesSaved);
            } else setMsg(r.error);
          }}
          data-lawn-rates-save
        >
          {w.r.saveRates}
        </button>
        {msg ? <span className={s.note}>{msg}</span> : null}
      </div>
    </div>
  );
}
