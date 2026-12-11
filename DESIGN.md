# JobFlex — current Blueprint design

This is the single design specification for JobFlex, for Codex, Claude,
Impeccable and agents with no conversation history. Updated September 23, 2026.
Use it for new work and restyling. Update this file when an owner-approved
design decision changes; do not maintain a second theme specification.

## Intent and hierarchy

JobFlex serves small US contracting businesses, at a desk, on a jobsite and
in front of clients. A surface should reveal its purpose, current state and
next action at a glance. Keep working data and actions visible. Use short,
specific copy; move secondary explanations into an accessible disclosure.

The current Blueprint is a crisp engineering sheet: drafting-paper background,
white surfaces, ink frames, strong uppercase headings and restrained blue
actions. Structure comes from alignment, spacing and continuous rules.
No soft SaaS cards, rounded pills, glass, gradients, blurred shadows, grain
over text, ornamental drawing numbers or decorative metrics. The one blurred
backdrop is the bell's dim on a phone (owner, 2026-12-03; see the bell's
panel below).

## Authority and working examples

1. This specification defines the design intent.
2. [globals.css](src/app/globals.css) defines the shared token values.
3. These maintained components demonstrate the current treatment:
   - [Meta connection](src/components/v3/settings-blueprint/meta-connection.tsx)
     and its [styles](src/components/v3/settings-blueprint/meta-connection.module.css):
     framed card, status stamp, annotation labels, section rules and action row.
   - [Roofing inventory desktop](src/components/v3/roofing-inventory/roofing-inventory-desktop.tsx)
     and [styles](src/components/v3/roofing-inventory/roofing-inventory-desktop.module.css):
     dense working tables, filters, clear item hierarchy and management actions.
   - [Roofing inventory mobile](src/components/v3/roofing-inventory/roofing-inventory-mobile.tsx)
     and [styles](src/components/v3/roofing-inventory/roofing-inventory-mobile.module.css):
     a dedicated handheld composition of the same functionality.

Examples show patterns, not a template to copy into every page. A quiet table
label or text action need not become a stamp. Match each element's role.
Existing components outside this list are implementation context, not automatic
approval of every visual choice. Prior prototypes and historical notes do not
override this specification. If code and this document conflict, flag the
specific discrepancy rather than silently selecting another theme.

## Tokens and surfaces

Use CSS custom properties; do not paste a palette into new components.

| Purpose | Existing token |
| --- | --- |
| Drafting-paper background | `--paper` |
| White surface | `--paper-deep`; `--sheet` in mobile scopes that define it |
| Main text and frames | `--ink` |
| Body / secondary text | `--ink-soft` / `--ink-muted` |
| Quiet repeated row separators | `--ink-line` |
| Primary blue / hover / soft fill | `--accent` / `--accent-ink` / `--accent-soft` |
| Success / warning / error | `--emerald` / `--amber` / `--rose` |
| Sans / annotation type | `--font-sans` / `--font-mono` |
| Near-square corners | `--r-sm` (2px) |
| Motion | `--ease-out`, `--ease-soft`, `--ease-draw` |

Some existing mobile scopes give `--paper-deep` a recessed-paper meaning.
Inspect the consuming scope; use `var(--sheet, var(--paper-deep))` for a shared
white card where appropriate. Do not globally repurpose a token to fix one card.
Use existing semantic status tones where available; otherwise derive a soft
fill from the status token. Status color conveys state, not decoration.
One owner-approved exception (September 26, 2026): where the estimators sit
side by side as choices (the lead page's Estimate this job), each wears one
identity hue on its card edge and icon plate — Smart Proposal `--blueprint`,
roof `--danger`, fence `--success`, HVAC `--sky`, manual proposal `--ink`.
Amber stays reserved there for what an estimator still needs.
A second (owner, 2026-10-17, overriding the 2026-10-16 entry that made them
ordinary rows): the sidebar's Estimating tools, desk and drawer, give each
tool one colour from `--tool-smart`, `--tool-plan`, `--tool-roof`,
`--tool-fence`, `--tool-video`, `--tool-hvac`, `--tool-deck` (globals.css);
Wood Studio (2026-11-20, an admin test) wears `--tool-wood`, a walnut brown
(tone `walnut`, icon `i-wood`: a board with its grain). Yard and Lawn Works
(owner, 2026-12-03) wears `--tool-lawn`, its own grass green (tone `lawn`,
icon `i-leaf`) — it shared Fence's spruce, and the two sat side by side.
Only tools wear the square. Projects is an ordinary row (owner, 2026-12-03,
undoing the 2026-11-04 gold square for remodelers): the plain line folder
`i-folder` under the Construction label beside Subcontractors and Quotes, on
the desk and in both drawers, the section spaced like Work and Delivery;
`--tool-project` stays defined, unused. A desk row's unread count stands at
the row's right edge — its 11px padding, the icon's inset mirrored — with no
empty chevron column after it (owner, 2026-12-03); the folded rail stays
count-free, its hover label says "Leads · 3 new".
A tool row is one line: a white icon square in an ink frame on a hard offset
shadow in the tool's colour, the square filled with that colour while the
tool is open; then the name (no caption under it), "Soon" beside it when it
is coming. The tools sit in one bay with no frame and no grid. A subpage
toggle is a small white square in a 1.5px ink frame with a down arrow (up
when open); a subpage row (an inventory) has the same ink, size and weight
as the rows above it, indented on a guide line. One other reader of
`--tool-*` (owner, 2026-10-18) is the cancel window "Before you go"
([FreeSwitch](src/components/billing/FreeSwitch.tsx)): a band of hard-edged
tool-colour segments across the top of the box; the company's own numbers
(proposals sent, what they quoted, clients — a zero is left out, none at all
hides the row) as white tiles in an ink frame topped and numbered in a tool
colour, one row on a desk, the amount across over the two counts on a phone;
each "what the plan gives" line on a flat square filled with its own tool
colour and a white icon; the keep date in bold; "Keep <plan>"
one full-width blue button with a resting 3px ink offset; "Continue to
cancel" a 14px bold ink link under it, never small or grey. On a trial (or
up to 14 days after it) a framed white "Request a trial extension" sits
between them and opens a small form in the same box: two square radios
(7 / 14 days), an optional text box, "Send request" in the big button's
place, "Back" as the link (owner, 2026-10-20). The confirmation "Cancel
<plan>?" asks "Why are you cancelling?" — square checkboxes in one
hairline-framed list, 44px rows, the picked row on `--accent-soft`, the
confirm button off with a one-line hint until a reason is ticked. Owner rule
(2026-10-18): no shadow or offset behind a coloured square or dot, and none
on number tiles — flat colour only.
The New estimate picker is the third reader
([estimator-picker](src/components/v3/estimators-blueprint/estimator-picker.tsx)):
the plate across the top of a card is its tool's colour — Manual, with no
sidebar row, wears `--ink` (owner, 2026-12-05: "the blue background of the
picture is supposed to be changed, and choose better looking colors" — the one
`--blueprint` plate for every card is gone). The offset a card lifts onto when
it is pointed at is 4px of `--ink`, never the tool's colour (owner, the same
day: "the background shadows suppose to be black"). A card is a picture, not
an icon (owner, 2026-12-05 — "image specifically aren't supposed to be icons …
something a bit more specific, realistic, so it wouldn't look like scribbles",
undoing the 2026-12-03 sidebar icon on a colour square with its 5px colour
edge): the plate — the tool's colour with a 5% paper grid, a 1.5px ink rule
under it — then the name and its method line; a tag ("Preview · admins",
"Coming soon") sits in the plate's corner. The drawing on the plate
([estimator-art](src/components/v3/estimators-blueprint/estimator-art.tsx)) is
the thing the estimator works on, built from solid paper shapes in three
lights with openings cut back to the plate's colour — a shingled roof on its
house, a fence with its gate, a deck on its posts, a condenser on its pad, the
lot from the air. No annotation text, dimension strings, hatching or sheet
numbers on a plate: that thin line-work is what read as one blue noise and was
taken off on 2026-12-03. A new estimator gets its own drawing there, in the
same 164×72 box and the same palette. Two cards to a
row on a phone. On a desk: up to four cards go two across in a 640px box
(exactly three go three across); more go three or four across, whichever
leaves the shorter last row, and three at most below 1101px; never a
stretched card. Every estimator the sidebar draws for that
person is a card, by the sidebar's own rule (Design Studio, Wood Studio, Yard
and Lawn Works only where their rows are listed); Wood Studio files nothing, so
it is left out when the picker is opened from a client or a project.
The handheld drawer folds each estimator's inventory the same way (2026-10-17).
Owner refinement (2026-10-18): Automation precedes Money. Estimator links use
32px icon squares and 13px names, shifted slightly left; section labels retain
their existing position and size. Drawer targets remain at least 44px.
Owner, 2026-12-03 (both drawers, MobileNav's and the Overview's own): SmartHelp
stands 12px under the ink head and takes the links' 12px inset, as do the AI
Operator row, the tour chip and the Upgrade card — one width down the drawer,
SmartHelp's accent shadow overhanging. The first section label (Work) sits 4px
into the scroller, not 20px, so it reads close under SmartHelp. The account foot
keeps the same inset: the two-letter avatar under SmartHelp's white square, the
name on one line, one role line in caps. A platform admin's reads "Owner ·
Platform admin" — never "Unlimited", never "Admin" alone (ADMIN is a seat); a
line too narrow for it (a 320px phone, a long role) shows the role alone. The
desk sidebar says the same words, "Platform admin" under the role.
A third (owner, 2026-11-20: "lots of button pages … hard to find button
because all in one color black and white, make smart"): the platform
console's sidebar (/admin) colours every row by the KIND of page it opens,
the same colour wherever the row sits — black the big picture (the overviews,
the office screen, customer development, investors), blue visitors and ads,
orange new customers (sign-ups, trials, influencers, referrals), purple the
users, green money, teal messages, red what was lost (failed payments,
cancellations, do not email), and a white square in an ink frame for the
platform's own tools and setup. The icon is white on a flat 26px square of
the colour; the open row's square stands on a 2px ink offset inside the
shell's plate. A key under the last row says what each colour means; the
folded rail keeps the squares and drops the key. A new row takes the kind it
is ([admin-nav](src/components/v3/admin-shell/admin-nav.ts) `ADMIN_KINDS`),
never a colour of its own, and inside a section no two rows share both icon
and colour. The six hues are `--kind-*` in
[admin-shell.module.css](src/components/v3/admin-shell/admin-shell.module.css),
measured apart from each other and against the white icon
([check](qa/tests/logic/admin-nav.check.ts)); they are the console
sidebar's alone — the contractor's dashboard does not wear them.
The AI desk (owner, 2026-10-16): its two tabs, Calls | AI desk setup, are one
framed switch, the open tab filled with ink. The setup is a checklist card —
a full-width row per step (numbered square, name, status stamp, an
"Open"/"Close" control with a chevron), the open step's part unfolding under
its own row. Every step starts closed unless a link names one (2026-10-17).
Above the checklist sits **On a call right now** (2026-11-26, the desk audit's
"readiness per task"): a framed card, one row per thing the desk does on a
call — a status stamp that SAYS the state (Ready in the ok tone, Not now in the
warning tone, Off in the plain frame; the colour only repeats the word), the
task in ink, the reason under it, and a button to the setup step that fixes it
at the row's end (under the text, 44px tall, on a phone). "N of 7 ready" in
the head. The setup counter stays about setup. No new colours.
The desk's greeting (owner, 2026-11-21: "hello, it's Smart Space Closet, how
can I help you") has its ready versions under its box as rows — the words in
bold, what the version is for under them, "Use this" on the right ("In use",
a green frame, for the one in the box) — and a note in the warning tone only
when the words in the box leave out that the line is recorded or run long.
A website is read in ONE place (2026-11-26, the desk audit's "one path with
preview + Apply"): Quick setup's address and its one primary button, "Read my
website". What comes back is a **preview panel** under it — a frame in the
warning tone with a 6px left rule while it is only a preview, the source
("From yoursite.com · 3 pages read") and the stamp "Not on your calls yet";
then a row per part: its name in mono annotation type, what the desk WOULD say
in ink, and "It says now …" muted under it. Three buttons: Apply to the desk
(the one primary), Only add the description to my box, Discard — stacked,
44px tall, on a phone. "Have a website? Start from it" stays as a dashed-frame
row over the description box, and only leads to Quick setup. "How it listens" is a select like the voice's, each choice saying in
words how long it waits. No new colours; the note's line "Not legal advice"
is always there.
The desk's hours (owner, 2026-11-22: "can't find where to set … from what time
to what time or 24 hours any time"). **When the desk answers** sits under
"Who answers" as the same two tiles — "Any time (24 hours)" / "Only these
hours" — and, for the second, a row per day in the booking editor's frame
(the day, a tick "Answers"/"Off", from–to; a window that runs past midnight
says so under its times: "Until 8 AM the next morning"), one "Save hours"
button, and a line that says what a call would get right now on the company's
own clock. "Any time" saves as it is picked; the hours only with their button.
**Call new leads** has "Calling hours": From and To as two selects that offer
8 AM to 8 PM only (calling rules — never round the clock, and the card says
so), then a 44px square per day, Monday first, ink when the desk calls that
day; the card's first rule is written from them. No new colours.
A call the desk took (owner, 2026-11-21, shown another company's call screen:
"if our AI desk work like this, that's the way I want it") opens with what it
did, before the summary and the transcript. On a phone: a status band in the
success tone (8px left rule, a filled 28px tick square, "Booked" in 11.5px
caps, the day and hour in 15px/700 ink, "with <name>" under it, a white
"Open visit" button 44px tall). On both: **Details captured · N** — rows in one
frame, the label in mono annotation type, the answer in ink, a drawn success
tick at the row's end; only what the caller gave is a row. No new colours.
The call's **result card** (2026-11-25, the desk audit's "a clear action at
the end of each call") sits above Details captured, under "The AI desk ·
result": the result in ink (16–17px/700–800) with one state tag beside it —
**Still to do** in the warning tone, **Late** in danger, **Done** in success,
no tag when nothing is owed — then Why / Next step / Who / By when as rows in
the Details-captured frame without the tick column; the next step is the
heavier row. A row with nothing to say is not drawn. The log's desk tag says
the result ("wanted a visit — not booked"). No new colours.
While the team owes the step the card ends with **Mark done** — a ghost button
on the desk, a 44px ink-bordered button on a phone — and one muted line of why
("Already called them? This stops the reminders."); once a reminder went, a
mono annotation line says when. Pressed, only the tag changes ("Done — marked
by <name>") and the button goes.
A **test call** (2026-11-26) wears a dashed plain tag — "test" in the log,
"Test call" in the sheet — a note about the call, not a status, so it takes no
tone; under the desk's section one muted line says why and one ghost button
flips the mark. On Reports, **AI desk calls** is a card in the pipeline's own
language: a row and a track per result, the fill a share of the calls
answered — booked in the success tone, "wanted a visit — not booked" in the
warning tone, the rest in the blueprint blue — the total in mono at the
head's right and one mono line of notes under the bars. No new colours.
The call's **Quality check** (2026-11-26) sits under the result card on both
Calls screens, titled "Quality check · 5 of 6 checks passed": the
captured-details frame, "Passed" / "Missed" in annotation type in the label
column, the check in ink with what to do under a missed one in muted type, and
a drawn tick — or a cross in the danger tone — at the row's end. Only the
checks that fit the call are rows. No new colours.
Texting (owner, 2026-10-17) uses the same checklist on the desk and the phone:
one status line in its tone, then "Set up texting" with Number, Team, Clients
and Your own texts as rows; the extras stay as two cards at the foot. The
estimators' working cards (Blueprint, Roof) mark their steps with the Smart
estimator's squares (estimators-blueprint/work-square).
The Blueprint estimator's result (owner, 2026-10-17): the estimate is the
wide main column with a subtotal on every trade group; "Found on your plans"
stands beside it and stays in view; the total and Create proposal sit at the
top; the run's timing lives under "Notes and checks".
"Your business" opens with **Quick setup** (owner, 2026-11-22: "more friendly
and easy to set up"): one card, a row per answer — a bold label, the field
with its button on the right, one plain line under them. First "The name
callers hear" (an outline button, "Save the name"; the line under it is the
hello word for word, or a red line when the account's name is one or two
letters). Then "Your website" with the card's one filled button, "Set up my
desk from my website". The card's head carries what is on the calls now at
the right — a green dot and "On your calls now: <kind> · saved <date>". What
is typed and not saved to the desk gets a warn-toned bar under its own field
("Not on your calls yet — …"), never a modal. A press that replaces a desk
already set up asks first in the card's own confirm row.

Light mode only. Keep the existing drafting grid behind content, never over
type. Resting cards have no shadow (`--shadow-sm` and `--shadow-md` are `none`).
An existing hard ink hover treatment may be retained on interactive controls;
do not give static cards decorative elevation. One owner-approved exception
(2026-09-26): the subscription plan cards on the landing pricing section and
on signup step 3 are white with a hard offset shadow, no blur: ink on every
plan, blueprint blue on the "Most picked" one. The offset is 3px, 4px under
a pointer (owner, 2026-10-12), on every one of those cards.
Subscription overview (owner, 2026-11-09; the 2026-10-17 fold is gone): the
plan cards show every feature row, as on Plans & upgrade — no "View all
features · N more". On both pages (desk and phone) the rows are compact: 13px
on a 26px line, the hairline rule between, a 14px tick; a row the plan lacks
prints grey (`--muted`) with a dash, in the shared order, and on a desk every
row is its own subgrid track so row N stands at one height in every card.
Four cards and their head fit a 1440×900 window (tighten the card's vertical
padding before the type, never under 13px).
The overview's Usage lists only what the plan caps — the first three rows in
view, the rest behind a sliding fold (grid rows 0fr → 1fr); a resource with no
cap is not listed. Plan cards everywhere keep their lists open.

Plan cards, everywhere a customer sees them (owner, 2026-10-12): one
Monthly | Annual switch over the row ([PlanTermSwitch](src/components/billing/PlanTermSwitch.tsx)),
never per-card term buttons; its Annual half always wears a sticker on its
bottom-right corner — filled `--emerald`, the "Most picked" type, a 2px hard
offset, 9px past the switch's edge — "2–3 months free" (the range of whole
free months), or "Save up to $N" when none is whole. On Annual a card's head
carries a filled `--emerald` "3 MONTHS FREE" stamp (the "Most picked" size,
whole months only) at its right edge, on the plan name's line; the price
stands alone, and under it one line "You save $135 a year", `--emerald`,
bold, 15px; "Billed yearly" when the year saves nothing. On Monthly a quiet
"Billed monthly" and nothing about the year, the stamp's place kept so no
card moves on the switch. Never a percentage or a struck price. Lists are always open (no "Show all"),
the cards of a row are one subgrid so prices and first rows align, and the
row has as many columns as cards, each capped, centred. On a desk the signup
plan step fits the window from 800px tall without a scroll, and the sheet is
the row's width: logo, steps, head, cards and terms share one left and one
right edge.
The JobFlex mark (owner, 2026-11-26) is the white "JF" on a black square:
two forms, an L with a round foot over a stem that runs into the arc. It is
one vector, [lib/brand/mark.ts](src/lib/brand/mark.ts), drawn in the app by one
component, [BrandMark](src/components/brand/BrandMark.tsx) (`tone` ink on
light, paper = pure white on dark, tile = white on the ink square), and written
to `public/brand/` (the glyph white / ink, the tile, the rounded app tile, the
email picture, every icon) by `node scripts/brand-icons.mts`. No raster of the
mark and no drawn letter "J" or "JF" stands in for it anywhere: the sidebars,
top bars, landing lockups, sign-in pages, portals, app previews, the email
header of JobFlex's own letters and the favicons all use it. Its colours are
`--mark-ink` / `--mark-paper`.
Beside words the mark is sized FROM the words (owner, 2026-11-26), always
through [BrandLockup](src/components/brand/BrandLockup.tsx): beside two lines
(JOBFLEX / CONTRACTOR OS) it runs from the cap top of the first line to the
baseline of the second; beside one line ("JobFlex") it is 1.3 × the cap
height, centred on the line; the gap to the words is a third of its height.
A placement gives only the text sizes (`--lk-name`, `--lk-sub`, `--lk-lines`),
never a size for the mark. Headers, bars, plates and footers keep the height
(and, where something stands beside them, the width) the old, taller mark gave
them, the lockup centred in it. The mark alone (a folded rail, a square tile
on a sign-in page or a portal, an icon, the 38 / 46px square in the header of
JobFlex's letters) keeps its size. Only the 16 and 32 px
icons open the gap between the forms a little. A new icon file takes a new
name, because browsers and mail clients cache an icon by its address.
The sign-in pages (register, login, forgot, reset, invite, worker invite,
phone login) carry that lockup, not a drawn "J" square: the mark 1.3 × the cap
of a 20px "JobFlex". The custom plan is a card in the row on the plan step and the
upgrade page; on the landing and /pricing it stays the wide "Build your plan"
plate under the row.
The signup plan step on a phone (≤768px, owner 2026-10-14; it replaced the
two-to-a-row grid of 2026-10-12) is one swiped row of full cards with scroll
snap: one card in the middle (81–84% of a 360–430px screen, capped at 420px
on a tablet), its neighbours showing 24px at either edge, square dots under
the row (one per card, the middle one filled, 44px targets). It opens on the
most-picked plan, or on the plan the link or the tab names (a cancelled
Checkout), centred before the first paint. The card in the middle is the
choice (the blue frame); a tap on a card chooses it and brings it to the
middle. The cards stay one subgrid in columns, so every card is the row's
height and neither the switch nor a swipe moves anything; the page scrolls
down, nothing scrolls inside a card. Every card keeps its own whole list and
its own start button at its foot. There the year's stamp is the "Most
picked" plate's size at the name's right edge, and the saving or "Billed
monthly" is one 12px line (weight 600) under the price.

## Typography

- Keep Inter through `--font-sans`; do not choose a new font per page.
- Page and card headings: weight 800–900, uppercase, compact line height.
  Large headings use tight tracking; small section titles can use slight
  positive tracking. Typical working sizes: page 28–32px, card 16–20px,
  key entity 22–24px, section 12–14px. Fit the page's existing hierarchy.
- Body and user data stay readable, typically 13–16px, with normal casing.
  Do not uppercase paragraphs, editable input values or whole tables.
- Use JetBrains Mono only for short annotations, units and technical labels,
  usually 10–12px with measured tracking. Do not make navigation, paragraphs
  or large amounts monospace.
- Amounts use Inter with tabular numerals; important totals use weight 800–900.
- Status stamps: near-square frame, 10–11px, weight 800, uppercase, tracking
  about .1em, a semantic border and soft fill. Always include readable text.
- Keep the global font-rendering settings; no page-specific smoothing reset.
- Owner-approved (2026-10-10), the passwordless sign-up and the sign-in code
  form: field labels 12px JetBrains Mono caps, about .05em tracking, ink;
  notes under fields 12.5px Inter in `--ink-soft`; inputs white. The older
  9.5–10.5px mono labels read badly on a phone; new auth forms use this.
  An emailed code (owner, 2026-10-12) is always six white upright boxes, one
  per digit — 44×58, 6px apart, a 2px ink frame and no shadow, the next box
  framed blue with a caret, all six red on an error — drawn over ONE real field
  ([OtpCodeField](src/components/auth/otp-code-field.tsx)); no copy of it.

## Layout, frames and controls

- Main card frames: 1.5–2px ink. Major internal boundaries: 1px ink,
  edge-to-edge within the frame. Use quieter separators for repeated rows.
  Adjacent borders must not double in thickness or cross labels or links.
- Use a 4px spacing scale. Start with 24px desktop card padding and 20px
  mobile padding; 8px within a label/value group, 16–24px between groups.
  Adapt density to the task rather than filling unused space with copy.
- Keep one clear primary action per task group: blue surface, white text,
  visible ink border, near-square corners and a concise verb label.
  The Meta card's primary actions use bold uppercase text; quieter secondary
  actions may use normal casing as in the inventory reference.
- Controls must have visible focus, hover, disabled and busy states. Disabled
  styling must not be mistaken for an available action. Minimum mobile hit
  area is 44×44px; labelled full-width actions are useful on narrow cards.
- Фильтры, метки, бейджи — без теней и offset-сдвигов за цветными
  квадратами/точками; без моно-капса в чипах (owner, 2026-10-18).
  Filters, tags and badges: no shadow or offset behind a coloured square or
  dot, and no monospace caps in chips.
- Filter bar (owner, 2026-10-18 — the segmented control was chosen over
  underlined tabs): Leads (All / From JobFlex / Your own leads + Source) and
  Proposals (status + Type) filter with one white plate, square corners, a
  1.5px `--hair` frame, segments split by 1px `--hair` rules, 36px tall on a
  desk (44px on a phone). The picked segment has a light blueprint fill
  (`--accent-soft`), blueprint text and a 2px blueprint bar along its foot;
  the others are ink with the count a grey number. Inter 13.5–14px, 500–600,
  never caps. Type / Source is a separate button with the same frame and
  height — "Type:" grey, the value ink, a ▾ — opening a white, square menu
  framed in 1.5px ink, each colour a flat 8px dot. No shadow or offset on the
  plate, the segments or the dots. On a phone the segments slide sideways
  with a fade on the side that holds more. Row tags keep the same language:
  a flat dot and plain text (● JobFlex, ● Facebook, ● HVAC · HVAC estimator).
  Desk: [filter-bar.css](src/components/v3/blueprint-shell/filter-bar.css);
  phone: the `.fbar` rules in the mobile Leads and Proposals modules.
- Proposals, owner pass 2026-10-20 (supersedes the bar above for Proposals
  only; Leads unchanged). Filters are the Blueprint plate (`flt-bar--bp` /
  `flt-drop--bp`): 2px ink frame, white, 11.5–12px Inter 800 caps, 1.5px ink
  rules between segments, the picked one a solid blueprint fill with white
  type. Desk: Type sits on the All / Accepted / Completed row at its right
  edge on every tab; Status shows on All only. Phone: two dropdowns side by
  side — Status (All tab only) and Type — each opening across the row. The
  kind tag is a flat 8px SQUARE and one word ("Roof"); "General" (no trade
  read) prints the tool instead ("Manual"). No Smart Proposal button on the
  list — Manual proposal only, white. Contract cards: titles wrap; a payment
  stage is label, then amount with its share, beside small tinted actions —
  Mark paid green, Send invoice blue, Remind amber (soft fill + coloured
  1.5px frame); the desk action bar is one row of cells split by rules, the
  primary a full-height blue cell. Phone cards and strips are white on the
  cream page; views read "3 views" with when under it; status plates sit on
  the foot's bottom edge; accepted/declined gets its own line; no "1mo ago"
  above the title and no "Completed" stamp on Done cards.
- Proposals rows, owner pass 2026-10-23 ("Send proposal or it's been sent",
  "payment options visible at the main proposal row"). Every row carries Send
  (a solid green plate on a draft) or "✓ Sent 3d ago" (soft green, a button
  that sends again while the client has not signed; a plain stamp once signed
  or declined). Under the row, across the table with no rule between them, a
  white payment line: each stage a flat tag — paid green, the next one framed
  in ink with its facts (due / overdue in red / invoice sent / reminded),
  dashed before signing with "Billed after Jane accepts" — and for the next
  stage Mark paid green, Send invoice blue, Remind amber. Sales reps and
  estimators see the stages and what is left, never the billing buttons.
  Phone: the same pieces inside the card, every action 44px.
- The Overview's Lead Flow board folds each stage column (owner, 2026-12-03;
  [blueprint-behavior.ts](src/components/v3/dashboard-blueprint/blueprint-behavior.ts),
  the phone's rail in
  [mobile-dashboard.tsx](src/app/(mobile)/mobile-v2/mobile-dashboard.tsx)).
  A column shows its first five leads; its head still counts them all. Under
  the last shown card sits the Overview's own foot button, full width —
  "Load more" with a down chevron, five more a tap; once all are out it reads
  "Show less" (the chevron turned up) and folds back to five, bringing the
  column's head back on screen. Five or fewer: no button. The chevron never
  flies off like the arrows. A lead dropped on the desk, moved from the
  phone's stage sheet, or sent back by a refused move lands right after the
  last shown card, never behind the fold. It reveals only what the page
  holds (the newest 60); Open leads is the whole list. The Leads page board
  is unchanged.
- The top bars (owner, 2026-12-03;
  [topbar](src/components/v3/blueprint-shell/topbar.tsx),
  [mobile-nav](src/components/v3/mobile-shell/mobile-nav.module.css)).
  Desk: "Watch tutorials" stands straight after the search, one bar gap away;
  New Estimate and the bell keep the right. It is quiet like the search
  beside it (owner, 2026-12-05: no shadow, less contrast): the search's paper
  fill and 2px ink frame, no offset shadow, the glyph and the caps in
  `--muted` with no filled square; no orange anywhere. Hover takes the white
  the search takes on focus and lifts the words to ink; on the Tutorials page
  it stays white and ink. The Complimentary plan's "What's included in my
  plan" stays beside it, one bar gap apart, as its own white plate with its
  blue square. Phone: in both handheld bars (the
  shared one and the Overview's own) the JobFlex lockup stands 12px off the
  burger — the bar's edge, not its 8px gap — so burger and logo no longer
  read as one run; the controls keep 8px.
- The first-estimate tour (owner's brief, 2026-10-26;
  [onboarding-tour](src/components/v3/onboarding-tour/onboarding-tour.tsx)):
  the lit element gets a 2px ink frame with a white hairline outside it and
  a small ink tag "2/6" on its top-left corner; the rest of the page takes
  the sheets' scrim (`--msheet-scrim`), lifted while a field inside the frame
  is being typed in. The dim never takes a click. The card is white in a 2px
  ink frame: a blue 11px caps kicker ("First estimate · step 2 of 6"), a 17px
  900 caps title, 14px body, one blue Next (only on steps with nothing to
  do) and "Skip tour" as an underlined ink link. Desk: beside the element;
  phone: a bottom sheet on the `--msheet-*` geometry, hung from the top when
  the element is a bar on the screen's foot. Numbered squares are flat. The
  sidebar chip is one 44px row: an ink-framed count square, "First estimate"
  and a blue sub-line.
- SmartHelp (owner, 2026-10-29: look "a" of three mockups;
  [smarthelp](src/components/v3/smarthelp/smarthelp.tsx)). The one filled row
  in the sidebar, first in every nav (desk, blueprint, both drawers, More): a
  44px `--ink` block, a white square holding Lucide Sparkles in ink, white
  800 "SmartHelp", a square "ASK" tag in a 1.5px white frame, on a hard
  `3px 3px 0 var(--accent)` shadow; the folded rail shows the square alone.
  No amber, gradient or pill. The panel's header repeats the block. The panel
  is white with a 2px ink edge: 380px beside the page at ≥1024 (the page moves
  over, nothing is covered), over the page at 769–1023, a bottom sheet of
  85dvh on the sheets' scrim at ≤768. Guides are 44px cards in a 1.5px ink
  frame with an ink-framed icon square — a to-do one has a small accent
  square, a done one a ✓. Steps are flat ink-framed number squares; Open is
  white in an ink frame, Show me white in an accent frame, Ask a person the
  one blue button. Show me's light is a 2px accent frame on a hard 4px ink
  shadow, nothing dimmed. Folded (Show me below the desk, Open on a phone) it
  is a 44px ink "Back to SmartHelp" bar at the top middle of the screen — the
  corners are the menu and Help, the foot is the tab bar and create button.
- The bell's panel (owner, 2026-12-03;
  [notification-bell](src/components/v3/blueprint-shell/notification-bell.tsx)).
  The head reads NOTIFICATIONS in the sheets' title — 15px 900 ink caps — at
  every width. Phone: the panel hangs under the bar, full width less 12px a
  side, and the whole screen behind it, bar included, takes the sheets' scrim
  (`--msheet-scrim`) blurred by `--msheet-scrim-blur` — the one blurred
  backdrop in the Blueprint, the bell's alone. A 44px × in a 1.5px hair frame
  stands at the head's right; ×, a tap on the dim or Escape closes it and
  focus goes back to the bell. Desk: the same head on the anchored dropdown,
  no dim, no ×.
- The AI Operator — called the Assistant until the owner renamed it on 2026-11-05 (2026-11-04, shown to the owner for approval;
  [assistant](src/components/v3/assistant/assistant.module.css)). Its row sits
  right under SmartHelp in every nav, and SmartHelp stays the one filled row:
  white in a 1.5px ink frame, a blue square holding Lucide AudioLines in white,
  ink 800 "AI Operator", a square "NEW" tag framed in blue; no shadow, the hover a
  light blueprint fill; the folded rail shows the square alone; hidden for the
  field crew. The corner plate (owner, 2026-12-03;
  [support-widget](src/components/v3/support-widget/support-widget.tsx)): for
  those the Operator is open to, the bottom-right Support plate is the
  Operator's — the same plate, frame, offset shadow and place, filled `--accent`
  with AudioLines in white, widening on hover to "AI OPERATOR" on `--accent-ink`.
  Desk: it opens the panel, as the row does, and steps out while the panel is
  up. Phone: it goes to their Operator page; where the dial button is drawn the
  dial is the corner's one Operator control. Their Support is SmartHelp's "Ask a
  person". Until the answer is in it is the Support plate, shown at once, so
  everyone without the Operator keeps the Support plate exactly as it was; only
  an Operator person sees it turn into the Operator's plate.
  The desk panel is SmartHelp's geometry (380px beside the page at
  ≥1024, over it at 769–1023, the two never open together) with a `--paper`
  head ruled in 2px ink. A phone has no sheet: the rows go to the page
  `/mobile-assistant-v1` — the handheld chrome, a `--paper` head (36px blue
  square, 22px 900 caps "AI Operator"), the conversation filling the screen and
  the box on its foot above the home indicator. The conversation is
  SmartBook's square bubbles (the person's white in ink, the Assistant's
  `--accent-soft` in accent). A proposed change is a card in a 2px ink frame:
  a 12px caps label ("Send a proposal", "Schedule"), a square stamp — Needs you
  amber, Done emerald, Didn't go rose, Cancelled / Expired muted — the
  read-back in 15px, and while it waits "Do it" (the one blue button, caps) beside a
  white "Cancel", both 44px. Nothing said yet: a 17px 900 caps line and
  ink-framed 44px example rows. The box is white in 1.5px ink (16px text on a
  phone), a white 44px Talk square (the microphone) and a blue 44px send
  square; this cycle's use under it in 11px mono. Talk is a spoken
  conversation: the square turns rose while it listens and blue while it
  speaks, and a live line sits over the box — what is being heard, "Listening
  — just talk.", "Working on it…", "Speaking…" (rose-tinted, blueprint-tinted
  while speaking). A build (2026-11-05: "build a 12 by 12 deck with a roof for
  Sarah") answers "On it…" in a plain bubble, a "Pricing it…" working line holds
  the place while it prices, and the result is the send card: the price, what
  is in it, "Open it: the proposal" (an 600 underlined link in the card's own
  ink, opened beside the panel), then the send read-back with Do it / Cancel.
  The empty state's first example row after "What's on tomorrow?" is "Build a
  12 × 12 deck with a roof for …". Settings → AI Operator
  ([assistant-settings](src/components/v3/assistant/assistant-settings.module.css))
  is one card in SmartBook's treatment — stamp Linked emerald, Paused amber,
  Not linked / Texting soon muted — with ruled sections In the app, From your
  phone (the linked phone as a 52px ink-framed row; Save to my contacts the
  blue button, Pause texts white, Unlink an underlined text button), Things to
  say. The link code is SmartBook's copy box: 30px 900 tabular digits beside a
  caps Copy cell; on a phone "Text the code from this phone" is a full-width
  blue button that opens Messages with the code typed; the consent words sit
  under it in 12.5px with Terms, Privacy and How it works (/assistant). Batches 1–2 (2026-11-05): a money card (an
  invoice, a financing link) carries a PIN box beside Do it — 96px wide in the
  card's 1.5px ink frame, 18px 800 tabular digits masked, the "PIN" placeholder
  in faint ink — and Do it stays disabled until four digits are typed; the card
  labels are "Add a client", "Update a client", "Add a lead", "Book a visit",
  "Move a visit", "Cancel a visit", "Reminder", "Invoice", "Financing link", and
  a reminder's queued stamp reads "Set" (blueprint) until it lands as Done.
  Settings → AI Operator gains a "PIN for money" section: a 120px white field of
  four masked 20px 900 digits, Save PIN as the one blue button, "Change PIN" /
  "Remove PIN" once set; 1234-style runs and one digit four times are refused. Batch 3: a "Morning briefing and alerts" section of
  ruled rows — the words left, the time select (44px, 1.5px ink) and the one
  button right; "Turn on" is the blue button, "Turn off" the white one.
- The AI Operator answers as it works (owner, 2026-11-22, with a competitor's ad of
  an AI on a live call: "make it responsive as it shows on this video";
  [live-turn.tsx](src/components/v3/assistant/live-turn.tsx)). Under the person's own
  words, where "Working on it…" stood alone until the whole answer was in: one 13px
  600 line a step — a 12px ring turning (2px, the accent on its top edge; a still
  dot under reduced motion) beside "Checking · <the tool's own short name>", which
  becomes a 14px green tick and "Checked · …" in the soft ink when it ends
  ("Getting it ready · …" for a change, "Starting · …" for a build); a change's
  read-back the moment it is planned, in a dashed 1.5px frame (the real card, with
  its buttons, replaces it when the turn ends); then the answer's own words in an
  answer's bubble as they are written. On the phone's sheet the same lines in white
  on the blueprint, the tick mint. Spoken turns say "One sec." / "Let me check." /
  "Checking." the moment a look-up starts (English only), then the answer.
- The AI Operator's live voice (owner, 2026-11-22, after the AI desk's first real
  calls: "can you make ai operator speak like that as well?";
  [use-operator-call.ts](src/components/v3/assistant/use-operator-call.ts)). No new
  look: a tap on the dial is still "live", and the sheet says which kind it is where
  the listening block stands — a mint stamp "● Live voice" with the clock (mm:ss),
  one line that is the person's words while they talk and the voice's while it
  does ("Connecting…" until the line is open, "Listening — just talk." in a quiet),
  and the 11px caps line "Talk any time — you can talk over it · tap the dial to
  end". The head's stamp reads "Connecting" while the line opens. The dial, its
  mint "live" state and the End hint are the ones the live conversation always had.
  In the desk panel the same line stands where "Listening — just talk." did
  ("Live voice — just talk. You can talk over it."). Settings → AI Operator →
  Speed test gains "Live voice": a paragraph that says what it is and what a minute
  costs, and two buttons, "Live voice on" / "Off", the pressed one primary.
- The company's clock (2026-11-25, after the AI desk audit's "said 10:00 AM, shown
  7:00 AM";
  [company-clock-notice.tsx](src/components/v3/company-clock/company-clock-notice.tsx)).
  No new look: the setup cards' frame (2px ink on the sheet, the 3px offset
  shadow) with a 6px amber left edge — the "something to decide" mark of the
  desk's own bars. A caps title, one paragraph with the two clocks and the two
  times in bold, then two caps buttons: the change filled with ink, the keep
  outlined; 44px tall and full width on a phone. Under them one muted line with
  the link to the zone picker. It shows on the AI desk page (both tabs) and
  over the calendar, in both editions, only when the device's clock differs from
  the company's and nobody chose the company's. After a change the same card
  lists the visits booked on the old clock, one ruled row each (who and what in
  bold, "Customer was told … · calendar now shows …" in muted text). A zone that
  was chosen gets no card: one quiet line over the calendar with a 4px blue
  left edge. Its margin and padding use a doubled class — the calendar's sheet
  resets both on every element.
- The AI desk's scheduled calls (owner, 2026-11-23: "show in the ai desk scheduled
  calls and when";
  [desk-scheduled-calls.tsx](src/components/v3/ai-desk/desk-scheduled-calls.tsx)).
  No new look: the setup cards' frame (2px ink on the sheet, the 3px offset
  shadow, a headed card with the blue icon and a chip) on the Calls tab, above the
  call log, in both editions — it rides in the workspace header. One row a
  promised call: the time in mono ("Today at 12:21 PM") over a small outlined
  state word (Waiting / Calling now in blue, Called in green, Not placed and
  Called — no answer in amber, Called off in grey), then who and the number with
  what it is about in muted text, then two outlined caps buttons — "Open lead"
  in ink and "Don't call" in the danger colour, 44px tall on a phone, where the
  three columns stack. Under a rule, "Last two days" keeps the ones that ended.
  The chip reads "2 waiting" in blue, or "None waiting". AI desk setup gains a
  "Call backs" card under Call new leads, the same card with one switch and the
  rules list. The lead's Visits & calls card says the promise in the line where
  the desk's blocker stands — ink while it waits, amber when the desk could not
  place it — with "Don't call" as an underlined blue link.
- The Operator's own screen, `/operator`, ON A DESK — a conversation (owner,
  2026-12-06;
  [operator-app.css](src/components/v3/operator-app/operator-app.css),
  [operator-app.tsx](src/components/v3/operator-app/operator-app.tsx)). On a phone
  the same address is the board (the next entry; owner, 2026-12-07: "only for the
  mobile version"). The conversation is Blueprint, like the rest of the app; the
  board and the phone sheet below are the two written exceptions. After a day with the Stage he took nearly everything off it:
  "remove need you working done today and remove anything like just say the
  word, things to say". Do not bring those back: no counts, no headline, no list
  of things to say, no status line, no card of what was asked before.
  THE CONVERSATION OF 2026-12-08 (the owner, after an evening with it on a
  laptop: "if the AI operator is empty, first it will show tap, speak, ask about
  your job flex functions … it's supposed to be really short … not supposed to be
  hold, but it's supposed to be tap … respond to me … with the text and with the
  voice … in the corner … the turn off voice … this individual square where it
  shows the things I ask … a mini version card of it. And I do not want to see
  those little link texts like open proposal … the respond buttons like send it or
  did they open it").
  An EMPTY conversation shows ONE LINE of what to ask, in the middle of the paper: "TAP AND ASK"
  (22px, 900, caps) over "Proposals, your calendar, clients, money — you'll hear
  it and see it here." (16px, soft ink). Nothing else; it goes with the first
  request, and it is never shown before the conversation has loaded ("Loading your
  conversation…" in soft ink until then — owner, 2026-12-10: an empty screen there
  was a conversation that had not arrived). A head of 44px ink-framed squares around "AI OPERATOR" in caps — close,
  CONVERSATIONS (two speech bubbles), the VOICE SWITCH (a speaker; struck through when off;
  `role="switch"`), the menu — bare paper, and THE FOOT (owner, 2026-12-09: "type a
  question from the bottom text field, and it's not supposed to overflow but like
  being part of the screen … when scrolling up it animates shrink in height and
  when I go fully down it opens the bigger text field … only text field … but send
  button there"): one field in a 2px ink frame on the app's radius, and one 48px
  accent square inside it on the right — no captions, no other words. The square
  is the microphone while the field is empty (tap to talk) and an arrow, Send,
  once something is typed; Enter sends, Shift+Enter is a new line. The field is
  part of the column, never over the conversation: open (76px) at the newest
  line, folding to one line (52px) over 240ms while they scroll up to read, and
  opening again when they are back at the bottom — never while it has the caret,
  words or the listening. Focused, its frame is the accent on the 2px ink offset.
  It grows with what is typed to 168px, then scrolls inside. THE CONVERSATION OPEN
  NOW IS ON THE SCREEN WHOLE (owner, 2026-12-10), its newest 30 requests with a
  day line between days and "Earlier messages" above them for more; what was there
  when it opened is drawn still — only what comes now moves. A panel opened again
  shows at once what it showed last on the page, then brings it up to date.
  THE LAST FIVE CONVERSATIONS ARE KEPT (owner, 2026-12-10: "when there is more the
  last one used gets deleted to not use a lot of data"; lib/assistant/threads):
  the Conversations square opens their list — an accent "+ New conversation"
  button, then each kept one as a white 1.5px-framed row, its first request as its
  name (16px 800) over when it was last used (13px, soft); the open one first, on
  the accent's tint with "Open now"; one line under them says five are kept and a
  new one clears the one used longest ago. A tap opens it. Nothing switches while a
  request is out or the microphone is on.
  Tapped: the field becomes the listening — a rose frame on the rose tint, a wave
  of seven rose bars, ✕ Cancel on its left — and the square turns rose with an
  arrow ("Tap to send"); a small message on the right — WHITE in its ink frame,
  like every message of theirs (owner, 2026-12-09: "make my messages not red but
  white"), an accent caret — fills with the words as they are said
  ("Listening…" in soft ink until there are any); it rises in over 340ms and each
  word fades in from a 3px blur as it is heard (owner, 2026-12-10: "it should
  appear more smoothly"). THE WAVE IS AS LOUD AS THE VOICE (owner, 2026-12-10:
  "when I speak the line becomes longer like other voices have"): the seven bars
  stand as tall as the microphone's level (lib/micLevel, read from the meter that
  already listens), the middle ones reaching furthest, quick to rise and slow to
  fall; where no level can be read they keep their slow wave. Tapped again, it is their
  message where it stands: nothing comes in again, nothing jumps. A tap that is never tapped again ends by itself — nothing heard
  in 15 s, or 40 s in all — and then NOTHING is sent (only a tap sends). A tap
  also cuts short an answer being read out. Every answer is
  SPOKEN as well as shown — a typed request's too, kept to a sentence or two while
  the voice is on — unless the corner switch is off; off, what is being said stops
  at once. No live voice on this screen for now ("for now remove the live voice
  feature").
  A request then reads from the bottom of the paper up, the newest by the field:
  their words, a white ink-framed bubble on the right; under them the CARD of what
  the Operator is doing; under the card its own words, a bubble on the left on the
  accent's 8% tint in an accent frame — "place the card above the message, so it
  looks like it's working on something"; under the words, WHAT IT IS ABOUT as small
  square cards (lib/assistant/cards: what its look-ups returned, never a figure the
  tool did not). A MESSAGE POINTS AT ITS SIDE (owner, 2026-12-09: "like messages
  have … on the card make the same"): its corner on that side is square and a
  sharp 45° wedge carries its frame and fill out of it — theirs at the bottom
  right, the Operator's at the bottom left — in the bubble's own colours, sitting
  in a 10px margin so the tip lines up with the cards' edge. Nothing rounded. A
  message comes in from its own corner (6px and 94% to whole, 260ms); the mini
  cards come in one after another, 60ms apart. The working card: a white sheet in
  a 1.5px frame, a 44px tile with the icon of its kind and nothing on its corner,
  a title that says what it does, and the stamp ALONE on the line under it — in
  outlined caps in the state's colour, no words beside it (owner, 2026-12-09:
  "remove the word that appear besides the badge"). While it works the frame and
  the tile are the accent and a bar runs along its foot. THE CARD IS THERE ONLY
  WHILE IT MATTERS — working, waiting its turn, waiting for an OK, or didn't go:
  once it is over it says DONE for 0.9 s and then folds away, its height to
  nothing over 320ms (owner, 2026-12-09: "after the Checked unsigned proposals and
  schedule · Done is done working on it it should animation it disappears"); a
  request that was over before it was drawn (Messages, a visit opened again) has
  none. Never "step 3 of 4": a build lists its own steps with ticks. The card and
  the message never say the same line twice — where the read-back is the message,
  the card has the change's name ("Send proposal") and its facts. A plain answer
  that looked nothing up has no card.
  The mini cards: two to a row, square, a white sheet in a 1.5px ink frame on the
  app's radius; a 12px caps kind with its icon ("PROPOSAL", "CLIENT", "VISIT"…) and
  the stamp of where it stands on the right (Opened, Signed, Overdue — the state
  colours); the name, 16px 800, two lines at most; one soft line under it (the
  client, the address); at the foot the price, 21px 900 in tabular figures (with
  what it is when it is not the price: "profit", "owed"), and a 13px last line (a
  day, a phone number). Money is one card across the row with its figures side by
  side (Collected · Expenses · Profit · Margin). The WHOLE card is the way to its
  record's page (in a new tab, or in the page beside the panel); it lifts on the
  4px ink offset under a pointer. A change shows only the records it is about (the
  proposal it sends, its client — a proposal it just built, from the build's own
  words); an answer at most six: a list's rows all stay, a search's hits only
  the ones the answer names — by name, by price, or by two of their own words
  (all when it names none), and ONE when one was asked for ("show me the last
  accepted proposal" — `asksForOne`; owner, 2026-12-10). Never a line of "Open
  proposal ↗" links and never suggested next requests ("Send it", "Did they open
  it?") under an answer. A change waits under its message with Do it · Change ·
  Cancel (and four boxes for the PIN when it is money); a request that got no
  answer offers Try again — a way back, not a next request. A YES OR A NO IS A
  MESSAGE OF ITS OWN (owner, 2026-12-09: "buttons like push or do it are supposed
  to create new message instead of working with existing card from the top
  messages, to make it easier for person to navigate what's happening"): Do it or
  Cancel — tapped or said — goes in at the bottom as their message ("Do it"),
  with the card of the change working under it and then what it did ("Sent … to
  …") and its cards; the read-back above settles where it is, its words kept, its
  buttons and card gone (lib/assistant/board `split` — the desk's conversation
  only; the board keeps its cards in place). A PIN that did not match brings the
  buttons back under the newest message. Change puts the caret in the field
  ("What should change?").
  Reading sizes: 16px for every message, card title and fact, 14px the smallest
  line, 12px only inside a stamp and a mini card's kind. Colour is state and
  nothing else: the accent for the button, Do it, working, and the Operator's own
  words; amber for what needs an OK; green for done; rose for the listening
  field and for what didn't go — never for their own messages, which are white.
  Everything else is ink on paper. Things come in over
  200–260ms (a card that is over folds away over 320ms) and all of it stops under
  Reduce Motion, the panel's slide too. No pause button anywhere: a request
  cannot be paused, so none pretends to — one still waiting its turn can be taken
  out of the line. The menu is the in-house bottom sheet; typing is the field.
  A phone-sized column at any width: from 560px a 440px column in a 2px ink frame
  (and full-bleed when it is opened by name on something narrower:
  `/operator?look=talk`).
  EVERY colour, radius and shadow is an `--opx-*` token set from the app's own
  tokens in the stylesheet's first rule, and no rule after it names a literal
  (qa/tests/logic/assistant-board.check.ts holds that). A platform admin's while it
  is tested (CLAUDE.md).
  ON A LAPTOP IT STANDS AGAINST THE RIGHT EDGE (owner, 2026-12-08: "the way I want
  the AI operator appear on laptop is slide out like the AI helper, but on mobile
  it will be screen appearing on the website"; 2026-12-09: "AI operator is not
  supposed to squish the job flex" and "move the ai operator on the right side and
  it will be connected fully to the sides of the tab"): the sidebar's AI Operator
  row and the corner plate open this same conversation as a sheet against the
  window's right edge, top to bottom — 380px wide, flush to the top, right and
  bottom, square, one thin 1px ink edge on its open side and no shadow (owner,
  2026-12-10: "the dark line separation to be less thick"), in from the right over
  260ms (none under Reduce Motion). Its head is the dashboard top bar's own height
  (`--topbar-h`, 62px) with the same 2px ink line under it, so the two lines run on
  as one (owner, 2026-12-10: "inline with the nav bar of JobFlex"). It stands OVER
  the page: the page under it does NOT move or narrow (it marks
  `html[data-operator-open]`, which pads nothing — never `data-assistant-open`,
  which is the old panel's and pushes the page); the page under it is a little
  darker and out of focus (`--opx-scrim`, ink at 26%, a 3px blur, fading in with
  the panel — owner, 2026-12-10: "the background to become a bit darker and
  blurry"), and a click on it closes the panel; the corner's Operator plate steps out and the Help corner
  stands left of it while it is up. It shares the right edge with SmartHelp: either
  opening closes the other. Inside, the column fills the sheet unframed; the head
  is "AI OPERATOR", Messages, the voice switch, the menu square, and ✕ to close
  (Esc closes it too, after an open sheet; in the field with words, Esc clears
  them first). Each opening shows the conversation open now. A page it offers opens in the
  page beside it, and the panel stays; Settings in its menu the same. A question
  handed to it (a project card's ask chip) waits in the field with the caret, for
  them to send. No new tab. A phone keeps the full screen: the board at
  `/operator`, in the same tab.
- The Operator on a phone: THE BOARD (owner, 2026-12-07, with his own design
  "Your business, in motion." — "here is the design how it's supposed to look
  like. Only for the mobile version, and this is the design that will go later
  into the App Store. And this is multifunction at the same time … make sure it
  works super fast. And wow effect." — THE SECOND WRITTEN EXCEPTION to the paper;
  [operator-board.css](src/components/v3/operator-app/operator-board.css),
  [operator-board.tsx](src/components/v3/operator-app/operator-board.tsx)). Of
  his two designs of that day he chose "best of both": the purple task board as
  the screen, with the dark-blue one's review sheet and swipe between pages. It
  REPLACES the conversation on a phone only — the counts, the headline and the
  things to say that he took off the desk's screen on 2026-12-06 are his own
  design here; do not carry them back to the desk, and do not strip them here.
  NIGHT, NOT PAPER: a near-black violet ground (`--opb-night`), an aurora of
  three soft lights and one ribbon that drift slowly, glass cards. COLOUR IS A
  REQUEST'S STATE and nothing else: running = violet into magenta (a schedule or
  a crew: cyan into blue), complete = emerald, needs him = amber into coral,
  didn't go = rose, next in line = slate. The brand mark and the words in italics
  ("in motion.") carry the cyan → blue → magenta sweep.
  THE SCREEN, top to bottom: the head (mark, "JOBFLEX / AI OPERATOR", a pill with
  a light — Ready, n working, Listening, Speaking — and the round My business
  button, its words only from 440px); the page; the microphone's dock; four tabs
  in one glass bar (Voice · Tasks · Results · Activity), the page in view a filled
  violet pill, a small amber count on Tasks when something waits for him. It
  opens on TASKS: "Your business, *in motion.*" (800, about 30px), the count line
  in a pill ("2 running · 2 complete · 1 needs you" — each number in its state's
  colour, "All quiet. Ask for anything." when there is nothing), then the cards:
  what needs him first, then what didn't go, running, next in line, complete.
  A CARD: a 46px tile in its state's gradient with the icon of its kind (a paper
  plane for anything waiting to go out), the request's own words as the title
  (16px 700, two lines at most), one line under it — what it is checking while it
  runs, what came back when it is complete, what is about to happen when it needs
  him — and a foot: the state at the left ("Completed", "Needs approval", "Didn't
  go"), ONE pill at the right (Open proposal / View schedule / View result;
  Review & confirm in coral; Try again). The pill goes under the state, never
  over it, where the two do not fit. A running card has a bar instead of a foot:
  A REAL PERCENTAGE ONLY FOR WORK THAT COUNTS ITS STEPS (a build: "62% Calculating
  materials"); anything else is a light that runs along the bar — never a made-up
  number. NO PAUSE BUTTON (his picture had one; a request cannot be paused): the
  small control at a running card's right is "…" and opens its details; one
  waiting its turn has "×" and can be taken out of the line. A sweep of light
  crosses a card once when it arrives and each time its state changes.
  THE DOCK: one 84px glowing orb — "Tap to speak" (800, 20px), "Add another task
  anytime" under it — with nine sound bars each side that breathe at rest, move
  while it listens (faster once a voice is heard) and turn magenta while it
  speaks; a tap listens until the voice stops ("Listening… · Tap again to send"),
  a hold listens for as long as it is held ("Let go to send", slide off to
  cancel). The keyboard button at its right types a request; while it listens
  that button is Cancel. What it hears is written under the orb.
  SHEETS rise from the foot over a blurred, darkened screen (28px top corners, a
  grab line): a card's whole answer with what was checked and what to open; the
  REVIEW sheet — the change in full, its facts as a ruled list, a wide gradient
  Confirm, Change and Later side by side, "Don't do it" as a quiet rose line, the
  PIN as four boxes when it is money, and "Nothing happens until you confirm. It
  waits here until 1:14 PM."; type a request; My business. A card that lands out
  of sight is said on a toast under the head.
  The pages follow the finger and settle on one (never between two); Voice is the
  last thing asked and what came back, and what to try saying; Results is every
  answer by day; Activity is the line of every change it made or offered.
  Reading sizes: 16px a title and an answer, 13–15px a line, 12–13px only a
  label; every control a finger taps is 44px at least. FAST ON A PHONE: what
  moves is a transform or an opacity; the sky is plain gradients; glass that
  blurs what is behind it is kept to the dock, the tabs and the sheets — never
  the cards, which scroll. Everything stops under Reduce Motion. From 560px the
  same screen is a 430px column with 36px corners in the middle of the night.
  EVERY colour is an `--opb-*` token of the stylesheet's first rule, every rule
  starts with `.jf-opb`, and no rule after the first names a literal
  (qa/tests/logic/assistant-many.check.ts holds that). A platform admin's while
  it is tested (CLAUDE.md).
- The AI Operator on a phone, Rev 2 (owner, 2026-11-05 — THE ONE WRITTEN
  EXCEPTION to the handheld's light paper;
  [operator.css](src/components/v3/assistant/operator.css)). While the Operator
  has the sheet — the page `/mobile-assistant-v1`, or the overlay the dial button
  opens on any phone page — it is a blueprint: white lines on blueprint blue
  (#0b2b5c, the head and foot #071c40), the drafting grid in faint white at 24px,
  Inter and JetBrains Mono as everywhere. The paper comes back when it closes.
  Red is the person (the REC stamp, the rule beside their words as they speak,
  the dial while it listens); white is the Operator's work; yellow is "needs
  you"; green is done. The dial is the one round thing: a canvas ring of 56 bars
  around a 64px button — lively red while it is held, lively mint while it
  listens live (2026-11-06: hold to talk, let go to send; a tap turns live on, a
  conversation that listens again after every reply until a tap, "stop" or
  End), a white sweep while it works, a yellow pulse while it waits, green when
  a build lands, a faint breath at rest — with 44px square hints either side
  (Type / Live; Cancel / Send while held; End / Live while live; Change / Send
  while it waits). A card: a 10.5px caps label,
  the square stamp, the facts as a ruled two-column sheet (58px mono keys), the
  build's trace as four mono steps with a 3px top rule (green done, white now),
  the deck's own plan drawn on in the Deck Studio's build order (0.6px white
  lines, a 7% white fill), the price in 30px 900, Do it (white, blueprint type)
  / Cancel / the PIN box. The dial button on every phone page is the paper's own
  54px blue square with a 4px ink shadow at 16px from the right, 84px up (clear
  of a tab bar); held, it turns rose and sinks 2px. Nothing else on the phone is
  dark. A fence built from an address (2026-11-05) draws its lot on the card
  the same way: the lot lines dashed in muted white, the house a 12% white
  block, the fence the 2px white line, each gate a 4px yellow dash, north up.
  A roof built from an address (2026-11-05) shows the aerial photo instead —
  the satellite centred on the measurement's pin, saturation eased to 85% on the
  blueprint, the pin a 12px red dot ringed in white — never a drawn outline (the
  owner's rule); HVAC and lawn cards carry their facts and the words only.
- SmartBook (owner, 2026-10-31;
  [smartbook](src/components/v3/smartbook/smartbook.module.css)). One framed
  card treatment for Settings → SmartBook and the calendar's "SmartBook
  requests": a white sheet (`--sheet` where a mobile scope defines it, never
  the recessed `--paper-deep`) in a 2px ink frame, a `--paper` head with a
  blue Lucide icon, an 18px 900 caps title (16px on a phone) and a square
  status stamp — On emerald, Off muted, "N waiting" amber, "All answered"
  emerald. Sections are 1px ink rules with 14px 850 caps headings. Choices are
  ink-framed rows of 52px with a square ink checkbox; the picked row takes
  `--accent-soft` (a picked radio also an accent frame). The on switch is a
  square red/green toggle on a 44px row. The first text's preview is
  a flat `--paper` bubble in a 1.5px ink frame; text to copy sits in a 2px ink
  box with a caps Copy cell on its right (under it on a phone). Warnings are
  amber with a 4px left bar. A request shows the customer's name in 16px 850,
  their own words in italics behind a 3px rule, a square emerald (free) or
  amber (busy) mark before what the calendar holds then, "Yes — book it" in
  blue, "No — offer other times" and "Suggest another time" in white; the
  answer is an emerald line. On the lead page the
  card is the page's own frame: a 12px caps "SmartBook" label, the status
  stamp, the numbered times, and the conversation as square bubbles — theirs
  white in ink, SmartBook's `--accent-soft` in accent, notes centred and
  muted. The leads list's "SmartBook · Needs you" line copies the source line
  under it. Phone: one column, every button full width and 44px, the request
  form stacked, nothing wider than the screen. The customer's own page
  (`/b/<token>`) is the online booking page's sheet (`book-public.css`).
- Roof estimator buildings (owner, 2026-10-26, ticket 8KETUL). Before the
  order the intake map's pin can be dragged (or the map tapped) onto the
  building to measure, with "Measure the building under the pin" in 15px 800
  ink under the map; an address typed without picking a suggestion gets its
  pin from the geocoder and the line "Pick the address from the list so we
  measure the right building." In the report only the buildings in the
  estimate carry a number: the main one is always "Main · Building 1 of N",
  the ticked ones stand under it in turn ("In the
  estimate"), the unticked rows follow with no number. Every other row has a quiet "Make main" button (white, 1.5px ink
  frame, 13px 700, 44px on a phone). The report map outlines every building —
  the main one in blueprint, a ticked one in its colour with its number on a
  flat disc, the rest a thin white line — and a click on an outline selects
  its row. This replaces the 2026-10-10 "pins, no outlines" rule for the
  report map only; the client's picture keeps one pin and no outline.
- Use existing Lucide icons at consistent sizes; decorative icons are hidden
  from assistive technology, icon-only controls have accessible names.
- Preserve all existing actions, validation, units, permissions and data
  states during a redesign. Do not fabricate metrics, statuses or success.
- Reuse the live shared sidebar, navigation map and responsive shell.
  Sidebar subpage toggles are separate buttons with hover and expanded state;
  nested links retain consistent type and a clear indentation guide.
- Project workspaces (owner, 2026-11-09: "it should look like a different
  platform specially made for it"): Projects opens on three cards — New Home
  Builder, Remodeler, Job Projects — and each workspace, and every project in
  it, wears its own colour as `--space` (lib/projectSpaces): teal `#0e6b67`,
  violet `#5a3fa8`, the blueprint blue `#1854a0`, with an 8% wash of each for
  bands — the globals.css tokens `--space-build`, `--space-remodel`,
  `--space-jobs` and their `-wash` (since 2026-11-14; SPACES reads them by
  `var()`). Approved additions to the palette for this use, and for the Deck
  Studio's stage cards (below): they mark which
  workspace a surface belongs to and never mean good or bad — the status
  colours (success, warning, danger) keep those meanings. A workspace's card
  and header carry a line drawing in ink with its colour where the eye should
  land (`SpaceArt`: a house frame on its lot, a kitchen, a deck and its
  stairs); its offset shadow is in its colour.
- The desk's project page in sections, with a control panel (owner,
  2026-11-18 — "one long page … let's organize it with a name over each
  section", then "a control panel where you see everything that's going on
  … and it would get you where something needs changing";
  [project-sections.module.css](src/components/v3/project-detail-blueprint/project-sections.module.css)).
  Under the page's head a bar of tabs in a 2px ink frame — Control panel
  (a four-square glyph), Stages, Schedule, Client, On site, Buying & subs,
  Money — sticks under the top bar; 12px/800 caps, 48px tall, the open one
  ink with a 4px rule in the workspace colour under it, each with a round
  count of the "Do now" rows waiting there (rose when one of them is red,
  amber otherwise). Short of room the tabs wrap onto a second row; the
  ink between them is the bar's own ground through 1.5px gaps. One section
  shows at a time, under its name (26px/900 caps) and one muted line on
  what is in it. The Control panel opens first: the project's verdict in
  the Overview's own word and colour (22px/900, then the line in 17px/800),
  then a tile for every other section in a 3-across grid (2 under 820px of
  room, 1 under 480px — container queries, so a side panel narrows it too):
  white, 2px ink, a 7px left rule and an outlined mono state that say how
  the part stands (rose / amber filled: "2 need you"; the workspace colour:
  under way; emerald: done; hairline grey: nothing yet), the one line in
  16px/800, an 8px bar where there is a share, the first thing to do in its
  tone, two muted lines, and "Open <part> →" at the foot; the whole tile is
  the button, lifting 2px with the 4px ink shadow on hover. The Overview
  card follows the tiles. The donor's four-number strip is gone.
- The working panel on the right (owner, 2026-11-18 — "instead of popping
  up on the middle of the screen and covering everything, let's just slide
  the right side … and you can close or open"; BlueprintSheet side mode,
  [blueprint-sheet.css](src/components/ui/blueprint-sheet.css)). On the
  desk's project page every sheet, and the two house dialogs, open as a
  panel on the window's right edge: under the top bar, as tall as the
  window, a 2px ink rule on its left and no dimmed ground. It is drawn 10%
  bigger than a centred sheet (owner, 2026-11-19: "make bigger font on that
  sidebar … barely you can read. Like 10%"; zoom 1.1 on the box and the
  tab — it sits outside the shell's FLUID SCALE, so at 1:1 it read ~16%
  smaller than the page), and 10% wider where the window has room: the
  sheet's own width × 1.1, held to 704px and to 37% of the window, never
  under 640px. Where the window keeps 700px for the page beside it the
  app's layout narrows by the panel's width, the page's side margins
  tighten to 44px, and the top bar's search yields (its words end in "…")
  so New Estimate and the bell stay in sight; nothing is covered.
  Narrower, the panel lies over the right of the page with a soft shadow.
  It slides in from the right in 260ms. Its head carries "» Hide" (mono
  caps, a hairline frame) beside ✕: Hide tucks it into a tab on the right
  edge — the title running down it in 11px/900 caps (× 1.1), a 2px ink
  frame open to the edge, a 3px ink shadow — with everything typed in it
  kept; the tab opens it again; ✕ or Escape closes it. The corner help
  button steps aside while a panel is shown. A phone keeps the bottom
  sheet.
- The project Overview card (`project-overview-card.tsx`) leads every
  project page on the phone, and follows the control panel's tiles on the
  desk: a status band with a 10px left rule in the
  status colour (8px on a phone), the ask bar, a road of numbered 34px discs
  joined by a 4px track (done filled in the workspace colour, the current one
  ringed with "here", a late one filled red with "late"), then Do now and
  Coming up side by side, People and Money side by side (one column at
  ≤768px), and What happened last folded. Do now rows have a 5px left rule in
  red or amber, one primary button in the workspace colour, an optional
  secondary in ink, and a quiet "Not now". A one-tap write (a stage done, an
  inspection's result) asks "Sure? …" on the same button before it runs.
  Under the status line, one sentence in 15px body weight (`.summary`, at
  most 78ch): the day's AI sentence, kept only when every number in it is one
  of the project's, else the rules' own — never a badge, an icon or "AI".
- The lawn estimator's map tools (owner, 2026-11-16 — "draw it like a pencil
  … double-click it and lock it"; redone the same day — "click that spot and
  run with the fingers … double-click, it stops and disconnects";
  [lawn.module.css](src/components/v3/lawn-estimator/lawn.module.css)). The
  tools sit ON the map, not in a row above it: a 148px white plate on its top
  left in a 2px ink frame on a hard `3px 3px 0 var(--ink)` shadow — Move (a
  hand), Grass, Bark & beds, Not mowed (a pencil with the area's colour as a
  9px ink-framed square), a 2px ink rule, Undo, Full screen — 44px rows split
  by `--hair-soft`, the tool in hand filled ink with white type. The tally is
  the same plate on the top right: each kind a 10px framed square, its word
  and its square feet in 900 (bark adds the mulch's cubic yards, muted).
  Drawing: a click starts the line exactly there, the line then follows the
  pointer (no button held) in the area's colour over a 6px dark casing with a
  dot at its end, the way back to the start a white dash, the start a white
  dot that grows when the pointer comes back near it; a double-click (or
  coming back to the start) closes and locks it. While drawing, a bar on the
  map's foot in the same frame: the kind, its square feet, "Double-click to
  finish · Esc cancels" muted, Cancel — one line; nothing there to travel to.
  A grass area that takes in the house, the drive or a pool gets them as
  "not mowed" areas (dark, dashed white) read from the USDA photo. Above the
  map only the sentence of what to do, the Satellite / USDA plate and More
  (Outline a piece, Suggest from the photo, Redraw the lot line, Clear every
  area — a white square menu in ink). Under the map, the Areas card: a 44px
  row per area (colour square, name over its kind, square feet in 900, a
  lock); the picked row ringed in ink with a 3px blue inside edge opens
  rename, the kind plate, Reshape with the pencil and Delete. At ≤700px the
  plate lies across the map's top and the tally sits at its foot. Positions
  are divided by the shell's CSS zoom (window width / 1728) before they
  reach the map, and on Google's map they go through its overlay pane's
  measured place — never Google's "container" pixels, which are off under
  that zoom (a locked area landed up and to the left of the line).
- The lawn estimator in colour (owner, 2026-11-17 — "lots of black and white …
  add some design, some interactivity … show the important buttons, not hide
  them in the scroll … as simple as possible, they don't want to think";
  [lawn.module.css](src/components/v3/lawn-estimator/lawn.module.css)). Still
  the Blueprint sheet — ink frames, 2px corners, hard shadows, no gradients —
  with the yard's own colours filled in solid, set on `.studio`: `--lawn`
  green (grass, money coming in, the primary action on paper), `--bark`
  amber (a one-time job), `--sun` yellow (the step in hand, waiting for a
  yes), `--clearc` red (ground to clear, money owed late), `--lime` on ink
  (the bar that sends). Top to bottom: **tabs** in one ink frame on a hard
  shadow — a green brand block, New estimate · My clients (a lime count of
  clients on a running plan) · Schedule, the tab in hand filled ink, and an
  EN / ES plate at the right (every word of these screens in both languages,
  [words.ts](src/components/v3/lawn-estimator/words.ts); what the client
  reads stays English). The **start** is one green block: the address in a
  56px field with a 56px yellow Measure button, and the four steps numbered
  in yellow squares. On the yard, a **four-step strip** (Draw · Pick the job
  · Check the price · Send): done steps green with a check, the step in hand
  yellow. **What is the job?** is two cards side by side, both always
  showing their price — One-time job (amber 8px top, the total) and Regular
  service (green 8px top, a month and a visit); the picked one fills with
  its soft colour on a hard shadow of its colour with an ink check square.
  Neither is picked on a new estimate: the panel and the bar say "Pick the
  job". **Services** are rows in a 1.5px ink frame: a 24px square tick
  (green when on), a 34px colour tile with the service's icon, its name over
  one plain line, and the price as `− [ $45 ] +` (the box takes a typed
  price; the steps are $5 / $25 / $50); a row that is off is dimmed with a
  hair frame. Under a row that is on: a blue "Your price" stamp with "Back to
  $45", and the market as a stamp — green in range, amber below or above.
  Ground to clear gets a red-soft box: three choices of what stands on it
  (the picked one filled red) and a Haul it away tick. The **sum** is a
  framed block in the job's soft colour with the figure at 30px/900.
  **The bar that sends** is `position: sticky; bottom: 0` at the foot of the
  page, ink with white type: the job and its figure in lime (26px/900), the
  client box (its list opens upward), then Save and "Make it, don't send" as
  white-framed ghosts and Send as a 48px lime button. Send asks in the bar
  itself ("Send $245 to Maria Lopez?" — Not now / Yes, send it) and answers
  there in a lime-framed line with the link to open what was made — never a
  browser dialog. Numbers that change run to their new value in a third of a
  second (at once under reduced motion). What just happened on the map (an
  area locked, an edge redrawn) is said ON the map, a soft-green framed note
  between the tools and the tally that the pencil draws through and that
  leaves by itself — never above the map, where a longer sentence would push
  the photo down under the pencil. **My clients**: four tiles (Active &
  paying — green, with what comes in every month; Waiting for a yes — yellow
  when there are any; Owe you — red when someone is late, late money only;
  One-time jobs) that filter the list; each client a white row with an 8px
  left rule and one stamp in the state's colour — ACTIVE · PAYING (green),
  ACTIVE · LATE (red), WAITING FOR A YES (yellow), NOT SENT YET (white),
  STOPPED (grey) — the money a month at 18px/900, then only the buttons that
  state needs; a button that changes something asks "Sure? …" on itself.
  **Schedule**: the week's days as cards, today on a green hard shadow with a
  TODAY stamp, stops numbered in green squares.
- The lawn schedule made plain, My clients with everyone, the quick estimate
  (owner, 2026-11-17 — "how is this work? The scheduling. Make it more
  understandable, especially for Mexican … make smart scheduling"; "it says 0
  when I have clients"; "if the person knows exactly … just add like a manual
  simple estimate"). **Schedule**: under the title a soft-green framed card
  "How the schedule works" — three white ink-framed lines, each with a yellow
  numbered square; what a button did is said in one solid green bar (red when
  it failed), never a browser alert. "Not on the schedule yet" lists who
  waits, each a soft-yellow row with a 6px yellow left rule and the ONE button
  that puts them there: a plan waiting for a yes → green "They said yes — put
  on the schedule" (asks Sure? on itself); a one-time job → a day picker and
  green "Put on that day". The week's line carries its sum in lime on ink
  ("This week: 3 stops · 2h15 of work · 0h20 driving"). Each stop: a numbered
  square (green for a plan's visit, bark for a one-time job), the client in
  900, one muted line (time · what · minutes · drive), then Map, green Done
  (asks Sure?) and a "Move to…" picker of the week's other days. "Coming up"
  lists the next visits after the week, so an empty week is never a blank
  page; with nobody at all, a white card on a green hard shadow says how to
  get the first client on. A client who says yes is given their mowing day by
  the server (the day of the clients nearest them, when it has room; else
  the lightest) and the bar says which day and why. **My clients** lists every
  client of the company: those on a lawn plan first, then the rest stamped
  NO PLAN YET with a green "New estimate" that opens the estimator with their
  address; a search box above the list; the tab's lime count is every client.
  **Quick estimate** (no map): on the start, a soft-yellow strip "Know the
  yard already?" with a yellow button; the yard is three rows — Grass to mow,
  Bark & beds, Ground to clear — each a colour square and name, a row of
  size chips (name over its square feet, the picked one filled green) and a
  44px box for the exact number; the address is optional, with the address
  finder's suggestions (the same finder sits under the start's address box,
  where picking a suggestion measures it at once).
- The ground to clear, read (owner, 2026-11-17 — "understand how heavy is it
  forested, and what type of the trees, if it involves carrying, and
  approximately estimate how many trees up there … evaluate what needs to be
  done"; [lawn-clearing.tsx](src/components/v3/lawn-estimator/lawn-clearing.tsx)).
  Inside the red-soft "What is on the ground?" box: a white ink-framed card on
  a red hard shadow with what the tree-height map reads — a tree icon and how
  wooded in green 900 caps ("LIGHTLY WOODED"), the share under trees as a lime
  figure on ink, a 10px framed bar (green = under trees, bark = brush, soft
  yellow = open), then one line each in 13px/800: about how many trees and the
  tallest, needles or leaves with what usually grows there in muted type, the
  brush, the open ground. What to watch for is a solid red line with a warning
  icon: a large tree is a tree crew's; a tree within falling reach of a
  building comes down in pieces. Under the card, the level as four choices
  ("As the photo reads it" first; the picked one filled red); "Trees to take
  down" — three `− [ n ] +` counts (Small 10–25 ft, Medium 25–60 ft, Large over
  60 ft) the contractor fixes on site, with "Back to the photo's count"; two
  ticks with constant labels (Haul it away, Grind the stumps out); and "What
  needs to be done" as a numbered list in a white framed block, with the
  permit and power-line reminder muted under it. With no height map there the
  card is one muted sentence and the three plain levels stay.
- The lawn estimator's NAME is "Yard and Lawn Works" (owner, 2026-11-20 —
  "let's rename lawn estimator for Yard and Lawn Works"): in the sidebar, the
  green brand block of its tabs ("Jardín y pasto" in Spanish), the browser
  titles, SmartHelp's page list and the sentences that name it. Its address
  (`/dashboard/lawn-estimator`) and the code's own names are unchanged, and
  this document still says "the lawn estimator" for the same screens. What a
  client reads ("Lawn care", "Lawn job") names the work, not the tool, and
  stays.
- Yard and Lawn Works is ON SALE (owner, 2026-11-20 — "should be live to users
  that already using new way of sign up, add it to the pricing on landing page
  and in the subscriptions to select tools and price it $55"): a tool of the
  new plans (`lib/toolPlans/shared` TOOLS, id `lawn`, $55/mo), so it is a tile
  in the plan builder on the landing, /pricing and the sign-up, and a card on
  the Subscription page's "Add tools" like every other tool — nothing drawn
  for it alone. Its tabs no longer carry the amber "Admin preview" note. Its
  menu row is drawn only for an account that holds it (the menu shows what the
  shop has); a new-plan shop without it gets the tool's own card at its
  address ("Add it to your plan · $55/mo on your bill").
  **A Classic shop** (any plan from before the new sign-up pricing) adds it
  to the plan it has — "just add it to their subscription as a tool to add
  $55" — through the Deck Studio add-on's own card
  ([lawn-addon.tsx](src/components/v3/lawn-addon/lawn-addon.tsx), the styles
  of `deck-addon.module.css`): on the Subscription page a row "Yard and Lawn
  Works add-on" under Deck Studio's — its price or "On your plan · $55/month"
  in green on the right, one sentence, then "Add Yard and Lawn Works ·
  $55/mo" (blue) or Open / Remove. The first press only asks, in place, with
  what today's charge is in words ("the rest of this billing period,
  prorated"); the second adds it. At the tool's own address the same card
  stands in the page's middle (620px): the blue kicker "Add it to your
  plan", the name, four ticked lines, the price in a framed box, the button.
  A Classic menu shows the row whether the add-on is held or not.
- A plan that ended comes back on the new plans (owner, 2026-11-20 — "if
  they cancel their subscription and later want to get back again should use
  new subscription plan like we have now"; `lib/comeBack`). With the new
  plans on sale, a company on the Free plan — cancelled, an ended trial —
  has no Classic cards anywhere: the upgrade pages send it to its
  Subscription page, where the plan builder
  ([tools-builder.tsx](src/components/v3/tools-plan/tools-builder.tsx), the
  one the complimentary plan upgrades with) stands where the Classic cards
  were, under the heading "Pick your plan to come back" and one sentence —
  "Your Professional plan has ended — everything you made is still here. Our
  plans have changed since then: pick a size and tick the tools you use.
  Billed from today." The page head's blue button reads "Pick a plan" and
  jumps to it; the Classic add-on rows are not drawn. With no free days the
  builder never says "free trial": step 2 is "Add the tools you want" ("The
  first tool you tick is your main tool, billed with the plan from today.
  Every other tool you tick is free for 7 days, then on your bill unless you
  remove it"), the summary's box reads "Billed from today. $154 now, then each
  month." (the size and the main tool) and the button "Start Professional". A
  shop of the new plans whose plan ended gets the same builder under its own
  section, whose note now points to it ("Pick a plan below to start again")
  instead of "write to us".
- Only what they came for is billed (owner, 2026-11-21 — "only charge what
  they came for … during the paying [period] give them more days to test it,
  like 7 days, per each tool"). The builder's summary ("3 Your plan") marks
  the first tool ticked with a blue **MAIN TOOL** tag (the landing's `came`
  chip, mono capitals) when more than one is ticked; every other ticked tool
  with a price of its own reads **Free to try** on the right in the green of
  "Included" (**7 days free** with no free days), and carries a small blue
  underlined **Make main** link beside its name (12px, 24px tall; it moves
  that tool first). The total is the size and the main tool, labelled "After
  your 7 free days" ("Each month" with none), and the free-days box says only
  the plan and the main tool are billed, the other tools close by themselves,
  never billed. The bigger-size hint, when tries are ticked, reads "To keep
  all these tools, Advanced costs less: …". On the Subscription and welcome
  pages a try of the free days is a row with the amber **FREE IN YOUR TRIAL**
  tag (the try tag), "Free until Nov 26, then it closes. Never billed.", no
  Remove, and a quiet **Make it my main tool** button that asks inline first;
  its offer cards' fine print reads "Free in your trial. It closes by itself
  then and is never billed." Once paying, "Upgrade your plan" opens with the
  group **Tools you tried in your trial** (the same cards, "You tried it in
  your trial. 7 days free, then $49/mo on your bill…"), before "Works well
  with" and "More tools".
- A tool that needs the company's number (owner, 2026-11-22 — "the trial will
  start after the Twilio will get approved … and we should give him a note
  for that"). On the Subscription and welcome pages a try of Text messaging
  whose number isn't approved yet is a row with the amber **WAITING FOR YOUR
  NUMBER** tag (the try tag) and no date: "Your 7 free days start the day
  your texting number is approved. Then $29/mo on your bill. Nothing is
  billed while you wait." — with a plain **Get your number** button
  (**Register my number** when the shop already holds a number for calls,
  **See your number** once it is with Twilio) and a quiet **Remove**. Its offer
  card's button reads **Try free for 7 days** (no date to promise) and a
  second fine line says what the tool needs ("Texts go out once the carriers
  approve your number (3–5 days)…"; the AI desk's: "…one click, right after
  you start."). **Get your number now** is a card of the page's own blocks
  (the block frame, an h2, one paragraph, one button) drawn under the
  free-days note while the AI desk has no number or Text messaging no
  approved one: the desk's button is the primary **Get my number** — one
  click, the answer said under it; texting's is **Register my number**
  (a link to the Texting page's number card), and once the form is with
  Twilio the card's head is "Your number is with the carriers" and the button
  **See your number**. In the plan builder a main tool billed later reads
  **Billed later** on the right in the green of "Included", and a dashed blue
  note under the total says why ("Text messaging isn't on your first bill…").
  On the AI desk, **Get your number** is one click on every screen that
  offers it ("Getting your number…" while it works, the answer or the reason
  in the page's note style under it), with one line under the empty number
  row: "One click: JobFlex gets you a toll-free number and pays for it…".
- Gravel, pressure washing and the roof in the lawn estimator (owner,
  2026-11-20 — "if something needs to be regraveled or add gravel, like
  driveways or something else, that you can measure and this is where the
  gravel will be, and also pressure washing driveways. And pressure washing
  the roofs. And roof treatment … make it smart";
  [lawn-work-boxes.tsx](src/components/v3/lawn-estimator/lawn-work-boxes.tsx)).
  Three more pencils on the map's plate after Clearing — **Gravel** (a
  mountain), **Wash** (a shower head), **Roof** (a house), each with its
  colour square: stone grey `#94a3b8`, water blue `#38bdf8`, violet `#a78bfa`
  (tokens `--stone`, `--water`, `--roofc` with their soft fills for the
  panel). The plate stays 148px wide with 44px rows; Undo and Full screen
  now share its last row as two icon squares (each named by `aria-label`
  and `title`), so ten tools fit a 430px map. At ≤700px the plate is two
  rows of five. The map's top, right of the plate, is one flex row — the
  note of what just happened (or the offer below) and the tally — so a long
  sentence wraps beside the tally and never runs under it; the tally gains a
  line for each new kind (gravel adds its cubic yards, muted, like bark).
  **What the photo already sees** is offered, never assumed: with Gravel,
  Wash or Roof in hand and none of that kind drawn, a white ink-framed plate
  in the note's place says "The photo sees the driveway and paving — 1,240
  sq ft." with one blue 36px button, Use it, and "or draw it yourself"
  muted; taking it puts the outlines on the map, puts the pencil down and
  says how many it took. On the panel each kind that was drawn gets a box
  in its own colour (the clearing box's frame): **gravel** asks how deep in
  three choices (Top-up 2 in · Fresh layer 3 in · New drive 4 in, the picked
  one filled stone) over a white fact line on a hard stone shadow — the
  cubic yards and the tons; **the roof** shows its real size ("1,584 sq ft
  of roof (1,414 sq ft seen from above, plus the slope)"), then How steep
  (Low · Medium · Steep), How much moss (A little · A lot) and Stories (1 ·
  2 · 3). A pressure wash asks nothing. The four services lead the list in
  the order clearing, gravel, pressure washing, roof washing, roof moss
  treatment (the treatment offered, not ticked). A market stamp wraps
  inside its row when its figures are long. The quick estimate gains three
  rows under a muted "Other work" label, in the same chips.
- Drawing that works better, deleting made easy, a fresher sheet — Yard and
  Lawn Works (owner, 2026-11-20 — "make better design more modern but still
  about the same, make drawing tool work better and make better to delete
  drawings";
  [area-tools.tsx](src/components/v3/lawn-estimator/area-tools.tsx),
  [lawn.module.css](src/components/v3/lawn-estimator/lawn.module.css)).
  Still the Blueprint sheet: ink frames, 2px corners, hard shadows, no
  gradients. **The plate** is 164px wide; each pencil's icon sits on a 26px
  ink-framed tile washed with the area's own colour (the tile says the kind —
  the 9px corner square is gone), the tool in hand filled ink with its tile
  at full colour. After Roof comes **Erase** (an eraser, red `--clearc`;
  filled red in hand; key E; waiting, dimmed, until there is an area): a tap
  on an area deletes it and the eraser stays in hand. The map's floor is
  500px so the plate's ten rows fit; at ≤700px the plate is two rows of six.
  **A label on the map** is a white plate in a 1.5px ink frame with the
  area's colour as a 6px left edge and a 2px hard shadow — not a pill; the
  picked area's label is filled ink. **The picked area's bar** stands at its
  top on the map (`.selBar`: white, 2px ink frame, 3px ink shadow): a colour
  square, its name in 900 and its square feet muted, then two 40px buttons
  split by ink rules — Fix the edge (a pencil), Delete (a bin, red, filled
  red on hover); 44px on a phone, the square feet dropped. The picked area
  is **dragged** to move it: carried, it shows in its colour under a white
  dashed line, and lands on release. Delete — there, on the Delete /
  Backspace key, with the eraser, or on a row — acts at once and never asks:
  **the note says what went and carries Undo** (`.mapToastAct`: the note
  turned white with a 34px ink button, an undo arrow and "UNDO"). **The
  pencil's bar** shows whenever an area pencil is in hand and carries how it
  draws as a two-part ink plate (`.drawHow`): Free hand (a wavy line) ·
  Straight sides (a four-cornered outline), the picked one filled ink; with
  Straight sides the line stretches from the last corner to the pointer,
  each corner set is a 7px white square, and the bar says "Click each corner
  · double-click to finish". **The Areas list**: each row has the area's
  colour as a 6px left edge (no square), its name in 800 over its kind, its
  square feet in 900, then two 46px icon buttons split by hairlines — a
  pencil (fix its edge) and a bin (delete, red, filled red on hover) — always
  in reach, never behind a tap; hovering frames the row in ink, the picked
  row stands on a 3px hard shadow of its own colour. **The offer** where the
  driveway is told from the rest of the paving: "The photo sees the driveway
  — 956 sq ft — and 350 sq ft of patio and walks." with Use both (blue) and
  Driveway only (white, ink frame). **On ground drawn to clear** every tree
  the photo found is a pale red ring with a dot where it stands (9px for
  over 60 ft, 7px from 25 ft, 5px under), the same trees the price card
  counts.
- Wood Studio (owner, 2026-11-20 — "one more tool … go deep and let's build it
  for admin only to test"; [wood-studio](src/components/v3/wood-studio/wood-studio.tsx),
  [styles](src/components/v3/wood-studio/wood-studio.module.css)). Redrawn
  2026-11-25 from the owner's own design file ("don't change any logic … just
  the way it looks. So make it like this"): the arrangement is the design's, the
  type and colours stay the shell's (Inter and the tokens — the design's narrow
  headings are Inter 900). One page, one layout tree. The head: a walnut
  `--tool-wood` caps line "Wood Studio", the piece's name in 30–46px 900 (as
  typed, not caps) with a pencil while it is not saved yet, then one grey line
  "Table / Black walnut / ● Unsaved design" (the dot amber, emerald once saved)
  and the "Admin test" stamp; on the right Projects, New design…, and the blue
  Save design, each with its sign. Under it the seven sections as one bar in a
  1px ink frame (Design · Cut list & drawings · Build plan · Profit · My
  woodshop · Wood inventory · Wood library), each with a sign, the open one in
  ink with white letters over a 3px `--accent-bright` line; a framed count
  beside Build plan (blocked / to confirm) and Profit (the margin). Panels are
  white in a 1px ink frame with a ruled head (17px 900 caps); buttons are quiet
  white 1px-ink plates in 13px 650, one blue per group; a choice of a few is a
  grey track whose chosen key is white in an ink ring; a section's own views
  are underlined words (My woodshop: Equipment · Team · Overhead & prices;
  Wood inventory: On hand · To buy). Design: on the left the brief (a walnut
  bar on its top edge, an "AI" bug, the words box, Say it / Add a photo, the
  blue Design it on the right, two examples and "Try an example 6") over one
  "Design properties" panel of four parts that open and close — Dimensions and
  Material & finish open, Shape & construction and Pricing closed, each closed
  part saying what is in it on its bar; on the right, sticky, the "Model view"
  panel (the blue "Show me how to build it" in its head, + Add at the picture's
  lower left, an icon bar at its lower right for undo, redo, reset view and
  save picture, and under the picture the switches Handles / Pull apart / Photo
  mode in blue words) and "Project overview": four tiles (cut list, rough
  lumber, labor · elapsed, estimated cost) and one line saying whether the shop
  can build it, amber when not, with "Review plan". Build plan: "How to build
  it" with the count of operations and stages and "Back to design"; every
  operation numbered in a list on the left (the open one on `--accent-soft`
  behind a blue edge, a rose "Tool" where the shop lacks one), the open one in
  a panel on the right — its number, phase and minutes, its name, the picture,
  "Stage 1 of 3", the stages as buttons (the one on screen in ink), Back / Play
  the whole build / Replay this step / Next step, then the words (in your shop,
  why, pro tip, don't) and a foot with the progress and "I did this step". Cut
  list and Profit are two columns, the table on the left and the figures on the
  right as ruled name–figure lines. Under 960px everything is one column (the
  brief, the model and its numbers, then the properties; the picture above the
  list of operations); at <=768px every control is 44px. The 3D's ground is a
  warm light grey studio sweep; the wood is painted grain under physically
  based light, never a photograph, and the page says real wood will differ.
- A lawn proposal opened again in the estimator (owner, 2026-11-17 — "when the
  proposal is already converted … give me the option to edit, to come back
  with the map"). Under the tabs, one soft-yellow bar with an 8px yellow left
  rule: "Editing PRO-XXXX — title (status)." in 900, then what Update will do
  and a blue "Open it →"; soft red with a red rule when the proposal is signed
  or paid, saying its price stays and what is made here is a new estimate.
  The bar's white-framed button reads "Update PRO-XXXX" while the estimate is
  an open proposal, "Make it, don't send" otherwise. The proposal builder's
  Line items card carries the same primary "Edit on the map" row the roof and
  the deck have; My clients' estimate rows end in a small "Edit on the map".

- A job that draws for minutes (the roof diagram card, owner 2026-11-17 —
  "you say waiting for the diagram, preparing the diagram";
  [roof-lab.module.css](src/components/v3/admin-roof-lab/roof-lab.module.css)
  `.diagWait`). The page's own figures never wait for it: the job gets its own
  card, and while it runs the card opens with a box in a 1.5px dashed
  `--blueprint` line on `--chart-fill` — a mono caption "Preparing the
  diagram" with the clock (m:ss, tabular) on its right, the step in 16px 700
  ink ("Zooming in, part by part — 3 of 6…"), an 8px bar in a 1.5px ink frame
  filled `--blueprint` that only moves forward, and one muted sentence saying
  how long it takes and that the page may be left. Under it the thing being
  worked on, dimmed to 55%. Done, the box goes and the result takes its
  place with one mono line of what was made and when; failed, the reason in
  `--danger` and a "Try again" button. Nothing is started twice: a result on
  file is shown at once. Where the house has more than one roof level
  (owner, 2026-11-17: "make sure lower roof identified") each roof carries a
  flat tag on the photo, at a place inside it — mono caps 10px, a 1px frame,
  "LOWER" white on ink, "UPPER" ink on white (they sit on a photograph, like
  the lines' colours, so they do not follow the theme; `.roofTag`) — and the
  roofs are listed by name under the legend. A house with one level gets no
  tags. On a picture under 460px wide the tags are 9px, and two that would
  cover each other are moved apart the short way.

- The Building plans card and "Ask the plan" (owner, 2026-11-18 — "add option
  to upload the building plan … for sending to contractors the plan and also
  … to extract from that plan what they needed … quantity, sizing";
  [project-plans-card.tsx](src/components/v3/project-links/project-plans-card.tsx),
  [plan-ask-sheet.tsx](src/components/v3/project-links/plan-ask-sheet.tsx),
  [project-plans.module.css](src/components/v3/project-links/project-plans.module.css)).
  A hub card like its neighbours: the head with one primary "Upload a plan";
  with no plan, a dashed-ink drop box on `--paper` with a small framed "PDF"
  page and one sentence (dragging a file over the card turns the box solid
  blue with the 3px hard shadow). Each plan is a row in one ink frame: a
  framed page tile with its kind ("PDF"), the name in 14px 800 (pressing it
  opens the viewer), a mono line of size · date · who, the mono "office only /
  client sees it" tag as the switch at the right with ×, and under it the
  actions — "Ask the plan" primary, then Open, Send to subs, Download as small
  buttons. An upload on its way is a row with the name, the percent in mono
  and an 8px framed bar; a refused file is the same row with the reason in
  `--rose`. Removing asks in the row ("Yes, remove" / "Keep it"), never a
  browser dialog. "Ask the plan" is a BlueprintSheet (880px): the asks as
  `bps-chip`s, a two-line box for your own words beside one primary "Read the
  plan"; while it reads, a 2px-ink box with the hard shadow shows five
  numbered steps in mono (done = emerald tick, now = blue disc), the step in
  15px 800 words and a framed bar. The answer is a 2px-ink box: the question
  in 15px 900, a mono "read off sheets p.2, p.3", the answer in a sentence,
  "Check before you order" in a 1.5px `--bps-warning` frame, then the rows —
  a 20px tick, the item in 14px 800 with the size in mono, where and the spec
  muted, mono tags for the sheets and for "counted — check" (amber) / "hard to
  read — check" / "no number on the sheets" (red) — and at the right a 92px
  mono quantity input with the unit. A ticked row tints 5% blue; a ticked row
  without a number gets the red frame. The foot: "Needed for" (the stage),
  "Copy the list" ghost, "Put N on the to-buy list" primary. Lists asked
  before are one framed list of rows (the question, "3 lines · Nov 18"); the
  open one carries a 3px blue edge. In Request quotes the project's plans are
  their own field, "Building plans they get", above "Reply by" — ticked, in
  plain sight, not under More details.

- Subcontractors in three steps, and the request sheet made large (owner,
  2026-11-18 — "too many clicks and hard to understand what's going on", then,
  with a screenshot of the request sheet, "it's not really understandable, and
  it's too small. Make it clear and understandable. How everything is work";
  [project-subs-card.tsx](src/components/v3/project-links/project-subs-card.tsx),
  [project-subs-flow.module.css](src/components/v3/project-links/project-subs-flow.module.css),
  [request-sheet.tsx](src/components/v3/project-links/request-sheet.tsx),
  [request-sheet.module.css](src/components/v3/project-links/request-sheet.module.css),
  [subs-find.tsx](src/components/v3/subs-section/subs-find.tsx)). The project
  card opens with three boxes in a row (stacked on a phone): a 24px numbered
  disc, the step in 14.5px 900 ("Find subs", "Ask for a price", "Pick the
  best"), one muted line of counts in words, and ONE button (its words break
  onto a balanced second line when the box is narrow, as beside a working
  panel, rather than run out of the box). The step the
  office is at has the 2px ink frame, the 3px hard shadow, a blue disc and the
  primary button; finished steps have an emerald frame and a tick; the rest a
  1.5px hairline. A price in within two days wears a small blue "new" plate.
  Under the boxes the quotes by the work's name, the sub's name in 15px 800,
  and no raw link between the buttons (Copy link, and "Text from my phone" for
  a sub with no email). The request sheet is 780px and set in 14.5px, never
  the sheet's 12.5: it opens with HOW IT WORKS — three numbered lines on
  `--bps-paper` in a 1.5px frame ("You send.", "They answer.", "You hear.") —
  then five numbered parts as 16px 900 heads with a 26px ringed number
  ("What work is it?", "Who do you ask?", "The work they price", "When do you
  need the price?", "The message they get"), 46px-tall inputs, the subs as 15px rows with a tick and a
  mono tag saying how the request reaches each ("gets it by email" emerald,
  "no email — you text them the link" amber), date pickers for dates, and a
  footer whose primary button counts ("Send to 3 subs", or "Tick who to ask
  first" while nobody is ticked). The finder is a 1080px sheet: the trades as
  mono chips in a row ("What kind of sub?"; the pressed one inks in), results
  as ruled rows with a 20px tick, and a sticky bar once something is ticked —
  "2 picked", the names, "Ask all 2 for a quote" primary. The project's
  Subcontractors page: the tab strip is a path — the steps carry an 18px
  ringed number, the lists (My subs, Budget, History) sit apart at the right —
  and the Overview begins with five 2px-ink boxes, each a black numbered disc,
  the step, a line and its button. Rules of a module used inside a project
  page start with the class THREE times (`.tab.tab.tab`): the page's own reset
  is two classes strong and a single class loses to it.

- The smart ask in the request sheet (owner, 2026-11-19 — "if the remodeler
  or a home builder has a plan, then I click the check mark, and it sends
  with the plan … make smart messaging like pre-filled, and use the
  contractor's company who they are and what they need, the quote, and also
  text and email should have an option";
  [request-sheet.tsx](src/components/v3/project-links/request-sheet.tsx),
  [askWords.ts](src/lib/projectSubs/askWords.ts)). Part 3 is "The work they
  price" (the list on the sub's page) and under it the building plans as one
  tick, "Send the building plans with it" in 15px 900 with a mono count
  ("all 2 files"), the plans listed under it — the frame takes a 4px emerald
  inset rule while they all go; with none on the project the frame says so in
  one line and offers "Upload the plans" (primary, small), which keeps them on
  the Building plans card too. Part 5, "The message they get", carries two
  inked ticks at its head, EMAIL and TEXT (mono caps, ink fill while on). Each
  way is a `--bps-paper` frame with a mono label: the email shows the first
  ticked sub's greeting in 15px 700 ("Hello Glass Bros," — "each sub's own
  name" in mono) over the letter, a white 14-row textarea written from the
  company (who it is and where), the job (a new home or a remodel, and where),
  the trade as a person ("a roofer"), the start, the plans, the reply-by day
  and the name and phone under it; the text shows the greeting, a 3-row box
  and "+ their own link", with a mono count against the room one text leaves
  ("191 of 247", red when over). Words the person typed stay when the work or
  the day changes, and a blue underlined "Write it again" starts over. A sub
  row's mono tag says how it reaches them ("gets it by email and text", "gets
  it by email · no yes to texts yet"); a ticked sub with a mobile and no yes
  gets a dashed amber line under their row — a tick and "Mike told me it's
  OK to text them." in bold — that records the yes (the message window's
  own). With both ways unticked the footer says "Tick Email or Text". The
  message and the ways are kept with the request, so the card's Resend and
  the reminder the day before the reply-by day send the same words the same
  ways; Resend's line names the ways ("Sent to Ridge Tile again by email and
  text.") or, reaching nobody, why in the sheet's own tag words ("Nothing
  went to Pine Roofing (no email on file · this request goes by email only) —
  copy the link.").

- A sub's quote row on the Subcontractors card (owner, 2026-11-19 — "it
  looks like all black and white and doesn't look good … show what comes,
  what's not"; [project-subs-row.module.css](src/components/v3/project-links/project-subs-row.module.css),
  [trail.ts](src/lib/projectSubs/trail.ts)). A white row, 1px ink-line frame,
  its state's colour as a 5px left rule and in a round pill at the right
  (mono 10.5px 800 caps on the colour's wash, a dot before the word):
  `--accent` Not opened yet, `--amber` Opened, `--emerald` Price in /
  Awarded (the awarded row on a faint green), `--space-remodel` Revision
  asked, `--rose` Overdue, `--ink-faint` closed. Under the name (16px 800)
  and the mono trade · RFQ line: four steps — Sent · Opened · Price ·
  Awarded — as a segmented bar (6px, done = the colour, waited on = the
  colour striped on its wash, to come = ink-line, skipped = dashed), a mono
  label and a 13px caption (the time in the company's zone, "not yet · 7
  days left"; a price in is 18px 800 emerald). Then how it reached them as
  small round chips (✓ Email in green, "! Text held: no yes to texts yet" in
  amber, a failure in rose), what they sent back as a box on `--accent-soft`
  with a 3px accent rule (the words in quotes, "TEXTED BACK · Nov 19, 6:46
  AM" in mono, a Reply button outlined in accent), a one-line nudge in muted
  ink, and the buttons: light (white, 1px ink at 18%, 12.5px 700, sentence
  case), the main one filled — Resend blue on a waiting row, Award green,
  Draft the contract blue — and Decline as plain muted text, red on hover.
  The stage over its rows is its name in 15px 900 sans with the budget line
  in mono and the waiting count as an accent pill, on a 2px ink rule. Below
  520px of row (a phone, the page beside a panel) the steps go two a line and
  the pill sits under the name. What holds Award (their estimate in, no price
  yet) is a box above the buttons with a 4px left rule — blue while it is
  read, green when the AI read a total ("Use $4,850", filled emerald), amber
  when it could not ("Add their price…" filled accent), the other buttons
  white — and the Price step then waits ("estimate in, price to confirm").
  Against the stage's budget a round chip leads the chips row: emerald on
  its wash "✓ $650 under the $4,500 budget", rose "! $350 over …"; awarding
  over it opens a rose-ruled box with the sentence in bold rose and Award
  anyway (emerald) beside a quiet Cancel. Every button in a row's forms uses
  the row's own button style — `bps-btn` only works inside a sheet; on the
  card the page reset strips it to bare words.

- A sub's invoice, on the right (owner, 2026-11-20 — "I don't like this
  pop-out. Right in the middle of the screen … a sidebar on the right … only
  see the Ramp to pay the invoice … I can do that real quickly";
  [subs-pay.module.css](src/components/v3/subs-section/subs-pay.module.css)).
  The project's Subcontractors page sits in `SheetsOnTheSide`, so on a desk
  every one of its sheets is the right-hand panel of the project page (the
  page pushed left and still in use; the phone keeps full-screen sheets).
  Inside, `.pp.pp` scoped: a band with a 5px left rule in the state's colour
  on its wash (`--accent` approved, `--amber` to review, `--emerald` paid,
  `--rose` questioned, `--ink-faint` void) — the state in mono 11px 800
  caps, the money in 26px 900 sans, and four steps (Received · Approved ·
  Paid · Stage) as the quote row's segmented bars; their file as the
  estimate card's twin (1.5px ink frame, a 44×54 badge — rose for a PDF,
  accent for a picture — the name 16px 800 underlined, a black Open), its
  read in a strip under it (green, amber when the AI found no amount: the
  read's own sentence in quotes, Read it again white); To check as amber-
  ruled lines; the PAY box framed 2px ink — the sub's name in 15px 900 caps,
  what is left in 24px 900, Ramp as an accent-ruled strip on `--accent-soft`
  with a filled accent button ("Pay $7,246.83 with Ramp", a green
  "connected" tag), the ways as round chips (white, 1.5px ink at 20%; the
  picked one filled ink), the labelled fields two or three a line, Mark $X
  paid filled emerald, Pay to on a warm grey (#f7f5f0) with small Copy
  buttons, and one muted 12.5px line that the Stripe / Square / Stax
  connected for clients' payments cannot pay a sub. After the money the
  stage sits in a 4px-ruled block — accent with Close <stage> (emerald)
  when it can close, emerald "✓ Finish is closed.", amber when an inspection
  holds it — its money line under it in 13px ink-soft. The panel's own note
  says only what the blocks under it do not ("Paid $7,246.83 by Zelle …");
  the page's note keeps the whole. The Stages card adds "$753 under" (or
  rose "$350 over") to a closed stage's "budget · spent".

- Paying a sub by card through JobFlex (owner, 2026-11-20 — "keep Ramp and
  let the user just pay subs with a regular card"; lib/subPay). The PAY box's
  first strip, in the Ramp strip's grammar (4px accent rule on
  `--accent-soft`): "Pay by card" with a green mono tag ("ready" / "set up
  once"), one 13px line — what the card is charged and what the sub gets, or
  where their card deposits stand — and the buttons: "Pay $7,482.50 by card"
  filled emerald when the sub is set up; else "Email them the setup link"
  (filled accent), "Copy the link" (white) and a quiet "Check again". The
  sub's own page (/q/<token>/deposits, self-scoped `.jf-deposits`) is the
  paused-link card's frame: a round mark (green ✓ set up, amber … part way,
  rose ! off), the heading in 22px 900, two lines of 15px muted ink, a filled
  accent "Finish setting up" when Stripe still needs something, and a 12px
  footnote ("the account is held by Stripe").

- Paying on the sub's own invoice page (owner, 2026-11-20 — "an invoice …
  from QuickBooks, with the button Pay Now. Can I just put my card info and
  pay it?"; lib/subPay/payLink). The PAY box's first strip when the invoice
  carries the sub's own pay link, in the same strip grammar: "Pay on their
  invoice page" with the site as its green mono tag ("QuickBooks"), one 13px
  line (where it opens, that the card is typed there, and to check the page
  names the sub before paying), then the buttons — "Open their QuickBooks pay page ↗" filled
  emerald (a link, new tab), "Paid there — mark $X paid" filled accent, and
  quiet "I paid by bank there" and "Remove the link". A link the office
  pasted to a site JobFlex does not know turns the strip amber (4px amber
  rule, amber wash, the tag "check the address") and names the host. With no
  link, a quiet "+ Their invoice has a Pay Now button? Paste its link" opens
  one labelled field, its how-to line and Save. The list's mono line says
  "has a Pay button (QuickBooks)"; on a phone that line wraps (the row's
  phone rules carry the class three times, like the rules they answer).
  A link JobFlex found whose own words did not say "pay" (QuickBooks' "View
  invoice", an address printed on a PDF) promises nothing: the same strip,
  its line "Their invoice is online at … If it has a Pay button, you type
  your card there…", its button "Open their QuickBooks invoice page ↗", and
  the list's mono line "online at QuickBooks".

- Stages from the budget (owner, 2026-11-18 — "in the budgets I couldn't
  find the upload … if I have a budget list, it pretty much matches the
  stages … budget for foundation, it's $20,000. So this stage probably could
  have substage like a backfill";
  [stages-from-budget-sheet.tsx](src/components/v3/project-links/stages-from-budget-sheet.tsx),
  [stages-from-budget.module.css](src/components/v3/project-links/stages-from-budget.module.css)).
  The Budget card's head leads with "Upload or paste a budget" — the primary
  button until there is a budget, a plain one after — and a budget that names
  work with no stage yet gets a solid 2px strip on `--paper` under the head:
  one sentence and "Build the stages from it" primary. The empty Stages card
  opens with the same offer in a solid 2px strip above the templates. The
  sheet is 860px, 14.5px type, with the request sheet's three numbered
  "how it works" lines; a project budget that already names the work is
  offered first in a 2px box with the hard shadow ("Use this budget"). The
  stages it makes are one framed list: a 20px tick, the stage's name as an
  editable 15.5px 800 field, its figure in mono at the right, and under them
  the steps as small `--bps-paper` chips each with its ×, ending in a dashed
  "+ a step" field. A line left out sits on `--bps-paper` with its reason in
  the warning colour; a stage made of two lines says so in one muted line.
  The footer counts ("Build 7 stages"). On the Stages card each stage's meta
  line begins "budget $20,000 · spent $4,200" in the same mono as its dates.

- The Complimentary plan: its landing page, the locked-page preview and its
  card on Subscription (owner, 2026-11-19 — "a complimentary plan … only from
  the advertisement landing page … the rest keep locked with preview"; the
  same day, of the first build: "use our original landing page JobFlex
  design … it's different colors", and "a complimentary button sign up that
  visually shows sign up for a complimentary";
  [comp-landing.tsx](src/components/v3/comp-landing/comp-landing.tsx),
  [comp-offer-bar.tsx](src/components/v3/comp-landing/comp-offer-bar.tsx),
  [comp-preview.tsx](src/components/v3/upgrade-gate/comp-preview.tsx),
  [comp-plan.tsx](src/components/v3/comp-plan/comp-plan.tsx)). The landing
  page (/thanksgiving) IS the landing's design, not a key of its own: the
  `jf-lp` root, the black bar with the lockup (Sign in, and one white button
  "Get the Complimentary plan" — no Pricing link), the black hero on the
  ridge photograph in the pricing page's column, a sky eyebrow, the headline
  in white 700 with "Free for 2 years." in sky (#4a9eff), three fact tiles
  ($0 · No card · 2 minutes) in hairline frames. THE SIGN-UP SAYS WHICH ONE
  IT IS: a white plate in a 2px ink frame on a 6px BLUE hard offset, titled
  "Complimentary sign-up", wearing a green COMPLIMENTARY · $0 stamp (mono,
  2px green frame, tilted 2.5°, the Subscription page's own stamp) on its top
  edge, "No card. No plan to pick." in ink, fields 50px at 16px, the
  landing's blue primary with its ink line reading "Create my Complimentary
  account", Google under an "or" rule as "Get the Complimentary plan with
  Google" (never inside Instagram's or Facebook's browser). On a phone the
  plate follows the facts in the first screen; from 980px it sits right of
  the headline. Under the hero, white and #f6f5f1 bands in the pricing
  page's rhythm: a blue eyebrow, a 700 heading, slate copy; six numbered
  plates (2px ink frame, 5px ink offset) of what the plan holds; three blue
  numbered steps beside a sample proposal; the paid tools as padlocked rows;
  a dashed blue "back on your Complimentary plan" promise; questions as
  ruled fold-open rows. The last screen is the landing's: black, the fact in
  white, "Today, it's your turn." in sky, one blue button. The first build
  wore a brown-and-orange key of its own; the green of the stamp is now the
  page's only colour that is not the landing's. THE BAR ON THE ORDINARY
  SIGN-UP PAGE (a visitor whose browser the offer's page marked): fixed to
  the foot of the screen, black with a 2px blue top rule, the same stamp in
  light green, one sentence, and the blue button with a white line — "Create
  my Complimentary account" on the plan step, "Complimentary sign-up"
  before it — and a cross to put it away. A
  closed page's preview is the offer card, a little wider (580px): the kicker
  "COMPLIMENTARY PLAN · PREVIEW", the tool's name beside a small padlock, one
  sentence, three blue-ticked lines set left, its tutorial as a framed row
  with an orange play plate, the price line in 800, the trial promise in
  mono, and "See plans". On Subscription the plan's card carries an orange
  "COMPLIMENTARY PLAN" plate, "Free until <day>", two columns — "What you
  have" green-ticked, "What a paid plan adds" with blue plus marks — and the
  dashed promise box; under it "Choose a paid plan" and the plan builder.
- The Complimentary plan kept apart from the statistics (owner, 2026-11-19 —
  "do not count complimentary accounts into the statistic … separate
  totally"; [stats.ts](src/lib/compPlan/stats.ts)). Nothing new is drawn: each
  page that counts says, in its own quiet line, what it left out. The admin
  overview — one mono source line under "New orgs · This month": "+ 15
  Complimentary, kept apart" (the full sentence in its title). The signups
  list — a fold-open block under the list in the hidden accounts' own style
  (`.ledgerHidden`): "Complimentary plan · 15 · kept apart", the rule in one
  paragraph, then the newest forty by name, address and time; no button — a
  company leaves it by starting a paid plan. The offer's panel (Admin →
  Trials) — a fifth fact, "Its own ads" ($ · clicks · $ a claimed plan, or
  "none read yet"), and the rule in the panel's paragraph with "Kept apart:"
  and the three campaign words in bold. The investors' figures — one more
  line in "How these are figured", the same on the shared link and the PDF;
  only the admin's own page ends it with today's numbers.
- Message a person from JobFlex, and what the subs did (owner, 2026-11-18 —
  "it redirects me to the phone SMS … it should be working all from one
  place", "the finder … no emails", "in control panel show what responded,
  what sent, if somebody sent the quote, if anything was updated";
  [person-message-sheet.tsx](src/components/v3/project-links/person-message-sheet.tsx),
  [person-message.module.css](src/components/v3/project-links/person-message.module.css),
  [project-overview-card.tsx](src/components/v3/project-links/project-overview-card.tsx)).
  The Message sheet (680px, the request sheet's 14.5px fields) opens with
  two large tabs side by side — "Email" and "Text", each with the address or
  number it goes to in mono under it; the picked one inks in with a 3px blue
  hard shadow. What stands in a text's way is one box in a 1.5px warning
  frame: a sentence, then — for a sub who has not agreed — a framed tick row
  "[Name] told me it's OK to text them" and the link "text them from your
  own phone". Under it the message box with a live count for a text; the
  footer's primary button says what it does ("Send the text"). After a send,
  an emerald-edged line says where the answer will come. On the People list
  Call stays a link to the phone; Text and Email are buttons. In the finder,
  a result's email shows under its phone in mono and its tag reads "email
  found on their site" in emerald while "looking for their email…" is amber.
  The project panel's Subcontractors block is a fold like People: the head
  carries the counts in words; each line is the day in mono, the sub's name
  in 800 with the work muted, their move under it with a small blue "NEW"
  plate for what the sub did in two days and "— your move" in the panel's
  red, and Message at the right; a new line tints 6% blue. On the sub's own
  quote page "Text me about this job" is a tick under everything else, the
  number masked, the STOP words in the line.

### The CRM: one bar, one plate (2026-12-08)

Nine pages read as one place: Today, Inbox, Pipeline, Customers, Office, Win
back, Overview, Workflows and the Follow-up queue. A new CRM screen is one more
tab built from the parts below, not a page of its own style.

- **One tab bar** ([crm-nav](src/components/v3/crm-blueprint/crm-nav.tsx)) on
  all nine, desk and phone: white, ink frame, the page you are on filled ink.
  The Inbox and the Pipeline are their own routes and wear the same bar. Only
  the title stands over it on a phone, so it never moves between tabs; there it
  runs edge to edge, slides, and fades on the side that holds more. The phone
  says "Rules" and "Due" for Workflows and the Follow-up queue.
- **The plate** is the only container: white, 2px ink frame, 2px radius, no
  shadow. Its title is inside, 15px 800 capitals, over a 1px ink rule; its rows
  are split by `--ink-line` hairlines and wash `--accent-soft` under a pointer.
  No card inside a card, no coloured edge, no label line over a title.
- **Figures** are one plate ruled into cells — label 14px, value 26–30px 900
  tabular, a short note 14px — two cells to a row on a phone. They do not count
  up. A colour on a figure means good or bad, never decoration.
- **A choice of views** is one framed strip: the picked one in `--accent-soft`
  with blueprint words and a 2px foot bar. Counts stand in the strip, and it is
  never a dropdown.
- **One blue button per task.** Send is blue when its time has come and white
  before it. A change that can wait sits behind a plain line ("Move or set a
  date"), and a reason is asked for in the card, never in a browser prompt.
- **The Inbox** is one plate: filters on top, then list, talk and what it means.
  A phone shows the list or one talk (`?t=`), with "All conversations" to go back.
- **The Pipeline** keeps all its stages in one strip. A phone shows one stage at
  a time and the strip picks it.
- Nothing lifts, fades in or waits for an animation. Words are 15–16px, the
  quiet ones 14px, and a thing to tap on a phone is at least 44px.

## Mobile and motion

Use the existing viewport switch at **≤768px** and its dynamically imported
mobile component. Exactly one layout tree mounts. Reuse shared logic and data;
compose the mobile surface for handheld use. No UA detection, new zoom system,
copied standalone HTML shell or alternate mobile palette.

Keep lists visible while filtering, selecting and editing. No opacity-zero
entrance dependency or MutationObserver that replays the whole list. Use
short state transitions: about 120–180ms for hover and 200–350ms for a panel.
Support `prefers-reduced-motion`. Loading feedback follows actual work and
keeps the layout stable. Never delay usable content for an animation.

Handheld frames and sheets have one geometry (2026-10-04): a fixed frame is
pinned by its edges and sized 100%, never in `vh`/`dvh`; a bottom sheet hangs
from a box that states its size and reads every number — ceiling, grab, head
and foot padding, scrim, safe area — from the `--msheet-*` table in
`globals.css`. Its body scrolls; its foot stays on screen above the home
indicator. Page-root resets step around nested components (`data-mnav`,
`data-nest`). Details and the guard check: [mobile notes](docs/design/mobile.md).

Every page a phone reaches wears the black bar (owner, 2026-12-03): the ink
MobileNav top bar — burger, lockup, +, bell — and its drawer, with the same
rows, locks and badges everywhere ([lib/navView](src/lib/navView.ts) is the one
read of the menu's tool rows). A blueprint page with no handheld build of its
own gets it from the frame ([BlueprintHandheldFrame](src/components/v3/responsive-shell/blueprint-handheld-frame.tsx)).
The classic pages (settings sub-pages, the CRM / Financials / Company tabs,
hire, a client's or worker's record, the legacy estimators) get it from one
mount in their layout ([classic-handheld-bar](src/components/v3/responsive-shell/classic-handheld-bar.tsx)):
the bar sticks to the top while the page scrolls, and the old paper bottom tab
bar and its New job / Create proposal button are gone from phones — + is the
way to a new estimate. Above 768px those pages are unchanged. Not the admin
console, /trade-services or the design labs.

Long names must wrap or have an accessible way to view the full value. Use
`min-width: 0` on flex/grid children and `overflow-wrap: anywhere` where needed.
Keep key mobile data available; do not hide functionality to make a layout fit.

Public SEO pages (owner, 2026-10-26) — the cost guides `/cost`,
`/cost/<work>` and `/cost/<work>/<city>`
([cost.module.css](src/components/seo-cost/cost.module.css)) — are the one
approved exception to the viewport switch. They render on the server as one
layout tree that a search engine reads whole, so the phone layout is the
default CSS and a single `@media (min-width: 769px)` query widens it for the
desk; no dynamically imported mobile component, no `md:`/`lg:` variants, no
UA detection. The Blueprint holds: drafting-paper page, white cards in ink
frames, uppercase headings, the answer card first, one blue primary action
per block, 44px touch targets, and no framer-motion — the only client code
is the small calculator and the page-view event. The exception covers
content-only public pages with no app state; anything with a signed-in
shell keeps the switch. The same exception covers the homeowner portal `/home/*`
(owner, 2026-10-31).

The cookie strip (owner, 2026-11-30; EU / EEA / UK / Switzerland only
since 2026-12-02 —
[cookie-banner.tsx](src/components/consent/cookie-banner.tsx)) opens by
itself only for a visitor in an opt-in country; everyone else sees it only
from the footer's "Cookie settings" / "Do not sell or share". It is a white
card in a 1.5px ink frame, square corners, 13px
text in one or two lines on a phone and two equal 40px buttons in a row —
"Accept all" ink-filled, "Essential only" outlined — about 96px tall at
390px; on the desk the same card, at most 27rem wide, in a bottom
corner. It is a strip, never a dialog: no scrim, no scroll lock, no close
cross, and the page under it stays live. It is `position: fixed` and fades
in, so it moves nothing. It stands at the bottom above whatever already
holds that edge (a sticky bar, the sign-up sheet, the tab bar, a floating
button); where the bottom would cover the page's main button (a landing's
trial button at the foot of the first screen), a form's fields, or a sheet
leaves no room above it, it goes to the top of the screen — it never stands
over or right above the trial button (owner, 2026-12-02). It is never
hidden for want of a place; it steps
aside only while a phone's keyboard is up. It finds its place by
reading the page ([cookie-banner-place.ts](src/components/consent/cookie-banner-place.ts)),
so no page positions it; a page may mark a block `data-cookie-keep` to be
left uncovered. Its user-agent test is only "never show a robot the
notice" — not a layout switch. On a page for a contractor's
client, a homeowner, a crew member or a partner
([outsidePages.ts](src/lib/outsidePages.ts)) it reads "We use cookies to run
this page and measure how it works.", keeps clear of every button and the
signature box, and steps aside while one passes under it.

## Implementation and review

Deck estimator (owner refinements, 2026-10-18): use one continuous scrolling
form in the left column, with all sections available together. No clickable
step strip, Back/Next wizard, or returning-user summary screen. Give each
section its own numbered white card. The cards wear the three workspace
tokens in turn by position (owner, 2026-11-14: 1 teal, 2 violet, 3 blue, 4
teal…): the card's frame and number, its option cards' frames (widths
unchanged), and the chosen card — frame doubled inside, a light `-wash` fill,
ink text; ticks and checkboxes fill with the colour. Fields, selects,
steppers, buttons and the code-check calls keep their own colours; no plate
behind the cards. First choose the structure; second set
its size and house placement, with House & ground inside that same card.
Retain disclosures for optional detail. The compact form
scale lives under `.jf-deck-v1 .v1-q` in `globals.css`: 20px questions, 16px
section headings, 14px working text, 12px annotations, 36px desktop controls,
and 40px dimension steppers. On handheld, preserve 44px targets and 16px input
text. The page title remains 36px (30px handheld).
The form column is 500px on a wide desktop, 440px at middle widths. Use a
12px column gap and 4px above the price footer. Numbered cards and footer
share their outer edges.

AI Photo to Deck (2026-11-20, a platform admin's until the owner opens it;
`deck-v1-photo-deck.tsx`, classes `v1-pd-*` under `.jf-deck-v1`): a primary
blue "AI Photo to Deck" button with the sparkle icon left of Drafts. Its window
rides the house photo's sheet (`v1-hp-scrim` / `v1-hp-sheet`): the picture on
the left (a dashed ink drop box before one is picked), the asking on the right;
one column at 768px. The size step is three ink-framed boxes, Width · Depth ·
Height, each with its big number, its unit and where the number came from; a
size the model judged is amber with an "ESTIMATE" plate, an empty or refused
box rose. Built, a strip above the picture says "Made from a photo" — amber
until confirmed, blue after — with Back to my deck and Review and confirm; the
reference photo sits over the 3D's lower-left corner in an ink frame (bigger,
smaller, hide). The review's lists are left-ruled blocks: blue for what was
seen, amber for what to check (code checks, estimates, differences, what could
not be told), ink for what was assumed — each title with its count in an ink
plate. Which AI read the photo — a small grey line on the size step, a rose
plate in the strip and a rose call in the review when it was not Claude — is a
platform admin's to see (2026-11-21, owner: "Don't show it to users"); a shop's
own users see none of it.

Use one Job address field, with its label above and a 520px maximum width.
Keep the compact icon-and-label Drafts menu beside
the title; omit idle save-status text. Remove the region/frost/snow/lumber shorthand
from the header; retain editable footing and code assumptions under House &
ground. Keep price provenance with the estimate. The working estimator has no
Coming soon or admin-preview marketing copy.

Both desktop frames fit the available dashboard viewport, measured through
the existing shell zoom. Keep only the deck price beside Package & price at
the left foot; do not add a summary card above the numbered sections. Detailed
pricing and price sources remain in the package section.
Align the draft name and finish actions with the package content, without a
nested card. Save draft and Send to client share an equal-width row; the primary
proposal action spans the full width below them, including on handheld.
On desktop the page is one scroller (2026-11-10, replacing the two-scroller
version whose scene was cut off at the top and whose viewer head slid over it):
the title, address, bands and numbered cards stack in the left column and scroll
with the page under the shell's sticky topbar; the price footer rides the window
bottom. The viewer is one sticky block in the right column, from the top of the
studio, just under the topbar and as tall as the window: head → facts → view
tabs → picture → tools in the flow, the picture taking the rest (never under
320px), the canvas filling it. Nothing in the viewer moves while the page
scrolls; a viewer taller than the window scrolls inside itself. The layout's
notices (trial or payment ribbon, plan welcome, announcements) stand at the top
of the left column and scroll away with the cards — never a row above both
columns and never pinned over the viewer: the viewer starts at its one place and
keeps the full height whether a notice is shown or not. In that narrow column the
ribbon puts its button and cross on a right-aligned row of their own. Its head puts the
buttons on their own right-aligned line when the title and they do not fit on
one. Ordinary wheel scrolling anywhere in the main workspace, including over the
scene, scrolls the page. Dragging still orbits the scene; modified wheel/pinch
stays available for zoom. Escape returns to the top. AI desk, Texting and the estimator use
gentler wheel movement with brief easing; touch and keyboard stay native,
and reduced-motion preferences disable the easing.
The landing and public marketing pages use the same gentle desktop wheel
movement. Handheld website scrolling stays native, as do editable fields,
nested demonstrations and modal scroll locks.
Give the space freed by the step strip to the scene. Title the preview "The deck" (or the selected structure), with
dimensions above compact 3D / Framing plan / House & deck controls. Keep editing
and adding stairs prominent and playback distinct; the view controls (X-ray,
Connections, Night, Reset view) are always shown on their own line under the
playback, two by two where the bar is narrow — no View options fold (owner,
2026-10-21). Handheld keeps normal page scrolling, a 360px preview, and
44px view controls. Retain the Blueprint palette and ink frames. Use cached
still images for structure thumbnails in this estimator and defer starting
layouts until opened. Keep the main 3D scene interactive, rendering on demand
and pausing when offscreen or the browser document is hidden.
During header scrolling, cache layout measurements and keep the 3D surface at
its fully expanded height, anchored to the bottom of the preview. The growing
panel reveals more of that stationary scene; scrolling must not resize the
canvas, change its camera projection, or trigger a WebGL redraw. Real viewport
resizes update the camera and drawing buffer together before rendering.

Remodel or New construction (2026-11-07, the plan "Projects: Remodel and New
construction", part 1): New project opens with a two-way segment above the
name — Remodel (a house with a door) and New construction (a house frame,
three studs), 16px pictograms on the page's own `.fseg` buttons, a one-line
hint under it in 12px muted, and for a remodel a second Yes / No segment,
"Does the client live there during the work?". The page head's kicker says
the kind after the number ("Projects · #1042 · New build · Megan Bennett");
a New build row carries a "New build" flag chip beside its status. Edit
project shows the same segment and locks it once a stage is done. The Stages
card offers the kind's templates only. Nothing else on the page changes with
the kind until the later parts (gates, the money) ship.
Contractors: quotes and invoices (2026-11-07, the plan "Projects: Remodel and
New construction", part 2): a Contractors card on the project page, after
Buying, on the hub's own rules — the quotes grouped by stage under a ruled
group head that carries the stage's budget share, each quote a line with the
contractor's name and trade, a status tag (asked · reply by; quoted $ · lowest
or $ over the line; awarded · waiting for the invoice; invoice in; paid), the
note, the link in mono, and the small buttons (Award in blueprint, Decline,
Mark paid beside a prefilled amount box, Resend, Copy link). "Ask for a quote"
is a BlueprintSheet: the stage, the contractors as a check list with the
stage's trade first and "+ New contractor" in place, the scope textarea
prefilled, Reply by. The contractor's page /q/[token] is the buyer's plain
page (buy.css, .jf-buy) with the scope as lines, a price box and a note, Send
my price, "Pass on it" as a text link; after the award the same page asks for
the invoice amount and a link. The Projects list flags "Quote overdue" (warning
chip), "Quote in" and "Invoice in" (blueprint chips).
Selections and gates (2026-11-07, the plan "Projects: Remodel and New
construction", part 3): a Selections card before Buying, on the hub's own
rules — the selections grouped by the stage that needs them under a ruled
group head that says when the stage starts, each a line with the name, a
state tag beside it (choose by Nov 12 (in 4 days) · plain; soon · amber;
N days late · red; Chosen Nov 3 · green), a sub-line with the allowance (or
the proposal's figure offered) or, once chosen, what · from whom · $ · "$400
over the allowance", the small buttons (Chosen… in blueprint, Reopen, Edit),
and the lead time in mono at the right. "Chosen…" and "Selection" are
BlueprintSheets (the selection sheet opens on the usual names as chips). On
the Stages card a gated stage shows "waits on Framing — booked Nov 12" in its
mono meta line (red when the inspection failed) and its Done button waits,
disabled, with the full sentence as its title; the Timeline card's
inspection row carries a "holds <stage>" tag until it passes and its sheet a
"Holds the stage until it passes" tick-box under the stage picker; the
crew's job page says "Before this stage closes: …" under the stage's label.
The Projects list flags "<name> not chosen — N days past its day" (danger
chip) and "Choose the <name> by <day>" (warning chip); the handheld list now
carries the quote and invoice chips too.
New construction (2026-11-07, the plan "Projects: Remodel and New
construction", part 4): New project, with New construction picked, unfolds
"About the lot and the house" — ten small segments in a two-column grid, each
with its question in 11.5px muted over it and the usual answer on (the phone
form stacks the same ten). On the project page two cards sit above Stages: a
Phases strip — the phases as tiles that wrap, 18px mark column (✓ emerald when
done, ▶ ink when current) beside the name in 13px/800 and the gate's words in
mono under it, the current one outlined ink with the 2px offset shadow, a side
lane's tile saying "Site lane ·" / "Shop lane ·" — and a Lot card: a facts grid
(mono caps label over a 13.5px value: Parcel, Acres, Zoning, Setbacks, Flood
zone, Address), a ruled Utilities group of the same facts, and a Permits group
of lines with a status tag (expired · red, expires within a month · amber,
issued · green). Its sheets are BlueprintSheets (the parcel typed, the lookup's
address, the utilities, one permit with the usual names as chips). The
Timeline draws a side lane's stages under a mono caps label row ("Site lane");
the shift sheet says "Everything that depends on it moves" when the stages
carry dependencies. The Finish line's three new-build steps take the same row
grammar as the seven, with a single Done button.
Who it is for, and the money (2026-11-07, the plan "Projects: Remodel and New
construction", part 5): a Money card before Budget on the hub's own rules.
The head's sub-line says who it is for and how the money is made with a
"change" text button; a facts grid follows (mono caps label over a 13.5px
value): the headline as a tag — green on budget, amber past 90%, red over —
then Budget, Spent, Committed, Left, Heading for, and Contract + Margin at
this pace (or Sale price + Profit). "By phase" is a ruled group of lines:
the name, a red "$X over at this pace" tag or a green "$X under", a 10px bar
(spent in ink, committed in amber, a 2px heading-for mark in muted or rose, a
2px budget mark in emerald), a mono sub-line with the four figures and % done,
and small buttons "+ Cost" and "Edit"; a "Not on a phase" line closes it.
"Where to save, where to squeeze" lists the advisor's suggestions as lines
with a "saves $X" tag (a change order's reads "$X the client's", green) and
an Apply button where one tap does it. The sheets (who it is for and the
money, lay out the budget, a phase's budget, a cost on a phase) are
BlueprintSheets; the New project dialogs unfold "Who is it for" above the lot's
questions on a new build; the Edit project dialog carries the same segments
for every project.

Draws (2026-11-07, the plan "Projects: Remodel and New construction", part
6): a lender's schedule is a `.prop` frame at the top of the Payments card on a
new build with a lender — the ruled prop head "Draws — the lender's schedule"
with the funded · requested · held figures in mono at the right, then one
`.stage` row per draw in the proposals' own grid: "3. Dry-in" with the phase it
follows under it in mono ("after Framing and dry-in" / "Foundation closed"),
the dollars right-aligned, the state in mono coloured as the stages are (funded
emerald, requested amber, ready to request accent), and the small buttons
Request (grey with the reason as its title until the draw is ready), Mark
funded, Edit, Undo, and "The bundle" to unfold the paragraph the lender got.
The three sheets (lay out the draws, a draw, funded) are BlueprintSheets. The
Financials Projects table gains a sixth column, Draws (funded, with requested
or the count under it; "—" and "no lender" on a remodel).

The homeowner's and the lender's pages (2026-11-08, the plan "Projects: Remodel
and New construction", part 7): the homeowner's page (/p/<token>, root
`.jf-client`) keeps its one framed column on graph paper and gains, on a new
build, the phases in the stages' own row grammar — the round mark, the name
with a mono sub-line ("3 of 4 stages · Framing inspection booked Nov 12"), the
state at the right, and the current phase's stages indented under it on dashed
hairlines; "Your choices" as `.cl-choice` rows (the name, "needed by Nov 20 —
soon" in mono — amber when soon or past due, the warmest the page gets — the
allowance, a small outlined "I've chosen…" button that unfolds one text box and
the page's black `.cl-btn` "Send my choice", then the choice in bold with
Change); "Your construction loan" as `.cl-draw` rows (number and name, the
dollars right-aligned in tabular figures, the state on its own mono line —
funded emerald, requested amber); the photos under mono caps phase labels; and
on cost-plus only a "Costs so far" list under the fee's words in a `.cl-note`.
The lender's page (/l/<token>, `lender.css` over client.css, root `.jf-client
.jf-lender`) is the same column with a "Construction loan · draws" kicker, the
borrower's name and "as of" in the sub-line, the progress bar, the draw rows
with the bundle's paragraph set small under each requested or funded draw, the
phases, the inspections as a ruled list with the result in mono (passed
emerald, failed amber), and the photos by phase. It carries no buttons. On the
office side the Draws block's row of actions gains "Lender's page", whose
BlueprintSheet holds the link read-only with Copy the link and Open it.

Subcontractors, part 1 (2026-11-08, the subcontractors plan): the project's
Subcontractors section (/dashboard/projects/[id]/subs, and the company pages
/dashboard/subcontractors and /dashboard/quotes) is the hub's grammar on a
page of its own — a 2px ink rule under the head (kicker, 24px title, a mono
sub-line of figures, the actions at the right), a tab strip of mono caps
buttons with a 3px ink underline on the one in use and an accent count beside
Requests and Quotes, then one hub card per tab. Overview is a grid of 1.5px
framed tiles (mono caps label, 22px tabular figure, a 12px sub-line; a figure
that needs attention in rose). The ruled tables (directory, requests, Quotes &
Proposals) are 1.5px frames of grid rows on hairlines with a mono caps head
row; states are small outlined pills in mono caps — emerald for in, awarded and
paid, amber for waiting and expiring, rose for overdue, declined, expired and
cancelled. The filters are a row of 36px ink-framed inputs and selects. The
document viewer is a full-screen overlay: a dim ground, one ink-framed panel
to 1100px with a white bar (the name in 14px bold, mono page count and meta,
flat mono caps buttons — zoom, Fit, Full screen, Download, Print, Original,
Close in ink) over the paper's graph-paper ground where pdf.js draws each
page as a framed sheet with a hard 4px shadow; a side panel (part 2) sits at
320px on the right and under the pages on a phone. The sub's page keeps the
buyer's grammar and adds the request's details as a mono-labelled definition
list, the files and the versions as ruled rows, a dashed outlined file picker
and a 6px upload bar.

Projects hub, stages (2026-11-05): the Stages card leads the project page on
desk and handheld, above the proposals — a remodel is read by where it stands.
One row per stage: a 24px round mark (empty · ▶ in progress on ink · ✓ done on
emerald), the name as the fold button, a mono meta line (days, tasks, "3 days
late" in rose), the actions right. Only the stage the project is on opens its
tasks; the rest fold. Tasks are 32px lines (44px handheld) with an ink
check; "photo" is a small amber mono tag, never a camera icon. The % done bar
is the budget card's 10px bar. Templates and the AI draft are small outline
buttons in the empty state, not a wizard; an AI draft shows an emerald note
with Keep. The project's number ("#1042") sits in the kicker after
"Projects" on desk and leads the handheld dateline; the list prints "65% ·
Framing" where it printed the jobs closed, only once the project has stages.

Projects hub, buying (2026-11-05): the Buying card sits under the proposals,
the Deliveries card right after it. The to-buy list is grouped by stage under
a mono caps rule that carries the stage's order-by day; each line is a tick
box (only while something is left to buy), the name, a mono quantity and a
small mono tag — To buy in accent, Ordered in amber, In in emerald, late in
rose. Picked lines raise a sticky bar at the card's foot (ink frame, paper,
the one primary button "Order these"). An order is one ink-framed block that
folds: its head names the order, who it is from and its state tag; open, it
shows the dates in mono, the lines, the tracking field and the actions as
small outline buttons, "Delivered" the one primary. The buyer's page
(/buy/<token>) is the review page's sibling: one 2px ink frame on graph
paper, 52px tick rows, the ink Save button with the accent shadow.

The crew in the field (2026-11-05): the On site block sits on the job page
right under the crew's day buttons, in the crew board's own language — a
white 2px-ink card, mono caps label, uppercase heavy title, 44px rows. A
problem is an amber-framed row with the warning glyph; one that stopped the
work is rose. Tasks are 22px ink checks on dashed rows; a ticked one strikes
through. Deliveries are a row with the one primary "Delivered". Hours are a
120px field with a small outline Save and a mono "32 h this week". "Flag a
problem" is a full-width outline button, never red — the office's stamp is
the red thing. On the project page the On site card uses the hub's row
vocabulary: a problem row's round mark is a rose "!", the open ones lead;
hours and the subs' bills are mono-quantity lines, "owed" in rose, "paid" in
emerald. The crew's home prints "My tasks today" as paper cards with empty
ink squares (no live ticking there — the job page ticks) and "My week" as
three display figures.

Projects hub, the timeline and the finish line (2026-11-06): the Timeline
card sits under Stages and is a chart in the hub's voice, not a Gantt
widget — a 1.5px ink frame, week columns on a paper header strip in mono
caps, one 36px row per stage with the name in a 150px ink-ruled column and
the bar on the track: planned is white with an ink line, in progress is
solid ink, done is emerald, late keeps its fill and takes a rose rule. The
marks ride the bar's edges — ▼ a delivery on the top edge, ◆ an inspection
on the bottom — in the buying card's amber / emerald / rose, with a white
halo so they read on ink. The crew's days are a paper strip of translucent
accent ticks; today is a 2px rose rule with "TODAY" in 9px mono. The chart
scrolls sideways on a phone rather than squeezing (min 520px). "shift" is a
mono-caps text button under the stage's name, red-worded with how late it
is; the sheet reads the plan back as a plain list before the one primary
button. The Finish line card is the stages card's row grammar turned into
seven steps: the round mark (emerald ✓ done, ink ▶ next, empty to do), the
label, a mono detail line, and ONE button on the right — the next step's is
an outline button, a done step's undo is a text link. Punch items fold under
the first step as checkbox lines with a 40px ink-framed thumbnail once the
after photo is in; the "Done + photo" button carries a 14px camera glyph.
Nothing on either card is red except lateness, a failed inspection and
money still owed.

Projects hub, "+ Stage" and the budget's own kinds (owner, 2026-11-06,
from the live site: "simplify to add new stage … under this stage add
tasks … more kinds of budgets … make smart"). The Stages card's head
button is one action, "+ Stage", and its sheet is the whole story: name,
days, a tasks textarea, and the tasks the templates know for that name as
ghost chips to tap — the sheet's own `bps-btn bps-btn--ghost`, never the
card's `.btnSm`, which the portal leaves unstyled (the "Add stages" sheet
had shipped that way: bare text where buttons should be). The whole-set
buttons (templates, Draft with AI) sit under a mono-caps "Or a whole set of
stages at once" on the same sheet; the empty state keeps them on the card.
The Budget editor's six money fields stay; the project's own kinds are
rows under them — a name field, a $ field, a × — behind a text link
"+ Another kind of cost", so the six keep the eye and the kinds read as
additions. "Fill it in for me" is an outline button on the same line; its
answer is a note under the fields in the hub's note voice — emerald when
read from the estimate, amber for a rule of thumb — so the office always
knows which it got.

The homeowner's project page, /p/[token] (the client build, 2026-11-06),
is the buyer's page's sibling: `.jf-client`, one 2px ink frame on graph
paper, a 680px column, the company's name in mono caps above the project
in display weight and a one-line greeting in plain words ("Hi Dana — 40%
done · on Drywall and paint"). The stages are a list of round marks —
emerald ✓, ink ▶, empty — with a mono state word at the right, under a
12px emerald progress bar and a display-weight percent. Photos are a
square grid with ink hairlines; documents and the next days are plain
rows; each sold proposal is a framed block with "Next: Deposit · $X" and
the one black Pay button with the blueprint shadow. Nothing on the page is
red or amber: a homeowner reads where things stand, never a warning. The
office's Client's page card uses the hub's row grammar: a mono link field
with Copy / Open, files as lines with a "client sees it" tag that flips
when pressed, and the photo picker as a portalled grid of square thumbs
dimmed until ticked, the ticked ones outlined in accent.

Deck Studio, the new look (owner, 2026-11-26, then 2026-11-27 "here is the
link with the better design … make sure everything will be in that design that
we have right now" — his file JobFlex_Deck_Studio_Three_Columns.html;
[deck-v1-studio](src/components/v3/deck-variant-1/deck-v1-studio.tsx)
`newLook`, [styles](src/components/v3/deck-variant-1/deck-v2.css)). Platform
admins only while it is tried; everyone else keeps the two-column studio.
Three columns. A slim white rail (68px) stands right against the JobFlex
sidebar — no gap, the full height of the window, a thin line on its right
(owner, 2026-11-27: "the closest possible to the main job flex sidebar … we
need more space") — and holds the studio's four sections: Design · Checks (a
count on a dark or rose dot) · Package & price · Deck inventory, each an icon
over its name, the open one on `--accent-soft` with a 3px accent bar at its
edge. Beside it: a 48px ink square with the studio's
mark, "Deck Studio" in 800 sentence case and a grey line (the deck in words ·
"Changes save as a draft"), then Drafts, Save draft (ink, filled) and Save as
proposal. Under them seven numbered steps in one white bar, the open one in
the accent with a 3px underline. Then the work: the open step's settings in a
~380px white column (the room the rail gave up; choices of three or more two to a row) ("STEP 02 / 07" in mono accent, the section's question in
800 sentence case with one grey line under it, its fields one to a row, Back
and a blue Next · <next step>), and beside it the deck design — one white card
under a dark ink bar ("Deck design", Send to client, Permit plans, Talk, Full
view as light-outlined buttons), a soft sub-bar with the views (House & deck +
3D · 3D only · Framing plan) and the facts line, the house plan beside the 3D
(stacked when the card is under 760px), a "3D model" tag and "Edit in 3D" over
the 3D, then one tool row (Build it in ink with its slider, X-ray · Joints ·
Night · Reset view as plain words, Tools — a menu with Lock the wall and the
adds, closed by a pick) and the facts as tiles (Footprint · Area · Height ·
Before tax in the accent). The card stays in sight while the settings scroll.
His design's softer hand: 8px corners and thin grey lines on the cards and on
every field inside them; a chosen or focused field keeps its own colour.
Checks and Package & price are pages: the findings or the estimate on the
left, the design under review or the price card on the right. Under 960px one
column (the rail a row of four on top); at <=768px every control is 44px.

A gazebo or a pergola with no deck under it (2026-11-27 — "the gazebo on the
slab away from the house … moving toggles from the map, it doesn't react on a
3D"; [deck-v1-own-plan](src/components/v3/deck-variant-1/deck-v1-own-plan.tsx),
both layouts): the map is its own outline, never a house and a deck — the
posts' ring in `--accent-soft` with an accent line on a 1-ft grid, its name and
size in mono, dimension lines, and white accent-ringed handles (the right side,
the front, the corner; one at the right for a round or many-sided one) that set
the Size step's own numbers half a foot at a time, the 3D following. Against
the house its wall is drawn behind it. The view is called "From above".

Deck Studio, the slab and the hardware (owner, 2026-11-06, from the live
pergola: "more realistic concrete slab … hangers, bolts … better quality").
The slab is a body, not a sheet: 4 in. of concrete with sides the light
catches and a shadow it casts, a warm-grey broom-finished texture with the
aggregate as specks and soft blotches (a 6-ft repeat so the tile never
reads), and saw-cut control joints as dark grooves about every 10 ft each
way. An existing slab is a shade darker, blotchier, with a hairline crack —
the eye should tell new from old before the words do. The hardware is drawn
as the real part, never a block: a hanger is a seat, two flanges and the
plate on the ledger; a post base is a plate, a strap up two faces and the
anchors' nuts; bolt heads, nuts and screws are six-sided. Every piece sits
a hair off the faces around it, never in their plane (the z-fight check
says where). Galvanized steel gets more of the sky's reflection than wood
(`envMapIntensity` 1.6) so it reads as metal. The "It stands" answers grew
a fourth — "On an existing slab or patio", sub-labelled "no concrete in the
price" — with the new-slab answer sub-labelled "poured and priced", so the
price difference is visible at the choice, not discovered in the package.

Read [implementation notes](docs/design/implementation.md) when editing an
existing interactive surface, and [mobile notes](docs/design/mobile.md) for
handheld work. These describe code hazards, not alternative visual themes.

Before delivery, verify the changed surface in its actual shell at desktop
width and 390×844. Check long content, focus, overflow, touch targets, loading,
empty/error/connected states as applicable, and all preserved actions. Use
relevant existing lint/type checks. Report what was actually verified; a
redirect or compilation alone is not visual verification. Do not create test
scaffolding, change the data layer, commit or publish unless authorized.

Subcontractors, part 2 (2026-11-08, the subcontractors plan): the viewer gains
a side panel, "What the AI read", in the same grammar as the frame — a 14px
bold title with a small outlined mono pill for the read's state (amber "Needs
review", emerald "Reviewed", rose "Could not read"), then the figures as a
two-column list (a mono caps label, an 800-weight tabular figure, and under it
the source line quoted in 11px muted type with "sure / likely / unsure"), the
terms as mono-labelled definitions, the flags in an amber left-ruled box, a
summary line over a hairline, and the review as the sheet's own buttons (Use
these primary, Not right and Read again ghost). The section's Compare and
Budget tabs are real tables inside a 2px ink frame that scrolls sideways on a
phone: mono caps column heads, hairline rows, the lowest sub's column tinted
emerald, an over-budget cell in rose; the AI's two sentences sit under the
table in a 3px ink left-ruled box with a mono caps "by" line. On Quotes &
Proposals the letters to match are white 1.5px-framed rows with the reason as
an amber pill, the excerpt muted, the files as link-buttons, and a select
beside Attach and Ignore. A quote that came with a document and no typed price
reads "Quoted · price to confirm" in the card's tag and its Award waits; over
the stage's share, Award shows the warning in the card's note style with
"Award anyway" beside it.

Subcontractors, part 3 (2026-11-08, the subcontractors plan): the Find tab is a
hub card whose filter row (trade, the address, the radius, a name, the
"expired and suspended too" check, Search) sits above the same ruled result
rows the directory uses — the business in bold with small mono source tags
beside it (State register · Google · JobFlex) and an emerald "In My subs" pill
once saved; under the name the address and the miles in mono, then the license
pill (emerald active, rose expired or suspended, amber unknown) with a mono
"★ 4.8 (57)" beside it, and one muted line with the register's words
(specialties, expiry, insurance, bond); Details opens the same facts grid the
profile uses. The actions sit at the right: Call, Website and Details as small
buttons, Add to My subs small, Request quote primary. On the directory page the
header gains a small "JobFlex Network" button (it reads "On the JobFlex
Network" once listed) whose BlueprintSheet holds the on switch, the trades as a
wrapped row of checks, where you work, and the contact; the profile sheet gains
"The state register" as a bold kind, the license number and the register's
words with "checked <day>" in muted type, and "Check the register" as a ghost
button beside Edit.

Subcontractors, part 4 (2026-11-08, the subcontractors plan): the Contracts
tab is a hub card in the section's strip (after Compare) with the same ruled
rows — "SC-1001 · Ridge Framing" as a link-button in bold over the title in
mono, the total at the right ("$42,000 + changes" under it in mono when a
change order moved it), and the state as a pill (emerald executed, amber
waiting, rose cancelled) over its words in muted type; awarded quotes still
without a contract sit above it with "Draft the contract" as the row's primary
button. The contract opens in a 640px BlueprintSheet: a draft is the hub's own
form (title; price and the two days on one row; the scope; the payment
schedule as rows of name, share and due day with "+ Payment" and the
"Deposit 20 · Rough-in 40 · Completion 40" ghost button, the dollars in muted
type beside them; the files as checks; the terms; the signer's name) with
Save the draft and Preview as ghost buttons and Sign and send primary; a sent
or signed one is the facts grid, the link in mono, "Open the signed PDF"
primary (the document viewer), and the change orders as ruled rows with their
pill, under them the proposal form with the over-the-share warning in the
card's note style. The sub's /s/<token> page is the buyer's plain card: the
agreement as a document under a 2px rule, each section a bold heading with its
paragraphs or a bulleted list, hairlines between; the files as the quote
page's ruled list; the two signatures side by side, each typed name in italic
on a 1.5px rule with the time in muted type; then the full-name field, the
consent as a 22px check beside its sentence, and "Sign the subcontract" as the
page's black button. Signed, the dashed box says so with "Download the signed
PDF"; a change order waiting is a framed white block with its number and
signed amount in bold, the scope, the name field and "Agree to CO #2", and
"Decline it" as the quiet link under it. The signed PDF is Letter, Helvetica,
the proposal PDF's palette: the eyebrow "Subcontract SC-1001", the title, the
three meta columns, the sections, the two signature blocks with the names in
Helvetica-Oblique on a rule, the green stamp line, and "Page n of N" in the
footer.

Subcontractors, part 5a (2026-11-09, the subcontractors plan): the Invoices tab
opens on five metric tiles (Billed, To review, Owed now, Paid, Retainage held —
the first two amber when non-zero), then a "By contract" hub card whose ruled
rows give each signed contract's total, billed, paid, held and what is left to
bill in muted type with "Release retainage" as the row's small button (its form
opens inside the row), then the Invoices card: "SI-1001 · Ridge Framing" as a
bold link-button over their number, the payment it bills and the day in mono,
the amount at the right with "paid · held" under it in mono, the state as a
pill (emerald approved or paid, amber to review, rose questioned or void) with
a rose "2 to check" pill beside it. The invoice's 640px BlueprintSheet holds the
facts grid, the rules' flags as amber-ruled lines, "Open the invoice and what
the AI read" (the document viewer with the read as its side panel: the amount
due with the line it came from in quotes, the number and days, what it bills,
the read's own flags, and Use these / Not right / Read again), the figures to
correct, then Approve (primary; "Approve anyway" on the second press), Question
it and Void as ghost buttons; an approved one shows "Record a payment" as five
labelled inputs on a wrapping grid, the waiver's kind and an outlined "+ Attach
the waiver", and "Record the payment" primary beside "Pay with Ramp". The
Payments tab is one card of ruled lines, each payment's sentence ("Paid $7,560
by check #1043 on Nov 10 · $840 retainage held") with an emerald "Waiver" link
or an amber "Waiver missing" pill at the right. On the sub's /s page the money
sits under the agreement after a 2px rule: the figures as the quote page's
definition list, the schedule and the invoices as its ruled lists (each
invoice's state in words, a questioned one with the company's reason), the
payments with the waiver's kind and the page's outlined file button, then "Send
an invoice" in the same field style as the signature with the black button.

The HVAC workspace's modern look (owner, 2026-12-10: "make modern design, not
just text black white"; one stylesheet for the home, the job file and the quick
repair — [styles](src/components/v3/hvac-home/hvac-home.module.css) — and the
look of each kind of work in
[hvac-look](src/components/v3/hvac-home/hvac-look.tsx); admins only, like the
screens themselves). These three screens leave the dashboard's ink-on-paper
drawing: no ink borders, no caps, no mono. Only the look changed — every word,
button and rule is as it was. The palette is declared once, on the workspace's
frame, as `--hv-*`: blue (`#1b5ec2`) for what is in hand and what can be
pressed, a warm orange (`#f0782a`) for heat and for a lead, green for done and
for money in, amber for waiting and for money due, violet for a repair and for
photos, slate greys for text. Every screen opens with a band: a deep-blue
gradient with a glow in its top right corner (warm by default; icy blue, green
or violet after the kind of work), two faint rings, white text, a glass pill
that names the screen or the kind of work, the figures that matter as small
tiles on the band (amber for money due, green for money in), glass buttons, and
the drawing of the work on a white tile (hidden under 900px). Cards are white
with 18px corners, a 1px slate line and a soft shadow; a card's name is 800
sentence case beside a 40px badge with its icon, in the card's tone. Buttons
are sentence case, 42px high (46px on a phone) with 11px corners: the main one
filled blue, the others white with a slate line, each with an icon before its
words. A state is a pill with a dot. Something counted is a bar with its words
("40% collected", "1 of 2 on the shelf"). Lists are white boxes with 13px
corners and hairlines between rows. Icons are lucide's at a 2px stroke. Each
kind of work has one icon and one colour family — cool blue for cooling, warm
for heat, the two together for a job that is both, green for air, violet for a
repair — used by its tile, its row in "My HVAC jobs" and the band of its job
file. Motion is small and stops under `prefers-reduced-motion`.

The HVAC workspace's frame, and one look for all its pages (owner, 2026-12-10,
after the first look at the new screens: "when you click a new job or service
desk it opens a different page with a different design — everything should
match. And those buttons on the top, they shouldn't disappear. It just opens
the pages under those buttons. That way you don't have to click go back.";
[hvac-shell](src/components/v3/hvac-home/hvac-shell.tsx), the segment's
[layout](src/app/dashboard/hvac-estimator/layout.tsx),
[hvac-one-look](src/components/v3/hvac-home/hvac-one-look.css); admins only,
like the workspace itself — everyone else gets every page exactly as it was).
Every page under `/dashboard/hvac-estimator` is drawn inside the frame. On top
stand the six buttons — New job · My HVAC jobs · Service desk · Stock · Service
menu · Equipment catalog — white tiles with an icon badge, a bold name and a
grey line, the one you are on tinted blue with a filled badge; on a phone they
are one row to swipe and the lit one is brought into view. Each opens its page
under them; the page's own band comes next. Which button an address lights is
one pure function ([workspaceTabs](src/lib/hvac/workspaceTabs.ts)): a tile's
estimator and the quick repair light "New job"; a job's file and its estimate
reopened light "My HVAC jobs"; the inventory's price book sits with "Stock". No
page has an "HVAC home" button — the buttons are the way back. Inside the frame
the older pages (the estimator's five steps, the service desk, the inventory
with its stock and its service menu, the equipment catalog, and the sheets they
open) wear the workspace's look, with no change to their markup: the frame
carries the class `hv-one`; hvac-one-look.css declares the palette on it and
says the dashboard's own tokens again in that palette (`--ink`, `--border`,
`--radius`, `--font-mono` …), so a rule written against a token changes by
itself; and each of those pages' stylesheets ends with a block "THE MODERN
LOOK" that repeats, in the same order and under the frame's class, every rule's
borders, radius, shadow, type and background with what a token cannot say
turned over — caps to sentence case, mono to the text face, ink borders to
slate lines, hard offset shadows to soft ones, 900 to 800 — followed by that
page's own pieces. The page's head becomes the band (the kicker a glass pill,
the title in white 800 sentence case, its buttons glass, the main one white);
joined tab buttons become a grey track whose chosen piece is white; a joined
box of figures becomes separate tiles; chips and plates become pills in the
colour of their state; the stepper's number is a blue badge for the step in
hand and green for a done one. A panel drawn outside the page (the inventory's
side sheet in the overlay layer, a BlueprintSheet) is reached through
`hv-one-root`, a class the frame puts on the document while it is on the
screen. Those blocks are written by a tool,
[gen.cjs](scripts/hvac-look/gen.cjs), from the classic rules above them and
from each page's own pieces in `scripts/hvac-look/*.extra.css`; nobody edits a
block by hand. Rule for a change to one of those pages: change the classic rule
(or the page's `.extra.css`), run `node scripts/hvac-look/gen.cjs`, and look at
the page inside the frame and outside it; `--check` says whether a block is
stale.

The HVAC home (owner, 2026-12-09, his file JobFlex-HVAC-FINAL.html and its
roadmap: "modify our HVAC estimator … combine everything";
[hvac-home](src/components/v3/hvac-home/hvac-home.tsx),
[styles](src/components/v3/hvac-home/hvac-home.module.css)). Platform admins
only while it is tried; everyone else opens the HVAC estimator as before. It is
the first piece of the HVAC workspace and stores nothing of its own: one set of
records, two doors. It is drawn in the workspace's modern look (above). The
band: the pill "JobFlex HVAC", the title "New HVAC job" with one line under it,
the three figures of the work under way as tiles (Open jobs · Paid jobs ·
Balance due — paid jobs in green once there is one, the balance in amber while
there is one), "Open the estimator" as a glass button (the estimator from its
own first step, where the kind of work is picked inside it — it was "Classic
estimator" while the estimator still wore the old look), and the drawing of a
full system. It is the page under the frame's first button, "New job" (the six
buttons themselves are the frame's, above). A lead still waiting is a warm band
with an orange badge and "Start its estimate". Then one card: the customer for
the new job (a blue badge with the person icon, a search box that lists name
and town, "Change customer" once picked) over the nine kinds of work, three to
a row — each a tile with its number in a small pill, the design's own drawing
on the colour of the work (`/public/hvac/jobs/<kind>.svg`), the estimator's
name for the job in 800 with a round arrow, and its one line in grey. A tile is
a link: hover lifts it and fills the arrow. The job list that stood under the
tiles is its own page now (below).

My HVAC jobs (2026-12-10;
[hvac-jobs](src/components/v3/hvac-home/hvac-jobs.tsx), styles in the home's
module; `/dashboard/hvac-estimator/jobs`, admins only for now — the page under
the frame's second button; it was the lower half of the home until the buttons
became pages). The band: the pill "JobFlex HVAC", the title "My HVAC jobs" with
one line under it, the same three figures as the home's band, and "New job" as
a glass button. Under it, when a sold job still waits for a part, the amber box
"Waiting for parts · 2", one line a job with what is left. Then one card with a
row per job — the kind's icon on its colour, who, the kind of work · town ·
day, a step pill (grey for an estimate, amber while waiting on the customer or
on money, blue once accepted, green when paid), the amount with "before tax",
"with tax" or what is still to collect, and "Open the proposal". On a phone a
row is a small card: the whole name, the pill, then a grey strip with the money
and the proposal. The step comes from the records
([jobBoard](src/lib/hvac/jobBoard.ts)); "paid" is the money, never a status.

The HVAC job file (the same design, 2026-12-10;
[hvac-job-file](src/components/v3/hvac-home/hvac-job-file.tsx), styles in the
home's module; `/dashboard/hvac-estimator/job/<estimate id>`, admins only for
now). One job on one page, from its estimate to paid, and again it stores
nothing of its own. The band carries the kind of work in its pill, the
customer's name as the title, one line (town · started), the job's figures as
tiles (Contract — the proposal's or the estimate's figure before the yes — then
Received, Balance due in amber, and the day once it is on the calendar) and the
kind's drawing; its glow takes the kind's colour. Under it the steps in one
white strip — Estimate · Proposal · Customer's yes · Work · Payment · Paid, and
a seventh, Parts, between the yes and the work on a job whose parts the stock
list counts (see "Parts in pieces" below) — round markers on one line: green
with a tick when done, blue with a halo that breathes for the one in hand, a
grey number for what is ahead, struck out on a job that closed unsold. Then two
columns. Left: the "What now" card, tinted
blue — a blue pill "What now", the one thing to do in 800 ("Show it to the
customer", "Do the work", "Take the payment"), one sentence, and its buttons,
one filled at most. A button that changes something asks once in a blue-tinted
box inside the card ("Mark it accepted?", "Is the work finished?", the payment
form: amount, how it was paid, a note), and what it did stays on the card in
words — green for done, rose for refused — because a toast is gone in seconds.
Once the customer has said yes the Payments card comes next (Contract ·
Received · Balance due as three tiles, received in green and the balance in
amber, a bar that says how much is collected, the stages, "Received so far"),
then the proposal's lines with Subtotal · Discount · Tax and the Total on a
blue band. Right: the job record (customer, phone, email, address, kind of
work, the unit there now — each name with a small icon) and "What has
happened", newest first, a dot on a line for each thing. A link that was sent
never lowers the balance; only a recorded or confirmed payment does.

The install day and the closeout (2026-12-10, part 2 of the same design — its
"Finish installation"). After the yes the card's first button is "Set the
install day" ("Set the day" on a repair): one date field in the same
blue-tinted box, no earlier than today, and the job goes on the calendar from
9:00 AM to 2:00 PM on the company's clock; "Change the day" moves it and keeps
the hour it has. The box says which texts go out. A job that puts equipment in
finishes with "Close out the installation" where a repair finishes with "The
work is done". The closeout form is the same box, three fields across on a desk
and one on a phone: kind, brand and model (opened with what the proposal
named), the serial number, the indoor unit's serial, the day installed, the two
warranty dates, which unit on the customer's file it replaced (or "None —
nothing was taken out"), two optional start-up readings and a note. An amber
line says once when the model typed is not the one the proposal named. Under
the fields, "Tick what was done": the checks as tick rows that turn green once
ticked, "Old equipment hauled off" only when a unit was taken out. What is
missing is said in the rose line on the card, all of it at once, and nothing is
saved until it is whole. Once saved, the closeout is a card of its own under
"What now" — "The installation", closed out when and by whom, then the record
in two columns of small grey labels: Installed, Installed on, Warranty, It
replaced, The proposal named (only after a swap), Start-up readings, Checked.
The new unit is on the customer's file with its warranty in green ("Under
warranty: parts until … · labor until …"); the old one stays under it as
"Replaced <day> — …" with no age advice; the quick repair offers the new unit
only, and says in amber that it is under warranty.

Photos on the job file (2026-12-10). From the customer's yes on, a "Photos"
card sits under "What now" (or under "The installation") and above Payments:
the title with one grey line that says how many there are, "Open the job's
page" as a small button at the right, then one row — a three-way switch Before
· Progress · After (the chosen one is the white piece of a grey track) and "Add
photos" as a small button. Under it the newest twelve as a grid of 4:3 tiles,
each with a pill in its corner that carries its caption, or its kind when it
has none (green for After, amber for Progress); a tile opens the photo in a new
tab. What an upload did is said in the card's own green or rose line. In the
closeout form the first row is two small buttons, "Read the plate from a photo"
and "Add photos of the installation", with the count in grey beside them; what
the reader filled in is said in the green line under them, with its confidence,
and every field stays editable. "Year made" takes the free third cell beside
the two warranty dates.

Parts on the job file (2026-12-10, part 3 — piece 1). From the customer's yes
until the parts are taken, a "Parts" card sits under "What now" and above
Photos: the title with one grey line that says where the job stands ("1 of 2
parts on the shelf · 1 to get."), "Open the inventory" as a small button at the
right, a bar that says how many of the parts are on the shelf, then the job's
parts as the proposal's own list — the name with its quantity in grey and, at
the right, the home's pill: green "On the shelf · 3 there", amber "Not on the
shelf" or "To buy for this job", blue "On order", grey "Not on your stock
list". Under the list, small buttons for what can be done now: "Take from
stock", and one "Order from <supplier> · N parts" per supplier. A button that
changes something asks first in the blue-tinted box ("Take 2 part lines from
the shelf for this job?", "Send this order to <supplier> by email?"), and what
it did stays in the card's own green or rose line. Orders on their way are a
second list under a small "On order", each with "Received". The card's badge is
green when nothing waits and amber while something does. Once taken, the pills
say what left the shelf and the one button is "Leftovers back" — a small form,
one field per part that is out. A company with no HVAC stock list gets the
plain list and one button, "Add the standard parts to my stock list" — a whole
stock list in one press, so it asks first, with the number of parts and how it
is undone. On the job list (My HVAC jobs) the jobs that wait are named in an
amber box above the list — "Waiting for parts · 2", one line a job with what is
left ("1 to get · 1 on order").

Parts in pieces, and the Parts step (2026-12-10, part 3 — piece 2). A job whose
parts the stock list counts has a seventh step in the strip, Parts, between
Customer's yes and Work: a grey number before the yes, in hand (blue) while a
part is still to get or on its way — Work is then a grey number, never a second
step in hand —, green once every part is on the shelf or taken, and green on a
finished job whatever the shelf says. Seven markers fit a phone: the labels go
one size down under 400px. While a part is missing the "What now" card says so
before anything else: "Get the parts" when one is still to order, "Waiting for
the parts" when all that is missing is on order, one sentence with what is left
("1 to get · 1 on order") and "Go to the parts" as its filled button — it
changes nothing, it brings the Parts card into view — with "Set the day" beside
it, because the day can be set before the parts are in. A job already on the
calendar keeps its own title and main button and gains one sentence ("Parts are
still missing: …") and the same button unfilled. On the Parts card an order on
its way has two small buttons when more than one unit is still coming: "Part of
it arrived" opens the blue-tinted box "What arrived?" — one number field per
part still on its way, with how many are coming in its label, and "Put them on
the shelf" — and "Received" takes all that is left. After a first arrival the
row lists only what is still coming and says what is in ("1 × Contactor, 2-pole
(2 of 3 in)"), and its button reads "The rest is in". More than is on its way
is refused in a rose line inside that box, right above its button (the card's
own line stands above the list of orders, out of sight on a phone); an order
closes by itself when its last part is in. The order's record keeps each arrival (when, by whom, which parts),
and one rule reads it everywhere ([purchaseOrders](src/lib/purchaseOrders.ts)):
this card and the Inventory page's "Orders on the way" in every trade list only
what is still coming, and "Receive all" there puts only that on the shelf.

Trucks (2026-12-11, part 3 — piece 3;
[hvac-trucks](src/components/v3/hvac-home/hvac-trucks.tsx), styles in the home's
module; admins only for now). The HVAC Stock page has a sixth section after
Stock · Orders · Jobs & proposals · Suppliers · Activity: "Trucks", a pill like
the others with the number of trucks; `?section=trucks` opens it. A title
"Trucks" with one grey line, and "Add a truck" as the small filled button at the
right; with no truck, a dashed empty card ("No truck yet") with the same button.
Each truck is a white card: the truck icon on blue (slate while it is empty),
its name in 800, one grey line ("6 parts of 2 kinds · $184"), and four small
buttons — "Load from the shop", "Count a part", "Rename", "Remove". Under them
the truck's parts, one row a part: the name with the shop's count in grey
("· 3 in the shop"), a blue pill "2 on the truck", then "Back to the shop" and
"Count". A button that changes something asks first in the blue-tinted box
under the list: for loading, the part (a select that offers only what the shop
has, with how many) and "How many"; for a count, the part and "On the truck
now"; one field for bringing back; the name; "Remove <name>?". Loading and
counting keep their box open with its fields cleared — a truck is filled one
part after another — and close with "Done". What was done stays in the card's
green line ("2 × Hot-surface igniter loaded on Truck 1. 3 left in the shop.");
a refusal is said in rose inside the box, right above its button. A truck that
still carries parts cannot be removed: its box says why and has no yes. Counts
are said plainly — the unit only when it is not "each". The shop's shelf stays
the stock list's own count; a truck is a second count beside it
([inventoryTrucks](src/lib/inventoryTrucks.ts)). On the Stock list a row whose
part rides on a truck says so in its grey line ("+2 on trucks"), and what a
truck carries is not shown as short or ordered again. On the job file's Parts
card a part on a truck is on hand: its pill names the place ("On Truck 1 · 2
there"), the card's line says "on hand (1 on the shelf, 1 on a truck)", and
"Take from stock" offers the places as two-line tiles under its question — "The
shop" and each truck that carries one of the job's parts, with what each gives
("2 part lines", "1 part line · 1 not there") — the one that covers the most
chosen, outlined in blue on a blue tint. The question says what comes from
where ("2 from Truck 1 and 1 from the shop's shelf"). Taken parts say where
from ("1 taken from Truck 1"), and leftovers go back to the truck they came
off.

A truck's targets and its refill (2026-12-11, part 3 — piece 3b). A part on a
truck can carry a target: how many the truck should have of it. Its row then
has a second pill beside "2 on the truck" — grey "Target 4" at the target or
over it, amber "Target 4 · 2 to refill" under it. A part with a target stays on
the truck's list at zero: its first pill is grey ("0 on the truck") and it has
no "Back to the shop". Each row has a third small button, "Target" (the target
icon); its box has one field, "Keep on the truck", and empty takes the target
off. "Count a part" has the same field as its third, so a truck's usual load is
set in one go. While any part is under its target the truck's icon is amber,
its grey line ends "· 3 to refill", and the card's first button is the filled
"Refill the truck". Its box asks "Refill <truck> from the shop?", says in one
sentence whether the shop has all of it, and lists each part under target as a
row: the name with "3 under its target" in grey, and a pill — blue "3 from the
shop", amber "1 from the shop · 2 to buy" or "Not in the shop · 2 to buy". Then
"Yes, refill it" (not pressable when the shop has none of it) and "Not now".
One press loads everything the shop has, all of it or none; the card's green
line says how many parts were loaded and how many are still short. A refill
never takes anything off a truck.

Several suppliers for one part (2026-12-11, part 3 — piece 5;
[hvac-part-suppliers](src/components/v3/hvac-home/hvac-part-suppliers.tsx) with
its own style module; admins only for now). On the HVAC Stock page a part's
side sheet has one more panel under its form, set off by a hairline:
"Suppliers of this part" in 800 with one grey line, then a white rounded list.
The first row is the main supplier — the one in the form above, as it always
was — with a blue pill "Main supplier" and a grey line, "no. CT-2P-40 · $22.00
each". Each other supplier is a row of its own: the name, a pill that says how
its price stands against the main one's (green "$2.50 less", amber "$1.00
more", none when a price is not known), a grey line with its own part number,
its price and the day of that price ("price of Dec 10"), and three small
buttons — "Make it the main one", "Change", "Remove". Under the list, "Add
another supplier"; it is greyed, with one grey sentence, when every supplier
the company has is already on the part. A button that changes something asks
first in the blue-tinted box: the supplier on a row of its own, then "Their
part number" and "Their price for one" side by side, to add; the last two to
change; a question for the other two that says what changes and what does not
("The count on your shelf and the part's history do not change"). What was
done stays in the panel's green line; a refusal is said in rose inside the
box. Making another supplier the main one swaps the two, and the form above
opens again on the new one. A price is said for one unit — "$19.50 each",
"$1.20 per ft". On the job file's Parts card each supplier that sells a
missing part has its own order button, the main suppliers' first, each with
what its order comes to at the prices on file ("Order from Northside Supply ·
2 parts · $52.00"); when more than one supplier sells the same part, one grey line says
the buttons are a choice. The question before an order names that supplier's
own part numbers and prices, and the email carries them.

The quick repair (the same design, 2026-12-10;
[hvac-quick-repair](src/components/v3/hvac-home/hvac-quick-repair.tsx), styles
in the home's module; `/dashboard/hvac-estimator/repair`, admins only for now —
the home's "Service / repair" tile). A service call priced on one screen, and
the estimator's own "Service / repair" job underneath: the same menu, rate card
and ledger, so the money is the same to the cent. The band says "Service /
repair" in its pill and "New repair" as the title, with "Full estimator" as a
glass button, the repair's drawing and a violet glow. Two columns, as on the
job file. Left, three cards, each with its number in a filled blue badge. Who
and where: the customer, their service plan in one line ("Comfort Plan · 15%
off · no diagnostic fee"), the address in one field (an amber line asks for the
state when it is missing). The unit: the units on the customer's file as choice
tiles — the plate on one line in 700, where it stands in grey, a round mark in
the corner — then "Another unit" (kind, brand, model, serial, year; it goes on
the customer's file) and "Not known yet"; the chosen one is outlined in blue on
a blue tint and its mark is filled. The work: a search box and a group select,
then the shop's tasks group by group under small blue headings — a row is one
button: a round mark with a plus, the task in 700 with its labor and part in
grey under it, the price at the right; picked, the mark fills green with a tick
and the row tints green. Right, sticky: "The price", tinted like the job file's
"What now" — each task's labor (said as labor) with its part under it, Before
tax on a blue band, the member's percent and what is left when the customer is
on a plan, a green line when the plan covers the diagnostic, an amber one when
the rule says a repair is money into an old unit, and one filled button, "Make
the job", the full width of the card. Under it, in grey: what the button does,
and that nothing is sent to the customer.
