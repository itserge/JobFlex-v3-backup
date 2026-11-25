"use client";

// THE COMPANY'S CLOCK, ASKED ONCE (2026-11-25; lib/companyClock has the rules).
//
// The AI desk tells callers the company's time; the calendar draws on the device's. When the two differ and nobody
// ever chose the company's zone, the person is asked which is right — one press sets it, the other keeps it, and the
// question is not asked again. After a change, the visits already booked on the old clock are listed with the time
// their callers were told, and one press puts them back on it. A zone that WAS chosen is only named, on the calendar,
// to a device that is somewhere else.

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { keepCompanyClock, moveClockVisits, setCompanyTimezone } from "@/actions/aiDesk";
import { clockNotice, deviceZone, zoneName, type CompanyClockView, type OldClockVisit } from "@/lib/companyClock";
import s from "./company-clock-notice.module.css";

const BOOKING_TAB = "/dashboard/phone?tab=settings&step=booking";

const never = () => () => {};

/** The device's zone, as the browser says it: null on the server and in the browser's first draw (so the two agree),
 *  then the zone. It does not change while the page is open, so there is nothing to listen for. */
function useDeviceZone(): string | null {
  return useSyncExternalStore(never, deviceZone, () => null);
}

/** Whether this device should be asked which clock is right (the notice's "ask") — false until the browser has said
 *  where it is. For the setup counter: the Booking step is not done while the question is open. */
export function useClockAsk(clock: CompanyClockView | null | undefined): boolean {
  const device = useDeviceZone();
  if (!clock?.ask || !device) return false;
  return clockNotice({ company: clock.zone, device, ask: true }) !== null;
}

export function CompanyClockNotice({ clock, canManage, where }: { clock: CompanyClockView; canManage: boolean; where: "desk" | "calendar" }) {
  const router = useRouter();
  const device = useDeviceZone();
  const [busy, setBusy] = useState<null | "use" | "keep" | "move" | "leave">(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  // The visits on the old clock: the page's own (a change made earlier), or the ones this press just found.
  const [found, setFound] = useState<OldClockVisit[] | null>(null);
  const [settled, setSettled] = useState(false);
  const old = found ?? clock.pending;

  const notice = device ? clockNotice({ company: clock.zone, device, ask: clock.ask }) : null;

  const run = async (what: "use" | "keep" | "move" | "leave") => {
    if (busy) return;
    setBusy(what);
    setErr("");
    try {
      if (what === "use" && device) {
        const r = await setCompanyTimezone(device);
        if (!r.ok) return setErr(r.error);
        setFound(r.onOldClock);
        setDone(`Your company's clock is now ${zoneName(device)}. The AI desk tells callers ${zoneName(device)} from the next call.`);
      } else if (what === "keep") {
        const r = await keepCompanyClock();
        if (!r.ok) return setErr(r.error);
        setDone(`Kept: your company's clock stays on ${zoneName(clock.zone)}.`);
      } else {
        const r = await moveClockVisits(what === "move");
        if (!r.ok) return setErr(r.error);
        setFound([]);
        setSettled(true);
        setDone(what === "move" ? (r.moved ? `Moved ${r.moved} visit${r.moved === 1 ? "" : "s"} to the time the customer was told.` : "Nothing needed moving.") : "Left as they are.");
      }
      router.refresh();
    } catch {
      setErr("That didn't save. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  // Visits booked on the old clock: shown until they are moved or left, to the people who can decide.
  if (old.length && canManage && !settled) {
    return (
      <section className={s.card} data-clock-notice="old-visits" aria-label="Visits booked on the old clock">
        <h2 className={s.title}>
          {old.length} visit{old.length === 1 ? "" : "s"} booked on the old clock
        </h2>
        {done ? (
          <p className={`${s.note} ${s.noteOk}`} role="status">
            {done}
          </p>
        ) : null}
        <p className={s.text}>
          {old.length === 1 ? "This visit was" : "These visits were"} booked before the clock changed. The customer was told the first time; your calendar now shows the second.
        </p>
        <ul className={s.list}>
          {old.map((v) => (
            <li key={v.id} data-clock-old-visit>
              <b>
                {v.who} · {v.what}
              </b>
              <span>
                Customer was told {v.told} · calendar now shows {v.now}
              </span>
            </li>
          ))}
        </ul>
        <div className={s.acts}>
          <button type="button" className={s.go} data-clock-move disabled={busy !== null} onClick={() => void run("move")}>
            {busy === "move" ? "Moving…" : "Move to the time the customer was told"}
          </button>
          <button type="button" className={s.keep} data-clock-leave disabled={busy !== null} onClick={() => void run("leave")}>
            {busy === "leave" ? "Saving…" : "Leave as they are"}
          </button>
        </div>
        {err ? (
          <p className={`${s.note} ${s.noteErr}`} role="alert">
            {err}
          </p>
        ) : null}
      </section>
    );
  }

  // The answer just given stays on screen until the page is left.
  if (done) {
    return (
      <p className={s.info} role="status" data-clock-notice="done">
        {done}
      </p>
    );
  }

  if (!notice) return null;

  if (notice.kind === "info") {
    // Said only where the device's clock draws the times: the calendar.
    if (where !== "calendar") return null;
    return (
      <p className={s.info} data-clock-notice="info">
        This calendar shows times on this device&rsquo;s clock ({notice.device}). Your company&rsquo;s clock is {notice.company}
        {notice.gap ? `, ${notice.gap} it: a visit the AI desk books for ${notice.said} shows here at ${notice.shows}.` : ". The two read the same today, but not all year."}{" "}
        {canManage ? <Link href={BOOKING_TAB}>Change the company&rsquo;s clock</Link> : null}
      </p>
    );
  }

  return (
    <section className={s.card} data-clock-notice="ask" aria-label="Your company's clock">
      <h2 className={s.title}>Check your company&rsquo;s clock</h2>
      <p className={s.text}>
        JobFlex has your company on <b>{notice.company}</b>, and this device is on <b>{notice.device}</b>. The AI desk tells callers {notice.company} and books by it
        {notice.gap ? (
          <>
            , so a visit it books for <b>{notice.said}</b> shows on your calendar at <b>{notice.shows}</b>.
          </>
        ) : (
          ". The two read the same today, but not all year."
        )}
      </p>
      {canManage ? (
        <>
          <div className={s.acts}>
            <button type="button" className={s.go} data-clock-use disabled={busy !== null} onClick={() => void run("use")}>
              {busy === "use" ? "Saving…" : `Use ${notice.device}`}
            </button>
            <button type="button" className={s.keep} data-clock-keep disabled={busy !== null} onClick={() => void run("keep")}>
              {busy === "keep" ? "Saving…" : `Keep ${notice.company}`}
            </button>
          </div>
          <p className={s.sub}>
            The desk&rsquo;s answering hours, its calls to new leads, reminders and booking times all follow this clock. Another zone? <Link href={BOOKING_TAB}>Pick it in AI desk setup</Link>.
          </p>
        </>
      ) : (
        <p className={s.sub}>The owner or a manager can set it in AI desk setup, under Booking.</p>
      )}
      {err ? (
        <p className={`${s.note} ${s.noteErr}`} role="alert">
          {err}
        </p>
      ) : null}
    </section>
  );
}
