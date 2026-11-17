"use client";
// THE ESTIMATOR'S TABS (2026-11-17 — owner: "client base, how many clients they have, and schedule inside the lawn
// estimator"): New estimate · My clients (how many are on a running plan) · Schedule, and the EN / ES switch.
import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { CalendarDays, Sprout, Users } from "lucide-react";
import s from "./lawn.module.css";
import { lawnTabCounts } from "@/actions/lawnEstimator";
import type { Lang, Words } from "./words";

export type LawnTab = "estimate" | "clients" | "schedule";

export function LawnTabs({ active, w, lang, setLang, onCounts, paying: known }: { active: LawnTab; w: Words; lang: Lang; setLang: (l: Lang) => void; onCounts?: (c: { paying: number; waiting: number; monthly: number }) => void; /** The count when the page already has it (My clients, after a row changed). */ paying?: number }) {
  const [read, setPaying] = React.useState<number | null>(null);
  const paying = known ?? read;
  const told = React.useRef(onCounts);
  React.useEffect(() => {
    told.current = onCounts;
  });
  React.useEffect(() => {
    let live = true;
    lawnTabCounts().then((r) => {
      if (!live || !r.ok) return;
      setPaying(r.paying);
      told.current?.({ paying: r.paying, waiting: r.waiting, monthly: r.monthly });
    });
    return () => {
      live = false;
    };
  }, []);
  // The app's links are typed routes: a plain string is refused by the build (Vercel's, with the route types on).
  const tab = (id: LawnTab, href: Route, label: React.ReactNode) => (
    <Link href={href} className={`${s.tab} ${active === id ? s.tabOn : ""}`} aria-current={active === id ? "page" : undefined} data-lawn-tab={id}>
      {label}
    </Link>
  );
  return (
    <nav className={s.tabs} aria-label={w.brand} data-lawn-tabs>
      <span className={s.tabsBrand}>
        <Sprout size={18} aria-hidden="true" /> {w.brand}
      </span>
      {tab("estimate", "/dashboard/lawn-estimator", w.tabEstimate)}
      {tab(
        "clients",
        "/dashboard/lawn-estimator/clients",
        <>
          <Users size={15} aria-hidden="true" /> {w.tabClients}
          {paying != null ? (
            <b className={s.tabCount} data-lawn-tab-count>
              {paying}
            </b>
          ) : null}
        </>,
      )}
      {tab(
        "schedule",
        "/dashboard/lawn-estimator/routes",
        <>
          <CalendarDays size={15} aria-hidden="true" /> {w.tabSchedule}
        </>,
      )}
      <span className={s.tabsSpace}>
        <span className={s.adminNote}>{w.preview}</span>
        <div className={s.lang} role="group" aria-label={w.language} data-lawn-lang={lang}>
          <button type="button" className={`${s.langB} ${lang === "en" ? s.langOn : ""}`} onClick={() => setLang("en")} aria-pressed={lang === "en"} data-lawn-lang-en>
            EN
          </button>
          <button type="button" className={`${s.langB} ${lang === "es" ? s.langOn : ""}`} onClick={() => setLang("es")} aria-pressed={lang === "es"} data-lawn-lang-es>
            ES
          </button>
        </div>
      </span>
    </nav>
  );
}
