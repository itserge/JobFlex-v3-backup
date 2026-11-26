import { MARK_PATH, MARK_VIEWBOX } from "@/lib/brand/mark";
import "./brand-mark.css";

/* THE JOBFLEX MARK (owner, 2026-11-26). This is the one component that draws it
   in the app: the sidebars and top bars, the landing and public pages, the
   sign-in pages, the portals and the drawn app previews. The geometry lives in
   lib/brand/mark.ts, and the files (icons, email, avatars) in public/brand/ are
   written from it.

   It is an inline vector, so it is sharp at any size and coloured by CSS:
   `tone="ink"` for a light surface, `tone="paper"` for a dark one, or
   `tone="tile"` for the white mark on the black square (an avatar or app icon).

   The box is the footprint the old J held, so nothing around it moves. A
   placement sets the height through --jf-mark-h, or sizes the box with its
   own class. The glyph sits centred inside the box at its own proportions.
   Decorative, because the wordmark or the link's label names the brand; pass
   `label` when the mark stands alone. */
export function BrandMark({
  tone = "ink",
  className = "",
  label,
}: {
  tone?: "ink" | "paper" | "tile";
  className?: string;
  label?: string;
}) {
  return (
    <span
      className={`jf-mark jf-mark--${tone}${className ? ` ${className}` : ""}`}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <svg viewBox={MARK_VIEWBOX} focusable="false" aria-hidden="true">
        <path d={MARK_PATH} fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}
