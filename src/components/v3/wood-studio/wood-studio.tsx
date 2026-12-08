"use client";

// WOOD STUDIO (2026-11-20, admin test — app/dashboard/wood-studio). One page, seven sections: Design (the brief, the
// three concepts, the parametric form beside the 3D), Cut list & drawings, Build plan, Profit, My woodshop, Wood
// inventory, Wood library. Every number on every section comes from one plan (lib/wood/plan planProject), computed
// in the browser from the design, the shop and the inventory each time any of them changes. The server keeps the
// shop, the inventory and the projects with their revisions (actions/woodStudio).

import * as React from "react";
import { produce } from "immer";
import { BOARD_USE_LABEL, cleanDesign, defaultBoard, designSummary, LEG_LABEL, TEMPLATES, templateOf, USE_SIZES, type BoardUse, type WoodDesign, type TableUse, type Extra } from "@/lib/wood/design";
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
import { deleteWoodProject, readWoodRequest, saveWoodInventory, saveWoodProject, saveWoodShop } from "@/actions/woodStudio";
import { addOptions, applied, dragValue, handlesFor, removeFor, type Handle } from "@/lib/wood/handles";
import { describeNotes } from "@/lib/wood/describe";
import { refusedPick } from "@/lib/deck/photoDeckRead";
import { useDictation } from "@/hooks/useDictation";
import { sampleShop } from "@/lib/wood/machineCatalog";
import { Wood3D, type Backdrop, type Wood3DHandle } from "./wood-3d";
import { Check, LenField, Note, NumField, Pick, Seg, WoodPick, download } from "./wood-fields";
import { BuildTab, CutTab, ProfitTab } from "./wood-sections";
import { FinishChooser, JointChooser } from "./wood-choices";
import { InventoryTab, LibraryTab, ShopTab } from "./wood-shop";
import { ArrowRight, BookOpen, Box, Camera, ChevronDown, CircleCheck, Clock, DollarSign, Download, Expand, FolderOpen, ImagePlus, Layers, ListChecks, Mic, MousePointer2, Move3d, Pencil, Plus, Redo2, RotateCcw, Ruler, Save, SlidersHorizontal, Sparkles, TrendingUp, TriangleAlert, Undo2, Wrench, type LucideIcon } from "lucide-react";
import { cutRows } from "@/lib/wood/cutlist";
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

const TABS: Array<{ id: Tab; label: string; Icon: LucideIcon }> = [
  { id: "design", label: "Design", Icon: Box },
  { id: "cut", label: "Cut list & drawings", Icon: Ruler },
  { id: "build", label: "Build plan", Icon: ListChecks },
  { id: "profit", label: "Profit", Icon: TrendingUp },
  { id: "shop", label: "My woodshop", Icon: Wrench },
  { id: "inventory", label: "Wood inventory", Icon: Layers },
  { id: "library", label: "Wood library", Icon: BookOpen },
];

/** The four parts of the Design section's properties panel (2026-11-25, the owner's design): which are open is kept
 *  for the whole visit, so coming back from another section finds them as they were left. */
type PartId = "size" | "wood" | "shape" | "price";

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
  const [parts, setParts] = React.useState<Record<PartId, boolean>>({ size: true, wood: true, shape: false, price: false });
  const togglePart = React.useCallback((id: PartId) => setParts((o) => ({ ...o, [id]: !o[id] })), []);
  /** The pencil beside the title: the Design section, its Dimensions part open, the cursor in the Name field. */
  const renameIt = () => {
    setTab("design");
    setParts((o) => ({ ...o, size: true }));
    window.setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>("[data-wood-studio] [data-wood-title]");
      el?.focus();
      el?.select();
    }, 80);
  };
  const plan = React.useMemo(() => planProject(design, shop, inv, meta.id), [design, shop, inv, meta.id]);
  const labels = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const p of plan.cut.pieces) if (!m.has(p.partId)) m.set(p.partId, p.label.replace(/\d+$/, ""));
    return m;
  }, [plan]);
  // UNDO / REDO (2026-11-24): every change is remembered — a field typed in a burst, a drag in the 3D, a concept picked —
  // so playing with the piece is never a risk
  const designRef = React.useRef(design);
  React.useEffect(() => {
    designRef.current = design;
  }, [design]);
  const past = React.useRef<WoodDesign[]>([]);
  const future = React.useRef<WoodDesign[]>([]);
  const lastPush = React.useRef(0);
  // how many steps back and forward there are: what the Undo and Redo buttons show
  const [steps, setSteps] = React.useState({ back: 0, forward: 0 });
  const bump = React.useCallback(() => setSteps({ back: past.current.length, forward: future.current.length }), []);
  const remember = React.useCallback((prev: WoodDesign, coalesce = false) => {
    const now = Date.now();
    if (!(coalesce && now - lastPush.current < 700 && past.current.length)) {
      past.current.push(prev);
      if (past.current.length > 80) past.current.shift();
    }
    lastPush.current = now;
    future.current = [];
    bump();
  }, [bump]);
  const update: Update = React.useCallback((fn) => {
    const d = designRef.current;
    const next = cleanDesign(produce(d, fn));
    if (JSON.stringify(next) === JSON.stringify(d)) return;
    remember(d, true);
    setDesign(next);
  }, [remember]);
  const setDesignKept = React.useCallback((next: WoodDesign) => {
    remember(designRef.current);
    setDesign(next);
  }, [remember]);
  const undo = React.useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(designRef.current);
    setDesign(prev);
    bump();
  }, [bump]);
  const redo = React.useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(designRef.current);
    setDesign(next);
    bump();
  }, [bump]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);
  const history = React.useMemo(() => ({ undo, redo, canUndo: steps.back > 0, canRedo: steps.forward > 0, remember, setRaw: setDesign }), [undo, redo, steps, remember]);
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
    setDesignKept(t.make());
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
        <div className={s.headLeft}>
          <span className={s.kicker}>Wood Studio</span>
          <div className={s.titleRow}>
            <h1 className={s.title}>{meta.title || design.title}</h1>
            {/* a saved project keeps the name it was first saved under, so the pencil is only on a design not saved yet */}
            {!meta.id ? (
              <button type="button" className={s.iconBtn} aria-label="Rename the design" title="Rename" data-wood-rename="" onClick={renameIt}>
                <Pencil size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className={s.meta} data-wood-meta="">
            <span>{design.kind === "table" ? "Table" : design.kind === "board" ? BOARD_USE_LABEL[design.board.use] : "Box"}</span>
            <i aria-hidden="true">/</i>
            <span>{speciesName(design.species)}</span>
            <i aria-hidden="true">/</i>
            <span data-wood-save-state={meta.id && !dirty ? "saved" : "unsaved"}>
              <span className={s.saveDot} data-saved={meta.id && !dirty ? "" : undefined} aria-hidden="true" />
              {meta.id ? (dirty ? `Revision ${meta.rev} · changes not saved` : `Saved · revision ${meta.rev}`) : "Unsaved design"}
            </span>
            <span className={`${s.stamp} ${s.stampTest}`}>Admin test</span>
          </div>
        </div>
        <div className={s.headActions}>
          <button type="button" className={s.btn} onClick={() => setShowProjects((v) => !v)} aria-expanded={showProjects} data-wood-projects-toggle="">
            <FolderOpen aria-hidden="true" />
            Projects ({projects.length})
          </button>
          <span className={s.newPick}>
            <Plus aria-hidden="true" />
            <select className={s.select} value="" aria-label="New design from a template" data-wood-new="" onChange={(e) => e.target.value && startNew(e.target.value)}>
              <option value="">New design…</option>
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </span>
          <button type="button" className={`${s.btn} ${s.primary}`} disabled={saving || (!dirty && !!meta.id)} onClick={() => save()} data-wood-save="">
            <Save aria-hidden="true" />
            {saving ? "Saving…" : meta.id && !dirty ? "Saved" : "Save design"}
          </button>
        </div>
      </header>
      {msg ? <Note tone={msg.tone} title={msg.text} /> : null}
      {showProjects ? <ProjectsCard projects={projects} meta={meta} setProjects={setProjects} onOpen={(id) => (window.location.href = `/dashboard/wood-studio?p=${id}`)} restore={(n) => {
        const r = meta.revisions.find((x) => x.n === n);
        if (r) setDesignKept(cleanDesign(r.design));
      }} /> : null}

      <nav className={s.tabs} role="tablist" aria-label="Wood Studio sections" data-wood-tabs="">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} data-wood-tab={t.id} onClick={() => setTab(t.id)}>
            <t.Icon aria-hidden="true" />
            {t.label}
            {t.id === "build" && (blocked || confirm) ? <span className={`${s.count} ${blocked ? s.warn : ""}`}>{blocked ? `${blocked} blocked` : `${confirm} to confirm`}</span> : null}
            {t.id === "profit" && plan.money.profit !== null ? <span className={`${s.count} ${plan.money.profit < 0 ? s.warn : ""}`}>{plan.money.margin !== null ? pctWords(plan.money.margin, 0) : money(plan.money.profit)}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "design" ? <DesignTab design={design} update={update} plan={plan} labels={labels} shop={shop} setShop={setShop} inv={inv} meta={meta} setMeta={setMeta} setDesign={setDesignKept} goShop={() => setTab("shop")} history={history} goBuild={() => setTab("build")} parts={parts} togglePart={togglePart} /> : null}
      {tab === "cut" ? <CutTab plan={plan} inv={inv} setInv={setInv} meta={meta} invStatus={invStatus} goInventory={() => setTab("inventory")} /> : null}
      {tab === "build" ? <BuildTab plan={plan} shop={shop} labels={labels} projectId={meta.id} goDesign={() => setTab("design")} goShop={() => setTab("shop")} /> : null}
      {tab === "profit" ? <ProfitTab plan={plan} shop={shop} setShop={setShop} inv={inv} update={update} meta={meta} setMeta={setMeta} shopStatus={shopStatus} /> : null}
      {tab === "shop" ? <ShopTab shop={shop} setShop={setShop} status={shopStatus} plan={plan} goBuild={() => setTab("build")} /> : null}
      {tab === "inventory" ? <InventoryTab inv={inv} setInv={setInv} status={invStatus} plan={plan} meta={meta} goCut={() => setTab("cut")} /> : null}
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

type History = { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; remember: (d: WoodDesign, coalesce?: boolean) => void; setRaw: (d: WoodDesign) => void };
type DesignProps = { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject>; labels: Map<string, string>; shop: ShopProfile; setShop: (s: ShopProfile) => void; inv: Inventory; meta: Meta; setMeta: React.Dispatch<React.SetStateAction<Meta>>; setDesign: (d: WoodDesign) => void; goShop: () => void; history: History; goBuild: () => void; parts: Record<PartId, boolean>; togglePart: (id: PartId) => void };

/** The photo a design was copied from, shown beside the 3D to compare (an object URL in this tab only). */
type Ref = { url: string; name: string } | null;

function DesignTab(p: DesignProps) {
  const { design, update, plan, labels, history } = p;
  const view = React.useRef<Wood3DHandle>(null);
  const [explode, setExplode] = React.useState(0);
  const [photo, setPhoto] = React.useState(false);
  const [backdrop, setBackdrop] = React.useState<Backdrop>("studio");
  const [picked, setPicked] = React.useState<string | null>(null);
  const [handlesOn, setHandlesOn] = React.useState(true);
  const [addOpen, setAddOpen] = React.useState(false);
  const [ref, setRef] = React.useState<Ref>(null);
  const [refBig, setRefBig] = React.useState(false);
  const m = plan.money;
  const own = plan.cut.boards.filter((b) => b.source === "stock").length;
  const size = design.kind === "table" ? `${design.table.top.shape === "round" ? `${fmtIn(design.table.lengthIn)} round` : `${roundTo(design.table.lengthIn, 2)} × ${roundTo(design.table.widthIn, 2)}`} × ${roundTo(design.table.heightIn, 2)} in.` : design.kind === "board" ? `${design.board.lengthIn} × ${design.board.widthIn} × ${design.board.thickIn} in.` : `${design.box.lengthIn} × ${design.box.widthIn} × ${design.box.heightIn} in.`;
  const risks = plan.checks.filter((c) => c.tone === "risk" || c.tone === "warn").slice(0, 3);
  const pickedPart = picked ? plan.model.parts.find((x) => x.id === picked || x.panel === picked) ?? (picked.startsWith("bb") ? plan.model.parts.find((x) => x.id === "breadboard") : undefined) : null;
  // ── handles: the picked part's (or the piece's size), dragged in the 3D or typed in the picked card
  const handles = React.useMemo(() => (handlesOn ? handlesFor(plan.design, plan.model, picked) : []), [handlesOn, plan.design, plan.model, picked]);
  const drag = React.useRef<{ h: Handle; base: WoodDesign } | null>(null);
  const [live, setLive] = React.useState<{ label: string; value: number } | null>(null);
  const onHandle = React.useCallback((id: string, inches: number, phase: "start" | "move" | "end") => {
    if (phase === "start") {
      const h = handles.find((x) => x.id === id);
      if (!h) return;
      drag.current = { h, base: plan.design };
      history.remember(plan.design);
      setLive({ label: h.label, value: h.value });
      return;
    }
    const d0 = drag.current;
    if (!d0) return;
    const v = dragValue(d0.h, d0.h.value, inches);
    history.setRaw(applied(d0.base, (x) => d0.h.apply(x, v)));
    setLive(phase === "end" ? null : { label: d0.h.label, value: v });
    if (phase === "end") drag.current = null;
  }, [handles, plan.design, history]);
  const setHandle = (h: Handle, v: number) => update((d) => { h.apply(d, Math.min(h.max, Math.max(h.min, v))); });
  const removal = removeFor(design, picked);
  const options = React.useMemo(() => addOptions(design), [design]);
  const pickedName = pickedPart ? `${labels.get(pickedPart.id) ? `${labels.get(pickedPart.id)} · ` : ""}${pickedPart.name}` : picked === "river" ? "Epoxy river" : picked ? "The top" : null;
  const cutGroups = React.useMemo(() => cutRows(plan.cut, plan.model), [plan.cut, plan.model]);
  const cutParts = cutGroups.reduce((a, r) => a + r.qty, 0);
  const blockedN = plan.ready.blocked.length;
  const confirmN = plan.ready.confirm.length;
  const shapeWords = design.kind === "table" ? `${design.table.base.style.replace(/^metal-/, "steel ")} base · ${plan.joints.length} joint${plan.joints.length === 1 ? "" : "s"}` : design.kind === "board" ? `${design.board.grain} grain · ${design.board.pattern}` : design.box.corner === "auto" ? "corners: best for my shop" : design.box.corner.replace("-", " ");
  return (
    <div className={s.studio}>
      <div className={s.form}>
        <BriefCard {...p} onPhoto={setRef} />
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
        <section className={s.inspector} data-wood-inspector="">
          <div className={s.inspHead}><h2>Design properties</h2><SlidersHorizontal size={16} aria-hidden="true" /></div>
          <Part id="size" title="Dimensions" summary={size} open={p.parts.size} toggle={p.togglePart}>
            <PieceFields design={design} update={update} />
            {design.kind === "table" ? <TableSize design={design} update={update} /> : null}
            {design.kind === "board" ? <BoardSize design={design} update={update} /> : null}
            {design.kind === "box" ? <BoxSize design={design} update={update} /> : null}
          </Part>
          <Part id="wood" title="Material & finish" summary={`${speciesName(design.species)} · ${finishOf(design.finish).name.split(" (")[0]}`} open={p.parts.wood} toggle={p.togglePart}>
            <WoodBlock design={design} update={update} plan={plan} />
          </Part>
          <Part id="shape" title="Shape & construction" summary={shapeWords} open={p.parts.shape} toggle={p.togglePart}>
            {design.kind === "table" ? <TableShape design={design} update={update} plan={plan} /> : null}
            {design.kind === "board" ? <BoardShape design={design} update={update} /> : null}
            {design.kind === "box" ? <BoxShape design={design} update={update} /> : null}
            <JointBlock plan={plan} design={design} update={update} shop={p.shop} />
          </Part>
          <Part id="price" title="Pricing" summary={design.sell.price !== null ? `${money(design.sell.price)}${design.sell.qty > 1 ? ` × ${design.sell.qty}` : ""}` : "no price yet"} open={p.parts.price} toggle={p.togglePart}>
            <PriceBlock design={design} update={update} plan={plan} />
          </Part>
        </section>
      </div>
      <div className={s.viewer}>
        <section className={s.stageCard} data-wood-stage-card="">
          <div className={s.stageHead}>
            <h2>Model view</h2>
            <button type="button" className={`${s.btn} ${s.small} ${s.primary}`} onClick={p.goBuild} data-wood-go-build="">Show me how to build it <ArrowRight aria-hidden="true" /></button>
            {photo ? (
              <div className={s.seg} role="group" aria-label="The picture's backdrop" data-wood-backdrops="">
                {(["white", "studio", "warm", "dark"] as Backdrop[]).map((b) => <button key={b} type="button" aria-pressed={backdrop === b} onClick={() => setBackdrop(b)}>{b}</button>)}
              </div>
            ) : null}
          </div>
          <div className={s.stageWrap}>
          <Wood3D ref={view} model={plan.model} design={plan.design} labels={labels} explode={explode} backdrop={backdrop} quality={photo ? "photo" : "work"} onPick={(id) => { setPicked(id); setAddOpen(false); }} ariaLabel={`${design.title} in 3D`} selected={picked} handles={photo ? [] : handles} onHandle={onHandle} draft={live !== null} />
          {ref ? (
            <button type="button" className={`${s.refPhoto} ${refBig ? s.refBig : ""}`} onClick={() => setRefBig((v) => !v)} aria-label={refBig ? "Make your photo small" : "Make your photo bigger"} data-wood-ref-photo="">
              {/* the person's own picture, from this browser tab: never sent anywhere from here */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ref.url} alt="Your photo" />
              <span>Your photo</span>
            </button>
          ) : null}
          {live ? <div className={s.liveChip} data-wood-live="">{live.label}: <b>{fmtIn(live.value)}</b></div> : null}
          {addOpen ? (
            <div className={s.addMenu} data-wood-add-menu="" role="menu">
              {[...new Set(options.map((o) => o.group))].map((g) => (
                <div key={g} className={s.addGroup}>
                  <span className={s.label}>{g}</span>
                  {options.filter((o) => o.group === g).map((o) => (
                    <button key={o.id} type="button" role="menuitemcheckbox" aria-checked={o.on} className={s.addItem} data-wood-add={o.id} onClick={() => update(o.toggle)}>
                      <i aria-hidden="true">{o.on ? "✓" : "+"}</i>{o.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
            <button type="button" className={`${s.stageBtn} ${s.stageAdd}`} aria-pressed={addOpen} data-wood-add-open="" onClick={() => setAddOpen((v) => !v)}><Plus aria-hidden="true" />Add</button>
            <div className={s.toolbar} role="group" aria-label="The model's tools">
              <button type="button" disabled={!history.canUndo} onClick={history.undo} data-wood-undo="" aria-label="Undo" title="Undo"><Undo2 aria-hidden="true" /></button>
              <button type="button" disabled={!history.canRedo} onClick={history.redo} data-wood-redo="" aria-label="Redo" title="Redo"><Redo2 aria-hidden="true" /></button>
              <button type="button" onClick={() => view.current?.reset()} data-wood-reset-view="" aria-label="Reset the view" title="Reset the view"><RotateCcw aria-hidden="true" /></button>
              <button type="button" data-wood-snap="" aria-label="Save a picture" title="Save a picture" onClick={() => {
              const url = view.current?.photo(photo ? 3 : 2);
              if (url) download(`${(design.title || "wood-studio").replace(/[^\w-]+/g, "-").toLowerCase()}.png`, url);
              }}><Download aria-hidden="true" /></button>
            </div>
          </div>
          <div className={s.stageFoot}>
            <span><MousePointer2 aria-hidden="true" />Drag to turn it · click a part to pick it</span>
            <div className={s.toggles}>
              <button type="button" className={s.toggle} aria-pressed={handlesOn} onClick={() => setHandlesOn((v) => !v)} data-wood-handles=""><Move3d aria-hidden="true" />Handles</button>
              <button type="button" className={s.toggle} aria-pressed={explode > 0} data-wood-explode="" onClick={() => setExplode((v) => (v > 0 ? 0 : 1))}><Expand aria-hidden="true" />{explode > 0 ? "Put together" : "Pull apart"}</button>
              <button type="button" className={s.toggle} aria-pressed={photo} data-wood-photo-mode="" onClick={() => { setBackdrop(photo ? "studio" : "white"); setPhoto((v) => !v); }}><Camera aria-hidden="true" />Photo mode</button>
            </div>
          </div>
        </section>
        <p className={s.hint} data-wood-3d-help="">{handlesOn ? `Click any part, then drag its coloured handles: blue stretches, purple moves, orange bends, green rounds, red makes it thicker. ${picked ? "Click empty space to let go of the part." : ""}` : "Handles are off: turn them on to stretch, move and bend the parts."}</p>
        {picked ? (
          <div className={s.card} style={{ gap: 8 }} data-wood-picked="">
            <div className={s.cardHead}><h3>{pickedName}</h3><button type="button" className={s.quiet} onClick={() => setPicked(null)}>Done</button></div>
            {pickedPart ? <p className={s.soft}>{pickedPart.qty} × {fmtIn(pickedPart.t)} × {fmtIn(pickedPart.w)} × {fmtIn(pickedPart.l)} · {pickedPart.material === "steel" ? "steel (bought)" : speciesName(pickedPart.species)}{pickedPart.lam ? ` · glued up from ${pickedPart.lam.layers} layers of ${fmtIn(pickedPart.lam.layerT)}` : ""}</p> : null}
            {pickedPart?.note ? <p className={s.hint}>{pickedPart.note}</p> : null}
            {handles.length ? (
              <div className={s.handleRows} data-wood-handle-rows="">
                {handles.map((h) => (
                  <div key={h.id} className={s.handleRow}>
                    <i className={s.handleDot} data-kind={h.kind} aria-hidden="true" />
                    <span>{h.label}</span>
                    <button type="button" className={`${s.btn} ${s.small}`} aria-label={`${h.label}: less`} onClick={() => setHandle(h, h.value - Math.max(h.step, h.id.endsWith("len") || h.id.endsWith("wid") ? 1 : h.step * 2))}>−</button>
                    <b className={s.tab}>{fmtIn(h.value)}</b>
                    <button type="button" className={`${s.btn} ${s.small}`} aria-label={`${h.label}: more`} onClick={() => setHandle(h, h.value + Math.max(h.step, h.id.endsWith("len") || h.id.endsWith("wid") ? 1 : h.step * 2))}>+</button>
                  </div>
                ))}
              </div>
            ) : null}
            {removal ? <div><button type="button" className={`${s.btn} ${s.small} ${s.danger}`} data-wood-remove="" onClick={() => { update(removal.apply); setPicked(null); }}>{removal.label}</button></div> : null}
          </div>
        ) : null}
        <section className={s.overview} data-wood-overview="">
          <h2>Project overview</h2>
          <div className={s.facts} data-wood-facts="">
            <div className={s.fact}><span><Ruler aria-hidden="true" />Cut list</span><b>{cutParts}</b><span>wood part{cutParts === 1 ? "" : "s"} across {cutGroups.length} group{cutGroups.length === 1 ? "" : "s"}</span></div>
            <div className={s.fact}><span><Layers aria-hidden="true" />Rough lumber</span><b>{roundTo(plan.cut.chargedBf, 1)} bd ft</b><span>{[own ? `${own} of your boards` : plan.cut.boards.length ? "all to buy" : "", plan.cut.unplaced.some((u) => u.piece.fromSlab) ? `${plan.cut.unplaced.filter((u) => u.piece.fromSlab).length} slab${plan.cut.unplaced.filter((u) => u.piece.fromSlab).length === 1 ? "" : "s"} to buy` : ""].filter(Boolean).join(" · ")}</span></div>
            <div className={s.fact}><span><Clock aria-hidden="true" />Labor · elapsed</span><b>{roundTo(m.laborHours, 1)} h</b><span>{plan.sched.days} days</span></div>
            <div className={s.fact}><span><DollarSign aria-hidden="true" />Estimated cost</span><b data-wood-cost="">{money(m.totalCost)}</b><span className={m.profit !== null && m.profit < 0 ? s.tRisk : undefined}>{m.margin !== null ? `margin ${pctWords(m.margin)}` : "no price yet"}{m.complete ? "" : " · incomplete"}</span></div>
          </div>
          <div className={s.readiness} data-tone={blockedN || confirmN ? "warn" : "ok"} data-wood-readiness={blockedN ? "blocked" : confirmN ? "confirm" : "ready"}>
            {blockedN || confirmN ? <TriangleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
            <div>
              <b>{blockedN ? `${blockedN} build step${blockedN === 1 ? " needs" : "s need"} a tool you don't have` : confirmN ? `${confirmN} figure${confirmN === 1 ? "" : "s"} to confirm on your machines` : "Your shop can build it"}</b>
              <span>{blockedN ? "See what each step needs before you start." : confirmN ? "They come from the makers' sheets: check them against your own machines." : "Every step has a way in your shop."}</span>
            </div>
            <button type="button" className={s.go} onClick={p.goBuild} data-wood-review-plan="">Review plan <ArrowRight aria-hidden="true" /></button>
          </div>
        </section>
        {plan.model.notes.map((n) => <p key={n} className={s.hint}>{n}</p>)}
        {risks.map((c) => <Note key={c.id} tone={c.tone === "risk" ? "risk" : "warn"} title={c.title}>{c.text}</Note>)}
        <p className={s.hint}>The picture is drawn from the same parts the cut list cuts. Real wood varies: the grain and colour of the finished piece will differ from the picture.</p>
      </div>
    </div>
  );
}

const IDEAS: ReadonlyArray<{ label: string; words: string }> = [
  { label: "Curved-leg coffee table", words: "A walnut coffee table, 48 by 24, with curved legs swept out to the corners, rounded corners and a lower shelf." },
  { label: "Round oak dining table", words: "A round white oak dining table for six on a pedestal, with a round-over edge." },
  { label: "End-grain butcher block", words: "An end-grain butcher block in maple and walnut, 20 by 16, 2 1/2 inches thick, with finger grips and rubber feet." },
  { label: "Waterfall coffee table", words: "A waterfall coffee table in black walnut with a lower shelf." },
  { label: "Random-strip cutting board", words: "A random strip cutting board from walnut, maple, cherry and purpleheart with a juice groove." },
  { label: "Butcher-block countertop", words: "A maple butcher block countertop, 96 by 25 1/2, 1 1/2 inches thick." },
];

const READING_WORDS: ReadonlyArray<[number, string]> = [[0, "Reading…"], [4, "Working out the legs and the top…"], [10, "Matching the woods…"], [18, "Still reading — a photo takes a little longer…"], [40, "Nearly there…"]];

/** The picture as it is sent: re-drawn at most 1600 px, a JPEG on white — the camera's own data is not in it. */
async function prepPhoto(file: File): Promise<{ file: File; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That picture could not be opened — it may be damaged. Try another JPG, PNG or WEBP."));
      el.src = url;
    });
    if (Math.min(img.naturalWidth, img.naturalHeight) < 200) throw new Error("That picture is too small to read. Use a larger photo.");
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(64, Math.round(img.naturalWidth * scale));
    const h = Math.max(64, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("This browser could not prepare the picture. Try another browser.");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("This browser could not prepare the picture. Try another browser.");
    return { file: new File([blob], "wood-reference.jpg", { type: "image/jpeg" }), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function BriefCard({ shop, setShop, inv, meta, setDesign, design, onPhoto }: DesignProps & { onPhoto: (r: Ref) => void }) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [brief, setBrief] = React.useState<Brief | null>(null);
  const [by, setBy] = React.useState<string>("rules");
  const [summary, setSummary] = React.useState("");
  const [note, setNote] = React.useState<string | null>(null);
  const [concepts, setConcepts] = React.useState<Concept[] | null>(null);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [pic, setPic] = React.useState<{ file: File; w: number; h: number; url: string } | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const mic = useDictation(text, setText);
  const run = React.useRef(0);
  const [more, setMore] = React.useState(false);
  React.useEffect(() => () => { if (pic) URL.revokeObjectURL(pic.url); }, [pic]);
  const pick = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    const refused = refusedPick(file);
    if (refused) return setError(refused.replace(/of the deck/g, "of the piece"));
    try {
      const p = await prepPhoto(file);
      setPic({ ...p, url: URL.createObjectURL(p.file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That picture could not be opened.");
    }
  };
  const read = async () => {
    if (busy || (!text.trim() && !pic)) return;
    if (mic.listening) mic.stop();
    const my = ++run.current;
    setError(null);
    const started = Date.now();
    setBusy(pic ? "Looking at the photo…" : READING_WORDS[0][1]);
    const tick = setInterval(() => {
      if (run.current !== my) return;
      const sec = (Date.now() - started) / 1000;
      setBusy([...READING_WORDS].reverse().find(([at]) => sec >= at)?.[1] ?? READING_WORDS[0][1]);
    }, 1000);
    try {
      const form = new FormData();
      form.set("words", text.slice(0, 2000));
      if (pic) {
        form.set("file", pic.file);
        form.set("w", String(pic.w));
        form.set("h", String(pic.h));
      }
      const r = await readWoodRequest(form);
      if (run.current !== my) return;
      if (!r.ok) return setError(r.error);
      setBrief(r.brief);
      setBy(r.by);
      setSummary(r.summary);
      setNote(r.note);
      const list = conceptsFor(r.brief, shop, inv, meta.id).concepts;
      setConcepts(list);
      // the one they asked for goes straight into the 3D
      if (list[0]) {
        setDesign(list[0].design);
        setChosen(list[0].id);
      }
      onPhoto(r.fromPhoto && pic ? { url: pic.url, name: pic.file.name } : null);
    } catch {
      if (run.current === my) setError("It could not be sent. Check the connection and try again.");
    } finally {
      clearInterval(tick);
      if (run.current === my) setBusy(null);
    }
  };
  const rateMissing = brief?.laborRate !== null && brief?.laborRate !== undefined && shop.workers.some((w) => w.rate === null);
  const reader = by === "rules" ? "plain-words reader" : /^claude/i.test(by) ? `read by Claude · ${by}` : `read by ${by}`;
  const notes = brief ? describeNotes(brief) : [];
  return (
    <section className={`${s.card} ${s.startCard}`} data-wood-brief="">
      <div className={s.briefHead}>
        <span className={s.aiBug}><Sparkles aria-hidden="true" />AI</span>
        <h2>What do you want to make?</h2>
        {brief ? <span className={s.label} style={{ marginLeft: "auto" }}>{reader}</span> : null}
      </div>
      <label className={s.field}>
        <span>In your words</span>
        <textarea className={s.textarea} value={text} data-wood-brief-text="" placeholder="A walnut dining table for six with curved legs swept to the corners and breadboard ends. I want to sell it for $2,400; my labor costs $45 an hour." onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) read(); }} />
      </label>
      <div className={s.startActions}>
        {mic.supported ? (
          <button type="button" className={`${s.btn} ${mic.listening ? s.listening : ""}`} aria-pressed={mic.listening} onClick={mic.toggle} data-wood-mic="">
            <Mic aria-hidden="true" />
            {mic.listening ? "Listening… tap to stop" : "Say it"}
          </button>
        ) : null}
        <button type="button" className={s.btn} onClick={() => fileRef.current?.click()} data-wood-photo-pick="">
          <ImagePlus aria-hidden="true" />
          {pic ? "Another photo" : "Add a photo"}
        </button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} data-wood-photo-input="" />
        <button type="button" className={`${s.btn} ${s.primary}`} disabled={!!busy || (!text.trim() && !pic)} onClick={read} data-wood-brief-go=""><Sparkles aria-hidden="true" />{busy ?? (pic ? "Copy it from the photo" : "Design it")}</button>
      </div>
      {mic.error ? <p className={s.tRisk} style={{ fontSize: 12.5 }}>{mic.error}</p> : null}
      {pic ? (
        <div className={s.picRow} data-wood-photo-picked="">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pic.url} alt="The photo to copy" />
          <span className={s.hint}>The AI copies the piece in the photo — its legs, its top, its woods — and judges the sizes from its proportions; you confirm them. Add a note above to change anything (“make it 60 in. long”).</span>
          <button type="button" className={s.quiet} onClick={() => { setPic(null); onPhoto(null); }}>Remove</button>
        </div>
      ) : null}
      {!brief && !pic ? (
        <div className={s.examples}>
          <button type="button" className={s.examplesMore} aria-expanded={more} onClick={() => setMore((v) => !v)} data-wood-ideas-more="">Try an example <span>{IDEAS.length}</span><ChevronDown aria-hidden="true" /></button>
          <div className={s.chips} data-wood-ideas="">
            {(more ? IDEAS : IDEAS.slice(0, 2)).map((x) => <button key={x.label} type="button" className={s.idea} onClick={() => setText(x.words)}>{x.label}</button>)}
          </div>
        </div>
      ) : null}
      {error ? <Note tone="risk" title={error} /> : null}
      {summary ? <p className={s.heardLine} data-wood-heard-summary="">“{summary}”</p> : null}
      {brief ? (
        <div className={s.chips} data-wood-brief-heard="">
          {brief.heard.length ? brief.heard.map((h) => <span key={h} className={s.chip}>{h.replace(/^[a-z-]+$/, (x) => speciesOf(x)?.name ?? (USE_SIZES[x as TableUse]?.label ?? x))}</span>) : <span className={s.hint}>Nothing specific heard — starting from the usual sizes.</span>}
        </div>
      ) : null}
      {notes.map((n) => <p key={n} className={s.hint}>{n}</p>)}
      {note ? <p className={s.hint} data-wood-reader-note="">{note}</p> : null}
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
                <span className={s.label}>{chosen === c.id ? "In the 3D now" : "Use this design"}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {concepts && chosen && design ? <p className={s.hint}>Now play with it: click a part in the 3D and drag its handles, or change anything below — the cut list, the plan and the price follow every change.</p> : null}
    </section>
  );
}

/** One part of the properties panel: its name is a button that opens and closes it; closed, it says what is inside. */
function Part({ id, title, summary, open, toggle, children }: { id: PartId; title: string; summary?: string; open: boolean; toggle: (id: PartId) => void; children: React.ReactNode }) {
  return (
    <section className={s.part} data-wood-part={id} data-open={open ? "" : undefined}>
      <h3>
        <button type="button" className={s.partHead} aria-expanded={open} aria-controls={open ? `wood-part-${id}` : undefined} onClick={() => toggle(id)} data-wood-part-toggle={id}>
          {title}
          <small>{open ? "" : summary}</small>
          <ChevronDown aria-hidden="true" />
        </button>
      </h3>
      {open ? <div className={s.partBody} id={`wood-part-${id}`}>{children}</div> : null}
    </section>
  );
}

/** The piece's name. The design keeps a name trimmed, so the box shows what is being typed while the cursor is in it
 *  (a space typed at the end was swallowed before the next letter came) and the design's own name the rest of the time. */
function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = React.useState(value);
  const [editing, setEditing] = React.useState(false);
  return (
    <label className={s.field}>
      <span>Name</span>
      <input className={s.input} value={editing ? text : value} data-wood-title="" onFocus={() => { setText(value); setEditing(true); }} onBlur={() => setEditing(false)} onChange={(e) => { setText(e.target.value); onChange(e.target.value); }} />
    </label>
  );
}

function PieceFields({ design, update }: { design: WoodDesign; update: Update }) {
  return (
    <div className={s.block} data-wood-card="piece">
      <Seg label="What it is" name="kind" value={design.kind} options={[{ id: "table", label: "Table" }, { id: "board", label: "Board · butcher block" }, { id: "box", label: "Box" }]} onChange={(v) => update((d) => { d.kind = v; d.title = v === "table" ? USE_SIZES[d.table.use].label : v === "board" ? "Cutting board" : "Keepsake box"; if (v === "board") { d.finish = "howard-bbc"; d.glue = "titebond-3"; } })} />
      <NameField value={design.title} onChange={(v) => update((d) => { d.title = v; })} />
    </div>
  );
}

function TableSize({ design, update }: { design: WoodDesign; update: Update }) {
  const t = design.table;
  return (
    <div className={s.block} data-wood-card="size">
        <Pick label="Kind of table" name="use" value={t.use} options={(Object.keys(USE_SIZES) as TableUse[]).map((u) => ({ id: u, label: USE_SIZES[u].label }))} onChange={(v) => update((d) => {
          const z = USE_SIZES[v];
          d.table.use = v;
          d.table.lengthIn = z.lengthIn; d.table.widthIn = z.widthIn; d.table.heightIn = z.heightIn; d.table.top.thickIn = z.thickIn;
          d.table.legs.sizeIn = z.legIn; d.table.legs.taperToIn = z.taperIn; d.table.legs.insetIn = z.insetIn; d.table.aprons.heightIn = z.apronIn;
          d.title = z.label;
        })} />
      <div className={s.row2}>
          <LenField label={t.top.shape === "round" ? "Diameter" : "Length"} name="length" value={t.lengthIn} min={12} max={144} onChange={(v) => update((d) => { d.table.lengthIn = v; })} />
          {t.top.shape !== "round" ? <LenField label="Width" name="width" value={t.widthIn} min={10} max={60} onChange={(v) => update((d) => { d.table.widthIn = v; })} /> : <span />}
      </div>
      <div className={s.row2}>
          <LenField label="Height" name="height" value={t.heightIn} min={12} max={44} onChange={(v) => update((d) => { d.table.heightIn = v; })} />
          <LenField label="Top thickness" name="top-thick" value={t.top.thickIn} min={0.5} max={4} onChange={(v) => update((d) => { d.table.top.thickIn = v; })} />
      </div>
    </div>
  );
}

function TableShape({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const t = design.table;
  const leg = t.base.style === "legs";
  return (
    <>
      <div className={s.block} data-wood-card="top">
        <span className={s.blockTitle}>The top</span>
        <Seg label="The top" name="top-kind" value={t.top.kind} options={[{ id: "boards", label: "Glued boards" }, { id: "slab", label: "Live-edge slab" }, { id: "river", label: "River (epoxy)" }]} onChange={(v) => update((d) => { d.table.top.kind = v; if (v !== "boards") d.table.top.shape = "rect"; if (v === "river" && d.table.top.thickIn < 1.25) d.table.top.thickIn = 1.5; })} />
          <Pick label="Edge" name="edge" value={t.top.edge} options={[{ id: "square", label: "Square" }, { id: "eased", label: "Eased" }, { id: "roundover", label: "Round-over" }, { id: "chamfer", label: "Chamfer" }, { id: "underbevel", label: "Bevel underneath" }]} onChange={(v) => update((d) => { d.table.top.edge = v; })} />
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
      </div>
      <div className={s.block} data-wood-card="base">
        <span className={s.blockTitle}>Base</span>
        <Seg label="Base" name="base" value={t.base.style} options={[{ id: "legs", label: "Legs" }, { id: "waterfall", label: "Waterfall" }, { id: "trestle", label: "Trestle" }, { id: "pedestal", label: "Pedestal" }, { id: "hairpin", label: "Hairpin" }, { id: "metal-u", label: "Steel U" }, { id: "metal-x", label: "Steel X" }, { id: "metal-spider", label: "Steel spider" }, { id: "metal-hourglass", label: "Steel hourglass" }]} onChange={(v) => update((d) => { d.table.base.style = v; if (v === "pedestal" || v === "waterfall" || v === "hairpin" || v.startsWith("metal")) d.table.aprons.on = false; if (v === "legs" && !d.table.aprons.on) d.table.aprons.on = true; if (v === "waterfall") { d.table.top.kind = "boards"; d.table.top.shape = "rect"; } })} />
        {t.base.style === "waterfall" ? <p className={s.hint}>The top folds down both ends: one long panel of boards is glued, then cut in three at 45° and folded up, so the grain runs on unbroken over each corner.</p> : null}
        {leg ? (
          <>
            <Seg label="Legs" name="legs" value={t.legs.style} options={(["straight", "tapered", "splayed", "curved", "round"] as const).map((id) => ({ id, label: LEG_LABEL[id] }))} onChange={(v) => update((d) => { d.table.legs.style = v; })} />
            <div className={s.row3}>
              <LenField label="Leg size" name="leg-size" value={t.legs.sizeIn} min={1} max={6} onChange={(v) => update((d) => { d.table.legs.sizeIn = v; })} />
              {t.legs.style === "tapered" || t.legs.style === "curved" || t.legs.style === "round" ? <LenField label="At the foot" name="leg-foot" value={t.legs.taperToIn} min={0.5} max={6} onChange={(v) => update((d) => { d.table.legs.taperToIn = v; })} /> : null}
              {t.legs.style === "splayed" ? <NumField label="Splay" value={t.legs.splayDeg} min={0} max={20} step={0.5} suffix="°" onChange={(v) => update((d) => { d.table.legs.splayDeg = v ?? 0; })} /> : null}
              <LenField label="Set in from the edge" value={t.legs.insetIn} min={0} max={18} onChange={(v) => update((d) => { d.table.legs.insetIn = v; })} />
            </div>
            {t.legs.style === "curved" ? (
              <>
                <div className={s.row2}>
                  <LenField label="Curve (how far the foot sweeps)" name="leg-curve" value={t.legs.curveIn} min={0.5} max={8} onChange={(v) => update((d) => { d.table.legs.curveIn = v; })} />
                  <Pick label="Sweeps toward" name="leg-curve-to" value={t.legs.curveTo} options={[{ id: "corners", label: "The corners" }, { id: "ends", label: "The ends" }, { id: "sides", label: "The sides" }]} onChange={(v) => update((d) => { d.table.legs.curveTo = v; })} />
                </div>
                <p className={s.hint}>Tip: in the 3D, click a leg and drag its orange handle at the foot to bend it.</p>
              </>
            ) : null}
            {t.legs.style !== "round" && t.legs.style !== "splayed" ? <LenField label="Round the leg corners (radius)" name="leg-round" value={t.legs.roundIn} min={0} max={1.5} hint={t.legs.roundIn ? "Routed with a round-over bit, stopped at the apron joint." : "0 = crisp corners."} onChange={(v) => update((d) => { d.table.legs.roundIn = v; })} /> : null}
            <Check label="Aprons" checked={t.aprons.on} onChange={(v) => update((d) => { d.table.aprons.on = v; })} />
            {t.aprons.on ? (
              <div className={s.row3}>
                <LenField label="Apron height" name="apron-h" value={t.aprons.heightIn} min={1.5} max={10} onChange={(v) => update((d) => { d.table.aprons.heightIn = v; })} />
                <LenField label="Apron thickness" value={t.aprons.thickIn} min={0.5} max={2} onChange={(v) => update((d) => { d.table.aprons.thickIn = v; })} />
                <LenField label="Set back from the leg" value={t.aprons.setbackIn} min={0} max={1} onChange={(v) => update((d) => { d.table.aprons.setbackIn = v; })} />
              </div>
            ) : null}
            {!t.shelf.on ? <Seg label="Low stretchers" value={t.stretcher.style} options={[{ id: "none", label: "None" }, { id: "h", label: "H stretcher" }, { id: "box", label: "Box" }]} onChange={(v) => update((d) => { d.table.stretcher.style = v; })} /> : null}
            {t.stretcher.style !== "none" && !t.shelf.on ? <LenField label="Stretcher height" value={t.stretcher.heightIn} min={2} max={20} onChange={(v) => update((d) => { d.table.stretcher.heightIn = v; })} /> : null}
          </>
        ) : null}
        {leg || t.base.style === "waterfall" ? (
          <>
            <Check label="Lower shelf" name="shelf" checked={t.shelf.on} onChange={(v) => update((d) => { d.table.shelf.on = v; if (v) d.table.shelf.heightIn = Math.max(4, Math.round(d.table.heightIn * 0.3 * 2) / 2); })} />
            {t.shelf.on ? (
              <div className={s.row2}>
                <LenField label="Shelf height (to its top)" name="shelf-h" value={t.shelf.heightIn} min={2} max={30} onChange={(v) => update((d) => { d.table.shelf.heightIn = v; })} />
                <LenField label="Shelf thickness" value={t.shelf.thickIn} min={0.5} max={1.5} onChange={(v) => update((d) => { d.table.shelf.thickIn = v; })} />
              </div>
            ) : null}
            {t.shelf.on ? <p className={s.hint}>{leg ? "The shelf rides on two rails between the legs (they replace the low stretchers), screwed from below so it can move." : "The shelf is let into a dado in each side and glued: it also stiffens the waterfall."}</p> : null}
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
        {t.base.style.startsWith("metal") || t.base.style === "hairpin" ? <p className={s.hint} data-wood-bought-base="">This base is bought ready-made in steel — the shop builds the top and screws it on. Add the base’s price under Extras; the plan lists the screws and where they go.</p> : null}
        {t.base.style.startsWith("metal") || t.base.style === "hairpin" ? (
          <div className={s.row3}>
            <Pick label="Steel" value={t.metal.color} options={[{ id: "black", label: "Black" }, { id: "raw", label: "Raw steel" }, { id: "bronze", label: "Bronze" }]} onChange={(v) => update((d) => { d.table.metal.color = v; })} />
            {t.base.style !== "hairpin" && t.base.style !== "metal-hourglass" ? <LenField label="Tube" value={t.metal.tubeIn} min={1} max={4} onChange={(v) => update((d) => { d.table.metal.tubeIn = v; })} /> : <span />}
            {t.base.style !== "metal-hourglass" ? <LenField label="In from the ends" value={t.metal.insetIn} min={0} max={24} onChange={(v) => update((d) => { d.table.metal.insetIn = v; })} /> : <span />}
          </div>
        ) : null}
        <WoodPick label="Base wood (if not the top's)" value={t.base.species} allowNone onChange={(v) => update((d) => { d.table.base.species = v; })} />
      </div>
    </>
  );
}

function BoardSize({ design, update }: { design: WoodDesign; update: Update }) {
  const b = design.board;
  return (
    <div className={s.block} data-wood-card="board">
      <Seg label="Kind" name="board-use" value={b.use} options={(["cutting", "block", "counter"] as BoardUse[]).map((id) => ({ id, label: id === "cutting" ? "Cutting board" : id === "block" ? "Butcher block" : "Countertop / island" }))} onChange={(v) => update((d) => { const woods = d.board.woods; d.board = { ...defaultBoard(v === "block" ? "end" : d.board.grain === "face" ? "edge" : d.board.grain, v), woods }; d.title = BOARD_USE_LABEL[v]; })} />
      <div className={s.row3}>
        <LenField label="Length" name="b-length" value={b.lengthIn} min={6} max={b.use === "counter" ? 144 : 48} onChange={(v) => update((d) => { d.board.lengthIn = v; })} />
        <LenField label="Width" name="b-width" value={b.widthIn} min={4} max={b.use === "counter" ? 48 : 30} onChange={(v) => update((d) => { d.board.widthIn = v; })} />
        <LenField label="Thickness" name="b-thick" value={b.thickIn} min={0.5} max={6} onChange={(v) => update((d) => { d.board.thickIn = v; })} />
      </div>
    </div>
  );
}

function BoardShape({ design, update }: { design: WoodDesign; update: Update }) {
  const b = design.board;
  return (
    <div className={s.block} data-wood-card="board-shape">
      <span className={s.blockTitle}>{BOARD_USE_LABEL[b.use]}</span>
      <Seg label="Grain" name="grain" value={b.grain} options={[{ id: "edge", label: "Edge grain" }, { id: "end", label: "End grain" }, { id: "face", label: "Face grain" }]} onChange={(v) => update((d) => { d.board.grain = v; if (v === "end") { d.board.pattern = "checker"; d.board.stripIn = 1.5; d.board.thickIn = Math.max(1.5, d.board.thickIn); } if (v === "face") { d.board.stripIn = 5; d.board.thickIn = 1; } })} />
      <Seg label="Pattern" name="pattern" value={b.pattern} options={(b.grain === "end" ? [{ id: "checker", label: "Checkerboard" }, { id: "brick", label: "Brick" }, { id: "stripes", label: "Stripes" }, { id: "random", label: "Random" }, { id: "solid", label: "One wood" }] : b.grain === "edge" ? [{ id: "stripes", label: "Stripes" }, { id: "random", label: "Random strips" }, { id: "solid", label: "One wood" }] : [{ id: "stripes", label: "Stripes" }, { id: "solid", label: "One wood" }]) as Array<{ id: typeof b.pattern; label: string }>} onChange={(v) => update((d) => { d.board.pattern = v; if (v === "random" && d.board.woods.length < 3) d.board.woods = [...d.board.woods, "cherry", "white-oak"].slice(0, 4); })} />
      {b.pattern === "random" ? <div className={s.headActions}><button type="button" className={`${s.btn} ${s.small}`} data-wood-shuffle="" onClick={() => update((d) => { d.board.seed = (d.board.seed * 7 + 13) % 9973; })}>Shuffle the strips</button><span className={s.hint}>Mixed widths from about half to one and a half times the strip width, never the same wood twice side by side.</span></div> : null}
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
    </div>
  );
}

function BoxSize({ design, update }: { design: WoodDesign; update: Update }) {
  const x = design.box;
  return (
    <div className={s.block} data-wood-card="box">
      <div className={s.row3}>
        <LenField label="Length" value={x.lengthIn} min={3} max={48} onChange={(v) => update((d) => { d.box.lengthIn = v; })} />
        <LenField label="Width" value={x.widthIn} min={2} max={36} onChange={(v) => update((d) => { d.box.widthIn = v; })} />
        <LenField label="Height" value={x.heightIn} min={1} max={24} onChange={(v) => update((d) => { d.box.heightIn = v; })} />
      </div>
        <LenField label="Wall" value={x.wallIn} min={0.25} max={1.5} onChange={(v) => update((d) => { d.box.wallIn = v; })} />
    </div>
  );
}

function BoxShape({ design, update }: { design: WoodDesign; update: Update }) {
  const x = design.box;
  return (
    <div className={s.block} data-wood-card="box-shape">
      <span className={s.blockTitle}>The box</span>
        <Pick label="Corners" value={x.corner} options={[{ id: "auto", label: "Best for my shop" }, { id: "miter-spline", label: "Mitre with splines" }, { id: "miter", label: "Mitre" }, { id: "box-joint", label: "Box joints" }, { id: "dovetail", label: "Dovetails" }, { id: "rabbet", label: "Rabbet" }, { id: "butt", label: "Butt" }]} onChange={(v) => update((d) => { d.box.corner = v; })} />
      <div className={s.row2}>
        <Pick label="Bottom" value={x.bottom} options={[{ id: "plywood", label: "Plywood in a groove" }, { id: "solid", label: "Solid, floating" }]} onChange={(v) => update((d) => { d.box.bottom = v; })} />
        <Pick label="Lid" value={x.lid} options={[{ id: "lift-off", label: "Lift-off" }, { id: "hinged", label: "Hinged" }, { id: "sliding", label: "Sliding" }, { id: "none", label: "No lid" }]} onChange={(v) => update((d) => { d.box.lid = v; })} />
      </div>
      <NumField label="Dividers" value={x.dividers} min={0} max={6} onChange={(v) => update((d) => { d.box.dividers = v ?? 0; })} />
      <WoodPick label="Lid and splines (accent wood)" value={design.accent} allowNone onChange={(v) => update((d) => { d.accent = v; })} />
    </div>
  );
}

function JointBlock({ plan, design, update, shop }: { plan: ReturnType<typeof planProject>; design: WoodDesign; update: Update; shop: ShopProfile }) {
  return (
    <div className={s.block} data-wood-card="joints">
      <span className={s.blockTitle}>Connections · see each joint, choose yours</span>
      <JointChooser plan={plan} design={design} update={update} shop={shop} />
      {plan.joints.length ? (
        <details data-wood-joint-list="">
          <summary className={s.hint} style={{ cursor: "pointer" }}>Every joint in this piece, with its sizes ({plan.joints.length})</summary>
          <div style={{ display: "grid", gap: 10, paddingTop: 10 }}>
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
        </details>
      ) : <p className={s.hint}>Glue only.</p>}
    </div>
  );
}

function WoodBlock({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const sp = speciesOf(design.species);
  const f = finishOf(design.finish);
  const move = plan.checks.find((c) => c.id === "move-top");
  return (
    <div className={s.block} data-wood-card="wood">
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
      <div className={s.rule} />
      <span className={s.blockTitle}>The finish: which one, and why</span>
      <FinishChooser design={design} update={update} />
      <div className={s.row2}>
        <Pick label="Finish" name="finish" value={design.finish} options={FINISHES.map((x) => ({ id: x.id, label: x.name }))} onChange={(v) => update((d) => { d.finish = v; const fx = FINISHES.find((x) => x.id === v); if (fx && !fx.sheens.includes(d.sheen)) d.sheen = fx.sheens[0]; })} />
        <Pick label="Sheen" value={design.sheen} options={f.sheens.map((x) => ({ id: x, label: x }))} onChange={(v) => update((d) => { d.sheen = v; })} />
      </div>
      {!f.food && design.kind === "board" ? <Note tone="warn" title="This finish makes no food-contact claim">For a cutting board, pick a finish whose maker says it is food-safe (mineral oil and wax, for one).</Note> : null}
      <Pick label="Glue" value={design.glue} options={GLUES.map((g) => ({ id: g.id, label: `${g.name}${g.openMin ? ` — open ${g.openMin[0]}–${g.openMin[1]} min` : ""}` }))} onChange={(v) => update((d) => { d.glue = v; })} />
    </div>
  );
}

function PriceBlock({ design, update, plan }: { design: WoodDesign; update: Update; plan: ReturnType<typeof planProject> }) {
  const m = plan.money;
  const addExtra = (x: Extra) => update((d) => { d.extras.push(x); });
  const [name, setName] = React.useState("");
  const [cost, setCost] = React.useState<number | null>(null);
  const [kind, setKind] = React.useState<Extra["kind"]>(design.kind === "table" && design.table.base.style.startsWith("metal") ? "outsourced" : "hardware");
  return (
    <div className={s.block} data-wood-card="price">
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
    </div>
  );
}
