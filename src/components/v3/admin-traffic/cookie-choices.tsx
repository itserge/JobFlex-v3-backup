import { consentSummary, type ConsentTally } from "@/lib/consentStats";

/* THE COOKIE STRIP IN NUMBERS (owner, 2026-11-30): seven days of the strip's own count (lib/consentStats) — how many
   browsers saw it, accepted, kept only the essential cookies, or have not chosen; the US apart. Counted by the site
   itself, so a visitor who refused analytics and one in an opt-in country are in it; PostHog's `cookie_*` events are
   only those who allow analytics. Server-rendered on Admin → Traffic. */
const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "—");
const cell: React.CSSProperties = { padding: "9px 12px", borderTop: "1px solid var(--ink-line)", textAlign: "right", fontVariantNumeric: "tabular-nums" };
const head: React.CSSProperties = { padding: "8px 12px", textAlign: "right", fontFamily: "var(--font-mono, monospace)", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--ink-muted)" };

function Row({ name, t, strong }: { name: string; t: ConsentTally; strong?: boolean }) {
  const w = strong ? 800 : 500;
  return (
    <tr data-cookie-row={name}>
      <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: w }}>{name}</th>
      <td style={{ ...cell, fontWeight: w }}>{t.shown}</td>
      <td style={{ ...cell, fontWeight: w }}>{t.accept} <span style={{ color: "var(--ink-muted)", fontWeight: 500 }}>· {pct(t.accept, t.shown)}</span></td>
      <td style={{ ...cell, fontWeight: w }}>{t.essential} <span style={{ color: "var(--ink-muted)", fontWeight: 500 }}>· {pct(t.essential, t.shown)}</span></td>
      <td style={{ ...cell, fontWeight: w }}>{t.undecided} <span style={{ color: "var(--ink-muted)", fontWeight: 500 }}>· {pct(t.undecided, t.shown)}</span></td>
      <td style={{ ...cell, fontWeight: w }}>{t.dns}</td>
    </tr>
  );
}

export async function CookieChoices() {
  const s = await consentSummary(7).catch(() => null);
  if (!s) return null;
  const others = s.countries.filter((c) => c.country !== "US" && c.shown > 0).slice(0, 5);
  return (
    <section data-cookie-choices aria-label="Cookie notice, last 7 days" style={{ marginTop: 22, border: "1.5px solid var(--ink)", background: "var(--paper-deep)", borderRadius: "var(--radius)" }}>
      <div style={{ padding: "12px 12px 10px" }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.02em" }}>Cookie notice · last 7 days</h2>
        <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.45, color: "var(--ink-muted)" }}>
          {s.from} – {s.to} (UTC). Browsers that saw the notice, and what they chose. “No choice yet” kept using the site with the country’s default.
        </p>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr>
              <th scope="col" style={{ ...head, textAlign: "left" }}>Where</th>
              <th scope="col" style={head}>Shown</th>
              <th scope="col" style={head}>Accept all</th>
              <th scope="col" style={head}>Essential only</th>
              <th scope="col" style={head}>No choice yet</th>
              <th scope="col" style={head}>Do not sell</th>
            </tr>
          </thead>
          <tbody>
            <Row name="All countries" t={s.all} strong />
            <Row name="United States" t={s.us} strong />
            <Row name="EU / EEA / UK / CH (consent first)" t={s.optin} />
            {others.map((c) => <Row key={c.country} name={c.country === "ZZ" ? "Unknown country" : c.country} t={c} />)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
