// THE ROOF REPORT, ON THE ESTIMATOR (2026-11-19) — platform admins only, while it is tested.
//
// Owner, 2026-11-19: "lets forget about roof diagram because its not good in roofing estimator. lets make professional
// roof report without diagram, just good polished pic of the roof". This card stands where the "Roof diagram · Admin
// preview" card stood (components/v3/admin-roof-lab/roof-diagram-preview — no longer shown here, so no drawing is
// started and no AI run is paid for when an admin opens a roof). It opens the measured roof as the report PDF
// (lib/roofReport, GET /api/admin/roof-report/pdf): the contractor's copy with the material list and its cost, the
// homeowner's without. The report draws no diagram; it marks ONE face of the roof on the photo (lib/roofReport/showFace).
// A contractor gets no card; the route asks who is asking again on its own.

export function RoofReportAdminCard({ measurementId }: { measurementId: string }) {
  const href = (copy: "contractor" | "homeowner") => `/api/admin/roof-report/pdf?id=${encodeURIComponent(measurementId)}&copy=${copy}`;
  return (
    <div className="card" data-roof-report-card>
      <div className="card-head">
        <div className="card-title">Roof report</div>
        <span className="chip wait">Admin test</span>
      </div>
      <p style={{ margin: "0 0 14px", color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>
        This roof as a PDF: the aerial photos, the roof at a glance, one face marked on the photo, three ways to roof it, and the material list with its cost in this state. Only JobFlex admins see this card.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a className="btn btn-primary" href={href("contractor")} target="_blank" rel="noopener" data-roof-report="contractor">
          Contractor copy
        </a>
        <a className="btn btn-ghost" href={href("homeowner")} target="_blank" rel="noopener" data-roof-report="homeowner">
          Homeowner copy
        </a>
      </div>
    </div>
  );
}
