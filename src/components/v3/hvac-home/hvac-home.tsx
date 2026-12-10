"use client";

// THE HVAC HOME (2026-12-10; the HVAC workspace, part 1 — admins only for now, like Deck Studio's new look).
//
// One place to start an HVAC job and to see the ones under way. From the owner's design (the "New HVAC job"
// screen): the nine kinds of work, each with its drawing; the customer the job is for; the leads still waiting;
// and "My HVAC jobs". Nothing here is a second copy of anything: a tile opens the HVAC estimator on that kind of
// work, and the job list is read from the records the estimator, the proposals and the payments already keep
// (lib/hvac/jobBoard). The other HVAC pages — service desk, stock, service menu, catalog — are one click away in
// the strip under the title.
//
// The look (2026-12-10, "make modern design, not just text black white"): the band on top with the three figures,
// each kind of work on its own colour, a job's row with the icon of its kind. It is all in hvac-home.module.css
// and hvac-look.tsx; nothing here decides anything by it.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, BookOpen, ClipboardList, Fan, Headset, PackageSearch, Pencil, PhoneIncoming, Plus, Tags, UserRound, Warehouse } from "lucide-react";
import { money, shortDate } from "@/lib/format";
import { JOBS, type JobKind } from "@/lib/hvac/jobs";
import { boardTotals, type BoardRow, type HomeClient, type JobStep } from "@/lib/hvac/jobBoard";
import type { WaitingLead } from "@/lib/leadRules";
import { startEstimateFromLead } from "@/actions/leadEstimate";
import { KIND_LOOK, kindLook } from "./hvac-look";
import s from "./hvac-home.module.css";

/** The tiles in the order of the design: whole systems first, then the single pieces, the repair last. */
const ORDER: JobKind[] = ["replace-system", "replace-outdoor", "replace-furnace", "heat-pump-conversion", "water-heater", "add-ac", "ductless", "ducts", "service"];

const PLACES: Array<{ href: string; label: string; note: string; icon: React.ReactNode }> = [
  { href: "/dashboard/hvac-estimator/service-desk", label: "Service desk", note: "Visits, plans and reminders", icon: <Headset /> },
  { href: "/dashboard/hvac-estimator/inventory?tab=stock", label: "Stock", note: "Parts on the shelf and on order", icon: <Warehouse /> },
  { href: "/dashboard/hvac-estimator/inventory?tab=services", label: "Service menu", note: "Your prices for the repair tasks", icon: <Tags /> },
  { href: "/dashboard/hvac-estimator/catalog", label: "Equipment catalog", note: "The units you sell", icon: <BookOpen /> },
];

const TONE: Record<JobStep, "idle" | "wait" | "go" | "done" | "off"> = { estimate: "idle", proposal: "idle", sent: "wait", sold: "go", scheduled: "go", done: "wait", paid: "done", lost: "off" };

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

export function HvacHome({ clients, jobs, leads, waiting = [], timeZone, serviceTasks }: { clients: HomeClient[]; jobs: BoardRow[]; leads: WaitingLead[]; /** The sold jobs that still wait for a part (lib/hvac/jobPartsServer). */ waiting?: Array<{ estimateId: string; who: string; words: string }>; /** The company's zone: a job's day reads the same on the server and in the browser. */ timeZone?: string; /** How many repair tasks the service menu holds — said on the last tile. */ serviceTasks: number }) {
  const [client, setClient] = React.useState<HomeClient | null>(null);
  const totals = React.useMemo(() => boardTotals(jobs), [jobs]);
  // A repair starts on its own one-screen page (hvac-quick-repair); the other eight open the estimator on their job.
  const hrefFor = (kind: JobKind) => {
    const who = client ? `client=${encodeURIComponent(client.id)}` : "";
    return kind === "service" ? `/dashboard/hvac-estimator/repair${who ? `?${who}` : ""}` : `/dashboard/hvac-estimator?job=${kind}${who ? `&${who}` : ""}`;
  };
  const lead = leads[0];
  const day = (iso: string) => shortDate(iso, { timeZone: timeZone || "UTC" });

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
            <Link href={"/dashboard/hvac-estimator?classic=1" as Route} className={cx("btn", "btn-glass", "btn-sm")} data-hvac-home-classic>Classic estimator</Link>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of our own, from /public */}
          <div className={cx("hero-art")}><img src="/hvac/jobs/replace-system.svg" alt="" width={240} height={145} /></div>
        </div>
      </header>

      <nav className={cx("places")} aria-label="HVAC pages">
        <a className={cx("place", "place-on")} href="#hvac-new" aria-current="page"><span className={cx("place-ic")}><Plus /></span><span className={cx("place-txt")}><b>New job</b><span>Nine kinds of work</span></span></a>
        <a className={cx("place")} href="#hvac-jobs"><span className={cx("place-ic")}><ClipboardList /></span><span className={cx("place-txt")}><b>My HVAC jobs</b><span>{totals.open} open · {totals.paid} paid</span></span></a>
        {PLACES.map((p) => (
          <Link key={p.href} className={cx("place")} href={p.href as Route}><span className={cx("place-ic")}>{p.icon}</span><span className={cx("place-txt")}><b>{p.label}</b><span>{p.note}</span></span></Link>
        ))}
      </nav>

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

      <section className={cx("card")} id="hvac-jobs" aria-label="My HVAC jobs" data-hvac-home-jobs>
        <div className={cx("head")}>
          <div className={cx("head-l")}>
            <span className={cx("card-ic", "tone-blue")} aria-hidden="true"><ClipboardList /></span>
            <div className={cx("card-title")}>My HVAC jobs</div>
            <div className={cx("card-sub")}>Each job at the step it is on, from the estimate to paid. Open one to go on with it.</div>
          </div>
        </div>
        {waiting.length > 0 && (
          <div className={cx("wait")} data-hvac-home-waiting={waiting.length}>
            <div className={cx("wait-t")}><PackageSearch />Waiting for parts · {waiting.length}</div>
            <ul className={cx("wait-list")}>
              {waiting.map((w) => (
                <li key={w.estimateId}>
                  <Link href={`/dashboard/hvac-estimator/job/${encodeURIComponent(w.estimateId)}` as Route} className={cx("wait-row")} data-hvac-home-wait-row>
                    <b>{w.who}</b>
                    <span>{w.words}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {jobs.length === 0 ? (
          <div className={cx("empty")}>
            <span className={cx("empty-ic")} aria-hidden="true"><ClipboardList /></span>
            <b>No HVAC jobs yet</b>
            <span>Pick a kind of work above. A saved estimate shows up here, and stays here until it is paid.</span>
          </div>
        ) : (
          <ul className={cx("rows")}>
            {jobs.map((j) => (
              <li key={j.estimateId} className={cx("row")} data-hvac-home-row={j.step}>
                <span className={cx("row-av", kindLook(j.kindId).tone)} aria-hidden="true">{kindLook(j.kindId).icon}</span>
                <Link href={`/dashboard/hvac-estimator/job/${encodeURIComponent(j.estimateId)}` as Route} className={cx("row-main")}>
                  <span className={cx("row-who")}>{j.who}</span>
                  <span className={cx("row-meta")}>{[j.kind, j.place, day(j.createdAt)].filter(Boolean).join(" · ")}</span>
                </Link>
                <span className={cx("chip", `chip-${TONE[j.step]}`)}>{j.step === "scheduled" && j.scheduledFor ? `Scheduled · ${day(j.scheduledFor)}` : j.stepWords}</span>
                {/* The money and the proposal: two columns of the row at a desk, one strip under the name on a phone. */}
                <div className={cx("row-foot")}>
                  <span className={cx("row-amt")}>
                    <b>{money(j.amount)}</b>
                    <span>{j.left > 0 ? `${money(j.left)} to collect` : j.amountNote}</span>
                  </span>
                  {j.proposalId ? (
                    <Link href={`/dashboard/manual-blueprint?proposal=${encodeURIComponent(j.proposalId)}` as Route} className={cx("link", "row-act")} data-hvac-home-proposal>Open the proposal</Link>
                  ) : (
                    <span className={cx("row-act")} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
