"use client";

// MOBILE CRM (mobile-crm-v2) — Blueprint system, handheld build of the desktop CRM sheet
// (src/components/v3/crm-blueprint). Redesigned 2026-12-08 with it (DESIGN.md "The CRM"):
//  · the CRM's own tab bar (crm-nav), edge to edge and sliding, with Inbox and Pipeline in it
//  · Today, Office and Win back are the desktop's own panels
//  · everything else is plates: a 2px ink frame, the title inside, rows split by hairlines. No masthead over the
//    tabs: each tab opens on its own figures or its own list
//  · Customers: a row opens the client; the six-column table is two lines. A search box is added — finding a named
//    account is the real job on a phone; it filters the loaded rows
//  · Rules: the switch on the row, New rule in the list's own head, the rule form in a sheet
//  · Due: one Send on the row (blue when its time has come); Done and the rest live in the row's sheet
//
// DATA: every row, figure and badge below is the signed-in org's own, read
// through `getCrmSnapshot()` (crm-snapshot.ts) — the same org-scoped Prisma
// queries the desktop CRM sheet runs. Every write goes to an existing server
// action (followUps.ts, leads.ts) and the snapshot is re-read afterwards, so
// what the phone shows is what the database holds.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./mobile-crm.module.css";
import { MobileNav } from "@/components/v3/mobile-shell/mobile-nav";
import { Who } from "@/components/v3/who/who";
import { useSheetDrag } from "@/components/v3/mobile-shell/use-sheet-drag";
import { lockScroll } from "@/lib/scrollLock";
import { claimLead, deleteLead } from "@/actions/leads";
import {
  deleteFollowUpRule,
  markFollowUpDone,
  runFollowUpNow,
  setFollowUpRuleEnabled,
  turnOnDefaultFollowUps,
  upsertFollowUpRule,
} from "@/actions/followUps";
import { renderEmail } from "@/lib/email/renderEmail";
import {
  FOLLOW_UP_CHANNELS,
  TEXT_NEEDS_TWILIO,
  channelLabel,
  delayLabel,
  followUpsStatus,
  readDelayDays,
  followUpEmailDoc,
  followUpSmsText,
  previewContext,
  type FollowUpChannel,
} from "@/lib/followUps/copy";
import { getCrmSnapshot } from "./crm-snapshot";
import { getCrmBrief } from "@/actions/crmBrief";
import type { CrmBrief } from "@/lib/crm/brief";
import { OfficePanel, TodayPanel } from "@/components/v3/crm-blueprint/crm-brief";
import { CRM_PATH, crmPlaceSearch, deskTabOf, overviewRows, phoneTabOf, readCrmPlace, talkTile } from "@/lib/crm/sheet";
import { CrmNav } from "@/components/v3/crm-blueprint/crm-nav";
import { CompanyPulse } from "@/components/v3/crm-blueprint/company-pulse";
import { AgentDesk } from "@/components/v3/crm-blueprint/crm-agent";
import { WinBackPanel } from "@/components/v3/crm-blueprint/win-back";
import { SmartCrmOffer } from "@/components/v3/crm-blueprint/smart-crm-offer";
import { agentChoicesShown, smartTabsShown, waitsInQueueNote, type SmartCrmAccess } from "@/lib/crm/smartAccess";
import { FOLLOW_UP_MODES, FOLLOW_UP_WORDS, modeLabel, type FollowUpMode, type FollowUpWords } from "@/lib/followUps/agent";
import {
  LEAD_CLS,
  PAGE_BOOK,
  PAGE_QUEUE,
  QUEUE_FILTERS,
  STATUS_CLS,
  STATUS_ORDER,
  TRIGGERS,
  humanDelay,
  matchesCustomer,
  money,
  severity,
  titleCase,
  triggerLabel,
  type ActivityItem,
  type CrmLead,
  type CrmStats,
  type Customer,
  type FollowUpRule,
  type PreviewOrg,
  type QueueFilterKey,
  type QueueItem,
  type TabKey,
} from "./crm-data";

const EMPTY_STATS: CrmStats = { won: 0, lost: 0, active: 0, teamChats: 0, needsAnswer: null };
const EMPTY_ORG: PreviewOrg = { name: "Your company", phone: null, logoUrl: null };

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Icon({ id, className }: { id: string; className?: string }) {
  return (
    <svg className={className ?? styles.ic} aria-hidden="true">
      <use href={`#${id}`} />
    </svg>
  );
}

/** One figure of a plate's strip. */
function Fig({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={styles.fig}>
      <div className={styles.figL}>{label}</div>
      <div className={styles.figV}>{value}</div>
      {note ? <div className={styles.figN}>{note}</div> : null}
    </div>
  );
}

/** A sliding row of segments (DESIGN.md, the filter bar): one choice, each with its count. */
function Segments<K extends string>({ label, options, value, onPick }: { label: string; options: ReadonlyArray<{ key: K; label: string; n: number }>; value: K; onPick: (key: K) => void }) {
  return (
    <div className={styles.segs} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className={`${styles.seg} ${o.key === value ? styles.segOn : ""}`} aria-pressed={o.key === value} onClick={() => onPick(o.key)}>
          {o.label}
          <span className={styles.segN}>{o.n}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * What the client receives, rendered live.
 *
 * Not a mock-up: the doc comes from src/lib/followUps/copy.ts and the HTML from
 * lib/email/renderEmail — the same two calls `dispatchOne()` makes before it
 * hands the message to the transport. Change the trigger and this repaints.
 *
 * The email goes in an iframe because it is a whole document with its own
 * <style> block and its own 560px measure; inlining it would let the page's
 * stylesheet leak in and stop the preview being truthful. It is authored at its
 * natural 600px and scaled down to the phone's column, so the layout stays the
 * one the homeowner will actually see. Scripts are sandboxed off;
 * `allow-same-origin` is kept only so the frame's height can be measured.
 */
function MessagePreview({
  trigger,
  channel,
  delayMinutes,
  org,
  smsEnabled,
}: {
  trigger: string;
  channel: FollowUpChannel;
  delayMinutes: number;
  org: PreviewOrg;
  smsEnabled: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [docHeight, setDocHeight] = useState(900);
  const [scale, setScale] = useState(0.6);

  const ctx = useMemo(() => {
    const c = previewContext(org.name, delayMinutes);
    c.orgPhone = org.phone;
    c.orgLogoUrl = org.logoUrl;
    return c;
  }, [org, delayMinutes]);

  const html = useMemo(
    () => (channel === "TEXT" ? null : renderEmail(followUpEmailDoc(trigger, ctx)).html),
    [channel, trigger, ctx],
  );

  useEffect(() => {
    if (channel === "TEXT") return;
    const measure = () => {
      const w = stageRef.current?.clientWidth ?? 0;
      if (w) setScale(Math.min(1, w / 600));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [channel]);

  if (channel === "TEXT") {
    return (
      <div className={styles.prevStage}>
        <div className={styles.prevSms}>
          <div className={styles.prevSmsHd}>{org.name}</div>
          <div className={styles.prevSmsBub}>{followUpSmsText(trigger, ctx)}</div>
          {smsEnabled ? null : <div className={styles.prevSmsWarn}>{TEXT_NEEDS_TWILIO}</div>}
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.prevStage}
      ref={stageRef}
      style={{ height: `${Math.round(docHeight * scale)}px` }}
    >
      <iframe
        ref={frameRef}
        className={styles.prevFrame}
        title="Follow-up email preview"
        sandbox="allow-same-origin"
        srcDoc={html ?? ""}
        style={{ height: `${docHeight}px`, transform: `scale(${scale})` }}
        onLoad={() => {
          // +12 so the card's own offset shadow and bottom border land inside
          // the stage rather than being shaved off by it.
          const h = frameRef.current?.contentDocument?.body?.scrollHeight;
          if (h) setDocHeight(h + 12);
        }}
      />
    </div>
  );
}

type MenuRow = {
  act: string;
  icon: string;
  title: string;
  sub: string;
  disabled?: boolean;
  danger?: boolean;
};

/* Every `id` below is a real database row id — Lead.id, Client.id,
   FollowUpRule.id, FollowUp.id — because every sheet row acts on one. */
type SheetTarget =
  | { kind: "lead"; id: string }
  | { kind: "customer"; id: string }
  | { kind: "rule"; id: string }
  | { kind: "queue"; id: string };

function Pager({
  page,
  total,
  per,
  onGo,
}: {
  page: number;
  total: number;
  per: number;
  onGo: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / per));
  if (total <= per) return null;
  return (
    <div className={styles.pager}>
      <button
        className={styles.pagerBtn}
        type="button"
        disabled={page <= 1}
        onClick={() => onGo(Math.max(1, page - 1))}
      >
        <Icon id="i-chevl" />
        Prev
      </button>
      <button
        className={styles.pagerBtn}
        type="button"
        disabled={page >= pages}
        onClick={() => onGo(Math.min(pages, page + 1))}
      >
        Next
        <Icon id="i-chevr" />
      </button>
      <span className={styles.pagerInfo}>
        {page} of {pages}
      </span>
    </div>
  );
}

export function MobileCrm() {
  const router = useRouter();
  const scrollRef = useRef<HTMLElement>(null);

  /* ---- live rows, read from the database on mount and after every write ---- */
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  /* The one place a refused or failed write is reported. */
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [stats, setStats] = useState<CrmStats>(EMPTY_STATS);
  /* Today's checks and the office figures — the same read the desktop sheet
     gets as props (lib/crm/briefServer), fetched beside the snapshot. */
  const [brief, setBrief] = useState<CrmBrief | null>(null);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rules, setRules] = useState<FollowUpRule[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  /* The org's own letterhead + whether this deployment can text at all. Both
     feed the preview card and the rule form's channel picker. */
  const [org, setOrg] = useState<PreviewOrg>(EMPTY_ORG);
  const [smsEnabled, setSmsEnabled] = useState(false);
  /* Smart CRM on this plan (lib/crm/smartAccess, owner 2026-11-16): null until the snapshot answers. Without it no
     Today band, no agent choices in the rule form, and Win back / the pulse show the Smart CRM card. */
  const [smart, setSmart] = useState<SmartCrmAccess | null>(null);
  const agentChoices = smart ? agentChoicesShown(smart) : false;
  /* The snapshot's server clock — the status line's "next send in 5 h". */
  const [renderedAt, setRenderedAt] = useState(0);
  /* One row at a time: the id currently mid-write, so its controls disable. */
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [tab, setTab] = useState<TabKey>("today");
  const [bookFilter, setBookFilter] = useState<string>("ALL");
  const [bookQuery, setBookQuery] = useState("");
  const [bookPage, setBookPage] = useState(1);
  const [qFilter, setQFilter] = useState<QueueFilterKey>("ALL");
  const [qPage, setQPage] = useState(1);

  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  /* Queue rows fade for 240ms before they leave the array — the donor's
     `.gone` pass, so the list does not jump under the thumb. */
  const [gone, setGone] = useState<string[]>([]);

  /* ---- rule form sheet ---- */
  const [ruleOpen, setRuleOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", trigger: "SENT", days: "2", channel: "EMAIL" as FollowUpChannel, mode: "AUTO" as FollowUpMode, words: "STANDARD" as FollowUpWords });
  // What the desk band (follow-ups waiting for a yes + promises) holds for the person today.
  const [deskN, setDeskN] = useState(0);
  const followUpClosed = useCallback((id: string) => setQueue((prev) => prev.filter((q) => q.id !== id)), []);
  const [nameErr, setNameErr] = useState(false);
  const [daysErr, setDaysErr] = useState<string | null>(null);

  /* ---- preview card ----
     What the "What they receive" card is showing. Seeded from the first rule,
     then driven by the rule sheet — pick a trigger in the form and the card is
     on that message when the sheet closes. Its own picker steers it too, so the
     copy is readable without opening the editor. */
  const [prev, setPrev] = useState<{ trigger: string; channel: FollowUpChannel; days: number }>({
    trigger: "SENT",
    channel: "EMAIL",
    days: 2,
  });
  /* One rule seed only — after that the card belongs to whoever is steering it,
     and a background refresh must not yank it back. */
  const prevSeeded = useRef(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  /* ---------- the read ---------------------------------------------------
     One action, the same queries the desktop sheet runs. Called on mount and
     again after every write, so an optimistic row that the server refused
     snaps back to the truth instead of lingering. */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const [res, b] = await Promise.all([getCrmSnapshot(), getCrmBrief()]);
    if (!alive.current) return;
    if (b.ok) setBrief(b.data);
    if (!res.ok) {
      setLoadErr(res.error);
      return;
    }
    setLoadErr(null);
    setStats(res.data.stats);
    setLeads(res.data.leads);
    setActivity(res.data.activity);
    setCustomers(res.data.customers);
    setRules(res.data.rules);
    setOrg(res.data.org);
    setSmsEnabled(res.data.smsEnabled);
    setSmart(res.data.smartCrm);
    setRenderedAt(res.data.renderedAt);
    if (!prevSeeded.current && res.data.rules.length) {
      const first = res.data.rules[0];
      prevSeeded.current = true;
      setPrev({
        trigger: first.triggerStatus,
        channel: first.channel,
        days: Math.max(1, Math.round(first.delayMinutes / 60 / 24)),
      });
    }
    setQueue(res.data.queue);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
      } catch {
        if (!cancelled) setLoadErr("Couldn't load the CRM. Pull down to try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  /** Run a write, report a refusal in the page's own error line, then re-read.
   *  Server actions here are role-gated (rule CRUD is manager-only, the queue
   *  is sales-or-manager), so a refusal is a normal outcome, not a crash. */
  const commit = useCallback(
    async (id: string | null, run: () => Promise<unknown>) => {
      setActionErr(null);
      setBusyId(id);
      try {
        await run();
        await refresh();
        return true;
      } catch (err: unknown) {
        if (alive.current) {
          setActionErr(err instanceof Error ? err.message : "That didn't go through.");
          // Undo any optimistic paint: cancelling the pending fade (the effect
          // cleanup clears its timer) and re-reading the truth.
          setGone([]);
          await refresh().catch(() => {});
        }
        return false;
      } finally {
        if (alive.current) setBusyId(null);
      }
    },
    [refresh],
  );

  /* ---------- viewport height ------------------------------------------
     Mandatory rule: viewport heights only via var(--app-h). A phone's URL bar
     changes innerHeight mid-scroll, so the real value is republished rather
     than trusting a bare 100vh/100dvh. This is the React form of the donor's
     FLUID SCALE module — no root zoom, since the composition here is already
     the handheld one. */
  useEffect(() => {
    const apply = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty("--app-h", `${h}px`);
    };
    apply();
    window.addEventListener("resize", apply);
    window.visualViewport?.addEventListener("resize", apply);
    const releaseScroll = lockScroll();
    return () => {
      window.removeEventListener("resize", apply);
      window.visualViewport?.removeEventListener("resize", apply);
      document.documentElement.style.removeProperty("--app-h");
      releaseScroll();
    };
  }, []);

  /* ---------- Motion: graph-paper parallax ----------------------------- */
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const host = scrollRef.current;
    if (!host) return;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        host.style.setProperty("--gy", `${(-(host.scrollTop * 0.06)).toFixed(1)}px`);
        ticking = false;
      });
    };
    host.addEventListener("scroll", onScroll, { passive: true });
    return () => host.removeEventListener("scroll", onScroll);
  }, []);

  /* ---------- Motion: press stamp (delegated, covers late rows) --------- */
  const onRootClick = useCallback((e: React.MouseEvent) => {
    if (prefersReducedMotion()) return;
    const sel = [
      styles.btn, styles.pagerBtn, styles.sheetCancel, styles.rowOpen,
      styles.srchX, styles.tgl,
    ].map((c) => `.${c}`).join(", ");
    const el = (e.target as HTMLElement).closest<HTMLElement>(sel);
    if (!el) return;
    el.classList.remove(styles.pressed);
    void el.offsetWidth;
    el.classList.add(styles.pressed);
    el.addEventListener("animationend", () => el.classList.remove(styles.pressed), { once: true });
  }, []);

  /* ---------- Esc closes what the PAGE owns ---------------------------
     The drawer is not listed: MobileNav owns its own Escape and only binds
     while open, so the two listeners cannot both claim one key press. */
  useEffect(() => {
    if (!ruleOpen && !sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (ruleOpen) setRuleOpen(false);
      else setSheet(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ruleOpen, sheet]);

  /* ---------- Paging returns you to the top of the list -----------------
     In an effect, not the click handler: the ref must not be read during
     render, and the scroll belongs to the page CHANGE. First run skipped so
     mounting doesn't scroll. */
  const firstPaint = useRef(true);
  useEffect(() => {
    if (firstPaint.current) {
      firstPaint.current = false;
      return;
    }
    scrollRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [bookPage, qPage]);

  /* ---------- The one blue flash on a record you just changed ----------- */
  useEffect(() => {
    if (!landedId) return;
    const t = window.setTimeout(() => setLandedId(null), 700);
    return () => clearTimeout(t);
  }, [landedId]);

  /* ---------- Queue rows leave after their fade ------------------------- */
  useEffect(() => {
    if (!gone.length) return;
    const t = window.setTimeout(
      () => {
        setQueue((prev) => prev.filter((q) => !gone.includes(q.id)));
        setGone([]);
      },
      prefersReducedMotion() ? 0 : 240,
    );
    return () => clearTimeout(t);
  }, [gone]);

  /* ---------- derived: Overview ---------------------------------------- */
  /* Won / lost / active are counted across the WHOLE Lead table server-side —
     the same figures the desktop stat grid prints. `leads` is only the five
     newest NEW/ROUTED/CLAIMED rows the Overview lists. */
  const won = stats.won;
  const lost = stats.lost;
  const active = stats.active;
  const rate = won + lost > 0 ? (won / (won + lost)) * 100 : 0;
  const talk = talkTile(stats);
  const dueNow = useMemo(() => queue.filter((q) => q.overdue), [queue]);
  const laterOn = useMemo(() => queue.filter((q) => !q.overdue), [queue]);

  /* ---------- derived: book ------------------------------------------- */
  const bookCounts = useMemo(() => {
    const out: Record<string, number> = { ALL: customers.length };
    STATUS_ORDER.forEach((s) => {
      out[s] = customers.filter((c) => c.top === s).length;
    });
    return out;
  }, [customers]);
  /* Only the statuses the book actually holds get a segment — the desktop's
     does the same, so an empty status never becomes a dead target. */
  const bookOptions = useMemo(
    () => [
      { key: "ALL", label: "All", n: bookCounts.ALL },
      ...STATUS_ORDER.filter((s) => bookCounts[s] > 0).map((s) => ({ key: s, label: titleCase(s), n: bookCounts[s] })),
    ],
    [bookCounts],
  );
  const bookVisible = useMemo(
    () =>
      customers.filter(
        (c) => (bookFilter === "ALL" || c.top === bookFilter) && matchesCustomer(c, bookQuery),
      ),
    [customers, bookFilter, bookQuery],
  );
  const ltvTotal = useMemo(() => customers.reduce((a, c) => a + c.ltv, 0), [customers]);
  const bookPages = Math.max(1, Math.ceil(bookVisible.length / PAGE_BOOK));
  const bookSafe = Math.min(bookPage, bookPages);
  const bookSlice = bookVisible.slice((bookSafe - 1) * PAGE_BOOK, bookSafe * PAGE_BOOK);

  /* ---------- derived: rules ------------------------------------------ */
  const rulesOn = useMemo(() => rules.filter((r) => r.enabled), [rules]);

  /* ---------- derived: queue ------------------------------------------ */
  const qCounts = useMemo(
    () => ({ ALL: queue.length, DUE: dueNow.length, SCHEDULED: laterOn.length }),
    [queue.length, dueNow.length, laterOn.length],
  );
  const qVisible = useMemo(
    () => (qFilter === "DUE" ? dueNow : qFilter === "SCHEDULED" ? laterOn : queue),
    [qFilter, dueNow, laterOn, queue],
  );
  const qPages = Math.max(1, Math.ceil(qVisible.length / PAGE_QUEUE));
  const qSafe = Math.min(qPage, qPages);
  const qSlice = qVisible.slice((qSafe - 1) * PAGE_QUEUE, qSafe * PAGE_QUEUE);

  /* ---------- What needs you — the donor's action rows ------------------
     `go` switches a tab on this page; `nav` leaves for another page. Every row
     does one or the other — none of them is decoration. */
  const actionRows = useMemo(
    () =>
      // Built once for both editions (lib/crm/sheet, audit brief 02): each row names whose conversations it counts
      // and opens the place it names. The phone's Leads page opens on its list, so no board is promised here.
      overviewRows({ due: dueNow.length, active, needsAnswer: stats.needsAnswer, teamChats: stats.teamChats }, { board: false }).map((r) => ({
        key: r.key,
        tone: r.tone === "danger" ? styles.icBad : r.tone === "accent" ? styles.icBlue : "",
        icon: r.icon,
        t: r.title,
        h: r.hint,
        go: r.go ? (phoneTabOf(r.go) as TabKey) : null,
        nav: r.nav ?? undefined,
      })),
    [dueNow.length, active, stats.needsAnswer, stats.teamChats],
  );

  /** `typedRoutes` is on, so `push` wants a Route; every href here is a
   *  literal owned by this module. */
  const go = useCallback(
    (href: string) => router.push(href as Parameters<typeof router.push>[0]),
    [router],
  );

  // The client's record the other handheld lists open (2026-12-03) — the handheld build, not the classic page.
  const openCustomer = (id: string) => go(`/dashboard/client-detail?client=${encodeURIComponent(id)}`);

  /* ---------- the row sheet, one per record kind ------------------------ */
  const sheetView = useMemo<{ title: string; sub: string; rows: MenuRow[] } | null>(() => {
    if (!sheet) return null;

    if (sheet.kind === "lead") {
      const l = leads.find((x) => x.id === sheet.id);
      if (!l) return null;
      const claimed = l.status === "CLAIMED";
      return {
        sub: `Lead · ${l.status.toLowerCase()} · ${l.age}`,
        title: l.name,
        rows: [
          { act: "open", icon: "i-target", title: "Open lead", sub: l.project },
          {
            act: "claim", icon: "i-userplus",
            title: claimed ? "Already claimed" : "Claim lead",
            sub: claimed ? `Working with ${l.assignee ?? "the shop"}` : "Assign it to you",
            disabled: claimed,
          },
          {
            act: "msg", icon: "i-msg", title: "Message assignee",
            sub: l.assignee ? `Open the inbox — ${l.assignee}` : "Unassigned — route it first",
            disabled: !l.assignee,
          },
          {
            act: "quote", icon: "i-fileplus",
            title: "Convert to proposal", sub: "Start a Smart Proposal",
          },
          {
            act: "drop", icon: "i-trash",
            title: "Discard lead", sub: "Removes it from the pipeline", danger: true,
          },
        ],
      };
    }

    if (sheet.kind === "customer") {
      const c = customers.find((x) => x.id === sheet.id);
      if (!c) return null;
      // No "Remove from book" row: a customer joins the book by having a
      // proposal, and there is no client-delete action in the data layer to
      // wire it to. A row that only hides itself would be a lie.
      return {
        sub: `${c.quotes} proposal${c.quotes === 1 ? "" : "s"} · ${money(c.quoted)} quoted · last ${c.last}`,
        title: c.name,
        rows: [
          {
            act: "open", icon: "i-user", title: "Open customer",
            sub: c.ltv ? `Record, proposals and ${money(c.ltv)} collected` : "Record and proposal history",
          },
          { act: "prop", icon: "i-fileplus", title: "New proposal", sub: `Start one for ${c.name}` },
          {
            act: "mail", icon: "i-mail", title: "Send email",
            sub: c.email || "No email on file", disabled: !c.email,
          },
        ],
      };
    }

    if (sheet.kind === "rule") {
      const r = rules.find((x) => x.id === sheet.id);
      if (!r) return null;
      return {
        sub: `${triggerLabel(r.triggerStatus)} · ${humanDelay(r.delayMinutes)} delay`,
        title: r.name,
        rows: [
          { act: "edit", icon: "i-gear", title: "Edit rule", sub: "Trigger, delay and channel" },
          {
            act: "preview", icon: "i-file", title: "Preview the message",
            sub: `Shows the ${channelLabel(r.channel).toLowerCase()} this rule sends`,
          },
          {
            act: "flip", icon: "i-rotate",
            title: r.enabled ? "Turn off" : "Turn on",
            sub: r.enabled ? "Stops scheduling new follow-ups" : "Starts scheduling again",
          },
          // A starter rule is never deleted (actions/followUps turns it off
          // instead), so its sheet keeps only the Turn off / Turn on row above.
          ...(r.isDefault
            ? []
            : [{ act: "del", icon: "i-trash", title: "Delete rule", sub: "Scheduled follow-ups stay in the queue", danger: true }]),
        ],
      };
    }

    const q = queue.find((x) => x.id === sheet.id);
    if (!q) return null;
    // Reschedule and Cancel are gone: `FollowUp` has no reschedule or cancel
    // action, only runFollowUpNow / markFollowUpDone. Both of those are here.
    return {
      sub: `${q.date} · ${q.rel}`,
      title: q.client,
      rows: [
        { act: "send", icon: "i-send", title: "Send now", sub: "Delivers the follow-up and clears it" },
        { act: "done", icon: "i-check", title: "Mark done", sub: "Clears it without sending" },
        {
          act: "open", icon: "i-folder", title: "Open proposal",
          sub: q.proposalId ? (q.title ?? "The proposal this follow-up chases") : "No proposal on this follow-up",
          disabled: !q.proposalId,
        },
      ],
    };
  }, [sheet, leads, customers, rules, queue]);

  /* ---------- rule form ----------------------------------------------- */
  const openRule = (r: FollowUpRule | null) => {
    const days = r ? Math.max(1, Math.round(r.delayMinutes / 60 / 24)) : 2;
    setForm({
      name: r?.name ?? "",
      trigger: r?.triggerStatus ?? "SENT",
      days: String(days),
      channel: r?.channel ?? "EMAIL",
      mode: r?.mode ?? "AUTO",
      words: r?.words ?? "STANDARD",
    });
    // The preview under the list follows the form, so closing the sheet leaves
    // the card on the message the rule being edited actually sends.
    prevSeeded.current = true;
    setPrev({ trigger: r?.triggerStatus ?? "SENT", channel: r?.channel ?? "EMAIL", days });
    setEditingId(r?.id ?? null);
    setNameErr(false);
    setDaysErr(null);
    setActionErr(null);
    setSheet(null);
    setTab("rules");
    setRuleOpen(true);
    // Focus after the slide settles — focusing mid-transform makes the
    // keyboard fight the animation.
    window.setTimeout(() => nameRef.current?.focus(), prefersReducedMotion() ? 0 : 320);
  };

  /* Create / update goes through `upsertFollowUpRule` — the same action the
     desktop sheet and the classic editor call. `channel` is the only per-rule
     choice left; the wording comes from the trigger. */
  const submitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const name = form.name.trim();
    if (!name) {
      setNameErr(true);
      nameRef.current?.focus();
      return;
    }
    // Whole days in range, or the field says so — `parseInt(...) || 1` sent 40
    // nines on as 1.44e43 minutes and the save came back a 500 (QA F-fd2683fc).
    const days = readDelayDays(form.days);
    if (typeof days === "string") {
      setDaysErr(days);
      return;
    }
    const existing = editingId ? rules.find((r) => r.id === editingId) : null;
    setSaving(true);
    // A refusal is thrown on here, client-side, so `commit` reports it the
    // way it reports any write that didn't go through — and the sheet stays open.
    const ok = await commit(editingId, async () => {
      const res = await upsertFollowUpRule({
        id: editingId ?? undefined,
        name,
        triggerStatus: form.trigger,
        delayMinutes: days * 60 * 24,
        // A new rule starts live; an edit keeps whatever the switch says.
        enabled: existing ? existing.enabled : true,
        channel: form.channel,
        // Without Smart CRM the form has no agent choices: nothing is sent, and the rule keeps what it has.
        mode: agentChoices ? form.mode : undefined,
        words: agentChoices ? form.words : undefined,
      });
      if (!res.ok) throw new Error(res.error);
    });
    setSaving(false);
    if (ok) {
      if (editingId) setLandedId(editingId);
      setRuleOpen(false);
    }
  };

  /* ---------- mutations — every one of these hits the database ---------- */
  const toggleRule = (id: string, next: boolean) => {
    // Paint the flip immediately; `commit` re-reads and corrects if refused.
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled: next } : r)));
    setLandedId(id);
    return commit(id, () => setFollowUpRuleEnabled(id, next));
  };

  /* The row fades for 240ms before it leaves the list — the donor's `.gone`
     pass — while the server action runs underneath. */
  const fadeOut = (id: string) => setGone((prev) => (prev.includes(id) ? prev : [...prev, id]));

  const sendFollowUp = (id: string) => {
    fadeOut(id);
    return commit(id, () => runFollowUpNow(id));
  };

  const runSheet = async (act: string) => {
    const target = sheet;
    setSheet(null);
    if (!target) return;

    if (target.kind === "lead") {
      const lead = leads.find((l) => l.id === target.id);
      if (act === "drop") {
        await commit(target.id, () => deleteLead(target.id));
      } else if (act === "claim") {
        setLandedId(target.id);
        await commit(target.id, () => claimLead(target.id));
      } else if (act === "open") {
        go(`/dashboard/leads/${target.id}`);
      } else if (act === "msg" && lead?.assignee) {
        go("/dashboard/messages");
      } else if (act === "quote") {
        go("/dashboard/advanced-ai");
      }
      return;
    }
    if (target.kind === "customer") {
      const c = customers.find((x) => x.id === target.id);
      if (act === "open") {
        openCustomer(target.id);
      } else if (act === "prop") {
        go("/dashboard/manual-blueprint");
      } else if (act === "mail" && c?.email) {
        // Hands off to the phone's mail app. `assign` rather than the router:
        // mailto: is not an app route. The address is filtered to the addr-spec
        // charset so nothing can smuggle extra mailto headers through it.
        window.location.assign(`mailto:${c.email.trim().replace(/[^\w.@+-]/g, "")}`);
      }
      return;
    }
    if (target.kind === "rule") {
      const r = rules.find((x) => x.id === target.id);
      if (act === "del") {
        await commit(target.id, () => deleteFollowUpRule(target.id));
      } else if (act === "flip" && r) {
        await toggleRule(target.id, !r.enabled);
      } else if (act === "edit") {
        openRule(r ?? null);
      } else if (act === "preview" && r) {
        prevSeeded.current = true;
        setPrev({
          trigger: r.triggerStatus,
          channel: r.channel,
          days: Math.max(1, Math.round(r.delayMinutes / 60 / 24)),
        });
        previewRef.current?.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
      return;
    }

    const q = queue.find((x) => x.id === target.id);
    if (act === "send") {
      await sendFollowUp(target.id);
    } else if (act === "done") {
      fadeOut(target.id);
      await commit(target.id, () => markFollowUpDone(target.id));
    } else if (act === "open" && q?.proposalId) {
      go(`/dashboard/proposals/${q.proposalId}`);
    }
  };

  const clearBook = () => {
    setBookFilter("ALL");
    setBookQuery("");
    setBookPage(1);
  };

  /* The tab rides in the address (audit WORK-003: Win back → Inbox → Back landed on Today), under the desk's names so
     one link serves both editions (lib/crm/sheet). Written without a navigation; a fresh CRM still opens on Today. */
  const goTab = (next: TabKey) => {
    setTab(next);
    scrollRef.current?.scrollTo({ top: 0 });
    try {
      const url = new URL(window.location.href);
      if (url.pathname.replace(/\/+$/, "") !== CRM_PATH) return;
      const place = readCrmPlace(url.search);
      const to = url.pathname + crmPlaceSearch(url.search, { ...place, tab: deskTabOf(next) }) + url.hash;
      if (to !== url.pathname + url.search + url.hash) window.history.replaceState(window.history.state, "", to);
    } catch {
      /* an address this browser won't rewrite: the tab still switches */
    }
  };

  /* A link may open the page on one of its tabs (2026-11-10: the Monday report's button → ?tab=office; 2026-11-29:
     Back from the Inbox or a client → the tab they left) — once, when the read says this person has that tab. */
  const linkTab = useRef<TabKey | null>(null);
  useEffect(() => {
    const asked = phoneTabOf(readCrmPlace(window.location.search).tab) as TabKey;
    linkTab.current = asked === "today" ? null : asked;
  }, []);
  /* The Office and Win back tabs are the office's alone; a sales rep or an
     estimator never sees them (lib/crm/brief decides who is who). */
  const hasOffice = !!brief?.office;
  const briefRead = !!brief;
  useEffect(() => {
    const asked = linkTab.current;
    if (!asked || !briefRead) return;
    linkTab.current = null;
    // Office and Win back are the office's alone: a sales rep following an owner's link stays on Today.
    if ((asked === "office" || asked === "back") && !hasOffice) return;
    setTab(asked);
  }, [briefRead, hasOffice]);
  const anyOverlay = Boolean(sheetView) || ruleOpen;
  /* Panels wait for the read. Rendering them first would print "No customers
     yet" over rows that are still in flight. */
  const ready = !loading && !loadErr;

  // Swipe-down dismissal, one gesture per sheet, wired to the close paths the
  // scrim and Cancel already use.
  const actionsDrag = useSheetDrag(Boolean(sheetView), () => setSheet(null));
  const ruleDrag = useSheetDrag(ruleOpen, () => setRuleOpen(false));

  return (
    <div className={styles.app} onClick={onRootClick}>

      {/* Shared handheld nav: topbar + drawer + sprite. Owns its own open
          state, so the page holds none. */}
      <MobileNav />

      {/* ============ SCROLLER ============ */}
      <main className={styles.scroll} ref={scrollRef}>
        <div className={styles.content}>
          <h1 className={styles.pageTitle}>CRM</h1>

          {/* Which tabs a person has comes with the read (Smart CRM, the office's two): the bar waits for it, so no tab
              ever slides from under a thumb. */}
          {loading ? (
            <div className={styles.navWait} aria-hidden="true" />
          ) : (
            <CrmNav
              here="sheet"
              phone
              office={hasOffice}
              smart={smart ? smartTabsShown(smart) : false}
              todayN={(brief?.today.score.open ?? 0) + deskN}
              dueN={dueNow.length}
              tab={deskTabOf(tab)}
              onTab={(t) => goTab(phoneTabOf(t) as TabKey)}
            />
          )}

          {/* ---- read state: the panels only paint once the rows are in ---- */}
          {loading ? (
            <div className={styles.plate}>
              <p className={styles.none} role="status">Loading your CRM…</p>
            </div>
          ) : null}

          {!loading && loadErr ? (
            <div className={styles.plate} role="alert">
              <div className={styles.empty}>
                <div className={styles.emptyT}>Couldn&rsquo;t load the CRM</div>
                <div className={styles.emptyS}>{loadErr}</div>
                <button
                  className={`${styles.btn} ${styles.btnGhost}`}
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    refresh().finally(() => setLoading(false));
                  }}
                >
                  <Icon id="i-rotate" />Try again
                </button>
              </div>
            </div>
          ) : null}

          {/* A write the server refused (rule CRUD is manager-only, the queue
              is sales-or-manager) reports here rather than silently snapping. */}
          {actionErr ? (
            <div className={styles.refused} role="alert">
              <b>That didn&rsquo;t go through.</b> {actionErr}
            </div>
          ) : null}

          {/* ============ TAB: TODAY — what to check ============ */}
          {ready && tab === "today" && brief && (
            <TodayPanel key={brief.today.dayKey} today={brief.today} onGoto={(t) => goTab(t === "queue" ? "queue" : t === "workflows" ? "rules" : "book")} extraOpen={deskN} extra={smart?.open ? <AgentDesk onFollowUpClosed={followUpClosed} onCount={setDeskN} /> : null} />
          )}
          {ready && tab === "today" && !brief && (
            <div className={styles.plate}>
              <p className={styles.none} role="status">Today&rsquo;s checks didn&rsquo;t load. Pull down to try again.</p>
            </div>
          )}

          {/* ============ TAB: OFFICE — how the company is doing ============ */}
          {ready && tab === "office" && brief?.office && <OfficePanel office={brief.office} company={org.name} extra={smart?.open ? <CompanyPulse /> : smart ? <SmartCrmOffer access={smart} place="pulse" /> : null} />}

          {/* WIN BACK — bring past clients back (Smart CRM part 6); it reads its own numbers. Without Smart CRM: its card. */}
          {ready && tab === "back" && brief?.office && (smart?.open ? <WinBackPanel /> : smart ? <SmartCrmOffer access={smart} place="winback" /> : null)}

          {/* ============ TAB: OVERVIEW ============ */}
          {ready && tab === "overview" && (
            <>
              <div className={`${styles.plate} ${styles.figs}`}>
                <Fig label="Conversion rate" value={`${rate.toFixed(1)}%`} note={`${won} won · ${lost} lost`} />
                <Fig label="Active leads" value={String(active)} />
                <Fig label="Follow-ups due" value={String(dueNow.length)} />
                <Fig label={talk.label} value={String(talk.value)} />
              </div>

              <section className={styles.plate}>
                <div className={styles.plateHead}>
                  <h2 className={styles.plateT}>What needs you</h2>
                </div>
                {actionRows.map((r) => (
                  <button
                    key={r.key}
                    className={styles.arow}
                    data-crm-shortcut={r.key}
                    type="button"
                    onClick={() => (r.go ? goTab(r.go) : r.nav ? go(r.nav) : undefined)}
                  >
                    <Icon id={r.icon} className={`${styles.ic} ${r.tone}`} />
                    <span className={styles.arowTxt}>
                      <span className={styles.rowName}>{r.t}</span>
                      <span className={styles.rowSub}>{r.h}</span>
                    </span>
                    <Icon id="i-chevr" className={`${styles.ic} ${styles.arowGo}`} />
                  </button>
                ))}
              </section>

              <section className={styles.plate}>
                <div className={styles.plateHead}>
                  <h2 className={styles.plateT}>Fresh leads</h2>
                </div>
                {leads.length === 0 ? (
                  <p className={styles.none}>No new leads. New enquiries land here on their own.</p>
                ) : (
                  leads.map((l) => (
                    <button
                      key={l.id}
                      className={`${styles.fitem} ${landedId === l.id ? styles.landed : ""}`}
                      type="button"
                      onClick={() => setSheet({ kind: "lead", id: l.id })}
                    >
                      <span className={styles.rowName}>{l.name}</span>
                      <span className={`${styles.pstatus} ${styles[LEAD_CLS[l.status]] ?? ""}`}>{l.status.toLowerCase()}</span>
                      <span className={styles.rowSub}>
                        {l.project}
                        {l.assignee ? ` · ${l.assignee}` : ""}
                      </span>
                      <span className={styles.age}>{l.age}</span>
                    </button>
                  ))
                )}
              </section>

              <section className={styles.plate}>
                <div className={styles.plateHead}>
                  <h2 className={styles.plateT}>Recent activity</h2>
                </div>
                {activity.length === 0 ? (
                  <p className={styles.none}>Nothing yet. Sends, views, payments and status changes show here.</p>
                ) : (
                  <ul className={styles.recent}>
                    {activity.slice(0, 5).map((a) => (
                      <li className={styles.ritem} key={a.id}>
                        <span className={styles.rtxt}>{a.summary}</span>
                        <span className={styles.age}>{a.age}</span>
                        <Who who={a.who} compact className={styles.rwho} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {/* ============ TAB: CUSTOMERS ============ */}
          {ready && tab === "book" && (
            <>
              <div className={`${styles.plate} ${styles.figs}`}>
                <Fig label="Customers" value={String(customers.length)} note="with a proposal" />
                <Fig label="Paid to date" value={money(ltvTotal)} note="from all of them" />
              </div>

              {customers.length > 0 ? (
                <div className={styles.find}>
                  <label className={styles.srch}>
                    <Icon id="i-search" />
                    <input
                      className={styles.srchInput}
                      type="search"
                      value={bookQuery}
                      placeholder="Search name, email or status"
                      autoComplete="off"
                      aria-label="Search customers"
                      onChange={(e) => {
                        setBookQuery(e.target.value);
                        setBookPage(1);
                      }}
                    />
                    {bookQuery ? (
                      <button
                        className={styles.srchX}
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                          setBookQuery("");
                          setBookPage(1);
                        }}
                      >
                        <Icon id="i-x" />
                      </button>
                    ) : null}
                  </label>
                  <Segments
                    label="Filter customers by status"
                    options={bookOptions}
                    value={bookFilter}
                    onPick={(k) => {
                      setBookFilter(k);
                      setBookPage(1);
                    }}
                  />
                </div>
              ) : null}

              <div className={styles.plate}>
                {customers.length === 0 ? (
                  <div className={styles.empty}>
                    <div className={styles.emptyT}>No customers yet</div>
                    <div className={styles.emptyS}>A client shows here after their first proposal.</div>
                    <button className={`${styles.btn} ${styles.btnPrimary}`} type="button" onClick={() => go("/dashboard/manual-blueprint")}>
                      <Icon id="i-fileplus" />New proposal
                    </button>
                  </div>
                ) : bookVisible.length === 0 ? (
                  <div className={styles.empty}>
                    <div className={styles.emptyT}>No matches</div>
                    <div className={styles.emptyS}>No customer matches that search and filter.</div>
                    <button className={`${styles.btn} ${styles.btnGhost}`} type="button" onClick={clearBook}>
                      Show all
                    </button>
                  </div>
                ) : (
                  bookSlice.map((c) => (
                    <div key={c.id} className={`${styles.row} ${landedId === c.id ? styles.landed : ""}`}>
                      {/* The row opens the client; the dots are everything else. */}
                      <button className={styles.rowMain} type="button" onClick={() => openCustomer(c.id)}>
                        <span className={styles.rowTop}>
                          <span className={styles.rowName}>{c.name}</span>
                          <span className={`${styles.pstatus} ${styles[STATUS_CLS[c.top]] ?? ""}`}>{titleCase(c.top)}</span>
                        </span>
                        <span className={styles.rowSub}>
                          {money(c.quoted)} quoted · {c.ltv ? <b className={styles.paid}>{money(c.ltv)} paid</b> : "nothing paid yet"}
                        </span>
                      </button>
                      <button className={styles.rowOpen} type="button" aria-label={`Actions for ${c.name}`} onClick={() => setSheet({ kind: "customer", id: c.id })}>
                        <Icon id="i-dots" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <Pager page={bookSafe} total={bookVisible.length} per={PAGE_BOOK} onGo={setBookPage} />
            </>
          )}

          {/* ============ TAB: WORKFLOWS ============ */}
          {ready && tab === "rules" && (
            <>
              {(() => {
                const next = queue.reduce<number | null>((m, q) => (m === null || q.runAt < m ? q.runAt : m), null);
                const st = followUpsStatus(rulesOn.length, next, renderedAt);
                return (
                  <div className={`${styles.plate} ${styles.fuStatus} ${st.on ? "" : styles.fuOff}`} role="status">
                    <p className={styles.fuTxt}>
                      <span className={styles.fuDot} aria-hidden="true" />
                      <span>
                        <b>{st.lead}</b>
                        {st.rest ? ` ${st.rest}` : ""}
                      </span>
                    </p>
                    {st.on ? null : (
                      <button className={`${styles.btn} ${styles.btnPrimary}`} type="button" disabled={busyId === "fu-defaults"} onClick={() => void commit("fu-defaults", () => turnOnDefaultFollowUps())}>
                        Turn on defaults
                      </button>
                    )}
                  </div>
                );
              })()}

              <section className={styles.plate}>
                <div className={styles.plateHead}>
                  <h2 className={styles.plateT}>Follow-up rules</h2>
                  <button className={`${styles.btn} ${styles.btnPrimary}`} type="button" onClick={() => openRule(null)}>
                    <Icon id="i-plus" />New rule
                  </button>
                </div>
                {rules.length === 0 ? (
                  <p className={styles.none}>No rules yet. A rule writes to the client by itself when a proposal is sent, viewed, accepted, paid or declined.</p>
                ) : (
                  rules.map((r) => (
                    <div key={r.id} className={`${styles.row} ${styles.rowRule} ${landedId === r.id ? styles.landed : ""}`}>
                      <div className={styles.rowTxt}>
                        <div className={styles.rowName}>
                          {r.name}
                          {r.isDefault ? <span className={styles.ruleDef}>Default</span> : null}
                        </div>
                        {/* One sentence, the way a person would say the rule (the desktop's). */}
                        <div className={styles.ruleSays}>
                          <b>{delayLabel(r.delayMinutes)}</b> after the proposal is <b>{triggerLabel(r.triggerStatus).replace(/^proposal\s+/i, "").toLowerCase()}</b>, by <b>{channelLabel(r.channel).toLowerCase()}</b>
                        </div>
                        <div className={styles.rowSub}>
                          {r.enabled ? null : "Off · "}
                          <span data-rule-mode={r.mode ?? "AUTO"}>{modeLabel(r.mode ?? "AUTO")}</span>
                          {agentChoices && r.words === "AI" && r.mode !== "SUGGEST" ? " · Written for each client" : ""}
                        </div>
                      </div>
                      {/* A drawn switch: the native control carries neither
                          the ink frame nor a 44px tap height. */}
                      <button className={styles.tgl} type="button" aria-pressed={r.enabled} disabled={busyId === r.id} aria-label={`${r.enabled ? "Disable" : "Enable"} ${r.name}`} onClick={() => void toggleRule(r.id, !r.enabled)}>
                        <span className={styles.tglTrack}>
                          <span className={styles.tglKnob} />
                        </span>
                      </button>
                      <button className={styles.rowOpen} type="button" aria-label={`Actions for ${r.name}`} onClick={() => setSheet({ kind: "rule", id: r.id })}>
                        <Icon id="i-dots" />
                      </button>
                    </div>
                  ))
                )}
              </section>

              {/* ---- what the client receives ----
                  Below the rules rather than beside them: at 390px there is no
                  "right of". Same render the dispatcher sends, driven by the
                  trigger picked here or in the rule sheet. */}
              <section className={styles.plate} ref={previewRef}>
                <div className={styles.prevHead}>
                  <h2 className={styles.plateT}>What they receive</h2>
                  <div className={styles.rowSub}>
                    {channelLabel(prev.channel)} · {delayLabel(prev.days * 60 * 24)} after {triggerLabel(prev.trigger).toLowerCase()}
                  </div>
                  <span className={styles.pselBox}>
                    <select
                      className={styles.psel}
                      aria-label="Preview moment"
                      value={prev.trigger}
                      onChange={(e) => {
                        prevSeeded.current = true;
                        setPrev((p) => ({ ...p, trigger: e.target.value }));
                      }}
                    >
                      {TRIGGERS.map((t) => (
                        <option value={t.value} key={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <Icon id="i-chev" className={`${styles.ic} ${styles.pselCaret}`} />
                  </span>
                </div>
                <MessagePreview trigger={prev.trigger} channel={prev.channel} delayMinutes={prev.days * 60 * 24} org={org} smsEnabled={smsEnabled} />
              </section>
            </>
          )}

          {/* ============ TAB: FOLLOW-UP QUEUE ============ */}
          {ready && tab === "queue" && (
            <>
              {queue.length > 0 ? (
                <Segments
                  label="Filter follow-ups"
                  options={QUEUE_FILTERS.map((f) => ({ ...f, n: qCounts[f.key] }))}
                  value={qFilter}
                  onPick={(k) => {
                    setQFilter(k);
                    setQPage(1);
                  }}
                />
              ) : null}

              <div className={styles.plate}>
                {queue.length === 0 ? (
                  <div className={styles.empty}>
                    <div className={styles.emptyT}>Nothing waiting</div>
                    <div className={styles.emptyS}>Your follow-up rules put messages here when a proposal is sent, viewed or signed.</div>
                    <button className={`${styles.btn} ${styles.btnGhost}`} type="button" onClick={() => goTab("rules")}>
                      See the rules
                    </button>
                  </div>
                ) : qVisible.length === 0 ? (
                  <div className={styles.empty}>
                    <div className={styles.emptyT}>{qFilter === "DUE" ? "Nothing due now" : "Nothing scheduled"}</div>
                    <button
                      className={`${styles.btn} ${styles.btnGhost}`}
                      type="button"
                      onClick={() => {
                        setQFilter("ALL");
                        setQPage(1);
                      }}
                    >
                      Show all
                    </button>
                  </div>
                ) : (
                  qSlice.map((q) => {
                    const sev = severity(q);
                    return (
                      <div key={q.id} className={`${styles.row} ${gone.includes(q.id) ? styles.gone : ""} ${landedId === q.id ? styles.landed : ""}`}>
                        <div className={styles.rowTxt}>
                          <div className={styles.rowName}>{q.client}</div>
                          <div className={styles.rowSub}>{q.title ?? "Follow-up"}</div>
                          {q.reason && !q.waiting ? (
                            <div className={styles.rowSub} data-q-reason>
                              {q.reason}
                            </div>
                          ) : null}
                        </div>
                        <button className={styles.rowOpen} type="button" aria-label={`Actions for the ${q.client} follow-up`} onClick={() => setSheet({ kind: "queue", id: q.id })}>
                          <Icon id="i-dots" />
                        </button>
                        <div className={styles.rowFoot}>
                          <span className={styles.rowWhen}>
                            <span className={`${styles.pstatus} ${styles[sev.cls]}`}>{sev.label}</span>
                            <span className={styles.age}>{q.date}</span>
                          </span>
                          <button className={`${styles.btn} ${q.overdue || q.waiting ? styles.btnPrimary : styles.btnGhost}`} type="button" disabled={busyId === q.id} aria-label={`Send the ${q.client} follow-up`} onClick={() => void sendFollowUp(q.id)}>
                            <Icon id="i-send" />Send
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <Pager page={qSafe} total={qVisible.length} per={PAGE_QUEUE} onGo={setQPage} />
            </>
          )}
        </div>
      </main>

      {/* ============ SHEET SCRIM (shared by both sheets) ============ */}
      <div
        className={`${styles.scrim} ${anyOverlay ? styles.on : ""}`}
        onClick={() => {
          setSheet(null);
          setRuleOpen(false);
        }}
        aria-hidden="true"
      />

      {/* ============ ROW ACTIONS SHEET ============ */}
      <div
        className={`${styles.sheet} ${sheetView ? styles.on : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Record actions"
        aria-hidden={!sheetView}
        {...actionsDrag.sheetProps}
      >
        <div className={styles.sheetGrab} {...actionsDrag.handleProps} />
        <div className={styles.sheetHead} {...actionsDrag.handleProps}>
          <div className={styles.sheetTitle}>{sheetView?.title ?? "Actions"}</div>
          <div className={styles.sheetSub}>{sheetView?.sub ?? ""}</div>
        </div>
        <div className={styles.sheetBody}>
          {(sheetView?.rows ?? []).map((r) => (
            <button
              key={r.act}
              type="button"
              disabled={r.disabled}
              className={`${styles.cmenuItem} ${r.danger ? styles.cmenuItemDanger : ""}`}
              onClick={() => runSheet(r.act)}
            >
              <Icon id={r.icon} />
              <span>
                <span className={styles.cmenuItemT}>{r.title}</span>
                <span className={styles.cmenuItemS}>{r.sub}</span>
              </span>
            </button>
          ))}
        </div>
        <button className={styles.sheetCancel} type="button" onClick={() => setSheet(null)}>
          Cancel
        </button>
      </div>

      {/* ============ RULE FORM SHEET ============ */}
      <div
        className={`${styles.sheet} ${ruleOpen ? styles.on : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcrRuleTitle"
        aria-hidden={!ruleOpen}
        {...ruleDrag.sheetProps}
      >
        <div className={styles.sheetGrab} {...ruleDrag.handleProps} />
        <div className={styles.sheetHead} {...ruleDrag.handleProps}>
          <div className={styles.sheetTitle} id="mcrRuleTitle">
            {editingId ? "Edit rule" : "New rule"}
          </div>
        </div>
        <form
          className={`${styles.sheetBody} ${styles.formBody}`}
          id="mcrRuleForm"
          noValidate
          onSubmit={submitRule}
        >
          <div className={`${styles.fld} ${nameErr ? styles.invalid : ""}`}>
            <label className={styles.fldLbl} htmlFor="mcrName">
              Rule name<span className={styles.req}>*</span>
            </label>
            <input
              ref={nameRef}
              className={styles.pinput}
              id="mcrName"
              name="name"
              type="text"
              placeholder="Nudge after send"
              autoComplete="off"
              maxLength={120}
              value={form.name}
              aria-invalid={nameErr}
              aria-describedby={nameErr ? "mcrNameErr" : undefined}
              onChange={(e) => {
                setForm((f) => ({ ...f, name: e.target.value }));
                if (e.target.value.trim()) setNameErr(false);
              }}
            />
            {nameErr ? (
              <span className={styles.fldErr} id="mcrNameErr">
                Enter a rule name
              </span>
            ) : null}
          </div>

          <div className={styles.fld}>
            <label className={styles.fldLbl} htmlFor="mcrTrigger">
              Trigger
            </label>
            <span className={styles.pselBox}>
              <select
                className={styles.psel}
                id="mcrTrigger"
                name="trigger"
                value={form.trigger}
                onChange={(e) => {
                  const trigger = e.target.value;
                  setForm((f) => ({ ...f, trigger }));
                  prevSeeded.current = true;
                  setPrev((p) => ({ ...p, trigger }));
                }}
              >
                {TRIGGERS.map((t) => (
                  <option value={t.value} key={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <Icon id="i-chev" className={`${styles.ic} ${styles.pselCaret}`} />
            </span>
          </div>

          <div className={`${styles.fld} ${daysErr ? styles.invalid : ""}`}>
            <label className={styles.fldLbl} htmlFor="mcrDays">
              Delay (days)
            </label>
            <input
              className={styles.pinput}
              id="mcrDays"
              name="days"
              type="number"
              min="1"
              inputMode="numeric"
              value={form.days}
              aria-invalid={!!daysErr}
              aria-describedby={daysErr ? "mcrDaysErr" : undefined}
              onChange={(e) => {
                setForm((f) => ({ ...f, days: e.target.value }));
                setDaysErr(null);
                // The prose says the delay out loud ("we sent this over 2 days
                // ago"), so the preview follows it as it is typed.
                prevSeeded.current = true;
                setPrev((p) => ({ ...p, days: Math.max(1, parseInt(e.target.value, 10) || 1) }));
              }}
            />
            {daysErr ? (
              <span className={styles.fldErr} id="mcrDaysErr">
                {daysErr}
              </span>
            ) : (
              <span className={styles.fldHint}>
                How long after the trigger the follow-up is scheduled.
              </span>
            )}
          </div>

          {/* No template field. A rule's wording is written for its trigger
              (src/lib/followUps/copy.ts) — the only choice left is how it
              reaches the client, and TEXT needs a Twilio number, so it is
              offered disabled until there is one. */}
          <div className={styles.fld}>
            <label className={styles.fldLbl} htmlFor="mcrChannel">
              Send by
            </label>
            <span className={styles.pselBox}>
              <select
                className={styles.psel}
                id="mcrChannel"
                name="channel"
                value={form.channel}
                onChange={(e) => {
                  const channel = e.target.value as FollowUpChannel;
                  setForm((f) => ({ ...f, channel }));
                  prevSeeded.current = true;
                  setPrev((p) => ({ ...p, channel }));
                }}
              >
                {FOLLOW_UP_CHANNELS.map((c) => (
                  <option value={c.value} key={c.value} disabled={c.value === "TEXT" && !smsEnabled}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Icon id="i-chev" className={`${styles.ic} ${styles.pselCaret}`} />
            </span>
            <span className={styles.fldHint}>
              {smsEnabled
                ? "The preview under the rules list is the message this sends."
                : TEXT_NEEDS_TWILIO}
            </span>
          </div>
          {/* Who sends it, and whose words (lib/followUps/agent) — Smart CRM's (owner, 2026-11-16). Without it the rule
              sends on its own with the standard words, and one set to wait for a person keeps waiting, in Due. */}
          {agentChoices ? (
            <>
              <div className={styles.fld}>
                <label className={styles.fldLbl} htmlFor="mcrMode">
                  Who sends it
                </label>
                <span className={styles.pselBox}>
                  <select className={styles.psel} id="mcrMode" name="mode" value={form.mode} onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value as FollowUpMode }))}>
                    {FOLLOW_UP_MODES.map((m) => (
                      <option value={m.value} key={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <Icon id="i-chev" className={`${styles.ic} ${styles.pselCaret}`} />
                </span>
                <span className={styles.fldHint}>{FOLLOW_UP_MODES.find((m) => m.value === form.mode)?.hint}</span>
              </div>
              {form.mode !== "SUGGEST" && (
                <div className={styles.fld}>
                  <label className={styles.fldLbl} htmlFor="mcrWords">
                    Words
                  </label>
                  <span className={styles.pselBox}>
                    <select className={styles.psel} id="mcrWords" name="words" value={form.words} onChange={(e) => setForm((f) => ({ ...f, words: e.target.value as FollowUpWords }))}>
                      {FOLLOW_UP_WORDS.map((w) => (
                        <option value={w.value} key={w.value}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                    <Icon id="i-chev" className={`${styles.ic} ${styles.pselCaret}`} />
                  </span>
                  <span className={styles.fldHint}>{FOLLOW_UP_WORDS.find((w) => w.value === form.words)?.hint}</span>
                </div>
              )}
            </>
          ) : editingId && form.mode !== "AUTO" ? (
            <span className={styles.fldHint} data-rf-agent>
              {waitsInQueueNote("Due")}
            </span>
          ) : null}
          {/* The write the server refused, where the person is looking — the
              page's own note sits under this sheet. */}
          {ruleOpen && actionErr ? (
            <span className={styles.fldErr} role="alert">
              {actionErr}
            </span>
          ) : null}
        </form>
        <div className={styles.formFoot}>
          <button
            className={`${styles.btn} ${styles.btnGhost}`}
            type="button"
            onClick={() => setRuleOpen(false)}
          >
            Cancel
          </button>
          <button
            className={`${styles.btn} ${styles.btnPrimary}`}
            type="submit"
            form="mcrRuleForm"
            disabled={saving}
          >
            <Icon id="i-check" />
            {saving ? "Saving…" : "Save rule"}
          </button>
        </div>
      </div>
    </div>
  );
}
