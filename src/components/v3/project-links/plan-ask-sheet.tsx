"use client";

// ASK THE PLAN — the sheet (2026-11-18; the rules lib/projectPlans/ask, the run lib/projectPlans/askClient). Opened
// from a plan's row on the Building plans card. Say what you need — a press on "Windows", or your own words — and the
// reader finds the sheets that answer it, reads them closely and gives ONE list: item, size, how many, where, the
// spec. Tick the lines you are buying, fix a quantity, and they go on the project's to-buy list, where they are
// ordered from a supplier. A list asked for before opens again without a read ("Asked before").

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPlanRowsToBuying, openPlanAsk } from "@/actions/projectPlanAsk";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import type { PdStage } from "@/components/v3/project-detail-blueprint/project-detail-data";
import { ASK_CHIPS, ASK_MAX, ASK_MIN, buyName, listAsText, type PlanItem, type SavedAsk, type SheetNote } from "@/lib/projectPlans/ask";
import { askThePlan, PlanAskError, type AskStep, type AskStop } from "@/lib/projectPlans/askClient";
import s from "./project-plans.module.css";

type Plan = { id: string; name: string; contentType: string | null };

const STEPS: Array<{ id: AskStep["step"]; label: string }> = [
  { id: "open", label: "Open the plan" },
  { id: "index", label: "Know the sheets" },
  { id: "pick", label: "Find the right ones" },
  { id: "read", label: "Read them closely" },
  { id: "list", label: "Make the list" },
];

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const numberOf = (text: string) => {
  const n = Number(text.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function PlanAskSheet({ plan, stages, canManage, onClose }: { plan: Plan | null; stages: PdStage[]; canManage: boolean; onClose: () => void }) {
  // One mount per plan: what was asked of one set never shows on another.
  return plan ? <AskBody key={plan.id} plan={plan} stages={stages} canManage={canManage} onClose={onClose} /> : null;
}

function AskBody({ plan, stages, canManage, onClose }: { plan: Plan; stages: PdStage[]; canManage: boolean; onClose: () => void }) {
  const [boot, setBoot] = useState<{ ai: boolean; index: SheetNote[] | null } | null>(null);
  const [saved, setSaved] = useState<SavedAsk[]>([]);
  const [q, setQ] = useState("");
  const [run, setRun] = useState<AskStep | null>(null);
  const [shown, setShown] = useState<SavedAsk | null>(null);
  const [aside, setAside] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const stop = useRef<AskStop>({ stopped: false });
  const index = useRef<SheetNote[] | null>(null);

  // What is kept for this plan: its index (a set is indexed once) and the lists asked for before.
  useEffect(() => {
    let dead = false;
    openPlanAsk(plan.id)
      .then((r) => {
        if (dead) return;
        if (!r.ok) return setErr(r.error);
        index.current = r.index;
        setBoot({ ai: r.ai, index: r.index });
        setSaved(r.saved);
      })
      .catch(() => !dead && setErr("The plan's lists could not be loaded — close this and open it again."));
    return () => {
      dead = true;
    };
  }, [plan.id]);

  async function ask(question: string) {
    const words = question.trim();
    if (words.length < ASK_MIN || run) return;
    stop.current = { stopped: false };
    setErr(null);
    setAside(null);
    setShown(null);
    setRun({ step: "open", words: "Opening the plan…" });
    try {
      const out = await askThePlan(plan, words, index.current, setRun, stop.current);
      index.current = out.index;
      if (out.kind === "cannot") {
        setAside(out.words);
      } else {
        setSaved(out.all);
        setShown(out.saved);
        const notes: string[] = [];
        if (out.notRead.length) notes.push(`${out.notRead.length === 1 ? `Sheet p.${out.notRead[0]} was` : `Sheets ${out.notRead.map((n) => `p.${n}`).join(", ")} were`} not read (the reader could not be reached) — ask again to include ${out.notRead.length === 1 ? "it" : "them"}.`);
        if (!out.saved.result.rows.length) notes.push("The sheets that should answer it have nothing for that — try other words, or check that the set has that sheet.");
        setAside(notes.join(" ") || null);
      }
    } catch (e) {
      const m = e instanceof PlanAskError || e instanceof Error ? e.message : "That didn't go through.";
      if (m !== "Stopped.") setErr(m);
    } finally {
      setRun(null);
    }
  }

  const busy = run !== null;
  const stepAt = run ? STEPS.findIndex((x) => x.id === run.step) : -1;
  const pct = run && run.total ? Math.round(((run.done ?? 0) / run.total) * 100) : null;

  return (
    <BlueprintSheet
      open
      onClose={() => !busy && onClose()}
      title="Ask the plan"
      description={`${plan.name} — say what you need and get the list with sizes and quantities, read off the sheets.`}
      width="min(880px, 100%)"
    >
      <div className={s.ask} data-plan-ask={plan.id} data-plan-ask-state={busy ? "reading" : shown ? "list" : "idle"}>
        <div className="bps-fld bps-fld--wide">
          <span className="bps-lbl">What do you need from it?</span>
          <div className="bps-chips" data-plan-ask-chips>
            {ASK_CHIPS.map((c) => (
              <button key={c.label} type="button" className="bps-chip" disabled={busy || !boot?.ai} onClick={() => { setQ(c.ask); void ask(c.ask); }} data-plan-ask-chip={c.label}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className={s.askRow}>
          <textarea
            className="bps-in"
            rows={2}
            maxLength={ASK_MAX}
            value={q}
            disabled={busy}
            placeholder={'Or in your own words — "exterior doors with sizes and swing", "how many sheets of 5/8 drywall for the garage", "all the kitchen cabinets"'}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(q);
              }
            }}
            aria-label="What you need from the plan"
            data-plan-ask-input
          />
          {busy ? (
            <button type="button" className="bps-btn bps-btn--ghost" onClick={() => { stop.current.stopped = true; setRun((cur) => (cur ? { ...cur, words: "Stopping…" } : cur)); }} data-plan-ask-stop>
              Stop
            </button>
          ) : (
            <button type="button" className="bps-btn bps-btn--primary" disabled={!boot?.ai || q.trim().length < ASK_MIN} onClick={() => void ask(q)} data-plan-ask-go>
              Read the plan
            </button>
          )}
        </div>
        {boot && !boot.ai ? <p className="bps-err">Reading a plan needs the AI service, which is not set up on this workspace. The plan still opens, downloads and goes to your subs.</p> : null}

        {saved.length && !busy ? (
          <div className="bps-fld bps-fld--wide" data-plan-ask-saved>
            <span className="bps-lbl">Asked before — opens at once</span>
            <div className={s.savedList}>
              {saved.map((a) => (
                <button key={a.id} type="button" className={`${s.savedRow} ${shown?.id === a.id ? s.savedOn : ""}`} onClick={() => { setErr(null); setAside(null); setShown(a); }} data-plan-ask-saved-row>
                  <span className={s.savedQ}>{a.question}</span>
                  <span className={s.savedMeta}>
                    {a.result.rows.length} line{a.result.rows.length === 1 ? "" : "s"} · {when(a.at)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {run ? (
          <div className={s.run} role="status" aria-live="polite" data-plan-ask-run={run.step}>
            <ol className={s.steps}>
              {STEPS.map((st, i) => (
                <li key={st.id} className={`${s.stepItem} ${i < stepAt ? s.stepDone : i === stepAt ? s.stepNow : ""}`}>
                  <span className={s.stepNo}>{i < stepAt ? "✓" : i + 1}</span>
                  {st.label}
                </li>
              ))}
            </ol>
            <p className={s.runWords}>{run.words}</p>
            <span className={s.runBar} aria-hidden="true">
              <i style={{ width: `${pct ?? Math.round(((stepAt + 0.5) / STEPS.length) * 100)}%` }} />
            </span>
            <p className="bps-hint">A big set takes a minute or two. Keep this open — the reading stops if you leave the page.</p>
          </div>
        ) : null}

        {err ? (
          <p className="bps-err" role="alert" data-plan-ask-err>
            {err}
          </p>
        ) : null}
        {aside ? (
          <p className={s.aside} role="status" data-plan-ask-aside>
            {aside}
          </p>
        ) : null}

        {shown && !busy ? <AskList key={shown.id} planId={plan.id} ask={shown} stages={stages} canManage={canManage} /> : null}

        {!shown && !busy && !err && !aside && boot?.ai ? (
          <p className="bps-hint" data-plan-ask-how>
            The reader finds the sheets that answer you (the schedule, the plans it is drawn on), reads them closely and gives one list — item, size, how many, where. Tick what you are buying and it goes on the to-buy list. The first 60 sheets of a set are read; a number it could not find on the sheets is left blank, never guessed.
          </p>
        ) : null}
      </div>
    </BlueprintSheet>
  );
}

/** One list: the answer in words, what to check, the rows with their ticks and quantities, and the way onto the
 *  to-buy list. Mounted per answer, so the ticks are the answer's own. */
function AskList({ planId, ask, stages, canManage }: { planId: string; ask: SavedAsk; stages: PdStage[]; canManage: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const rows = ask.result.rows;
  const [ticks, setTicks] = useState<Set<number>>(() => new Set(rows.map((r, i) => (r.qty !== null ? i : -1)).filter((i) => i >= 0)));
  const [qtys, setQtys] = useState<Record<number, string>>({});
  const [stageId, setStageId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const qtyOf = (i: number): number | null => (qtys[i] !== undefined ? numberOf(qtys[i]) : rows[i].qty);
  const picked = [...ticks].filter((i) => rows[i]).sort((a, b) => a - b);
  const missing = picked.filter((i) => qtyOf(i) === null);
  const withQty = (r: PlanItem, i: number): PlanItem => ({ ...r, qty: qtyOf(i) });

  function tick(i: number, on: boolean) {
    setTicks((cur) => {
      const next = new Set(cur);
      if (on) next.add(i);
      else next.delete(i);
      return next;
    });
  }

  async function add() {
    if (!picked.length || missing.length || busy) return;
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const r = await addPlanRowsToBuying({ fileId: planId, stageId: stageId || null, rows: picked.map((i) => ({ name: buyName(rows[i]), quantity: qtyOf(i)!, unit: rows[i].unit })) });
      if (!r.ok) return setErr(r.error);
      setNote(
        r.added
          ? `${r.added} line${r.added === 1 ? " is" : "s are"} on the to-buy list${r.already ? ` (${r.already} ${r.already === 1 ? "was" : "were"} there already)` : ""}. Order ${r.added === 1 ? "it" : "them"} from a supplier on the Buying and deliveries card.`
          : `${r.already === 1 ? "That line is" : `All ${r.already} lines are`} on the to-buy list already.`,
      );
      startTransition(() => router.refresh());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const text = listAsText(rows.map(withQty));
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr("The list could not be copied here — select the rows and copy them by hand.");
    }
  }

  return (
    <div className={s.listBox} data-plan-ask-list data-plan-ask-rows={rows.length}>
      <div className={s.listHead}>
        <span className={s.listQ}>{ask.question}</span>
        <span className={s.listMeta}>
          read off {ask.result.pages.length === 1 ? `sheet p.${ask.result.pages[0]}` : `sheets ${ask.result.pages.map((n) => `p.${n}`).join(", ")}`} · {when(ask.at)}
        </span>
      </div>
      {ask.result.answer ? (
        <p className={s.answer} data-plan-ask-answer>
          {ask.result.answer}
        </p>
      ) : null}
      {ask.result.check.length ? (
        <div className={s.checkBox} data-plan-ask-check>
          <b>Check before you order</b>
          <ul>
            {ask.result.check.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {rows.length ? (
        <>
          <div className={s.items} role="list">
            {rows.map((r, i) => {
              const on = ticks.has(i);
              const qty = qtyOf(i);
              return (
                <div key={i} role="listitem" className={`${s.item} ${on ? s.itemOn : ""}`} data-plan-ask-row data-row-sure={r.sure}>
                  {canManage ? <input type="checkbox" className={s.itemTick} checked={on} onChange={(e) => tick(i, e.target.checked)} aria-label={`Buy ${r.item}`} /> : <span />}
                  <span className={s.itemMain}>
                    <span className={s.itemName}>
                      {r.item}
                      {r.size ? <span className={s.itemSize}> — {r.size}</span> : null}
                    </span>
                    <span className={s.itemSub}>{[r.where, r.note].filter(Boolean).join(" · ")}</span>
                    <span className={s.itemTags}>
                      {r.pages.length ? <span className={s.tagPage}>{r.pages.map((n) => `p.${n}`).join(" ")}</span> : null}
                      {r.sure === "medium" ? <span className={s.tagCheck}>counted — check</span> : null}
                      {r.sure === "low" ? <span className={s.tagLow}>hard to read — check</span> : null}
                      {r.qty === null ? <span className={s.tagLow}>no number on the sheets</span> : null}
                    </span>
                  </span>
                  <span className={s.itemQty}>
                    <input
                      className={`bps-in ${s.qtyIn} ${on && qty === null ? s.qtyMissing : ""}`}
                      inputMode="decimal"
                      value={qtys[i] ?? (r.qty === null ? "" : String(r.qty))}
                      placeholder="how many"
                      disabled={!canManage}
                      onChange={(e) => {
                        const v = e.target.value;
                        setQtys((cur) => ({ ...cur, [i]: v }));
                        if (numberOf(v) !== null) tick(i, true);
                      }}
                      aria-label={`Quantity of ${r.item}`}
                      data-plan-ask-qty
                    />
                    <span className={s.unit}>{r.unit}</span>
                  </span>
                </div>
              );
            })}
          </div>

          <div className={s.listActs}>
            {canManage && stages.length ? (
              <label className={s.stagePick}>
                <span className="bps-lbl">Needed for</span>
                <select className="bps-in" value={stageId} onChange={(e) => setStageId(e.target.value)} data-plan-ask-stage>
                  <option value="">Any time</option>
                  {stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="button" className="bps-btn bps-btn--ghost" onClick={() => void copy()} data-plan-ask-copy>
              {copied ? "Copied" : "Copy the list"}
            </button>
            {canManage ? (
              <button type="button" className="bps-btn bps-btn--primary" disabled={busy || !picked.length || missing.length > 0} onClick={() => void add()} data-plan-ask-buy>
                {busy ? "Adding…" : picked.length ? `Put ${picked.length} on the to-buy list` : "Tick what you are buying"}
              </button>
            ) : null}
          </div>
          {missing.length ? <p className="bps-hint" data-plan-ask-missing>{missing.length === 1 ? "One ticked line has" : `${missing.length} ticked lines have`} no quantity — type how many, or untick {missing.length === 1 ? "it" : "them"}.</p> : null}
        </>
      ) : null}
      {note ? (
        <p className={s.aside} role="status" data-plan-ask-added>
          {note}
        </p>
      ) : null}
      {err ? (
        <p className="bps-err" role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}
