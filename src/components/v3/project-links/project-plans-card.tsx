"use client";

// THE BUILDING PLANS, FOR THE OFFICE (2026-11-18 — owner: "in projects, add option to upload the building plan. That
// way during the whole project that plan can be used for sending to contractors the plan and also … to extract from
// that plan what they needed"). One card for the desktop and the handheld project page:
//
//   · Upload — dropped on the card or picked, a PDF or pictures of the sheets up to 100 MB each, straight from the
//     browser to the private store (lib/projectPlans/client), then kept as one of the project's files (kind PLAN) —
//     so the crew sees it on the job and the client's page can show it, like any project file.
//   · Open — the in-app viewer (every sheet, zoom, Download), read through the office's session.
//   · Ask the plan — say what you need (windows, doors, lumber…) and get the list with sizes and quantities, read
//     off the sheets, to put on the to-buy list (./plan-ask-sheet).
//   · Send to subs — the Subcontractors card's request sheet, opened with the plan ticked.
//
// Writes are estimators' and managers' (actions/projectPlans, actions/projectClient); everyone else reads.

import { useRef, useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { addProjectPlan, loadProjectPlans, removeProjectPlan } from "@/actions/projectPlans";
import { setProjectFileVisible } from "@/actions/projectClient";
import { DocViewer, type ViewerDoc } from "@/components/v3/docs/doc-viewer";
import type { PdStage } from "@/components/v3/project-detail-blueprint/project-detail-data";
import { closeSet } from "@/lib/projectPlans/askClient";
import { PlanUploadError, uploadProjectPlan } from "@/lib/projectPlans/client";
import type { PlanRow } from "@/lib/projectPlans/server";
import { PLAN_ACCEPT, PLAN_MAX_COUNT, PLAN_SEND_EVENT, planHref, planRefusal, planSize, planTag, type PlanSendDetail } from "@/lib/projectPlans/shared";
import h from "./project-hub.module.css";
import { PlanAskSheet } from "./plan-ask-sheet";
import s from "./project-plans.module.css";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

type Up = { key: string; name: string; pct: number; error: string | null };

/** `send`: "ok" — the page has the Subcontractors card and stages to ask for; "no-stages" — it has the card but no
 *  stage yet (a quote is asked for a stage's work); "none" — no Subcontractors card on this page. */
export function ProjectPlansCard({ projectId, plans, stages, canManage, send }: { projectId: string; plans: PlanRow[]; stages: PdStage[]; canManage: boolean; send: "ok" | "no-stages" | "none" }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // The page's read is the truth; an upload's answer is shown at once, before the refresh brings the same rows.
  const [seen, setSeen] = useState(plans);
  const [rows, setRows] = useState(plans);
  if (seen !== plans) {
    setSeen(plans);
    setRows(plans);
  }
  const [ups, setUps] = useState<Up[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ViewerDoc | null>(null);
  const [asking, setAsking] = useState<PlanRow | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const upNo = useRef(0);

  const shown = rows.filter((p) => p.clientVisible).length;
  const uploading = ups.some((u) => !u.error);

  async function take(files: File[]) {
    if (!files.length || !canManage) return;
    setErr(null);
    setNote(null);
    let room = PLAN_MAX_COUNT - rows.length;
    let added = 0;
    for (const f of files) {
      const key = `up${++upNo.current}`;
      const no = room <= 0 ? `This project already keeps ${PLAN_MAX_COUNT} plans — remove an old one first.` : planRefusal(f.name, f.type, f.size);
      if (no) {
        setUps((cur) => [...cur, { key, name: f.name, pct: 0, error: no }]);
        continue;
      }
      room -= 1;
      setUps((cur) => [...cur, { key, name: f.name, pct: 1, error: null }]);
      try {
        const up = await uploadProjectPlan(projectId, f, (pct) => setUps((cur) => cur.map((u) => (u.key === key ? { ...u, pct } : u))));
        const r = await addProjectPlan({ projectId, name: up.name, url: up.url, contentType: up.contentType, bytes: up.bytes });
        if (!r.ok) throw new PlanUploadError(r.error);
        setRows(r.plans);
        setUps((cur) => cur.filter((u) => u.key !== key));
        added += 1;
      } catch (e) {
        room += 1;
        const words = e instanceof PlanUploadError || e instanceof Error ? e.message : "The upload failed.";
        setUps((cur) => cur.map((u) => (u.key === key ? { ...u, error: words } : u)));
      }
    }
    if (added) {
      setNote(`${added === 1 ? "The plan is" : `${added} plans are`} on the project. Open it any time, ask it what you need to buy, or send it to your subs.`);
      startTransition(() => router.refresh());
    }
  }

  async function run(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setErr(null);
    setNote(null);
    try {
      const words = await fn();
      if (typeof words === "string") setNote(words);
      setRows(await loadProjectPlans(projectId));
      startTransition(() => router.refresh());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  function sendToSubs(list: PlanRow[]) {
    setErr(null);
    if (send !== "ok") return setNote("Add the project's stages first — a quote is asked for a stage's work. Then the plan goes with the request.");
    setNote(null);
    window.dispatchEvent(new CustomEvent<PlanSendDetail>(PLAN_SEND_EVENT, { detail: { projectId, files: list.map((p) => ({ id: p.id, name: p.name })) } }));
  }

  const open = (p: PlanRow) => setViewing({ id: p.id, name: p.name, href: planHref(p.id), contentType: p.contentType, downloadHref: planHref(p.id, true), meta: [planTag(p.contentType), planSize(p.bytes), day(p.at)].filter(Boolean).join(" · ") });

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropProps = canManage
    ? {
        onDragOver: (e: DragEvent<HTMLElement>) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setOver(true);
        },
        onDragLeave: (e: DragEvent<HTMLElement>) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        },
        onDrop: (e: DragEvent<HTMLElement>) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setOver(false);
          void take(Array.from(e.dataTransfer.files));
        },
      }
    : {};

  return (
    <div className={h.w}>
      <section className={`${h.card} ${s.plans}`} aria-label="Building plans" data-project-plans data-plans-count={rows.length} {...dropProps}>
        <div className={h.head}>
          <h3 className={h.title}>Building plans</h3>
          <span className={h.headSub}>
            {rows.length ? (
              <>
                <b>{rows.length}</b> plan{rows.length === 1 ? "" : "s"} · {shown ? `${shown} the client sees` : "office and crew only"}
              </>
            ) : (
              "Upload the plan set once — open it any time, send it to your subs, take what you need to buy off it"
            )}
          </span>
          {canManage ? (
            <div className={h.acts}>
              {rows.length > 1 && send !== "none" ? (
                <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => sendToSubs(rows)} data-plans-send-all>
                  Send all to subs
                </button>
              ) : null}
              <button type="button" className={h.btnPrimary} disabled={uploading} onClick={() => fileRef.current?.click()} data-plans-upload>
                {uploading ? "Uploading…" : "Upload a plan"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={PLAN_ACCEPT}
                multiple
                style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void take(list);
                }}
                data-plans-file
              />
            </div>
          ) : null}
        </div>

        {note ? (
          <div className={h.note} role="status" data-plans-note>
            {note}
          </div>
        ) : null}
        {err ? (
          <div className={h.err} role="alert" data-plans-err>
            {err}
          </div>
        ) : null}

        {canManage && (over || (!rows.length && !ups.length)) ? (
          <div className={`${s.drop} ${over ? s.dropOn : ""}`} data-plans-drop>
            <span className={s.dropIcon} aria-hidden="true">
              PDF
            </span>
            <span className={s.dropWords}>
              <b>{over ? "Drop it — it goes on this project" : "Drop the plan set here"}</b>
              <span className={s.dropSub}>A PDF, or pictures of the sheets (JPG, PNG) — up to 100 MB each. Or press Upload a plan.</span>
            </span>
          </div>
        ) : null}
        {!canManage && !rows.length ? <div className={h.empty} style={{ marginTop: 12 }}>No plans on this project yet — the office uploads them.</div> : null}

        {rows.length || ups.length ? (
          <div className={s.list} data-plans-list>
            {ups.map((u) => (
              <div key={u.key} className={s.up} data-plans-uploading={u.error ? "failed" : "on"}>
                <span className={s.upName}>{u.name}</span>
                {u.error ? (
                  <button type="button" className={s.x} aria-label={`Clear ${u.name}`} onClick={() => setUps((cur) => cur.filter((x) => x.key !== u.key))}>
                    ×
                  </button>
                ) : (
                  <span className={s.upPct}>{u.pct >= 99 ? "Saving…" : `${u.pct}%`}</span>
                )}
                {u.error ? (
                  <span className={s.upBad} role="alert">
                    {u.error}
                  </span>
                ) : (
                  <span className={s.upBar} aria-hidden="true">
                    <i style={{ width: `${u.pct}%` }} />
                  </span>
                )}
              </div>
            ))}
            {rows.map((p) => (
              <div key={p.id} className={s.plan} data-project-plan={p.id} data-plan-visible={p.clientVisible ? "1" : "0"}>
                <button type="button" className={s.kind} aria-label={`Open ${p.name}`} onClick={() => open(p)}>
                  {planTag(p.contentType)}
                </button>
                <button type="button" className={s.planName} onClick={() => open(p)} data-plan-open>
                  {p.name}
                </button>
                <span className={s.planMeta}>{[planSize(p.bytes), `added ${day(p.at)}`, p.by].filter(Boolean).join(" · ")}</span>
                <span className={s.planSide}>
                  {canManage ? (
                    <button
                      type="button"
                      className={`${s.seen} ${p.clientVisible ? s.seenOn : ""}`}
                      disabled={busy !== null}
                      title={p.clientVisible ? "On the client's page — press to hide it" : "Not on the client's page — press to show it there"}
                      onClick={() => void run(`vis:${p.id}`, async () => { await setProjectFileVisible(p.id, !p.clientVisible); })}
                      data-plan-toggle
                    >
                      {p.clientVisible ? "client sees it" : "office only"}
                    </button>
                  ) : (
                    <span className={`${s.seen} ${p.clientVisible ? s.seenOn : ""}`}>{p.clientVisible ? "client sees it" : "office only"}</span>
                  )}
                  {canManage ? (
                    <button type="button" className={s.x} aria-label={`Remove ${p.name}`} disabled={busy !== null} onClick={() => setRemoving(removing === p.id ? null : p.id)} data-plan-remove>
                      ×
                    </button>
                  ) : null}
                </span>
                {removing === p.id ? (
                  <div className={s.planActs} data-plan-remove-ask>
                    <span style={{ alignSelf: "center", fontSize: 13 }}>Remove this plan from the project? Requests already sent keep working without it.</span>
                    <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => { setRemoving(null); void run(`del:${p.id}`, async () => { await removeProjectPlan(p.id); closeSet(p.id); return `"${p.name}" is off the project.`; }); }} data-plan-remove-yes>
                      Yes, remove
                    </button>
                    <button type="button" className={h.btnSm} onClick={() => setRemoving(null)}>
                      Keep it
                    </button>
                  </div>
                ) : (
                  <div className={s.planActs}>
                    <button type="button" className={h.btnPrimary} onClick={() => { setNote(null); setErr(null); setAsking(p); }} data-plan-ask-open>
                      Ask the plan
                    </button>
                    <button type="button" className={h.btnSm} onClick={() => open(p)} data-plan-view>
                      Open
                    </button>
                    {canManage && send !== "none" ? (
                      <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => sendToSubs([p])} data-plan-send>
                        Send to subs
                      </button>
                    ) : null}
                    <a className={h.btnSm} href={planHref(p.id, true)} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} data-plan-download>
                      Download
                    </a>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </section>
      <DocViewer doc={viewing} onClose={() => setViewing(null)} />
      <PlanAskSheet plan={asking} stages={stages} canManage={canManage} onClose={() => setAsking(null)} />
    </div>
  );
}
