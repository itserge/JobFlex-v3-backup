"use client";

// THE SECTIONS' BAR, A SECTION'S NAME OVER IT, AND THE CONTROL PANEL'S TILES (2026-11-18) — ./project-sections has the
// why, the words and the rules; this is how they are drawn (./project-sections.module.css).

import { useRef, type KeyboardEvent } from "react";
import { SECTION_NAME, type SectionId, type Tile, type Waiting, type WorkSection } from "./project-sections";
import x from "./project-sections.module.css";

/** The bar under the page's head: one tab a section, the number of "Do now" rows waiting in each, sticky under the top bar. */
export function SectionBar({ sections, current, waiting, onPick }: { sections: SectionId[]; current: SectionId; waiting: Record<SectionId, Waiting>; onPick: (id: SectionId) => void }) {
  const tabs = useRef<Partial<Record<SectionId, HTMLButtonElement | null>>>({});
  // The arrows, Home and End move along the tabs, as a tab row should.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = sections.indexOf(current);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? sections.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const id = sections[(to + sections.length) % sections.length];
    onPick(id);
    tabs.current[id]?.focus();
  };
  return (
    <nav className={x.bar} aria-label="Parts of this project" data-project-sections>
      <div className={x.tabs} role="tablist" onKeyDown={onKey}>
        {sections.map((id) => {
          const w = waiting[id];
          const on = id === current;
          return (
            <button
              key={id}
              ref={(el) => {
                tabs.current[id] = el;
              }}
              type="button"
              role="tab"
              id={`pd-tab-${id}`}
              aria-selected={on}
              aria-controls={`pd-sec-${id}`}
              tabIndex={on ? 0 : -1}
              className={[x.tab, on ? x.on : ""].filter(Boolean).join(" ")}
              onClick={() => onPick(id)}
              data-section-tab={id}
            >
              {id === "control" ? (
                <svg className={x.tabIc} viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="7" height="7" />
                  <rect x="13.5" y="3.5" width="7" height="7" />
                  <rect x="3.5" y="13.5" width="7" height="7" />
                  <rect x="13.5" y="13.5" width="7" height="7" />
                </svg>
              ) : null}
              <span>{SECTION_NAME[id]}</span>
              {w.n ? (
                <span className={[x.count, w.tone === "red" ? x.red : x.amber].join(" ")} title={`${w.n} need${w.n === 1 ? "s" : ""} you`} data-section-count={w.n}>
                  {w.n}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** A section's name over it, and a line on what is in it. */
export function SectionHead({ id, about }: { id: SectionId; about: string }) {
  return (
    <header className={x.head}>
      <h2 className={x.title}>{SECTION_NAME[id]}</h2>
      <p className={x.about}>{about}</p>
    </header>
  );
}

/** A section: its own element, shown when its tab is picked; kept in the page while hidden, so what was typed in a card stays. */
export function Section({ id, current, children }: { id: SectionId; current: SectionId; children: React.ReactNode }) {
  return (
    <div className={x.sec} id={`pd-sec-${id}`} role="tabpanel" aria-labelledby={`pd-tab-${id}`} hidden={id !== current} data-project-section={id}>
      {children}
    </div>
  );
}

/** The control panel's tiles: every other section in a few lines, each one opening it — under the project's verdict
 *  in one line (the Overview's own: "At risk · 3 days behind · $72,000 over budget"), when there is one. */
export function ControlTiles({ tiles, onOpen, title, verdict }: { tiles: Tile[]; onOpen: (id: WorkSection) => void; title: string; verdict?: { tone: "red" | "amber" | "green"; word: string; line: string } | null }) {
  if (!tiles.length) return null;
  return (
    <section className={x.panel} aria-label={title} data-project-control>
      <div className={x.panelHead}>
        {verdict ? (
          <h3 className={x.panelTitle} data-control-verdict={verdict.tone}>
            <span className={[x.verdict, x[`v_${verdict.tone}`]].join(" ")}>{verdict.word}</span>
            {verdict.line ? <span className={x.verdictLine}>{verdict.line}</span> : null}
          </h3>
        ) : (
          <h3 className={x.panelTitle}>{title}</h3>
        )}
      </div>
      <div className={x.grid}>
        {tiles.map((t) => (
          <button key={t.id} type="button" className={[x.tile, x[`t_${t.tone}`]].join(" ")} onClick={() => onOpen(t.id)} data-control-tile={t.id} data-tile-tone={t.tone}>
            <span className={x.tileTop}>
              <span className={x.tileName}>{t.name}</span>
              <span className={x.tileState}>{t.state}</span>
            </span>
            <span className={x.tileHead}>{t.headline}</span>
            {t.bar != null ? (
              <span className={x.tileBar} aria-hidden="true">
                <i style={{ width: `${t.bar}%` }} />
              </span>
            ) : null}
            {t.todo ? <span className={[x.tileTodo, t.todoTone === "amber" ? x.todo_amber : ""].filter(Boolean).join(" ")}>{t.todo}</span> : null}
            {t.lines.map((l) => (
              <span key={l} className={x.tileLine}>
                {l}
              </span>
            ))}
            <span className={x.tileOpen}>
              Open {t.name.toLowerCase()}
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
