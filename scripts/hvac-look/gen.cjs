// THE HVAC WORKSPACE'S ONE LOOK — the tool that writes it into the older pages' stylesheets (2026-12-10).
//
// Inside the HVAC workspace's frame (components/v3/hvac-home/hvac-shell.tsx, class `hv-one`, the people with the
// new look only) the older pages — the estimator, the service desk, the inventory, the service menu, the catalog
// and the shared pieces they borrow — wear the workspace's look. Each of their CSS modules ends with a block
// "THE MODERN LOOK". This tool writes that block; nobody edits it by hand.
//
// What it writes, for every rule of the classic stylesheet above the block: every declaration of the "look"
// families (borders, radius, shadow, type, background) again, in the same order, under the frame's class, with
// what a token cannot say turned over — caps to sentence case, mono to the text face, ink borders to slate lines,
// hard offset shadows to soft ones, 900 to 800, small type a step up. Because every such declaration is repeated
// (changed or not), inside the frame the block replaces those families whole and the classic cascade among them is
// kept; layout, spacing and sizes are still the classic rules. Outside the frame nothing in a block matches.
//
// After the repeated rules come the page's own pieces (the band on top, the tabs as a track, the tiles of figures)
// from <name>.extra.css beside this file — shared.extra.css first for the pages that have a page head. In those
// files `HV` stands for the frame's prefix, `HVL` for the overlay layer's (a side sheet drawn outside the page),
// `HVS` for a BlueprintSheet's, `HVB` for frame and layer both.
//
//   node scripts/hvac-look/gen.cjs            write every module's block
//   node scripts/hvac-look/gen.cjs desk       only the modules whose name has that text
//   node scripts/hvac-look/gen.cjs --check    write nothing; exit 1 if a block is not what this tool would write
//
// To change one of those pages: change the classic rule (or the page's .extra.css), run this, look at the page
// inside the frame AND outside it.
const fs = require("fs");
const path = require("path");
const postcss = require("postcss");
const R = path.resolve(__dirname, "../..") + path.sep;
const HERE = __dirname;
const MARK = "/* ===== THE MODERN LOOK";

const MODULES = [
  { name: "desk", file: "src/components/v3/service-desk-blueprint/service-desk.module.css" },
  { name: "inventory", file: "src/components/v3/inventory-blueprint/inventory.module.css" },
  { name: "services", file: "src/components/v3/hvac-services-blueprint/hvac-services.module.css" },
  { name: "catalog", file: "src/components/v3/hvac-catalog/hvac-catalog.module.css" },
  { name: "estimator", file: "src/components/v3/hvac-estimator-blueprint/hvac-estimator.module.css" },
  // two shared pieces the estimator borrows: the price lines and the connect-to-stock choice
  { name: "lines", file: "src/components/v3/manual-card-lab/lines-v2/lines-v2.module.css", shared: false },
  { name: "invlink", file: "src/components/v3/inventory-link/inventory-link-choice.module.css", shared: false, bare: true },
  // two more the inventory's side sheets are made of (drawn in the overlay layer)
  { name: "invforms", file: "src/components/v3/roofing-inventory/roofing-inventory-forms.module.css", shared: false, bare: "both" },
  { name: "stocklist", file: "src/components/v3/roofing-inventory/stock-list-editor.module.css", shared: false, bare: "both" },
];

const P_CONTENT = ":global(.jf-blueprint .content .hv-one)";
const P_LAYER = ":global(.hv-one-root .jf-blueprint .inv-layer)";
const P_SHEET = ":global(.hv-one-root .bps)";

/** One classic selector → the selector(s) that match inside the frame. */
function mapSelector(sel, problems, bare) {
  const s = sel.trim();
  // a module whose rules carry no dashboard prefix (they start at their own class): the frame goes in front
  if (bare) return (bare === "both" ? [P_CONTENT, P_LAYER] : [P_CONTENT]).map((p) => `${p} ${s}`);
  const tries = [
    [":global(.jf-blueprint .content)", [P_CONTENT]],
    [":global(.jf-blueprint :is(.content, .inv-layer))", [P_CONTENT, P_LAYER]],
    [":global(.jf-blueprint .inv-layer)", [P_LAYER]],
    [":global(.bps)", [P_SHEET]],
    [":global(.jf-blueprint)", [P_CONTENT]],
  ];
  for (const [from, to] of tries) if (s.startsWith(from)) return to.map((p) => p + s.slice(from.length));
  problems.push(s);
  return [];
}

const LOOK = /^(border(-(top|right|bottom|left))?(-(color|width|style))?|border-radius|border-(top|bottom)-(left|right)-radius|box-shadow|text-transform|letter-spacing|font-family|font-size|font-weight|background|background-color)$/;
const INK = /var\(--ink(-soft)?\)|#0a0a0a\b|#000000\b|#000\b|#111\b/i;
const HAIR = /var\(--hair(-soft)?\)/;
const NAMED_BOX = /(^|[\s>+~])\.(card|panel|kpis|steps|tabs|rail|sum|sheet|sh|tbl|box|sec|bo|tier|cv|zone|guide|grp|swap|how|recent|chart|permit|assump|notes|fit|design|intake)(?![\w-])[^\s>+~]*$/;

function context(rule, selectorText) {
  const d = {};
  rule.walkDecls((x) => { d[x.prop] = x.value; });
  const rest = selectorText.replace(/:global\([^)]*\)/g, "");
  const px = (v) => { const m = /^(-?[\d.]+)px/.exec(String(v || "").trim()); return m ? parseFloat(m[1]) : null; };
  const size = px(d["font-size"]);
  const pad = px(d.padding);
  const caps = /uppercase/.test(d["text-transform"] || "");
  const mono = /font-mono|--mono\b/.test(d["font-family"] || "");
  const height = px(d.height);
  return {
    d, size, caps, mono,
    active: /(--on|--sel|--active|--open|--cur|--picked|--chosen)(?![\w-])|\.(on|active|cur|picked|chosen|now|is-on)(?![\w-])|\[aria-(selected|current|checked|pressed)(=|\])|\[data-on\]|:checked/.test(rest),
    done: /(--done|--ok)(?![\w-])|\.(done|got|ok)(?![\w-])/.test(rest),
    hover: /:hover/.test(rest),
    focus: /:focus/.test(rest),
    control: (height !== null && height <= 56) || /pointer/.test(d.cursor || "") || /(^|[\s>+~.])(btn|in|sel|ta|search|chip|tab|seg|field|input|select)(?![\w])/.test(rest),
    container: NAMED_BOX.test(rest) || (pad !== null && pad >= 14 && height === null && (d.border || d["box-shadow"] || /#fff/.test(d.background || ""))),
  };
}

function border(value, c) {
  const v = value.trim();
  if (v === "none" || v === "0" || /var\(--border(-thin)?\)/.test(v)) return v;
  const m = /^([\d.]+)px\s+(solid|dashed|dotted)\s+(.+)$/.exec(v);
  if (!m) return v;
  const w = parseFloat(m[1]);
  const style = m[2];
  let color = m[3];
  if (INK.test(color)) {
    if (w >= 3) return `${m[1]}px ${style} var(--hv-line-strong)`;
    if (style !== "solid") return `1.5px ${style} #c3cad6`;
    color = c.active || c.focus ? "var(--hv-blue)" : c.hover ? "#b6cbee" : c.control ? "var(--hv-line-strong)" : "var(--hv-line)";
    return `1px solid ${color}`;
  }
  if (w >= 3) return v;
  if (HAIR.test(color)) return `1px ${style} ${color}`;
  if (w > 1) return `1px ${style} ${color}`;
  return v;
}
function borderColor(value, c) {
  if (!INK.test(value)) return value;
  return c.active || c.focus ? "var(--hv-blue)" : c.hover ? "#b6cbee" : c.control ? "var(--hv-line-strong)" : "var(--hv-line)";
}
function borderWidth(value) {
  return value.replace(/\b(1\.5|2)px\b/g, "1px");
}
function radius(value, c) {
  const v = value.trim();
  if (/^var\(--radius\)$/.test(v)) return c.container ? "16px" : v;
  const m = /^([\d.]+)px$/.exec(v);
  if (m && parseFloat(m[1]) <= 4) return "8px";
  return v;
}
function shadow(value, c) {
  const v = value.trim();
  // a hard offset (no blur): ink or grey becomes the soft shadow; a colour (the chosen one's blue) becomes a ring
  const m = /^(-?[\d.]+)px\s+(-?[\d.]+)px\s+0(px)?\s+(.+)$/.exec(v);
  if (m && !/,/.test(v)) {
    if (/var\(--(ink|shadow)\)|#0a0a0a|^rgba?\(/i.test(m[4])) return c.hover ? "var(--hv-lift)" : "var(--hv-shadow)";
    return `0 0 0 3px color-mix(in srgb, ${m[4]} 18%, transparent)`;
  }
  return v;
}
function spacing(value) {
  const v = value.trim();
  const em = /^(-?[\d.]+)em$/.exec(v);
  if (em) { const n = parseFloat(em[1]); if (n >= 0.02) return "0"; if (n <= -0.02) return "-0.012em"; return v; }
  const px = /^(-?[\d.]+)px$/.exec(v);
  if (px && parseFloat(px[1]) > 0.2) return "0";
  return v;
}
function fontSize(value, c) {
  // Small type was sized for caps and mono; in sentence case it needs a step more to read. Larger sizes move only
  // where the rule itself was caps or mono.
  const m = /^([\d.]+)px$/.exec(value.trim());
  if (!m) return value;
  const n = parseFloat(m[1]);
  const to = n <= 9.5 ? 11.5 : n <= 10.5 ? 12 : n <= 11.5 ? 12.5 : n <= 12.5 && (c.caps || c.mono) ? 13 : n;
  return `${to}px`;
}
function weight(value, c) {
  const v = value.trim();
  if (v === "900") return "800";
  if (v === "800" && c.caps && c.size !== null && c.size <= 12) return "700";
  return v;
}
function background(value, c) {
  const v = value.trim();
  if (/^(var\(--ink\)|#0a0a0a)$/i.test(v)) return c.done ? "var(--hv-green)" : c.active ? "var(--hv-blue)" : v;
  return v;
}

function transform(decl, c) {
  const p = decl.prop;
  let v = decl.value;
  if (/^border(-(top|right|bottom|left))?$/.test(p)) v = border(v, c);
  else if (/^border(-(top|right|bottom|left))?-color$/.test(p)) v = borderColor(v, c);
  else if (/^border(-(top|right|bottom|left))?-width$/.test(p)) v = borderWidth(v);
  else if (/radius$/.test(p)) v = radius(v, c);
  else if (p === "box-shadow") v = shadow(v, c);
  else if (p === "text-transform") v = /uppercase/.test(v) ? "none" : v;
  else if (p === "letter-spacing") v = spacing(v);
  else if (p === "font-family") v = /font-mono|--mono\b/.test(v) ? "var(--font)" : v;
  else if (p === "font-size") v = fontSize(v, c);
  else if (p === "font-weight") v = weight(v, c);
  else if (p === "background" || p === "background-color") v = background(v, c);
  return `${p}: ${v}${decl.important ? " !important" : ""}`;
}

function emitRule(rule, out, indent, problems, stats, bare) {
  // a rule that says nothing of the look (layout only) is not repeated
  const c = context(rule, rule.selector);
  const decls = [];
  rule.each((n) => { if (n.type === "decl" && LOOK.test(n.prop)) decls.push(transform(n, c)); });
  if (!decls.length) return;
  const sels = rule.selectors.flatMap((s) => mapSelector(s, problems, bare));
  if (!sels.length) return;
  stats.rules++;
  out.push(`${indent}${sels.join(", ")} { ${decls.join("; ")}; }`);
}

function expandExtra(text) {
  // whole-word placeholders at the start of a selector
  return text
    .replace(/(^|[,{}\n]\s*)HVB(?=\s)([^,{]*)/g, (_, a, rest) => `${a}${P_CONTENT}${rest}, ${P_LAYER}${rest}`)
    .replace(/(^|[,{}\n]\s*)HVL(?=\s)/g, `$1${P_LAYER}`)
    .replace(/(^|[,{}\n]\s*)HVS(?=\s)/g, `$1${P_SHEET}`)
    .replace(/(^|[,{}\n]\s*)HV(?=\s)/g, `$1${P_CONTENT}`);
}

const CHECK = process.argv.includes("--check");
const only = process.argv.slice(2).find((a) => !a.startsWith("--")) || "";
let stale = 0;
for (const m of MODULES) {
  if (only && !m.name.includes(only)) continue;
  const file = R + m.file;
  const css = fs.readFileSync(file, "utf8");
  const at = css.indexOf(MARK);
  const classic = (at >= 0 ? css.slice(0, at) : css).replace(/\s+$/, "") + "\n";
  const root = postcss.parse(classic);
  const out = [];
  const problems = [];
  const stats = { rules: 0 };
  for (const node of root.nodes) {
    if (node.type === "rule") emitRule(node, out, "", problems, stats, m.bare);
    else if (node.type === "atrule" && node.name === "media") {
      const inner = [];
      node.each((r) => { if (r.type === "rule") emitRule(r, inner, "  ", problems, stats, m.bare); });
      if (inner.length) out.push(`@media ${node.params} {\n${inner.join("\n")}\n}`);
    }
  }
  const shared = m.shared !== false && fs.existsSync(path.join(HERE, "shared.extra.css")) ? fs.readFileSync(path.join(HERE, "shared.extra.css"), "utf8") : "";
  const own = fs.existsSync(path.join(HERE, `${m.name}.extra.css`)) ? fs.readFileSync(path.join(HERE, `${m.name}.extra.css`), "utf8") : "";
  const extra = expandExtra(`${shared}\n${own}`.trim());
  const head = `${MARK} =====
   WRITTEN BY scripts/hvac-look/gen.cjs — do not edit this block by hand.
   Inside the HVAC workspace's frame (hvac-shell.tsx — the people with the new look only) these rules wear the
   workspace's look: hvac-one-look.css says the dashboard's tokens again in its palette, and this block says the
   rest — sentence case for caps, the text face for mono, slate lines for ink borders, soft shadows for hard ones.
   The first part repeats, in the same order, every rule above for those properties only, so inside the frame it
   replaces them whole and the layout stays the classic one. The second part is this stylesheet's own pieces, from
   scripts/hvac-look/*.extra.css. Outside the frame nothing here matches.
   Changed a rule above? Run: node scripts/hvac-look/gen.cjs */
`;
  const block = `${head}\n${out.join("\n")}\n\n/* — this page's own pieces — */\n${extra}\n`;
  const next = `${classic}\n${block}`;
  // it must still parse
  let total = 0;
  postcss.parse(next).walkRules(() => total++);
  if (CHECK) {
    const same = next === css;
    if (!same) stale++;
    console.log(`${m.name}: ${same ? "up to date" : "STALE — run node scripts/hvac-look/gen.cjs"}`);
    continue;
  }
  if (next !== css) fs.writeFileSync(file, next);
  console.log(`${m.name}: ${stats.rules} rules repeated, ${total} rules in the file, ${(Buffer.byteLength(next) / 1024).toFixed(0)} KB${problems.length ? `, no frame prefix for ${problems.length}: ${problems.slice(0, 3).join(" | ")}` : ""}`);
}
if (CHECK && stale) process.exit(1);
