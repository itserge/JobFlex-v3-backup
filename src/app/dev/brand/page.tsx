/* eslint-disable @next/next/no-img-element -- the brand files themselves, shown at their own pixel sizes */
// DEV GALLERY — the JobFlex mark (owner, 2026-11-26): every variant from public/brand/ side by side on a light and a
// dark ground at 16, 32, 64 and 256 px, the icons at their real sizes, and the UI component (BrandMark) in its three
// tones. Dev-only, like /dev/emails: a production build 404s it.
import { notFound } from "next/navigation";
import { BrandMark } from "@/components/brand/BrandMark";
import { BRAND_ICON_V } from "@/lib/brand/mark";

export const dynamic = "force-dynamic";

const SIZES = [16, 32, 64, 256];
const VARIANTS: Array<{ file: string; label: string; square: boolean }> = [
  { file: "/brand/jf-mark-white.svg", label: "White glyph · for dark surfaces", square: false },
  { file: "/brand/jf-mark-ink.svg", label: "Ink glyph (--ink) · for light surfaces", square: false },
  { file: "/brand/jf-mark-tile.svg", label: "White on the black square · icons, avatars", square: true },
  { file: "/brand/jf-mark-app.svg", label: "Rounded tile · app icons", square: true },
];
const ICONS: Array<{ file: string; size: number; label: string }> = [
  { file: `/favicon.ico?v=${BRAND_ICON_V}`, size: 16, label: "favicon.ico · 16" },
  { file: "/brand/jf-icon-32.png", size: 32, label: "jf-icon-32.png" },
  { file: "/brand/jf-mark-email.png", size: 38, label: "jf-mark-email.png at 38 (email)" },
  { file: "/brand/jf-apple-touch-180.png", size: 180, label: "jf-apple-touch-180.png" },
  { file: "/brand/jf-app-192.png", size: 192, label: "jf-app-192.png (manifest)" },
  { file: "/brand/jf-icon-192.png", size: 192, label: "jf-icon-192.png" },
  { file: "/brand/jf-maskable-512.png", size: 192, label: "jf-maskable-512.png at 192" },
];
const GROUNDS = [
  { name: "Light", bg: "#f2f0eb", fg: "#0a0a0a" },
  { name: "Dark", bg: "#202124", fg: "#e8eaed" },
];

const mono = { fontFamily: "monospace", fontSize: 12, letterSpacing: ".04em" } as const;

export default function BrandGallery() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main style={{ background: "#ebe8e1", minHeight: "100vh", padding: "32px 24px", fontFamily: "Inter,sans-serif" }}>
      <h1 style={{ fontSize: 30, fontWeight: 900, textTransform: "uppercase", letterSpacing: "-.03em", margin: "0 0 6px" }}>The JobFlex mark</h1>
      <p style={{ ...mono, color: "#555", margin: "0 0 28px" }}>
        lib/brand/mark.ts → BrandMark (UI) · public/brand/* (node scripts/brand-icons.mts)
      </p>

      {GROUNDS.map((g) => (
        <section key={g.name} data-ground={g.name} style={{ background: g.bg, color: g.fg, padding: 24, marginBottom: 24, border: "2px solid #0a0a0a" }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, margin: "0 0 16px" }}>{g.name} ground</h2>
          {VARIANTS.map((v) => (
            <div key={v.file} style={{ display: "flex", alignItems: "flex-end", gap: 28, marginBottom: 22, flexWrap: "wrap" }}>
              <div style={{ ...mono, width: 260 }}>{v.label}</div>
              {SIZES.map((s) => (
                <figure key={s} style={{ margin: 0, textAlign: "center" }}>
                  <img src={v.file} alt="JobFlex" width={s} height={v.square ? s : undefined} style={{ display: "block", width: s, height: "auto" }} />
                  <figcaption style={{ ...mono, marginTop: 6, opacity: 0.7 }}>{s}</figcaption>
                </figure>
              ))}
            </div>
          ))}
          <div style={{ display: "flex", alignItems: "flex-end", gap: 28, flexWrap: "wrap", marginTop: 8 }}>
            <div style={{ ...mono, width: 260 }}>Icons at their real size</div>
            {ICONS.map((i) => (
              <figure key={i.file} style={{ margin: 0, textAlign: "center" }}>
                <img src={i.file} alt="JobFlex" width={i.size} height={i.size} style={{ display: "block" }} />
                <figcaption style={{ ...mono, marginTop: 6, opacity: 0.7, maxWidth: 140 }}>{i.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}

      <section style={{ padding: 24, background: "#fff", border: "2px solid #0a0a0a" }}>
        <h2 style={{ fontSize: 17, fontWeight: 800, margin: "0 0 16px" }}>The UI component (BrandMark)</h2>
        <div style={{ display: "flex", gap: 28, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BrandMark />
            <b style={{ fontSize: 20 }}>JobFlex</b>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#0a0a0a", color: "#f2f0eb", padding: "10px 16px" }}>
            <BrandMark tone="paper" className="dev-mark-lg" />
            <span style={{ fontWeight: 900, letterSpacing: ".01em" }}>JOBFLEX</span>
          </div>
          <BrandMark tone="tile" className="dev-mark-tile" />
        </div>
        <style>{`.dev-mark-lg{--jf-mark-h:49px}.dev-mark-tile{width:64px;height:64px}`}</style>
      </section>
    </main>
  );
}
