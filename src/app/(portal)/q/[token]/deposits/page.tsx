// GET PAID BY CARD — /q/<token>/deposits (2026-11-20, lib/subPay). The link the office emails a sub so the company can
// pay them by card through JobFlex: opening it sends the sub to Stripe's own onboarding page for their deposit account
// (made the first time), and Stripe sends them back here with ?done=1, where the account is read again and the page
// says where it stands. ?again=1 is Stripe's way back when its link has expired: a fresh one, the same as opening it.
// The token is the sub's quote link's (no sign-in); paused while the company is on the Free plan, as that page is.
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { appBaseUrl } from "@/lib/appUrl";
import { publicLinkPaused } from "@/lib/publicLinks";
import { LinkPaused } from "@/components/v3/upgrade-gate/link-paused";
import { depositsDone, depositsStart } from "@/lib/subPay/server";
import "./deposits.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Get paid by card — JobFlex",
  description: "Set up card deposits so a company can pay you by card through JobFlex.",
  robots: { index: false, follow: false },
};

function Card({ title, words, button, state }: { title: string; words: string[]; button?: { href: string; label: string; quiet?: boolean }; state: "ready" | "wait" | "off" }) {
  return (
    <main className="jf-deposits" data-deposits={state}>
      <section className="jf-deposits-card" role="status">
        <span className="jf-deposits-mark" aria-hidden="true">
          {state === "ready" ? "✓" : state === "wait" ? "…" : "!"}
        </span>
        <h1 className="jf-deposits-h">{title}</h1>
        {words.map((w, i) => (
          <p key={i} className="jf-deposits-p">
            {w}
          </p>
        ))}
        {button ? (
          <a className={button.quiet ? "jf-deposits-link" : "jf-deposits-btn"} href={button.href} data-deposits-again>
            {button.label}
          </a>
        ) : null}
        <p className="jf-deposits-by">Card payments through JobFlex · the account is held by Stripe</p>
      </section>
    </main>
  );
}

export default async function DepositsPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  if (!/^[A-Za-z0-9_-]{10,80}$/.test(token)) notFound();
  if (await publicLinkPaused("sub-quote", token)) return <LinkPaused />;
  const again = `/q/${token}/deposits?again=1`;
  if (sp.again !== "1") {
    // Back from Stripe (?done=1) the account is asked of Stripe now; the link opened again later is answered from
    // what is known here — a sub who is set up is told so, not sent into Stripe a second time.
    const d = await depositsDone(token, sp.done === "1");
    if (!d) notFound();
    if (d.status === "READY") return <Card state="ready" title="You're set up to be paid by card" words={[`${d.company} can now pay you by card through JobFlex.`, "Each payment goes to your bank account, usually within 2 business days. There is no fee to you, and nothing else to do."]} button={{ href: again, label: "Change my bank details", quiet: true }} />;
    if (sp.done === "1" && d.status !== "NONE") return <Card state="wait" title="Almost there" words={[`Stripe still needs ${d.dueWords ?? "a few more details"} before ${d.company} can pay you by card.`, "It takes a minute or two — pick up where you left off."]} button={{ href: again, label: "Finish setting up" }} />;
  }
  const r = await depositsStart(token, await appBaseUrl());
  // Stripe's own address (not one of the app's routes) — typed as the other redirects to outside-the-list addresses are.
  if (r.ok) redirect(r.url as Route);
  return <Card state="off" title="Card deposits" words={[r.error]} />;
}
