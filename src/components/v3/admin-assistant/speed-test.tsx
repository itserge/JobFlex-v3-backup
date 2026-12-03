"use client";

// ADMIN · AI OPERATOR · THE SPEED TEST (2026-12-02, lib/assistant/bench) — a button that asks eight everyday
// questions three ways with the real AI model: the long way (the model picks the look-up, then words the answer),
// the short way (a plainly simple look-up is made ahead and the model is asked once), and the short way with only
// the tools the request needs shown — a request as it runs with both switched on. Each row fills as it finishes.
// Times and names only — the answers are not shown or kept. The last run stays on the page.

import { useState } from "react";
import { toast } from "@/components/ui/Toast";
import type { SpeedTestRun } from "@/lib/assistant/bench";
import { SPEED_TEST_ASKS, SPEED_TEST_WAYS, aheadAsks, sameLookups, summarizeSpeedTest, type SpeedTestRow, type SpeedTestWay } from "@/lib/assistant/route";
import { readLines } from "@/lib/assistant/stream";
import { msWords } from "@/lib/assistant/traceShape";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import a from "./assistant.module.css";

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** How another way compares with the long way for one question: "52% less", "the same", "12% more" — or nothing. */
function against(long: SpeedTestRow | undefined, other: SpeedTestRow | undefined): string {
  if (!long?.ok || !other?.ok || !long.ms) return "";
  const pct = Math.round(((long.ms - other.ms) / long.ms) * 100);
  if (Math.abs(pct) < 5) return "the same";
  return pct > 0 ? `${pct}% less` : `${-pct}% more`;
}

/** One typical figure against another, as a share: 3000 → 1650 is "45%"; nothing measured is a dash. */
function lessPct(from: number | null, to: number | null): string {
  if (from === null || to === null || from <= 0) return "—";
  const pct = Math.round(((from - to) / from) * 100);
  if (Math.abs(pct) < 5) return "the same";
  return pct > 0 ? `${pct}% less` : `${-pct}% more`;
}

export function SpeedTestCard({ last }: { last: SpeedTestRun | null }) {
  const [run, setRun] = useState<SpeedTestRun | null>(last);
  const [rows, setRows] = useState<SpeedTestRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const total = SPEED_TEST_ASKS.length * SPEED_TEST_WAYS.length;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setRows([]);
    try {
      const res = await fetch("/api/assistant/speed-test", { method: "POST" });
      if (!res.ok || !res.body) {
        const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
        toast.error("The speed test didn't start", typeof said?.error === "string" ? said.error : "Try again in a minute.");
        setRows(null);
        return;
      }
      let done: SpeedTestRun | null = null;
      let failed: string | null = null;
      await readLines(res.body, (value) => {
        const ev = value as { t?: unknown; row?: unknown; run?: unknown; error?: unknown };
        if (ev.t === "row" && ev.row) setRows((cur) => [...(cur ?? []), ev.row as SpeedTestRow]);
        else if (ev.t === "done" && ev.run) done = ev.run as SpeedTestRun;
        else if (ev.t === "error") failed = typeof ev.error === "string" ? ev.error : "The test didn't finish.";
      });
      if (done) {
        setRun(done);
        setRows(null);
        toast.success("Speed test done", "The table shows the long way, the short way, and the short way with fewer tools.");
      } else {
        toast.error("The speed test didn't finish", failed ?? "The line dropped. Run it again.");
        setRows(null);
      }
    } catch {
      toast.error("The speed test didn't finish", "Check your connection and run it again.");
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  const shown = rows ?? run?.rows ?? [];
  // The headline is the plain look-ups — the questions the short way really takes a shorter way for; all eight follow.
  const plain = aheadAsks(shown);
  const long = summarizeSpeedTest(shown, "all", plain);
  const short = summarizeSpeedTest(shown, "short", plain);
  // The third way is the short way with only the tools a request needs shown: a round of it against a round with all.
  const allLong = summarizeSpeedTest(shown, "all");
  const fit = summarizeSpeedTest(shown, "fit", plain);
  const fitAll = summarizeSpeedTest(shown, "fit");
  const of = (say: string, way: SpeedTestWay) => shown.find((r) => r.say === say && r.way === way);
  const allShown = shown.find((r) => r.way === "all" && typeof r.shown === "number")?.shown ?? null;

  return (
    <div className="card" data-speed-test={busy ? "running" : run ? "done" : "never"}>
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">Speed test</div>
        </div>
        <div className={a.periods}>
          <button type="button" className={`btn btn-ghost ${a.switch}`} disabled={busy} data-speed-test-run onClick={start}>
            {busy ? `Asking… ${rows?.length ?? 0} of ${total}` : "Run the speed test"}
          </button>
        </div>
      </div>
      <hr className="card-rule" />
      <p className={a.note}>
        Asks {SPEED_TEST_ASKS.length} everyday questions three ways with the real AI model and your own company&apos;s records: the long way (the AI picks what to look up, then words the answer), the short way (a plainly simple question is looked up at once and the AI is asked one time), and the short
        way with fewer tools (the AI is shown only the tools the request needs). Nothing is changed and nothing is put in your conversation. A run takes about two minutes and costs a few cents of AI use. The figures on top are typical times (half are faster); &quot;plain look-ups&quot; are the questions the
        short way looked up ahead.
        {run && !busy ? ` Last run: ${when(run.at)} on ${run.model}.` : ""}
      </p>

      {shown.length ? (
        <>
          <div className={s.mix}>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Long way</div>
              <div className={s.mixVal} data-speed-test-long>
                {msWords(long.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Short way</div>
              <div className={s.mixVal} data-speed-test-short>
                {msWords(short.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Short + fewer tools</div>
              <div className={s.mixVal} data-speed-test-fit>
                {msWords(fit.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Saved in all</div>
              <div className={s.mixVal} data-speed-test-less>
                {lessPct(long.typicalMs, fit.typicalMs ?? short.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>A round, all tools</div>
              <div className={s.mixVal} data-speed-test-round-all>
                {msWords(allLong.roundMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>A round, fewer tools</div>
              <div className={s.mixVal} data-speed-test-round-fit>
                {msWords(fitAll.roundMs)}
              </div>
            </div>
          </div>
          <p className={a.note} data-speed-test-reads>
            The first three are the plain look-ups, whole. A round is one question to the AI: with all {allShown ?? ""} tools shown, or with only the tools the request needs. First word of the answer on plain look-ups: {msWords(long.firstWordMs)} the long way, {msWords(short.firstWordMs)} the short way,{" "}
            {msWords(fit.firstWordMs)} with fewer tools as well. What the AI reads per round: {allLong.roundTokens === null ? "—" : allLong.roundTokens.toLocaleString("en-US")} tokens with all its tools, {fitAll.roundTokens === null ? "—" : fitAll.roundTokens.toLocaleString("en-US")} with fewer.
          </p>
          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-test-rows>
            <thead>
              <tr>
                <th>Question</th>
                <th className={a.cWay}>The long way</th>
                <th className={a.cWay}>The short way</th>
                <th className={a.cWay}>Short way + fewer tools</th>
                <th className={a.cLooked}>What it looked up</th>
              </tr>
            </thead>
            <tbody>
              {SPEED_TEST_ASKS.map((q) => {
                const l = of(q.say, "all");
                const sh = of(q.say, "short");
                const f = of(q.say, "fit");
                const same = sameLookups(l, sh);
                const note = l?.note ?? sh?.note ?? f?.note ?? null;
                const cell = (r: SpeedTestRow | undefined, extra: string) => (
                  <td className={`${a.cWay} ${s.mono}`}>
                    {r ? (r.ok ? msWords(r.ms) : "failed") : busy ? "…" : "—"}
                    {r?.ok ? (
                      <div className={a.toolId}>
                        {r.rounds} round{r.rounds === 1 ? "" : "s"}
                        {extra ? ` · ${extra}` : ""}
                      </div>
                    ) : null}
                  </td>
                );
                return (
                  <tr key={q.say} data-speed-test-row={sh?.ahead ? "ahead" : "plain"}>
                    <td className={a.cell}>
                      {q.say}
                      {note ? <div className={a.lastError}>{note}</div> : null}
                    </td>
                    {cell(l, "")}
                    {cell(sh, [sh?.ahead ? "ahead" : "", against(l, sh)].filter(Boolean).join(" · "))}
                    {cell(f, [f?.ahead ? "ahead" : "", typeof f?.shown === "number" ? `${f.shown} tools` : "", f?.tools.includes("more_tools") ? "asked for more" : "", against(l, f)].filter(Boolean).join(" · "))}
                    <td className={`${a.cLooked} ${s.mono}`}>
                      {(sh ?? l)?.tools.length ? [...new Set((sh ?? l)!.tools)].join(", ") : sh || l ? "nothing" : ""}
                      {same === false ? <div className={a.lastError}>the long way looked up: {[...new Set(l!.tools)].join(", ") || "nothing"}</div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}
