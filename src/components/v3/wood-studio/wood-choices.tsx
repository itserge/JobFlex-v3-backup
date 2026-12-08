"use client";

// WOOD STUDIO · CHOOSING BY EYE: THE CONNECTIONS AND THE FINISH (2026-11-24). The owner: "for the tables … you need to
// show the connections, and I can choose which connections I want to go. Go deep into that. Also finishes, offer the
// finishes, and what kind of oils or finishes I have to use."
//
// THE CONNECTIONS: for each connection of the piece whose joint can be chosen — legs to aprons, top to base, the
// boards of the top, a waterfall's corners, a box's corners — every joint that could make it, each with its picture
// (lib/wood/shopJoints → shopSvg), how strong the trade reckons it, how long one takes, and whether THIS shop's tools
// can cut it (and what is missing when they cannot). Picking one writes it into the design; the plan, the cut lengths
// (a tenon adds to its rail), the hardware and the hours follow. One moving 3D beside them shows the joint going
// together.
//
// THE FINISH: the studio's finishes in the order they suit this piece (lib/wood/finishing), with why, the makers' own
// coats and times, and a swatch of this wood under each.

import * as React from "react";
import type { planProject } from "@/lib/wood/plan";
import type { WoodDesign } from "@/lib/wood/design";
import type { ShopProfile } from "@/lib/wood/machines";
import { jointMenu, setJoint, type JointKind, type JointOption, type JointSlot } from "@/lib/wood/joinery";
import { jointPicture, jointShot } from "@/lib/wood/shopJoints";
import { connCtx } from "@/lib/wood/shop";
import { isoSvg, woodColor } from "@/lib/wood/shopSvg";
import { finishAdvice, type FinishRow } from "@/lib/wood/finishing";
import { speciesName } from "@/lib/wood/species";
import { WoodShop3D } from "./wood-shop-3d";
import type { Update } from "./wood-studio";
import s from "./wood-studio.module.css";

type Plan = ReturnType<typeof planProject>;

function Dots({ n, of = 5, label }: { n: number; of?: number; label: string }) {
  return (
    <span className={s.dots} aria-label={`${label}: ${n} of ${of}`}>
      <em>{label}</em>
      {Array.from({ length: of }, (_, i) => <i key={i} data-on={i < n ? "" : undefined} />)}
    </span>
  );
}

const skillWords = { beginner: "Beginner-friendly", intermediate: "Some experience", pro: "For the experienced" } as const;

export function JointChooser({ plan, design, update, shop }: { plan: Plan; design: WoodDesign; update: Update; shop: ShopProfile }) {
  const slots = React.useMemo(() => jointMenu(plan.design, plan.model, shop, plan.joints), [plan, shop]);
  const [focus, setFocus] = React.useState<{ slot: JointSlot["id"]; kind: JointKind } | null>(null);
  const pictures = React.useMemo(() => {
    const m = new Map<string, { svg: string; shot: ReturnType<typeof jointShot> } | null>();
    for (const sl of slots) for (const o of sl.options) {
      const pic = jointPicture(o.kind, connCtx(plan, sl.connection));
      m.set(`${sl.id}:${o.kind}`, pic ? { svg: isoSvg(jointShot(pic, "apart"), 0, 190), shot: jointShot(pic, "assemble") } : null);
    }
    return m;
  }, [slots, plan]);
  if (!slots.length) return null;
  const curSlot = slots.find((x) => x.id === focus?.slot) ?? slots[0];
  const cur: JointOption = curSlot.options.find((o) => o.kind === focus?.kind) ?? curSlot.options.find((o) => o.used) ?? curSlot.options[0];
  const pic = pictures.get(`${curSlot.id}:${cur.kind}`);
  const status = (o: JointOption) => (o.choice.state === "ok" ? { tone: s.tOk, words: "Your shop can cut it" } : o.choice.state === "confirm" ? { tone: s.tWarn, words: "A machine's figure to confirm" } : { tone: s.tRisk, words: o.choice.words.replace(/^Needs /, "Needs: ") });
  return (
    <div className={s.jointChooser} data-wood-joint-chooser="">
      {slots.map((sl) => (
        <div key={sl.id} className={s.jointSlot} data-wood-joint-slot={sl.id}>
          <div className={s.cardHead}>
            <h3>{sl.title}{sl.count > 1 ? ` · ${sl.count}` : ""}</h3>
            <span className={s.label}>{sl.auto ? "the studio picked the best your shop can cut" : "your choice"}</span>
          </div>
          <div className={s.jointGrid}>
            {sl.options.map((o) => {
              const st = status(o);
              const p = pictures.get(`${sl.id}:${o.kind}`);
              const on = curSlot.id === sl.id && cur.kind === o.kind;
              return (
                <button key={o.kind} type="button" className={s.jointOpt} aria-pressed={o.used} data-focus={on ? "" : undefined} data-wood-joint-option={o.kind}
                  onMouseEnter={() => setFocus({ slot: sl.id, kind: o.kind })} onFocus={() => setFocus({ slot: sl.id, kind: o.kind })}
                  onClick={() => { setFocus({ slot: sl.id, kind: o.kind }); update((d) => setJoint(d, sl.id, o.kind)); }}>
                  {p ? <span className={s.jointPic} dangerouslySetInnerHTML={{ __html: p.svg }} /> : <span className={s.jointPic} />}
                  <b>{o.label}</b>
                  <Dots n={o.info.strength} label="Strength" />
                  <span className={s.jointFacts}>{o.minutesEach} min each · {skillWords[o.minSkill]}</span>
                  <span className={st.tone} style={{ fontSize: 12, fontWeight: 800 }}>{st.words}</span>
                  <span className={s.jointPick}>{o.used ? "✓ In your plan" : "Use this"}</span>
                </button>
              );
            })}
          </div>
          {!sl.auto && sl.id !== "beam" ? <div><button type="button" className={s.quiet} data-wood-joint-auto={sl.id} onClick={() => update((d) => setJoint(d, sl.id, "auto"))}>Let the studio pick the best for my shop</button></div> : null}
        </div>
      ))}
      <div className={s.jointPreview} data-wood-joint-preview={cur.kind}>
        <div className={s.jointView}>
          {pic ? <WoodShop3D shot={pic.shot} model={plan.model} design={plan.design} ariaLabel={`${cur.label} going together`} /> : <p className={s.hint} style={{ padding: 12 }}>No picture for this joint yet.</p>}
        </div>
        <div className={s.jointWords}>
          <span className={s.label}>{curSlot.title}</span>
          <h3>{cur.label}</h3>
          <p>{cur.info.plain}</p>
          <p className={s.soft}>{cur.size}.</p>
          {cur.rule ? <p className={s.hint}>{cur.rule}</p> : null}
          <p className={cur.choice.state === "ok" ? s.tOk : cur.choice.state === "confirm" ? s.tWarn : s.tRisk} style={{ fontSize: 13, fontWeight: 700 }}>{cur.choice.way ? `How, in your shop: ${cur.choice.way.label}` : cur.choice.words}</p>
          {cur.hardware.length ? <p className={s.hint}>To buy: {cur.hardware.map((h) => `${h.qty} × ${h.name}`).join(", ")}.</p> : null}
          <p className={s.hint}>{cur.info.shows === "hidden" ? "Nothing of it shows on the finished piece." : cur.info.shows === "shows" ? "It shows on the finished piece: part of the look." : "The hardware sits out of sight under the piece."} Strength is the trade’s usual judgement of the joint, not a test.</p>
        </div>
      </div>
      <p className={s.hint} data-wood-joint-note="">Tap a joint to use it: the cut list, the hardware and the hours follow. {design.kind === "table" ? "A tenon makes its rail longer; the cut list adds it." : ""}</p>
    </div>
  );
}

function swatch(species: string, tint: number, film: boolean): string {
  const h = woodColor(species).replace("#", "");
  const [r, g, b] = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  const t = Math.max(0, tint);
  const c = (v: number, k: number) => Math.round(v * (1 - k * t));
  const base = `rgb(${c(r, 0.12)}, ${c(g, 0.2)}, ${c(b, 0.34)})`;
  const dark = `rgb(${c(r * 0.84, 0.12)}, ${c(g * 0.82, 0.2)}, ${c(b * 0.78, 0.34)})`;
  return `linear-gradient(115deg, rgba(255,255,255,${film ? 0.34 : 0.1}) 0 18%, rgba(255,255,255,0) 34%), repeating-linear-gradient(90deg, ${base} 0 7px, ${dark} 7px 9px, ${base} 9px 17px)`;
}

export function FinishChooser({ design, update }: { design: WoodDesign; update: Update }) {
  const advice = React.useMemo(() => finishAdvice(design), [design]);
  const [all, setAll] = React.useState(false);
  const rows: FinishRow[] = all ? advice.rows : advice.rows.filter((r, i) => i < 4 || r.finish.id === design.finish);
  const fitWords = { best: "Recommended", good: "Good", ok: "Possible", avoid: "Not for this" } as const;
  return (
    <div className={s.finishChooser} data-wood-finish-chooser="">
      <p className={s.heardLine} data-wood-finish-advice="">{advice.headline}</p>
      {/* the cards side by side are one tap away (2026-11-25, the owner's design: a short properties panel) */}
      <details className={s.more} data-wood-finish-more="">
      <summary>Compare the {advice.rows.length} finishes side by side</summary>
      <div className={s.finishGrid}>
        {rows.map((r) => {
          const on = design.finish === r.finish.id;
          return (
            <button key={r.finish.id} type="button" className={s.finishOpt} aria-pressed={on} data-fit={r.fit} data-wood-finish={r.finish.id} onClick={() => update((d) => { d.finish = r.finish.id; if (!r.finish.sheens.includes(d.sheen)) d.sheen = r.finish.sheens[0]; })}>
              <i className={s.finishSwatch} style={{ background: swatch(design.species, r.guide.tint, r.finish.kind === "film") }} aria-hidden="true" />
              <span className={s.finishHead}>
                <b>{r.finish.name.split(" (")[0]}</b>
                <span className={`${s.stamp} ${r.fit === "best" ? s.tOk : r.fit === "avoid" ? s.tRisk : r.fit === "ok" ? s.tWarn : s.tInfo}`}>{r.badge || fitWords[r.fit]}</span>
              </span>
              <span className={s.soft} style={{ fontSize: 12.5 }}>{r.guide.what}</span>
              <span className={s.finishBars}><Dots n={r.guide.protect} label="Protection" /><Dots n={r.guide.ease} label="Easy to apply" /></span>
              <span className={s.jointFacts}>Look: {r.guide.look.toLowerCase()} · repair: {r.guide.repair === "easy" ? "easy, spot by spot" : r.guide.repair === "some" ? "scuff and recoat" : "hard"}</span>
              <span style={{ fontSize: 12.5 }}>{r.why}</span>
              <span className={s.mono}>{r.schedule}</span>
              {r.finish.food && !r.why.includes("food contact") ? <span className={s.tOk} style={{ fontSize: 12, fontWeight: 800 }}>Food contact — the maker’s words: “{r.finish.food.replace(/\s*\(the maker's words\)$/i, "")}”</span> : null}
              <span className={s.jointPick}>{on ? "✓ On your piece" : "Use this finish"}</span>
            </button>
          );
        })}
      </div>
      {advice.rows.length > rows.length || all ? <div><button type="button" className={s.quiet} onClick={() => setAll((v) => !v)} data-wood-finish-all="">{all ? "Show the best four" : `Show all ${advice.rows.length} finishes`}</button></div> : null}
      <p className={s.hint}>The swatch is {speciesName(design.species).toLowerCase()} under that finish, as a guide — the 3D shows it too. Coats and times are each maker’s own; the ratings (protection, ease, repair) are the trade’s usual judgement of that kind of finish. Always try a finish on an offcut of the same wood first.</p>
      </details>
    </div>
  );
}
