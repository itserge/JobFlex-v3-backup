import { BrandLockup } from "@/components/brand/BrandLockup";

/* The full lockup: the JobFlex mark beside JOBFLEX / CONTRACTOR OS
   (components/brand/BrandLockup sizes the mark from the text: cap top of
   JOBFLEX to the baseline of the kicker), on the blueprint's flat ink plate,
   the kicker in sky. `dark` is for placement on an already-dark surface, where
   the plate would disappear; there the plate is dropped. The plate keeps the
   height the old, taller mark gave it (min-height in landing-e.css), so
   nothing around a lockup moved. */
export function Logo({
  dark = false,
  className = "",
}: {
  dark?: boolean;
  className?: string;
}) {
  return (
    <span className={`lp-brand${dark ? " lp-brand--bare" : ""}${className ? ` ${className}` : ""}`}>
      <BrandLockup tone="paper" name="JOBFLEX" sub="Contractor OS" textClassName="lp-brand-txt" nameClassName="lp-brand-name" subClassName="lp-brand-sub" />
    </span>
  );
}
