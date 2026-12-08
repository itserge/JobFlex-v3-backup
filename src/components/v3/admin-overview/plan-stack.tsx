// A PLAN IN A TABLE CELL (2026-11-18) — every admin table that names a subscription's plan prints it through this.
//
// The name is the first line (an ink chip, the small words beside it: "new plans", "3 pages · $129"); the tools on its
// bill are chips under it that wrap onto as many lines as they need, with the extra people last. A compact row shows
// up to four tools, else the first three and "+N"; the full list is the cell's title and, with `all`, the expanded
// card's. Nothing in it is wider than its cell: every chip is capped at the cell and ends in "…" with its own title,
// so the row grows in height and the next column never sits under a plan.

import { planPartsLabel, planToolsShown, type PlanParts } from "@/lib/planParts";
import p from "./plan-stack.module.css";

export function PlanStack({ parts, all = false, title }: { parts: PlanParts; all?: boolean; title?: string }) {
  const full = planPartsLabel(parts);
  return (
    <div className={p.stack} title={title ?? full} data-plan-stack={all ? "all" : ""}>
      <div className={p.head}>
        <span className={`chip ${p.name}`} title={parts.name}>
          {parts.name}
        </span>
        {parts.tag ? <span className={p.tag}>{parts.tag}</span> : null}
      </div>
      <ToolChips tools={parts.tools.map((label) => ({ label }))} extra={parts.extra} all={all} />
    </div>
  );
}

/** The tools as chips, "+N" past four (all of them with `all`); `note` is a word after a tool ("main tool"). */
export function ToolChips({
  tools,
  extra = null,
  all = false,
}: {
  tools: ReadonlyArray<{ label: string; note?: string | null }>;
  extra?: string | null;
  all?: boolean;
}) {
  if (!tools.length && !extra) return null;
  const { shown, hidden } = planToolsShown(tools, all);
  const words = (t: { label: string; note?: string | null }) => (t.note ? `${t.label} (${t.note})` : t.label);
  return (
    <div className={p.tools} data-plan-tools={tools.length}>
      {shown.map((t) => (
        <span key={t.label} className={`chip ${p.tool}${t.note ? ` ${p.noted}` : ""}`} title={words(t)}>
          {t.note ? <span className={p.word}>{t.label}</span> : t.label}
          {t.note ? <> <span className={`${p.word} ${p.note}`}>· {t.note}</span></> : null}
        </span>
      ))}
      {hidden.length ? (
        <span className={`chip ${p.tool} ${p.more}`} title={hidden.map(words).join(", ")} data-plan-more={hidden.length}>
          +{hidden.length}
        </span>
      ) : null}
      {extra ? (
        <span className={`chip ${p.tool} ${p.extra}`} title={extra}>
          {extra}
        </span>
      ) : null}
    </div>
  );
}
