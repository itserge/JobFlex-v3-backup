"use client";
// CALL BACKS (owner, 2026-11-23: a caller asked "call me back in five minutes", the desk said yes, and nobody called —
// "Desk calls back itself"). A card under Call new leads, the same frame: one switch — on until the owner turns it
// off — and the rules the desk keeps, so the owner knows exactly when it dials (lib/aiDesk/callBack). The promises
// themselves are listed on the Calls tab (desk-scheduled-calls).
import { useState } from "react";
import { PhoneForwarded } from "lucide-react";
import { setDeskCallBacks } from "@/actions/aiDesk";
import type { DeskSettingsData } from "@/components/v3/settings-blueprint/settings-data";
import s from "./ai-desk.module.css";

export function DeskCallBacks({ desk }: { desk: DeskSettingsData }) {
  const cb = desk.callBacks;
  const [on, setOn] = useState(cb.on);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // On, but the desk could not dial right now: it says why — until then the desk takes a message instead.
  const waiting = on && !cb.ready;

  async function save(next: boolean) {
    if (busy) return;
    const prev = on;
    setOn(next);
    setBusy(true);
    setNote(null);
    try {
      const r = await setDeskCallBacks(next);
      if (r.ok) setNote({ ok: true, text: r.note ?? "Saved." });
      else {
        setOn(prev);
        setNote({ ok: false, text: r.error });
      }
    } catch {
      setOn(prev);
      setNote({ ok: false, text: "Couldn't save. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.panel} aria-labelledby="desk-call-backs-t" id="desk-call-backs" data-desk-call-backs>
      <header className={s.panelHead}>
        <PhoneForwarded size={18} strokeWidth={2.2} aria-hidden className={s.panelIcon} />
        <div className={s.panelTitles}>
          <h3 id="desk-call-backs-t">Call backs</h3>
          <p>When a caller says &ldquo;call me back in five minutes&rdquo; or &ldquo;call me at three&rdquo;, the desk calls them at that time and picks up where the call stopped.</p>
        </div>
        <span className={s.chip} data-tone={on ? (waiting ? "check" : "done") : undefined}>
          {on ? "On" : "Off"}
        </span>
      </header>
      <div className={s.panelBody}>
        <div className={s.root}>
          <label className={s.switch} data-desk-call-backs-switch>
            <input type="checkbox" checked={on} disabled={busy || !desk.canManage} onChange={(e) => void save(e.target.checked)} />
            <span>
              <b>Have the desk call back itself</b>
              <span className={s.note}>
                {waiting && cb.why ? `Not able to call right now: ${cb.why} Until then the desk takes a message for your team.` : "Off, the desk promises no time: it takes the message and says your team will call back."}
              </span>
            </span>
          </label>

          <div className={s.sec}>
            <span className={s.h}>What the desk keeps to</span>
            <ul className={s.rules}>
              <li>Calls only at the time the caller asked for, between 8 AM and 8 PM your time, within a week.</li>
              <li>Says it&rsquo;s your AI assistant calling back on a recorded line, as they asked.</li>
              <li>Doesn&rsquo;t call if someone on your team reached them first, or if they call in again before the time.</li>
              <li>No answer: a short voicemail with your number. If the desk can&rsquo;t place the call, your team is told to call them.</li>
            </ul>
            <p className={s.note}>Every promised call is listed on the Calls tab under Scheduled calls, where you can call one off. A call back uses desk minutes like any call.</p>
          </div>

          <p className={`${s.note} ${note ? (note.ok ? s.noteOk : s.noteErr) : ""}`} role="status" aria-live="polite">
            {note?.text ?? ""}
          </p>
        </div>
      </div>
    </section>
  );
}
