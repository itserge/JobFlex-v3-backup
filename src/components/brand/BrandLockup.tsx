import { BrandMark } from "./BrandMark";
import "./brand-lockup.css";

/* THE MARK BESIDE ITS WORDS (owner, 2026-11-26). This is the one lockup of the
   JobFlex mark and a name. The sidebars, the top bars and drawers, the landing
   and public headers and footers, the app previews, the sign-in pages and the
   portals all draw it. The mark is sized FROM THE TEXT, never by a number of
   its own:

   - two lines (JOBFLEX / CONTRACTOR OS): the mark runs from the cap top of the
     first line to the baseline of the second;
   - one line (JobFlex): the mark is 1.3 × the cap height, centred on the line.

   The gap between the mark and the words is a third of the mark's height. A
   placement gives only the text's sizes, through custom properties on the
   lockup or any parent: --lk-name (the first line's font size), --lk-sub (the
   second line's), --lk-lines (the space between the lines).
   brand-lockup.css turns them into the font sizes and the mark, so the two
   cannot drift apart. The placement's own classes (nameClassName, …) carry
   weight, tracking, colour and overflow, never a font size or a line height.

   The mark standing alone (a folded rail, a square tile, an icon) is BrandMark,
   not this. */
export function BrandLockup({
  tone = "ink",
  name,
  sub,
  className = "",
  markClassName = "",
  textClassName = "",
  nameClassName = "",
  subClassName = "",
}: {
  tone?: "ink" | "paper";
  name: React.ReactNode;
  sub?: React.ReactNode;
  className?: string;
  markClassName?: string;
  textClassName?: string;
  nameClassName?: string;
  subClassName?: string;
}) {
  const two = sub != null && sub !== false && sub !== "";
  return (
    <span className={`jf-lockup${two ? "" : " jf-lockup--one"}${className ? ` ${className}` : ""}`}>
      <BrandMark tone={tone} className={`jf-lockup-mark${markClassName ? ` ${markClassName}` : ""}`} />
      <span className={`jf-lockup-txt${textClassName ? ` ${textClassName}` : ""}`}>
        <span className={`jf-lockup-name${nameClassName ? ` ${nameClassName}` : ""}`}>{name}</span>
        {two ? <span className={`jf-lockup-sub${subClassName ? ` ${subClassName}` : ""}`}>{sub}</span> : null}
      </span>
    </span>
  );
}
