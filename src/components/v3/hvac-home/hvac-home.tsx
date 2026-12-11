"use client";

// THE HVAC HOME (2026-12-10; the HVAC workspace, part 1 — admins only for now, like Deck Studio's new look).
//
// The place to start an HVAC job — the page under the workspace's first button, "New job". From the owner's design
// (the "New HVAC job" screen): the nine kinds of work, each with its drawing; the customer the job is for; the
// leads still waiting. Nothing here is a second copy of anything: a tile opens the HVAC estimator on that kind of
// work (the repair tile its own one-screen page), and the three figures on the band are read from the records the
// estimator, the proposals and the payments already keep (lib/hvac/jobBoard).
//
// The other pages — My HVAC jobs, service desk, stock, service menu, catalog — are the six buttons that stand on
// top of every HVAC page (hvac-shell.tsx); the job list that was the lower half of this screen is hvac-jobs.tsx.
//
// The look (2026-12-10, "make modern design, not just text black white"): the band on top with the three figures,
// each kind of work on its own colour. It is all in hvac-home.module.css and hvac-look.tsx; nothing here decides
// anything by it.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, Fan, Pencil, PhoneIncoming, UserRound } from "lucide-react";
import { money } from "@/lib/format";
import { JOBS, type JobKind } from "@/lib/hvac/jobs";
import type { HomeClient } from "@/lib/hvac/jobBoard";
import type { WaitingLead } from "@/lib/leadRules";
import { startEstimateFromLead } from "@/actions/leadEstimate";
import { KIND_LOOK } from "./hvac-look";
import s from "./hvac-home.module.css";

/** The tiles in the order of the design: whole systems first, then the single pieces, the repair last. */
const ORDER: JobKind[] = ["replace-system", "replace-outdoor", "replace-furnace", "heat-pump-conversion", "water-heater", "add-ac", "ductless", "ducts", "service"];

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}


/** The customer a new job is for. A plain search box over the company's latest customers: type, pick, done. */
function CustomerPick({ clients, value, onChange }: { clients: HomeClient[]; value: HomeClient | null; onChange: (c: HomeClient | null) => void }) {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const hits = React.useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? clients.filter((c) => c.name.toLowerCase().includes(t) || (c.place ?? "").toLowerCase().includes(t)) : clients;
    return list.slice(0, 8);
  }, [q, clients]);

  if (value) {
    return (
      <div className={cx("cust")} data-hvac-home-customer={value.id}>
        <span className={cx("cust-ic")}><UserRound /></span>
        <span className={cx("cust-txt")}>
          <span className={cx("cust-k")}>Customer for a new job</span>
          <span className={cx("cust-n")}>{value.name}{value.place ? ` · ${value.place}` : ""}</span>
        </span>
        <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} onClick={() => { onChange(null); setQ(""); setOpen(true); setTimeout(() => inputRef.current?.focus(), 30); }}>
          <Pencil />Change customer
        </button>
      </div>
    );
  }
  return (
    <div className={cx("cust")} ref={boxRef}>
      <span className={cx("cust-ic")}><UserRound /></span>
      <span className={cx("cust-txt")}>
        <label className={cx("cust-k")} htmlFor="hvac-home-customer">Customer for a new job</label>
        <span className={cx("cust-find")}>
          <input
            id="hvac-home-customer"
            ref={inputRef}
            className={cx("cust-in")}
            type="search"
            autoComplete="off"
            placeholder={clients.length ? "Type a name, or skip this" : "No customers yet — skip this"}
            value={q}
            role="combobox"
            aria-expanded={open && hits.length > 0}
            aria-controls="hvac-home-customer-list"
            onFocus={() => setOpen(true)}
            onChange={(e) => { setQ(e.target.value); setOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" && hits.length) { e.preventDefault(); onChange(hits[0]); setOpen(false); }
            }}
          />
          {open && hits.length > 0 && (
            <ul className={cx("cust-list")} id="hvac-home-customer-list" role="listbox">
              {hits.map((c) => (
                <li key={c.id} role="option" aria-selected="false">
                  <button type="button" className={cx("cust-opt")} onClick={() => { onChange(c); setOpen(false); }}>
                    <b>{c.name}</b>{c.place ? <span>{c.place}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {open && q.trim() && hits.length === 0 && <span className={cx("cust-none")}>No customer by that name. Pick the kind of work and type the address there.</span>}
        </span>
      </span>
    </div>
  );
}

export function HvacHome({ clients, totals, leads, serviceTasks }: { clients: HomeClient[]; /** The three figures over the company's HVAC jobs (lib/hvac/jobBoard.boardTotals). */ totals: { open: number; paid: number; left: number }; leads: WaitingLead[]; /** How many repair tasks the service menu holds — said on the last tile. */ serviceTasks: number }) {
  const [client, setClient] = React.useState<HomeClient | null>(null);
  // A repair starts on its own one-screen page (hvac-quick-repair); the other eight open the estimator on their job.
  const hrefFor = (kind: JobKind) => {
    const who = client ? `client=${encodeURIComponent(client.id)}` : "";
    return kind === "service" ? `/dashboard/hvac-estimator/repair${who ? `?${who}` : ""}` : `/dashboard/hvac-estimator?job=${kind}${who ? `&${who}` : ""}`;
  };
  const lead = leads[0];

  return (
    <div className={cx("home")} data-hvac-home>
      {/* The band: what this screen is for, and the three figures of the work under way. */}
      <header className={cx("hero")}>
        <div className={cx("hero-main")}>
          <span className={cx("hero-k")}><Fan />JobFlex HVAC</span>
          <h1 className={cx("page-title")}>New HVAC job</h1>
          <p className={cx("page-sub")}>Pick the kind of work. The estimate then asks only what that job needs.</p>
          <div className={cx("hero-stats")}>
            <div className={cx("hero-stat")}><span>Open jobs</span><b data-hvac-home-open>{totals.open}</b></div>
            <div className={cx("hero-stat", totals.paid > 0 && "hero-stat-good")}><span>Paid jobs</span><b data-hvac-home-paid>{totals.paid}</b></div>
            <div className={cx("hero-stat", totals.left > 0 && "hero-stat-warm")}><span>Balance due</span><b data-hvac-home-left>{money(totals.left)}</b></div>
          </div>
        </div>
        <div className={cx("hero-side")}>
          <div className={cx("hero-acts")}>
            <Link href={"/dashboard/hvac-estimator?classic=1" as Route} className={cx("btn", "btn-glass", "btn-sm")} data-hvac-home-classic>Open the estimator</Link>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of our own, from /public */}
          <div className={cx("hero-art")}><img src="/hvac/jobs/replace-system.svg" alt="" width={240} height={145} /></div>
        </div>
      </header>

      {lead && (
        <div className={cx("lead")} data-hvac-home-lead={lead.id}>
          <span className={cx("lead-ic")}><PhoneIncoming /></span>
          <span className={cx("lead-txt")}>
            <span className={cx("lead-k")}>Lead waiting{lead.projectType ? ` · ${lead.projectType}` : ""}</span>
            <Link href={`/dashboard/leads/${lead.id}` as Route} className={cx("lead-n")}>{lead.name}{lead.place ? ` · ${lead.place}` : ""}</Link>
            <span className={cx("lead-m")}>{lead.ago}{leads.length > 1 ? <> · <Link className={cx("link")} href={"/dashboard/leads" as Route}>{leads.length - 1} more waiting</Link></> : null}</span>
          </span>
          <form action={startEstimateFromLead.bind(null, lead.id, "hvac")}>
            <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} data-lead-estimate={lead.id}>Start its estimate<ArrowRight /></button>
          </form>
        </div>
      )}

      <section className={cx("card")} id="hvac-new" aria-label="Start a new HVAC job">
        <CustomerPick clients={clients} value={client} onChange={setClient} />
        <div className={cx("tiles")}>
          {ORDER.map((kind, i) => {
            const def = JOBS.find((j) => j.id === kind);
            if (!def) return null;
            return (
              <Link key={kind} href={hrefFor(kind) as Route} className={cx("tile", KIND_LOOK[kind].tile)} data-hvac-home-job={kind}>
                <span className={cx("tile-art")}>
                  <span className={cx("tile-no")}>{String(i + 1).padStart(2, "0")}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of our own, from /public */}
                  <img src={`/hvac/jobs/${kind}.svg`} alt="" width={240} height={145} loading={i < 6 ? "eager" : "lazy"} />
                </span>
                <span className={cx("tile-txt")}>
                  <span className={cx("tile-t")}>{def.title}<span className={cx("tile-go")} aria-hidden="true"><ArrowRight /></span></span>
                  <span className={cx("tile-s")}>{kind === "service" ? `${def.sub} · ${serviceTasks} tasks` : def.sub}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
