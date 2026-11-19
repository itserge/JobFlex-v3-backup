"use client";
// FIND — the section's tab (2026-11-08, the subcontractors plan, part 3). Subs the company does not have yet, near the
// project: Washington's contractor register (license, specialties, bond, insurance), Google Places (ratings,
// websites) and the JobFlex Network (companies on JobFlex that opted in), as one list. The trade comes from the
// stages, the address from the project; each result has Call, Website, Details, Add to My subs and Request quote —
// the last saves the sub and opens the request sheet with them ticked. Texts go to a sub only once saved, from the
// request flow, under the texting rules. The writes are actions/projectSubs (estimators and managers).
//
// 2026-11-18 (owner: "find the contractor and get the quote from them … too many clicks"): the trades the project
// needs are one press each — the press searches; results are TICKED and asked together ("Ask 3 for quotes" saves
// them and opens the request with all of them picked); each row says how the sub can be reached. `bare`: drawn
// inside the Find sheet on the project page, which has its own title (./subs-find-sheet).

import { useRef, useState } from "react";
import { findProjectSubs, lookupSubEmails, saveFoundSub } from "@/actions/projectSubs";
import type { PdStage } from "@/components/v3/project-detail-blueprint/project-detail-data";
import type { ContractorRow } from "@/lib/projectSubs/server";
import { tradeForStage } from "@/lib/projectSubs/shared";
import { reachWords, tradeChips } from "@/lib/projectSubs/flow";
import type { FindRead } from "@/lib/subFinder/server";
import { LICENSE_KIND_LABEL, licenseWords, type FinderResult } from "@/lib/subFinder/shared";
import { TRADE_TYPES } from "@/lib/tradeTypes";
import h from "@/components/v3/project-links/project-hub.module.css";
import s from "./subs.module.css";

const SOURCE_LABEL = { register: "State register", places: "Google", network: "JobFlex" } as const;

export function SubsFind({ projectId, stages, siteAddress, canManage, onSaved, onRequest, onRequestMany, bare = false }: {
  /** null on the company's own page: the search is around the company's address and nothing is asked from here. */
  projectId: string | null;
  stages: PdStage[];
  siteAddress: string | null;
  canManage: boolean;
  onSaved: (row: ContractorRow) => void;
  onRequest?: (contractorId: string, trade: string | null) => void;
  /** The ticked ones, saved, to ask together. Without it there are no ticks. */
  onRequestMany?: (contractorIds: string[], trade: string | null) => void;
  bare?: boolean;
}) {
  const stageTrades = stages.map((st) => tradeForStage(st.name));
  const firstTrade = stageTrades.find((t): t is string => Boolean(t)) ?? "";
  const chips = tradeChips(stageTrades, TRADE_TYPES);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // EMAILS (2026-11-18): Google and the register give a phone and a website, never an email — so each result's own
  // site is read for it after a search (a few at a time), and the ticked ones get the deeper look (the AI searches
  // the web) just before they are asked. "looking" while a row is being read.
  const [emails, setEmails] = useState<Record<string, { email: string | null; from: "website" | "web" | null } | "looking">>({});
  const tried = useRef<{ site: Set<string>; deep: Set<string> }>({ site: new Set(), deep: new Set() });
  const emailOf = (r: FinderResult): string | null => {
    const e = emails[r.key];
    return r.email ?? (e && e !== "looking" ? e.email : null);
  };

  /** Read the emails of these results; answers with what was found, by result. */
  async function lookFor(rows: FinderResult[], deep: boolean): Promise<Record<string, string | null>> {
    const seen = deep ? tried.current.deep : tried.current.site;
    const need = rows.filter((r) => !r.email && !seen.has(r.key) && (deep || !!r.website || !!r.savedId));
    const out: Record<string, string | null> = {};
    for (let i = 0; i < need.length; i += 4) {
      const chunk = need.slice(i, i + 4);
      for (const r of chunk) seen.add(r.key);
      setEmails((cur) => ({ ...cur, ...Object.fromEntries(chunk.filter((r) => !(cur[r.key] && cur[r.key] !== "looking" && (cur[r.key] as { email: string | null }).email)).map((r) => [r.key, "looking" as const])) }));
      try {
        const res = await lookupSubEmails({ deep, items: chunk.map((r) => ({ key: r.key, name: r.name, website: r.website, city: r.city, placeId: r.placeId, savedId: r.savedId })) });
        const found = res.ok ? res.found : [];
        // Known here and now: the caller saves the sub with it straight after (state is applied later).
        for (const r of chunk) out[r.key] = found.find((x) => x.key === r.key)?.email ?? null;
        setEmails((cur) => {
          const next = { ...cur };
          for (const r of chunk) {
            const f = found.find((x) => x.key === r.key);
            const had = cur[r.key];
            // A deep look that finds nothing does not wipe what the site gave.
            next[r.key] = f?.email ? { email: f.email, from: f.from } : had && had !== "looking" && had.email ? had : { email: null, from: null };
          }
          return next;
        });
      } catch {
        setEmails((cur) => ({ ...cur, ...Object.fromEntries(chunk.map((r) => [r.key, cur[r.key] && cur[r.key] !== "looking" ? cur[r.key] : { email: null, from: null }])) }));
      }
    }
    return out;
  }
  const [trade, setTrade] = useState<string>(firstTrade);
  const [address, setAddress] = useState(siteAddress ?? "");
  const [radius, setRadius] = useState("25");
  const [words, setWords] = useState("");
  const [lapsed, setLapsed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [read, setRead] = useState<FindRead | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const today = new Date().toISOString().slice(0, 10);

  async function search(forTrade: string = trade) {
    setBusy("search");
    setNote(null);
    setPicked(new Set());
    try {
      const found = await findProjectSubs({ projectId, trade: forTrade || null, address: address.trim() || null, radiusMi: Number(radius) || 25, words: words.trim() || null, includeLapsed: lapsed });
      setRead(found);
      // Their emails, read off their own websites while the list is looked at.
      void lookFor(found.results, false);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "The search didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  async function save(r: FinderResult, email: string | null = emailOf(r)): Promise<string> {
    const out = await saveFoundSub({ result: { ...r, email: r.email ?? email }, trade: trade || null });
    setSaved((cur) => ({ ...cur, [r.key]: out.row.id }));
    if (!out.existed) onSaved(out.row);
    return out.row.id;
  }

  async function act(key: string, fn: () => Promise<string | null>) {
    setBusy(key);
    setNote(null);
    try {
      const w = await fn();
      if (w) setNote(w);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  const savedIdOf = (r: FinderResult) => r.savedId ?? saved[r.key] ?? null;
  const pickedRows = (read?.results ?? []).filter((r) => picked.has(r.key));

  /** The ticked subs are saved to the list (the ones that are not on it) and asked together. */
  async function askPicked() {
    if (!onRequestMany || !pickedRows.length) return;
    await act("ask-picked", async () => {
      // The ones about to be written to and still without an email get the deeper look first.
      const deep = await lookFor(pickedRows.filter((r) => !emailOf(r)), true);
      const ids: string[] = [];
      for (const r of pickedRows) ids.push(savedIdOf(r) ?? (await save(r, emailOf(r) ?? deep[r.key] ?? null)));
      onRequestMany(ids, trade || null);
      return null;
    });
  }

  return (
    <section className={bare ? undefined : h.card} aria-label="Find subcontractors" data-subs-find>
      {bare ? null : (
        <div className={h.head}>
          <h3 className={h.title}>Find</h3>
          <span className={h.headSub}>subs near the project from the state register, Google and the JobFlex Network — the ones you already have are marked</span>
        </div>
      )}
      <div className={s.chipRow} data-subs-find-chips>
        <span className={s.chipLbl}>What kind of sub?</span>
        {chips.map((t) => (
          <button key={t} type="button" className={`${s.chip} ${trade === t && read ? s.chipOn : ""}`} disabled={busy !== null} onClick={() => { setTrade(t); void search(t); }} data-subs-find-chip={t}>
            {t}
          </button>
        ))}
      </div>
      <div className={s.filters} style={{ marginTop: 10 }} data-subs-find-form>
        <select value={trade} onChange={(e) => setTrade(e.target.value)} aria-label="Trade" data-subs-find-trade>
          <option value="">Any trade</option>
          {TRADE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Near this address" style={{ minWidth: 260, flex: "1 1 260px" }} aria-label="Near" data-subs-find-address />
        <select value={radius} onChange={(e) => setRadius(e.target.value)} aria-label="Within" data-subs-find-radius>
          <option value="10">Within 10 mi</option>
          <option value="25">Within 25 mi</option>
          <option value="50">Within 50 mi</option>
        </select>
        <input type="text" value={words} onChange={(e) => setWords(e.target.value)} placeholder="A name (optional)" style={{ width: 180 }} aria-label="Name" data-subs-find-words />
        <label className={h.check} style={{ fontSize: 13 }}>
          <input type="checkbox" checked={lapsed} onChange={(e) => setLapsed(e.target.checked)} data-subs-find-lapsed /> Expired and suspended too
        </label>
        <button type="button" className={h.btnPrimary} disabled={busy !== null} onClick={() => void search()} data-subs-find-go>
          {busy === "search" ? "Searching…" : "Search"}
        </button>
      </div>

      {note ? (
        <p className={h.note} role="status" data-subs-find-note>
          {note}
        </p>
      ) : null}
      {read?.notes.map((n, i) => (
        <p key={i} className={s.muted} style={{ margin: "6px 0 0", fontSize: 12.5 }} data-subs-find-source-note>
          {n}
        </p>
      ))}

      {read ? (
        <p className={s.muted} style={{ margin: "10px 0 6px", fontSize: 12.5 }} data-subs-find-counts>
          {read.results.length} found{read.address ? ` near ${read.address}` : ""} · {read.counts.register} in the state register · {read.counts.places} on Google · {read.counts.network} on JobFlex
        </p>
      ) : null}

      {read && read.results.length ? (
        <div className={s.table} data-subs-find-results>
          {read.results.map((r) => {
            const savedId = savedIdOf(r);
            const kind = r.license?.kind ?? null;
            const tone = kind === "ACTIVE" ? s.pillIn : kind === "EXPIRED" || kind === "SUSPENDED" ? s.pillLate : s.pillWait;
            const ticks = canManage && !!onRequestMany;
            return (
              <div key={r.key} className={`${s.row} ${picked.has(r.key) ? s.rowOn : ""}`} style={{ gridTemplateColumns: ticks ? "28px minmax(0,1.6fr) minmax(0,1.2fr) auto" : "minmax(0,1.6fr) minmax(0,1.2fr) auto" }} data-subs-find-result data-subs-find-key={r.key} data-subs-find-saved={savedId ? "1" : undefined}>
                {ticks ? (
                  <input
                    type="checkbox"
                    className={s.tick}
                    checked={picked.has(r.key)}
                    onChange={(e) =>
                      setPicked((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(r.key);
                        else next.delete(r.key);
                        return next;
                      })
                    }
                    aria-label={`Pick ${r.name}`}
                    data-subs-find-tick
                  />
                ) : null}
                <div>
                  <div className={s.name}>
                    {r.name}
                    {r.sources.map((src) => (
                      <span key={src} className={s.mono} style={{ marginLeft: 8, fontSize: 10.5 }} data-subs-find-source={src}>
                        {SOURCE_LABEL[src]}
                      </span>
                    ))}
                    {savedId ? (
                      <span className={`${s.pill} ${s.pillIn}`} style={{ marginLeft: 8 }} data-subs-find-saved-pill>
                        In My subs
                      </span>
                    ) : null}
                  </div>
                  <div className={s.mono}>{[r.address, r.distanceMi != null ? `${r.distanceMi} mi` : null].filter(Boolean).join(" · ")}</div>
                  <div style={{ marginTop: 4 }}>
                    <span className={`${s.pill} ${tone}`} data-subs-find-license={kind ?? "none"}>
                      {r.license ? LICENSE_KIND_LABEL[r.license.kind] : r.network ? "On JobFlex" : "License not in the register"}
                    </span>
                    {r.rating != null ? (
                      <span className={s.mono} style={{ marginLeft: 8 }} data-subs-find-rating>
                        ★ {r.rating.toFixed(1)}
                        {r.ratingCount != null ? ` (${r.ratingCount})` : ""}
                      </span>
                    ) : null}
                  </div>
                  <div className={s.muted} style={{ fontSize: 12.5, marginTop: 2 }}>{licenseWords(r.license, today)}</div>
                  {open === r.key ? (
                    <dl className={s.facts} style={{ marginTop: 8 }} data-subs-find-details>
                      {r.license ? (
                        <>
                          <Fact label="License" value={`${r.license.number}${r.license.status ? ` · ${r.license.status}` : ""}${r.license.expires ? ` · to ${r.license.expires}` : ""}`} />
                          {r.license.specialties.length ? <Fact label="Specialties" value={r.license.specialties.join(", ")} /> : null}
                          {r.license.principal ? <Fact label="Principal" value={r.license.principal} /> : null}
                          {r.license.ubi ? <Fact label="UBI" value={r.license.ubi} /> : null}
                          <Fact label="Insurance" value={r.license.insurance ? `${r.license.insurance.carrier ?? "on record"}${r.license.insurance.amount ? ` · $${Math.round(r.license.insurance.amount).toLocaleString("en-US")}` : ""}${r.license.insurance.expires ? ` · to ${r.license.insurance.expires}` : ""}` : "none on record"} />
                          <Fact label="Bond" value={r.license.bond ? `${r.license.bond.firm ?? ""}${r.license.bond.amount ? ` · $${Math.round(r.license.bond.amount).toLocaleString("en-US")}` : ""}${r.license.bond.expires ? ` · to ${r.license.bond.expires}` : " · until cancelled"}${r.license.bond.impaired ? " · impaired" : ""}` : "none on record"} />
                        </>
                      ) : null}
                      {r.network ? (
                        <>
                          <Fact label="On JobFlex" value={`${r.network.trades.join(", ") || "any trade"}${r.network.serviceAreas ? ` · ${r.network.serviceAreas}` : ""}`} />
                          {r.network.contact.name || r.network.contact.email || r.network.contact.phone ? <Fact label="Contact" value={[r.network.contact.name, r.network.contact.phone, r.network.contact.email].filter(Boolean).join(" · ")} /> : null}
                        </>
                      ) : null}
                      {r.website ? <Fact label="Website" value={r.website} /> : null}
                      {r.placeId ? <Fact label="On Google" value={r.ratingCount != null ? `${r.ratingCount} review${r.ratingCount === 1 ? "" : "s"}` : "listed"} /> : null}
                    </dl>
                  ) : null}
                </div>
                <div className={s.mono} style={{ alignSelf: "start" }}>
                  {r.phone ? <div>{r.phone}</div> : null}
                  {emailOf(r) ? <div data-subs-find-email>{emailOf(r)}</div> : null}
                  {r.website ? <div style={{ overflowWrap: "anywhere" }}>{r.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</div> : null}
                  <div style={{ marginTop: 4 }}>
                    {emails[r.key] === "looking" ? (
                      <span className={`${s.pill} ${s.pillWait}`} data-subs-find-reach="looking">
                        looking for their email…
                      </span>
                    ) : (
                      <span className={`${s.pill} ${emailOf(r) ? s.pillIn : r.phone ? s.pillWait : s.pillLate}`} data-subs-find-reach={emailOf(r) ? "email" : "phone"}>
                        {(() => {
                          const reach = reachWords({ phone: r.phone, email: emailOf(r) });
                          const e = emails[r.key];
                          const from = !r.email && e && e !== "looking" && e.email ? (e.from === "web" ? " — email found on the web" : " — email found on their site") : "";
                          return reach === "phone only" ? "phone only — no email on their site" : `${reach}${from}`;
                        })()}
                      </span>
                    )}
                  </div>
                </div>
                <div className={h.stageActs} style={{ justifyContent: "flex-end", flexWrap: "wrap", alignSelf: "start" }}>
                  {r.phone ? (
                    <a className={h.btnSm} href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} data-subs-find-call>
                      Call
                    </a>
                  ) : null}
                  {r.website ? (
                    <a className={h.btnSm} href={r.website} target="_blank" rel="noreferrer" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} data-subs-find-site>
                      Website
                    </a>
                  ) : null}
                  <button type="button" className={h.btnSm} onClick={() => setOpen((cur) => (cur === r.key ? null : r.key))} data-subs-find-details-btn>
                    {open === r.key ? "Less" : "Details"}
                  </button>
                  {canManage && !savedId ? (
                    <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => void act(`save:${r.key}`, async () => { await save(r); return `${r.name} is in My subs.`; })} data-subs-find-add>
                      Add to My subs
                    </button>
                  ) : null}
                  {canManage && onRequest ? (
                    <button type="button" className={h.btnPrimary} style={{ minHeight: 32, padding: "0 12px", fontSize: 10.5 }} disabled={busy !== null} onClick={() => void act(`request:${r.key}`, async () => { const id = savedId ?? (await save(r)); onRequest(id, trade || null); return null; })} data-subs-find-request>
                      Request quote
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : read ? (
        <p className={h.empty}>Nobody found — widen the circle, drop the trade, or type a name.</p>
      ) : (
        <p className={h.empty} data-subs-find-start>
          Press a trade above and the subs near {projectId ? "the job" : "you"} are listed — with their license, their rating and how to reach them. {projectId ? "The address is the project's" : "The address is your company's"}; change it to look somewhere else.
        </p>
      )}
      {canManage && onRequestMany && pickedRows.length ? (
        <div className={h.selBar} data-subs-find-bar>
          <b>{pickedRows.length} picked</b>
          <span>{pickedRows.map((r) => r.name).join(", ").slice(0, 120)}</span>
          <button type="button" className={h.btnPrimary} style={{ marginLeft: "auto" }} disabled={busy !== null} onClick={() => void askPicked()} data-subs-find-ask-picked>
            {busy === "ask-picked" ? "Finding their emails and adding them…" : `Ask ${pickedRows.length === 1 ? "them" : `all ${pickedRows.length}`} for a quote`}
          </button>
          <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.fact}>
      <dt className={s.factLbl}>{label}</dt>
      <dd className={s.factVal}>{value}</dd>
    </div>
  );
}
