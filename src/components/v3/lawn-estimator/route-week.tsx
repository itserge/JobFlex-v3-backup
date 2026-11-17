"use client";
// THE SCHEDULE (lawn estimator route days, 2026-10-18; a tab of the estimator in its colours and both languages since
// 2026-11-17 — owner: "schedule inside the lawn estimator"). The week's lawn-plan visits by day, each day in the order
// the crew drives it from the shop, with the drive and the crew's hours; today stands out; "Balance my mowing days"
// gives every yard a weekday by where it is, "Rained out" pushes a day to the next.
import * as React from "react";
import { ChevronLeft, ChevronRight, CloudRain } from "lucide-react";
import s from "./lawn.module.css";
import { LawnTabs } from "./lawn-tabs";
import { useLawnWords } from "./words";
import { balanceMowingDays, loadRouteWeek, rainDelay, type RouteDay } from "@/actions/lawnEstimator";

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
const mondayOf = (d: Date) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = x.getUTCDay() === 0 ? 7 : x.getUTCDay();
  return new Date(x.getTime() - (dow - 1) * 86400000);
};

const dayIn = (timeZone: string | undefined) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return "";
  }
};

export function RouteWeek() {
  const { w, lang, setLang } = useLawnWords();
  const [week, setWeek] = React.useState(() => mondayOf(new Date()));
  const [days, setDays] = React.useState<RouteDay[] | null>(null);
  const [info, setInfo] = React.useState<{ plans: number; unlocated: number; shop: boolean; timeZone: string; next: string | null } | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [crewDays, setCrewDays] = React.useState(5);
  const ws = week.toISOString().slice(0, 10);
  const thisWeek = mondayOf(new Date()).toISOString().slice(0, 10);
  // Today, on the company's own calendar.
  const today = dayIn(info?.timeZone);

  const load = React.useCallback(async () => {
    const r = await loadRouteWeek({ weekStart: ws });
    if (!r.ok) return setMsg(r.error);
    setDays(r.days);
    setInfo({ plans: r.plans, unlocated: r.unlocated, shop: r.shop, timeZone: r.timeZone, next: r.next });
  }, [ws]);
  React.useEffect(() => {
    let live = true;
    loadRouteWeek({ weekStart: ws }).then((r) => {
      if (!live) return;
      if (!r.ok) return setMsg(r.error);
      setDays(r.days);
      setInfo({ plans: r.plans, unlocated: r.unlocated, shop: r.shop, timeZone: r.timeZone, next: r.next });
    });
    return () => {
      live = false;
    };
  }, [ws]);

  return (
    <div className={s.studio} data-lawn-routes>
      <LawnTabs active="schedule" w={w} lang={lang} setLang={setLang} />
      <header className={s.pageHead}>
        <div>
          <h1 className={s.pageTitle}>{w.scheduleTitle}</h1>
          <p className={s.pageSub}>{w.scheduleSub}</p>
        </div>
      </header>
      {msg ? <p className={`${s.note} ${s.noteGood}`}>{msg}</p> : null}
      <section className={s.card}>
        <div className={s.body}>
          <div className={s.row}>
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(new Date(week.getTime() - 7 * 86400000))} aria-label={w.prevWeek} data-lawn-week-prev>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className={s.cardTitle} style={{ fontSize: 14, minWidth: 150, textAlign: "center" }}>
              {ws === thisWeek ? w.thisWeek : w.weekOf(week.toLocaleDateString(w.locale, { month: "short", day: "numeric", timeZone: "UTC" }))}
            </span>
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(new Date(week.getTime() + 7 * 86400000))} aria-label={w.nextWeek} data-lawn-week-next>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {ws !== thisWeek ? (
              <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(mondayOf(new Date()))}>
                {w.thisWeek}
              </button>
            ) : null}
            <span className={s.toolSep} />
            <label className={s.tool} style={{ fontSize: 12.5, fontWeight: 700 }}>
              {w.daysAWeek}
              <select className={s.in} style={{ width: 70, height: 34 }} value={crewDays} onChange={(e) => setCrewDays(Number(e.target.value))}>
                {[3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`${s.btn} ${s.btnSm} ${s.btnLawn}`}
              disabled={busy || !info?.plans}
              onClick={async () => {
                if (!window.confirm(w.balanceSure(w.weekdays[crewDays]))) return;
                setBusy(true);
                const r = await balanceMowingDays({ days: crewDays });
                setBusy(false);
                if (!r.ok) return setMsg(r.error);
                setMsg(w.balanced(r.perDay.map((d) => `${w.weekdays[d.weekday]} ${w.yards(d.yards)} (${hm(d.minutes)})`).join(" · "), r.moved));
                void load();
              }}
              data-lawn-balance
            >
              {busy ? w.balancing : w.balance}
            </button>
          </div>
          {info?.next && days && !days.some((d) => d.stops.length) && info.next.slice(0, 10) > ws ? (
            <p className={`${s.note} ${s.noteGood}`} data-lawn-next-visit>
              {w.nothingThisWeek(new Date(`${info.next}T12:00:00Z`).toLocaleDateString(w.locale, { month: "short", day: "numeric", timeZone: "UTC" }))}{" "}
              <button type="button" className={s.link} onClick={() => setWeek(mondayOf(new Date(`${info.next}T12:00:00`)))} data-lawn-next-go>
                {w.goThere} →
              </button>
            </p>
          ) : null}
          {info ? (
            <p className={s.note}>
              {w.plansActive(info.plans)}
              {info.unlocated ? ` · ${w.unlocated(info.unlocated)}` : ""}
              {info.shop ? "" : ` · ${w.noShop}`}
            </p>
          ) : null}
        </div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        {(days ?? []).filter((d) => new Date(`${d.date}T12:00:00Z`).getUTCDay() !== 0 || d.stops.length).map((d) => {
          const dow = new Date(`${d.date}T12:00:00Z`).getUTCDay();
          const dayLoad = d.crewMinutes + d.driveMinutes;
          const isToday = d.date === today;
          return (
            <section key={d.date} className={`${s.card} ${isToday ? s.dayToday : ""}`} data-lawn-route-day={d.date} data-lawn-today={isToday ? "1" : "0"}>
              <div className={s.head}>
                <div>
                  <div className={s.cardTitle} style={{ fontSize: 13 }}>
                    {w.weekdays[dow]} {Number(d.date.slice(8))}
                    {isToday ? (
                      <span className={s.stamp} data-state="paying" style={{ marginLeft: 8 }}>
                        {w.today}
                      </span>
                    ) : null}
                  </div>
                  <p className={s.cardSub}>{d.stops.length ? `${w.stops(d.stops.length)} · ${hm(d.crewMinutes)} ${w.onSite} · ${hm(d.driveMinutes)} ${w.driving}` : w.nothingBooked}</p>
                </div>
                {d.stops.length ? (
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnSm}`}
                    onClick={async () => {
                      if (!window.confirm(w.rainSure(w.weekdays[dow], d.stops.length))) return;
                      const r = await rainDelay({ date: d.date });
                      if (!r.ok) return setMsg(r.error);
                      setMsg(w.rainMoved(r.moved, r.to));
                      void load();
                    }}
                    data-lawn-rain={d.date}
                  >
                    <CloudRain size={14} aria-hidden="true" /> {w.rainedOut}
                  </button>
                ) : null}
              </div>
              <div className={s.body} style={{ gap: 8 }}>
                {d.stops.length ? (
                  <div className={s.bar} title={`${hm(dayLoad)} / 8h`}>
                    <div className={`${s.barFill} ${s.barFillLawn}`} style={{ width: `${Math.min(100, (dayLoad / 480) * 100)}%`, background: dayLoad > 480 ? "var(--clearc)" : undefined }} />
                  </div>
                ) : null}
                {d.stops.map((x, i) => (
                  <div key={x.visitId} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "0 8px", fontSize: 12.5 }}>
                    <span className={s.stopN}>{i + 1}</span>
                    <span style={{ fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.client}</span>
                    <span />
                    <span className={s.note} style={{ fontSize: 11.5 }}>
                      {new Date(x.startsAt).toLocaleTimeString(w.locale, { hour: "numeric", minute: "2-digit", timeZone: info?.timeZone })} · {x.label} · {x.minutes} {w.min}
                      {x.driveFromPrev ? ` · ${w.minDrive(x.driveFromPrev)}` : ""}
                      {x.located ? "" : ` · ${w.noLocation}`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
