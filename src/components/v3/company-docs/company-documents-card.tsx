"use client";

// COMPANY → BRANDING: TERMS, WARRANTY & POLICIES (2026-12-08 — owner: "at company setup, where they set up the
// branding company … on the bottom they can upload their files, and it stays there").
//
// The company's papers for its proposals. A file goes straight to the private store (lib/companyDocs/client) and
// joins the list with its kind and its name read off the file's own name — "Acme_Warranty.pdf" is a Warranty named
// "Acme Warranty" — both of which stay editable. Each row says whether it goes with every proposal by itself; one
// proposal can still tick or untick it in its editor (./proposal-documents-pick). Everything saves as it is changed.
// A limited role reads the list and opens the files; only an owner or a manager changes it.

import { useCallback, useEffect, useRef, useState } from "react";
import { addCompanyDocument, listCompanyDocuments, removeCompanyDocument, updateCompanyDocument } from "@/actions/companyDocuments";
import { CompanyDocUploadError, uploadCompanyDoc } from "@/lib/companyDocs/client";
import {
  COMPANY_DOC_ACCEPT,
  COMPANY_DOC_MAX_COUNT,
  COMPANY_DOC_NAME_MAX,
  DOC_KINDS,
  DOC_KIND_LABEL,
  companyDocHref,
  companyDocRefusal,
  companyDocSize,
  companyDocTag,
  opensInBrowser,
  sortCompanyDocs,
  type CompanyDocKind,
  type CompanyDocRow,
} from "@/lib/companyDocs/shared";
import s from "./company-docs.module.css";

/** The same list for a screen that has no server page of its own to read it (the phone's Company page): it asks
 *  for the list once it is on screen. */
export function CompanyDocumentsLoader() {
  const [got, setGot] = useState<{ docs: CompanyDocRow[]; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listCompanyDocuments().then((r) => {
      if (!live) return;
      if (r.ok) setGot({ docs: r.docs, canEdit: r.canEdit });
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!got) return <p aria-busy="true">Loading your documents…</p>;
  return <CompanyDocumentsCard initial={got.docs} canEdit={got.canEdit} />;
}

type Up = { key: string; name: string; pct: number; error: string | null };
type Note = { tone: "ok" | "err" | "busy"; text: string } | null;

export function CompanyDocumentsCard({ initial, canEdit }: { initial: CompanyDocRow[]; canEdit: boolean }) {
  const [docs, setDocs] = useState<CompanyDocRow[]>(() => sortCompanyDocs(initial));
  const [ups, setUps] = useState<Up[]>([]);
  const [note, setNote] = useState<Note>(null);
  const [over, setOver] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const docsRef = useRef(docs);
  const armTimer = useRef<number | null>(null);
  useEffect(() => {
    docsRef.current = docs;
  }, [docs]);
  useEffect(() => () => {
    if (armTimer.current) window.clearTimeout(armTimer.current);
  }, []);

  // /dashboard/company#documents — the proposal editor's "add them in Company" lands here.
  useEffect(() => {
    if (window.location.hash !== "#documents") return;
    const t = window.setTimeout(() => document.getElementById("documents")?.scrollIntoView({ block: "start" }), 60);
    return () => window.clearTimeout(t);
  }, []);

  const uploading = ups.some((u) => !u.error && u.pct < 100);

  const addFiles = useCallback(
    async (files: File[]) => {
      if (!canEdit || !files.length) return;
      let room = COMPANY_DOC_MAX_COUNT - docsRef.current.length;
      setNote(null);
      for (const file of files) {
        const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const fail = (error: string) => setUps((u) => [...u.filter((x) => x.key !== key), { key, name: file.name, pct: 0, error }]);
        if (room <= 0) {
          fail(`You already keep ${COMPANY_DOC_MAX_COUNT} documents — remove one you no longer use first.`);
          continue;
        }
        const no = companyDocRefusal(file.name, file.type, file.size);
        if (no) {
          fail(no);
          continue;
        }
        setUps((u) => [...u, { key, name: file.name, pct: 1, error: null }]);
        try {
          const put = await uploadCompanyDoc(file, (pct) => setUps((u) => u.map((x) => (x.key === key ? { ...x, pct } : x))));
          const saved = await addCompanyDocument({ fileName: put.fileName, url: put.url, contentType: put.contentType, bytes: put.bytes });
          if (!saved.ok) throw new CompanyDocUploadError(saved.error);
          room -= 1;
          setDocs((d) => sortCompanyDocs([...d, saved.doc]));
          setUps((u) => u.filter((x) => x.key !== key));
          setNote({ tone: "ok", text: `Added “${saved.doc.name}” — it goes with every proposal` });
        } catch (err) {
          fail(err instanceof Error && err.message ? err.message : "The upload failed.");
        }
      }
    },
    [canEdit],
  );

  const patch = useCallback(async (id: string, change: { name?: string; kind?: CompanyDocKind; attachDefault?: boolean }, said: string) => {
    const before = docsRef.current;
    setBusyId(id);
    setNote({ tone: "busy", text: "Saving…" });
    // Shown at once; put back if the save is refused.
    setDocs((d) => d.map((x) => (x.id === id ? { ...x, ...change } : x)));
    const r = await updateCompanyDocument({ id, ...change });
    setBusyId(null);
    if (!r.ok) {
      setDocs(before);
      setNote({ tone: "err", text: r.error });
      return;
    }
    setDocs((d) => {
      const next = d.map((x) => (x.id === id ? r.doc : x));
      // A new kind moves the row to its group; a new name alone leaves the row under the cursor.
      return change.kind ? sortCompanyDocs(next) : next;
    });
    setNote({ tone: "ok", text: said });
  }, []);

  const remove = useCallback(
    async (doc: CompanyDocRow) => {
      if (armed !== doc.id) {
        // "Remove" asks once more: the first click arms it for a few seconds.
        setArmed(doc.id);
        if (armTimer.current) window.clearTimeout(armTimer.current);
        armTimer.current = window.setTimeout(() => setArmed(null), 4000);
        return;
      }
      setArmed(null);
      setBusyId(doc.id);
      const r = await removeCompanyDocument(doc.id);
      setBusyId(null);
      if (!r.ok) {
        setNote({ tone: "err", text: r.error });
        return;
      }
      setDocs((d) => d.filter((x) => x.id !== doc.id));
      setNote({ tone: "ok", text: `Removed “${doc.name}” — proposals already accepted with it keep it` });
    },
    [armed],
  );

  return (
    <div className={s.d} data-company-docs data-tour="branding:documents">
      <p className={s.lead}>
        Upload your <b>terms</b>, your <b>warranty</b>, your <b>policies</b> — once. They go with every proposal you send, and your client agrees to them when
        they accept it.
      </p>

      {docs.length ? (
        <ul className={s.list} data-company-doc-list>
          {docs.map((d) => {
            const busy = busyId === d.id;
            return (
              <li key={d.id} className={s.row} data-company-doc={d.id} data-kind={d.kind}>
                <span className={s.tag}>{companyDocTag(d.contentType)}</span>
                <div className={s.main}>
                  <input
                    className={s.name}
                    aria-label="Name your client reads"
                    defaultValue={d.name}
                    key={`${d.id}:${d.name}`}
                    maxLength={COMPANY_DOC_NAME_MAX}
                    disabled={!canEdit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const name = e.currentTarget.value.replace(/\s+/g, " ").trim();
                      if (!name) {
                        e.currentTarget.value = d.name;
                        return;
                      }
                      if (name !== d.name) void patch(d.id, { name }, "Saved the name");
                    }}
                  />
                  <div className={s.file}>
                    {d.fileName}
                    {d.bytes ? ` · ${companyDocSize(d.bytes)}` : ""}
                  </div>
                  {!opensInBrowser(d.contentType) ? <div className={s.word}>A Word file — your client downloads it to read it. Saved as a PDF, it opens right on their page.</div> : null}
                </div>
                <select className={s.kind} aria-label="What it is" value={d.kind} disabled={!canEdit || busy} onChange={(e) => void patch(d.id, { kind: e.currentTarget.value as CompanyDocKind }, "Saved")}>
                  {DOC_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {DOC_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <label className={`${s.every} ${d.attachDefault ? s.on : s.off}`}>
                  <input
                    type="checkbox"
                    checked={d.attachDefault}
                    disabled={!canEdit || busy}
                    onChange={(e) => void patch(d.id, { attachDefault: e.currentTarget.checked }, e.currentTarget.checked ? "It goes with every proposal" : "It goes only with the proposals you tick it on")}
                  />
                  Goes with every proposal
                </label>
                <div className={s.acts}>
                  <a className={s.act} href={companyDocHref(d.id)} target="_blank" rel="noreferrer">
                    {opensInBrowser(d.contentType) ? "View" : "Download"}
                  </a>
                  {canEdit ? (
                    <button type="button" className={`${s.act} ${s.remove}${armed === d.id ? ` ${s.armed}` : ""}`} disabled={busy} onClick={() => void remove(d)}>
                      {armed === d.id ? "Remove — sure?" : "Remove"}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={s.empty} data-company-docs-empty>
          <b>Nothing here yet</b>
          {canEdit ? "Add your terms & conditions, your warranty, your cancellation policy. A PDF works best — your client opens it in one tap." : "An owner or a manager can add the company’s terms, warranty and policies here."}
        </div>
      )}

      {canEdit ? (
        <>
          <div
            className={`${s.drop}${over ? ` ${s.over}` : ""}`}
            data-company-docs-drop
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void addFiles(Array.from(e.dataTransfer.files ?? []));
            }}
          >
            <button type="button" className={s.add} disabled={uploading} onClick={() => fileRef.current?.click()} data-company-docs-add data-tour="branding:documents-upload">
              {uploading ? "Uploading…" : "+ Upload a file"}
            </button>
            <span className={s.dropHint}>or drop files here · PDF, Word or a picture, up to 25 MB each</span>
            <input
              ref={fileRef}
              className={s.hidden}
              type="file"
              multiple
              accept={COMPANY_DOC_ACCEPT}
              data-company-docs-file
              onChange={(e) => {
                const picked = Array.from(e.currentTarget.files ?? []);
                // Reset, or picking the same file twice in a row fires nothing.
                e.currentTarget.value = "";
                void addFiles(picked);
              }}
            />
          </div>
          {ups.length ? (
            <ul className={s.ups}>
              {ups.map((u) => (
                <li key={u.key} className={s.up} data-company-doc-upload>
                  <span className={s.upName}>{u.name}</span>
                  {u.error ? (
                    <span className={s.upErr}>{u.error}</span>
                  ) : (
                    <span className={s.bar} aria-label={`${u.pct}%`}>
                      <i style={{ width: `${u.pct}%` }} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      <div className={s.foot}>
        <p className={s.how}>
          Every proposal — deck, roof, fence, any — carries the ones marked “Goes with every proposal”. On one proposal you can tick or untick them under
          Show to client. Your client sees them on the proposal page, and what they accepted is kept with the proposal.
        </p>
        <span className={`${s.note}${note?.tone === "ok" ? ` ${s.ok}` : note?.tone === "err" ? ` ${s.err}` : ""}`} role="status" data-company-docs-note>
          {note?.text ?? ""}
        </span>
      </div>
    </div>
  );
}
