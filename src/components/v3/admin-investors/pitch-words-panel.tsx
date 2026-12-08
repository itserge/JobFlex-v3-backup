"use client";
// THE PITCH DECK'S OWN WORDS on /admin/investors (2026-10-25): the slides only the owner can write — the raise and what
// is next. An empty box keeps its slide off the link's Pitch deck (lib/investorPitch). No team box: the founders and
// roles are shared after a preliminary offer, never on the link (owner, 2026-10-25).
//
// THE DECK AS A PDF (owner, 2026-11-18: "pull out the pitch deck in a separate PDF file … that we would send it to
// anyone we want", then "add Founder Dmitriy Apetenok CPO CTO and Serge Ermolov Co-founder CEO"): two downloads — with
// today's figures and without — and a third box, the founders, which is on the PDF only and never on the link.
// Then: "add a custom link as well, to send the link to anyone" — links that open that PDF with no door, each named
// for whom it is for, counted when opened and closed with one click (lib/pitchDeckLinks).
import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Link2 } from "lucide-react";
import { saveInvestorPitchAction } from "@/actions/investors";
import { closePitchLinkAction, makePitchLinkAction } from "@/actions/pitchDeckLinks";
import type { InvestorPitch } from "@/lib/investorPitch";
import { RAISE_DRAFT } from "@/lib/investorPitchShared";
import { TEAM_DRAFT, linkSlug, pitchLinkUrl, type PitchLinkRow } from "@/lib/pitchDeckPdfShared";
import s from "./admin-investors.module.css";
import p from "./pitch-words.module.css";

const BOXES: Array<{ key: "ask" | "roadmap" | "team"; label: string; hint: string; example: string }> = [
  { key: "ask", label: "The raise", hint: "First line is the slide's headline; each line after it is one thing the money pays for. Empty: the slide says “We're raising — offers and first conversations welcome.”", example: "Raising $750K pre-seed\nPaid ads in the four trades that convert\nTwo engineers for the estimators\nSales: the AI desk outbound" },
  { key: "roadmap", label: "What's next", hint: "One item per line, in order. Empty: no roadmap slide.", example: "Payments inside the proposal for every trade\nSpanish for crews" },
  { key: "team", label: "The founders · PDF only", hint: "One person per line: name — role — a line about them (the line is optional). Shown on the PDF's team page, never on the investor link. A single dash (-) leaves the page out.", example: TEAM_DRAFT },
];

/** The raise's first draft lives in lib/investorPitchShared (the link reads it too, until the owner saves their own). */
export { RAISE_DRAFT };

/** The pitch deck's own links: make one, copy it, see how often it was opened, close it. */
function DeckLinks({ initial, origin }: { initial: PitchLinkRow[]; origin: string }) {
  const [links, setLinks] = useState(initial);
  const [name, setName] = useState("");
  const [figures, setFigures] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

  const copy = async (token: string) => {
    const url = pitchLinkUrl(origin, token);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(token);
      setTimeout(() => setCopied((c) => (c === token ? null : c)), 2500);
    } catch {
      // No clipboard here: the address is on the page to select by hand.
      setErr("Copying is not allowed in this browser. Select the link and copy it by hand.");
    }
  };
  const make = async () => {
    setBusy("make");
    setErr(null);
    try {
      const r = await makePitchLinkAction({ name, figures });
      if (r.ok) {
        setLinks(r.links);
        setName("");
        if (r.made) void copy(r.made);
      } else setErr(r.error);
    } catch {
      setErr("The link could not be made. Try again.");
    } finally {
      setBusy(null);
    }
  };
  const close = async (token: string) => {
    setBusy(token);
    setErr(null);
    try {
      const r = await closePitchLinkAction(token);
      if (r.ok) setLinks(r.links); else setErr(r.error);
    } catch {
      setErr("The link could not be closed. Try again.");
    } finally {
      setBusy(null);
      setClosing(null);
    }
  };
  const slug = linkSlug(name);

  return (
    <div className={p.links} data-pitch-links>
      <h3 className={p.pdfTitle}>A link to send</h3>
      <p className={s.hint}>Anyone who has the link opens the pitch deck PDF in their browser — no sign-in and no approval, unlike the investor link. Make one for each person or firm, and you see how often each was opened. Close a link and it stops working at once.</p>
      <div className={p.linkForm}>
        <label className={p.linkName}>
          <span className={p.label}>Who it is for <small>(optional)</small></span>
          <input className={p.input} value={name} maxLength={60} placeholder="Acme Capital" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (busy !== "make") void make(); } }} data-pitch-link-name />
          <span className={s.hint}>{slug ? <>The link will read <b>/pitch/{slug}-…</b>, with ten signs after it that nobody can guess.</> : "The name becomes part of the link, so they see it is theirs."}</span>
        </label>
        <fieldset className={p.linkKind}>
          <legend className={p.label}>What they see</legend>
          <label><input type="radio" name="pitch-link-figures" checked={!figures} onChange={() => setFigures(false)} data-pitch-link-kind="plain" /> Without figures</label>
          <label><input type="radio" name="pitch-link-figures" checked={figures} onChange={() => setFigures(true)} data-pitch-link-kind="figures" /> With the live figures</label>
        </fieldset>
        <button type="button" className="btn btn-primary" disabled={busy === "make"} onClick={() => void make()} data-pitch-link-make><Link2 size={14} aria-hidden="true" />{busy === "make" ? "Making…" : "Make a link"}</button>
      </div>
      {figures ? <p className={p.warn} data-pitch-link-warn>A link with figures shows paying customers, MRR, ad spend and cost per customer to anyone who has it — and they can pass it on. Nobody is asked who they are.</p> : null}
      {err ? <p className={`${s.hint} ${p.bad}`} role="alert">{err}</p> : null}
      {links.length ? (
        <ul className={p.linkList}>
          {links.map((l) => (
            <li key={l.token} className={p.linkRow} data-pitch-link={l.token}>
              <div className={p.linkMain}>
                <div><b>{l.name || "No name"}</b> <span className={p.tag} data-kind={l.figures ? "figures" : "plain"}>{l.figures ? "With figures" : "Without figures"}</span></div>
                <input className={p.linkUrl} readOnly value={pitchLinkUrl(origin, l.token)} onFocus={(e) => e.currentTarget.select()} aria-label={`The link${l.name ? ` for ${l.name}` : ""}`} data-pitch-link-url />
                <span className={s.hint}>Made {when(l.madeAt)} · {l.opens === 0 ? "not opened yet" : `opened ${l.opens} ${l.opens === 1 ? "time" : "times"}, last ${l.lastOpenAt ? when(l.lastOpenAt) : "—"}`}</span>
              </div>
              <div className={p.opens}>
                <button type="button" className="btn btn-ghost" onClick={() => void copy(l.token)} data-pitch-link-copy>{copied === l.token ? <><Check size={14} aria-hidden="true" />Copied</> : <><Copy size={14} aria-hidden="true" />Copy link</>}</button>
                <a className="btn btn-ghost" href={pitchLinkUrl(origin, l.token)} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Open</a>
                {closing === l.token ? (
                  <>
                    <button type="button" className="btn btn-primary" disabled={busy === l.token} onClick={() => void close(l.token)} data-pitch-link-close-yes>{busy === l.token ? "Closing…" : "Yes, close it"}</button>
                    <button type="button" className="btn btn-ghost" onClick={() => setClosing(null)}>Keep it</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={() => setClosing(l.token)} data-pitch-link-close>Close</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={s.hint} data-pitch-links-empty>No link yet. Opening a link counts — also when a chat or mail app previews it.</p>
      )}
    </div>
  );
}

export function PitchWordsPanel({ initial, linkBase, deckLinks, origin }: { initial: InvestorPitch; /** The live shared link, or null when it is off. */ linkBase: string | null; /** The pitch deck's own links, the live ones. */ deckLinks: PitchLinkRow[]; /** This site's address, for the links' text. */ origin: string }) {
  // Nothing saved for the raise yet: the box starts with the draft (not on the link until saved).
  const [words, setWords] = useState({ ask: initial.ask || RAISE_DRAFT, roadmap: initial.roadmap, team: initial.team || TEAM_DRAFT });
  const [saved, setSaved] = useState(initial);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // The founders' box starts with the owner's own words (the PDF shows them saved or not), so it alone is no change.
  const changed = words.ask !== saved.ask || words.roadmap !== saved.roadmap || words.team !== (saved.team || TEAM_DRAFT);

  const save = async () => {
    setPending(true);
    setNote(null);
    try {
      const r = await saveInvestorPitchAction(words);
      if (r.ok) {
        setSaved(r.pitch);
        setWords({ ask: r.pitch.ask, roadmap: r.pitch.roadmap, team: r.pitch.team || TEAM_DRAFT });
        setNote({ ok: true, text: "Saved — the Pitch deck shows it now." });
      } else setNote({ ok: false, text: r.error });
    } catch {
      setNote({ ok: false, text: "The words could not be saved. Try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <section className={`${s.panel} ${p.wide}`} aria-label="Pitch deck words" data-pitch-words>
      <div className={p.head}>
        <h2 className={s.panelTitle}>Pitch deck · your words</h2>
        {linkBase ? (
          <div className={p.opens}>
            <a className="btn btn-ghost" href={`${linkBase}/pitch`} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Pitch deck</a>
            <a className="btn btn-ghost" href={`${linkBase}/tour`} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Platform tour</a>
          </div>
        ) : null}
      </div>
      <p className={s.hint}>The investor link has three pages now: the figures, a <b>pitch deck</b> and a <b>platform tour</b> of 30 real screens. The deck builds itself from the product, these live figures, the plan prices, the comparison on the landing page and market facts with their sources; these two slides are yours to write. The founders and the team are not on the link: the deck tells investors that the founding team, the company structure and the cap table go to shortlisted investors after your review of their indicative offer.</p>
      <div className={p.boxes}>
        {BOXES.map((b) => (
          <label key={b.key} className={p.box}>
            <span className={p.label}>{b.label}</span>
            <textarea className={p.area} id={`pitch-${b.key}`} rows={b.key === "ask" ? 10 : 6} maxLength={2000} value={words[b.key]} placeholder={b.example} onChange={(e) => setWords((w) => ({ ...w, [b.key]: e.target.value }))} data-pitch-box={b.key} />
            {b.key === "ask" && !saved.ask && words.ask === RAISE_DRAFT ? <span className={p.draft} data-pitch-draft>A first draft, written for you — it is what the link shows at the top and on the deck&apos;s ask slide until you change it here and save.</span> : null}
            <span className={s.hint}>{b.hint}</span>
          </label>
        ))}
      </div>
      <div className={s.linkActs}>
        <button type="button" className="btn btn-primary" disabled={pending || !changed} onClick={() => void save()} data-pitch-save>{pending ? "Saving…" : "Save the words"}</button>
        {saved.updatedAt ? <span className={s.hint}>Last saved {new Date(saved.updatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}{saved.updatedBy ? ` by ${saved.updatedBy}` : ""}</span> : null}
        {note ? <span className={`${s.hint} ${note.ok ? p.ok : p.bad}`} role="status">{note.text}</span> : null}
      </div>
      <div className={p.pdf} data-pitch-pdf>
        <div>
          <h3 className={p.pdfTitle}>The pitch deck as a PDF</h3>
          <p className={s.hint}>A file to send to anyone: your blurb first, then the deck — with Projects, Smart CRM, today&apos;s prices and the founders. Made fresh each time, with the day in its name. {changed ? <b>Save the words first — the PDF is made from what is saved.</b> : null}</p>
        </div>
        <div className={p.opens}>
          {/* Plain links to a file the server makes: not pages, so no <Link>. */}
          <a className="btn btn-primary" href="/api/admin/investors/pitch-deck" download data-pitch-pdf-figures><Download size={14} aria-hidden="true" />With today&apos;s figures</a>
          <a className="btn btn-ghost" href="/api/admin/investors/pitch-deck?figures=0" download data-pitch-pdf-plain><Download size={14} aria-hidden="true" />Without figures</a>
        </div>
      </div>
      <DeckLinks initial={deckLinks} origin={origin} />
    </section>
  );
}
