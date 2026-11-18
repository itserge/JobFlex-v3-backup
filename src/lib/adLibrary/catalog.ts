// THE AD LIBRARY — THE ADS ALREADY MADE (2026-11-17). Pure, client-safe: no Prisma, no secrets.
//
// The owner, of Admin → Advertising: "bring all my ads that I have created and put it somewhere right there, and that
// way we would select which one to run. And we can upload it from there. Make it smart."
//
// Every finished ad film made for JobFlex up to 2026-11-17: the 31 delivered to the owner's "JobFlex new videos"
// folder and the 17 earlier ones (Oct 14–19) that stayed in their own project folders. Each in two sizes, 9:16 for
// Reels and Stories and 4:5 for feeds. The films are NOT in this repository (it is public): they live in JobFlex's
// PRIVATE file store at fixed names, `ads/<id>/9x16.mp4` and `ads/<id>/4x5.mp4`, each with its opening frame as
// `.jpg` (lib/adLibrary/server adFilePath). Tutorials (16:9, minutes long) and the silent landing demos are not ads
// and are not here.
//
// The words of each ad are written from the film's own voice-over: the primary text says what the viewer sees, in
// the voice's terms; the headline is the film's end line or its hook. An admin changes either on the page; a change
// is kept on top of these (lib/adLibrary/server), never in this file.
//
// A newer cut that replaces an older one names it (`replaces`): the older stays in the library (its results, its
// history) and the page suggests pausing it where it still runs.

import type { AdSize, CatalogAd } from "./shared";

const both: readonly AdSize[] = ["9x16", "4x5"];

export const AD_CATALOG: readonly CatalogAd[] = [
  // ── Deck Studio ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "deck-how-it-works", title: "Deck Studio - How it works, start to finish", product: "deck", seconds: 37.4, madeOn: "2026-11-10", sizes: both,
    story: "The whole studio in one film: any deck designed in 3D with the price building as it goes, shaped to the house, sent to the client, then the permit set.",
    words: { primary: "Design any deck in 3D and watch the price build with it. Shape it to the house, send it to your client, then print the permit set. Deck Studio, start to finish.", headline: "Deck Studio, start to finish" },
    aliases: ["deck-studio-40", "jobflex-deck-studio-40"],
  },
  {
    id: "deck-built-v2", title: "Deck Studio - Built before you build it v2", product: "deck", seconds: 33.6, madeOn: "2026-11-07", sizes: both, replaces: "deck-built",
    story: "The finished covered deck, rewound and built stage by stage: the roof hung on the house and flashed at the wall, X-ray, Good / Better / Best priced, the lumber list.",
    words: { primary: "Watch the deck get built in 3D before you cut a board: the frame, the roof flashed at the house, your state's code and the list for the lumber yard.", headline: "Design it. Price it. Build it right." },
    aliases: ["deck-build-roof"],
  },
  {
    id: "deck-built", title: "Deck Studio - Built before you build it", product: "deck", seconds: 33.6, madeOn: "2026-10-22", sizes: both,
    story: "The first cut of \"Built before you build it\". Its covered deck's roof sloped down into the house wall; v2 re-films every picture.",
    words: { primary: "Watch the deck get built in 3D before you cut a board: the roof, the materials, the code for your state and the list for the lumber yard.", headline: "Built before you build it" },
    aliases: ["deck-build-35"],
  },
  {
    id: "deck-every", title: "Deck Studio - Every deck", product: "deck", seconds: 40.6, madeOn: "2026-10-26", sizes: both,
    story: "Seven designs turned in 3D (two levels, hot tub, second storey, wrap-around, covered, gazebo, pergola), sized click by click, 16 code checks, the client designing it on her phone.",
    words: { primary: "Two levels, a hot tub, a second storey, a wrap-around, a gazebo. Any deck in 3D, checked against code and priced as you click. Your client changes it on their phone.", headline: "Every deck, in 3D, priced" },
    aliases: ["deck-wow-40", "jobflex-deck-studio-wow-40"],
  },
  {
    id: "deck-photo", title: "Deck Studio - From one photo", product: "deck", seconds: 49.3, madeOn: "2026-10-25", sizes: both,
    story: "A photo of the back wall: JobFlex reads it and builds the house in 3D, the deck sized on it and priced, the client changes it by talking, then the permit set.",
    words: { primary: "One photo of the back of the house. JobFlex builds the house in 3D, sizes the deck on it and prices it. Your client changes it by talking. Then the permit set.", headline: "A priced deck from one photo" },
    aliases: ["deck-photo-45"],
  },
  {
    id: "deck-client", title: "Deck Studio - Your client designs it", product: "deck", seconds: 34.8, madeOn: "2026-10-22", sizes: both,
    story: "You send a link; the client designs the deck by talking to it, sends it back, and it comes in priced.",
    words: { primary: "Send your client a link. They design their deck by talking to it, and it comes back to you priced and checked against code.", headline: "Your client designs the deck" },
    aliases: ["deck-client-35"],
  },
  {
    id: "deck-gazebo", title: "Deck Studio - The big gazebo", product: "deck", seconds: 52.4, madeOn: "2026-10-26", sizes: both,
    story: "A finished 30 × 20 gazebo, then designed on screen: gable roof, 8 × 8 posts, engineered beams, tongue-and-groove, lights, built stage by stage, the permit set.",
    words: { primary: "A 30 × 20 gazebo designed on screen: gable roof, 8 × 8 posts, engineered beams, a chandelier and LEDs, built stage by stage and priced, with the permit set.", headline: "Design the big gazebo" },
    aliases: ["deck-gazebo-50"],
  },
  {
    id: "deck-today", title: "Deck Studio - Show them the deck today", product: "deck", seconds: 28.5, madeOn: "2026-10-19", sizes: both,
    story: "\"Your client wants a deck. Show it to them — today.\" A deck, covered deck, gazebo or pergola shaped to the house, checked against code, then the proposal, material list and permit set.",
    words: { primary: "Your client wants a deck. Show it to them today: shaped to the house, every joist, beam and footing checked against code, and the proposal one click away.", headline: "Show them the deck today" },
    aliases: ["deck-ad-30", "jobflex-deck-studio-30"],
  },
  {
    id: "deck-real-time-3d", title: "Deck Studio - Real-time 3D", product: "deck", seconds: 37.3, madeOn: "2026-10-14", sizes: both,
    story: "The deck stands up in 3D on the house; a new size grows it and the price follows; every joist, post and footing counted; cedar or composite repriced.",
    words: { primary: "The deck stands up in 3D, on the house, before a board is cut. Type a new size and the price moves with it. Every joist, post and footing counted.", headline: "Priced down to the board" },
    aliases: ["jobflex-deck-35-1-real-time-3d"],
  },
  {
    id: "deck-any-to-code", title: "Deck Studio - Any deck, to code", product: "deck", seconds: 36.5, madeOn: "2026-10-14", sizes: both,
    story: "A gazebo, a covered deck, a pergola in 3D in seconds; every rafter and post framed; spans, beams and footings checked against your state's tables; the building plans.",
    words: { primary: "A gazebo, a covered deck, a pergola: in 3D in seconds, every rafter, beam and footing checked against your state's tables. Then the building plans.", headline: "Design it. Price it. Permit it." },
    aliases: ["jobflex-deck-35-2-any-deck-to-code"],
  },

  // ── Fence Studio ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "fence-hillside", title: "Fence Studio - On a real hillside", product: "fence", seconds: 42.7, madeOn: "2026-10-25", sizes: both, replaces: "fence-draw-see-sold",
    story: "Address → lot lines and the ground from lidar (22 ft of fall) → the fence along the lot lines, 46 steps, longer posts and slope labor priced in → gates → every style re-priced.",
    words: { primary: "Type the address and the lot comes up with its real ground. Draw the fence and every step down the slope, the longer posts and the labor are priced in. Any style.", headline: "Fences priced on the real slope" },
    aliases: ["fence-studio-40", "jobflex-fence-studio-40"],
  },
  {
    id: "fence-draw-see-sold", title: "Fence Studio - Draw it, see it, sold", product: "fence", seconds: 33, madeOn: "2026-10-25", sizes: both,
    story: "The fence drawn around the yard on the satellite map, seen in 3D on the lot's real ground, every style priced, and the client accepts on their phone.",
    words: { primary: "Draw the fence on the lot, see it in 3D on the real ground, price every style, and your client accepts it on their phone.", headline: "Draw it. See it. Sold." },
    aliases: ["fence-35", "jobflex-fence-studio-35"],
  },
  {
    id: "fence-styles-woman", title: "Fence Studio - Every style, priced (woman's voice)", product: "fence", seconds: 32.4, madeOn: "2026-10-16", sizes: both, voice: "woman", series: "fence-styles",
    story: "\"This fence doesn't exist yet — but the price is already exact.\" The lot from the address, the fence on the real ground, posts and concrete to the bag, five styles re-quoted live.",
    words: { primary: "This fence doesn't exist yet, but the price is already exact. Posts, rails and concrete counted to the bag. Pick any style and the whole quote keeps up.", headline: "Every fence style, priced" },
    aliases: ["jobflex-fence-30-1-every-style-priced-woman"],
  },
  {
    id: "fence-styles-man", title: "Fence Studio - Every style, priced (man's voice)", product: "fence", seconds: 32.4, madeOn: "2026-10-16", sizes: both, voice: "man", series: "fence-styles",
    story: "The same film as the woman's-voice cut, read by a man.",
    words: { primary: "This fence doesn't exist yet, but the price is already exact. Posts, rails and concrete counted to the bag. Pick any style and the whole quote keeps up.", headline: "Every fence style, priced" },
    aliases: ["jobflex-fence-30-1-every-style-priced-man"],
  },
  {
    id: "fence-signed-woman", title: "Fence Studio - Drawing to signed (woman's voice)", product: "fence", seconds: 32.9, madeOn: "2026-10-16", sizes: both, voice: "woman", series: "fence-signed",
    story: "\"From a drawing on a map — to a signed fence job.\" The line traced, the ground measured, one click to a proposal, the client walks around their fence in 3D and accepts on the phone.",
    words: { primary: "From a drawing on a map to a signed fence job. Your client opens one link, walks around their fence in 3D, and accepts it right on their phone.", headline: "From a drawing to a signed job" },
    aliases: ["jobflex-fence-30-2-drawing-to-signed-woman"],
  },
  {
    id: "fence-signed-man", title: "Fence Studio - Drawing to signed (man's voice)", product: "fence", seconds: 32.9, madeOn: "2026-10-16", sizes: both, voice: "man", series: "fence-signed",
    story: "The same film as the woman's-voice cut, read by a man.",
    words: { primary: "From a drawing on a map to a signed fence job. Your client opens one link, walks around their fence in 3D, and accepts it right on their phone.", headline: "From a drawing to a signed job" },
    aliases: ["jobflex-fence-30-2-drawing-to-signed-man"],
  },

  // ── Roofing ──────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "roof-address", title: "Roofing - All it took was the address", product: "roof", seconds: 35.3, madeOn: "2026-11-02", sizes: both, aiPresenter: true,
    story: "An AI presenter (labelled on screen) beside a priced roof: the address typed, 23.3 squares and a 7/12 pitch measured, the shingle picked, the proposal accepted on the client's phone.",
    words: { primary: "This roof is measured and priced. All it took was the address. Pick the shingle, send the proposal, and your client accepts it on their phone.", headline: "All it took was the address" },
    aliases: ["roof-presenter-35", "jobflex-roof-presenter-35"],
  },
  {
    id: "roof-lets-check", title: "Roofing - Let's check", product: "roof", seconds: 37.1, madeOn: "2026-10-26", sizes: both,
    story: "Answers \"a roof can't be measured from a photo\": the pin moved to the right roof, the pitch measured from the roof's own heights in 3D, the dated photo, 23.3 squares, re-priced.",
    words: { primary: "\"A roof can't be measured from a photo.\" Fair. Let's check: the pitch from the roof's own heights, the photo it was measured from, dated. 23.3 squares, priced.", headline: "Measured. Checked. Priced." },
    aliases: ["roof-proof-35", "jobflex-roof-lets-check-35"],
  },
  {
    id: "roof-sky", title: "Roofing - Measured from the sky", product: "roof", seconds: 34, madeOn: "2026-10-25", sizes: both,
    story: "Address → the roof measured from the air → flashing counted → every line priced → the proposal on the client's phone → a rot change order approved on the phone.",
    words: { primary: "Type the address. The roof is measured from the air, every piece of flashing counted, every line priced, and the proposal lands on your client's phone.", headline: "Roofs measured from the sky" },
    aliases: ["roof-35"],
  },
  {
    id: "roof-proposal-woman", title: "Roofing - Address to proposal (woman's voice)", product: "roof", seconds: 29.9, madeOn: "2026-10-16", sizes: both, voice: "woman", series: "roof-proposal",
    story: "\"Type the address.\" Squares, pitch, ridges, hips and valleys measured; every flashing piece counted; priced for your market; one click to a proposal sent as a PDF.",
    words: { primary: "Type the address. JobFlex measures the whole roof, counts every piece of flashing and every foot of ridge cap, and makes it a proposal in one click.", headline: "Measure it. Price it. Send it." },
    aliases: ["jobflex-roof-30-1-address-to-proposal-woman"],
  },
  {
    id: "roof-proposal-man", title: "Roofing - Address to proposal (man's voice)", product: "roof", seconds: 29.9, madeOn: "2026-10-16", sizes: both, voice: "man", series: "roof-proposal",
    story: "The same film as the woman's-voice cut, read by a man.",
    words: { primary: "Type the address. JobFlex measures the whole roof, counts every piece of flashing and every foot of ridge cap, and makes it a proposal in one click.", headline: "Measure it. Price it. Send it." },
    aliases: ["jobflex-roof-30-1-address-to-proposal-man"],
  },
  {
    id: "roof-plywood-woman", title: "Roofing - Plywood, priced first (woman's voice)", product: "roof", seconds: 28.9, madeOn: "2026-10-16", sizes: both, voice: "woman", series: "roof-plywood",
    story: "\"Rotten decking under the old roof?\" The plywood quoted up front in the proposal; rot found on the job, the crew sends the change order from the phone, the homeowner approves online.",
    words: { primary: "Rotten decking under the old roof? Quote the plywood up front. Found rot on the job? Your crew sends the change order from the phone, and the homeowner approves it online.", headline: "Price the plywood first" },
    aliases: ["jobflex-roof-30-2-plywood-priced-first-woman"],
  },
  {
    id: "roof-plywood-man", title: "Roofing - Plywood, priced first (man's voice)", product: "roof", seconds: 28.9, madeOn: "2026-10-16", sizes: both, voice: "man", series: "roof-plywood",
    story: "The same film as the woman's-voice cut, read by a man.",
    words: { primary: "Rotten decking under the old roof? Quote the plywood up front. Found rot on the job? Your crew sends the change order from the phone, and the homeowner approves it online.", headline: "Price the plywood first" },
    aliases: ["jobflex-roof-30-2-plywood-priced-first-man"],
  },

  // ── HVAC ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "hvac-same-day", title: "HVAC - Sized right, sold the same day", product: "hvac", seconds: 31.3, madeOn: "2026-10-25", sizes: both,
    story: "Address → the house and its design day → a Manual J-style load, 3 tons → good / better / best priced → the inspector's checks → the homeowner accepts on the phone.",
    words: { primary: "Address in, load out: the house sized on your county's design day, good / better / best priced, and the homeowner accepts on their phone the same day.", headline: "Sized right, sold the same day" },
    aliases: ["hvac-35"],
  },
  {
    id: "hvac-sized-right-v2", title: "HVAC - Sized right v2", product: "hvac", seconds: 30.7, madeOn: "2026-10-18", sizes: both, replaces: "hvac-sized-right",
    story: "\"Still sizing by the square foot?\" The house typed as built, the load run on the county's design day, 3½ tons, good / better / best, the airflow and breaker flagged, a proposal.",
    words: { primary: "Still sizing by the square foot? Type the address, enter the house as built, and JobFlex runs the load on your county's design day. Good, better, best, priced side by side.", headline: "Size it right. Sell it right." },
    aliases: ["jobflex-hvac-30-dark-2-sized-right-v2"],
  },
  {
    id: "hvac-sized-right", title: "HVAC - Sized right", product: "hvac", seconds: 29.4, madeOn: "2026-10-16", sizes: both,
    story: "The first cut. An HVAC pro pointed out it skipped the house's insulation and windows; v2 types the house in as built.",
    words: { primary: "Still sizing by the square foot? Type the address and JobFlex runs the load on your county's design day. Good, better, best, priced side by side.", headline: "Size it right. Sell it right." },
    aliases: ["jobflex-hvac-30-dark-2-sized-right"],
  },
  {
    id: "hvac-every-job", title: "HVAC - Every HVAC job, one estimator", product: "hvac", seconds: 30.3, madeOn: "2026-10-16", sizes: both,
    story: "The estimator's nine job cards (full system, outdoor unit, furnace, heat pump, water heater, ductless, add cooling, ductwork, service) — each asks only what it needs, 80+ tasks priced.",
    words: { primary: "Full system, furnace, heat pump, water heater, ductless, ductwork, service calls. Each job asks only what it needs, and over eighty service tasks are already priced.", headline: "Every HVAC job, one estimator" },
    aliases: ["jobflex-hvac-30-dark-1-every-hvac-job"],
  },
  {
    id: "hvac-repair-replace", title: "HVAC - Repair or replace", product: "hvac", seconds: 28.8, madeOn: "2026-10-18", sizes: both,
    story: "A no-cool call on a 19-year-old R-22 system: the repair priced on the spot, then the replacement sized for the house, good / better / best — the homeowner chooses.",
    words: { primary: "No-cool call on a 19-year-old R-22 system. Price the repair on the spot, then the replacement sized for the house. Quote both and let the homeowner choose.", headline: "Turn repair calls into replacements" },
    aliases: ["jobflex-hvac-30-close-1-repair-or-replace"],
  },
  {
    id: "hvac-driveway", title: "HVAC - Signed in the driveway", product: "hvac", seconds: 26.4, madeOn: "2026-10-18", sizes: both,
    story: "\"Just send me a quote.\" Sized and priced before leaving the driveway, real equipment at your prices, the proposal opened and signed on the homeowner's phone.",
    words: { primary: "\"Just send me a quote.\" Size it and price it before you leave the driveway. The homeowner opens it on their phone and signs, and you have the yes before your next call.", headline: "Signed in the driveway" },
    aliases: ["jobflex-hvac-30-close-2-signed-in-the-driveway"],
  },

  // ── Remodeler ────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "remodel-one-app", title: "Remodelers - One remodel, one app", product: "remodeler", seconds: 36.8, madeOn: "2026-11-13", sizes: both,
    story: "\"Tired of running one remodel on five apps, three group chats and a whiteboard?\" Subs' quotes, the contract, budget, timeline, crew and the client's page in one project.",
    words: { primary: "Tired of running one remodel on five apps, three group chats and a whiteboard? Subs' quotes, the budget, the timeline, the crew and the client, all in one project.", headline: "One remodel, one app" },
    aliases: ["remodel-one-35"],
  },
  {
    id: "remodel-whole", title: "Remodelers - Run the whole remodel", product: "remodeler", seconds: 35, madeOn: "2026-11-04", sizes: both, voice: "woman", series: "remodel-whole",
    story: "Three estimates sold in one project, a change order priced in, materials, labor and subs against the budget, the crew scheduled, a 30% deposit invoiced.",
    words: { primary: "One remodel. Three estimates. One place to run it all: change orders, the budget, materials, subs, the crew's days and the deposit.", headline: "Run the whole remodel" },
    aliases: ["remodel-hub-35"],
  },
  {
    id: "remodel-whole-man", title: "Remodelers - Run the whole remodel, man's voice", product: "remodeler", seconds: 35, madeOn: "2026-11-04", sizes: both, voice: "man", series: "remodel-whole",
    story: "The same film as \"Run the whole remodel\", read by the deep man's voice the owner picked.",
    words: { primary: "One remodel. Three estimates. One place to run it all: change orders, the budget, materials, subs, the crew's days and the deposit.", headline: "Run the whole remodel" },
    aliases: [],
  },
  {
    id: "remodel-margin", title: "Remodelers - Know your margin", product: "remodeler", seconds: 26.6, madeOn: "2026-11-06", sizes: both,
    story: "\"The remodel is done. Did you make any money?\" The budget from the proposal, crew hours turned into labor cost, a change order approved on the phone, paid in full.",
    words: { primary: "The remodel is done. Did you make any money? In JobFlex the budget comes from the proposal, crew hours become labor cost, and change orders keep your margin true.", headline: "Know your margin" },
    aliases: ["remodel-margin-30"],
  },
  {
    id: "remodel-chase", title: "Remodelers - No more chasing", product: "remodeler", seconds: 28.3, madeOn: "2026-11-06", sizes: both,
    story: "\"Cabinets didn't show, and the crew is standing around?\" The order-by day for every stage, the purchase order sent, the crew's phone, a problem flagged from site, hours counted.",
    words: { primary: "Cabinets didn't show and the crew is standing around? JobFlex gives you the day to order by for every stage, and your crew sees today's job on their phone.", headline: "No more chasing" },
    aliases: ["remodel-chase-30"],
  },
  {
    id: "remodel-slip", title: "Remodelers - When one day slips", product: "remodeler", seconds: 26.8, madeOn: "2026-11-06", sizes: both,
    story: "\"One day late, and the whole remodel slides?\" The days laid out once, inspections on the timeline, a stage slips: Shift the rest — the crew's days and inspections move with it.",
    words: { primary: "One day late and the whole remodel slides? Press Shift: every later stage, the crew's days and the inspections move with it.", headline: "A day slips? Shift the rest." },
    aliases: ["remodel-slip-30"],
  },
  {
    id: "remodel-one-project", title: "Remodelers - One project, every job", product: "remodeler", seconds: 34.8, madeOn: "2026-10-22", sizes: both, series: "remodel-pair",
    story: "Clip 1 of 2 (a man's voice): one remodel and every job in it, run as one project. Clip 2, \"Every trade, one platform\", picks up where it ends; each works alone.",
    words: { primary: "One remodel, every job in it: the kitchen, the bath, the floors, each estimated and sold inside one project.", headline: "One project, every job" },
    aliases: ["remodel-35"],
  },
  {
    id: "remodel-every-trade", title: "Remodelers - Every trade, one platform", product: "remodeler", seconds: 35, madeOn: "2026-10-22", sizes: both, series: "remodel-pair",
    story: "Clip 2 of 2 (a woman's voice): every trade on the remodel — roofs, fences, HVAC, decks — estimated and run on one platform.",
    words: { primary: "Every trade on the remodel, one platform: estimates, proposals, the schedule and the crew in one place.", headline: "Every trade, one platform" },
    aliases: ["tools-35"],
  },

  // ── The whole of JobFlex ─────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "jobflex-whole-office", title: "JobFlex - Your whole office, one app", product: null, seconds: 46.6, madeOn: "2026-11-11", sizes: both,
    story: "\"How many apps does it take to run your company?\" A CRM, an estimator, a calendar, an answering service, texting, payments — JobFlex runs all of it, for any trade, any size.",
    words: { primary: "How many apps does it take to run your company? A CRM, an estimator, a calendar, an answering service, texting, payments. JobFlex runs all of it, in one app.", headline: "Your whole office, one app" },
    aliases: ["whole-office-45"],
  },
  {
    id: "jobflex-office", title: "JobFlex - Your office, in one app", product: null, seconds: 35.3, madeOn: "2026-10-28", sizes: both,
    story: "\"Still a notebook and a phone?\" The notes fly into JobFlex: the AI desk books a call, roofs, fences, HVAC and decks priced, a client signs, the job on the calendar, the crew starts it.",
    words: { primary: "Still running the office from a notebook and a phone? The AI desk, estimates, signatures, the calendar and the crew, in one app. You build. We run the rest.", headline: "Your office, in one app" },
    aliases: ["office-35"],
  },
  {
    id: "jobflex-one-job", title: "JobFlex - The life of one job", product: null, seconds: 34.5, madeOn: "2026-10-23", sizes: both,
    story: "What JobFlex means for a builder, one job from the first call to the last payment: You build — we run the rest.",
    words: { primary: "One job, start to finish: the call, the estimate, the signed proposal, the schedule, the crew and the payment. You build. We run the rest.", headline: "You build. We run the rest." },
    aliases: ["meaning-35"],
  },
  {
    id: "meta-leads", title: "Meta leads - Every lead, one place", product: null, seconds: 34.7, madeOn: "2026-11-02", sizes: both,
    story: "A Facebook lead already in JobFlex: the Page connected once, every Facebook and Instagram lead in by itself, a text with three open times, booked, the proposal accepted.",
    words: { primary: "Someone just filled out your Facebook ad, and they're already in JobFlex. Every lead from Facebook and Instagram comes in by itself, and gets a text with your open times.", headline: "Every lead. One place." },
    aliases: ["meta-leads-35"],
  },
  {
    id: "desk-call", title: "AI desk - The call", product: null, seconds: 41, madeOn: "2026-10-23", sizes: both,
    story: "A homeowner calls a roofer at 7:42 PM. The AI desk answers, asks what a roofer needs to know, books the visit, and texts the office.",
    words: { primary: "7:42 PM, a homeowner calls a roofer. The AI desk answers, asks what a roofer needs to know, books the visit and texts the office.", headline: "Every call answered" },
    aliases: ["desk-call-40"],
  },
  {
    id: "desk-setup", title: "AI desk - A front desk in minutes", product: null, seconds: 36.3, madeOn: "2026-10-23", sizes: both,
    story: "Missed calls are missed jobs. The AI desk set up step by step, then it answers every call.",
    words: { primary: "Missed calls are missed jobs. Set up the AI desk in a few minutes, and it answers every call and books the visit.", headline: "A front desk in minutes" },
    aliases: ["desk-setup-35"],
  },
  {
    id: "desk-week", title: "AI desk - Your week", product: null, seconds: 29.2, madeOn: "2026-10-23", sizes: both,
    story: "Monday morning, and the whole week is already on the calendar — booked by the AI desk into the hours you gave it.",
    words: { primary: "Monday morning, and the whole week is already on the calendar, booked by the AI desk into the hours you gave it.", headline: "Your week, already booked" },
    aliases: ["desk-week-30"],
  },
  {
    id: "company-roles", title: "Growing company - One company, every role", product: null, seconds: 35.3, madeOn: "2026-10-23", sizes: both,
    story: "For a growing company: every person — owner, manager, estimator, sales rep, crew — gets their own JobFlex.",
    words: { primary: "For a growing company: the owner, the managers, the estimators, the sales reps and the crews each get their own JobFlex.", headline: "One company, every role" },
    aliases: ["roles-35"],
  },
  {
    id: "company-big", title: "Growing company - Run the big business", product: null, seconds: 32.5, madeOn: "2026-10-23", sizes: both,
    story: "For owners with managers, estimators, sales reps and crews: the bigger you grow, the less you see — JobFlex shows you.",
    words: { primary: "The bigger you grow, the less you see. JobFlex shows you every estimate, every job and every crew across the company.", headline: "Run the big business" },
    aliases: ["big-35"],
  },
  {
    id: "company-crew", title: "Growing company - Your crew, in the loop", product: null, seconds: 32.9, madeOn: "2026-10-23", sizes: both,
    story: "For contractors with crews: you can't be on every job site — JobFlex keeps you in the loop.",
    words: { primary: "You can't be on every job site. JobFlex keeps you and your crew in the loop: today's job, the tasks, the photos and the hours, on their phone.", headline: "Your crew, in the loop" },
    aliases: ["crew-35"],
  },

  // ── For homeowners ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "homeowner-portal", title: "Homeowner portal - See your price first", product: null, audience: "homeowners", seconds: 35.4, madeOn: "2026-10-29", sizes: both,
    page: "/homeowner", cta: "LEARN_MORE",
    story: "FOR HOMEOWNERS: the price for your house first, the roof sized from the sky, decks, fences, HVAC, kitchens; send it once, a local JobFlex pro accepts it, the proposal on your phone.",
    words: { primary: "See what your new roof, deck, fence or heating and cooling should cost before anyone comes out. Send it once, and a local pro gets back to you.", headline: "See your price first" },
    aliases: ["home-portal-35"],
  },
];
