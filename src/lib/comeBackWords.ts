// THE WORDS A COMPANY COMING BACK READS over the plan builder (owner, 2026-11-20 — lib/comeBack: "if they cancel their
// subscription and later want to get back again should use new subscription plan like we have now"). Pure and
// client-safe.

export interface ComeBackWordsInput {
  /** The plan it had ("Professional"), "" when none is known. */
  wasName: string;
  /** The plan it had was a Classic one: the plans have changed since. False: it was on the new plans already. */
  classic: boolean;
  /** The free days a first plan carries (0 for a company that has had a plan: it pays from today). */
  trialDays: number;
}

export interface BuilderWords {
  title: string;
  sub: string;
  fine: string;
}

export function comeBackWords(v: ComeBackWordsInput): BuilderWords {
  const had = v.wasName ? `Your ${v.wasName} plan has ended` : "Your plan has ended";
  const pick = v.classic ? "Our plans have changed since then: pick a size and tick the tools you use." : "Pick a size and tick the tools you use.";
  const bill = v.trialDays > 0 ? `The first ${v.trialDays} days are free.` : "Billed from today.";
  return {
    title: "Pick your plan to come back",
    sub: `${had} — everything you made is still here. ${pick} ${bill}`,
    fine: "Your card is taken on Stripe's secure page. Cancel any time.",
  };
}
