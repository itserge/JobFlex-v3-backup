"use client";

// WOOD STUDIO · THE FORM'S PIECES (2026-11-20). A length field that takes what a shop types — 34 1/2, 34.5, 6' 2",
// 19mm — and shows sixteenths; a number field; a segmented choice; a wood picker over the library (and any other wood
// by name). Each commits on Enter or when it loses focus, so a half-typed "34 1/" never reaches the engines.

import * as React from "react";
import { SPECIES, isCustomSpecies, speciesOf } from "@/lib/wood/species";
import { fmtFrac, parseLen } from "@/lib/wood/units";
import s from "./wood-studio.module.css";

export function LenField({ label, value, onChange, min = 0, max = 600, hint, name }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; hint?: string; name?: string }) {
  const [text, setText] = React.useState(fmtFrac(value));
  const [bad, setBad] = React.useState(false);
  // a new value from outside (another field, a template) replaces what is shown — set while rendering, the React way
  const [seen, setSeen] = React.useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(fmtFrac(value));
  }
  const commit = () => {
    const v = parseLen(text);
    if (v === null || v < min || v > max) {
      setBad(true);
      return;
    }
    setBad(false);
    if (Math.abs(v - value) > 1e-6) onChange(v);
    setText(fmtFrac(v));
  };
  return (
    <label className={s.field}>
      <span>{label}</span>
      <input className={s.input} inputMode="decimal" value={text} aria-invalid={bad} data-wood-len={name ?? label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
      {bad ? <small className={s.tRisk}>A length from {fmtFrac(min)} to {fmtFrac(max)} in. — 34 1/2, 34.5 or 2’ 10”.</small> : hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function NumField({ label, value, onChange, min = 0, max = 1e7, step = 1, prefix, suffix, hint, allowEmpty = false, name }: { label: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; prefix?: string; suffix?: string; hint?: string; allowEmpty?: boolean; name?: string }) {
  const [text, setText] = React.useState(value === null ? "" : String(value));
  const [bad, setBad] = React.useState(false);
  const [seen, setSeen] = React.useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value === null ? "" : String(value));
  }
  const commit = () => {
    const t = text.replace(/[$,%\s]/g, "");
    if (!t && allowEmpty) {
      setBad(false);
      if (value !== null) onChange(null);
      return;
    }
    const v = Number(t);
    if (!Number.isFinite(v) || v < min || v > max) {
      setBad(true);
      return;
    }
    setBad(false);
    const r = Math.round(v / step) * step;
    if (r !== value) onChange(Math.round(r * 1e6) / 1e6);
  };
  return (
    <label className={s.field}>
      <span>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {prefix ? <b className={s.soft}>{prefix}</b> : null}
        <input className={s.input} inputMode="decimal" value={text} aria-invalid={bad} data-wood-num={name ?? label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
        {suffix ? <span className={s.soft} style={{ whiteSpace: "nowrap" }}>{suffix}</span> : null}
      </div>
      {bad ? <small className={s.tRisk}>From {min} to {max}.</small> : hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange, label, name }: { value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (v: T) => void; label?: string; name?: string }) {
  return (
    <div className={s.field}>
      {label ? <span>{label}</span> : null}
      <div className={s.seg} role="group" aria-label={label} data-wood-seg={name ?? label}>
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={o.id === value} data-value={o.id} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Pick<T extends string>({ value, options, onChange, label, hint, name }: { value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (v: T) => void; label: string; hint?: string; name?: string }) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <select className={s.select} value={value} data-wood-pick={name ?? label} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Check({ label, checked, onChange, name }: { label: string; checked: boolean; onChange: (v: boolean) => void; name?: string }) {
  return (
    <label className={s.check}>
      <input type="checkbox" checked={checked} data-wood-check={name ?? label} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const GROUPS: Array<{ label: string; ids: string[] }> = [
  { label: "Hardwoods", ids: SPECIES.filter((x) => x.group === "hardwood" && x.origin === "domestic").map((x) => x.id) },
  { label: "Softwoods", ids: SPECIES.filter((x) => x.group === "softwood").map((x) => x.id) },
  { label: "Imported", ids: SPECIES.filter((x) => x.origin === "imported").map((x) => x.id) },
];

/** A wood from the library — or any other by name (then nothing the handbook knows is assumed for it). */
export function WoodPick({ label, value, onChange, allowNone = false, name }: { label: string; value: string | null; onChange: (v: string | null) => void; allowNone?: boolean; name?: string }) {
  const custom = isCustomSpecies(value);
  const [other, setOther] = React.useState(custom ? (value ?? "").slice(7) : "");
  const [typing, setTyping] = React.useState(custom);
  const sel = value === null ? "" : custom || typing ? "__other" : value;
  return (
    <div className={s.field}>
      <span>{label}</span>
      <select className={s.select} value={sel} data-wood-species={name ?? label} onChange={(e) => {
        const v = e.target.value;
        if (v === "__other") return setTyping(true);
        setTyping(false);
        onChange(v === "" ? null : v);
      }}>
        {allowNone ? <option value="">None</option> : null}
        {GROUPS.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.ids.map((id) => (
              <option key={id} value={id}>
                {speciesOf(id)?.name ?? id}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="__other">Another wood…</option>
      </select>
      {typing ? (
        <input className={s.input} placeholder="Its name, e.g. padauk" value={other} onChange={(e) => setOther(e.target.value)} onBlur={() => other.trim() && onChange(`custom:${other.trim()}`)} onKeyDown={(e) => { if (e.key === "Enter" && other.trim()) onChange(`custom:${other.trim()}`); }} />
      ) : null}
    </div>
  );
}

export function Note({ tone, title, children, basis }: { tone: "ok" | "info" | "warn" | "risk"; title: string; children?: React.ReactNode; basis?: string }) {
  const cls = tone === "ok" ? s.tOk : tone === "warn" ? s.tWarn : tone === "risk" ? s.tRisk : s.tInfo;
  return (
    <div className={`${s.note} ${cls}`} data-wood-note={tone}>
      <b>{title}</b>
      {children ? <p>{children}</p> : null}
      {basis ? <small>{basis}</small> : null}
    </div>
  );
}

/** A section's own head (2026-11-25, the owner's design): its name, one line under it, its buttons on the right. */
export function SectionHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className={s.sectHead}>
      <div style={{ minWidth: 0 }}>
        <h2 className={s.sectTitle}>{title}</h2>
        {sub ? <p className={s.sectSub}>{sub}</p> : null}
      </div>
      {children ? <div className={s.headActions}>{children}</div> : null}
    </div>
  );
}

/** A section's two or three views, as underlined words (My woodshop: Equipment · Team · Overhead). */
export function SubTabs<T extends string>({ value, options, onChange, label, name }: { value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (v: T) => void; label: string; name: string }) {
  return (
    <div className={s.subTabs} role="tablist" aria-label={label} data-wood-subtabs={name}>
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={o.id === value} data-wood-subtab={o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Download a text or data URL as a file (the dashboard, not an artifact: a plain link download works here). */
export function download(name: string, data: string, type = "text/plain") {
  const url = data.startsWith("data:") ? data : URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (!data.startsWith("data:")) setTimeout(() => URL.revokeObjectURL(url), 2000);
}
