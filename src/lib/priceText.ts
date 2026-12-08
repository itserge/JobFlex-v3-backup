// THE PRICE'S WORDS (2026-11-20): cents to "$9.99" / "$1,234.50" / "$75" — thousands grouped, cents only when
// there are some. <Price> (components/price) draws every price with cents through this; plain-text places
// (page titles, mail, toasts, aria strings) keep their own formatters, which give the same words.
export function priceText(cents: number): string {
  const d = cents / 100;
  return `$${d.toLocaleString("en-US", Number.isInteger(d) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
