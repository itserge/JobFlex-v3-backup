// next start -p $PORT over $STAND/$DBNAME (a copy of dev.db), own distDir $DIST — the remodel film's stand
// (defaults: 4137, .cache/remodel-rec/rec.db, .next-remodelrec-prod).
// Nothing paid is reachable: every external key is blanked (AI, maps, imagery, parcels, Stripe, mail, SMS, Meta, PostHog,
// PayPal, Square, Blob) — the remodel walk needs none of them.
const ROOT = "C:/Projects/JobFlex-v3-copy";
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const PORT = process.env.PORT || "4137", DIST = process.env.DIST || ".next-remodelrec-prod", STAND = process.env.STAND || ".cache/remodel-rec", DBNAME = process.env.DBNAME || "rec.db";
const env = { ...process.env };
for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) { const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/); if (m) delete env[m[1]]; }
Object.assign(env, {
  NODE_ENV: "production", JOBFLEX_DIST_DIR: DIST, AUTH_TRUST_HOST: "true", DATABASE_URL: `file:${ROOT}/${STAND}/${DBNAME}`,
  NEXTAUTH_URL: `http://localhost:${PORT}`, NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
  STRIPE_SECRET_KEY: "", STRIPE_SECRET_KEY_TEST: "", RESEND_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", SMTP_PASSWORD: "",
  META_CAPI_ACCESS_TOKEN: "", TWILIO_AUTH_TOKEN: "", TWILIO_ACCOUNT_SID: "", NEXT_PUBLIC_POSTHOG_KEY: "",
  REPORTALL_CLIENT_KEY: "", REGRID_API_KEY: "", OPENAI_API_KEY: "", FAL_KEY: "", SERPAPI_API_KEY: "", CENSUS_API_KEY: "",
  GOOGLE_MAPS_API_KEY: "", NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: "", EAGLEVIEW_CLIENT_ID: "", EAGLEVIEW_CLIENT_SECRET: "",
  PAYPAL_CLIENT_ID: "", PAYPAL_CLIENT_SECRET: "", SQUARE_ACCESS_TOKEN: "", BLOB_READ_WRITE_TOKEN: "", BLOB_PRIVATE_READ_WRITE_TOKEN: "",
  NEXT_PUBLIC_META_PIXEL_ID: "", GMAIL_OAUTH_CLIENT_ID: "", GMAIL_OAUTH_CLIENT_SECRET: "", POSTHOG_PERSONAL_API_KEY: "",
});
const out = fs.openSync(path.join(ROOT, STAND, "server.log"), "a");
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT], { cwd: ROOT, env, stdio: ["ignore", out, out], detached: true });
child.unref();
console.log("pid", child.pid);
