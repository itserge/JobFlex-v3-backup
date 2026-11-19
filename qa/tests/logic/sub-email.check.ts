// A subcontractor's email, read off their own website (2026-11-18, lib/subFinder/email): every way an address is
// printed in a page (a mail link, plain text, Cloudflare's protection, HTML entities, "name [at] site [dot] com"),
// what is nobody's (the site builder's, a tracker's, "noreply", a picture's file name), which one to write to (the
// site's own domain, the front desk before a person before the back room), the pages worth a second look, and a
// website as typed made into an address to open. And the words of the Message window (lib/projectMessage/shared).
//   npx tsx qa/tests/logic/sub-email.check.ts
import { contactLinks, emailScore, emailsIn, pickEmail, siteDomain, siteUrl } from "../../../src/lib/subFinder/email";
import { consentWords, phoneWords, sentWords, textBlock } from "../../../src/lib/projectMessage/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── the site's own domain ──
check("the domain an address would share with the site", siteDomain("https://www.Smith-Roofing.com/contact") === "smith-roofing.com" && siteDomain("smithroofing.com") === "smithroofing.com" && siteDomain("shop.diamondroofing.co.uk") === "diamondroofing.co.uk" && siteDomain("") === null && siteDomain("localhost") === null);

// ── every way an address is printed ──
const cf = (email: string, key = 0x5a) => key.toString(16).padStart(2, "0") + [...email].map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
const page = `<html><head><script>var s="tracking@sentry.io";</script><style>.a{background:url(logo@2x.png)}</style></head><body>
  <a href="mailto:Office@DiamondRoofing.com?subject=Estimate">Email us</a>
  <p>Or write to estimates&#64;diamondroofing&#46;com.</p>
  <a class="__cf_email__" data-cfemail="${cf("mike@diamondroofing.com")}">[email protected]</a>
  <a href="/cdn-cgi/l/email-protection#${cf("dispatch@diamondroofing.com", 0x21)}">mail</a>
  <p>Careers: jobs [at] diamondroofing [dot] com</p>
  <img src="/img/hero@2x.jpg"><p>Built with wix: support@wix.com · noreply@diamondroofing.com</p>
</body></html>`;
const all = emailsIn(page);
check("a mail link, entities, both of Cloudflare's forms and [at]/[dot] are all read", ["office@diamondroofing.com", "estimates@diamondroofing.com", "mike@diamondroofing.com", "dispatch@diamondroofing.com", "jobs@diamondroofing.com"].every((e) => all.includes(e)), all);
check("an address inside a script is not taken from the page's words", !all.includes("tracking@sentry.io"));
check("a mail link's subject and the capitals are dropped", all[0] === "office@diamondroofing.com");
check("a sentence's full stop is not part of the address", emailsIn("Write to bob@acmeplumbing.com. Thanks!")[0] === "bob@acmeplumbing.com");
check("nothing in a page with no address", emailsIn("<p>Call (425) 555-0100 or use the form.</p>").length === 0);

// ── what is nobody's ──
const site = "diamondroofing.com";
check("a picture's file name, the site builder, a tracker and noreply score nothing", [emailScore("logo@2x.png", site), emailScore("hero@2x.jpg", site), emailScore("support@wix.com", site), emailScore("tracking@sentry.io", site), emailScore("noreply@diamondroofing.com", site), emailScore("you@example.com", site), emailScore("a1b2c3d4e5f60718a1b2c3d4@diamondroofing.com", site)].every((n) => n === 0));
check("the site's own address beats free mail, which beats another company's", emailScore("mike@diamondroofing.com", site) > emailScore("diamondroofing@gmail.com", site) && emailScore("diamondroofing@gmail.com", site) > emailScore("rep@abcsupply.com", site));
check("the front desk beats a person, who beats the back room", emailScore("office@diamondroofing.com", site) > emailScore("mike@diamondroofing.com", site) && emailScore("mike@diamondroofing.com", site) > emailScore("careers@diamondroofing.com", site));

// ── which one to write to ──
check("of everything on the page: the front desk at their own domain", ["office@diamondroofing.com", "estimates@diamondroofing.com"].includes(pickEmail(all, site) ?? ""), pickEmail(all, site));
check("a contractor on gmail is still found", pickEmail(["nwconcrete.wa@gmail.com"], "nwconcreteconstruction.com") === "nwconcrete.wa@gmail.com");
check("a supplier's address on their page is not theirs", pickEmail(["rep@abcsupply.com"], site) === null);
check("a page listing a crowd of strangers' free-mail addresses gives none", pickEmail(["a@gmail.com", "b@gmail.com", "c@yahoo.com", "d@gmail.com", "e@outlook.com"], site) === null);
check("only junk on the page: none", pickEmail(["support@wix.com", "noreply@diamondroofing.com", "logo@2x.png"], site) === null && pickEmail([], site) === null);

// ── the pages worth a second look ──
const home = `<a href="/services">Services</a><a href="/about-us">About us</a><a href="/contact">Contact</a><a href="https://www.facebook.com/diamond">Facebook</a><a href="/free-estimate/">Get a free estimate</a><a href="mailto:x@y.com">mail</a><a href="/brochure.pdf">Contact sheet</a>`;
const links = contactLinks(home, "https://www.diamondroofing.com/");
check("contact first, then the estimate page, then about — their own site only, never a file", links.join() === "https://www.diamondroofing.com/contact,https://www.diamondroofing.com/free-estimate/,https://www.diamondroofing.com/about-us", links);

// ── a website as typed ──
check("a website as typed becomes an address to open", siteUrl("diamondroofing.com") === "https://diamondroofing.com/" && siteUrl("http://nwconcrete.com/home") === "http://nwconcrete.com/home" && siteUrl(" ") === null && siteUrl("not a site") === null);
check("a listing on somebody else's site is not their website", siteUrl("https://www.facebook.com/diamondroofing") === null && siteUrl("https://www.yelp.com/biz/diamond") === null);

// ── the Message window's words ──
check("the company's number reads like a phone number", phoneWords("+18663216753") === "(866) 321-6753" && phoneWords("(425) 555-0170") === "(425) 555-0170");
const no = textBlock("no-consent", "Diamond Roofing");
check("a sub who has not agreed: said plainly, with the way on", !!no && /hasn't agreed to texts yet/.test(no.words) && /carriers approved the number/.test(no.words) && no.fix === "consent");
check("nothing in the way says nothing; no number points at the Texting page; STOP has no fix", textBlock("ok", "X") === null && textBlock("no-number", "X")?.fix === "settings" && textBlock("opted-out", "X")?.fix === null && textBlock("not-on-plan", "X")?.fix === "plan");
check("how the yes was given is said with the day", /Diamond Roofing agreed to texts on their quote page on Nov 18\./.test(consentWords({ at: "2026-11-18T20:00:00.000Z", source: "sub-page", by: null }, "Diamond Roofing")) && /Dmitriy recorded that Diamond Roofing agreed to texts on Nov 18\./.test(consentWords({ at: "2026-11-18T20:00:00.000Z", source: "office", by: "Dmitriy" }, "Diamond Roofing")));
check("after a send the window says where the answer comes", /answer shows in the Inbox/.test(sentWords("sms", "Joe", true)) && /company's email/.test(sentWords("email", "Joe", true)) && /Not sent/.test(sentWords("sms", "Joe", false)));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
