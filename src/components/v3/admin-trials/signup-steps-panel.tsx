// THE SIGN-UP'S STEPS, LOCKED (owner, 2026-11-15). This panel was a three-way switch — 3 steps, 2 steps (both with a
// password and its confirmation) or Passwordless. There is no password sign-up any more: /auth/register is always
// the passwordless form (name and email or a phone, a six-digit code, or Google — then Stripe), so the panel says so
// and offers nothing to press. Same clothes as the card panel beside it; the one segment is drawn checked and disabled.
import t from "./trial-policy.module.css";

export function SignupStepsPanel() {
  return (
    <section className={t.panel} aria-label="Sign-up steps" data-steps="2" data-passwordless data-locked>
      <div className={t.main}>
        <div className={t.kicker}>Sign-up · steps</div>
        <p className={t.now}>
          Always passwordless: name and email or a phone, then a six-digit code — or Google — then the card page. Sign-up never asks for a password.
        </p>
        <p className={t.why}>
          Not a switch any more (owner, 2026-11-15): the 3-step and 2-step password sign-ups were removed, and /auth/register ignores ?flow= and the old jf_signup_flow cookie. A person who signed up without a password can set one later, from Forgot password on the sign-in page or from Settings → Account.
        </p>
      </div>
      <div className={t.actions}>
        <div className={t.seg} role="radiogroup" aria-label="Sign-up" aria-disabled="true">
          <button type="button" role="radio" aria-checked="true" className={t.segBtn} disabled>
            Passwordless
          </button>
        </div>
      </div>
    </section>
  );
}
