"use client";
// THE SCHEDULE (lawn estimator route days, 2026-10-18; a tab of the estimator in its colours and both languages since
// 2026-11-17). Made plain and smart the same day — owner, looking at an empty week: "how is this work? The scheduling.
// Make it more understandable, especially for Mexican … make smart scheduling". So the page says how it works in three
// numbered lines; lists who is NOT on the schedule yet with the one button that puts them there (a plan waiting for a
// yes → "They said yes", a one-time job → pick its day); shows the week — every stop with Map, Done and Move — and
// what is coming after it, so a week with nothing in it is never a blank page. A client who says yes is put on the
// day of the clients nearest them by the server (lib/lawn/routeServer placeLawnPlan); the page says which day and why.
import * as React from "react";
import Link from "next/link";
import { CalendarPlus, Check, ChevronLeft, ChevronRight, CloudRain, MapPin } from "lucide-react";
import s from "./lawn.module.css";
import { LawnTabs } from "./lawn-tabs";
import { usd } from "./lawn-job-panel";
import { useLawnWords } from "./words";
import { balanceMowingDays, doneLawnStop, loadRouteWeek, moveLawnStop, rainDelay, scheduleLawnJob, startLawnPlan, type RouteWeekData } from "@/actions/lawnEstimator";

const DAY = 86400000;
const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
const mondayOf = (d: Date) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = x.getUTCDay() === 0 ? 7 : x.getUTCDay();
  return new Date(x.getTime() - (dow - 1) * DAY);
};
const dayIn = (timeZone: string | undefined) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return "";
  }
};
/** A YYYY-MM-DD day at noon UTC: safe to add days to and to ask its weekday. */
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

export function RouteWeek() {
  const { w, lang, setLang } = useLawnWords();
  const [week, setWeek] = React.useState(() => mondayOf(new Date()));
  const [data, setData] = React.useState<RouteWeekData | null>(null);
  const [msg, setMsg] = React.useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [sure, setSure] = React.useState<string | null>(null);
  const [crewDays, setCrewDays] = React.useState(5);
  // The day picked for each one-time job waiting for one.
  const [jobDay, setJobDay] = React.useState<Record<string, string>>({});
  const ws = week.toISOString().slice(0, 10);
  const thisWeek = mondayOf(new Date()).toISOString().slice(0, 10);
  const today = dayIn(data?.timeZone);

  // The week on screen is read again after every button — always the week shown NOW (a button may have turned the
  // page to another week), and only the latest answer is kept: an older week's answer coming in late must not put its
  // days back under this week's title.
  const wsNow = React.useRef(ws);
  const asked = React.useRef(0);
  React.useEffect(() => {
    wsNow.current = ws;
  });
  const load = React.useCallback(async (weekStart?: string) => {
    const mine = ++asked.current;
    const r = await loadRouteWeek({ weekStart: weekStart ?? wsNow.current });
    if (mine !== asked.current) return;
    if (!r.ok) return setMsg({ text: r.error, bad: true });
    setData(r);
  }, []);
  React.useEffect(() => {
    void load(ws);
  }, [ws, load]);

  /** A button's work: it runs, says what happened, and the week is read again. */
  const run = async (key: string, f: () => Promise<string | { error: string }>) => {
    setSure(null);
    setBusy(key);
    try {
      const out = await f();
      setMsg(typeof out === "string" ? { text: out } : { text: out.error, bad: true });
      await load();
    } catch {
      setMsg({ text: w.couldNot, bad: true });
    }
    setBusy(null);
  };
  const dayWord = (date: string) => `${w.weekdays[noon(date).getUTCDay()]} ${Number(date.slice(8))}`;
  // The days a one-time job can go on: the next two weeks from today, Sundays left out.
  const openDays = today ? Array.from({ length: 14 }, (_, i) => new Date(noon(today).getTime() + i * DAY).toISOString().slice(0, 10)).filter((d) => noon(d).getUTCDay() !== 0) : [];
  const days = data?.days ?? [];
  const stops = days.reduce((t, d) => t + d.stops.length, 0);
  const nothingYet = !!data && !data.plans && !data.waiting.length && !data.jobs.length && !stops;

  return (
    <div className={s.studio} data-lawn-routes>
      <LawnTabs active="schedule" w={w} lang={lang} setLang={setLang} />
      <header className={s.pageHead}>
        <div>
          <h1 className={s.pageTitle}>{w.scheduleTitle}</h1>
          <p className={s.pageSub}>{w.scheduleSub}</p>
        </div>
        <Link href="/dashboard/lawn-estimator" className={`${s.btn} ${s.btnLawn}`}>
          + {w.tabEstimate}
        </Link>
      </header>

      <section className={s.howCard} aria-label={w.howTitle} data-lawn-how>
        <div className={s.cardTitle}>{w.howTitle}</div>
        <ol className={s.howList}>
          {w.howSteps.map((t, i) => (
            <li key={t}>
              <span className={s.howN}>{i + 1}</span>
              <span>{t}</span>
            </li>
          ))}
        </ol>
      </section>

      {msg ? (
        <p className={`${s.sayBar} ${msg.bad ? s.sayBad : ""}`} role="status" data-lawn-schedule-msg>
          {msg.text}
        </p>
      ) : null}

      {nothingYet ? (
        <section className={s.emptyCard} data-lawn-schedule-empty>
          <div className={s.cardTitle}>{w.emptyTitle}</div>
          <p className={s.note}>{w.emptySub}</p>
          <Link href="/dashboard/lawn-estimator" className={`${s.btn} ${s.btnLawn}`} style={{ justifySelf: "start" }}>
            + {w.tabEstimate}
          </Link>
        </section>
      ) : null}

      {data && (data.waiting.length || data.jobs.length) ? (
        <section className={s.card} data-lawn-not-on>
          <div className={s.head}>
            <div>
              <div className={s.cardTitle}>{w.notOn}</div>
              <p className={s.cardSub}>{w.notOnSub}</p>
            </div>
          </div>
          <div className={s.body} style={{ gap: 6 }}>
            {data.waiting.map((p) => (
              <div key={p.planId} className={s.waitRow} data-lawn-wait-plan={p.planId}>
                <span className={s.waitWho}>
                  <b>{p.client}</b>
                  <span>{p.state === "waiting" ? w.waitYes(usd(p.monthly)) : w.neverSent(usd(p.monthly))}</span>
                </span>
                <button
                  type="button"
                  className={`${s.btn} ${s.btnSm} ${sure === `yes:${p.planId}` ? s.btnOn : s.btnLawn}`}
                  disabled={!!busy}
                  onBlur={() => sure === `yes:${p.planId}` && setSure(null)}
                  onClick={() =>
                    sure === `yes:${p.planId}`
                      ? void run(`yes:${p.planId}`, async () => {
                          const r = await startLawnPlan({ planId: p.planId });
                          if (!r.ok) return { error: r.error };
                          return r.weekday ? w.placed(p.client, w.weekdaysLong[r.weekday % 7], r.why, r.near) : w.placedPlain(p.client, r.visits);
                        })
                      : setSure(`yes:${p.planId}`)
                  }
                  data-lawn-wait-yes
                >
                  <Check size={14} aria-hidden="true" /> {busy === `yes:${p.planId}` ? "…" : sure === `yes:${p.planId}` ? `${w.sure} ${w.saidYesPut}` : w.saidYesPut}
                </button>
              </div>
            ))}
            {data.jobs.map((j) => {
              const picked = jobDay[j.proposalId] ?? openDays[0] ?? "";
              const name = j.client ?? j.title;
              return (
                <div key={j.proposalId} className={s.waitRow} data-lawn-wait-job={j.proposalId}>
                  <span className={s.waitWho}>
                    <b>{name}</b>
                    <span>
                      {j.client ? `${j.title} · ` : ""}
                      {w.jobLine(usd(j.total), j.won)}
                    </span>
                  </span>
                  <span className={s.row}>
                    <select className={s.in} style={{ width: 130, height: 34 }} value={picked} onChange={(e) => setJobDay((m) => ({ ...m, [j.proposalId]: e.target.value }))} aria-label={w.putOnDay} data-lawn-job-day>
                      {openDays.map((d) => (
                        <option key={d} value={d}>
                          {d === today ? `${w.today} · ` : ""}
                          {dayWord(d)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`${s.btn} ${s.btnSm} ${s.btnLawn}`}
                      disabled={!!busy || !picked}
                      onClick={() =>
                        void run(`job:${j.proposalId}`, async () => {
                          const r = await scheduleLawnJob({ proposalId: j.proposalId, date: picked });
                          if (!r.ok) return { error: r.error };
                          setWeek(mondayOf(new Date(`${r.date}T12:00:00`)));
                          return w.jobOn(name, dayWord(r.date));
                        })
                      }
                      data-lawn-job-put
                    >
                      <CalendarPlus size={14} aria-hidden="true" /> {busy === `job:${j.proposalId}` ? "…" : w.putOnDay}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className={s.card}>
        <div className={s.body}>
          <div className={s.row}>
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(new Date(week.getTime() - 7 * DAY))} aria-label={w.prevWeek} data-lawn-week-prev>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className={s.cardTitle} style={{ fontSize: 14, minWidth: 150, textAlign: "center" }} data-lawn-week={ws}>
              {ws === thisWeek ? w.thisWeek : w.weekOf(week.toLocaleDateString(w.locale, { month: "short", day: "numeric", timeZone: "UTC" }))}
            </span>
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(new Date(week.getTime() + 7 * DAY))} aria-label={w.nextWeek} data-lawn-week-next>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {ws !== thisWeek ? (
              <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setWeek(mondayOf(new Date()))}>
                {w.thisWeek}
              </button>
            ) : null}
            {stops ? (
              <span className={s.weekSum} data-lawn-week-sum>
                {w.weekSum(stops, hm(days.reduce((t, d) => t + d.crewMinutes, 0)), hm(days.reduce((t, d) => t + d.driveMinutes, 0)))}
              </span>
            ) : null}
          </div>
          {data?.next && !stops && data.next > ws ? (
            <p className={`${s.note} ${s.noteGood}`} data-lawn-next-visit>
              {w.nothingThisWeek(noon(data.next).toLocaleDateString(w.locale, { month: "short", day: "numeric", timeZone: "UTC" }))}{" "}
              <button type="button" className={s.link} onClick={() => setWeek(mondayOf(new Date(`${data.next}T12:00:00`)))} data-lawn-next-go>
                {w.goThere} →
              </button>
            </p>
          ) : null}
          {data?.plans ? (
            <div className={s.sortRow}>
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
                className={`${s.btn} ${s.btnSm}`}
                disabled={!!busy}
                onClick={() => {
                  if (!window.confirm(w.balanceSure(w.weekdays[crewDays]))) return;
                  void run("sort", async () => {
                    const r = await balanceMowingDays({ days: crewDays });
                    if (!r.ok) return { error: r.error };
                    return w.balanced(r.perDay.map((d) => `${w.weekdays[d.weekday]} ${w.yards(d.yards)} (${hm(d.minutes)})`).join(" · "), r.moved);
                  });
                }}
                data-lawn-balance
              >
                {busy === "sort" ? w.balancing : w.balance}
              </button>
              <span className={s.note}>{w.sortHelp}</span>
            </div>
          ) : null}
          {data ? (
            <p className={s.mono}>
              {w.plansActive(data.plans)}
              {data.unlocated ? ` · ${w.unlocated(data.unlocated)}` : ""}
              {data.shop ? "" : ` · ${w.noShop}`}
            </p>
          ) : null}
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
        {days.filter((d) => noon(d.date).getUTCDay() !== 0 || d.stops.length).map((d) => {
          const dow = noon(d.date).getUTCDay();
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
                    disabled={!!busy}
                    onClick={() => {
                      if (!window.confirm(w.rainSure(w.weekdays[dow], d.stops.length))) return;
                      void run(`rain:${d.date}`, async () => {
                        const r = await rainDelay({ date: d.date });
                        return r.ok ? w.rainMoved(r.moved, dayWord(r.to)) : { error: r.error };
                      });
                    }}
                    data-lawn-rain={d.date}
                  >
                    <CloudRain size={14} aria-hidden="true" /> {w.rainedOut}
                  </button>
                ) : null}
              </div>
              <div className={s.body} style={{ gap: 10 }}>
                {d.stops.length ? (
                  <div className={s.bar} title={`${hm(dayLoad)} / 8h`}>
                    <div className={`${s.barFill} ${s.barFillLawn}`} style={{ width: `${Math.min(100, (dayLoad / 480) * 100)}%`, background: dayLoad > 480 ? "var(--clearc)" : undefined }} />
                  </div>
                ) : null}
                {d.stops.map((x, i) => {
                  const k = `done:${x.appointmentId}`;
                  return (
                    <div key={x.appointmentId} className={s.stop} data-lawn-stop={x.kind} data-lawn-stop-id={x.appointmentId} data-lawn-stop-client={x.client}>
                      <span className={s.stopN} style={x.kind === "job" ? { background: "var(--bark)" } : undefined}>
                        {i + 1}
                      </span>
                      <span className={s.stopWho}>
                        <b>{x.client}</b>
                        <span>
                          {new Date(x.startsAt).toLocaleTimeString(w.locale, { hour: "numeric", minute: "2-digit", timeZone: data?.timeZone })} · {w.visitLabel(x.label)} · {x.minutes} {w.min}
                          {x.driveFromPrev ? ` · ${w.minDrive(x.driveFromPrev)}` : ""}
                          {x.located ? "" : ` · ${w.noLocation}`}
                        </span>
                      </span>
                      <span className={s.stopActs}>
                        {x.address ? (
                          <a className={`${s.btn} ${s.btnSm}`} href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(x.address)}`} target="_blank" rel="noreferrer" data-lawn-stop-map>
                            <MapPin size={13} aria-hidden="true" /> {w.stopMap}
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className={`${s.btn} ${s.btnSm} ${sure === k ? s.btnOn : s.btnLawn}`}
                          disabled={!!busy}
                          onBlur={() => sure === k && setSure(null)}
                          onClick={() =>
                            sure === k
                              ? void run(k, async () => {
                                  const r = await doneLawnStop({ appointmentId: x.appointmentId });
                                  return r.ok ? `✓ ${x.client}` : { error: r.error };
                                })
                              : setSure(k)
                          }
                          data-lawn-stop-done
                        >
                          <Check size={13} aria-hidden="true" /> {busy === k ? "…" : sure === k ? `${w.sure} ${w.stopDone}` : w.stopDone}
                        </button>
                        <select
                          className={s.in}
                          style={{ width: 118, height: 34, fontSize: 12 }}
                          value=""
                          disabled={!!busy}
                          aria-label={w.stopMove}
                          onChange={(e) => {
                            const to = e.target.value;
                            if (!to) return;
                            void run(`move:${x.appointmentId}`, async () => {
                              const r = await moveLawnStop({ appointmentId: x.appointmentId, date: to });
                              return r.ok ? w.movedTo(dayWord(to)) : { error: r.error };
                            });
                          }}
                          data-lawn-stop-move
                        >
                          <option value="">{w.stopMove}</option>
                          {days
                            .filter((o) => o.date !== d.date && noon(o.date).getUTCDay() !== 0)
                            .map((o) => (
                              <option key={o.date} value={o.date}>
                                {dayWord(o.date)}
                              </option>
                            ))}
                        </select>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {data?.coming.length ? (
        <section className={s.card} data-lawn-coming>
          <div className={s.head}>
            <div>
              <div className={s.cardTitle}>{w.coming}</div>
              <p className={s.cardSub}>{w.comingSub}</p>
            </div>
          </div>
          <div className={s.body} style={{ gap: 4 }}>
            {data.coming.map((c, i) => (
              <div key={`${c.date}${c.client}${i}`} className={s.comingRow}>
                <span className={s.mono}>
                  {noon(c.date).toLocaleDateString(w.locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}
                </span>
                <b>{c.client}</b>
                <span className={s.note}>{w.visitLabel(c.label)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
