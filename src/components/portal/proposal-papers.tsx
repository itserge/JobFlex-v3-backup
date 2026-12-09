// THE PAPERS THAT COME WITH A PROPOSAL, AS THE CLIENT READS THEM (2026-12-08; lib/companyDocs) — the company's terms,
// warranty and policies, one row a paper. A tap opens it (a PDF or a picture, in the browser; a Word file is saved).
// Before acceptance the line above says what accepting means; after it, when they were accepted. Shared by the desk
// page and the handheld build of /portal/q/<publicId>: plain markup, no state, its own class names.
import type { PortalDocs } from "@/lib/companyDocs/shared";
import s from "./proposal-papers.module.css";

export function ProposalPapers({ papers }: { papers: PortalDocs }) {
  if (!papers.docs.length) return null;
  const many = papers.docs.length > 1;
  const a = papers.accepted;
  return (
    <div className={s.papers} data-proposal-papers={a ? "accepted" : "open"}>
      <p className={s.lead}>
        {a
          ? a.name
            ? `You accepted ${many ? "these" : "this"} together with the proposal on ${a.on}.`
            : `Part of your agreement since ${a.on}.`
          : `${many ? "These come" : "This comes"} with the proposal. By accepting it, you agree to ${many ? "them" : "it"}.`}
      </p>
      <ul className={s.list}>
        {papers.docs.map((d) => (
          <li key={d.id}>
            <a className={s.doc} href={d.href} target="_blank" rel="noreferrer" data-proposal-paper={d.id}>
              <span className={s.tag}>{d.tag}</span>
              <span className={s.text}>
                <b>{d.name}</b>
                <span>{[d.kindLabel !== d.name ? d.kindLabel : "", d.size].filter(Boolean).join(" · ")}</span>
              </span>
              <span className={s.open}>{d.inBrowser ? "Open" : "Download"}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
