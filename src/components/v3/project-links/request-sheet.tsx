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
//
// THE SMART ASK (2026-11-19 — owner: "if the remodeler or a home builder has a plan, then I click the check mark, and
// it sends with the plan … make smart messaging like pre-filled, and use the contractor's company who they are and
// what they need, the quote, and also text and email should have an option … So make it smart"):
//   · the building plans are one tick, "Send the building plans with it" — and a project with none uploads them here
//     (they land on the Building plans card too, lib/projectPlans);
//   · "The message they get" is written for the person (lib/projectSubs/askWords): who the company is and where, what
//     the job is and where, the trade it needs ("a roofer"), when it starts, the plans, the reply-by day, their name and
//     phone under it — each sub's own greeting on top. The text is the short form, ending with each sub's own link.
//     Any word can change; what the person typed stays when they change the work, and "Write it again" starts over;
//   · Email and Text are two ticks. A text leaves the company's number only for a sub who said yes to texts (lib/sms):
//     each ticked sub's line says how it reaches them, and "they told me it's OK to text them" is recorded right
//     there (actions/projectMessage setSubTexts, the message window's own yes).

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addProjectContractor, askProjectQuotes, findContractorEmail, keepRequestDrawing, requestAskContext } from "@/actions/projectSubs";
import { setSubTexts, subChannels } from "@/actions/projectMessage";
import { addProjectPlan } from "@/actions/projectPlans";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import type { PdStage, PdSubs } from "@/components/v3/project-detail-blueprint/project-detail-data";
import { replyByDefault, scopeFor, tradeForStage } from "@/lib/projectSubs/shared";
import { askLetter, askTextBody, greetingFor, TEXT_BODY_ROOM, type AskFrom, type AskJob, type AskWork } from "@/lib/projectSubs/askWords";
import { DOC_ACCEPT, docSize } from "@/lib/subDocs/shared";
import { DocUploadError, uploadSubDocument } from "@/lib/subDocs/client";
import { PLAN_ACCEPT, planRefusal } from "@/lib/projectPlans/shared";
import { PlanUploadError, uploadProjectPlan } from "@/lib/projectPlans/client";
import { FILE_KIND_LABEL } from "@/lib/projectClient/shared";
import { TRADE_TYPES } from "@/lib/tradeTypes";
import { reachWords } from "@/lib/projectSubs/flow";
import { textBlock, type TextState } from "@/lib/projectMessage/shared";
import s from "./project-hub.module.css";
import r from "./request-sheet.module.css";

type ContractorRow = PdSubs["contractors"][number];
type FileRow = PdSubs["files"][number];
const todayIso = () => new Date().toISOString().slice(0, 10);
/** A stage's day when it is still ahead — the letter says when the work starts; a day gone by says nothing. */
const ahead = (iso: string | null | undefined) => (iso && iso.slice(0, 10) >= todayIso() ? iso.slice(0, 10) : "");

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
  /** The smart ask (2026-11-19): the letter and the text as they stand, and whether the person changed them (then a
   *  new work or day leaves them as they are). */
  letter: string;
  letterMine: boolean;
  textBody: string;
  textMine: boolean;
  /** How it goes out. */
  byEmail: boolean;
  byText: boolean;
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
    startsAt: ahead(st?.startsAt),
    endsAt: "",
    instructions: "",
    trade: "",
    fileIds: new Set(fileIds),
    drawings: [],
    adding: null,
    letter: "",
    letterMine: false,
    textBody: "",
    textMine: false,
    byEmail: true,
    byText: true,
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
  return { ...base, stageId: "", trade, title: trade, scope: scopeForTrade(trade, files.length > 0), startsAt: "", picked: new Set(contractorIds) };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** How one ticked sub gets it, from the two ticks, their email and their texts' state. `yes`: the line offers to record
 *  that they agreed to texts. */
function reachOf(c: ContractorRow, d: RequestDraft, text: TextState | undefined): { words: string; tone: "ok" | "wait" | "bad"; goes: "email" | "text" | "none"; yes: boolean } {
  const hasEmail = Boolean(c.email?.trim());
  const emailGo = d.byEmail && hasEmail;
  const textGo = d.byText && text === "ok";
  const yes = d.byText && text === "no-consent";
  if (emailGo && textGo) return { words: "gets it by email and text", tone: "ok", goes: "email", yes };
  if (emailGo) return { words: yes ? "gets it by email · no yes to texts yet" : "gets it by email", tone: "ok", goes: "email", yes };
  if (textGo) return { words: "gets it by text", tone: "ok", goes: "text", yes };
  const reach = reachWords(c);
  if (hasEmail && !d.byEmail) return { words: yes ? "Email is off, and no yes to texts yet" : "Email is off — nothing goes to them", tone: "bad", goes: "none", yes };
  if (reach === "phone only") return { words: "no email found — you text them the link", tone: "wait", goes: "none", yes };
  return { words: "no way to reach them yet", tone: "bad", goes: "none", yes };
}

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
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const planRef = useRef<HTMLInputElement | null>(null);

  // The parent hands new setters on every render: kept in refs, so a re-render never cancels a lookup half-way
  // (that left "looking for their email…" on the row for good) and the letter's writer does not run on every render.
  const putContractors = useRef(setContractors);
  const putDraft = useRef(setDraft);
  useEffect(() => {
    putContractors.current = setContractors;
    putDraft.current = setDraft;
  }, [setContractors, setDraft]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A TICKED SUB WITH NO EMAIL (2026-11-18 — owner: "there is no emails … add it"): their website is read for it
  // (and the web searched) the moment they are ticked, once each; a found address is kept on their card and the
  // request then reaches them by email.
  const triedEmail = useRef<Set<string>>(new Set());
  const [looking, setLooking] = useState<Set<string>>(new Set());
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

  // TEXTS (2026-11-19): whether the company's number may text each ticked sub with a mobile — asked once each, the
  // moment they are ticked (actions/projectMessage subChannels).
  const triedText = useRef<Set<string>>(new Set());
  const [texts, setTexts] = useState<Record<string, TextState>>({});
  useEffect(() => {
    const ids = pickedKey ? pickedKey.split(",") : [];
    const need = contractors.filter((c) => ids.includes(c.id) && c.phone?.trim() && !triedText.current.has(c.id));
    if (!need.length) return;
    for (const c of need) triedText.current.add(c.id);
    for (const c of need) {
      subChannels(c.id)
        .then((ch) => {
          if (mounted.current && ch) setTexts((cur) => ({ ...cur, [c.id]: ch.text }));
        })
        .catch(() => undefined);
    }
  }, [pickedKey, contractors]);

  // What the letter is written from — the company, the person, the job — asked once, when the sheet first opens.
  const open = draft !== null;
  const [ctx, setCtx] = useState<{ from: AskFrom; job: AskJob } | null>(null);
  const askedCtx = useRef(false);
  useEffect(() => {
    if (!open || askedCtx.current) return;
    askedCtx.current = true;
    requestAskContext(projectId)
      .then((c) => {
        if (mounted.current) setCtx(c);
      })
      .catch(() => undefined);
  }, [open, projectId]);

  // Plans uploaded here, shown before the page's own read brings them back.
  const [newPlans, setNewPlans] = useState<FileRow[]>([]);
  const plans = useMemo(() => {
    const mine = planFilesOf(files);
    return [...mine, ...newPlans.filter((p) => !mine.some((f) => f.id === p.id))];
  }, [files, newPlans]);
  const otherFiles = files.filter((f) => !plans.some((p) => p.id === f.id));

  const stage = draft ? stages.find((x) => x.id === draft.stageId) ?? null : null;
  const trade = stage ? tradeForStage(stage.name) : draft?.trade || null;
  const ordered = useMemo(() => {
    const mine = contractors.filter((c) => trade && (c.trade === trade || c.trades.includes(trade)));
    const rest = contractors.filter((c) => !mine.includes(c));
    return [...mine, ...rest];
  }, [contractors, trade]);

  // THE LETTER AND THE TEXT, written from the work, the day and the files going — again whenever one of those
  // changes, unless the person has made the words their own.
  const plansTicked = draft ? plans.filter((f) => draft.fileIds.has(f.id)).length : 0;
  const filesTicked = draft ? otherFiles.filter((f) => draft.fileIds.has(f.id)).length + draft.drawings.length : 0;
  const stageName = stage?.name ?? null;
  const dueBy = draft?.dueBy ?? null;
  const startsAt = draft?.startsAt ?? null;
  const written = useMemo(() => {
    if (!ctx) return null;
    const work: AskWork = { trade, stage: stageName, startsAt: startsAt && DAY.test(startsAt) ? startsAt : null, dueBy: dueBy && DAY.test(dueBy) ? dueBy : null, plans: plansTicked, files: filesTicked };
    return { letter: askLetter(ctx.from, ctx.job, work), text: askTextBody(ctx.from, ctx.job, work) };
  }, [ctx, trade, stageName, startsAt, dueBy, plansTicked, filesTicked]);
  useEffect(() => {
    if (!written) return;
    putDraft.current((cur) => {
      if (!cur) return cur;
      const letter = cur.letterMine ? cur.letter : written.letter;
      const textBody = cur.textMine ? cur.textBody : written.text;
      return letter === cur.letter && textBody === cur.textBody ? cur : { ...cur, letter, textBody };
    });
  }, [written]);

  function pickStage(stageId: string) {
    setDraft((cur) => {
      if (!cur) return cur;
      const st = stages.find((x) => x.id === stageId);
      // THE TICKS STAY WITH THE TRADE (2026-12-05). Three concrete subs ticked in Find lost their ticks when the work
      // was changed from "Site work" to "Foundation" — both concrete work — and the button went back to "Tick who to
      // ask first". A ticked sub who does the new work's trade keeps the tick; anyone else is unticked as before, so
      // a request never goes to the wrong trade unseen.
      const t = st ? tradeForStage(st.name) : null;
      const keep = t ? [...cur.picked].filter((id) => contractors.some((c) => c.id === id && (c.trade === t || c.trades.includes(t)))) : [];
      return { ...cur, stageId, trade: "", title: st?.name ?? cur.title, scope: st ? scopeFor(st.name, st.tasks.map((t) => t.title)) : cur.scope, startsAt: ahead(st?.startsAt), picked: new Set(keep) };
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

  /** The building plans, uploaded right here (2026-11-19): kept on the project's Building plans like any other, and
   *  ticked for this request. */
  async function addPlans(list: File[]) {
    if (!list.length) return;
    setBusy("plans");
    setNote(null);
    let added = 0;
    try {
      for (const f of list) {
        const no = planRefusal(f.name, f.type, f.size);
        if (no) {
          setNote(no);
          continue;
        }
        setPct(1);
        try {
          const up = await uploadProjectPlan(projectId, f, setPct);
          const res = await addProjectPlan({ projectId, name: up.name, url: up.url, contentType: up.contentType, bytes: up.bytes });
          if (!res.ok) throw new PlanUploadError(res.error);
          const row = res.plans.find((p) => p.id === res.id);
          setNewPlans((cur) => [...cur, { id: res.id, name: row?.name ?? up.name, kind: FILE_KIND_LABEL.PLAN }]);
          setDraft((cur) => (cur ? { ...cur, fileIds: new Set([...cur.fileIds, res.id]) } : cur));
          added += 1;
        } catch (err) {
          setNote(err instanceof PlanUploadError || err instanceof Error ? err.message : "The upload failed.");
        }
      }
    } finally {
      setBusy(null);
      setPct(null);
      if (planRef.current) planRef.current.value = "";
    }
    if (added) startTransition(() => router.refresh());
  }

  /** "They told me it's OK to text them" — kept with the person's name and the day, as in the message window. */
  async function sayYes(c: ContractorRow) {
    setBusy(`yes:${c.id}`);
    setNote(null);
    try {
      const res = await setSubTexts({ contractorId: c.id, yes: true, projectId });
      if (!res.ok) setNote(res.error);
      else if (res.channels) {
        const now = res.channels.text;
        setTexts((cur) => ({ ...cur, [c.id]: now }));
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!draft) return;
    const ids = [...draft.picked];
    if (!ids.length) return setNote("Pick at least one contractor.");
    if (!draft.scope.trim()) return setNote("Say what the work is.");
    if (!draft.byEmail && !draft.byText) return setNote("Tick Email or Text — how it goes out.");
    setBusy("send");
    setNote(null);
    try {
      const res = await askProjectQuotes({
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
        letter: draft.letter.trim() || null,
        textBody: draft.textBody.trim() || null,
        channels: { email: draft.byEmail, text: draft.byText },
      });
      const reached = (a: (typeof res.asked)[number]) => a.text === "sent" || a.email === "sent";
      const how = (a: (typeof res.asked)[number]) =>
        a.text === "sent" && a.email === "sent"
          ? "text and email sent"
          : a.text === "sent"
            ? "text sent"
            : a.email === "sent"
              ? "email sent"
              : a.text === "failed" || a.email === "failed"
                ? "the send failed"
                : !draft.byEmail
                  ? "not sent — no yes to texts yet"
                  : "not sent — no email on file";
      const missed = res.asked.filter((a) => !reached(a));
      onSent(
        `RFQ-${res.requestNumber}: ${res.asked.map((a) => `${a.contractor} (${how(a)})`).join(", ")}.${missed.length ? ` ${missed.length === 1 ? `${missed[0].contractor} still needs the link` : `${missed.length} of them still need the link`} — press "Text from my phone" or "Copy link" on ${missed.length === 1 ? "their" : "each"} row below.` : " You get a text and an email when a price comes in."}`,
      );
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  const set = <K extends keyof RequestDraft>(k: K, v: RequestDraft[K]) => setDraft((cur) => (cur ? { ...cur, [k]: v } : cur));
  const fileTick = (f: FileRow, plan: boolean) => (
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
  const allPlans = plans.length > 0 && plansTicked === plans.length;
  const tickPlans = (on: boolean) =>
    setDraft((cur) => {
      if (!cur) return cur;
      const next = new Set(cur.fileIds);
      for (const p of plans) {
        if (on) next.add(p.id);
        else next.delete(p.id);
      }
      return { ...cur, fileIds: next };
    });

  const pickedCount = draft?.picked.size ?? 0;
  const toggle = (id: string, on: boolean) =>
    setDraft((cur) => {
      if (!cur) return cur;
      const next = new Set(cur.picked);
      if (on) next.add(id);
      else next.delete(id);
      return { ...cur, picked: next };
    });

  // The greeting the first ticked sub gets, to show the letter as they read it (each gets their own).
  const firstPicked = draft ? contractors.find((c) => draft.picked.has(c.id)) ?? null : null;
  const greeting = firstPicked ? greetingFor({ name: firstPicked.name, contactName: firstPicked.contactName ?? null }) : "Hi Mike,";
  // A reason texts cannot go from the company's number at all (no number, not on the plan, texting off here).
  const textStop = Object.values(texts).find((t) => t === "no-number" || t === "not-on-plan" || t === "off") ?? null;
  const textLong = (draft?.textBody.length ?? 0) > TEXT_BODY_ROOM;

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
            <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null || !pickedCount || !draft.scope.trim() || (!draft.byEmail && !draft.byText)} onClick={() => void send()} data-subs-ask-send>
              {busy === "send" ? "Sending…" : !pickedCount ? "Tick who to ask first" : !draft.scope.trim() ? "Pick the work first" : !draft.byEmail && !draft.byText ? "Tick Email or Text" : `Send to ${pickedCount} sub${pickedCount === 1 ? "" : "s"}`}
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
                <b>You send.</b> Each sub gets your message with their own link — by email, and by text if they said yes to texts.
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
                setDraft((cur) => (cur ? { ...cur, stageId: "", trade: t, title: t || cur.title, scope: t ? scopeForTrade(t, cur.fileIds.size > 0) : cur.scope, startsAt: t ? "" : cur.startsAt } : cur));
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
                  const on = draft.picked.has(c.id);
                  const reach = reachOf(c, draft, texts[c.id]);
                  return (
                    <div key={c.id} className={r.personWrap}>
                      <label className={`${r.person} ${on ? r.personOn : ""}`} data-subs-ask-contractor>
                        <input type="checkbox" checked={on} onChange={(e) => toggle(c.id, e.target.checked)} />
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
                          <span className={`${r.reach} ${reach.tone === "ok" ? r.reachOk : reach.tone === "wait" ? r.reachWait : r.reachBad}`} data-subs-ask-reach={reach.goes}>
                            {reach.words}
                          </span>
                        )}
                      </label>
                      {on && reach.yes ? (
                        <label className={r.yes} data-subs-ask-yes={c.id}>
                          <input type="checkbox" checked={busy === `yes:${c.id}`} disabled={busy !== null} onChange={() => void sayYes(c)} data-subs-ask-yes-tick />
                          <span>
                            <b>{c.contactName?.trim() || c.name} told me it&apos;s OK to text them.</b> Saved with your name and today&apos;s date — they can also tick it on their quote page.
                          </span>
                        </label>
                      ) : null}
                    </div>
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
              <span className={r.partNo}>3</span>The work they price
              <span className={r.partSub}>a list on their page · change any word</span>
            </h4>
            <textarea className={r.input} rows={5} maxLength={2000} value={draft.scope} onChange={(e) => set("scope", e.target.value)} aria-label="The scope they read" data-subs-ask-scope />
            {/* THE BUILDING PLANS — one tick sends them all with it (owner: "if [they have] a plan, then I click the
                check mark, and it sends with the plan"); none yet, they are uploaded right here. */}
            <div className={`${r.plans} ${allPlans ? r.plansOn : ""}`} data-subs-ask-plans>
              {plans.length ? (
                <>
                  <label className={r.planAll} data-subs-ask-plans-all>
                    <input type="checkbox" checked={allPlans} onChange={(e) => tickPlans(e.target.checked)} data-subs-ask-plans-tick />
                    <span>
                      <b>Send the building plans with it</b>
                      <span className={r.planCount}>
                        {plansTicked === plans.length ? (plans.length === 1 ? "1 file" : `all ${plans.length} files`) : `${plansTicked} of ${plans.length} files`}
                      </span>
                    </span>
                  </label>
                  <div className={s.checks}>{plans.map((f) => fileTick(f, true))}</div>
                  <button type="button" className={`bps-btn bps-btn--ghost bps-btn--sm ${r.planMore}`} disabled={busy !== null} onClick={() => planRef.current?.click()} data-subs-ask-plans-upload>
                    {busy === "plans" ? `Uploading… ${pct ?? 0}%` : "+ Upload another plan"}
                  </button>
                </>
              ) : (
                <div className={r.planNone} data-subs-ask-noplans>
                  <span>
                    <b>No building plans on this project yet.</b> Upload them here — they go with this request, and stay on the project&apos;s Building plans.
                  </span>
                  <button type="button" className="bps-btn bps-btn--primary bps-btn--sm" disabled={busy !== null} onClick={() => planRef.current?.click()} data-subs-ask-plans-upload>
                    {busy === "plans" ? `Uploading… ${pct ?? 0}%` : "Upload the plans"}
                  </button>
                </div>
              )}
              <input ref={planRef} type="file" accept={PLAN_ACCEPT} multiple style={{ display: "none" }} onChange={(e) => void addPlans(e.target.files ? [...e.target.files] : [])} data-subs-ask-plans-file />
            </div>
          </section>

          <section className={r.part}>
            <h4 className={r.partHead}>
              <span className={r.partNo}>4</span>When do you need the price?
            </h4>
            <input className={r.input} style={{ maxWidth: 220 }} type="date" value={draft.dueBy} onChange={(e) => set("dueBy", e.target.value)} aria-label="Reply by" data-subs-ask-due />
          </section>

          {/* THE MESSAGE — written for them from the company, the job and the work (lib/projectSubs/askWords); any word
              changes. Email and Text are the two ways out. */}
          <section className={r.part} data-subs-ask-message>
            <h4 className={r.partHead}>
              <span className={r.partNo}>5</span>The message they get
              <span className={r.ways}>
                <label className={`${r.way} ${draft.byEmail ? r.wayOn : ""}`}>
                  <input type="checkbox" checked={draft.byEmail} onChange={(e) => set("byEmail", e.target.checked)} data-subs-ask-by-email />
                  Email
                </label>
                <label className={`${r.way} ${draft.byText ? r.wayOn : ""}`}>
                  <input type="checkbox" checked={draft.byText} onChange={(e) => set("byText", e.target.checked)} data-subs-ask-by-text />
                  Text
                </label>
              </span>
            </h4>
            {!draft.byEmail && !draft.byText ? <p className="bps-err">Tick Email or Text — how it goes out.</p> : null}
            {draft.byEmail ? (
              <div className={r.letter} data-subs-ask-letter-box>
                <div className={r.letterHead}>
                  <span className={r.lab}>By email</span>
                  {written && draft.letterMine && draft.letter !== written.letter ? (
                    <button type="button" className={r.again} onClick={() => setDraft((cur) => (cur ? { ...cur, letter: written.letter, letterMine: false } : cur))} data-subs-ask-letter-again>
                      Write it again
                    </button>
                  ) : null}
                </div>
                <p className={r.greet}>
                  {greeting} <span>— each sub&apos;s own name</span>
                </p>
                <textarea
                  className={`${r.input} ${r.letterText}`}
                  rows={14}
                  maxLength={4000}
                  value={draft.letter}
                  placeholder="Writing your message…"
                  onChange={(e) => setDraft((cur) => (cur ? { ...cur, letter: e.target.value, letterMine: true } : cur))}
                  aria-label="The letter they get by email"
                  data-subs-ask-letter
                />
                <p className={r.hint}>Under it, they get the work above, the details and the files, and the button to send their price.</p>
              </div>
            ) : null}
            {draft.byText ? (
              <div className={r.letter} data-subs-ask-text-box>
                <div className={r.letterHead}>
                  <span className={r.lab}>By text</span>
                  <span className={`${r.count} ${textLong ? r.countOver : ""}`} data-subs-ask-text-count>
                    {draft.textBody.length} of {TEXT_BODY_ROOM}
                  </span>
                  {written && draft.textMine && draft.textBody !== written.text ? (
                    <button type="button" className={r.again} onClick={() => setDraft((cur) => (cur ? { ...cur, textBody: written.text, textMine: false } : cur))} data-subs-ask-text-again>
                      Write it again
                    </button>
                  ) : null}
                </div>
                <div className={r.textWrap}>
                  <span className={r.greet}>{greeting}</span>
                  <textarea
                    className={`${r.input} ${r.textText}`}
                    rows={3}
                    maxLength={600}
                    value={draft.textBody}
                    placeholder="Writing your text…"
                    onChange={(e) => setDraft((cur) => (cur ? { ...cur, textBody: e.target.value, textMine: true } : cur))}
                    aria-label="The text they get"
                    data-subs-ask-text
                  />
                  <span className={r.tail}>+ their own link</span>
                </div>
                <p className={r.hint}>
                  {textLong ? "Longer than one text — it will be cut at a word, before their link. " : ""}
                  Goes from your company&apos;s texting number, only to subs who said yes to texts.
                  {textStop ? ` ${textBlock(textStop, "")?.words ?? ""}` : ""}
                </p>
              </div>
            ) : null}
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
                  <p className={r.hint}>{plans.length ? "No other files on the project — the building plans are above." : "No files on the project yet — the Building plans card and the Client's page card keep them."}</p>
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
