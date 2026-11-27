"use client";

// BUSINESS ADVISOR · YOUR PAST RECORDS (2026-11-26, stage 16 part 1 — an internal test). A past job list, estimates or
// a money spreadsheet, CSV or Excel: read, shown column by column for the owner to set, then as months with what was
// left out — and only on "Keep these monthly sums" kept, as sums. The file travels with each step (packed when it is
// a big CSV, as the client import does) and is never stored. lib/advisor/history holds every rule; actions/advisor
// readAdvisorHistory / removeAdvisorHistory are the only calls. Part 2: for a column the rules could not name, an AI's
// suggestion is shown as one — marked, and set by the owner like every other column.

import { useRef, useState, useTransition } from "react";
import { readAdvisorHistory, removeAdvisorHistory, type HistoryRead } from "@/actions/advisor";
import { AI_SUGGESTED, HISTORY_INTRO, MEASURE_NAME, MEASURE_USES, USES, monthName, overlaps, type Guess, type HistMeasure, type HistSummary, type HistoryRecord, type UseId } from "@/lib/advisor/history";
import { money } from "@/lib/advisor/numbers";
import type { HistoryView } from "@/lib/advisor/server";
import s from "./advisor.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const ACCEPT = ".csv,.tsv,.txt,.xlsx,.xlsm";

/** A big CSV packed (gzip) before it travels — the server opens it again. An Excel file is packed already. */
async function packed(file: File): Promise<File> {
  if (typeof CompressionStream === "undefined" || file.size < 100_000 || /\.(xlsx|xlsm|gz)$/i.test(file.name)) return file;
  try {
    const blob = await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    return blob.size < file.size ? new File([blob], `${file.name}.gz`, { type: "application/gzip" }) : file;
  } catch {
    return file;
  }
}

function MonthsTable({ months, measures }: { months: HistSummary["months"]; measures: HistMeasure[] }) {
  const keys = Object.keys(months).sort();
  return (
    <div className={s.hTableWrap}>
      <table className={s.hTable} data-history-months>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Rows</th>
            {measures.map((m) => (
              <th key={m} scope="col">
                {MEASURE_NAME[m]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k} data-month={k}>
              <th scope="row">{monthName(k)}</th>
              <td>{months[k].rows}</td>
              {measures.map((m) => (
                <td key={m}>{months[k].sums[m] === undefined ? "—" : money(months[k].sums[m]!)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdvisorHistory({ view, hidden }: { view: HistoryView | null; hidden: boolean }) {
  const [record, setRecord] = useState<HistoryRecord | null>(view?.record ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<Extract<HistoryRead, { step: "columns" }> | null>(null);
  const [mapping, setMapping] = useState<UseId[]>([]);
  const [summary, setSummary] = useState<HistSummary | null>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const send = (step: "columns" | "summary" | "keep", f: File, sheet: number, map: UseId[]) =>
    start(async () => {
      setError(null);
      setNote(null);
      try {
        const form = new FormData();
        form.set("file", await packed(f));
        form.set("step", step);
        form.set("sheet", String(sheet));
        form.set("mapping", JSON.stringify(map));
        const res = await readAdvisorHistory(form);
        if (!res.ok) return setError(res.error);
        if (res.step === "columns") {
          setRead(res);
          setMapping(res.guesses.map((g: Guess) => g.use));
          setSummary(null);
        } else if (res.step === "summary") setSummary(res.summary);
        else {
          setRecord(res.record);
          setRead(null);
          setSummary(null);
          setFile(null);
          if (input.current) input.current.value = "";
          setNote("Kept: only the monthly sums. The file was not stored.");
        }
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });
  const remove = (id: string) =>
    start(async () => {
      setError(null);
      try {
        const res = await removeAdvisorHistory(id);
        if (!res.ok) return setError(res.error);
        setRecord(res.record);
        setNote("Taken away.");
      } catch {
        setError("That did not go through. Check the connection and try again.");
      }
    });

  return (
    <section className={s.card} data-advisor-history hidden={hidden} aria-busy={busy}>
      <div className={s.cardHead}>
        <h2>Your past records</h2>
        <span className={s.sub}>Read by rules — an AI only suggests the columns they cannot name</span>
      </div>
      <p className={s.sub} data-history-intro>
        {HISTORY_INTRO}
      </p>
      <label className={s.gAmount}>
        <span className={s.lab}>A CSV or Excel file</span>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setRead(null);
            setSummary(null);
            if (f) send("columns", f, 0, []);
          }}
          data-history-file
        />
      </label>

      {read && file ? (
        <div className={s.gForm} data-history-columns>
          {read.sheets.length > 1 ? (
            <label className={s.gAmount}>
              <span className={s.lab}>Which sheet</span>
              <select value={read.sheet} disabled={busy} onChange={(e) => send("columns", file, Number(e.target.value), [])} data-history-sheet>
                {read.sheets.map((sh, i) => (
                  <option key={sh.name} value={i}>
                    {sh.name} — {sh.rows} rows{sh.more ? " (only the first are read)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <span className={s.lab}>What each column is — check every one</span>
          {read.ai ? (
            <p className={cx(s.note, s.noteWarn)} data-history-ai={read.ai}>
              An AI suggested what {read.ai === 1 ? "1 column is" : `${read.ai} columns are`}, from their names and a few sums or values — never names or addresses. Check {read.ai === 1 ? "it" : "them"} like the rest.
            </p>
          ) : null}
          <ul className={s.hCols}>
            {read.headers.map((h, i) => (
              <li key={`${i}:${h}`} data-history-column={i} data-sure={read.guesses[i].sure ? "yes" : "no"} data-by={read.guesses[i].why === AI_SUGGESTED ? "ai" : "rules"}>
                <div>
                  <b>{h || `Column ${i + 1}`}</b>
                  <small>{read.sample.map((r) => r[i]).filter(Boolean).slice(0, 2).join(" · ") || "empty"}</small>
                  <small className={read.guesses[i].sure ? undefined : s.hAsk}>{read.guesses[i].why}</small>
                </div>
                <select
                  value={mapping[i] ?? "none"}
                  disabled={busy}
                  aria-label={`What “${h || `column ${i + 1}`}” is`}
                  onChange={(e) => {
                    const next = [...mapping];
                    next[i] = e.target.value as UseId;
                    setMapping(next);
                    setSummary(null);
                  }}
                  data-history-use={i}
                >
                  {USES.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <button className={cx(s.btn, s.primary)} type="button" disabled={busy} onClick={() => send("summary", file, read.sheet, mapping)} data-history-preview>
            {busy ? "Reading…" : "Show what I would keep"}
          </button>
        </div>
      ) : null}

      {summary && read && file ? (
        <div className={s.gPlan} data-history-summary>
          <span className={s.lab}>
            From {monthName(summary.from!)} to {monthName(summary.to!)} · {summary.used} of {summary.rows} rows used
          </span>
          <MonthsTable months={summary.months} measures={summary.measures} />
          {summary.flags.length ? (
            <ul className={s.list} data-history-flags>
              {summary.flags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
          <button className={cx(s.btn, s.primary)} type="button" disabled={busy} onClick={() => send("keep", file, read.sheet, mapping)} data-history-keep>
            Keep these monthly sums
          </button>
        </div>
      ) : null}

      {error ? (
        <p className={s.error} role="alert" data-history-error>
          {error}
        </p>
      ) : null}
      {note ? (
        <p className={s.noteOk} role="status" data-history-note>
          {note}
        </p>
      ) : null}

      {record?.imports.length ? (
        <div data-history-kept>
          <span className={s.lab}>Kept from your files</span>
          {overlaps(record).length ? (
            <p className={cx(s.note, s.noteWarn)} data-history-overlaps>
              Two files cover the same months for: {overlaps(record).join("; ")}. Each file&apos;s sums stay its own — they are never added together.
            </p>
          ) : null}
          {record.imports.map((imp) => (
            <details key={imp.id} className={s.hRules} data-history-import={imp.id}>
              <summary>
                {imp.file} — {monthName(imp.from)} to {monthName(imp.to)} · {imp.measures.map((m) => MEASURE_NAME[m].toLowerCase()).join(", ")}
              </summary>
              <div className={s.hBody}>
                <MonthsTable months={imp.months} measures={imp.measures.filter((m) => (MEASURE_USES as readonly string[]).includes(m))} />
                {imp.flags.length ? (
                  <ul className={s.list}>
                    {imp.flags.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                ) : null}
                <button className={cx(s.btn, s.small)} type="button" disabled={busy} onClick={() => remove(imp.id)} data-history-remove={imp.id}>
                  Take these sums away
                </button>
              </div>
            </details>
          ))}
        </div>
      ) : null}
    </section>
  );
}
