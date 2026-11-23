"use client";
// SCHEDULED CALLS (owner, 2026-11-23: "show in the ai desk scheduled calls and when"). The calls the desk has promised
// a caller — "call me back in five minutes" — and will place itself (lib/aiDesk/callBack): who, the number, when, what
// it is about. On the Calls tab, above the call log, in both editions (it rides in the workspace header). A waiting
// one can be called off; the last few that ended stay two days, so "did it call?" has an answer on the page.
import { useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { CalendarClock } from "lucide-react";
import { cancelLeadCallBack } from "@/actions/leads";
import { scheduledCallState, type ScheduledCall } from "@/lib/aiDesk/callBackShared";
import s from "./desk-scheduled-calls.module.css";

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function DeskScheduledCalls({ rows }: { rows: ScheduledCall[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const shown = rows.map((r) => (gone.includes(r.leadId) && r.status === "waiting" ? { ...r, status: "cancelled" as const, note: "called off by the team" } : r));
  const open = shown.filter((r) => r.status === "waiting" || r.status === "calling");
  const ended = shown.filter((r) => r.status !== "waiting" && r.status !== "calling");

  async function callOff(r: ScheduledCall) {
    if (busy) return;
    setBusy(r.leadId);
    setNote(null);
    try {
      const out = await cancelLeadCallBack(r.leadId);
      setNote({ ok: out.ok, text: out.message });
      if (out.ok) {
        setGone((g) => [...g, r.leadId]);
        router.refresh();
      }
    } catch {
      setNote({ ok: false, text: "That couldn't be called off. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  }

  const row = (r: ScheduledCall) => {
    const st = scheduledCallState(r);
    return (
      <li key={`${r.leadId}-${r.dueAt}`} className={s.row} data-scheduled-row={r.status}>
        <div className={s.when}>
          <b>{cap(r.when)}</b>
          <span className={s.state} data-tone={st.tone}>
            {st.label}
          </span>
        </div>
        <div className={s.who}>
          <b>
            {r.name} <span className={s.phone}>{r.phone}</span>
          </b>
          {r.about ? <span className={s.about}>{r.about}</span> : null}
          {r.status !== "waiting" && r.status !== "calling" && r.note ? <span className={s.about}>{cap(r.note)}.</span> : null}
        </div>
        <div className={s.acts}>
          <Link href={`/dashboard/leads/${r.leadId}` as Route} className={s.link}>
            Open lead
          </Link>
          {r.status === "waiting" ? (
            <button type="button" className={s.off} onClick={() => void callOff(r)} disabled={busy !== null} data-scheduled-cancel>
              {busy === r.leadId ? "Calling off…" : "Don't call"}
            </button>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <section className={s.card} aria-labelledby="desk-scheduled-t" data-desk-scheduled>
      <header className={s.head}>
        <CalendarClock size={18} strokeWidth={2.2} aria-hidden className={s.icon} />
        <div className={s.titles}>
          <h2 id="desk-scheduled-t">Scheduled calls</h2>
          <p>When a caller asks the desk to call back at a time, the desk places that call itself. It shows here until it is made.</p>
        </div>
        <span className={s.count} data-tone={open.length ? "info" : undefined} data-scheduled-count>
          {open.length ? `${open.length} waiting` : "None waiting"}
        </span>
      </header>
      {open.length ? <ul className={s.list}>{open.map(row)}</ul> : <p className={s.empty}>No calls are scheduled right now.</p>}
      {ended.length ? (
        <>
          <p className={s.sub}>Last two days</p>
          <ul className={s.list} data-ended>
            {ended.map(row)}
          </ul>
        </>
      ) : null}
      <p className={`${s.note} ${note ? (note.ok ? s.noteOk : s.noteErr) : ""}`} role="status" aria-live="polite">
        {note?.text ?? ""}
      </p>
    </section>
  );
}
