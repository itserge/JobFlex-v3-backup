"use client";
// CALL NEW LEADS (owner, 2026-10-31: "the AI desk will also contact those leads when needed"). A card under the
// setup checklist, the same frame as Minutes: one switch, how long a new lead waits for a person, and the rules the
// desk keeps — so the owner turns it on knowing exactly when it dials. The desk's own setup does the talking
// (lib/aiDesk/leadCalls): its greeting turned around, the trade's questions, the open times, booking.
// The calling hours (owner, 2026-11-22 — they were fixed at 9 AM–7 PM, Monday to Saturday): from, to and the days,
// any hours inside 8 AM–8 PM (lib/aiDesk/answerHours); each change saves as it is made, like the rest of the card.
import { useState } from "react";
import { PhoneOutgoing } from "lucide-react";
import { setDeskLeadCalls } from "@/actions/aiDesk";
import { LEAD_CALL_DELAYS } from "@/lib/aiDesk/shared";
import { DAY_NAMES, LEAD_CALL_TIMES, leadCallHoursWords, minuteWords, WEEK_ORDER, type LeadCallHours } from "@/lib/aiDesk/answerHours";
import type { DeskSettingsData } from "@/components/v3/settings-blueprint/settings-data";
import s from "./ai-desk.module.css";

export function DeskLeadCalls({ desk }: { desk: DeskSettingsData }) {
  const lc = desk.leadCalls;
  const [on, setOn] = useState(lc.on);
  const [after, setAfter] = useState(lc.afterMinutes);
  const [hours, setHours] = useState<LeadCallHours>(lc.hours);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Off and not able to dial: the switch stays off and says what is missing.
  const blocked = !on && !lc.ready;

  async function save(nextOn: boolean, nextAfter: number, nextHours?: LeadCallHours) {
    if (busy) return;
    const prev = { on, after, hours };
    setOn(nextOn);
    setAfter(nextAfter);
    if (nextHours) setHours(nextHours);
    setBusy(true);
    setNote(null);
    const back = (text: string) => {
      setOn(prev.on);
      setAfter(prev.after);
      setHours(prev.hours);
      setNote({ ok: false, text });
    };
    try {
      const r = nextHours ? await setDeskLeadCalls(nextOn, nextAfter, nextHours) : await setDeskLeadCalls(nextOn, nextAfter);
      if (r.ok) {
        setHours(r.leadCalls.hours);
        setNote({ ok: true, text: r.note ?? "Saved." });
      } else back(r.error);
    } catch {
      back("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  const words = leadCallHoursWords(hours);
  const lastDay = hours.days.filter(Boolean).length === 1;

  return (
    <section className={s.panel} aria-labelledby="desk-lead-calls-t" id="desk-lead-calls" data-desk-lead-calls>
      <header className={s.panelHead}>
        <PhoneOutgoing size={18} strokeWidth={2.2} aria-hidden className={s.panelIcon} />
        <div className={s.panelTitles}>
          <h3 id="desk-lead-calls-t">Call new leads</h3>
          <p>When a new lead with a phone number hasn&rsquo;t been reached, the desk calls them once: it asks the questions from your setup and books a visit from your open times.</p>
        </div>
        <span className={s.chip} data-tone={on ? "done" : undefined}>
          {on ? "On" : "Off"}
        </span>
      </header>
      <div className={s.panelBody}>
        <div className={s.root}>
          <label className={s.switch} data-desk-lead-calls-switch>
            <input type="checkbox" checked={on} disabled={busy || !desk.canManage || blocked} onChange={(e) => void save(e.target.checked, after)} />
            <span>
              <b>Have the desk call new leads</b>
              <span className={s.note}>
                {blocked && lc.why ? lc.why : "One call a lead, from your desk's number. Every lead page also has a button to have the desk call."}
              </span>
            </span>
          </label>

          <div className={s.sec}>
            <label className={s.h} htmlFor="desk-lead-calls-after">
              Wait for a person first
            </label>
            <p className={s.note}>The desk calls only a lead nobody on the team has reached or booked by then.</p>
            <select id="desk-lead-calls-after" className={s.sel} value={after} disabled={busy || !desk.canManage} onChange={(e) => void save(on, Number(e.target.value))}>
              {LEAD_CALL_DELAYS.map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} minutes` : "1 hour"}
                </option>
              ))}
            </select>
          </div>

          <div className={s.sec} data-desk-lead-call-hours>
            <span className={s.h}>Calling hours</span>
            <p className={s.note}>When the desk may call a new lead by itself, in your company&rsquo;s time. Any hours between 8 AM and 8 PM &mdash; calling rules don&rsquo;t allow calls at night, so not around the clock.</p>
            <div className={s.callHours}>
              <label className={s.callHour}>
                <span className={s.note}>From</span>
                <select className={s.sel} value={hours.from} disabled={busy || !desk.canManage} onChange={(e) => void save(on, after, { ...hours, from: Number(e.target.value) })} data-lead-call-from>
                  {LEAD_CALL_TIMES.filter((m) => m < hours.to).map((m) => (
                    <option key={m} value={m}>
                      {minuteWords(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.callHour}>
                <span className={s.note}>To</span>
                <select className={s.sel} value={hours.to} disabled={busy || !desk.canManage} onChange={(e) => void save(on, after, { ...hours, to: Number(e.target.value) })} data-lead-call-to>
                  {LEAD_CALL_TIMES.filter((m) => m > hours.from).map((m) => (
                    <option key={m} value={m}>
                      {minuteWords(m)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={s.callDays} role="group" aria-label="Days the desk calls new leads">
              {WEEK_ORDER.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={s.callDay}
                  aria-pressed={hours.days[d]}
                  aria-label={DAY_NAMES[d]}
                  title={hours.days[d] && lastDay ? "Keep at least one day — or turn the switch off." : DAY_NAMES[d]}
                  disabled={busy || !desk.canManage || (hours.days[d] && lastDay)}
                  onClick={() => void save(on, after, { ...hours, days: hours.days.map((v, k) => (k === d ? !v : v)) })}
                  data-lead-call-day={d}
                >
                  {DAY_NAMES[d].slice(0, 3)}
                </button>
              ))}
            </div>
          </div>

          <div className={s.sec}>
            <span className={s.h}>What the desk keeps to</span>
            <ul className={s.rules}>
              <li data-lead-call-rule>
                Calls {words.hours} your time, {words.days}. A lead that comes in outside those hours is called when they next start, if that is within 2 days.
              </li>
              <li>Says it&rsquo;s your AI assistant on a recorded line, and asks for the person by name.</li>
              <li>Never calls a number that texted STOP, or anyone who asked not to be called again.</li>
              <li>No answer: a short voicemail with your number. A text follows only to people who agreed to your texts.</li>
            </ul>
            <p className={s.note}>Turn this on only if your lead forms tell people your assistant may call them about their request.</p>
          </div>

          <p className={`${s.note} ${note ? (note.ok ? s.noteOk : s.noteErr) : ""}`} role="status" aria-live="polite">
            {note?.text ?? ""}
          </p>
        </div>
      </div>
    </section>
  );
}
