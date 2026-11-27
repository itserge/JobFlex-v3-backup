// ADMIN → BUSINESS ADVISOR → PILOT — /admin/advisor/pilot (2026-11-27, stage 20 part 2). The pilot's numbers, one row
// per tester (each person in each company): when they accepted the terms, how long to a first advice, what they told
// and corrected, how often they used it, their ratings and lines, and what their company's AI cost. Platform admins
// only; reads only (lib/advisor/pilotNumbers).
//
// The (admin) layout guards the route group; this page guards itself too.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { dollars, spentWords } from "@/lib/advisor/meter";
import { PILOT_NUMBERS_NOTE, pilotNumbers } from "@/lib/advisor/pilotNumbers";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Business Advisor · Pilot",
  description: "The Business Advisor pilot's numbers — platform admins only.",
  robots: { index: false, follow: false },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string | null) => (iso ? `${MONTHS[new Date(iso).getUTCMonth()]} ${new Date(iso).getUTCDate()}` : "—");
const minutes = (m: number | null) => (m === null ? "—" : m < 60 ? `${m} min` : m < 60 * 48 ? `${Math.round(m / 6) / 10} h` : `${Math.round(m / 1440)} days`);

export default async function AdminAdvisorPilotPage() {
  await requirePlatformAdmin();
  const { rows, notes } = await pilotNumbers();
  return (
    <div data-admin-advisor-pilot>
      <div className="page-head">
        <div>
          <div className="kicker">Platform · Tools · Business Advisor</div>
          <h1 className="page-title">Pilot</h1>
        </div>
        <a className="btn btn-ghost" href="/admin/advisor" data-pilot-back>
          Back to Business Advisor
        </a>
      </div>
      <section className="card">
        <div className="card-head">
          <div className="card-titles">
            <div className="card-title">Testers</div>
            <div className="card-sub">{PILOT_NUMBERS_NOTE}</div>
          </div>
        </div>
        {rows.length === 0 ? (
          <p style={{ margin: 16 }}>Nobody is on the testers list.</p>
        ) : (
          <div style={{ overflowX: "auto", margin: "0 16px 16px" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }} data-pilot-table>
              <thead>
                <tr style={{ textAlign: "left" }}>
                  {["Tester", "Added", "Accepted", "To first advice", "Told", "Corrected", "Advice", "Reports", "Questions", "Weeks kept", "👍", "👎", "AI today", "AI 7 days"].map((h) => (
                    <th key={h} scope="col" style={{ padding: "6px 8px", borderBottom: "1.5px solid currentColor", whiteSpace: "nowrap" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.userId}:${r.organizationId}`} data-pilot-row={r.userId} data-accepted={r.accepted ? "yes" : "no"}>
                    <th scope="row" style={{ padding: "6px 8px", textAlign: "left", fontWeight: 700 }}>
                      {r.name}
                      <br />
                      <small style={{ fontWeight: 400 }}>
                        {r.company}
                        {r.gone ? " · no longer in that company" : ""}
                      </small>
                    </th>
                    <td style={{ padding: "6px 8px" }}>{day(r.addedAt)}</td>
                    <td style={{ padding: "6px 8px" }} data-pilot-accepted>
                      {r.accepted ? day(r.accepted) : "Not yet"}
                    </td>
                    <td style={{ padding: "6px 8px" }} data-pilot-first>
                      {minutes(r.minutesToAdvice)}
                    </td>
                    <td style={{ padding: "6px 8px" }}>{r.told}</td>
                    <td style={{ padding: "6px 8px" }} data-pilot-corrected>
                      {r.corrected}
                    </td>
                    <td style={{ padding: "6px 8px" }}>{r.advice}</td>
                    <td style={{ padding: "6px 8px" }}>{r.reports}</td>
                    <td style={{ padding: "6px 8px" }}>{r.questions}</td>
                    <td style={{ padding: "6px 8px" }}>{r.weeksKept}</td>
                    <td style={{ padding: "6px 8px" }} data-pilot-up>
                      {r.up}
                    </td>
                    <td style={{ padding: "6px 8px" }} data-pilot-down>
                      {r.down}
                    </td>
                    <td style={{ padding: "6px 8px" }}>{spentWords(r.spentTodayCents)}</td>
                    <td style={{ padding: "6px 8px" }}>{r.spentWeekCents ? dollars(r.spentWeekCents) : "$0.00"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <div className="card-head">
          <div className="card-titles">
            <div className="card-title">What they said</div>
            <div className="card-sub">The one-line notes left with a rating, newest first. Their own words, kept as written.</div>
          </div>
        </div>
        {notes.length === 0 ? (
          <p style={{ margin: 16 }}>No notes yet.</p>
        ) : (
          <ul style={{ margin: "0 16px 16px", paddingLeft: 18, display: "grid", gap: 6 }} data-pilot-notes>
            {notes.map((n) => (
              <li key={`${n.at}:${n.note}`}>
                {day(n.at)} · {n.company} · {n.kind} {n.verdict === "up" ? "👍" : "👎"} — “{n.note}”
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
