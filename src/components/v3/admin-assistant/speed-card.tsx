"use client";

// ADMIN · AI OPERATOR · SPEED (2026-12-02) — every request to the Operator is timed stage by stage under one Trace ID
// (lib/assistant/trace); this is those measurements for a day, a week or a month: how long a request takes
// (typical, slow, worst), where the time goes, whether the targets are met, the page's own times for spoken requests,
// and the latest and the week's slowest requests by their Trace ID. Names and times only — never what was said. Nothing here is
// synthesised: a number that was not measured is a dash.

import { useState } from "react";
import type { OperatorSpeed } from "@/lib/assistant/speedReport";
import { STAGES, STAGE_WORDS, msWords, otherMs, toolsOf, type Pcts, type Stage, type TraceRow } from "@/lib/assistant/traceShape";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import a from "./assistant.module.css";

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const KIND_WORDS: Record<string, string> = { model: "answered by the model", quick: "a yes, a no or an undo", pick: "a numbered reply", closed: "refused (plan or role)", limit: "over the plan's limit", error: "failed" };

function Row({ label, p, share }: { label: string; p: Pcts; share?: number }) {
  return (
    <tr>
      <td className={a.cell}>{label}</td>
      <td className={`${a.cTime} ${s.mono}`}>{msWords(p.p50)}</td>
      <td className={`${a.cTime} ${s.mono}`}>{msWords(p.p95)}</td>
      <td className={`${a.cTime} ${s.mono}`}>{msWords(p.p99)}</td>
      <td className={a.cShare}>
        {share === undefined ? null : (
          <span className={a.share}>
            <span className={a.shareTrack}>
              <span className={a.shareBar} style={{ width: `${Math.max(share ? 2 : 0, Math.min(100, share))}%` }} />
            </span>
            <span className={`${a.shareNum} ${s.mono}`}>{share}%</span>
          </span>
        )}
      </td>
    </tr>
  );
}

/** Requests one to a row, by their Trace ID: when, how long the answer took, the model's share, JobFlex's own, and
 *  what it did (the tools it called — never what was said). */
function Requests({ title, rows, name }: { title: string; rows: readonly TraceRow[]; name: string }) {
  if (!rows.length) return null;
  return (
    <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-requests={name}>
      <thead>
        <tr>
          <th>{title}</th>
          <th className={a.cTime}>Answer</th>
          <th className={a.cTime}>Model</th>
          <th className={a.cTime}>JobFlex</th>
          <th className={a.cShare}>What it did</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className={a.cell}>
              <div className={s.mono}>{r.id}</div>
              <div className={a.toolId}>
                {when(r.createdAt)} · {r.channel}
                {r.spoken ? " · spoken" : ""}
                {r.ok ? "" : " · failed"}
              </div>
            </td>
            <td className={`${a.cTime} ${s.mono}`}>{msWords(r.replyMs ?? r.totalMs)}</td>
            <td className={`${a.cTime} ${s.mono}`}>
              {msWords(r.modelMs)}
              {r.rounds ? (
                <div className={a.toolId}>
                  {r.rounds} round{r.rounds === 1 ? "" : "s"}
                </div>
              ) : null}
            </td>
            <td className={`${a.cTime} ${s.mono}`}>
              {msWords(r.authMs + r.startMs + r.contextMs + r.toolMs + r.keepMs + otherMs(r))}
              <div className={a.toolId}>{r.dbCount} queries</div>
            </td>
            <td className={`${a.cShare} ${s.mono}`}>{toolsOf(r).join(" → ") || KIND_WORDS[r.kind] || r.kind}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SpeedCard({ speed }: { speed: OperatorSpeed }) {
  const [period, setPeriod] = useState<OperatorSpeed["periods"][number]["id"]>("7d");

  if (!speed.ready) {
    return (
      <div className="card" data-speed-card="not-ready">
        <div className="card-head">
          <div className="card-titles">
            <div className="card-title">Speed</div>
          </div>
          <div className={a.colHead}>Not measuring yet</div>
        </div>
        <p className={a.note}>The timing table isn&apos;t on this database yet. Once it is added, every request to the Operator is timed stage by stage and shows here.</p>
      </div>
    );
  }

  const cur = speed.periods.find((p) => p.id === period) ?? speed.periods[0];
  const m = cur.summary;
  const kinds = Object.entries(m.kinds).sort((x, y) => y[1] - x[1]);

  return (
    <div className="card" data-speed-card="ready">
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">Speed</div>
        </div>
        <div className={a.periods} role="group" aria-label="Period">
          {speed.periods.map((p) => (
            <button key={p.id} type="button" className={`btn btn-ghost ${a.switch} ${p.id === period ? a.periodOn : ""}`} aria-pressed={p.id === period} data-speed-period={p.id} onClick={() => setPeriod(p.id)}>
              {p.words}
            </button>
          ))}
        </div>
      </div>
      <hr className="card-rule" />

      {m.n === 0 ? (
        <p className={a.note} data-speed-empty>
          No request was timed in this period. Ask the Operator something and come back — each request shows here a few seconds after its answer.
        </p>
      ) : (
        <>
          <div className={s.mix}>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Requests timed</div>
              <div className={s.mixVal} data-speed-n>
                {m.n}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Typical answer</div>
              <div className={s.mixVal} data-speed-p50>
                {msWords(m.reply.p50)}
              </div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Slow · p95</div>
              <div className={s.mixVal}>{msWords(m.reply.p95)}</div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Worst · p99</div>
              <div className={s.mixVal}>{msWords(m.reply.p99)}</div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>First sign of life</div>
              <div className={s.mixVal}>{msWords(m.first.p50)}</div>
            </div>
            <div className={s.mixCell}>
              <div className={s.mixLbl}>Failed</div>
              <div className={`${s.mixVal} ${m.failed ? a.bad : ""}`}>{m.failed}</div>
            </div>
          </div>
          <p className={a.note}>
            The answer times are for requests the AI model answered ({m.kinds.model ?? 0} of {m.n}), from the request reaching the server to its words being handed to the page. Typical: half are faster. Slow: 19 in 20 are faster. Worst: 99 in 100 are faster.{" "}
            {kinds.map(([k, n]) => `${n} ${KIND_WORDS[k] ?? k}`).join(" · ")}.{speed.capped ? " A busy month: only the newest requests were read." : ""}
          </p>

          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-stages>
            <thead>
              <tr>
                <th>Where the time goes</th>
                <th className={a.cTime}>Typical · p50</th>
                <th className={a.cTime}>Slow · p95</th>
                <th className={a.cTime}>Worst · p99</th>
                <th className={a.cShare}>Share of a typical request</th>
              </tr>
            </thead>
            <tbody>
              {([...STAGES, "other"] as Array<Stage | "other">).map((st) => (
                <Row key={st} label={STAGE_WORDS[st]} p={m.stages[st]} share={m.share[st]} />
              ))}
              <Row label="The whole request on the server" p={m.whole} />
            </tbody>
          </table>

          {cur.ways.length > 1 ? (
            <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-ways>
              <thead>
                <tr>
                  <th>By the way a request took</th>
                  <th className={a.cTime}>Typical · p50</th>
                  <th className={a.cTime}>Slow · p95</th>
                  <th className={a.cTime}>Worst · p99</th>
                  <th className={a.cShare}>Requests · rounds of the model</th>
                </tr>
              </thead>
              <tbody>
                {cur.ways.map((w) => (
                  <tr key={w.way} data-speed-way={w.way}>
                    <td className={a.cell}>{w.words}</td>
                    <td className={`${a.cTime} ${s.mono}`}>{msWords(w.reply.p50)}</td>
                    <td className={`${a.cTime} ${s.mono}`}>{msWords(w.reply.p95)}</td>
                    <td className={`${a.cTime} ${s.mono}`}>{msWords(w.reply.p99)}</td>
                    <td className={`${a.cShare} ${s.mono}`}>
                      {w.n} · {w.rounds ?? "—"} round{w.rounds === 1 ? "" : "s"} typical
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-details>
            <thead>
              <tr>
                <th>Inside the stages</th>
                <th className={a.cTime}>Typical · p50</th>
                <th className={a.cTime}>Slow · p95</th>
                <th className={a.cTime}>Worst · p99</th>
                <th className={a.cShare} />
              </tr>
            </thead>
            <tbody>
              <Row label="One round of the AI model" p={m.model.perRound} />
              <Row label="…of it, the wait before the model's first word" p={m.model.firstPiece} />
              <Row label="One database query" p={m.db.perQuery} />
              <tr>
                <td className={a.cell}>Rounds of the model per request</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.rounds.p50 ?? "—"}</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.rounds.p95 ?? "—"}</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.rounds.p99 ?? "—"}</td>
                <td className={a.cShare} />
              </tr>
              <tr>
                <td className={a.cell}>Database queries per request</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.db.count.p50 ?? "—"}</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.db.count.p95 ?? "—"}</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.db.count.p99 ?? "—"}</td>
                <td className={a.cShare} />
              </tr>
              <tr>
                <td className={a.cell}>What the model reads per round (tokens)</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.promptTokens.p50 ? Math.round(m.model.promptTokens.p50).toLocaleString("en-US") : "—"}</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.promptTokens.p95 ? Math.round(m.model.promptTokens.p95).toLocaleString("en-US") : "—"}</td>
                <td className={`${a.cTime} ${s.mono}`} />
                <td className={`${a.cShare} ${s.mono}`}>{m.model.cachedPct === null ? "" : `${m.model.cachedPct}% already kept ready by the AI service`}</td>
              </tr>
              <tr>
                <td className={a.cell}>Tools the model is shown</td>
                <td className={`${a.cTime} ${s.mono}`}>{m.model.toolsShown.p50 ?? "—"}</td>
                <td className={`${a.cTime} ${s.mono}`} />
                <td className={`${a.cTime} ${s.mono}`} />
                <td className={a.cShare} />
              </tr>
            </tbody>
          </table>

          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-voice>
            <thead>
              <tr>
                <th>As the person feels it · {m.client.answered.n} told</th>
                <th className={a.cTime}>Typical · p50</th>
                <th className={a.cTime}>Slow · p95</th>
                <th className={a.cTime}>Worst · p99</th>
                <th className={a.cShare} />
              </tr>
            </thead>
            <tbody>
              <Row label="Spoken: from the last word to the request going out" p={m.client.sent} />
              <Row label="…of it, writing the words down" p={m.client.heard} />
              <Row label="From the request going out to the answer arriving" p={m.client.answered} />
              <Row label="From the answer arriving to its voice starting" p={m.client.voice} />
              <Row label="Spoken: from the last word to its voice" p={m.client.lastWordToVoice} />
            </tbody>
          </table>

          <table className={`${s.tbl} ${s.tblBleed} ${a.tbl} ${a.tblNext}`} data-speed-targets>
            <thead>
              <tr>
                <th>Target</th>
                <th className={a.cTime}>Goal</th>
                <th className={a.cTime}>Measured</th>
                <th className={a.cTime}>Requests</th>
                <th className={a.cShare}>Met</th>
              </tr>
            </thead>
            <tbody>
              {m.targets.map((t) => (
                <tr key={t.id} data-speed-target={t.id}>
                  <td className={a.cell}>{t.words}</td>
                  <td className={`${a.cTime} ${s.mono}`}>
                    p{t.pct} ≤ {msWords(t.maxMs)}
                  </td>
                  <td className={`${a.cTime} ${s.mono}`}>{msWords(t.gotMs)}</td>
                  <td className={`${a.cTime} ${s.mono}`}>{t.n}</td>
                  <td className={a.cShare}>{t.met === null ? <span className={`chip ${s.chipMuted}`}>Not measured</span> : t.met ? <span className="chip ok">Met</span> : <span className={`chip ${s.chipDanger}`}>Not met</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <Requests title="The latest requests" rows={speed.latest} name="latest" />
      <Requests title="The week's slowest requests" rows={speed.slowest} name="slowest" />
    </div>
  );
}
