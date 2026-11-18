"use client";

// BUILD THE STAGES FROM A BUDGET (2026-11-18 — owner: "if I have a budget list, it pretty much matches the stages. And
// if it's … budget for foundation, it's $20,000. So this stage probably could have substage like a backfill, so make
// it smart."). One sheet, opened from the Stages card and from the Budget card:
//
//   1. THE LIST — the project's own budget when it names the work, or a budget pasted or uploaded here (the Budget
//      card's own reader: text, CSV, Excel, Word, PDF, a photo).
//   2. THE STAGES IT MAKES — each line of work a stage, in the order a building goes up, with its figure and its
//      steps; two lines of one work made one stage; the money-only lines (contingency, the fee, the loan) listed and
//      left out. Every name, tick and step can be changed.
//   3. BUILD — the stages are added (a work the project already has a stage for is skipped) and, when the list was
//      uploaded here, saved as the project's cost budget in the same press.
//
// The reading is lib/projectStages/fromBudget; the write actions/projectStagesFromBudget.

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readProjectBudget } from "@/actions/projectBudget";
import { buildStagesFromBudget } from "@/actions/projectStagesFromBudget";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { fileKind, pdfBudget, photoJpeg } from "@/lib/projectBudgetFiles";
import type { ImportRow } from "@/lib/projectBudgetImport";
import { stagesFromBudget, type BudgetLine, type StageDraft } from "@/lib/projectStages/fromBudget";
import s from "./stages-from-budget.module.css";

type Row = StageDraft & { key: string; on: boolean; adding: string };

const whole = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const PLACEHOLDER = `Paste the budget here — a text, your notes, a spreadsheet, the bank's sheet…

Site prep 14,000
Foundation 20,000
Framing — $72,000
Roofing 16.4k
Contingency 10%`;

const rowsOf = (lines: readonly BudgetLine[]): Row[] => stagesFromBudget(lines).map((d, i) => ({ ...d, key: `r${i}`, on: d.stage, adding: "" }));

export function StagesFromBudgetSheet({ open, onClose, projectId, budgetLines, budgetNamesWork, hasBudget, onBuilt }: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** The project's own budget by line (the work's name and its figure). */
  budgetLines: BudgetLine[];
  /** It names the work (Foundation, Framing…) — not only the kinds of cost. */
  budgetNamesWork: boolean;
  hasBudget: boolean;
  onBuilt: (words: string) => void;
}) {
  // One mount per opening: what was pasted for one try does not come back in the next.
  return open ? <Body key="open" onClose={onClose} projectId={projectId} budgetLines={budgetLines} budgetNamesWork={budgetNamesWork} hasBudget={hasBudget} onBuilt={onBuilt} /> : null;
}

function Body({ onClose, projectId, budgetLines, budgetNamesWork, hasBudget, onBuilt }: { onClose: () => void; projectId: string; budgetLines: BudgetLine[]; budgetNamesWork: boolean; hasBudget: boolean; onBuilt: (words: string) => void }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The stages offered, once a list is read; null = still choosing the list.
  const [rows, setRows] = useState<Row[] | null>(null);
  // Where the list came from: the project's own budget, or a read (its rows are what "set the budget" saves).
  const [read, setRead] = useState<{ from: string; rows: ImportRow[] } | null>(null);
  const [saveBudget, setSaveBudget] = useState(!hasBudget);
  const fileRef = useRef<HTMLInputElement>(null);

  function useProject() {
    setError(null);
    setRead(null);
    setRows(rowsOf(budgetLines));
  }

  async function send(form: FormData, from: string, working: string) {
    setBusy(working);
    setError(null);
    try {
      form.set("projectId", projectId);
      form.set("from", from);
      const r = await readProjectBudget(form);
      const lines = r.rows.filter((x) => x.amount > 0 && x.name.trim());
      if (!lines.length) return setError(r.words || "No lines could be read from that — paste the budget's words instead.");
      setRead({ from, rows: lines });
      // Every line the budget has is looked at — the reader's own "left out" lines (a fee, a payment) are money only here too.
      setRows(rowsOf(lines.map((x) => ({ name: x.name, amount: x.amount }))));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that.");
    } finally {
      setBusy(null);
    }
  }

  function readText() {
    if (!text.trim()) return setError("Paste the budget first — or pick a file.");
    const form = new FormData();
    form.set("text", text);
    void send(form, "what you pasted", "Reading…");
  }

  async function pick(file: File) {
    const form = new FormData();
    const kind = fileKind(file);
    const from = file.name.length > 48 ? `${file.name.slice(0, 45)}…` : file.name;
    try {
      if (kind === "words") form.set("text", await file.text());
      else if (kind === "office") form.set("file", file);
      else if (kind === "pdf") {
        setBusy("Opening the PDF…");
        const pdf = await pdfBudget(file);
        if (pdf.text) form.set("text", pdf.text);
        pdf.images.forEach((b, i) => form.append("image", b, `page-${i + 1}.jpg`));
      } else if (kind === "picture") {
        setBusy("Opening the photo…");
        form.append("image", await photoJpeg(file), "photo.jpg");
      } else return setError("JobFlex reads CSV, Excel, Word, PDF and photos. Paste the budget's words for anything else.");
    } catch (err) {
      setBusy(null);
      return setError(err instanceof Error ? err.message : "Couldn't open that file.");
    }
    await send(form, from, form.has("image") ? "Reading the picture — up to half a minute…" : "Reading…");
  }

  const edit = (key: string, patch: Partial<Row>) => setRows((cur) => (cur ? cur.map((r) => (r.key === key ? { ...r, ...patch } : r)) : cur));
  const picked = (rows ?? []).filter((r) => r.on && r.name.trim());
  const pickedTotal = picked.reduce((n, r) => n + r.amount, 0);
  const moneyOnly = (rows ?? []).filter((r) => !r.stage);
  const budgetSum = read ? read.rows.filter((x) => x.include).reduce((n, x) => n + x.amount, 0) : 0;

  async function build() {
    if (!rows || !picked.length || busy) return;
    setBusy("Building the stages…");
    setError(null);
    try {
      // The budget saved with them: the reader's own ticked lines, by the kind each saves under.
      const byKind = new Map<string, number>();
      if (read && saveBudget) for (const x of read.rows) if (x.include && x.amount > 0) byKind.set(x.kind, (byKind.get(x.kind) ?? 0) + x.amount);
      const r = await buildStagesFromBudget(projectId, {
        stages: picked.map((p) => ({ name: p.name.trim(), amount: p.amount, steps: p.steps.map((x) => x.trim()).filter(Boolean) })),
        budget: read && saveBudget && byKind.size ? [...byKind].map(([name, amount]) => ({ name, amount })) : null,
      });
      if (!r.ok) return setError(r.error);
      const words = [
        r.added ? `${r.added} stage${r.added === 1 ? "" : "s"} built from the budget, each with its steps` : "No new stage — the project already has a stage for each of those",
        r.skipped.length ? `${r.skipped.length} already had a stage (${r.skipped.slice(0, 3).join(", ")}${r.skipped.length > 3 ? "…" : ""})` : null,
        r.budget != null ? `the cost budget is set at ${whole(r.budget)}` : null,
      ]
        .filter(Boolean)
        .join("; ");
      onBuilt(`${words}.`);
      onClose();
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <BlueprintSheet
      open
      onClose={() => busy === null && onClose()}
      title="Build the stages from a budget"
      description="Each line of work on your budget becomes a stage — in building order, with its amount and its steps."
      width="min(860px, 100%)"
      footer={
        rows ? (
          <>
            <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => { setRows(null); setError(null); }} data-sfb-back>
              Back
            </button>
            <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null || !picked.length} onClick={() => void build()} data-sfb-build>
              {busy ?? (picked.length ? `Build ${picked.length} stage${picked.length === 1 ? "" : "s"}` : "Tick the stages to build")}
            </button>
          </>
        ) : undefined
      }
    >
      <div className={s.sheet} data-sfb data-sfb-step={rows ? "stages" : "list"}>
        {!rows ? (
          <>
            <ol className={s.how} data-sfb-how>
              <li>
                <span className={s.howNo}>1</span>
                <span>
                  <b>Give it the list.</b> The budget you already have — pasted, or a file.
                </span>
              </li>
              <li>
                <span className={s.howNo}>2</span>
                <span>
                  <b>See the stages.</b> Foundation $20,000 becomes a stage with its steps: footings, walls, backfill.
                </span>
              </li>
              <li>
                <span className={s.howNo}>3</span>
                <span>
                  <b>Change and build.</b> Rename, untick, add a step — then one press.
                </span>
              </li>
            </ol>

            {budgetNamesWork ? (
              <div className={s.own} data-sfb-own>
                <span>
                  <b>This project already has a budget by work</b>
                  <span className={s.ownSub}>
                    {budgetLines.length} lines · {whole(budgetLines.reduce((n, l) => n + l.amount, 0))}
                  </span>
                </span>
                <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null} onClick={useProject} data-sfb-use-project>
                  Use this budget
                </button>
              </div>
            ) : null}

            <div className={s.part}>
              <h4 className={s.partHead}>{budgetNamesWork ? "Or a different list" : "Paste the budget, or pick a file"}</h4>
              <textarea className={s.input} rows={8} value={text} placeholder={PLACEHOLDER} onChange={(e) => setText(e.target.value)} aria-label="The budget, pasted" data-sfb-text />
              <div className={s.row}>
                <button type="button" className={`bps-btn ${budgetNamesWork ? "bps-btn--ghost" : "bps-btn--primary"}`} disabled={busy !== null} onClick={readText} data-sfb-read>
                  {busy ?? "Read it"}
                </button>
                <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => fileRef.current?.click()} data-sfb-upload>
                  Upload a file
                </button>
                <span className={s.hint}>CSV, Excel, PDF, Word or a photo of it</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx,.docx,.pdf,image/*"
                  style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void pick(f);
                  }}
                  data-sfb-file
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <p className={s.sum} data-sfb-sum>
              <b>
                {picked.length} stage{picked.length === 1 ? "" : "s"}
              </b>{" "}
              · {whole(pickedTotal)}
              {read ? ` · from ${read.from}` : " · from this project's budget"}
              {moneyOnly.length ? ` · ${moneyOnly.length} line${moneyOnly.length === 1 ? " is" : "s are"} money only, left out` : ""}
            </p>
            <div className={s.list} role="list">
              {rows.map((r) => (
                <div key={r.key} role="listitem" className={`${s.item} ${r.on ? s.itemOn : s.itemOff}`} data-sfb-row data-sfb-on={r.on ? "1" : "0"} data-sfb-known={r.known ? "1" : "0"}>
                  <input type="checkbox" className={s.tick} checked={r.on} onChange={(e) => edit(r.key, { on: e.target.checked })} aria-label={`Build the stage ${r.name}`} data-sfb-tick />
                  <div className={s.itemMain}>
                    <div className={s.itemTop}>
                      <input className={s.name} value={r.name} maxLength={120} onChange={(e) => edit(r.key, { name: e.target.value })} aria-label="Stage name" data-sfb-name />
                      <span className={s.amount} data-sfb-amount>
                        {r.amount > 0 ? whole(r.amount) : "no figure"}
                      </span>
                    </div>
                    {r.why ? (
                      <p className={s.why} data-sfb-why>
                        Left out: {r.why}. Tick it to make it a stage anyway.
                      </p>
                    ) : null}
                    {r.lines.length > 1 ? <p className={s.merged}>One stage from {r.lines.length} lines: {r.lines.join(", ")}</p> : null}
                    {r.on ? (
                      <div className={s.steps} data-sfb-steps>
                        {r.steps.map((st, i) => (
                          <span key={`${st}-${i}`} className={s.step}>
                            {st}
                            <button type="button" aria-label={`Take out the step ${st}`} onClick={() => edit(r.key, { steps: r.steps.filter((_, k) => k !== i) })}>
                              ×
                            </button>
                          </span>
                        ))}
                        <form
                          className={s.addStep}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const v = r.adding.trim();
                            if (v) edit(r.key, { steps: [...r.steps, v].slice(0, 20), adding: "" });
                          }}
                        >
                          <input value={r.adding} maxLength={200} placeholder={r.steps.length ? "+ a step" : "No steps yet — type the first"} onChange={(e) => edit(r.key, { adding: e.target.value })} aria-label={`A step for ${r.name}`} data-sfb-add-step />
                        </form>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            {read ? (
              <label className={s.also} data-sfb-also>
                <input type="checkbox" checked={saveBudget} onChange={(e) => setSaveBudget(e.target.checked)} data-sfb-save-budget />
                <span>
                  <b>Also set this list as the project&apos;s cost budget</b> — {whole(budgetSum)}
                  {hasBudget ? ". It replaces the budget the project has now." : ", so every cost is tracked against it."}
                </span>
              </label>
            ) : null}
          </>
        )}
        {error ? (
          <p className="bps-err" role="alert" data-sfb-error>
            {error}
          </p>
        ) : null}
      </div>
    </BlueprintSheet>
  );
}
