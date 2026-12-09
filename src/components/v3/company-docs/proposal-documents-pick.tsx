"use client";

// A PROPOSAL'S PAPERS — in the editor's "Show to client" card (2026-12-08 — owner: "in the proposal it should be a
// checkbox. If I want to be attached this or this or this terms or warranty or policy, you just click, and it would
// be attached").
//
// Every paper the company keeps (Company → Branding), each with a tick for THIS proposal. A proposal starts with the
// ones marked "goes with every proposal" already ticked; a click writes this proposal's own set at once, and "Back to
// the usual set" drops it again. Once the client has accepted, nothing here changes: the block shows what they
// agreed to, when, and under which name. A proposal not saved yet has no row to write to — it shows what will go
// with it, and the ticks open with the first save.

import { useEffect, useState } from "react";
import Link from "next/link";
import { listCompanyDocuments, proposalDocuments, setProposalDocuments } from "@/actions/companyDocuments";
import type { ProposalDocState } from "@/lib/companyDocs/server";
import { DOC_KIND_LABEL, companyDocHref, companyDocSize, companyDocTag, opensInBrowser, type CompanyDocRow } from "@/lib/companyDocs/shared";
import s from "./company-docs.module.css";

const COMPANY_HREF = "/dashboard/company#documents";

type Loaded = { kind: "saved"; state: ProposalDocState } | { kind: "unsaved"; docs: CompanyDocRow[] };

export function ProposalDocumentsPick({ proposalId }: { proposalId: string | null }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      if (proposalId) {
        const r = await proposalDocuments(proposalId);
        if (!live) return;
        if (r.ok) setData({ kind: "saved", state: r.state });
        else setError(r.error);
      } else {
        const r = await listCompanyDocuments();
        if (!live) return;
        if (r.ok) setData({ kind: "unsaved", docs: r.docs });
        else setError(r.error);
      }
    })();
    return () => {
      live = false;
    };
  }, [proposalId]);

  const write = async (ids: string[] | null) => {
    if (!proposalId || busy || data?.kind !== "saved") return;
    const before = data;
    setBusy(true);
    setError(null);
    // The tick shows at once; the server's answer then stands, and a refusal puts the ticks back.
    if (ids) {
      const on = new Set(ids);
      setData({ kind: "saved", state: { ...data.state, own: true, rows: data.state.rows.map((r) => ({ ...r, on: on.has(r.id) })) } });
    }
    const r = await setProposalDocuments({ proposalId, ids });
    setBusy(false);
    if (r.ok) setData({ kind: "saved", state: r.state });
    else {
      setData(before);
      setError(r.error);
    }
  };

  const head = (hint: string) => (
    <div className={s.head}>
      Terms, warranty &amp; policies
      <span className={s.hint}>{hint}</span>
    </div>
  );
  // "Warranty · PDF · 29 KB" — the kind is left out where the paper is simply named after it.
  const meta = (d: { name: string; kind: CompanyDocRow["kind"]; contentType: string; bytes: number }) =>
    [DOC_KIND_LABEL[d.kind] !== d.name ? DOC_KIND_LABEL[d.kind] : "", companyDocTag(d.contentType), companyDocSize(d.bytes)].filter(Boolean).join(" · ");
  const view = (d: { id: string; contentType: string }) => (
    <a className={s.view} href={companyDocHref(d.id)} target="_blank" rel="noreferrer">
      {opensInBrowser(d.contentType) ? "View" : "Download"}
    </a>
  );

  if (!data) {
    return error ? (
      <div className={s.p} data-proposal-docs>
        {head("")}
        <p className={s.err}>{error}</p>
      </div>
    ) : null;
  }

  // ── accepted: what the client agreed to ──
  if (data.kind === "saved" && data.state.settled) {
    const a = data.state.accepted;
    return (
      <div className={s.p} data-proposal-docs="accepted">
        {head(a ? "agreed to with this proposal" : "none went with this proposal")}
        {a ? (
          <div className={s.box}>
            <div className={s.agreed} data-proposal-docs-agreed>
              {a.name ? `Accepted by ${a.name} on ${a.on}` : `Marked accepted on ${a.on}`} — with {a.docs.length === 1 ? "this document" : "these documents"}
            </div>
            {a.docs.map((d) => (
              <div key={d.id} className={s.pick} data-proposal-doc={d.id}>
                <span className={s.tick}>
                  <span className={s.text}>
                    <b>{d.name}</b>
                    <span>{meta(d)}</span>
                  </span>
                </span>
                {view(d)}
              </div>
            ))}
          </div>
        ) : (
          <p className={s.quiet}>This proposal was accepted without documents. New proposals carry the ones in <Link href={COMPANY_HREF}>Company → Branding</Link>.</p>
        )}
      </div>
    );
  }

  const rows: Array<CompanyDocRow & { on: boolean }> = data.kind === "saved" ? data.state.rows : data.docs.map((d) => ({ ...d, on: d.attachDefault }));
  const saved = data.kind === "saved";
  const own = saved && data.state.own;
  const onCount = rows.filter((r) => r.on).length;

  // ── the company keeps no papers yet ──
  if (!rows.length) {
    return (
      <div className={s.p} data-proposal-docs="none">
        {head("none uploaded yet")}
        <p className={s.quiet}>
          Upload your terms, warranty and policies once in <Link href={COMPANY_HREF}>Company → Branding</Link> — they then go with every proposal, and your client agrees to
          them when they accept.
        </p>
      </div>
    );
  }

  return (
    <div className={s.p} data-proposal-docs={saved ? "open" : "unsaved"} data-busy={busy ? "1" : undefined}>
      {head(onCount ? `${onCount} of ${rows.length} go with this proposal — your client agrees to them by accepting` : "none go with this proposal")}
      <div className={s.box} role="group" aria-label="Documents that go with this proposal">
        {rows.map((d) => (
          <div key={d.id} className={`${s.pick}${d.on ? "" : ` ${s.off}`}`} data-proposal-doc={d.id} data-on={d.on ? "1" : "0"}>
            <label className={s.tick}>
              <input
                type="checkbox"
                checked={d.on}
                disabled={!saved || busy}
                onChange={(e) => {
                  const next = new Set(rows.filter((r) => r.on).map((r) => r.id));
                  if (e.currentTarget.checked) next.add(d.id);
                  else next.delete(d.id);
                  void write(rows.filter((r) => next.has(r.id)).map((r) => r.id));
                }}
              />
              <span className={s.text}>
                <b>{d.name}</b>
                <span>{meta(d)}</span>
              </span>
            </label>
            {view(d)}
          </div>
        ))}
      </div>
      {!saved ? <p className={s.quiet}>These go with it by themselves. Save the proposal once, and you can tick or untick them here.</p> : null}
      {own ? (
        <p className={s.quiet}>
          This proposal has its own set.{" "}
          <button type="button" className={s.back} disabled={busy} onClick={() => void write(null)} data-proposal-docs-reset>
            Back to the usual set
          </button>
        </p>
      ) : saved ? (
        <p className={s.quiet}>
          The usual set from <Link href={COMPANY_HREF}>Company → Branding</Link>. Untick one to leave it off this proposal.
        </p>
      ) : null}
      {error ? <p className={s.err}>{error}</p> : null}
    </div>
  );
}
