import { notFound } from "next/navigation";
import { FIXTURES } from "@/lib/email/fixtures";
import { MARK_EMAIL_SRC, renderEmail } from "@/lib/email/renderEmail";
import { PUBLIC_ORIGIN } from "@/lib/publicUrl";
import { ACK_WORDS, SUPPORT_EMAIL, companyFrom, jobflexFrom, resolveSender, supportFrom, withHelpLine } from "@/lib/email/senders";
import { conversationLetter } from "@/lib/supportReply";
import { contractorLetter, topicDraft, type ContractorProfile } from "@/lib/adminMail/compose";
import { outreachLetter, OUTREACH_SENDER } from "@/lib/outreach/letter";

// Dev-only. No auth guard on purpose: dev.db has no seeded account, so an
// auth-gated gallery would be unreachable locally.
// Each letter shows its From and Reply-To as they go out (lib/email/senders, 2026-11-22) and, for JobFlex's own, the
// help line at its foot. Who sends a sample: the platform lockup is JobFlex's; a company lockup is the company's, but for
// the notices JobFlex sends to a company's own office (OFFICE).
export const dynamic = "force-dynamic";

const OFFICE = new Set(["b-owner-accepted", "b-new-lead", "b-weekly-report", "b-lead-offer", "b-support-ticket-high", "b-support-ticket-normal", "b-team-invite"]);
const SHOP = "Cedar & Oak Builders";
const SHOP_REPLY = "office@cedaroak.test";
const PLUS = "app+t-<ticket>-<signature>@jobflex.app";

type Shown = { id: string; label: string; note?: string; html: string; from: string; replyTo: string; help: boolean };

// The letters link the JobFlex mark at the live site (renderEmail MARK_EMAIL_SRC). Here it is read from this server's
// own public/brand, so the gallery shows the files of this checkout before they are deployed.
const localBrand = (html: string) => html.replaceAll(MARK_EMAIL_SRC, MARK_EMAIL_SRC.replace(PUBLIC_ORIGIN, ""));

function shown(id: string, label: string, note: string | undefined, html: string, who: { from?: string; replyTo?: string }): Shown {
  const s = resolveSender(who);
  const out = localBrand(html);
  return { id, label, note, html: s.help ? withHelpLine({ html: out }).html : out, from: s.from, replyTo: s.replyTo, help: s.help };
}

export default function EmailGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();

  const letters: Shown[] = FIXTURES.map((f) => {
    const company = f.doc.lockup.kind === "org" && !OFFICE.has(f.id);
    return shown(f.id, f.label, f.note, renderEmail(f.doc).html, company ? { from: companyFrom(f.doc.lockup.kind === "org" ? f.doc.lockup.name : SHOP), replyTo: SHOP_REPLY } : {});
  });

  // The letters that are not the house layout.
  const now = new Date("2026-11-22T15:00:00Z").toISOString();
  const answer = conversationLetter({ to: "customer", message: { from: "team", by: "Dmitriy", body: "We checked it: 32 squares is right, and the fix is live.\n\nThanks for the detail.", at: now }, ticket: { subject: "Roof squares look off", ref: "J7RCFS" }, history: [{ from: "customer", by: "Dana Ray", body: "The roof is 32 squares, not 41.", at: now }], link: "https://www.jobflex.app/dashboard/support?ticket=demo", replyByEmail: true });
  const toTeam = conversationLetter({ to: "team", message: { from: "customer", by: "Dana Ray", body: "Thanks, all good now.", at: now }, ticket: { subject: "Roof squares look off", ref: "J7RCFS", orgName: "Ray Roofing", customerEmail: "dana@ray.test" }, history: [], link: "https://www.jobflex.app/admin/support?ticket=demo", replyByEmail: true });
  const profile: ContractorProfile = {
    orgId: "org_demo", business: "Summit Roofing", owner: { name: "Mike Carter", firstName: "Mike", email: "mike@summit.test" }, trade: { key: "roofing", name: "Roofing" }, trades: ["Roofing"], joinedAt: new Date("2026-11-15T00:00:00Z").toISOString(),
    account: { kind: "trialing", status: "TRIALING", plan: "Professional", price: "$95/mo", daysLeft: 5, endsAt: new Date("2026-11-27T00:00:00Z").toISOString(), hasCard: true },
    built: { clients: 2, proposals: 1, jobs: 0 }, lastSeenAt: null, offer: { can: false, reason: "—" }, history: [], internal: false, optedOut: null,
  };
  const admin = contractorLetter({ draft: topicDraft("check-in", profile), p: profile, offer: false, base: "https://www.jobflex.app", sender: "Dmitriy", unsubscribeUrl: "https://www.jobflex.app/api/email/unsubscribe?o=org_demo&t=demo", postal: "Jobflex LLC · 1 Main St, Bothell, WA 98011" });
  const outreach = outreachLetter({ p: { name: "Mike Carter", business: "Summit Roofing", trade: "roofing" }, callMeUrl: "https://www.jobflex.app/call-me/demo", siteUrl: "https://www.jobflex.app/?utm_source=jobflex-email&utm_medium=outreach", unsubscribeUrl: "https://www.jobflex.app/api/email/unsubscribe?o=prospect_demo&t=demo", postal: "Jobflex LLC · 1 Main St, Bothell, WA 98011" });
  const ack = `<p style="font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;">${ACK_WORDS}</p>`;
  const more: Shown[] = [
    shown("support-answer", "Support · the team's answer to a customer", "lib/supportThread. Signed with the admin's first name over \"JobFlex support\"; Reply-To is the ticket's own address, so the answer stays in the conversation.", answer.html, { from: supportFrom(), replyTo: PLUS }),
    shown("support-to-team", "Support · a customer's message, to the team", "To the support inbox. Reply-To the ticket's address — a Reply goes into the conversation and reaches the customer from support@, never from the team member's own mailbox.", toTeam.html, { replyTo: PLUS }),
    shown("support-no-reply-ack", "Support · the note to a writer to no-reply@", "lib/support/emailTicket: once a day to one address, Auto-Submitted: auto-replied, Reply-To the new ticket.", ack, { replyTo: PLUS }),
    shown("admin-letter", "Admin console · a letter to a contractor", "lib/adminMail: from JobFlex Support, Reply-To support@, signed with the admin's first name — never the admin's address.", admin.html, { from: supportFrom(), replyTo: SUPPORT_EMAIL }),
    shown("outreach", "Outreach · the one letter to a contractor", "lib/outreach: from \"JobFlex Team\" on no-reply@, answers to support@.", outreach.html, { from: jobflexFrom(OUTREACH_SENDER) }),
  ];

  const all = [...letters, ...more];
  const mono = { fontFamily: "monospace", fontSize: 12, letterSpacing: ".02em", color: "#333", margin: "0 0 10px" } as const;
  return (
    <main style={{ background: "#ebe8e1", minHeight: "100vh", padding: "32px 24px" }}>
      <h1 style={{ fontFamily: "Inter,sans-serif", fontSize: 30, fontWeight: 900, textTransform: "uppercase", letterSpacing: "-.03em", margin: "0 0 6px" }}>Email gallery</h1>
      <p style={{ fontFamily: "monospace", fontSize: 12, letterSpacing: ".1em", textTransform: "uppercase", color: "#555", margin: "0 0 8px" }}>
        {all.length} letters · 560px and 375px
      </p>
      <p style={{ ...mono, maxWidth: "100ch" }}>
        From and Reply-To as they go out with this server&apos;s NO_REPLY_EMAIL ({jobflexFrom()}). JobFlex&apos;s own letters carry the help line; a company&apos;s answer to the company ({SHOP_REPLY} here).
      </p>
      <nav style={{ ...mono, margin: "0 0 32px", lineHeight: 1.9 }}>
        {all.map((f) => (
          <a key={f.id} href={`#${f.id}`} style={{ marginRight: 14, color: "#1854a0" }}>
            {f.id}
          </a>
        ))}
      </nav>

      {all.map((f) => (
        <section key={f.id} id={f.id} style={{ marginBottom: 48 }} data-email-sample={f.id} data-from={f.from} data-reply-to={f.replyTo} data-help={f.help ? "1" : "0"}>
          <h2 style={{ fontFamily: "Inter,sans-serif", fontSize: 17, fontWeight: 800, margin: "0 0 4px" }}>{f.label}</h2>
          {f.note ? <p style={{ fontFamily: "Inter,sans-serif", fontSize: 13, color: "#555", margin: "0 0 6px", maxWidth: "80ch" }}>{f.note}</p> : null}
          <p style={mono}>
            From <b>{f.from}</b> · Reply-To <b>{f.replyTo}</b> · {f.help ? "help line at the foot" : "no help line"}
          </p>
          <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
            <iframe title={`${f.id}-wide`} srcDoc={f.html} style={{ width: 620, maxWidth: "100%", height: 900, border: "2px solid #0a0a0a", borderRadius: 2, background: "#fff" }} />
            <iframe title={`${f.id}-narrow`} srcDoc={f.html} style={{ width: 375, maxWidth: "100%", height: 900, border: "2px solid #0a0a0a", borderRadius: 2, background: "#fff" }} />
          </div>
        </section>
      ))}
    </main>
  );
}
