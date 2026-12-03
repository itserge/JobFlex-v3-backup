"use client";

// ADMIN · AI OPERATOR · THE TOOL TEST (2026-12-02, lib/assistant/bench runToolTest) — what a shorter tool list could
// cost is a wrong tool, so it is measured: every tool's own example sentences are asked once with every tool shown
// and once with only the tools the request needs. The AI's first step only — nothing is looked up, nothing is
// changed. The card counts how often it picked the right tool each way and lists every sentence where the two ways
// differ. The sentences are the tools' own examples, not anyone's words.

import { useState } from "react";
import { toast } from "@/components/ui/Toast";
import type { ToolTestRun } from "@/lib/assistant/bench";
import { summarizeToolTest, toolTestDiffs, type ToolTestRow } from "@/lib/assistant/route";
import { readLines } from "@/lib/assistant/stream";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import a from "./assistant.module.css";

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const WHO: Record<string, string> = { all: "Only with every tool shown", fit: "Only with fewer tools", neither: "Neither way" };

export function ToolTestCard({ last }: { last: ToolTestRun | null }) {
  const [run, setRun] = useState<ToolTestRun | null>(last);
  const [rows, setRows] = useState<ToolTestRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setRows([]);
    setTotal(0);
    try {
      const res = await fetch("/api/assistant/speed-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ test: "tools" }) });
      if (!res.ok || !res.body) {
        const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
        toast.error("The tool test didn't start", typeof said?.error === "string" ? said.error : "Try again in a minute.");
        setRows(null);
        return;
      }
      let done: ToolTestRun | null = null;
      let failed: string | null = null;
      await readLines(res.body, (value) => {
        const ev = value as { t?: unknown; row?: unknown; run?: unknown; error?: unknown; asks?: unknown };
        if (ev.t === "start" && typeof ev.asks === "number") setTotal(ev.asks);
        else if (ev.t === "row" && ev.row) setRows((cur) => [...(cur ?? []), ev.row as ToolTestRow]);
        else if (ev.t === "done" && ev.run) done = ev.run as ToolTestRun;
        else if (ev.t === "error") failed = typeof ev.error === "string" ? ev.error : "The test didn't finish.";
      });
      if (done) {
        setRun(done);
        setRows(null);
        toast.success("Tool test done", "The card shows how often the right tool was picked each way.");
      } else {
        toast.error("The tool test didn't finish", failed ?? "The line dropped. Run it again.");
        setRows(null);
      }
    } catch {
      toast.error("The tool test didn't finish", "Check your connection and run it again.");
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  const shown = rows ?? run?.rows ?? [];
  const all = summarizeToolTest(shown, "all");
  const fit = summarizeToolTest(shown, "fit");
  const diffs = busy ? [] : toolTestDiffs(shown);
  const lost = diffs.filter((d) => d.rightWith === "all").length;
  const gained = diffs.filter((d) => d.rightWith === "fit").length;

  return (
    <div className="card" data-tool-test={busy ? "running" : run ? "done" : "never"}>
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">Tool test</div>
        </div>
        <div className={a.periods}>
          <button type="button" className={`btn btn-ghost ${a.switch}`} disabled={busy} data-tool-test-run onClick={start}>
            {busy ? `Asking… ${rows?.length ?? 0}${total ? ` of ${total}` : ""}` : "Run the tool test"}
          </button>
        </div>
      </div>
      <hr className="card-rule" />
      <p className={a.note}>
        Does the AI still pick the right tool when it is shown fewer of them? Every tool has example sentences of what a person says to get it. This asks the AI each one twice — with every tool shown, and with only the tools the request needs — and stops at its first step, so nothing is looked up and nothing
        is changed. A run takes about a minute and costs around ten cents of AI use.
        {run && !busy ? ` Last run: ${when(run.at)} on ${run.model}.` : ""}
      </p>

      {shown.length ? (
        <>
          <div className={s.mix}>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Every tool shown</div>
              <div className={s.mixVal} data-tool-test-all>
                {all.right} of {all.n}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Fewer tools</div>
              <div className={s.mixVal} data-tool-test-fit>
                {fit.right} of {fit.n}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Lost with fewer</div>
              <div className={`${s.mixVal} ${lost ? a.bad : ""}`} data-tool-test-lost>
                {busy ? "…" : lost}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Gained with fewer</div>
              <div className={s.mixVal}>{busy ? "…" : gained}</div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Asked for more</div>
              <div className={s.mixVal} data-tool-test-more>
                {fit.more}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Tools shown, typical</div>
              <div className={s.mixVal}>
                {all.shown ?? "—"} → {fit.shown ?? "—"}
              </div>
            </div>
          </div>
          <p className={a.note}>
            &quot;Right&quot; means the AI&apos;s first step called the tool the sentence belongs to. Some sentences only make sense inside a conversation (&quot;make it 14 wide&quot;, &quot;send it&quot;), so neither way gets every one; what matters is the difference between the two.
            &quot;Asked for more&quot; is how often the AI, shown fewer tools, first asked for another group — that costs it one short extra step.
          </p>
          {diffs.length ? (
            <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-tool-test-diffs>
              <thead>
                <tr>
                  <th>Where the two ways differ, or both miss</th>
                  <th className={a.cLooked}>Its tool</th>
                  <th className={a.cLooked}>Every tool shown picked</th>
                  <th className={a.cLooked}>Fewer tools picked</th>
                  <th className={a.cLooked}>Right</th>
                </tr>
              </thead>
              <tbody>
                {diffs.map((d) => (
                  <tr key={`${d.expect}:${d.say}`} data-tool-test-diff={d.rightWith}>
                    <td className={a.cell}>{d.say}</td>
                    <td className={`${a.cLooked} ${s.mono}`}>{d.expect}</td>
                    <td className={`${a.cLooked} ${s.mono}`}>{d.all.join(", ") || "no tool (it answered or asked)"}</td>
                    <td className={`${a.cLooked} ${s.mono}`}>
                      {d.fit.join(", ") || "no tool (it answered or asked)"}
                      {d.more ? <div className={a.toolId}>after asking for more</div> : null}
                    </td>
                    <td className={`${a.cLooked} ${d.rightWith === "all" ? a.bad : ""}`}>{WHO[d.rightWith]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : busy ? null : (
            <p className={a.note} data-tool-test-same>
              Both ways picked the right tool on every sentence.
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
