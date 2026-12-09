import type { Metadata } from "next";
import { consentAskView } from "@/lib/sms/askConsent";
import { TextsYes } from "./texts-yes";
import "../../book/book-public.css";

// "CAN WE TEXT YOU?" — THE PERSON'S OWN PAGE (2026-12-09, lib/sms/askConsent): /t/<token>, the link in the email the
// company sent through the AI Operator ("ask Dana if we can text her"). The company, the number, and the same box and
// words as SmartBook's "Prefer texts?" (app/(portal)/b): they tick it and press the button themselves. The booking
// page's sheet (book-public.css, root `.jf-book`).
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Texts from your contractor", description: "Say yes to texts about your project.", robots: { index: false } };

export default async function TextsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await consentAskView(token);
  // Asked, or said yes: the page's heading and its box change together when she taps (texts-yes).
  if (view && (view.state === "ask" || view.state === "yes")) return <TextsYes token={token} initial={view} />;
  return (
    <main className="jf-book">
      <div className="jfb-sheet">
        <header className="jfb-head">
          <div className="jfb-kicker">{view ? view.company : "Texts"}</div>
          <h1 className="jfb-title jfb-title--sm">{!view ? "This link is not active" : view.state === "gone" ? "This link has expired" : "Texts are off"}</h1>
        </header>
        <div className="jfb-body">
          {!view ? (
            <p className="jfb-state">Please ask the company for a new link.</p>
          ) : view.state === "gone" ? (
            <p className="jfb-state">Please ask {view.company} for a new link.</p>
          ) : (
            <p className="jfb-state">You asked {view.company} not to text {view.phone} (you replied STOP). To get their texts again, text START to their number.</p>
          )}
        </div>
      </div>
    </main>
  );
}
