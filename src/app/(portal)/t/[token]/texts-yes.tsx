"use client";
import { useState, useTransition } from "react";
import { textConsentYes } from "@/actions/textConsent";
import type { ConsentAskView } from "@/lib/sms/askConsent";

// The whole sheet while she is asked, and after her yes — the heading and the box change together. The box and the
// button are SmartBook's "Prefer texts?" (app/(portal)/b/[token]/pick-visit TextsBox): nothing is ticked for her, and
// the button does nothing until she ticks it.
export function TextsYes({ token, initial }: { token: string; initial: ConsentAskView }) {
  const [view, setView] = useState(initial);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const on = view.state === "yes";
  return (
    <main className="jf-book">
      <div className="jfb-sheet">
        <header className="jfb-head">
          <div className="jfb-kicker">{view.company}</div>
          <h1 className="jfb-title jfb-title--sm">{on ? "Texts are on" : "Can we text you?"}</h1>
          {!on && <p className="jfb-for">{view.first ? `Hi ${view.first} — ` : ""}about your project, at {view.phone}</p>}
        </header>
        <div className="jfb-body">
          {on ? (
            <p className="jfb-state" data-texts-on>
              Thank you{view.first ? `, ${view.first}` : ""}. {view.company} will text you at {view.phone} about your project. Reply STOP to any text to stop them.
            </p>
          ) : (
            <div className="jfb-texts" data-texts-ask>
              <label className="jfb-consent">
                <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} data-texts-ok />
                <span>
                  <b>Text me about my project.</b> {view.company} may text me at {view.phone} about my visit, estimate and project. Message and data rates may apply. Reply STOP to opt out.
                </span>
              </label>
              {error && (
                <p className="jfb-state" role="alert">
                  {error}
                </p>
              )}
              <div className="jfb-acts">
                <button
                  type="button"
                  className="jfb-btn"
                  disabled={!ok || pending}
                  data-texts-yes
                  onClick={() =>
                    start(async () => {
                      const r = await textConsentYes(token);
                      if (r.ok) setView(r.view);
                      else setError(r.error);
                    })
                  }
                >
                  Turn on texts
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
