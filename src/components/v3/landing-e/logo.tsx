import { BrandMark } from "@/components/brand/BrandMark";

/* The full lockup: the JobFlex mark (components/brand/BrandMark) in the box the
   old mark held (.lp-mark-box, sized by --lp-mark-size in landing-e.css), the blueprint's flat ink plate, the JOBFLEX wordmark and the
   CONTRACTOR OS kicker in sky. `dark` is for placement on an already-dark
   surface, where the plate would disappear — there the mark goes to paper and
   the plate is dropped. */
export function Logo({
  dark = false,
  className = "",
}: {
  dark?: boolean;
  className?: string;
}) {
  if (dark) {
    return (
      <span className={`lp-brand lp-brand--bare ${className}`}>
        <BrandMark tone="paper" className="lp-mark-box" />
        <span className="lp-brand-txt">
          <span className="lp-brand-name">JOBFLEX</span>
          <span className="lp-brand-sub">Contractor OS</span>
        </span>
      </span>
    );
  }
  return (
    <span className={`lp-brand ${className}`}>
      <BrandMark tone="paper" className="lp-mark-box" />
      <span className="lp-brand-txt">
        <span className="lp-brand-name">JOBFLEX</span>
        <span className="lp-brand-sub">Contractor OS</span>
      </span>
    </span>
  );
}
