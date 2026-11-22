"use client";
// WHEN THE DESK ANSWERS (owner, 2026-11-22: "can't find where to set in the AI desk time to call to AI desk from what
// time to what time or 24 hours any time"). Under "Who answers" in Phone & forwarding: any time, or only the hours
// picked for each day (lib/aiDesk/answerHours). "Any time" saves as it is picked; the hours save with their own button.
// Outside them a call goes as when the desk is paused — the business phone, else a message — and the section says so,
// with the company's own clock and what a call would get right now.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { setDeskAnswerHours } from "@/actions/aiDesk";
import { DAY_NAMES, DEFAULT_ANSWER_DAY, deskAnswersAt, overnight, timeWords, WEEK_ORDER, type AnswerDay, type DeskAnswerHours } from "@/lib/aiDesk/answerHours";
import { timezoneWords, type DeskForwarding } from "@/lib/aiDesk/shared";
import { DESK_COPY as C, type DeskSettingsData } from "@/components/v3/settings-blueprint/settings-data";
import { pausedTo } from "./desk-overview";
import s from "./ai-desk.module.css";
import h from "./desk-hours.module.css";

const same = (a: DeskAnswerHours, b: DeskAnswerHours) => JSON.stringify(a) === JSON.stringify(b);

/** `businessPhone` and `forwarding` as the step shows them now (they are saved beside this section). */
export function DeskAnswerHoursSection({ desk, businessPhone, forwarding }: { desk: DeskSettingsData; businessPhone: string; forwarding: DeskForwarding }) {
  const router = useRouter();
  const [saved, setSaved] = useState<DeskAnswerHours>(desk.answerHours);
  const [limited, setLimited] = useState(desk.answerHours.limited);
  const [days, setDays] = useState<AnswerDay[]>(desk.answerHours.days);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  // The company's clock, read in the browser only (the server's minute and the browser's can differ).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const off = busy || !desk.canManage;
  const to = pausedTo({ businessPhone: businessPhone || null, forwarding });
  const dirty = !same({ limited, days }, saved);
  const setDay = (i: number, next: AnswerDay) => setDays((ds) => ds.map((d, k) => (k === i ? next : d)));

  const save = async (next: DeskAnswerHours) => {
    if (busy) return;
    setBusy(true);
    setErr("");
    setNote("");
    try {
      const r = await setDeskAnswerHours(next);
      if (r.ok) {
        setSaved(r.answerHours);
        setLimited(r.answerHours.limited);
        setDays(r.answerHours.days);
        setNote(r.note ?? "");
        router.refresh();
      } else setErr(r.error);
    } catch {
      setErr("Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const pickAny = () => {
    setErr("");
    setNote("");
    setLimited(false);
    // Nothing more to ask: it is saved as picked. The hours stay as they were, for the day they are wanted again.
    if (saved.limited) void save({ limited: false, days: saved.days });
  };
  const pickHours = () => {
    setErr("");
    setNote("");
    setLimited(true);
  };

  const clock = now ? now.toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: desk.timezone }) : "";
  return (
    <div className={s.sec} data-desk-answer-hours={saved.limited ? "hours" : "any"}>
      <div className={s.h}>{C.whenAnswers}</div>
      <div className={s.modes} role="group" aria-label={C.whenAnswers}>
        <button type="button" className={s.mode} aria-pressed={!limited} disabled={off} onClick={pickAny} data-answer-hours-btn="any">
          <b>{C.hoursAny}</b>
          <span>{C.hoursAnySub}</span>
        </button>
        <button type="button" className={s.mode} aria-pressed={limited} disabled={off} onClick={pickHours} data-answer-hours-btn="hours">
          <b>{C.hoursSet}</b>
          <span>{C.hoursSetSub(to)}</span>
        </button>
      </div>

      {limited ? (
        <div className={`${s.sec} ${h.form}`} data-answer-hours-edit>
          <p className={s.note} suppressHydrationWarning>
            {C.hoursZone(timezoneWords(desk.timezone, now ?? undefined))}
          </p>
          <div className={h.list}>
            {WEEK_ORDER.map((i) => {
              const d = days[i];
              const name = DAY_NAMES[i];
              return (
                <div key={i} className={h.dayRow} data-answer-day={i}>
                  <span className={h.dayName}>{name}</span>
                  <label className={h.dayOpen}>
                    <input type="checkbox" checked={!!d} disabled={off} onChange={(e) => setDay(i, e.target.checked ? (d ?? { ...DEFAULT_ANSWER_DAY }) : null)} aria-label={`${name}: ${C.hoursOn.toLowerCase()}`} />
                    <span>{d ? C.hoursOn : C.hoursOff}</span>
                  </label>
                  {d ? (
                    <span className={h.dayTimes}>
                      <input className={s.in} type="time" step={900} value={d.from} disabled={off} onChange={(e) => (e.target.value ? setDay(i, { ...d, from: e.target.value }) : undefined)} aria-label={`${name} from`} />
                      <span aria-hidden>–</span>
                      <input className={s.in} type="time" step={900} value={d.to} disabled={off} onChange={(e) => (e.target.value ? setDay(i, { ...d, to: e.target.value }) : undefined)} aria-label={`${name} to`} />
                    </span>
                  ) : null}
                  {d && overnight(d) ? (
                    <span className={h.dayHint} data-answer-day-hint>
                      {d.from === d.to ? (d.from === "00:00" ? C.hoursAllDay : C.hoursNextDay(timeWords(d.to))) : C.hoursOvernight(timeWords(d.to))}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className={s.note}>{C.hoursTip}</p>
          <div className={s.acts}>
            <button type="button" className={`${s.btn} ${dirty ? s.btnPrimary : ""}`} disabled={off || !dirty} onClick={() => void save({ limited: true, days })} data-answer-hours-save>
              {busy ? C.hoursSaving : C.hoursSave}
            </button>
            {dirty && !busy ? (
              <span className={s.note} data-answer-hours-unsaved>
                {C.hoursUnsaved}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {saved.limited && now ? (
        <p className={s.note} role="status" data-answer-hours-now={deskAnswersAt(saved, now, desk.timezone) ? "yes" : "no"}>
          {deskAnswersAt(saved, now, desk.timezone) ? C.hoursNowYes(clock) : C.hoursNowNo(clock, to)}
        </p>
      ) : null}
      {note ? (
        <p className={`${s.note} ${s.noteOk}`} role="status">
          {note}
        </p>
      ) : null}
      {err ? (
        <p className={`${s.note} ${s.noteErr}`} role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}
