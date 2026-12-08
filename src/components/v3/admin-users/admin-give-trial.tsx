"use client";

// ADMIN · give a trial from the organization's card (owner, 2026-11-20; lib/adminTrial, rules lib/adminTrialRules).
// One strip in the account sheet's Subscription section, beside "Cancel subscription": what the account's trial is
// now and the one button, "Give trial". The window is the cancel window's (admin-cancel-subscription): the facts, the
// mode that fits the account — Extend trial (+3 / +7 / +14 days or a date) or Start a trial (a plan, its tools on the
// new plans, 3 / 7 / 14 / 30 days or a date, no card) — the result in one sentence, an optional reason, "Email the
// customer" (on), and the journal of what was given before. A paying subscriber gets the button off, with the reason.
//
// ONE PRESS, ONE CHANGE: the window makes a key when it opens and sends it with Confirm; the server answers a second
// press with the first press's answer (lib/adminTrial giveAdminTrial).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/Toast";
import { longDate } from "@/lib/format";
import {
  ADMIN_TRIAL_REASON_MAX,
  EXTEND_PRESETS,
  START_PRESETS,
  adminTrialEndProblem,
  adminTrialSummary,
  daysBetween,
} from "@/lib/adminTrialRules";
import { adminGiveTrial, adminTrialState, type AdminTrialState } from "@/actions/adminSubscription";
import shared from "./admin-shared.module.css";
import s from "./admin-users.module.css";
import { makeCx, Field, Select, Toggle, Note, Sheet, SheetBody, SheetFoot, useSheet, errorMessage, toDay } from "./admin-kit";

const cx = makeCx(s, shared);
const DAY_MS = 24 * 60 * 60 * 1000;

type Length = { kind: "days"; days: number } | { kind: "date" };

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/** `YYYY-MM-DD` at the time of day `base` carries (local), so a set date keeps whole days. */
function dayAt(day: string, base: Date): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!m) return null;
  const d = new Date(base);
  d.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function AdminGiveTrial({ orgId, orgName }: { orgId: string; orgName: string | null }) {
  const router = useRouter();
  const sheet = useSheet();
  const anchor = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<Element | null>(null);
  const [state, setState] = useState<AdminTrialState | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [length, setLength] = useState<Length>({ kind: "days", days: 7 });
  const [day, setDay] = useState("");
  const [planSlug, setPlanSlug] = useState("");
  const [tools, setTools] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [opKey, setOpKey] = useState("");
  // The clock the window reads its presets from — set when it opens, so the sentence doesn't drift under the cursor.
  const [openedAt, setOpenedAt] = useState(() => Date.now());

  const load = useCallback(
    async () => {
      try {
        const r = await adminTrialState(orgId);
        if ("error" in r) {
          setLoadErr(r.error);
          setState(null);
        } else {
          setState(r);
          setLoadErr(null);
        }
      } catch (e) {
        setLoadErr(errorMessage(e, "Couldn't read the trial."));
      }
    },
    [orgId],
  );

  useEffect(() => {
    let gone = false;
    adminTrialState(orgId)
      .then((r) => {
        if (gone) return;
        if ("error" in r) setLoadErr(r.error);
        else setState(r);
      })
      .catch((e) => !gone && setLoadErr(errorMessage(e, "Couldn't read the trial.")));
    return () => {
      gone = true;
    };
  }, [orgId]);

  // The window goes to the page's content box, not inside the account sheet's scrolling body.
  useEffect(() => {
    setHost(anchor.current?.closest(".jf-blueprint .content") ?? null);
  }, []);

  const mode = state?.mode ?? null;
  const plan = state?.plans.find((p) => p.slug === planSlug) ?? null;
  const included = useMemo(() => new Set(plan && state ? (state.includedBySlug[plan.slug] ?? []) : []), [plan, state]);
  const base = mode === "extend" && state?.currentEnd ? new Date(state.currentEnd) : new Date(openedAt);
  const until: Date | null =
    length.kind === "days" ? new Date(Math.max(base.getTime(), openedAt) + length.days * DAY_MS) : day ? dayAt(day, base) : null;
  const problem = until ? adminTrialEndProblem(base, until, openedAt) : "Pick a date.";
  const planName = mode === "start" ? (plan?.name.replace(/ \(Base \+ Tools\)$/, "") ?? "") : (state?.planName ?? "");
  const summary =
    state && until && !problem && (mode === "extend" || plan)
      ? adminTrialSummary({ mode: mode!, company: state.company || orgName || "", planName, until, target: state.target, card: state.card })
      : null;
  const reasonLen = reason.trim().length;
  const canConfirm = !!state && !!mode && !problem && (mode === "extend" || !!plan) && reasonLen <= ADMIN_TRIAL_REASON_MAX && !busy;

  function open() {
    if (!state?.mode) return;
    const now = Date.now();
    setOpenedAt(now);
    setOpKey(newKey());
    setErr(null);
    setLength({ kind: "days", days: 7 });
    setDay(toDay(new Date((state.mode === "extend" && state.currentEnd ? Date.parse(state.currentEnd) : now) + 7 * DAY_MS).toISOString()));
    setPlanSlug((p) => p || state.plans.find((x) => x.slug === "professional")?.slug || state.plans[0]?.slug || "");
    sheet.open();
  }
  function reset() {
    setReason("");
    setNotify(true);
    setTools([]);
    setErr(null);
  }
  function close() {
    if (busy) return;
    sheet.close(reset);
  }

  async function confirm() {
    if (!canConfirm || !state || !mode || !until) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await adminGiveTrial({
        organizationId: orgId,
        mode,
        ...(length.kind === "days" ? { days: length.days } : { until: until.toISOString() }),
        ...(mode === "start" ? { planSlug, tools: tools.filter((t) => !included.has(t as never)) } : {}),
        reason: reason.trim(),
        notify,
        opKey,
        expectEnd: mode === "extend" ? state.currentEnd : null,
      });
      if (!r.ok) throw new Error(r.error);
      toast.success(mode === "extend" ? "Trial extended" : "Trial started", r.summary + (notify ? " The customer has been emailed." : ""));
      setBusy(false);
      sheet.close(reset);
      await load();
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, mode === "extend" ? "Couldn't extend the trial." : "Couldn't start the trial."));
      setBusy(false);
    }
  }

  const hist = state?.history;
  const before = hist && hist.count > 0 ? `Given ${hist.count === 1 ? "once" : `${hist.count} times`} · ${hist.days} ${hist.days === 1 ? "day" : "days"} in all` : null;
  const line = !state
    ? loadErr ?? "Checking…"
    : state.adminTrial
      ? `Admin trial · ${state.adminTrial.planName} · ends ${longDate(state.adminTrial.endsAt)}`
      : state.mode === "extend" && state.currentEnd
        ? `On trial · ends ${longDate(state.currentEnd)}`
        : state.blocked
          ? state.blocked
          : "No trial running";
  const presets = mode === "extend" ? EXTEND_PRESETS : START_PRESETS;

  const dialog = (
    <Sheet handle={sheet} kicker={mode === "extend" ? "Give trial · Extend trial" : "Give trial · Start a trial"} title={state?.company || orgName || "This organization"} onClose={close}>
      <SheetBody>
        {err ? <Note tone="danger">{err}</Note> : null}
        <dl className={cx("au-cxl-facts")}>
          <dt>Company</dt>
          <dd>{state?.company || orgName || "—"}</dd>
          <dt>Plan now</dt>
          <dd>{state?.adminTrial ? `${state.planName} · admin trial` : state?.planName ?? "—"}</dd>
          {mode === "extend" ? (
            <>
              <dt>Trial ends</dt>
              <dd>{state?.currentEnd ? longDate(state.currentEnd) : "—"}</dd>
              <dt>Card on file</dt>
              <dd>{state?.target === "stripe" ? (state.card ? "Yes — Stripe charges at the trial's end" : "No") : "No"}</dd>
            </>
          ) : null}
          <dt>Given before</dt>
          <dd data-trial-history-count={hist?.count ?? 0}>{before ?? "Never"}</dd>
        </dl>

        {mode === "start" && state ? (
          <>
            <Field label="Plan" htmlFor="au-gt-plan" hint={plan ? `${plan.price} after the trial, if they subscribe` : undefined}>
              <Select
                id="au-gt-plan"
                value={planSlug}
                onChange={(v) => {
                  setPlanSlug(v);
                  setTools([]);
                }}
                options={state.plans.map((p) => ({ value: p.slug, label: `${p.name} · ${p.price}` }))}
              />
            </Field>
            {plan?.family === "tools" ? (
              <div className={cx("fld")}>
                <span className={cx("fld-lbl")}>Tools</span>
                <div className={cx("au-gt-tools")} role="group" aria-label="Tools on the trial">
                  {state.tools.map((t) => {
                    const inc = included.has(t.id);
                    const on = inc || tools.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={cx("au-gt-tool")}
                        aria-pressed={on}
                        disabled={inc}
                        title={inc ? `${plan.name.replace(/ \(Base \+ Tools\)$/, "")} includes it` : undefined}
                        onClick={() => setTools((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id]))}
                      >
                        <span className={cx("au-pick-box")} aria-hidden="true" />
                        {t.label}
                      </button>
                    );
                  })}
                </div>
                <span className={cx("fld-hint")}>The first tool picked is the main one. Nothing is billed for any of them.</span>
              </div>
            ) : null}
          </>
        ) : null}

        <div className={cx("fld")}>
          <span className={cx("fld-lbl")}>{mode === "extend" ? "Add" : "Length"}</span>
          <div className={cx("au-gt-len")} role="radiogroup" aria-label={mode === "extend" ? "Days to add" : "Trial length"}>
            {presets.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={length.kind === "days" && length.days === d} onClick={() => setLength({ kind: "days", days: d })}>
                {mode === "extend" ? `+${d} days` : `${d} days`}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={length.kind === "date"} onClick={() => setLength({ kind: "date" })}>
              Set a date
            </button>
          </div>
        </div>
        {length.kind === "date" ? (
          <Field label={mode === "extend" ? "New end" : "Ends"} htmlFor="au-gt-day" hint={`At most ${state?.maxDays ?? 60} days ${mode === "extend" ? "past the current end" : "from today"}.`}>
            <input id="au-gt-day" type="date" className={cx("in", "in--mono")} value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
        ) : null}

        <div className={cx("au-gt-sum")} data-trial-summary="" aria-live="polite">
          {summary ? (
            <>
              <b>{summary}</b>
              {until ? <span>{`${mode === "extend" ? "+" : ""}${daysBetween(mode === "extend" ? base : openedAt, until)} days · ends ${longDate(until.toISOString())}`}</span> : null}
            </>
          ) : (
            <span className={cx("au-gt-sum-bad")}>{problem ?? (mode === "start" && !plan ? "Pick a plan." : "—")}</span>
          )}
        </div>

        <Field label="Reason (optional, internal)" htmlFor="au-gt-reason" hint={`${reasonLen}/${ADMIN_TRIAL_REASON_MAX} · goes on the journal and the activity log, never to the customer.`}>
          <textarea
            id="au-gt-reason"
            className={cx("in", "ta")}
            value={reason}
            maxLength={ADMIN_TRIAL_REASON_MAX}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Asked on the call for another week to try the roof estimator"
          />
        </Field>
        <Toggle
          on={notify}
          onChange={setNotify}
          label="Email the customer"
          sub={mode === "extend" ? "Sends “Your trial is extended until <date>”." : "Sends “<Plan> is yours free until <date>” — and what happens after."}
        />

        {hist && hist.entries.length ? (
          <div className={cx("au-gt-hist")} data-trial-journal="">
            <span className={cx("fld-lbl")}>Journal</span>
            <ol>
              {hist.entries.slice(0, 6).map((e) => (
                <li key={e.at}>
                  <b>{`${longDate(e.at)} · ${e.mode === "extend" ? `Extended +${e.days} days` : `Started ${e.planName}, ${e.days} days`} → ${longDate(e.until)}`}</b>
                  <span>{[`by ${e.by}`, e.tools.length ? e.tools.join(", ") : null, e.reason ? `“${e.reason}”` : null, e.emailed ? "emailed" : "not emailed"].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </SheetBody>
      <SheetFoot>
        <button type="button" className={cx("btn", "btn-ghost")} onClick={close} disabled={busy}>
          Keep
        </button>
        <button type="button" className={cx("btn", "btn-primary")} onClick={confirm} disabled={!canConfirm} aria-busy={busy || undefined} title={problem ?? undefined} data-trial-confirm="">
          {busy ? "Working…" : mode === "extend" ? "Extend trial" : "Start trial"}
        </button>
      </SheetFoot>
    </Sheet>
  );

  return (
    <div ref={anchor} className={cx("au-cxl", "au-gt")} data-admin-trial={state ? (state.mode ?? "blocked") : "loading"}>
      <span className={cx("au-cxl-t")}>
        {line}
        {before && state?.mode ? <span className={cx("au-gt-meta")}>{before}</span> : null}
      </span>
      <button
        type="button"
        className={cx("btn", "btn-ghost", "btn-sm")}
        onClick={open}
        disabled={!state?.mode}
        title={state?.blocked ?? undefined}
        data-give-trial=""
      >
        Give trial
      </button>
      {host ? createPortal(dialog, host) : dialog}
    </div>
  );
}
