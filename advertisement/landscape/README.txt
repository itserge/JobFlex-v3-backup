JobFlex lawn & landscape estimator — demo videos for the landscaping landing (recorded from the real app, 2026-11-17)

What it is: the real Lawn & landscape estimator (/dashboard/lawn-estimator) on a local production build (next build +
next start, no dev overlay), signed in as qa@acme.test, walked at a person's pace and filmed frame by frame. The
pipeline is the fence demo's (advertisement/fence: record.js → film-demo.html → render-demo.js) — its camera class
copied unchanged (plus one fix for the shell's CSS zoom when scrolling), the same plates, pointer, finger, end card,
caps, passes and codecs. Every screen is the app itself; nothing is cropped — the page scrolls instead.

THE TOOL IS AN ADMIN PREVIEW. lib/lawn/access opens /dashboard/lawn-estimator to platform admins and the owner's
early-access account only; everyone else gets a 404. The stand's copy of qa@acme.test is made a platform admin
(make-db.py), as the walks' stand account is. A trial account from the landing does NOT get this tool today.
The tabs' "Admin preview" tag is hidden by the camera's CSS (like the help button).

Files (render-demo.js; two-pass so each lands under its cap; -an, +faststart, yuv420p, 30 fps):
  public/landing-e/landscape-demo-16x9.mp4          1920x1080 H.264 High 5.1 (avc1.640033)  44.77 s  4,744,273 B  cap 5 MB
  public/landing-e/landscape-demo-16x9.webm         1920x1080 VP9                          44.77 s  3,175,649 B  cap 3.5 MB
  public/landing-e/landscape-demo-4x5.mp4           1080x1350 H.264 High 5.0 (avc1.640032)  39.27 s  3,575,112 B  cap 4 MB
  public/landing-e/landscape-demo-4x5.webm          1080x1350 VP9                          39.27 s  2,585,924 B  cap 3 MB
  public/landing-e/landscape-demo-poster-16x9.webp  1280x720, the 22.27 s frame (end of 04: the lawn, the bed and the clearing on
                                                    the photo, both job cards priced), q75, 55,074 B   cap 60 KB
  public/landing-e/landscape-demo-poster-4x5.webp   900x1125, the 20.82 s frame (05: One-time job $725 · Regular service
                                                    $502.08 a month), q80, 48,150 B   cap 50 KB
  (the fence film beside them: 43.87 s / 4,643,268 B and 2,995,782 B; 41.63 s / 3,527,423 B and 2,711,985 B)
  No audio stream; in both MP4s moov comes right after ftyp (before mdat).
  out/landscape-demo-<fmt>-master.mkv — the lossless renders (FFV1, RGB), gitignored.

The two shapes:
  16:9 — viewport 1920x1080 at deviceScaleFactor 1, the desktop layout; the sidebar hidden by the camera's CSS
         (aside.sb + the layout's grid), as in the fence film. A pointer (drawn by the film) moves and clicks; the
         real mouse travels with it frame by frame, so the pencil's line follows it as it follows a hand. The
         caption plate sits just above the estimator's sending bar (y 986 on), clear of the job panel (x 1354 on);
         up top for 07, when the bar is the one in use.
  4:5  — the real phone layout: isMobile + touch, an iPhone UA, viewport 390 x 650 (not 488 as the fence/HVAC
         films): the estimator's sending bar (the total, the client, Save, Make it, Send) stays at the foot of the
         screen and is 245 px tall on a phone, and the map card is 407 px — at 488 only 187 px of the page would show
         above the bar. 650 x 2.077 = 1350: the screen is 810 x 1350 in the middle of the 1080 x 1350 frame, the
         page's paper with its grid on either side, an ink hairline at the screen's edges. The pencil is a finger
         (CDP touch events: down, along, up); the film draws the finger mark on its way. The map is a step out (−)
         so the whole lot is in the part of the card above the bar.

The scenario (the estimator's own four steps — draw, pick the job, check the price, send — and the client's copy):
  01 · The yard        Type the address. The yard comes back.
                       The lot line from the county's record, on the latest aerial photo — a 0.69-acre lot.
  02 · The grass       Trace the lawn — run the line round it; the house and the drive come out by themselves.
  03 · The beds        Bark and beds — the bed along the front of the house, its square feet and cubic yards of mulch.
  04 · The clearing    Ground to clear — the wooded point at the back of the lot, priced as a job of its own.
  05 · The job         One-time job or regular service — both cards carry their price; One-time job is picked.
  06 · The price       Every price is yours to change — "Brush + small trees" on the ground to clear, core aeration
                       ticked and the shop's own price typed over the estimator's (the market tag goes green).
  07 · Send            Pick the client. Press Send. — "Emi" → Emily Carter (7211 Sunset View Ct) → Send → "Send $… to Emily Carter?" →
                       Yes, send it → "Sent to Emily Carter."
  08 · The client      A proposal she can sign — her own link (no contractor session): Fernwood Lawn & Landscape,
                       "Lawn job — 7211 Sunset View Ct", the total, Accept proposal, then down the estimate's lines.
  end card             JobFlex · Lawn & landscape estimator — Draw it. Price it. Send it. — Start your free trial —
                       "Demo company and client. Lot line from the county's parcel record; the areas as traced on the
                       aerial photo, not a survey."
  The figures in the plates are read off each take (tape.json facts): the two traces differ a little, so the two
  films print their own square feet and totals.

Where the data comes from — nothing billed:
  • the stand: stand/rec-shoot.sh — a production build in its own dist dir (.next-lawnrec-prod, stand/build.sh,
    built WITHOUT the browser's Google Maps key, PostHog, Sentry or Meta Pixel id: NEXT_PUBLIC_* are baked at build
    time), next start on :4111 over its own copy of dev.db (.cache/lawn-rec/rec.db, stand/make-db.py, brought up to
    the schema with prisma db push — dev.db trails it), qa@acme.test signed in (stand/login.cjs); every take starts
    from a fresh copy (it sends a proposal);
  • no map load: with no browser key the estimator draws on its own aerial photo (photo-draw-map.tsx) — USDA NAIP,
    public domain, read through the Planetary Computer (free); the photo's credit line stays on the map;
  • no paid geocode: GOOGLE_MAPS_API_KEY is blank on the stand, so the address is placed by the Census geocoder;
  • no ReportAll: the lot line is Wake County's own parcel (its free open-data ArcGIS service), saved once by
    stand/fetch-parcel.cjs into stand/parcels.json (no owner name kept) and put in the stand's parcel cache by
    make-db.py, where the estimator reads first; tree heights (Meta/WRI canopy map), the house outlines (USA
    Structures) and the slope (USGS 3DEP) are public and free;
  • Stripe, mail, SMS, Meta, PostHog, Sentry, OpenAI/Anthropic keys are blanked; the browser aborts every ad and
    analytics request; mail: no transport — "Sent to Emily Carter" is the app's own answer, nothing left the machine;
  • the house and the lot are real: 7211 Sunset View Ct, Willow Spring, NC 27592 (0.69 ac, 2025-07 photo at 30 cm).
    Chosen from a contact sheet of Wake County lots (.cache/lawn-rec/scout.js) for a lawn inside one photo tile —
    Washington's 2023 NAIP is 60 cm and too soft for a 1920 frame;
  • the dressing (make-db.py): QA Co named Fernwood Lawn & Landscape ((919) 555-0154, Fuquay-Varina, NC), owner
    Chris Navarro, Enterprise (manual), its own lawn rates ($58 a person-hour, $50 minimum stop), test leads lost;
    one client, Emily Carter ((919) 555-0148, emily.carter@example.com — the fictional exchange and the reserved
    domain);
  • the areas are traced on the photo by record.js (AREAS, in the photo's own pixels → screen pixels through where
    the page has put the photo); every square foot, cut-out, price, market tag and total is the estimator's.

Found on the stand:
  • FIXED in this commit (lawn.module.css): two rules added for the desk's tool column ("the tool plate … with a fifth
    kind", width 160px / height 42px) came after the phone's media query and overrode it — on a phone the seven
    tools were squeezed into 160 px and their labels ran into each other. They are now desk-only (≥ 701 px).
  • Not fixed: the read takes one photo tile; a lot on a tile's edge shows a dark band where the tile ends
    (1605 Honeymoon Ct and 7308 Sarahwood Ct, Willow Spring — the reason the filmed lot was picked inside one).
  • Not fixed: the grass drawn round this house comes out with six "Drive & paving" pieces (cars, the drive, a shed
    roof, the walk) and the whole lawn is named "Side lawn".
  • Not fixed: on a phone the sending bar is 245 of the screen's height — on a 390 x 844 phone the yard has the
    rest; at the 4:5 film's usual 390 x 488 it would have 187 px (see the 4:5 shape above).
  • The stand's build skips Next's own type check (JOBFLEX_TYPECHECKED=1): its worker runs out of a 4 GB heap
    here; `npx tsc --noEmit` is run on its own.

Frames: frames/16x9/tNN.jpg (960 px wide) and frames/4x5/tNN.jpg (540 px wide) — one frame of the delivered MP4 at
every whole second.

Re-recording and re-rendering (from the repo root; NODE_PATH must reach playwright-core, system Chrome;
FFMPEG=<path> if ffmpeg is not on PATH — ffmpeg-static 5.2.0 in .cache/hvac-ad/tools):
    bash advertisement/landscape/stand/build.sh             # when the app changed (.next-lawnrec-prod)
    bash advertisement/landscape/stand/rec-shoot.sh 16x9    # → advertisement/landscape/rec/16x9/ (frames + tape.json)
    bash advertisement/landscape/stand/rec-shoot.sh 4x5
    node advertisement/landscape/render-demo.js 16x9        # → out/ master, public/landing-e files, frames/16x9/
    node advertisement/landscape/render-demo.js 4x5
    POSTER_ONLY=1 POSTER_MARK=05 POSTER_AT=0.2 node advertisement/landscape/render-demo.js 16x9   # the poster again
    node advertisement/landscape/preview-demo.js 16x9 "8,12,20"   # stills → frames/pv-16x9-*.png (gitignored)
  A take is about 1.5 minutes; a render a few minutes. A different parcel: node stand/fetch-parcel.cjs <Wake PIN>.

The two takes as delivered (tape.json facts; each film prints its own):
  16:9 — lawn 15,595 sq ft · bed 678 sq ft, 5 cu yd · clearing 1,677 sq ft · One-time $710 / Regular $475.83 a month ·
         aeration typed $195 (the estimator's $145, market $188–285) · total $1,000 · sent to Emily Carter.
  4:5  — lawn 16,936 sq ft · bed 690 sq ft, 5 cu yd · clearing 2,007 sq ft · One-time $725 / Regular $502.08 a month ·
         total $1,040. (The phone's map is a step out, so the same corners snap to the lot line a little more.)

Checked on the landing (.cache/lawn-rec/land.js, :4111, Chrome + Playwright WebKit, 390x844 and 1440x900, 3 loads
each): ?industry=landscaping plays the MP4 (4x5 below 640 px, 16x9 above), CLS 0, the film whole in the first screen
(390: 212–650, button to 726 of 844; 1440: 253–808, button to 876 of 900 — the same boxes as ?industry=fencing);
first video frame after navigation, median: Chrome 170 / 171 ms (fence 162 / 170), WebKit 519 / 559 ms (fence 600 /
547); ▶ under reduced motion and when play() is refused, the tap plays it; both files 404 → poster stays, no ▶, the
sources' errors fire (demo_error is the shared component's; PostHog has no key locally, so the event is not seen).
