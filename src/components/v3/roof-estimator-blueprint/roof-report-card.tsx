// THE ROOF REPORT, ON THE ESTIMATOR (2026-11-19) — for everyone who has the Roof estimator.
//
// Owner, 2026-11-19: "lets forget about roof diagram because its not good in roofing estimator. lets make professional
// roof report without diagram, just good polished pic of the roof" — and, the report approved the same day: "make
// roof report live for everybody … roof report to the old subscribers you can add". This card stands under a measured
// roof (where the "Roof diagram · Admin preview" card stood, and then this card as an admin test) and opens that roof
// as the report PDF (lib/roofReport, GET /api/roof-report/pdf): the contractor's copy with the material list and its
// cost, the homeowner's without. The report draws no diagram; it marks ONE face of the roof on the photo.
//
// It costs the contractor nothing more: the roof is already measured, and the PDF is made once and kept
// (lib/roofReportShop/files subscriberPdf). The route asks again who is asking and whose roof it is.

export function RoofReportCard({ measurementId }: { measurementId: string }) {
  const href = (copy: "contractor" | "homeowner") => `/api/roof-report/pdf?id=${encodeURIComponent(measurementId)}&copy=${copy}`;
  return (
    <div className="card" data-roof-report-card>
      <div className="card-head">
        <div className="card-title">Instant roof report</div>
        <span className="chip ok">Included</span>
      </div>
      <p style={{ margin: "0 0 14px", color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>
        This roof as a PDF with your company on it: every measurement on the first page, the aerial photos with the roof&rsquo;s parts pinned, the roof at a glance, three ways to roof it, and the material list with its cost in this state. Your copy has the costs; the homeowner&rsquo;s copy does not.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a className="btn btn-primary" href={href("contractor")} target="_blank" rel="noopener" data-roof-report="contractor">
          Your copy (PDF)
        </a>
        <a className="btn btn-ghost" href={href("homeowner")} target="_blank" rel="noopener" data-roof-report="homeowner">
          Homeowner&rsquo;s copy
        </a>
      </div>
    </div>
  );
}
