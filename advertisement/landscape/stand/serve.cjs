// next start -p $PORT over $STAND/$DBNAME (a copy of dev.db), own distDir $DIST — the landscape film's stand
// (defaults: 4111, .cache/lawn-rec/rec.db, .next-lawnrec-prod).
// Nothing billed leaves the stand: the server's Google key is blanked (the address is placed by the Census
// geocoder, free), so is ReportAll (the lot comes from the app's own parcel cache), and the build has no browser map
// key (the yard is drawn on the USDA aerial photo the estimator measures from). The photo (USDA NAIP through the
// Planetary Computer), the tree heights, the building outlines (USA Structures) and the slope (USGS 3DEP) are public
// and free. Stripe, mail, SMS, Meta, PostHog, Sentry are blanked.
const ROOT = "C:/Projects/JobFlex-v3-copy";
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const PORT = process.env.PORT || "4111", DIST = process.env.DIST || ".next-lawnrec-prod", STAND = process.env.STAND || ".cache/lawn-rec", DBNAME = process.env.DBNAME || "rec.db";
const env = { ...process.env };
for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) { const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/); if (m) delete env[m[1]]; }
Object.assign(env, {
  NODE_ENV: "production", JOBFLEX_DIST_DIR: DIST, AUTH_TRUST_HOST: "true", DATABASE_URL: `file:${ROOT}/${STAND}/${DBNAME}`,
  NEXTAUTH_URL: `http://localhost:${PORT}`, NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
  STRIPE_SECRET_KEY: "", STRIPE_SECRET_KEY_TEST: "", RESEND_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", SMTP_PASSWORD: "",
  META_CAPI_ACCESS_TOKEN: "", TWILIO_AUTH_TOKEN: "", TWILIO_ACCOUNT_SID: "", NEXT_PUBLIC_POSTHOG_KEY: "", SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: "",
  GOOGLE_MAPS_API_KEY: "", NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: "",
  REPORTALL_CLIENT_KEY: "",
  OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "",
});
fs.mkdirSync(path.join(ROOT, STAND), { recursive: true });
const out = fs.openSync(path.join(ROOT, STAND, "server.log"), "a");
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT], { cwd: ROOT, env, stdio: ["ignore", out, out], detached: true });
child.unref();
console.log("pid", child.pid);
