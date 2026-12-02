"use client";

// ADMIN · AI OPERATOR · THE SPEED TEST (2026-12-02, lib/assistant/bench) — a button that asks eight everyday
// questions twice with the real AI model: the long way (the model picks the look-up, then words the answer) and the
// short way (a plainly simple look-up is made ahead and the model is asked once). Each row fills as it finishes.
// Times and names only — the answers are not shown or kept. The last run stays on the page.

import { useState } from "react";
import { toast } from "@/components/ui/Toast";
import type { SpeedTestRun } from "@/lib/assistant/bench";
import { SPEED_TEST_ASKS, aheadAsks, sameLookups, summarizeSpeedTest, type SpeedTestRow } from "@/lib/assistant/route";
import { readLines } from "@/lib/assistant/stream";
import { msWords } from "@/lib/assistant/traceShape";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import a from "./assistant.module.css";

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** How much shorter the short way was: "1.62 s less (51%)", or a dash when either is missing. */
function saved(long: SpeedTestRow | undefined, short: SpeedTestRow | undefined): string {
  if (!long?.ok || !short?.ok) return "—";
  const d = long.ms - short.ms;
  if (Math.abs(d) < 50) return "the same";
  const pct = long.ms ? Math.round((Math.abs(d) / long.ms) * 100) : 0;
  return d > 0 ? `${msWords(d)} less (${pct}%)` : `${msWords(-d)} more`;
}

export function SpeedTestCard({ last }: { last: SpeedTestRun | null }) {
  const [run, setRun] = useState<SpeedTestRun | null>(last);
  const [rows, setRows] = useState<SpeedTestRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const total = SPEED_TEST_ASKS.length * 2;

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
        toast.success("Speed test done", "The table shows the long way against the short way.");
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
  const allLong = summarizeSpeedTest(shown, "all");
  const allShort = summarizeSpeedTest(shown, "short");
  const less = long.typicalMs !== null && short.typicalMs !== null && long.typicalMs > 0 ? Math.round(((long.typicalMs - short.typicalMs) / long.typicalMs) * 100) : null;
  const of = (say: string, way: "all" | "short") => shown.find((r) => r.say === say && r.way === way);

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
        Asks {SPEED_TEST_ASKS.length} everyday questions twice with the real AI model and your own company&apos;s records: the long way (the AI picks what to look up, then words the answer) and the short way (a plainly simple question is looked up at once and the AI is asked one time). Nothing is changed and
        nothing is put in your conversation. A run takes about a minute and costs a few cents of AI use. The figures on top are typical times (half are faster); &quot;plain look-ups&quot; are the questions the short way looked up ahead.
        {run && !busy ? ` Last run: ${when(run.at)} on ${run.model}.` : ""}
      </p>

      {shown.length ? (
        <>
          <div className={s.mix}>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Plain look-ups, long way</div>
              <div className={s.mixVal} data-speed-test-long>
                {msWords(long.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Plain look-ups, short way</div>
              <div className={s.mixVal} data-speed-test-short>
                {msWords(short.typicalMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Shorter by</div>
              <div className={s.mixVal} data-speed-test-less>
                {less === null ? "—" : `${less}%`}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>First word, long → short</div>
              <div className={s.mixVal}>
                {msWords(long.firstWordMs)} → {msWords(short.firstWordMs)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>All {SPEED_TEST_ASKS.length}, long way</div>
              <div className={s.mixVal}>{msWords(allLong.typicalMs)}</div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>All {SPEED_TEST_ASKS.length}, short way</div>
              <div className={s.mixVal}>{msWords(allShort.typicalMs)}</div>
            </div>
          </div>
          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-test-rows>
            <thead>
              <tr>
                <th>Question</th>
                <th className={a.cWay}>The long way</th>
                <th className={a.cWay}>The short way</th>
                <th className={a.cWay}>Saved</th>
                <th className={a.cLooked}>What it looked up</th>
              </tr>
            </thead>
            <tbody>
              {SPEED_TEST_ASKS.map((q) => {
                const l = of(q.say, "all");
                const sh = of(q.say, "short");
                const same = sameLookups(l, sh);
                return (
                  <tr key={q.say} data-speed-test-row={sh?.ahead ? "ahead" : "plain"}>
                    <td className={a.cell}>
                      {q.say}
                      {l?.note || sh?.note ? <div className={a.lastError}>{l?.note ?? sh?.note}</div> : null}
                    </td>
                    <td className={`${a.cWay} ${s.mono}`}>
                      {l ? (l.ok ? msWords(l.ms) : "failed") : "…"}
                      {l?.ok ? (
                        <div className={a.toolId}>
                          {l.rounds} round{l.rounds === 1 ? "" : "s"}
                        </div>
                      ) : null}
                    </td>
                    <td className={`${a.cWay} ${s.mono}`}>
                      {sh ? (sh.ok ? msWords(sh.ms) : "failed") : "…"}
                      {sh?.ok ? (
                        <div className={a.toolId}>
                          {sh.rounds} round{sh.rounds === 1 ? "" : "s"}
                          {sh.ahead ? " · looked up ahead" : ""}
                        </div>
                      ) : null}
                    </td>
                    <td className={`${a.cWay} ${s.mono}`}>{saved(l, sh)}</td>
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
