"use client";
// THE REQUEST SHEET (2026-11-08, the subcontractors plan, part 1): one BlueprintSheet, used by the project page's
// Subcontractors card and by the Subcontractors section — the stage (the scope prefilled from it and its tasks), the
// contractors of its trade first (a new one added in place), the deadline, and under "More details" the words the
// prompt asks for: a title, a description, materials, labor, the dates, instructions, and the files attached — the
// project's Files ticked, and drawings uploaded here (lib/subDocs/client → actions keepRequestDrawing). Send writes
// one request and one link per contractor (actions/projectSubs askProjectQuotes).
//
// 2026-11-18 (owner, with a screenshot of this sheet: "it's not really understandable, and it's too small. Make it
// clear and understandable. How everything is work"): the sheet is wider and set in larger type; it opens with HOW
// IT WORKS in three lines; the form is four numbered questions (what work, who, what they read, by when); each sub
// says how the request reaches them ("no email — you text them the link"); an empty list offers "Find subs near
// the job"; the dates are date pickers; Send says how many it goes to.

import { useEffect, useMemo, useRef, useState } from "react";
import { addProjectContractor, askProjectQuotes, findContractorEmail, keepRequestDrawing } from "@/actions/projectSubs";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import type { PdStage, PdSubs } from "@/components/v3/project-detail-blueprint/project-detail-data";
import { replyByDefault, scopeFor, tradeForStage } from "@/lib/projectSubs/shared";
import { DOC_ACCEPT, docSize } from "@/lib/subDocs/shared";
import { DocUploadError, uploadSubDocument } from "@/lib/subDocs/client";
import { FILE_KIND_LABEL } from "@/lib/projectClient/shared";
import { TRADE_TYPES } from "@/lib/tradeTypes";
import { reachWords } from "@/lib/projectSubs/flow";
import s from "./project-hub.module.css";
import r from "./request-sheet.module.css";

type ContractorRow = PdSubs["contractors"][number];
const todayIso = () => new Date().toISOString().slice(0, 10);

export type RequestDraft = {
  stageId: string;
  picked: Set<string>;
  scope: string;
  dueBy: string;
  more: boolean;
  title: string;
  description: string;
  materials: string;
  labor: string;
  startsAt: string;
  endsAt: string;
  instructions: string;
  /** The kind of work, when the project has no stage for it (2026-11-18: a quote can be asked before the stages are
   *  laid out — the trade stands in for the stage). */
  trade: string;
  fileIds: Set<string>;
  drawings: Array<{ id: string; name: string; bytes: number | null }>;
  adding: { name: string; trade: string; phone: string; email: string } | null;
};

/** The project's building plans among its files (2026-11-18): a sub prices the work off them, so a new request
 *  starts with them ticked — in plain sight, above "More details" — and the office unticks what should stay home. */
export const planFilesOf = (files: PdSubs["files"]): PdSubs["files"] => files.filter((f) => f.kind === FILE_KIND_LABEL.PLAN);

/** `fileIds`: the project files ticked from the start — the plans, or the ones the Plans card sent. */
export function newRequestDraft(stages: PdStage[], stageId: string, fileIds: Iterable<string> = []): RequestDraft {
  const st = stages.find((x) => x.id === stageId) ?? stages[0];
  return {
    stageId: st?.id ?? "",
    picked: new Set(),
    scope: st ? scopeFor(st.name, st.tasks.map((t) => t.title)) : "",
    dueBy: replyByDefault(todayIso()),
    more: false,
    title: st?.name ?? "",
    description: "",
    materials: "",
    labor: "",
    startsAt: "",
    endsAt: "",
    instructions: "",
    trade: "",
    fileIds: new Set(fileIds),
    drawings: [],
    adding: null,
  };
}

/** What a sub reads when the work is named by its trade and no stage carries the tasks. */
export const scopeForTrade = (trade: string, plans: boolean) => `${trade} — labor and materials${plans ? ", as shown on the attached plans" : ""}.\n- Please list what is included and what is not.`;

/** A request for these subs (2026-11-18: the ones found and ticked, or one picked on the company's list): the stage
 *  whose work is their trade, or — with no stage for it — the trade itself as the work. */
export function requestDraftFor(stages: PdStage[], trade: string | null, contractorIds: Iterable<string>, fileIds: Iterable<string> = []): RequestDraft {
  const st = stages.find((x) => trade && tradeForStage(x.name) === trade) ?? null;
  const files = [...fileIds];
  const base = newRequestDraft(stages, st?.id ?? "", files);
  if (st || !trade) return { ...base, stageId: st?.id ?? base.stageId, picked: new Set(contractorIds) };
  return { ...base, stageId: "", trade, title: trade, scope: scopeForTrade(trade, files.length > 0), picked: new Set(contractorIds) };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function RequestSheet({ projectId, draft, setDraft, stages, contractors, setContractors, files, onSent, onClose, onFind }: {
  projectId: string;
  draft: RequestDraft | null;
  setDraft: (fn: (cur: RequestDraft | null) => RequestDraft | null) => void;
  stages: PdStage[];
  contractors: ContractorRow[];
  setContractors: (fn: (cur: ContractorRow[]) => ContractorRow[]) => void;
  files: PdSubs["files"];
  onSent: (words: string) => void;
  onClose: () => void;
  /** "Find subs near the job" inside the sheet (2026-11-18): the caller closes this sheet and opens the finder for
   *  the work's trade; the ones ticked there come back as a new request. */
  onFind?: (trade: string | null) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // A TICKED SUB WITH NO EMAIL (2026-11-18 — owner: "there is no emails … add it"): their website is read for it
  // (and the web searched) the moment they are ticked, once each; a found address is kept on their card and the
  // request then reaches them by email.
  const triedEmail = useRef<Set<string>>(new Set());
  const [looking, setLooking] = useState<Set<string>>(new Set());
  // The parent hands a new setter on every render: kept in a ref, so a re-render never cancels a lookup half-way
  // (that left "looking for their email…" on the row for good).
  const putContractors = useRef(setContractors);
  useEffect(() => {
    putContractors.current = setContractors;
  }, [setContractors]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pickedKey = draft ? [...draft.picked].sort().join(",") : "";
  useEffect(() => {
    const ids = pickedKey ? pickedKey.split(",") : [];
    const need = contractors.filter((c) => ids.includes(c.id) && !c.email?.trim() && !triedEmail.current.has(c.id));
    if (!need.length) return;
    for (const c of need) triedEmail.current.add(c.id);
    void (async () => {
      for (const c of need) {
        if (!mounted.current) return;
        setLooking((cur) => new Set(cur).add(c.id));
        try {
          const r = await findContractorEmail(c.id);
          if (mounted.current && r.ok && r.found) putContractors.current((cur) => cur.map((x) => (x.id === r.row.id ? r.row : x)));
        } catch {
          /* they stay "no email" */
        } finally {
          if (mounted.current)
            setLooking((cur) => {
              const next = new Set(cur);
              next.delete(c.id);
              return next;
            });
        }
      }
    })();
  }, [pickedKey, contractors]);

  const stage = draft ? stages.find((x) => x.id === draft.stageId) ?? null : null;
  const trade = stage ? tradeForStage(stage.name) : draft?.trade || null;
  const ordered = useMemo(() => {
    const mine = contractors.filter((c) => trade && (c.trade === trade || c.trades.includes(trade)));
    const rest = contractors.filter((c) => !mine.includes(c));
    return [...mine, ...rest];
  }, [contractors, trade]);

  function pickStage(stageId: string) {
    setDraft((cur) => {
      if (!cur) return cur;
      const st = stages.find((x) => x.id === stageId);
      return { ...cur, stageId, trade: "", title: st?.name ?? cur.title, scope: st ? scopeFor(st.name, st.tasks.map((t) => t.title)) : cur.scope, picked: new Set() };
    });
  }

  async function addNew() {
    if (!draft?.adding?.name.trim()) return;
    const a = draft.adding;
    setBusy("add");
    setNote(null);
    try {
      const made = await addProjectContractor({ name: a.name, trade: a.trade || null, phone: a.phone || null, email: a.email || null });
      setContractors((cur) => [...cur, made]);
      setDraft((cur) => (cur ? { ...cur, adding: null, picked: new Set([...cur.picked, made.id]) } : cur));
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  async function addDrawing(file: File) {
    setBusy("drawing");
    setNote(null);
    setPct(1);
    try {
      const up = await uploadSubDocument({ kind: "office", projectId }, file, setPct);
      const doc = await keepRequestDrawing({ projectId, file: { url: up.url, name: up.name, contentType: up.contentType, bytes: up.bytes } });
      setDraft((cur) => (cur ? { ...cur, drawings: [...cur.drawings, { id: doc.id, name: doc.name, bytes: doc.bytes }] } : cur));
    } catch (err) {
      setNote(err instanceof DocUploadError || err instanceof Error ? err.message : "The upload failed.");
    } finally {
      setBusy(null);
      setPct(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function send() {
    if (!draft) return;
    const ids = [...draft.picked];
    if (!ids.length) return setNote("Pick at least one contractor.");
    if (!draft.scope.trim()) return setNote("Say what the work is.");
    setBusy("send");
    setNote(null);
    try {
      const r = await askProjectQuotes({
        projectId,
        stageId: draft.stageId || null,
        contractorIds: ids,
        scope: draft.scope,
        dueBy: DAY.test(draft.dueBy) ? draft.dueBy : null,
        title: draft.title.trim() || null,
        trade,
        description: draft.description.trim() || null,
        materials: draft.materials.trim() || null,
        labor: draft.labor.trim() || null,
        startsAt: DAY.test(draft.startsAt) ? draft.startsAt : null,
        endsAt: DAY.test(draft.endsAt) ? draft.endsAt : null,
        instructions: draft.instructions.trim() || null,
        fileIds: [...draft.fileIds],
        documentIds: draft.drawings.map((d) => d.id),
      });
      const reached = (a: (typeof r.asked)[number]) => a.text === "sent" || a.email === "sent";
      const how = (a: (typeof r.asked)[number]) => (a.text === "sent" && a.email === "sent" ? "text and email sent" : a.text === "sent" ? "text sent" : a.email === "sent" ? "email sent" : a.text === "failed" || a.email === "failed" ? "the send failed" : "not sent — no email on file");
      const missed = r.asked.filter((a) => !reached(a));
      onSent(
        `RFQ-${r.requestNumber}: ${r.asked.map((a) => `${a.contractor} (${how(a)})`).join(", ")}.${missed.length ? ` ${missed.length === 1 ? `${missed[0].contractor} still needs the link` : `${missed.length} of them still need the link`} — press "Text from my phone" or "Copy link" on ${missed.length === 1 ? "their" : "each"} row below.` : " You get a text and an email when a price comes in."}`,
      );
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  const set = <K extends keyof RequestDraft>(k: K, v: RequestDraft[K]) => setDraft((cur) => (cur ? { ...cur, [k]: v } : cur));
  const plans = planFilesOf(files);
  const otherFiles = files.filter((f) => !plans.includes(f));
  const fileTick = (f: PdSubs["files"][number], plan: boolean) => (
    <label key={f.id} className={s.check} {...(plan ? { "data-subs-ask-plan": f.id } : { "data-subs-ask-file": "" })}>
      <input
        type="checkbox"
        checked={draft?.fileIds.has(f.id) ?? false}
        onChange={(e) =>
          setDraft((cur) => {
            if (!cur) return cur;
            const next = new Set(cur.fileIds);
            if (e.target.checked) next.add(f.id);
            else next.delete(f.id);
            return { ...cur, fileIds: next };
          })
        }
      />
      <span>{plan ? f.name : `${f.name} · ${f.kind}`}</span>
    </label>
  );

  const pickedCount = draft?.picked.size ?? 0;
  const toggle = (id: string, on: boolean) =>
    setDraft((cur) => {
      if (!cur) return cur;
      const next = new Set(cur.picked);
      if (on) next.add(id);
      else next.delete(id);
      return { ...cur, picked: next };
    });

  return (
    <BlueprintSheet
      open={draft !== null}
      onClose={() => busy === null && onClose()}
      title="Ask subs for a price"
      description="Pick the work and who to ask. Each sub gets their own link — no sign-in on their side."
      width="min(780px, 100%)"
      footer={
        draft ? (
          <>
            <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null || !pickedCount || !draft.scope.trim()} onClick={() => void send()} data-subs-ask-send>
              {busy === "send" ? "Sending…" : !pickedCount ? "Tick who to ask first" : !draft.scope.trim() ? "Pick the work first" : `Send to ${pickedCount} sub${pickedCount === 1 ? "" : "s"}`}
            </button>
          </>
        ) : undefined
      }
    >
      {draft ? (
        <div className={r.sheet} data-subs-ask-sheet>
          {/* HOW IT WORKS — said once, in three lines, before anything is asked of the person. */}
          <ol className={r.how} data-subs-ask-how>
            <li>
              <span className={r.howNo}>1</span>
              <span>
                <b>You send.</b> Each sub gets an email with their own link — and a text, if they have agreed to texts.
              </span>
            </li>
            <li>
              <span className={r.howNo}>2</span>
              <span>
                <b>They answer.</b> They read the scope, open the plans, type their price and attach their estimate.
              </span>
            </li>
            <li>
              <span className={r.howNo}>3</span>
              <span>
                <b>You hear.</b> A text and an email to you, and the price lands on this project with the lowest marked.
              </span>
            </li>
          </ol>

          <section className={r.part}>
            <h4 className={r.partHead}>
              <span className={r.partNo}>1</span>What work is it?
            </h4>
            <select
              className={r.input}
              value={draft.stageId ? `stage:${draft.stageId}` : draft.trade ? `trade:${draft.trade}` : ""}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith("stage:")) return pickStage(v.slice(6));
                const t = v.startsWith("trade:") ? v.slice(6) : "";
                setDraft((cur) => (cur ? { ...cur, stageId: "", trade: t, title: t || cur.title, scope: t ? scopeForTrade(t, cur.fileIds.size > 0) : cur.scope } : cur));
              }}
              aria-label="The work"
              data-subs-ask-stage
            >
              {!draft.stageId && !draft.trade ? <option value="">Pick the work…</option> : null}
              {stages.length ? (
                <optgroup label="The project's stages">
                  {stages.map((st) => (
                    <option key={st.id} value={`stage:${st.id}`}>
                      {st.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label={stages.length ? "Or a trade, with no stage" : "The kind of work"}>
                {TRADE_TYPES.filter((t) => t !== "Other").map((t) => (
                  <option key={t} value={`trade:${t}`}>
                    {t}
                  </option>
                ))}
              </optgroup>
            </select>
          </section>

          <section className={r.part}>
            <h4 className={r.partHead}>
              <span className={r.partNo}>2</span>Who do you ask?
              {trade && ordered.length ? <span className={r.partSub}>{trade} subs first</span> : null}
            </h4>
            {ordered.length ? (
              <div className={r.people}>
                {ordered.map((c) => {
                  const reach = reachWords(c);
                  return (
                    <label key={c.id} className={`${r.person} ${draft.picked.has(c.id) ? r.personOn : ""}`} data-subs-ask-contractor>
                      <input type="checkbox" checked={draft.picked.has(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
                      <span className={r.personMain}>
                        <span className={r.personName}>
                          {c.name}
                          {c.company ? <span className={r.personSub}> · {c.company}</span> : null}
                        </span>
                        <span className={r.personSub}>{[c.trade, c.email, c.phone].filter(Boolean).join(" · ") || "no trade, phone or email yet"}</span>
                      </span>
                      {looking.has(c.id) ? (
                        <span className={`${r.reach} ${r.reachWait}`} data-subs-ask-reach="looking">
                          looking for their email…
                        </span>
                      ) : (
                        <span className={`${r.reach} ${reach === "email" || reach === "email and phone" ? r.reachOk : reach === "phone only" ? r.reachWait : r.reachBad}`} data-subs-ask-reach={reach === "email" || reach === "email and phone" ? "email" : "none"}>
                          {reach === "phone only" ? "no email found — you text them the link" : reach === "no phone or email" ? "no way to reach them yet" : `gets it by ${reach === "email and phone" ? "email" : reach}`}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className={r.none} data-subs-ask-nobody>
                Nobody on your list yet. Find licensed subs near the job, or add one you already know.
              </p>
            )}
            {draft.adding ? (
              <div className={r.adding} data-subs-new-contractor>
                <input className={r.input} placeholder="Name" value={draft.adding.name} onChange={(e) => setDraft((cur) => (cur && cur.adding ? { ...cur, adding: { ...cur.adding, name: e.target.value } } : cur))} aria-label="Contractor name" data-subs-new-name />
                <select className={r.input} value={draft.adding.trade} onChange={(e) => setDraft((cur) => (cur && cur.adding ? { ...cur, adding: { ...cur.adding, trade: e.target.value } } : cur))} aria-label="Trade">
                  <option value="">Trade</option>
                  {TRADE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input className={r.input} placeholder="Phone" inputMode="tel" value={draft.adding.phone} onChange={(e) => setDraft((cur) => (cur && cur.adding ? { ...cur, adding: { ...cur.adding, phone: e.target.value } } : cur))} aria-label="Phone" data-subs-new-phone />
                <input className={r.input} placeholder="Email" inputMode="email" value={draft.adding.email} onChange={(e) => setDraft((cur) => (cur && cur.adding ? { ...cur, adding: { ...cur.adding, email: e.target.value } } : cur))} aria-label="Email" data-subs-new-email />
                <div className={r.row}>
                  <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null || !draft.adding.name.trim()} onClick={() => void addNew()} data-subs-new-save>
                    Add and tick
                  </button>
                  <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => set("adding", null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className={r.row}>
                {onFind ? (
                  <button type="button" className={`bps-btn ${ordered.length ? "bps-btn--ghost" : "bps-btn--primary"}`} disabled={busy !== null} onClick={() => onFind(trade)} data-subs-ask-find>
                    Find subs near the job
                  </button>
                ) : null}
                <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => set("adding", { name: "", trade: trade ?? "", phone: "", email: "" })} data-subs-new>
                  + Add one by hand
                </button>
              </div>
            )}
          </section>

          <section className={r.part}>
            <h4 className={r.partHead}>
              <span className={r.partNo}>3</span>What they will read
              <span className={r.partSub}>change any word</span>
            </h4>
            <textarea className={r.input} rows={6} maxLength={2000} value={draft.scope} onChange={(e) => set("scope", e.target.value)} aria-label="The scope they read" data-subs-ask-scope />
            {plans.length ? (
              <div className={r.plans} data-subs-ask-plans>
                <span className={r.lab}>Building plans they get</span>
                <div className={s.checks}>{plans.map((f) => fileTick(f, true))}</div>
              </div>
            ) : (
              <p className={r.hint} data-subs-ask-noplans>
                No building plans on this project yet — upload them on the Building plans card and they go with every request.
              </p>
            )}
          </section>

          <section className={r.part}>
            <h4 className={r.partHead}>
              <span className={r.partNo}>4</span>When do you need the price?
            </h4>
            <input className={r.input} style={{ maxWidth: 220 }} type="date" value={draft.dueBy} onChange={(e) => set("dueBy", e.target.value)} aria-label="Reply by" data-subs-ask-due />
          </section>

          <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => set("more", !draft.more)} data-subs-ask-more>
            {draft.more ? "Fewer details" : "More details and other files (optional)"}
          </button>
          {draft.more ? (
            <div className={s.form}>
              <label className={s.field}>
                <span className={r.lab}>Title</span>
                <input className={r.input} value={draft.title} maxLength={120} onChange={(e) => set("title", e.target.value)} data-subs-ask-title />
              </label>
              <label className={s.field}>
                <span className={r.lab}>Description</span>
                <textarea className={r.input} rows={4} maxLength={4000} value={draft.description} onChange={(e) => set("description", e.target.value)} placeholder="What the work is in your own words — the rooms, the finish, what is in and what is out." data-subs-ask-description />
              </label>
              <label className={s.field}>
                <span className={r.lab}>Materials</span>
                <textarea className={r.input} rows={2} maxLength={2000} value={draft.materials} onChange={(e) => set("materials", e.target.value)} placeholder="Who supplies what; the brands or grades asked for." data-subs-ask-materials />
              </label>
              <label className={s.field}>
                <span className={r.lab}>Labor</span>
                <textarea className={r.input} rows={2} maxLength={2000} value={draft.labor} onChange={(e) => set("labor", e.target.value)} placeholder="Crew size, hours on site, what the office's crew does." data-subs-ask-labor />
              </label>
              <div style={{ gridTemplateColumns: "1fr 1fr", display: "grid", gap: 10 }}>
                <label className={s.field}>
                  <span className={r.lab}>Starts about</span>
                  <input className={r.input} type="date" value={draft.startsAt} onChange={(e) => set("startsAt", e.target.value)} data-subs-ask-starts />
                </label>
                <label className={s.field}>
                  <span className={r.lab}>Done by</span>
                  <input className={r.input} type="date" value={draft.endsAt} onChange={(e) => set("endsAt", e.target.value)} data-subs-ask-ends />
                </label>
              </div>
              <label className={s.field}>
                <span className={r.lab}>Instructions</span>
                <textarea className={r.input} rows={2} maxLength={2000} value={draft.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="How to quote: lump sum or by unit, exclusions to list, a site visit day." data-subs-ask-instructions />
              </label>
              <div className={s.field}>
                <span className={r.lab}>Other files they get</span>
                {otherFiles.length ? (
                  <div className={s.checks}>{otherFiles.map((f) => fileTick(f, false))}</div>
                ) : (
                  <p className={r.hint}>{plans.length ? "No other files on the project — the building plans are ticked above." : "No files on the project yet — the Building plans card and the Client's page card keep them."}</p>
                )}
                {draft.drawings.map((d) => (
                  <div key={d.id} className={s.check} data-subs-ask-drawing>
                    <span>
                      {d.name}
                      {d.bytes ? ` · ${docSize(d.bytes)}` : ""} · drawing
                    </span>
                  </div>
                ))}
                <input ref={fileRef} type="file" accept={DOC_ACCEPT} style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && void addDrawing(e.target.files[0])} data-subs-ask-upload />
                <button type="button" className="bps-btn bps-btn--ghost" style={{ marginTop: 8 }} disabled={busy !== null} onClick={() => fileRef.current?.click()} data-subs-ask-upload-btn>
                  {busy === "drawing" ? `Uploading… ${pct ?? 0}%` : "+ Upload a drawing or photo"}
                </button>
              </div>
            </div>
          ) : null}
          {note ? (
            <p className="bps-err" role="alert">
              {note}
            </p>
          ) : null}
        </div>
      ) : null}
    </BlueprintSheet>
  );
}
