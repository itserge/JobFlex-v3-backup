"use client";
// THE GROUND TO CLEAR, READ (lawn estimator, 2026-11-17 — owner: "understand how heavy is it forested, and what type of
// the trees, if it involves carrying, and approximately estimate how many trees up there … evaluate what needs to be
// done. Make it super smart."). Under the price panel's "What is on the ground?": what the tree-height map and the
// photo read inside the clearing areas — how wooded (a bar of trees / brush / open ground), about how many trees and
// how tall, needles or leaves (and what usually grows around there), the brush — with what to watch for in red: a
// large tree is a tree crew's, a tree within reach of a building comes down in pieces. Then the contractor's part:
// "As the photo reads it" or a plain level; the trees to take down, three counts to fix on site; haul it or not;
// grind the stumps or not. And the work, as a numbered list. The price beside it follows every one of these.
import * as React from "react";
import { AlertTriangle, TreePine } from "lucide-react";
import s from "./lawn.module.css";
import { clearingWork, treeKind, usualTrees, type ClearingRead, type TreeCounts } from "@/lib/lawn/clearing";
import type { ClearLevel, ServiceOptions } from "@/lib/lawn/pricing";
import type { Words } from "./words";

const SIZES = ["small", "medium", "large"] as const;
const NONE: TreeCounts = { small: 0, medium: 0, large: 0 };
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");

export function ClearingBox({ w, sqft, read, stateCode, options, setOptions }: { w: Words; sqft: number; read: ClearingRead | null; stateCode: string | null; options: ServiceOptions; setOptions: (o: ServiceOptions) => void }) {
  const c = options.clearing;
  const set = (next: Partial<ServiceOptions["clearing"]>) => setOptions({ ...options, clearing: { ...c, ...next } });
  // What the price goes by — the same sums as lib/lawn/pricing: the read (when asked for and there), else the level
  // picked over the whole ground; the contractor's own count over either.
  const used = c.level === "auto" ? read : null;
  const counts = c.trees ?? used?.trees ?? null;
  const f = used && used.sqft > 0 ? sqft / used.sqft : 1;
  const ground = used ? { openSqft: used.openSqft * f, brushSqft: used.brushSqft * f, canopySqft: used.canopySqft * f } : c.level === "grass" ? { openSqft: sqft, brushSqft: 0, canopySqft: 0 } : { openSqft: 0, brushSqft: sqft, canopySqft: 0 };
  const trees = counts ?? NONE;
  const work = clearingWork(ground, trees, c);
  const total = trees.small + trees.medium + trees.large;
  const kind = read ? treeKind(read.needles) : null;
  const usual = usualTrees(stateCode);
  const levels: ClearLevel[] = read ? ["auto", "grass", "brush", "trees"] : ["grass", "brush", "trees"];
  const level: ClearLevel = c.level === "auto" && !read ? "brush" : c.level;
  const todo = [
    ground.brushSqft + ground.canopySqft > 0 ? w.cl.doGround : w.cl.doMow,
    trees.small ? w.cl.doSmall(trees.small) : "",
    trees.medium ? w.cl.doMedium(trees.medium) : "",
    trees.large ? w.cl.doLarge(trees.large) : "",
    work.loads ? w.cl.doHaul(work.loads) : w.cl.doPile,
    total ? (c.stumps ? w.cl.doGrind(total) : w.cl.doStumpsLow) : "",
  ].filter(Boolean);
  return (
    <div className={s.clearBox} data-lawn-clearing data-lawn-clearing-read={read ? read.density : "none"}>
      <span className={s.lbl} style={{ color: "var(--clearc)" }}>
        {w.clearQ} · {n0(sqft)} {w.sqft}
      </span>
      {read ? (
        <div className={s.readCard} data-lawn-read>
          <div className={s.readBig}>
            <TreePine size={18} aria-hidden="true" />
            <span data-lawn-read-density>{w.cl.density[read.density]}</span>
            <span className={s.readPct} data-lawn-read-cover>
              {w.cl.cover(Math.round(read.cover * 100))}
            </span>
          </div>
          <div className={s.readBar} aria-hidden="true">
            <i style={{ width: `${read.cover * 100}%`, background: "var(--lawn)" }} />
            <i style={{ width: `${(read.brushSqft / Math.max(1, read.sqft)) * 100}%`, background: "var(--bark)" }} />
          </div>
          <div className={s.readLine} data-lawn-read-trees>
            {w.cl.about(read.trees.small + read.trees.medium + read.trees.large, read.tallestFt)}
          </div>
          {kind ? (
            <div className={s.readLine}>
              {w.cl.kind[kind]}
              {usual ? <span className={s.readSub}> · {w.cl.usually(kind === "needles" ? usual.needles : kind === "leaves" ? usual.leaves : `${usual.needles}; ${usual.leaves}`)}</span> : null}
            </div>
          ) : null}
          {read.canopySqft && !(read.trees.small + read.trees.medium + read.trees.large) ? <div className={s.readLine}>{w.cl.overhang(`${n0(read.canopySqft)} ${w.sqft}`)}</div> : null}
          {read.brushSqft ? <div className={s.readLine}>{w.cl.brush(`${n0(read.brushSqft)} ${w.sqft}`)}</div> : null}
          {read.openSqft ? <div className={s.readLine}>{w.cl.open(`${n0(read.openSqft)} ${w.sqft}`)}</div> : null}
          {read.trees.large ? (
            <div className={s.readWarn} data-lawn-read-warn="large">
              <AlertTriangle size={14} aria-hidden="true" /> {w.cl.warnLarge(read.trees.large)}
            </div>
          ) : null}
          {read.nearBuilding ? (
            <div className={s.readWarn} data-lawn-read-warn="near">
              <AlertTriangle size={14} aria-hidden="true" /> {w.cl.warnNear(read.nearBuilding)}
            </div>
          ) : null}
          <div className={s.readSub}>{w.cl.guide}</div>
        </div>
      ) : (
        <p className={s.note}>{w.cl.noMap}</p>
      )}
      <div className={s.clearOpts} role="group" aria-label={w.clearQ}>
        {levels.map((lv) => (
          <button key={lv} type="button" className={`${s.clearOpt} ${level === lv ? s.clearOptOn : ""}`} onClick={() => set({ level: lv })} aria-pressed={level === lv} data-lawn-clear-level={lv}>
            <b>{w.clearLevel[lv]}</b>
            <span>{w.clearLevelSub[lv]}</span>
          </button>
        ))}
      </div>
      <div className={s.treeBlock}>
        <span className={s.lbl}>{w.cl.counts}</span>
        <div className={s.treeRow}>
          {SIZES.map((k) => (
            <label key={k} className={s.treeBox} data-lawn-tree={k}>
              <span>
                <b>{w.cl.size[k]}</b> {w.cl.sizeFt[k]}
              </span>
              <span className={s.priceBox}>
                <button type="button" className={s.priceBtn} onClick={() => set({ trees: { ...trees, [k]: Math.max(0, trees[k] - 1) } })} aria-label="−">
                  −
                </button>
                <input
                  className={s.priceVal}
                  style={{ width: 54 }}
                  inputMode="numeric"
                  value={String(trees[k])}
                  onChange={(e) => set({ trees: { ...trees, [k]: Math.max(0, Math.min(5000, Math.round(Number(e.target.value.replace(/[^0-9]/g, "")) || 0))) } })}
                  aria-label={`${w.cl.size[k]} ${w.cl.sizeFt[k]}`}
                  data-lawn-tree-count={k}
                />
                <button type="button" className={s.priceBtn} onClick={() => set({ trees: { ...trees, [k]: trees[k] + 1 } })} aria-label="+" data-lawn-tree-up={k}>
                  +
                </button>
              </span>
            </label>
          ))}
        </div>
        <span className={s.readSub}>
          {w.cl.countsHint}{" "}
          {c.trees && used ? (
            <button type="button" className={s.link} onClick={() => set({ trees: null })} data-lawn-tree-reset>
              {w.cl.backToPhoto}
            </button>
          ) : null}
        </span>
      </div>
      <div className={s.row}>
        <label className={s.switch}>
          <input type="checkbox" className={s.svcTick} checked={c.haul} onChange={(e) => set({ haul: e.target.checked })} data-lawn-clear-haul />
          {w.haul}
        </label>
        <label className={s.switch}>
          <input type="checkbox" className={s.svcTick} checked={c.stumps} onChange={(e) => set({ stumps: e.target.checked })} data-lawn-clear-stumps />
          {w.cl.stumps}
        </label>
      </div>
      <div className={s.todo} data-lawn-todo>
        <span className={s.lbl}>{w.cl.todo}</span>
        <ol>
          {todo.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <span className={s.readSub}>{w.cl.permit}</span>
      </div>
    </div>
  );
}
