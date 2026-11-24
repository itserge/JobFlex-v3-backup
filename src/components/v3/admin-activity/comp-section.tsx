"use client";

// ADMIN USER ACTIVITY — THE COMPLIMENTARY ACCOUNTS (owner, 2026-11-23: "add the complimentary accounts to see what
// they do, and also add and show how they buy something from complimentary and become a paying user — but important
// to know that it is from a free account"). Every company that took the free Thanksgiving plan: what it did in the
// page's range, when it was last seen, and where it stands — still free, bought a plan (in its free days), paying —
// with what it bought, how long after signing up free, and what it pays. The ones that bought come first. Reads only;
// lib/compPlan/activityRead shapes it.

import type { Route } from "next";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { CompActivity, CompActivityRow } from "@/lib/compPlan/activityRead";
import { daysToBuyWords } from "@/lib/compPlan/journey";
import { money, relative, shortDate } from "@/lib/format";
import { TEAM_TZ } from "@/lib/adminTasks/teamShared";
import { Chip, Empty, Ic, KpiStrip, cx } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import styles from "./activity.module.css";

type Show = "all" | "free" | "bought" | "paying";
const PAGE = 40;
const dollars = (cents: number) => money(cents / 100);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function CompSection({
  comp,
  rangeWords,
  now,
  onlyHref,
  everyoneHref,
  compOnly,
  onLook,
}: {
  comp: CompActivity | null;
  /** "the last 30 days" · "all time" */
  rangeWords: string;
  /** The page's clock ("4 days ago" is drawn from it), on the team's time zone. */
  now: number;
  /** The page narrowed to their people, and back. */
  onlyHref: Route;
  everyoneHref: Route;
  compOnly: boolean;
  /** Narrow the page to one company's owner (a search by their email). */
  onLook: (term: string) => void;
}) {
  const when = { now, timeZone: TEAM_TZ };
  const [show, setShow] = useState<Show>("all");
  const [n, setN] = useState(PAGE);
  const rows = useMemo(() => {
    const all = comp?.rows ?? [];
    if (show === "free") return all.filter((r) => !r.journey.bought);
    if (show === "bought") return all.filter((r) => r.journey.bought);
    if (show === "paying") return all.filter((r) => r.journey.stage === "paying" || r.journey.stage === "overdue");
    return all;
  }, [comp, show]);

  if (!comp) {
    return (
      <section className="card rv" data-comp-accounts>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">Complimentary accounts</div>
          </div>
        </div>
        <Empty>The Complimentary accounts could not be read just now. Reload the page in a minute.</Empty>
      </section>
    );
  }
  const t = comp.totals;
  const shows: { key: Show; label: string; n: number }[] = [
    { key: "all", label: "All", n: t.claimed },
    { key: "free", label: "Still free", n: t.claimed - t.bought },
    { key: "bought", label: "Bought a plan", n: t.bought },
    { key: "paying", label: "Paying", n: t.paying },
  ];

  return (
    <section className="card rv" data-comp-accounts>
      <div className={cx("card-head", ui.cardHead)}>
        <div className="card-titles">
          <div className="card-title">
            Complimentary accounts <span className={styles.liveN}>{t.claimed}</span>
          </div>
          <div className="card-sub">
            Companies that signed up free on the Thanksgiving page: what each one did in {rangeWords}, and the ones that bought a paid plan from the free account. The ones that bought come first.
          </div>
        </div>
        <div className={ui.filters} role="group" aria-label="Show Complimentary accounts">
          {shows.map((s) => (
            <button
              key={s.key}
              type="button"
              className={cx(ui.filter, show === s.key && ui.filterOn)}
              aria-pressed={show === s.key}
              onClick={() => {
                setShow(s.key);
                setN(PAGE);
              }}
              data-comp-show={s.key}
            >
              {s.label}
              <i>{s.n}</i>
            </button>
          ))}
        </div>
      </div>

      <KpiStrip
        cols={4}
        cells={[
          { label: `Used it · ${rangeWords.replace(/^the /, "")}`, value: String(t.active) },
          { label: "Bought a paid plan", value: String(t.bought), tone: t.bought ? "ok" : undefined },
          { label: "Paying now", value: String(t.paying), tone: t.paying ? "ok" : undefined },
          { label: "Paid so far", value: dollars(t.paidCents + t.roofCents), tone: t.paidCents + t.roofCents ? "ok" : undefined },
        ]}
      />

      {rows.length === 0 ? (
        <Empty>{t.claimed === 0 ? "No one has signed up for the Complimentary plan yet." : show === "free" ? "Every Complimentary account has bought a plan." : "No Complimentary account has bought a paid plan yet."}</Empty>
      ) : (
        <div className={ui.tbl} role="table" aria-label="Complimentary accounts">
          <div className={cx(ui.tr, ui.th, styles.compCols)} role="row">
            <span>Company</span>
            <span>Signed up free</span>
            <span>Did · {rangeWords.replace(/^the /, "")}</span>
            <span>Last seen</span>
            <span>Bought from the free account</span>
            <span />
          </div>
          {rows.slice(0, n).map((r) => (
            <CompRow key={r.orgId} r={r} when={when} onLook={onLook} />
          ))}
        </div>
      )}
      {rows.length > n ? (
        <div className={styles.more}>
          <button type="button" className={cx("btn", ui.btnGhost)} onClick={() => setN(n + PAGE)}>
            Show {Math.min(PAGE, rows.length - n)} more of {rows.length - n}
          </button>
        </div>
      ) : null}

      <p className={styles.compNote}>
        {compOnly ? (
          <>
            The page below shows only the Complimentary accounts&apos; people. <Link href={everyoneHref}>Show everyone</Link>
          </>
        ) : (
          <>
            Their people are tagged <b>Complimentary</b> (still free) or <b>From Complimentary</b> (bought a plan) in the lists below. <Link href={onlyHref} data-comp-only>See only their activity</Link>
          </>
        )}
      </p>
      <p className={styles.compNote}>
        {comp.revenueAsOf ? `What they pay and have paid is from Stripe's last read, ${shortDate(comp.revenueAsOf, when)}.` : "What they pay shows once Admin → Revenue has read Stripe."} An Instant roof report counts when it was bought
        with the same email the owner signs in with.
      </p>
    </section>
  );
}

function CompRow({ r, when, onLook }: { r: CompActivityRow; when: { now: number; timeZone: string }; onLook: (term: string) => void }) {
  const j = r.journey;
  const did = [
    r.did.proposals ? plural(r.did.proposals, "proposal") : null,
    r.did.sent ? `${r.did.sent} sent` : null,
    r.did.clients ? plural(r.did.clients, "client") : null,
    r.did.screens ? plural(r.did.screens, "screen") : null,
  ].filter(Boolean);
  const term = r.owner?.email ?? r.owner?.name ?? r.company;
  return (
    <div className={cx(ui.tr, styles.compCols, j.bought && styles.compBought)} role="row" data-comp-row={r.orgId} data-comp-stage={j.stage}>
      <div className={ui.tdWide}>
        <div className={ui.tdName} title={r.company}>
          {r.company}
        </div>
        <div className={ui.tdSub} title={r.owner?.email ?? undefined}>
          {[r.owner?.name, r.owner?.email && r.owner.email !== r.owner.name ? r.owner.email : null].filter(Boolean).join(" · ") || "—"}
        </div>
      </div>
      <div>
        <span className={ui.tdLbl}>Signed up free</span>
        <span className={styles.when}>{shortDate(r.since, when)}</span>
        {relative(r.since, when) !== shortDate(r.since, when) ? <span className={styles.whenSub}>{relative(r.since, when)}</span> : null}
      </div>
      <div>
        <span className={ui.tdLbl}>Did</span>
        <div className={styles.detail}>{did.length ? did.join(" · ") : <span className={styles.compMute}>Nothing yet</span>}</div>
      </div>
      <div>
        <span className={ui.tdLbl}>Last seen</span>
        <span className={styles.when}>{r.lastSeen ? relative(r.lastSeen, when) : "—"}</span>
      </div>
      <div className={ui.tdWide}>
        <span className={ui.tdLbl}>Bought from the free account</span>
        <Chip tone={j.tone}>{j.label}</Chip>
        {j.bought ? (
          <div className={styles.compBuy}>
            {r.planWords ? <div className={styles.detail}>{r.planWords}</div> : null}
            <span className={styles.detailRef} data-comp-bought>
              {j.boughtAt ? `Bought ${shortDate(j.boughtAt, when)}, ${daysToBuyWords(j.daysToBuy)}` : "Bought before Nov 20 (the day was not kept then)"}
              {j.stage === "trial" && j.trialEndsAt ? ` · free days until ${shortDate(j.trialEndsAt, when)}` : ""}
              {j.payingSince ? ` · paying since ${shortDate(j.payingSince, when)}` : ""}
              {j.stage === "ended" ? ` · ended${j.endedAt ? ` ${shortDate(j.endedAt, when)}` : ""}, back on the free plan` : ""}
            </span>
            {r.monthlyCents || r.paidCents ? (
              <span className={styles.detailRef}>
                {[r.monthlyCents ? `${dollars(r.monthlyCents)} a month` : null, r.paidCents ? `paid ${dollars(r.paidCents)} so far` : "nothing paid yet"].filter(Boolean).join(" · ")}
              </span>
            ) : null}
          </div>
        ) : null}
        {r.roof.sales ? (
          <span className={styles.detailRef} data-comp-roof>
            Also bought {r.roof.reports === 1 ? "an Instant roof report" : `${r.roof.reports} Instant roof reports`} · {dollars(r.roof.cents)}
          </span>
        ) : null}
      </div>
      <div className={ui.tdAct}>
        <button type="button" className={cx("btn", ui.btnGhost, ui.btnSm)} onClick={() => onLook(term)} data-comp-see={r.orgId}>
          <Ic name="eye" />
          Their activity
        </button>
      </div>
    </div>
  );
}
