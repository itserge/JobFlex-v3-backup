/* THE FIRST SCREEN'S DEMO FILMS (2026-10-19). One per estimator the ads
   sell — HVAC, roof, fence, lawn & landscape, the Remodeler, and the Deck Studio's — each recorded from the real app
   (advertisement/hvac, advertisement/roof, advertisement/fence, advertisement/landscape, advertisement/remodel), silent,
   "Real product demo · address to proposal in under a minute" (the three
   estimator films run 40–44 s). Two cuts per
   film: 16:9 for a desk (≥ 640 px, inside the app frame) and 4:5 for a
   phone (the column's full width), each as MP4 first and WebM second, and
   one poster per cut — the poster is the first screen's largest paint, the
   film plays over it once it has frames.

   A landing names its film in landing-variants (`film`); demo-film.tsx
   plays it in the hero shot's place. The files sit in public/landing-e/ —
   no file check: the page is rendered per request and on Vercel the server
   function does not carry public/, so a check would say "no film" in
   production while the files sit on the CDN. */

export type DemoFilmKey = "hvac" | "roof" | "fence" | "landscape" | "remodel" | "deck";

/** `mp4Type` / `webmType`: the <source> types with their codecs, so a browser
 *  skips a file it cannot decode instead of choosing it and stalling. */
type Cut = { webm: string; mp4: string; poster: string; mp4Type: string; webmType: string };

export type DemoFilm = {
  /** ≥ 640 px. */
  desk: Cut;
  /** < 640 px. */
  phone: Cut;
  /** The app frame's address line: the page the film was recorded on. */
  path: string;
  /** The frame's ground while the poster loads — the recorded page's own. */
  body: string;
  /** What the film shows, for a screen reader. */
  label: string;
  /** The line over it, when not DEMO_CAPTION; null: no line. */
  caption?: string | null;
  /** false: the app frame without its address bar. */
  bar?: false;
  /** Plays even for a visitor who asked for reduced motion (no ▶ for them). */
  playAlways?: true;
};

/* The codecs as the files carry them (render-demo.js: x264 High, libvpx-vp9),
   read off each MP4's avcC box: the 16:9 cut is High 5.1 (avc1.640033), the
   4:5 cut High 5.0 (avc1.640032), the same for the three estimator films;
   the deck film's are High 3.1 / 3.2 (its entry below). A re-render
   at another size or level changes them — read them again. */
const WEBM_TYPE = 'video/webm; codecs="vp9"';
const cuts = (name: string, deskAvc = "640033", phoneAvc = "640032") => ({
  desk: { webm: `/landing-e/${name}-demo-16x9.webm`, mp4: `/landing-e/${name}-demo-16x9.mp4`, poster: `/landing-e/${name}-demo-poster-16x9.webp`, mp4Type: `video/mp4; codecs="avc1.${deskAvc}"`, webmType: WEBM_TYPE },
  phone: { webm: `/landing-e/${name}-demo-4x5.webm`, mp4: `/landing-e/${name}-demo-4x5.mp4`, poster: `/landing-e/${name}-demo-poster-4x5.webp`, mp4Type: `video/mp4; codecs="avc1.${phoneAvc}"`, webmType: WEBM_TYPE },
});

export const DEMO_FILMS: Record<DemoFilmKey, DemoFilm> = {
  hvac: {
    ...cuts("hvac"),
    path: "www.jobflex.app/dashboard/hvac-estimator",
    body: "#f2f0eb",
    label: "JobFlex HVAC estimator: an address becomes a load, a sized system, priced lines and a proposal",
  },
  roof: {
    ...cuts("roof"),
    path: "www.jobflex.app/dashboard/roof-estimator",
    body: "#e9eae6",
    label: "JobFlex roof estimator: an address becomes a measured roof, priced materials and labor and a proposal",
  },
  fence: {
    ...cuts("fence"),
    path: "www.jobflex.app/dashboard/fence-estimator",
    body: "#20222a",
    label: "JobFlex fence estimator: an address becomes the lot line, a drawn fence with gates, a price and a proposal",
  },
  /* The lawn & landscape estimator (advertisement/landscape, 2026-11-17): the address, the lawn, a bed
     and ground to clear traced on the aerial photo, a one-time job priced, sent, the client's copy. Its
     4:5 cut is the phone's screen (390 × 650 CSS px) in the middle of the frame — the codecs read off
     both files' avcC as the estimator films' (High 5.1 / High 5.0). */
  landscape: {
    ...cuts("landscape"),
    path: "www.jobflex.app/dashboard/lawn-estimator",
    body: "#f2f0eb",
    label: "JobFlex lawn and landscape estimator: an address becomes the yard on the aerial photo, the lawn, a bed and ground to clear traced, a priced job and a proposal",
  },
  /* The Remodeler's walk (advertisement/remodel, 2026-11-17): Projects → Remodeler, a new remodel, the kitchen
     template, the cabinets' allowance and the client's pick, the proposal, the client's signature, the change order
     for the overage and her approval — 44 s on a desk, 40 s on a phone, the estimator films' caps and codecs. */
  remodel: {
    ...cuts("remodel"),
    path: "www.jobflex.app/dashboard/projects",
    body: "#f2f0eb",
    label: "JobFlex Remodeler: a new kitchen remodel laid out from a template, a pick against its allowance, a proposal the client signs and a change order she approves",
    caption: "Real product demo · new remodel to signed change order",
  },
  /* The Deck Studio's 87-second walk-through (advertisement/deck-demo-90),
     in the hero since 2026-10-19. Re-encoded for the first screen: two-pass
     x264 at 400 kb/s (16:9 1280×720 High 3.1, 4:5 864×1080 High 3.2 — 4.4 MB
     each) and VP9 at 290 kb/s (3.2 MB); posters 54 / 57 KB. */
  deck: {
    ...cuts("deck", "64001f", "640020"),
    path: "www.jobflex.app/dashboard/deck-estimator",
    body: "#efeee9",
    label: "JobFlex Deck Studio: a deck laid out, sized, framed to code in 3D, railed, roofed, priced and sent as a proposal",
    // Owner, 2026-11-15: no line over it, no address bar, and it plays by itself for everyone.
    caption: null,
    bar: false,
    playAlways: true,
  },
};

/** The line over every film. */
export const DEMO_CAPTION = "Real product demo · address to proposal in under a minute";

/** The one media query both the poster and the film switch on. */
export const DEMO_DESK_MEDIA = "(min-width: 640px)";
/** Its exact complement, for the phone copy's <source>s. */
export const DEMO_PHONE_MEDIA = "not all and (min-width: 640px)";
