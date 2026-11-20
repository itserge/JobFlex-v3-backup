// A PRICE WITH CENTS (2026-11-20, owner: "$9.99 reads as 999"). Every price with cents on /roof-report and its
// buyer's page, the sign-up plan card and plan step, the plan builder, /pricing and the landings' prices,
// Subscription and the upgrade windows is drawn here, from cents, by the one formatter (lib/priceText).
//
// Why it read as "999": the app's Inter runs with open digits (globals.css `ss01`) and kerns "9." and ".9" tight;
// with the headings' negative tracking the dot tucked into the gap of the open 9 on each side. A price drops ss01
// (closed digits), kerning and the tracking, takes tabular digits, and its dot stands in its own room
// (price.module.css — the values picked from before/after pictures at 1440 and 390, .cache/pricedot/tune.cjs).
//
// The dot is its own element (for that room), so the price is split: role="text" + aria-label keep it one thing a
// screen reader says as a price ("nine dollars ninety-nine cents"); the text itself stays "$9.99" for copy and
// search. A <data> holder, not a <span>: the pages style the spans and bolds a price sits inside (".facts span" is
// 12px and a block). A price without cents ("$45") is plain text, exactly as before.
import type * as React from "react";
import { priceText } from "@/lib/priceText";
import s from "./price.module.css";

/** `format`: only where a place has always written its prices its own way ("$45.00" on a bill, "$1990" with no
 *  thousands comma on a plan card), so its words stay exactly as they were; everywhere else lib/priceText. */
export function Price({ cents, format = priceText }: { cents: number; format?: (cents: number) => string }) {
  const text = format(cents);
  const at = text.lastIndexOf(".");
  if (at < 0) return <>{text}</>;
  return (
    <data className={s.price} value={(cents / 100).toFixed(2)} data-price="" role="text" aria-label={text}>
      {text.slice(0, at)}
      <span className={s.dot}>.</span>
      {text.slice(at + 1)}
    </data>
  );
}

// "$9.99", "$1,234.50" inside words; a price without cents is left as words.
const WITH_CENTS = /\$\d[\d,]*\.\d{2}(?!\d)/g;

/** Words built elsewhere as one string (a plan's lines, a sentence from lib) with every price in them that has
 *  cents drawn by <Price> — its words exactly as the string has them; the words around are unchanged. */
export function PricedText({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(WITH_CENTS)) {
    const at = m.index ?? 0;
    const words = m[0];
    if (at > last) out.push(text.slice(last, at));
    out.push(<Price key={at} cents={Math.round(Number(words.slice(1).replace(/,/g, "")) * 100)} format={() => words} />);
    last = at + words.length;
  }
  if (!out.length) return <>{text}</>;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
