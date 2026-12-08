"use client";
// GRAVEL AND THE ROOF, ASKED (lawn estimator, 2026-11-20 — owner: "if something needs to be regraveled or add gravel,
// like driveways or something else, that you can measure and this is where the gravel will be … And pressure washing
// the roofs. And roof treatment … make it smart"). Two boxes on the job's panel, each shown only when that work was
// drawn, each asking the one or two things the photo cannot see — in three big choices, never a form:
//   GRAVEL  how deep it goes (a top-up, a fresh layer, a new drive), and the cubic yards and tons that comes to;
//   ROOF    how steep it is and how much moss is on it, the stories, and the roof's real size once the slope is in.
// A pressure wash asks nothing: its area is its price.
import * as React from "react";
import { Home, Mountain } from "lucide-react";
import s from "./lawn.module.css";
import { GRAVEL_DEPTHS, gravelTons, gravelYards, ROOF_PITCH, roofSurface, type RoofMoss, type RoofPitch, type ServiceOptions } from "@/lib/lawn/pricing";
import type { Words } from "./words";

const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const PITCHES: RoofPitch[] = ["low", "medium", "steep"];
const MOSS: RoofMoss[] = ["light", "heavy"];

export function GravelBox({ w, sqft, options, setOptions }: { w: Words; sqft: number; options: ServiceOptions; setOptions: (o: ServiceOptions) => void }) {
  const yd = gravelYards(sqft, options.gravelDepthIn);
  return (
    <div className={`${s.workBox} ${s.workGravel}`} data-lawn-gravel data-lawn-gravel-yd={yd}>
      <span className={s.workHead}>
        <Mountain size={15} aria-hidden="true" />
        {w.gv.q} · {n0(sqft)} {w.sqft}
      </span>
      <div className={s.clearOpts} role="group" aria-label={w.gv.q}>
        {GRAVEL_DEPTHS.map((d) => (
          <button key={d} type="button" className={`${s.clearOpt} ${options.gravelDepthIn === d ? s.workOptOn : ""}`} onClick={() => setOptions({ ...options, gravelDepthIn: d })} aria-pressed={options.gravelDepthIn === d} data-lawn-gravel-depth={d}>
            <b>{w.gv.depth[d]}</b>
            <span>{w.gv.depthSub[d]}</span>
          </button>
        ))}
      </div>
      <div className={s.workFact} data-lawn-gravel-need>
        {w.gv.need(yd, gravelTons(yd))}
      </div>
      <span className={s.readSub}>{w.gv.note}</span>
    </div>
  );
}

export function RoofBox({ w, planSqft, options, setOptions }: { w: Words; /** The roofs as drawn, seen from above. */ planSqft: number; options: ServiceOptions; setOptions: (o: ServiceOptions) => void }) {
  const roof = roofSurface(planSqft, options.roof.pitch);
  const setRoof = (patch: Partial<ServiceOptions["roof"]>) => setOptions({ ...options, roof: { ...options.roof, ...patch } });
  return (
    <div className={`${s.workBox} ${s.workRoof}`} data-lawn-roof data-lawn-roof-sqft={roof}>
      <span className={s.workHead}>
        <Home size={15} aria-hidden="true" />
        {w.rf.q}
      </span>
      <div className={s.workFact} data-lawn-roof-size>
        {w.rf.size(`${n0(roof)} ${w.sqft}`, `${n0(planSqft)} ${w.sqft}`)}
      </div>
      <span className={s.lbl}>{w.rf.pitchQ}</span>
      <div className={s.clearOpts} role="group" aria-label={w.rf.pitchQ}>
        {PITCHES.map((p) => (
          <button key={p} type="button" className={`${s.clearOpt} ${options.roof.pitch === p ? s.workOptOn : ""}`} onClick={() => setRoof({ pitch: p })} aria-pressed={options.roof.pitch === p} data-lawn-roof-pitch={p} title={ROOF_PITCH[p].rise}>
            <b>{w.rf.pitch[p]}</b>
            <span>{w.rf.pitchSub[p]}</span>
          </button>
        ))}
      </div>
      <span className={s.lbl}>{w.rf.mossQ}</span>
      <div className={`${s.clearOpts} ${s.workTwo}`} role="group" aria-label={w.rf.mossQ}>
        {MOSS.map((m) => (
          <button key={m} type="button" className={`${s.clearOpt} ${options.roof.moss === m ? s.workOptOn : ""}`} onClick={() => setRoof({ moss: m })} aria-pressed={options.roof.moss === m} data-lawn-roof-moss={m}>
            <b>{w.rf.moss[m]}</b>
            <span>{w.rf.mossSub[m]}</span>
          </button>
        ))}
      </div>
      <div className={s.row} style={{ alignItems: "center" }}>
        <span className={s.lbl}>{w.rf.stories}</span>
        <div className={s.seg} role="group" aria-label={w.rf.stories}>
          {[1, 2, 3].map((n) => (
            <button key={n} type="button" className={`${s.segB} ${Math.min(3, options.stories) === n ? s.on : ""}`} onClick={() => setOptions({ ...options, stories: n })} aria-pressed={Math.min(3, options.stories) === n} data-lawn-roof-stories={n}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <span className={s.readSub}>{w.rf.note}</span>
    </div>
  );
}
