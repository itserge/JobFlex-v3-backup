"use client";

// WOOD STUDIO (2026-11-20, admin test — app/dashboard/wood-studio). One page, seven sections: Design (the brief, the
// three concepts, the parametric form beside the 3D), Cut list & drawings, Build plan, Profit, My woodshop, Wood
// inventory, Wood library. Every number on every section comes from one plan (lib/wood/plan planProject), computed
// in the browser from the design, the shop and the inventory each time any of them changes. The server keeps the
// shop, the inventory and the projects with their revisions (actions/woodStudio).

import * as React from "react";
import { produce } from "immer";
import { cleanDesign, designSummary, TEMPLATES, templateOf, USE_SIZES, type WoodDesign, type TableUse, type Extra } from "@/lib/wood/design";
import type { ShopProfile } from "@/lib/wood/machines";
import type { Inventory } from "@/lib/wood/inventory";
import { planProject, conceptsFor, type Concept } from "@/lib/wood/plan";
import type { Brief } from "@/lib/wood/brief";
import { FINISHES, GLUES, EPOXIES, finishOf } from "@/lib/wood/consumables";
import { hardnessWord, speciesName, speciesOf } from "@/lib/wood/species";
import { stabilityWord } from "@/lib/wood/movement";
import { JOINT_LABEL } from "@/lib/wood/joinery";
import { fmtIn, money, pctWords, roundTo } from "@/lib/wood/units";
import type { ProjectRow, WoodProject } from "@/lib/wood/store";
import { deleteWoodProject, readWoodBrief, saveWoodInventory, saveWoodProject, saveWoodShop } from "@/actions/woodStudio";
import { sampleShop } from "@/lib/wood/machineCatalog";
import { Wood3D, type Backdrop, type Wood3DHandle } from "./wood-3d";
import { Check, LenField, Note, NumField, Pick, Seg, WoodPick, download } from "./wood-fields";
import { BuildTab, CutTab, ProfitTab } from "./wood-sections";
import { InventoryTab, LibraryTab, ShopTab } from "./wood-shop";
import s from "./wood-studio.module.css";

type Tab = "design" | "cut" | "build" | "profit" | "shop" | "inventory" | "library";
type Meta = { id: string | null; title: string; rev: number; revisions: WoodProject["revisions"]; actuals: WoodProject["actuals"]; estLaborHours: number | null };

export type Update = (fn: (d: WoodDesign) => void) => void;

function useSaver<T>(initial: T, save: (v: T) => Promise<{ ok: boolean; error?: string }>): [T, (v: T) => void, string] {
  const [value, setValue] = React.useState(initial);
  const [status, setStatus] = React.useState("");
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const set = React.useCallback((v: T) => {
    setValue(v);
    setStatus("Saving…");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await save(v).catch(() => ({ ok: false, error: "Could not save. Check the connection." }));
      setStatus(r.ok ? "Saved" : r.error ?? "Could not save");
    }, 900);
  }, [save]);
  return [value, set, status];
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "design", label: "Design" },
  { id: "cut", label: "Cut list & drawings" },
  { id: "build", label: "Build plan" },
  { id: "profit", label: "Profit" },
  { id: "shop", label: "My woodshop" },
  { id: "inventory", label: "Wood inventory" },
  { id: "library", label: "Wood library" },
];

/** The design being worked on is kept in this tab's session storage: the dashboard rebuilds the page when the window
 *  crosses the phone width (or on a refresh), and unsaved work must come back with it. Per browser tab, never shared. */
const DRAFT_KEY = "jobflex:wood-studio:draft";
type Draft = { id: string | null; design: WoodDesign; tab: Tab; at: number };

function readDraft(id: string | null): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    return d && d.id === id && d.design ? { ...d, design: cleanDesign(d.design) } : null;
  } catch {
    return null;
  }
}

export function WoodStudio({ initialShop, initialInventory, initialProjects, opened }: { initialShop: ShopProfile; initialInventory: Inventory; initialProjects: ProjectRow[]; opened: WoodProject | null }) {
  const [tab, setTab] = React.useState<Tab>("design");
  const [shop, setShop, shopStatus] = useSaver(initialShop, React.useCallback((v: ShopProfile) => saveWoodShop(v), []));
  const [inv, setInv, invStatus] = useSaver(initialInventory, React.useCallback((v: Inventory) => saveWoodInventory(v), []));
  const [projects, setProjects] = React.useState(initialProjects);
  const [meta, setMeta] = React.useState<Meta>({ id: opened?.id ?? null, title: opened?.title ?? "", rev: opened?.rev ?? 0, revisions: opened?.revisions ?? [], actuals: opened?.actuals ?? null, estLaborHours: opened?.estLaborHours ?? null });
  const [design, setDesign] = React.useState<WoodDesign>(() => (opened ? cleanDesign(opened.design) : templateOf("dining-classic")!.make()));
  const [savedJson, setSavedJson] = React.useState(() => (opened ? JSON.stringify(cleanDesign(opened.design)) : ""));
  const [saving, setSaving] = React.useState(false);
  const [msg, setMsg] = React.useState<{ tone: "ok" | "risk"; text: string } | null>(null);
  const [showProjects, setShowProjects] = React.useState(false);
  const plan = React.useMemo(() => planProject(design, shop, inv, meta.id), [design, shop, inv, meta.id]);
  const labels = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const p of plan.cut.pieces) if (!m.has(p.partId)) m.set(p.partId, p.label.replace(/\d+$/, ""));
    return m;
  }, [plan]);
  const update: Update = React.useCallback((fn) => setDesign((d) => cleanDesign(produce(d, fn))), []);
  const dirty = JSON.stringify(plan.design) !== savedJson;
  // bring back unsaved work after the page was rebuilt (read once, after the first paint, so the server's markup matches)
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (restored.current) return;
    // the browser's storage is read once the page is on screen, and its answer applied on the next frame
    const id = requestAnimationFrame(() => {
      restored.current = true;
      const d = readDraft(opened?.id ?? null);
      if (!d) return;
      if (JSON.stringify(d.design) !== JSON.stringify(cleanDesign(opened?.design ?? templateOf("dining-classic")!.make()))) setDesign(d.design);
      setTab(d.tab);
    });
    return () => cancelAnimationFrame(id);
  }, [opened]);
  React.useEffect(() => {
    if (!restored.current) return;
    try {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id: meta.id, design, tab, at: Date.now() } satisfies Draft));
    } catch {
      /* private mode or storage off: the work is only lost on a rebuild */
    }
  }, [design, tab, meta.id]);

  const save = async (note = "") => {
    setSaving(true);
    setMsg(null);
    const r = await saveWoodProject({ id: meta.id, title: meta.title || design.title, design, note }).catch(() => ({ ok: false as const, error: "Could not save. Check the connection." }));
    setSaving(false);
    if (!r.ok) return setMsg({ tone: "risk", text: r.error });
    setMeta((m) => ({ ...m, id: r.project.id, title: r.project.title, rev: r.project.rev, revisions: r.project.revisions }));
    setSavedJson(JSON.stringify(r.project.design));
    setProjects(r.projects);
    try {
      window.history.replaceState(null, "", `?p=${r.project.id}`);
    } catch {
      /* the address stays */
    }
    setMsg({ tone: "ok", text: `Saved · revision ${r.project.rev}` });
  };
  const startNew = (id: string) => {
    const t = templateOf(id);
    if (!t) return;
    if (dirty && !window.confirm("Start a new design? The changes to this one are not saved.")) return;
    setDesign(t.make());
    setMeta({ id: null, title: "", rev: 0, revisions: [], actuals: null, estLaborHours: null });
    setSavedJson("");
    try {
      window.history.replaceState(null, "", "?");
    } catch {
      /* fine */
    }
    setTab("design");
  };

  const blocked = plan.ready.blocked.length;
  const confirm = plan.ready.confirm.length;
  return (
    <div className={s.root} data-nest="" data-wood-studio="">
      <header className={s.head}>
        <div className={s.brand}>
          <span className={s.mark} aria-hidden="true">
            <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="1.5" /><path d="M3 10.5c3.2 0 4.6-1.6 7.6-1.6S16 11.6 21 10.8" /><path d="M3 14.6c2.6 0 5-1 8-1s5.2 1.6 10 1" /></svg>
          </span>
          <div style={{ minWidth: 0 }}>
            <span className={s.kicker}>Wood Studio · {meta.id ? `revision ${meta.rev}` : "new design"} {dirty ? "· not saved" : ""}</span>
            <h1 className={s.title}>{meta.title || design.title}</h1>
          </div>
          <span className={`${s.stamp} ${s.stampTest}`}>Admin test</span>
        </div>
        <div className={s.headActions}>
          <button type="button" className={s.btn} onClick={() => setShowProjects((v) => !v)} aria-expanded={showProjects} data-wood-projects-toggle="">
            Projects ({projects.length})
          </button>
          <select className={s.select} style={{ width: "auto", maxWidth: 230 }} value="" aria-label="New design from a template" data-wood-new="" onChange={(e) => e.target.value && startNew(e.target.value)}>
            <option value="">New design…</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <button type="button" className={`${s.btn} ${s.primary}`} disabled={saving || (!dirty && !!meta.id)} onClick={() => save()} data-wood-save="">
            {saving ? "Saving…" : meta.id && !dirty ? "Saved" : "Save"}
          </button>
        </div>
      </header>
      {msg ? <Note tone={msg.tone} title={msg.text} /> : null}
      {showProjects ? <ProjectsCard projects={projects} meta={meta} setProjects={setProjects} onOpen={(id) => (window.location.href = `/dashboard/wood-studio?p=${id}`)} restore={(n) => {
        const r = meta.revisions.find((x) => x.n === n);
        if (r) setDesign(cleanDesign(r.design));
      }} /> : null}

      <nav className={s.tabs} role="tablist" aria-label="Wood Studio sections" data-wood-tabs="">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} data-wood-tab={t.id} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === "build" && (blocked || confirm) ? <span className={`${s.count} ${blocked ? s.warn : ""}`}>{blocked ? `${blocked} blocked` : `${confirm} to confirm`}</span> : null}
            {t.id === "profit" && plan.money.profit !== null ? <span className={`${s.count} ${plan.money.profit < 0 ? s.warn : ""}`}>{plan.money.margin !== null ? pctWords(plan.money.margin, 0) : money(plan.money.profit)}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "design" ? <DesignTab design={design} update={update} plan={plan} labels={labels} shop={shop} setShop={setShop} inv={inv} meta={meta} setMeta={setMeta} setDesign={setDesign} goShop={() => setTab("shop")} /> : null}
      {tab === "cut" ? <CutTab plan={plan} inv={inv} setInv={setInv} meta={meta} invStatus={invStatus} /> : null}
      {tab === "build" ? <BuildTab plan={plan} shop={shop} labels={labels} /> : null}
      {tab === "profit" ? <ProfitTab plan={plan} shop={shop} setShop={setShop} inv={inv} update={update} meta={meta} setMeta={setMeta} shopStatus={shopStatus} /> : null}
      {tab === "shop" ? <ShopTab shop={shop} setShop={setShop} status={shopStatus} plan={plan} /> : null}
      {tab === "inventory" ? <InventoryTab inv={inv} setInv={setInv} status={invStatus} plan={plan} meta={meta} /> : null}
      {tab === "library" ? <LibraryTab design={design} update={update} shop={shop} inv={inv} /> : null}
    </div>
  );
}

function ProjectsCard({ projects, meta, setProjects, onOpen, restore }: { projects: ProjectRow[]; meta: Meta; setProjects: (p: ProjectRow[]) => void; onOpen: (id: string) => void; restore: (n: number) => void }) {
  return (
    <section className={s.card} data-wood-project-list="">
      <div className={s.cardHead}>
        <h2>Projects</h2>
        <span className={s.label}>{projects.length} saved</span>
      </div>
      {projects.length ? (
        <div className={s.tableWrap}>
          <table className={s.t}>
            <thead>
              <tr><th>Project</th><th>What</th><th className={s.r}>Revision</th><th>Saved</th><th /></tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.title}</b>{p.built ? <span className={`${s.stamp} ${s.tOk}`} style={{ marginLeft: 8 }}>Built</span> : null}</td>
                  <td className={s.soft}>{p.summary}</td>
                  <td className={s.r}>{p.rev}</td>
                  <td className={s.soft}>{new Date(p.updatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {p.id === meta.id ? <span className={s.label}>Open</span> : <button type="button" className={`${s.btn} ${s.small}`} onClick={() => onOpen(p.id)}>Open</button>}{" "}
                    <button type="button" className={`${s.btn} ${s.small} ${s.danger}`} onClick={async () => {
                      if (!window.confirm(`Delete “${p.title}” and every revision of it?`)) return;
                      const r = await deleteWoodProject(p.id);
                      if (r.ok) setProjects(r.projects);
                    }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className={s.hint}>Nothing saved yet: design something and press Save.</p>}
      {meta.revisions.length > 1 ? (
        <>
          <div className={s.rule} />
          <h3>This project’s revisions</h3>
          <div className={s.tableWrap}>
            <table className={s.t}>
              <thead><tr><th className={s.r}>#</th><th>Saved</th><th>By</th><th>What</th><th>Note</th><th /></tr></thead>
              <tbody>
                {[...meta.revisions].reverse().map((r, i, all) => {
                  const prev = all[i + 1]?.design;
                  return (
                    <tr key={r.n}>
                      <td className={s.r}>{r.n}</td>
                      <td className={s.soft}>{new Date(r.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td className={s.soft}>{r.by ?? "—"}</td>
                      <td>{prev ? revisionDiff(prev, r.design) : designSummary(r.design)}</td>
                      <td className={s.soft}>{r.note}</td>
                      <td><button type="button" className={`${s.btn} ${s.small}`} onClick={() => restore(r.n)}>Open this one</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={s.hint}>Opening an older revision puts it in the editor; saving it then makes it the newest revision — nothing is overwritten.</p>
        </>
      ) : null}
    </section>
  );
}

/** What changed between two revisions, in words. */
export function revisionDiff(a: WoodDesign, b: WoodDesign): string {
  const out: string[] = [];
  const cmp = (label: string, x: unknown, y: unknown, f: (v: unknown) => string = String) => {
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${label} ${f(x)} → ${f(y)}`);
  };
  cmp("wood", a.species, b.species, (v) => speciesName(String(v)));
  cmp("finish", a.finish, b.finish, (v) => finishOf(String(v)).name.split(" (")[0]);
  cmp("price", a.sell.price, b.sell.price, (v) => (v === null ? "none" : money(Number(v))));
  if (b.kind === "table") {
    cmp("size", [a.table.lengthIn, a.table.widthIn, a.table.heightIn], [b.table.lengthIn, b.table.widthIn, b.table.heightIn], (v) => (v as number[]).join(" × "));
    cmp("top", a.table.top.thickIn, b.table.top.thickIn, (v) => fmtIn(Number(v)));
    cmp("base", a.table.base.style, b.table.base.style);
    cmp("legs", a.table.legs.style, b.table.legs.style);
    cmp("leg joint", a.table.joints.leg, b.table.joints.leg);
  } else if (b.kind === "board") cmp("board", [a.board.lengthIn, a.board.widthIn, a.board.grain], [b.board.lengthIn, b.board.widthIn, b.board.grain], (v) => (v as unknown[]).join(" × "));
  else cmp("box", [a.box.lengthIn, a.box.widthIn, a.box.heightIn, a.box.corner], [b.box.lengthIn, b.box.widthIn, b.box.heightIn, b.box.corner], (v) => (v as unknown[]).join(" × "));
  if (a.kind !== b.kind) out.unshift(`now a ${b.kind}`);
  return out.length ? out.slice(0, 4).join("; ") : "small changes";
}

// ── Design ───────────────────────────────────────────────────────────────────────────────────────────────────

type DesignProps = { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject>; labels: Map<string, string>; shop: ShopProfile; setShop: (s: ShopProfile) => void; inv: Inventory; meta: Meta; setMeta: React.Dispatch<React.SetStateAction<Meta>>; setDesign: (d: WoodDesign) => void; goShop: () => void };

function DesignTab(p: DesignProps) {
  const { design, update, plan, labels } = p;
  const view = React.useRef<Wood3DHandle>(null);
  const [explode, setExplode] = React.useState(0);
  const [photo, setPhoto] = React.useState(false);
  const [backdrop, setBackdrop] = React.useState<Backdrop>("studio");
  const [picked, setPicked] = React.useState<string | null>(null);
  const m = plan.money;
  const own = plan.cut.boards.filter((b) => b.source === "stock").length;
  const size = design.kind === "table" ? `${design.table.top.shape === "round" ? `${fmtIn(design.table.lengthIn)} round` : `${roundTo(design.table.lengthIn, 2)} × ${roundTo(design.table.widthIn, 2)}`} × ${roundTo(design.table.heightIn, 2)} in.` : design.kind === "board" ? `${design.board.lengthIn} × ${design.board.widthIn} × ${design.board.thickIn} in.` : `${design.box.lengthIn} × ${design.box.widthIn} × ${design.box.heightIn} in.`;
  const risks = plan.checks.filter((c) => c.tone === "risk" || c.tone === "warn").slice(0, 3);
  const pickedPart = picked ? plan.model.parts.find((x) => x.id === picked || x.panel === picked) : null;
  return (
    <div className={s.studio}>
      <div className={s.form}>
        {!p.shop.machines.length ? (
          <section className={s.card} data-wood-empty-shop="">
            <div className={s.cardHead}><h2>Your woodshop is empty</h2></div>
            <p className={s.soft}>Every plan is made for the machines you really have — with none entered, every step says what it would need. Add yours, or try the studio with a sample hobby shop first.</p>
            <div className={s.headActions}>
              <button type="button" className={`${s.btn} ${s.primary}`} onClick={p.goShop}>Set up my woodshop</button>
              <button type="button" className={s.btn} data-wood-sample-shop="" onClick={() => p.setShop(sampleShop(p.shop))}>Try a sample shop</button>
            </div>
          </section>
        ) : null}
        <BriefCard {...p} />
        <PieceCard design={design} update={update} />
        {design.kind === "table" ? <TableCards design={design} update={update} plan={plan} /> : null}
        {design.kind === "board" ? <BoardCard design={design} update={update} /> : null}
        {design.kind === "box" ? <BoxCard design={design} update={update} /> : null}
        <JointCard plan={plan} design={design} update={update} />
        <WoodCard design={design} update={update} plan={plan} />
        <PriceCard design={design} update={update} plan={plan} />
      </div>
      <div className={s.viewer}>
        <div style={{ position: "relative" }}>
          <Wood3D ref={view} model={plan.model} design={plan.design} labels={labels} explode={explode} backdrop={backdrop} quality={photo ? "photo" : "work"} onPick={setPicked} ariaLabel={`${design.title} in 3D`} />
          <div className={s.stageBar}>
            <button type="button" className={s.stageBtn} aria-pressed={explode > 0} data-wood-explode="" onClick={() => setExplode((v) => (v > 0 ? 0 : 1))}>{explode > 0 ? "Put together" : "Pull apart"}</button>
            <button type="button" className={s.stageBtn} aria-pressed={photo} data-wood-photo-mode="" onClick={() => setPhoto((v) => !v)}>Photo mode</button>
            {photo ? (["studio", "warm", "dark"] as Backdrop[]).map((b) => <button key={b} type="button" className={s.stageBtn} aria-pressed={backdrop === b} onClick={() => setBackdrop(b)}>{b}</button>) : null}
            <button type="button" className={s.stageBtn} onClick={() => view.current?.reset()}>Reset view</button>
            <button type="button" className={s.stageBtn} data-wood-snap="" onClick={() => {
              const url = view.current?.photo(photo ? 3 : 2);
              if (url) download(`${(design.title || "wood-studio").replace(/[^\w-]+/g, "-").toLowerCase()}.png`, url);
            }}>Save picture</button>
          </div>
        </div>
        <div className={s.facts} data-wood-facts="">
          <div className={s.fact}><span>Size</span><b>{size}</b></div>
          <div className={s.fact}><span>Wood</span><b>{roundTo(plan.cut.chargedBf, 1)} bd ft</b><span>{[own ? `${own} of your boards` : plan.cut.boards.length ? "all to buy" : "", plan.cut.unplaced.some((u) => u.piece.fromSlab) ? `${plan.cut.unplaced.filter((u) => u.piece.fromSlab).length} slab${plan.cut.unplaced.filter((u) => u.piece.fromSlab).length === 1 ? "" : "s"} to buy` : ""].filter(Boolean).join(" · ")}</span></div>
          <div className={s.fact}><span>Labor · elapsed</span><b>{roundTo(m.laborHours, 1)} h</b><span>{plan.sched.days} days</span></div>
          <div className={s.fact}><span>Cost · margin</span><b data-wood-cost="">{money(m.totalCost)}</b><span className={m.profit !== null && m.profit < 0 ? s.tRisk : undefined}>{m.margin !== null ? `margin ${pctWords(m.margin)}` : "no price yet"}{m.complete ? "" : " · incomplete"}</span></div>
        </div>
        {pickedPart ? (
          <div className={s.card} style={{ gap: 6 }} data-wood-picked="">
            <div className={s.cardHead}><h3>{labels.get(pickedPart.id) ? `${labels.get(pickedPart.id)} · ` : ""}{pickedPart.name}</h3><button type="button" className={s.quiet} onClick={() => setPicked(null)}>Close</button></div>
            <p className={s.soft}>{pickedPart.qty} × {fmtIn(pickedPart.t)} × {fmtIn(pickedPart.w)} × {fmtIn(pickedPart.l)} · {pickedPart.material === "steel" ? "steel (bought)" : speciesName(pickedPart.species)}{pickedPart.lam ? ` · glued up from ${pickedPart.lam.layers} layers of ${fmtIn(pickedPart.lam.layerT)}` : ""}</p>
            {pickedPart.note ? <p className={s.hint}>{pickedPart.note}</p> : null}
          </div>
        ) : null}
        {plan.model.notes.map((n) => <p key={n} className={s.hint}>{n}</p>)}
        {risks.map((c) => <Note key={c.id} tone={c.tone === "risk" ? "risk" : "warn"} title={c.title}>{c.text}</Note>)}
        <p className={s.hint}>The picture is drawn from the same parts the cut list cuts. Real wood varies: the grain and colour of the finished piece will differ from the picture.</p>
      </div>
    </div>
  );
}

function BriefCard({ shop, setShop, inv, meta, setDesign, design }: DesignProps) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [brief, setBrief] = React.useState<Brief | null>(null);
  const [by, setBy] = React.useState<"rules" | "rules+ai">("rules");
  const [concepts, setConcepts] = React.useState<Concept[] | null>(null);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const read = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const r = await readWoodBrief(text).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) return;
    setBrief(r.brief);
    setBy(r.by);
    setConcepts(conceptsFor(r.brief, shop, inv, meta.id).concepts);
    setChosen(null);
  };
  const rateMissing = brief?.laborRate !== null && brief?.laborRate !== undefined && shop.workers.some((w) => w.rate === null);
  return (
    <section className={s.card} data-wood-brief="">
      <div className={s.cardHead}>
        <h2><span className={s.num}>AI</span>Describe it</h2>
        <span className={s.label}>{by === "rules+ai" ? "read with AI" : "plain-words reader"}</span>
      </div>
      <label className={s.field}>
        <span>What do you want to make?</span>
        <textarea className={s.textarea} value={text} data-wood-brief-text="" placeholder="A walnut dining table for six. Three designs using my materials and tools. I want to sell it for $1,000; my labor costs $40 an hour." onChange={(e) => setText(e.target.value)} />
      </label>
      <div className={s.headActions}>
        <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy || !text.trim()} onClick={read} data-wood-brief-go="">{busy ? "Reading…" : "Design it"}</button>
        <span className={s.hint}>The AI only reads your words; every design, size and price is worked out by the studio’s own engines from your shop and your wood.</span>
      </div>
      {brief ? (
        <div className={s.chips} data-wood-brief-heard="">
          {brief.heard.length ? brief.heard.map((h) => <span key={h} className={s.chip}>{h.replace(/^[a-z-]+$/, (x) => speciesOf(x)?.name ?? (USE_SIZES[x as TableUse]?.label ?? x))}</span>) : <span className={s.hint}>Nothing specific heard — starting from the usual sizes.</span>}
        </div>
      ) : null}
      {rateMissing ? (
        <div className={s.headActions}>
          <button type="button" className={`${s.btn} ${s.small}`} onClick={() => setShop({ ...shop, workers: shop.workers.map((w) => (w.rate === null ? { ...w, rate: brief!.laborRate } : w)) })}>Keep ${brief!.laborRate} an hour as your labor cost</button>
        </div>
      ) : null}
      {concepts ? (
        <div className={s.concepts} data-wood-concepts="">
          {concepts.map((c) => {
            const m = c.plan.money;
            return (
              <button key={c.id} type="button" className={s.concept} aria-pressed={chosen === c.id} data-wood-concept={c.id} onClick={() => { setDesign(c.design); setChosen(c.id); }}>
                <h3>{c.name}</h3>
                <span className={s.soft} style={{ fontSize: 12.5 }}>{c.pitch}</span>
                <span className={s.mono}>{designSummary(c.design)}</span>
                <span className={s.money}>
                  <span>Cost <b>{money(m.totalCost)}</b></span>
                  <span>{m.profit !== null ? <>Profit <b className={m.profit < 0 ? s.tRisk : s.tOk}>{money(m.profit)}</b></> : "no price"}</span>
                  <span>{roundTo(m.laborHours, 1)} h · {c.plan.sched.days} days</span>
                </span>
                <span className={c.plan.ready.ready ? s.tOk : c.plan.ready.blocked.length ? s.tRisk : s.tWarn} style={{ fontSize: 12, fontWeight: 800 }}>
                  {c.plan.ready.ready ? "Your shop can build it" : c.plan.ready.blocked.length ? `${c.plan.ready.blocked.length} step${c.plan.ready.blocked.length === 1 ? "" : "s"} need a tool you don't have` : `${c.plan.ready.confirm.length} figure${c.plan.ready.confirm.length === 1 ? "" : "s"} to confirm`}
                </span>
                {c.uses.length ? <ul>{c.uses.slice(0, 3).map((u) => <li key={u}>{u}</li>)}</ul> : null}
                {c.challenges.length ? <ul>{c.challenges.slice(0, 2).map((u) => <li key={u} className={s.tRisk}>{u}</li>)}</ul> : null}
                <span className={s.label}>{chosen === c.id ? "In the editor" : "Use this design"}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {concepts && chosen && design ? <p className={s.hint}>Everything below now edits this design; the 3D, the cut list, the plan and the price follow every change.</p> : null}
    </section>
  );
}

function PieceCard({ design, update }: { design: WoodDesign; update: Update }) {
  return (
    <section className={s.card}>
      <div className={s.cardHead}><h2><span className={s.num}>1</span>The piece</h2></div>
      <Seg label="What it is" name="kind" value={design.kind} options={[{ id: "table", label: "Table" }, { id: "board", label: "Cutting board" }, { id: "box", label: "Box" }]} onChange={(v) => update((d) => { d.kind = v; d.title = v === "table" ? USE_SIZES[d.table.use].label : v === "board" ? "Cutting board" : "Keepsake box"; if (v === "board") { d.finish = "howard-bbc"; d.glue = "titebond-3"; } })} />
      <label className={s.field}>
        <span>Name</span>
        <input className={s.input} value={design.title} data-wood-title="" onChange={(e) => update((d) => { d.title = e.target.value; })} />
      </label>
    </section>
  );
}

function TableCards({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const t = design.table;
  const leg = t.base.style === "legs";
  return (
    <>
      <section className={s.card} data-wood-card="size">
        <div className={s.cardHead}><h2><span className={s.num}>2</span>Size and top</h2></div>
        <Pick label="Kind of table" name="use" value={t.use} options={(Object.keys(USE_SIZES) as TableUse[]).map((u) => ({ id: u, label: USE_SIZES[u].label }))} onChange={(v) => update((d) => {
          const z = USE_SIZES[v];
          d.table.use = v;
          d.table.lengthIn = z.lengthIn; d.table.widthIn = z.widthIn; d.table.heightIn = z.heightIn; d.table.top.thickIn = z.thickIn;
          d.table.legs.sizeIn = z.legIn; d.table.legs.taperToIn = z.taperIn; d.table.legs.insetIn = z.insetIn; d.table.aprons.heightIn = z.apronIn;
          d.title = z.label;
        })} />
        <div className={s.row3}>
          <LenField label={t.top.shape === "round" ? "Diameter" : "Length"} name="length" value={t.lengthIn} min={12} max={144} onChange={(v) => update((d) => { d.table.lengthIn = v; })} />
          {t.top.shape !== "round" ? <LenField label="Width" name="width" value={t.widthIn} min={10} max={60} onChange={(v) => update((d) => { d.table.widthIn = v; })} /> : <span />}
          <LenField label="Height" name="height" value={t.heightIn} min={12} max={44} onChange={(v) => update((d) => { d.table.heightIn = v; })} />
        </div>
        <Seg label="The top" name="top-kind" value={t.top.kind} options={[{ id: "boards", label: "Glued boards" }, { id: "slab", label: "Live-edge slab" }, { id: "river", label: "River (epoxy)" }]} onChange={(v) => update((d) => { d.table.top.kind = v; if (v !== "boards") d.table.top.shape = "rect"; if (v === "river" && d.table.top.thickIn < 1.25) d.table.top.thickIn = 1.5; })} />
        <div className={s.row2}>
          <LenField label="Top thickness" name="top-thick" value={t.top.thickIn} min={0.5} max={4} onChange={(v) => update((d) => { d.table.top.thickIn = v; })} />
          <Pick label="Edge" name="edge" value={t.top.edge} options={[{ id: "square", label: "Square" }, { id: "eased", label: "Eased" }, { id: "roundover", label: "Round-over" }, { id: "chamfer", label: "Chamfer" }, { id: "underbevel", label: "Bevel underneath" }]} onChange={(v) => update((d) => { d.table.top.edge = v; })} />
        </div>
        {t.top.kind === "boards" ? (
          <>
            <Seg label="Shape" name="shape" value={t.top.shape} options={[{ id: "rect", label: "Square corners" }, { id: "rounded", label: "Rounded" }, { id: "oval", label: "Oval" }, { id: "round", label: "Round" }]} onChange={(v) => update((d) => { d.table.top.shape = v; if (v === "round") d.table.widthIn = d.table.lengthIn; })} />
            <div className={s.row2}>
              {t.top.shape === "rounded" ? <LenField label="Corner radius" value={t.top.cornerIn} min={0} max={12} onChange={(v) => update((d) => { d.table.top.cornerIn = v; })} /> : null}
              <NumField label="Boards across" name="boards" value={t.top.boards || null} allowEmpty min={1} max={24} hint={t.top.boards ? "Your choice." : plan.model.topBoards?.why ?? ""} onChange={(v) => update((d) => { d.table.top.boards = v ?? 0; })} />
              <Pick label="Grain" name="sawn" value={t.top.sawn} options={[{ id: "flat", label: "Flat-sawn" }, { id: "quarter", label: "Quartersawn" }, { id: "rift", label: "Rift-sawn" }, { id: "mixed", label: "Mixed" }]} onChange={(v) => update((d) => { d.table.top.sawn = v; })} />
            </div>
            {t.top.shape !== "round" && t.top.shape !== "oval" ? <Check label="Breadboard ends" name="breadboard" checked={t.top.breadboard} onChange={(v) => update((d) => { d.table.top.breadboard = v; })} /> : null}
          </>
        ) : null}
        {t.top.kind === "river" ? (
          <>
            <div className={s.row2}>
              <LenField label="River narrowest" value={t.top.river.minIn} min={0.5} max={30} onChange={(v) => update((d) => { d.table.top.river.minIn = v; })} />
              <LenField label="River widest" value={t.top.river.maxIn} min={0.5} max={36} onChange={(v) => update((d) => { d.table.top.river.maxIn = v; })} />
            </div>
            <Pick label="Epoxy" name="epoxy" value={t.top.river.epoxy} options={EPOXIES.filter((e) => e.use === "deep").map((e) => ({ id: e.id, label: `${e.name} — up to ${e.maxLayerIn} in. a layer` }))} onChange={(v) => update((d) => { d.table.top.river.epoxy = v; })} />
            <div className={s.row3}>
              <label className={s.field}><span>Colour</span><input type="color" className={s.input} style={{ padding: 2 }} value={t.top.river.color} onChange={(e) => update((d) => { d.table.top.river.color = e.target.value; })} /></label>
              <NumField label="Cloudy" value={Math.round(t.top.river.opacity * 100)} min={0} max={100} suffix="%" onChange={(v) => update((d) => { d.table.top.river.opacity = (v ?? 0) / 100; })} />
              <div className={s.field}><span>Shape</span><button type="button" className={s.btn} onClick={() => update((d) => { d.table.top.river.seed = (d.table.top.river.seed * 7 + 3) % 9973; })}>New river</button></div>
            </div>
            <Check label="Live outer edges too" checked={t.top.river.liveOuter} onChange={(v) => update((d) => { d.table.top.river.liveOuter = v; })} />
            {plan.model.river ? <p className={s.hint}>River {roundTo(plan.model.river.minIn, 1)}–{roundTo(plan.model.river.maxIn, 1)} in. wide, {roundTo(plan.model.river.areaSqIn / 144, 2)} sq ft: {roundTo((plan.model.river.volumeCuIn * 1.1) / 231, 2)} gal of epoxy with a tenth to spare.</p> : null}
          </>
        ) : null}
        {t.top.kind === "slab" ? <div><button type="button" className={s.btn} onClick={() => update((d) => { d.table.top.slabSeed = (d.table.top.slabSeed * 7 + 5) % 9973; })}>Another slab outline</button></div> : null}
      </section>
      <section className={s.card} data-wood-card="base">
        <div className={s.cardHead}><h2><span className={s.num}>3</span>Base</h2></div>
        <Seg label="Base" name="base" value={t.base.style} options={[{ id: "legs", label: "Legs" }, { id: "trestle", label: "Trestle" }, { id: "pedestal", label: "Pedestal" }, { id: "metal-u", label: "Steel U" }, { id: "metal-x", label: "Steel X" }]} onChange={(v) => update((d) => { d.table.base.style = v; if (v === "pedestal") d.table.aprons.on = false; if (v === "legs" && !d.table.aprons.on) d.table.aprons.on = true; })} />
        {leg ? (
          <>
            <Seg label="Legs" name="legs" value={t.legs.style} options={[{ id: "straight", label: "Straight" }, { id: "tapered", label: "Tapered" }, { id: "splayed", label: "Angled (splayed)" }]} onChange={(v) => update((d) => { d.table.legs.style = v; })} />
            <div className={s.row3}>
              <LenField label="Leg size" name="leg-size" value={t.legs.sizeIn} min={1} max={6} onChange={(v) => update((d) => { d.table.legs.sizeIn = v; })} />
              {t.legs.style === "tapered" ? <LenField label="Tapers to" value={t.legs.taperToIn} min={0.5} max={6} onChange={(v) => update((d) => { d.table.legs.taperToIn = v; })} /> : null}
              {t.legs.style === "splayed" ? <NumField label="Splay" value={t.legs.splayDeg} min={0} max={20} step={0.5} suffix="°" onChange={(v) => update((d) => { d.table.legs.splayDeg = v ?? 0; })} /> : null}
              <LenField label="Set in from the edge" value={t.legs.insetIn} min={0} max={18} onChange={(v) => update((d) => { d.table.legs.insetIn = v; })} />
            </div>
            <Check label="Aprons" checked={t.aprons.on} onChange={(v) => update((d) => { d.table.aprons.on = v; })} />
            {t.aprons.on ? (
              <div className={s.row3}>
                <LenField label="Apron height" name="apron-h" value={t.aprons.heightIn} min={1.5} max={10} onChange={(v) => update((d) => { d.table.aprons.heightIn = v; })} />
                <LenField label="Apron thickness" value={t.aprons.thickIn} min={0.5} max={2} onChange={(v) => update((d) => { d.table.aprons.thickIn = v; })} />
                <LenField label="Set back from the leg" value={t.aprons.setbackIn} min={0} max={1} onChange={(v) => update((d) => { d.table.aprons.setbackIn = v; })} />
              </div>
            ) : null}
            <Seg label="Low stretchers" value={t.stretcher.style} options={[{ id: "none", label: "None" }, { id: "h", label: "H stretcher" }, { id: "box", label: "Box" }]} onChange={(v) => update((d) => { d.table.stretcher.style = v; })} />
            {t.stretcher.style !== "none" ? <LenField label="Stretcher height" value={t.stretcher.heightIn} min={2} max={20} onChange={(v) => update((d) => { d.table.stretcher.heightIn = v; })} /> : null}
          </>
        ) : null}
        {t.base.style === "trestle" ? (
          <>
            <div className={s.row3}>
              <LenField label="In from the ends" value={t.trestle.insetIn} min={2} max={40} onChange={(v) => update((d) => { d.table.trestle.insetIn = v; })} />
              <LenField label="Post width" value={t.trestle.postWIn} min={2} max={10} onChange={(v) => update((d) => { d.table.trestle.postWIn = v; })} />
              <LenField label="Thickness" value={t.trestle.thickIn} min={1} max={5} onChange={(v) => update((d) => { d.table.trestle.thickIn = v; })} />
            </div>
            <Check label="Knock-down (bolted stretcher, comes apart)" checked={t.trestle.knockDown} onChange={(v) => update((d) => { d.table.trestle.knockDown = v; })} />
          </>
        ) : null}
        {t.base.style === "pedestal" ? <div className={s.row2}><LenField label="Column" value={t.pedestal.columnIn} min={2.5} max={12} onChange={(v) => update((d) => { d.table.pedestal.columnIn = v; })} /><LenField label="Foot height" value={t.pedestal.footHIn} min={1.5} max={6} onChange={(v) => update((d) => { d.table.pedestal.footHIn = v; })} /></div> : null}
        {t.base.style === "metal-u" || t.base.style === "metal-x" ? (
          <div className={s.row3}>
            <Pick label="Steel" value={t.metal.color} options={[{ id: "black", label: "Black" }, { id: "raw", label: "Raw steel" }, { id: "bronze", label: "Bronze" }]} onChange={(v) => update((d) => { d.table.metal.color = v; })} />
            <LenField label="Tube" value={t.metal.tubeIn} min={1} max={4} onChange={(v) => update((d) => { d.table.metal.tubeIn = v; })} />
            <LenField label="In from the ends" value={t.metal.insetIn} min={0} max={24} onChange={(v) => update((d) => { d.table.metal.insetIn = v; })} />
          </div>
        ) : null}
        <WoodPick label="Base wood (if not the top's)" value={t.base.species} allowNone onChange={(v) => update((d) => { d.table.base.species = v; })} />
      </section>
    </>
  );
}

function BoardCard({ design, update }: { design: WoodDesign; update: Update }) {
  const b = design.board;
  return (
    <section className={s.card} data-wood-card="board">
      <div className={s.cardHead}><h2><span className={s.num}>2</span>The board</h2></div>
      <Seg label="Grain" name="grain" value={b.grain} options={[{ id: "edge", label: "Edge grain" }, { id: "end", label: "End grain" }, { id: "face", label: "Face grain" }]} onChange={(v) => update((d) => { d.board.grain = v; if (v === "end") { d.board.pattern = "checker"; d.board.stripIn = 1.5; d.board.thickIn = Math.max(1.5, d.board.thickIn); } if (v === "face") { d.board.stripIn = 5; d.board.thickIn = 1; } })} />
      <div className={s.row3}>
        <LenField label="Length" name="b-length" value={b.lengthIn} min={6} max={40} onChange={(v) => update((d) => { d.board.lengthIn = v; })} />
        <LenField label="Width" name="b-width" value={b.widthIn} min={4} max={30} onChange={(v) => update((d) => { d.board.widthIn = v; })} />
        <LenField label="Thickness" value={b.thickIn} min={0.5} max={4} onChange={(v) => update((d) => { d.board.thickIn = v; })} />
      </div>
      <Seg label="Pattern" value={b.pattern} options={(b.grain === "end" ? [{ id: "checker", label: "Checkerboard" }, { id: "brick", label: "Brick" }, { id: "stripes", label: "Stripes" }, { id: "solid", label: "One wood" }] : [{ id: "stripes", label: "Stripes" }, { id: "solid", label: "One wood" }]) as Array<{ id: typeof b.pattern; label: string }>} onChange={(v) => update((d) => { d.board.pattern = v; })} />
      <div className={s.field}>
        <span>Woods across it, in order</span>
        <div className={s.chips}>
          {b.woods.map((w, i) => (
            <span key={`${w}-${i}`} className={s.chip}><i className={s.swatch} style={{ background: speciesOf(w)?.look.early ?? "#c8a878" }} />{speciesName(w)}<button type="button" aria-label={`Remove ${speciesName(w)}`} onClick={() => update((d) => { d.board.woods.splice(i, 1); })}>×</button></span>
          ))}
        </div>
        <WoodPick label="Add a wood" value={null} allowNone onChange={(v) => v && update((d) => { d.board.woods.push(v); })} />
      </div>
      <div className={s.row2}>
        <LenField label={b.grain === "end" ? "Block size" : b.grain === "face" ? "Board width" : "Strip width"} value={b.stripIn} min={0.25} max={8} onChange={(v) => update((d) => { d.board.stripIn = v; })} />
        <LenField label="Corner radius" value={b.cornerIn} min={0} max={4} onChange={(v) => update((d) => { d.board.cornerIn = v; })} />
      </div>
      <Pick label="Edge" value={b.edge} options={[{ id: "square", label: "Square" }, { id: "eased", label: "Eased" }, { id: "roundover", label: "Round-over" }, { id: "chamfer", label: "Chamfer" }]} onChange={(v) => update((d) => { d.board.edge = v; })} />
      <div className={s.row3}>
        <Check label="Juice groove" checked={b.juiceGroove} onChange={(v) => update((d) => { d.board.juiceGroove = v; })} />
        <Check label="Finger recesses" checked={b.handles === "finger"} onChange={(v) => update((d) => { d.board.handles = v ? "finger" : "none"; })} />
        <Check label="Rubber feet" checked={b.feet} onChange={(v) => update((d) => { d.board.feet = v; })} />
      </div>
    </section>
  );
}

function BoxCard({ design, update }: { design: WoodDesign; update: Update }) {
  const x = design.box;
  return (
    <section className={s.card} data-wood-card="box">
      <div className={s.cardHead}><h2><span className={s.num}>2</span>The box</h2></div>
      <div className={s.row3}>
        <LenField label="Length" value={x.lengthIn} min={3} max={48} onChange={(v) => update((d) => { d.box.lengthIn = v; })} />
        <LenField label="Width" value={x.widthIn} min={2} max={36} onChange={(v) => update((d) => { d.box.widthIn = v; })} />
        <LenField label="Height" value={x.heightIn} min={1} max={24} onChange={(v) => update((d) => { d.box.heightIn = v; })} />
      </div>
      <div className={s.row2}>
        <LenField label="Wall" value={x.wallIn} min={0.25} max={1.5} onChange={(v) => update((d) => { d.box.wallIn = v; })} />
        <Pick label="Corners" value={x.corner} options={[{ id: "auto", label: "Best for my shop" }, { id: "miter-spline", label: "Mitre with splines" }, { id: "miter", label: "Mitre" }, { id: "box-joint", label: "Box joints" }, { id: "dovetail", label: "Dovetails" }, { id: "rabbet", label: "Rabbet" }, { id: "butt", label: "Butt" }]} onChange={(v) => update((d) => { d.box.corner = v; })} />
      </div>
      <div className={s.row2}>
        <Pick label="Bottom" value={x.bottom} options={[{ id: "plywood", label: "Plywood in a groove" }, { id: "solid", label: "Solid, floating" }]} onChange={(v) => update((d) => { d.box.bottom = v; })} />
        <Pick label="Lid" value={x.lid} options={[{ id: "lift-off", label: "Lift-off" }, { id: "hinged", label: "Hinged" }, { id: "sliding", label: "Sliding" }, { id: "none", label: "No lid" }]} onChange={(v) => update((d) => { d.box.lid = v; })} />
      </div>
      <NumField label="Dividers" value={x.dividers} min={0} max={6} onChange={(v) => update((d) => { d.box.dividers = v ?? 0; })} />
      <WoodPick label="Lid and splines (accent wood)" value={design.accent} allowNone onChange={(v) => update((d) => { d.accent = v; })} />
    </section>
  );
}

function JointCard({ plan, design, update }: { plan: ReturnType<typeof planProject>; design: WoodDesign; update: Update }) {
  return (
    <section className={s.card} data-wood-card="joints">
      <div className={s.cardHead}><h2><span className={s.num}>4</span>Joinery</h2><span className={s.label}>chosen for your tools</span></div>
      {design.kind === "table" ? (
        <div className={s.row2}>
          <Pick label="Legs to aprons" name="leg-joint" value={design.table.joints.leg} options={[{ id: "auto", label: "Best for my shop" }, { id: "mortise-tenon", label: "Mortise and tenon" }, { id: "domino", label: "Domino" }, { id: "dowel", label: "Dowels" }, { id: "pocket-screw", label: "Pocket screws" }]} onChange={(v) => update((d) => { d.table.joints.leg = v; })} />
          <Pick label="Top to base" value={design.table.joints.top} options={[{ id: "auto", label: "Best for my shop" }, { id: "buttons", label: "Wood buttons" }, { id: "figure8", label: "Figure-8s" }, { id: "z-clips", label: "Z-clips" }, { id: "slotted-cleat", label: "Slotted screws" }]} onChange={(v) => update((d) => { d.table.joints.top = v; })} />
          <Pick label="Boards edge to edge" value={design.table.joints.panel} options={[{ id: "auto", label: "Glue only" }, { id: "domino", label: "Glue + Dominos to align" }, { id: "biscuit", label: "Glue + biscuits to align" }]} onChange={(v) => update((d) => { d.table.joints.panel = v; })} />
        </div>
      ) : null}
      {plan.joints.length ? (
        <div style={{ display: "grid", gap: 10 }}>
          {plan.joints.map((j) => (
            <div key={j.id} style={{ display: "grid", gap: 3 }} data-wood-joint={j.kind}>
              <b>{j.label}{j.count > 1 ? ` · ${j.count}` : ""}</b>
              <span className={s.soft} style={{ fontSize: 13 }}>{j.size}</span>
              <span className={j.choice.state === "ok" ? s.tOk : j.choice.state === "confirm" ? s.tWarn : s.tRisk} style={{ fontSize: 12.5, fontWeight: 700 }}>{j.choice.state === "blocked" ? j.choice.words : `How: ${j.choice.way?.label}`}{j.choice.aboveSkill ? " — asks for more experience than your level" : ""}</span>
              <span className={s.hint}>{j.why}{j.rule ? ` ${j.rule}` : ""}</span>
              {j.passed.length ? <details><summary className={s.hint}>Why not a stronger joint?</summary><ul className={s.hint}>{j.passed.map((x) => <li key={x.kind}>{JOINT_LABEL[x.kind]}: {x.why}</li>)}</ul></details> : null}
            </div>
          ))}
        </div>
      ) : <p className={s.hint}>Glue only.</p>}
    </section>
  );
}

function WoodCard({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const sp = speciesOf(design.species);
  const f = finishOf(design.finish);
  const move = plan.checks.find((c) => c.id === "move-top");
  return (
    <section className={s.card} data-wood-card="wood">
      <div className={s.cardHead}><h2><span className={s.num}>5</span>Wood and finish</h2></div>
      <div className={s.row2}>
        <WoodPick label={design.kind === "board" ? "Main wood" : "Wood"} name="species" value={design.species} onChange={(v) => v && update((d) => { d.species = v; if (d.kind === "board" && d.board.woods.length) d.board.woods[0] = v; })} />
        {design.kind === "table" ? <WoodPick label="Accent (breadboards)" value={design.accent} allowNone onChange={(v) => update((d) => { d.accent = v; })} /> : <span />}
      </div>
      {sp ? (
        <p className={s.hint}>
          {sp.name}: {hardnessWord(sp) ? `${hardnessWord(sp)} (Janka ${sp.janka} lbf)` : "hardness not listed"}, {stabilityWord(sp)}. {sp.working}
        </p>
      ) : <p className={s.hint}>Not in the wood library: its movement and strength are not known, so the checks say so instead of guessing.</p>}
      {move ? <p className={s.hint}>{move.title}.</p> : null}
      <div className={s.row2}>
        <Pick label="Finish" name="finish" value={design.finish} options={FINISHES.map((x) => ({ id: x.id, label: x.name }))} onChange={(v) => update((d) => { d.finish = v; const fx = FINISHES.find((x) => x.id === v); if (fx && !fx.sheens.includes(d.sheen)) d.sheen = fx.sheens[0]; })} />
        <Pick label="Sheen" value={design.sheen} options={f.sheens.map((x) => ({ id: x, label: x }))} onChange={(v) => update((d) => { d.sheen = v; })} />
      </div>
      {f.food ? <p className={s.hint}>Food contact, the maker’s words: “{f.food}”</p> : design.kind === "board" ? <Note tone="warn" title="This finish makes no food-contact claim">For a cutting board, pick a finish whose maker says it is food-safe (mineral oil and wax, for one).</Note> : null}
      <Pick label="Glue" value={design.glue} options={GLUES.map((g) => ({ id: g.id, label: `${g.name}${g.openMin ? ` — open ${g.openMin[0]}–${g.openMin[1]} min` : ""}` }))} onChange={(v) => update((d) => { d.glue = v; })} />
    </section>
  );
}

function PriceCard({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const m = plan.money;
  const addExtra = (x: Extra) => update((d) => { d.extras.push(x); });
  const [name, setName] = React.useState("");
  const [cost, setCost] = React.useState<number | null>(null);
  const [kind, setKind] = React.useState<Extra["kind"]>(design.kind === "table" && design.table.base.style.startsWith("metal") ? "outsourced" : "hardware");
  return (
    <section className={s.card} data-wood-card="price">
      <div className={s.cardHead}><h2><span className={s.num}>6</span>Price</h2></div>
      <div className={s.row2}>
        <NumField label="Selling price, each" name="price" value={design.sell.price} allowEmpty prefix="$" min={0} max={1000000} step={0.01} onChange={(v) => update((d) => { d.sell.price = v; })} />
        <NumField label="How many at once" value={design.sell.qty} min={1} max={500} onChange={(v) => update((d) => { d.sell.qty = v ?? 1; })} />
      </div>
      <p className={s.hint}>
        Estimated cost {money(m.perUnitCost)} each{m.complete ? "" : " (some costs not priced yet)"}
        {m.priceForTarget !== null ? ` · ${money(m.priceForTarget)} each makes your ${Math.round(m.targetMargin * 100)}% margin` : ""}.
      </p>
      <div className={s.field}>
        <span>Extras: bought parts, outside work, delivery</span>
        {design.extras.map((x, i) => (
          <div key={x.id} className={s.chip} style={{ justifyContent: "space-between" }}>
            <span>{x.name} · {x.kind}</span>
            <span>{x.cost !== null ? money(x.cost) : "no price"} <button type="button" aria-label={`Remove ${x.name}`} onClick={() => update((d) => { d.extras.splice(i, 1); })}>×</button></span>
          </div>
        ))}
        <div className={s.row3}>
          <input className={s.input} placeholder={design.kind === "table" && design.table.base.style.startsWith("metal") ? "Steel base" : "e.g. Hinges"} value={name} onChange={(e) => setName(e.target.value)} aria-label="Extra's name" data-wood-extra-name="" />
          <input className={s.input} placeholder="$" inputMode="decimal" value={cost ?? ""} onChange={(e) => setCost(e.target.value ? Number(e.target.value.replace(/[$,]/g, "")) : null)} aria-label="Extra's cost" data-wood-extra-cost="" />
          <select className={s.select} value={kind} onChange={(e) => setKind(e.target.value as Extra["kind"])} aria-label="Extra's kind">
            {(["hardware", "outsourced", "consumable", "delivery", "other"] as const).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        <div><button type="button" className={`${s.btn} ${s.small}`} disabled={!name.trim()} data-wood-extra-add="" onClick={() => { addExtra({ id: `x${Date.now().toString(36)}`, name: name.trim(), kind, cost: cost !== null && Number.isFinite(cost) ? cost : null, note: "" }); setName(""); setCost(null); }}>Add</button></div>
      </div>
    </section>
  );
}
