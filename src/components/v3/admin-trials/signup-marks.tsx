// SIGN-UPS BY DAY, WITH THE SIGN-UP'S CHANGES ON THEM (owner, 2026-12-07): one bar a day over the watch's window and a
// vertical line where each change went live (lib/signupMarks), so the days before a change can be read against the days
// after it. The same marks are rows in the feed below when it is sorted newest first (MarkRow). Days are Pacific days,
// as on Admin → Traffic.
import { signupMarks, type SignupMark } from "@/lib/signupMarks";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import t from "./admin-trials.module.css";

const TZ = "America/Los_Angeles";
const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** The Pacific wall clock of a moment, as if it were UTC — so days and hours subtract plainly. */
function wall(iso: string | number): number {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(iso)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
const DAY_MS = 86_400_000;

/** "Dec 4, 12:59 PM PT" */
export const markWhen = (m: SignupMark) => `${WHEN.format(new Date(m.at))} PT`;

/** The marks inside the window, numbered as in the list, each with its place across it (0…1). A flag that would sit on
 *  the one before it steps down a level. */
function placeMarks(start: number, span: number) {
  const out: Array<{ m: SignupMark; n: number; x: number; level: number }> = [];
  signupMarks().forEach((m, i) => {
    const x = (wall(m.at) - start) / span;
    if (x < 0 || x > 1) return;
    const prev = out[out.length - 1];
    out.push({ m, n: i + 1, x, level: prev && x - prev.x < 0.035 ? (prev.level + 1) % 4 : 0 });
  });
  return out;
}

export type DayRow = { createdAt: string; repeat: boolean };

export function SignupMarksChart({ rows, now, windowDays }: { rows: readonly DayRow[]; now: string; windowDays: number }) {
  const today = Math.floor(wall(now) / DAY_MS) * DAY_MS;
  const start = today - (windowDays - 1) * DAY_MS;
  const span = windowDays * DAY_MS;
  const days = Array.from({ length: windowDays }, (_, i) => ({ at: start + i * DAY_MS, n: 0, repeat: 0 }));
  for (const r of rows) {
    const i = Math.floor((wall(r.createdAt) - start) / DAY_MS);
    if (i < 0 || i >= days.length) continue;
    days[i].n += 1;
    if (r.repeat) days[i].repeat += 1;
  }
  const max = Math.max(1, ...days.map((d) => d.n));
  const marks = placeMarks(start, span);
  const before = signupMarks().filter((m) => (wall(m.at) - start) / span < 0).length;

  return (
    <div className="card" data-signup-marks>
      <div className="card-head">
        <div className="card-titles">
          <div className="card-title">Sign-ups by day · sign-up changes</div>
        </div>
        <span className={s.count}>
          {rows.length} in {windowDays} days · {marks.length} {marks.length === 1 ? "change" : "changes"}
        </span>
      </div>
      <div className={t.chart} role="img" aria-label={`Sign-ups a day for the last ${windowDays} days, with ${marks.length} changes to the sign-up marked`}>
        <div className={t.flags}>
          {marks.map((k) => (
            <span key={k.m.hash} className={t.flag} data-level={k.level} style={{ left: `${k.x * 100}%` }} title={`${markWhen(k.m)} — ${k.m.title}`}>
              {k.n}
            </span>
          ))}
        </div>
        <div className={t.plot}>
          <span className={t.peak}>{max}</span>
          {days.map((d) => (
            <i key={d.at} className={t.day} title={`${DAY.format(new Date(d.at))} — ${d.n} ${d.n === 1 ? "sign-up" : "sign-ups"}${d.repeat ? ` · ${d.repeat} repeat` : ""}`}>
              {d.n > 0 ? (
                <b style={{ height: `${(d.n / max) * 100}%` }} data-n={d.n}>
                  {d.repeat > 0 ? <em style={{ height: `${(d.repeat / d.n) * 100}%` }} /> : null}
                </b>
              ) : null}
            </i>
          ))}
          {marks.map((k) => (
            <span key={k.m.hash} className={t.markLine} style={{ left: `${k.x * 100}%` }} data-mark={k.m.hash} />
          ))}
        </div>
        <div className={t.axis}>
          {days.map((d, i) => (i % 7 === 0 || i === days.length - 1 ? <span key={d.at} style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>{DAY.format(new Date(d.at))}</span> : null))}
        </div>
      </div>
      <p className={s.note}>
        A bar is the companies that signed up that day (Pacific time); the darker part of a bar is a business that already had a trial. A numbered line is the moment a change to the sign-up went live on production.{before > 0 ? ` ${before} earlier ${before === 1 ? "change is" : "changes are"} left of the window.` : ""}
      </p>
      <ol className={t.markList}>
        {signupMarks().map((m, i) => (
          <li key={m.hash} data-mark-item={m.hash}>
            <b>{i + 1}</b>
            <span className={t.markWhen}>{markWhen(m)}</span>
            <span>
              <strong>{m.title}</strong> — {m.what}
            </span>
            <code>{m.hash}</code>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A change's own row in the feed: everything above it signed up after it went live. */
export function MarkRow({ mark, n, span }: { mark: SignupMark; n: number; span: number }) {
  return (
    <tr className={t.markRow} data-mark-row={mark.hash}>
      <td colSpan={span}>
        <div>
          <b>{n}</b>
          <span className={t.markWhen}>{markWhen(mark)}</span>
          <span>
            <strong>{mark.title}</strong> — {mark.what}
          </span>
          <code>{mark.hash}</code>
        </div>
      </td>
    </tr>
  );
}
