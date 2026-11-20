// A PRICE ON THE ROOF REPORT'S PAGES (2026-11-20, owner: "$9.99 reads as 999"). Every price on /roof-report and a
// buyer's page under it is drawn here, from cents, by the one formatter (lib/roofReportShop/shared dollars).
//
// Why it read as "999": the app's Inter runs with open digits (globals.css `ss01`), and Inter kerns "9." and ".9"
// tight; with the page's negative tracking on bold figures the dot tucked into the gap of the open 9 on each side
// and vanished. A price turns kerning off (roof-report-shop.module.css .price) — the digits keep the site's shape,
// the dot keeps its own room. One text node, so a screen reader reads "$9.99" as a price, not as three numbers.
//
// A <data> element, not a <span>: the page's plates style the spans and bolds inside them (".facts span" is 12px and
// a block), and a price sits inside those; <data> takes the size and the line of whatever holds it.
import { dollars } from "@/lib/roofReportShop/shared";
import s from "./roof-report-shop.module.css";

export function Price({ cents }: { cents: number }) {
  return (
    <data className={s.price} value={(cents / 100).toFixed(2)} data-price="">
      {dollars(cents)}
    </data>
  );
}
