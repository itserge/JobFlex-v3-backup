// BUSINESS ADVISOR · THE PAGE (2026-11-23, stage 2 — an internal test). The welcome a contractor will meet, as the
// owner approved it in the tap-through preview, and an honest line on where the build stands. Nothing on it does
// anything yet: the first thing a person can do here (pick a focus) comes with stage 3.

import { INTERNAL_TEST } from "@/lib/advisor/gate";
import s from "./advisor.module.css";

const ICONS = {
  see: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l5 5" />
    </>
  ),
  first: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" />
    </>
  ),
  plan: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className={s.ic} viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export function AdvisorPage({ stage, today, notYet }: { stage: { now: number; of: number; name: string }; today: string[]; notYet: string[] }) {
  return (
    <div className={s.root} data-nest="" data-advisor="">
      <header className={s.head}>
        <div>
          <span className={s.kicker}>Only testers see this</span>
          <h1 className={s.title}>Business Advisor</h1>
        </div>
        <span className={s.stamp} data-advisor-internal>
          {INTERNAL_TEST}
        </span>
      </header>

      <section className={s.hero} data-advisor-welcome>
        <h2 className={s.heroTitle}>Meet your Business Advisor.</h2>
        <p className={s.lead}>Tell me how your business works, and I&apos;ll help you find your next best move.</p>
        <ul className={s.benefits}>
          <li>
            <span className={s.bIc}>
              <Icon name="see" />
            </span>
            <div>
              <b>Know where you stand</b>
              <span>A plain picture of your business today.</span>
            </div>
          </li>
          <li>
            <span className={s.bIc}>
              <Icon name="first" />
            </span>
            <div>
              <b>See what to fix first</b>
              <span>The one thing that matters most, and why.</span>
            </div>
          </li>
          <li>
            <span className={s.bIc}>
              <Icon name="plan" />
            </span>
            <div>
              <b>Get a plan for this week</b>
              <span>Three steps you can start now.</span>
            </div>
          </li>
        </ul>
        <p className={s.note}>It never changes your jobs, sends messages or spends money on its own. It explains and recommends; you decide.</p>
        <p className={`${s.note} ${s.noteWarn}`} data-advisor-nocharge>
          <b>Internal test — no charge.</b> The price and terms will be shown here before anyone pays. No price is set yet.
        </p>
      </section>

      <section className={s.card} data-advisor-stands>
        <div className={s.cardHead}>
          <h2>Where the build stands</h2>
          <span className={s.sub} data-advisor-stage>
            Stage {stage.now} of {stage.of} · {stage.name}
          </span>
        </div>
        <div className={s.two}>
          <div className={s.col}>
            <h3>What works today</h3>
            <ul className={s.list} data-advisor-today>
              {today.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className={s.col}>
            <h3>What is not there yet</h3>
            <ul className={`${s.list} ${s.listNo}`} data-advisor-not-yet>
              {notYet.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className={s.next}>Next: pick what you want help with first (stage 3).</p>
      </section>
    </div>
  );
}
