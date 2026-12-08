JobFlex Remodeler — landing demo videos (recorded from the real app, 2026-11-17)

What it is: the real Remodeler workspace (Projects → Remodeler, "JobFlex Remodel": /dashboard/projects?space=remodel,
the project page, the proposal builder, the client's proposal page and the client's change-order page) on a local
production build (next build + next start, no dev overlay), signed in as qa@acme.test, walked at a person's pace and
filmed frame by frame. The pipeline, the camera (class Cam), the plates and the end card are the HVAC / roof / fence
demos' (advertisement/hvac, advertisement/fence: record.js → film-demo.html → render-demo.js), one to one; every
screen is the app itself, nothing is cropped — the page scrolls instead.

Files (render-demo.js; two-pass so each lands under its cap; -an, +faststart, yuv420p, 30 fps — the fence caps):
  public/landing-e/remodel-demo-16x9.mp4          1920x1080 H.264 High 5.1 (avc1.640033)  43.67 s  4,852,829 B  cap 5 MB
  public/landing-e/remodel-demo-16x9.webm         1920x1080 VP9                          43.67 s  2,803,279 B  cap 3.5 MB
  public/landing-e/remodel-demo-4x5.mp4           1080x1350 H.264 High 5.0 (avc1.640032)  39.60 s  3,809,406 B  cap 4 MB
  public/landing-e/remodel-demo-4x5.webm          1080x1350 VP9                          39.60 s  2,624,196 B  cap 3 MB
  public/landing-e/remodel-demo-poster-16x9.webp  1280x720, the 40.16 s frame, q90, 28,276 B   cap 60 KB
  public/landing-e/remodel-demo-poster-4x5.webp   900x1125, the 33.81 s frame, q90, 49,962 B   cap 50 KB
  No audio stream in any of the four; in both MP4s moov comes right after ftyp (before mdat).
  The posters are the result: the client's approved change order — original contract $46,714.20, the change
  +$1,537, NEW TOTAL $48,251.20, "Approved · Signed by Laura Bennett", caption 07 on it.
  out/remodel-demo-<fmt>-master.mkv — the lossless renders (FFV1, RGB), gitignored.

The two shapes:
  16:9 — viewport 1920x1080 at deviceScaleFactor 1, the desktop layout; the sidebar is hidden by CSS in the
         Playwright context (aside.sb + the layout's grid), not in the project, so the page takes the full width.
         A pointer (drawn by the film) moves and clicks; the real mouse travels with it frame by frame.
  4:5  — the real handheld layout, filmed on its own (not cropped from 16:9): viewport 390x488 (4:5 of 1080x1350),
         isMobile + touch, an iPhone UA, deviceScaleFactor 1080/390 = 2.769 → 1080x1351 frames, the film shows the
         top 1350. The mobile shell, the phone's projects list and its New project sheet (mobile-projects-v2), the
         handheld project page (mobile-project-detail), the phone builder, the client pages at phone width. A finger
         mark (drawn by the film) shows each tap and each swipe; a sheet's own body scrolls (record.js reveal()).
         The same choice as the HVAC / fence demos, over 390x844 in a frame: at 488 tall the phone is 2.77x.

The captions (film-demo.html; the figures are filled from the take's own facts — tape.json, read off the page and
the stand's database by record.js). Each plate fades in over 0.35 s from its start and out over the last 0.18 s; a
change of side dips through 0.15 s; the end card cross-fades in over 0.5 s.
  16:9 — the fence demo's lower third (x 300, 1080 wide); it goes up (y 92) for the New remodel dialog's Create and
  the change-order sheet's Send for approval, which sit under it at the foot.
   0.00– 6.40  01 · The remodel        6.40– 9.95  02 · The plan         9.95–16.87  03 · Picks & allowances
  16.87–22.90  04 · The proposal      22.90–26.99  05 · The signature   26.99–35.04  06 · The change order
  35.04–40.66  07 · The contract      40.66–43.67  end card
  4:5 — the HVAC demo's plate as it is (full width, 232 px tall), at the bottom, up top while the bottom holds what
  is being used: the New project sheet (01), the pick sheet's Save (03), the builder's Save & send (04), the
  change-order sheet's Send for approval (06), the signature line at the foot of the approved change order (07).
   0.00– 7.65  01    7.65–10.10  02    10.10–15.60  03    15.60–19.90  04    19.90–23.04  05    23.04–29.39  06
  29.39–36.59  07 (the approved change order, then the project's Proposals card)    36.59–39.60  end card
  The texts:
   01 · The remodel          Start the remodel
                             Pick the client and say whether the family lives there during the work. Remodel #1003
                             for Laura Bennett.
   02 · The plan             The kitchen, laid out
                             One tap on the kitchen template: 7 stages, inspections that hold rough-in, and
                             living-in-place tasks — the family stays.
   03 · Picks & allowances   Every pick against its allowance
                             Cabinets: a $12,000 allowance. The client picks Shaker maple at $13,450 — $1,450 over.
   04 · The proposal         Every line priced
                             Demolition to cleanup, material and labor — $46,714.20 with tax, filed under the project.
   05 · The signature        The client signs online
                             Laura types her name and accepts. The job opens in the project.
   06 · The change order     The overage becomes a change order
                             $1,450 + tax = +$1,537. Contract becomes $48,251.20 — sent for her approval.
   07 · The contract         Approved. The contract follows.
                             Laura signs the change: the contract is now $48,251.20, the change order on the payment
                             schedule.
   end card                  JobFlex · Remodeler — Plan it. Price it. Change it. — Start your free trial —
                             "Demo company and client: names, address and prices are fictional."

The walk (record.js, the same in both shapes; real pace — T runs with the wall clock while the page is live, the
typist's keystrokes on their own clock; a scroll is stepped frame by frame; a page load and a server answer past
0.9 s are cut with a 0.3–0.4 s dissolve):
  01  the Remodeler workspace (its header, "Where every remodel stands", two remodels on the books) → New remodel →
      the client Laura Bennett (the name fills in: "Laura Bennett — 2418 Packard St") → "Does the client live there
      during the work?" Yes → (4:5: the scope typed, "Kitchen: cabinets, quartz, tile") → Create project → the row
      #1003 in the list → it opens
  02  the project's Stages card → Kitchen remodel → 7 stages (Selections and materials, Demolition, Rough-in,
      Drywall and paint, Cabinets and counters, Finish, Final), the rough-in and final inspections holding their
      stages → Demolition opened: 0 of 7 tasks, five of them the living-in-place ones (working hours agreed with the
      client, floors and doorways protected, dust walls and a zip door, a working bathroom and sink, clean-up every day)
  03  the Selections card the template wrote (paint, cabinets, countertops, tile, plumbing fixtures, lighting,
      appliances, each with its lead time) — the cabinets' $12,000 allowance is set off camera (the row's Edit sheet,
      then a cut) → Chosen… → "Shaker maple, white", $13,450 → "Cabinets chosen … — $1,450 over the allowance"
  04  the Proposals card → New proposal → the estimator picker (files under the project and the client) → Manual →
      (cut) the builder with the project and the client filled, six lines priced material and labor — typed off
      camera, the film cuts to the list: demolition $3,800, cabinets allowance $12,000, quartz $4,420, tile and LVP
      $6,350, plumbing / electrical / lighting $7,900, install / trim / paint / cleanup $9,600 = $44,070 + 6% tax =
      Grand total $46,714.20 → Save & send → "Your proposal is on its way. PRO-xxxx was sent to
      laura.bennett@example.com"
  05  the client's own link, no contractor session: prepared for Laura Bennett, $46,714.20, valid until Dec 1, 2026,
      every line → her name typed → Accept proposal → "Accepted — thank you." (the app opens the job in the project)
  06  back on the project's Proposals card (ACCEPTED, $46,714) → Change order → title "Cabinet upgrade", the line
      "Shaker maple" 1 × $1,450 → "$1,450 + $87 tax · Contract becomes $48,251.20 · This change +$1,537" → Send for
      approval → the list: #1 awaiting approval, Copy link / Mark approved / Withdraw
  07  the client's change-order page: +$1,537 added to your contract, original contract $46,714.20, new total
      $48,251.20 → her name typed → "I agree…" → Approve · $1,537 → "Approved · Signed by Laura Bennett on Nov 17,
      2026". 4:5 then: the project's Proposals card, "1 · $48,251 sold with tax", accepted, 1 change order.
      (16:9 reads the same card off camera: "Sold $48,251 with tax … +$1,537 approved … $48,251 was $46,714"; the
      Payments card: Full payment $46,714.20 next to collect, Change order #1 · Cabinet upgrade $1,537.)
  Nothing in the film is missing from the app; nothing was added to it.

Where the data comes from:
  • the stand: stand/rec-shoot.sh — a production build in its own dist dir (.next-remodelrec-prod,
    stand/build.sh), next start on :4137 over its own copy of dev.db (.cache/remodel-rec/rec.db, stand/make-db.py),
    qa@acme.test signed in (stand/login.cjs); every take starts from a fresh copy (the take creates a project, a
    proposal and a change order). rec-shoot.sh stops only its own server (the pid file), never what else holds a port.
  • dev.db lags schema.prisma (no Project.kind, no ProjectStage / ProjectSelection …): make-db.py pushes the schema
    into a copy once ($STAND/base.db, prisma db push --skip-generate; REBASE=1 again) — dev.db itself is never written.
  • the dressing (make-db.py): QA Co named Alder & Oak Remodeling ((734) 555-0148, 2210 S State St, Ann Arbor, MI —
    Michigan's 6% sales tax is the builder's default rate), owner shown as Sam Whitaker, Enterprise (manual) so no
    plan cap, page gate or lapsed plan pauses the client's links; its test leads marked lost, its QA clients put away
    (soft delete), its QA proposals moved to another org of the copy; three homeowners — Laura Bennett (2418 Packard
    St), David Nguyen, Rachel Kim, 555-01xx numbers (the fictional exchange), example.com addresses (the reserved
    domain) — and two remodels already on the books (Nguyen hall bath #1001, Kim basement finish #1002).
  • nothing paid is reachable: every external key is blanked on the stand (stand/serve.cjs: OpenAI, Google Maps,
    EagleView, parcels, Stripe, mail, SMS, Meta, PostHog, PayPal, Square, Blob) and the browser bundle is built with
    no Maps key, no Pixel, no Stripe and no PostHog key (stand/build.sh) — the address fields stay plain text.
  • mail: no transport on the stand — the server log says "[email] No transport configured … would send: Your
    proposal from Alder & Oak Remodeling → laura.bennett@example.com", "Change order #1 for Bennett kitchen remodel",
    "Accepted — …", "Approved — Change order #1 …"; "was sent" is the app's own answer and nothing left the machine.
  • set dressing in the browser only (record.js CSS): the sidebar (16:9), the floating Help button, the top bar's
    orange "Watch tutorials" button (an advert inside the advert), the "Files for <client>" chip; the bell counts
    nothing older than now (localStorage jf.bell.seenAt).
  • the stages, tasks, inspections, selections, totals, tax, the change order's tax and the contract arithmetic are
    the app's (lib/projectStages, lib/projectSelections, the builder, lib/changeOrders, lib/contractTotal).

Found on the stand, not fixed (app notes):
  • The phone's New project sheet in the Remodeler workspace is headed "DELIVERY / NEW RECORD — NEW PROJECT" (the
    desktop dialog says "JobFlex Remodel / new record — New remodel"), and its placeholders are a fence job's:
    "Willow Park fencing", "Cedar privacy fencing for eight lots, shared materials drop". The film fills the scope so
    the placeholder is not on screen; the sheet's title is.
  • The pick over an allowance (the Money card even says "A change order for $1,450 — the client's choices over
    their allowances") has no one-tap way into a change order: the change order is written by hand from the
    Proposals card, and nothing links the two.
  • The project page's cards fade in as they scroll into view; a page that is jumped to mid-way shows faded cards
    for a moment (the film waits 0.7–1.2 s before its first frame there).

Frames: frames/16x9/tNN.jpg (960 px wide) and frames/4x5/tNN.jpg (540 px wide) — one frame of the delivered MP4 at
every whole second.

Re-recording and re-rendering (from the repo root; NODE_PATH must reach playwright-core, system Chrome;
FFMPEG=<path> if ffmpeg is not on PATH — this was ffmpeg-static 5.2.0 in .cache/hvac-ad/tools):
    bash advertisement/remodel/stand/build.sh             # when the app changed (.next-remodelrec-prod)
    bash advertisement/remodel/stand/rec-shoot.sh 16x9    # → advertisement/remodel/rec/16x9/ (frames + tape.json)
    bash advertisement/remodel/stand/rec-shoot.sh 4x5
    node advertisement/remodel/render-demo.js 16x9        # → out/ master, public/landing-e files, frames/16x9/
    node advertisement/remodel/render-demo.js 4x5
    node advertisement/remodel/preview-demo.js 16x9 "8,12,20"   # stills → frames/pv-16x9-*.png (gitignored)
  A take is about 1.5 minutes; a render (frames + two-pass H.264 + two-pass VP9) a few minutes. A failed take still
  writes its tape (DRAFT=1 preview-demo.js shows how far it got). NO_REC=1 rec-shoot.sh only starts the stand.
  The film is film-demo.html: every frame is a function of t (open it with ?fmt=16x9&t=12 — preview-demo.js and
  render-demo.js open it in Chrome with --allow-file-access-from-files).
