"use client";

// THE CRM'S TABS (2026-12-08) — one bar on the CRM sheet, the Inbox and the Pipeline, desk and phone. Inbox and Pipeline
// are pages of their own, and used to drop the tabs the moment they opened: the way back was the sidebar.
//
// On the sheet (`here="sheet"`) the tabs are buttons the behavior module switches (#crmTabs, `.crm-tab[data-tab]`);
// on the two pages they are links that open the sheet on that tab (lib/crm/sheet `?tab=`). The phone CRM keeps the open
// tab itself and hands it in (`tab`, `onTab`).

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { Route } from "next";
import { CRM_PATH, crmPlaceSearch, phoneTabOf, type CrmTab } from "@/lib/crm/sheet";
import s from "./crm-nav.module.css";

type NavKey = CrmTab | "inbox" | "pipeline";

// The four screens first (Today · Inbox · Pipeline · Customers), then the working panels behind them.
const TABS: ReadonlyArray<{ key: NavKey; label: string; phone?: string; need?: "smart" | "office"; title?: string }> = [
  { key: "today", label: "Today", title: "What needs you today: money, sales, schedule, clients, team" },
  { key: "inbox", label: "Inbox", need: "smart" },
  { key: "pipeline", label: "Pipeline", need: "smart" },
  { key: "customers", label: "Customers", title: "Everyone with at least one proposal" },
  { key: "office", label: "Office", need: "office", title: "How the company is doing: crews, visits, money, reply speed, lead sources" },
  { key: "winback", label: "Win back", need: "office" },
  { key: "overview", label: "Overview", title: "Sales at a glance: fresh leads, what needs you, recent activity" },
  { key: "workflows", label: "Workflows", phone: "Rules" },
  { key: "queue", label: "Follow-up queue", phone: "Due" },
];

const hrefOf = (key: NavKey): Route => (key === "inbox" || key === "pipeline" ? `/dashboard/${key}` : CRM_PATH + crmPlaceSearch("", { tab: key, cb: [], q: "ALL" })) as Route;

/** Bring the open tab into the bar's view where the bar slides — the bar alone, never the page. */
function centreTab(bar: HTMLElement | null, tab: HTMLElement | null) {
  if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return;
  bar.scrollLeft = tab.offsetLeft - bar.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
}

/** Which sides hold more tabs: the phone's bar fades there (crm-nav.module.css). */
function markEdges(bar: HTMLElement | null) {
  if (!bar) return;
  bar.toggleAttribute("data-more-left", bar.scrollLeft > 2);
  bar.toggleAttribute("data-more-right", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
}

/**
 * @param here where the bar stands: the CRM sheet, or one of the two pages.
 * @param smart Inbox and Pipeline are on this plan (lib/crm/smartAccess).
 * @param office Office and Win back are for this person (lib/crm/brief ViewerKind).
 * @param todayN what is left to check today — the sheet alone knows it.
 * @param phone the handheld page: full-bleed, sliding, the phone CRM's shorter names.
 * @param tab the open tab, where React holds it (the phone CRM); the desk's is the behavior module's.
 * @param dueN follow-ups whose time has come — with `tab`; the desk's count is the behavior module's too.
 */
export function CrmNav({
  here,
  smart = true,
  office,
  todayN = 0,
  phone = false,
  tab,
  onTab,
  dueN = 0,
}: {
  here: "sheet" | "inbox" | "pipeline";
  smart?: boolean;
  office: boolean;
  todayN?: number;
  phone?: boolean;
  tab?: CrmTab;
  onTab?: (tab: CrmTab) => void;
  dueN?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = ref.current;
    centreTab(bar, bar?.querySelector<HTMLElement>(".crm-tab.active") ?? null);
    markEdges(bar);
  }, [tab]);

  const tabs = TABS.filter((t) => (t.need === "smart" ? smart : t.need === "office" ? office : true));
  return (
    <nav ref={ref} className={`${s.bar} ${phone ? s.phone : ""}`} id={here === "sheet" && !onTab ? "crmTabs" : undefined} aria-label="CRM" onScroll={phone ? (e) => markEdges(e.currentTarget) : undefined} data-crm-nav-bar data-nest>
      {tabs.map((t) => {
        const label = phone && t.phone ? t.phone : t.label;
        if (here === "sheet" && t.key !== "inbox" && t.key !== "pipeline") {
          const key = t.key;
          if (onTab) {
            const n = key === "today" ? todayN : key === "queue" ? dueN : 0;
            return (
              <button key={key} type="button" className={`crm-tab${key === tab ? " active" : ""}`} aria-current={key === tab ? "page" : undefined} data-crm-phone-tab={phoneTabOf(key)} onClick={() => onTab(key)}>
                {label}
                {n > 0 ? <span className={s.n}>{n}</span> : null}
              </button>
            );
          }
          return (
            <button key={t.key} type="button" className={`crm-tab${t.key === "today" ? " active" : ""}`} data-tab={t.key} data-crm-tab={t.key} title={t.title}>
              {label}
              {t.key === "today" ? <span className={s.n}>{todayN > 0 ? todayN : null}</span> : null}
              {t.key === "queue" ? <span className={s.n} id="queueTabN" /> : null}
            </button>
          );
        }
        const on = t.key === here;
        return (
          <Link key={t.key} href={hrefOf(t.key)} className={`crm-tab${on ? " active" : ""}`} aria-current={on ? "page" : undefined} data-crm-nav={t.key} title={t.title}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
