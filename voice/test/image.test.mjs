// The image Fly runs (Dockerfile) holds every module the server is made of. 2026-12-09: build 6 added ./models.mjs and
// the Dockerfile still copied call.mjs and server.mjs by name — that image would not have started, and the AI desk
// would have stopped answering. Caught before the deploy; this keeps it caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");

/** The local modules a file imports ("./x.mjs"), and theirs, from server.mjs down. */
function modulesOf(start) {
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of read(f).matchAll(/from\s+"\.\/([^"]+\.mjs)"/g)) visit(m[1]);
  };
  visit(start);
  return [...seen];
}

/** The files the Dockerfile's COPY lines put in the image (a `*.mjs` takes every .mjs at the top of voice/). */
function copied() {
  const out = new Set();
  const top = readdirSync(root).filter((f) => f.endsWith(".mjs"));
  for (const line of read("Dockerfile").split("\n")) {
    const m = /^COPY\s+(.+?)\s+\.\/?\s*$/.exec(line.trim());
    if (!m) continue;
    for (const part of m[1].split(/\s+/)) {
      if (part === "*.mjs") top.forEach((f) => out.add(f));
      else out.add(part);
    }
  }
  return out;
}

test("every module the server imports is copied into the image", () => {
  const need = modulesOf("server.mjs");
  const have = copied();
  assert.ok(need.includes("models.mjs") && need.includes("call.mjs"), need.join(", "));
  const missing = need.filter((f) => !have.has(f));
  assert.deepEqual(missing, [], `not in the image: ${missing.join(", ")}`);
});

test("the model in use is set in fly.toml, the replacement is not set by surprise", () => {
  const toml = read("fly.toml");
  assert.match(toml, /^\s*VOICE_MODEL\s*=\s*"gpt-realtime[^"]*"/m);
  assert.doesNotMatch(toml, /VOICE_MODEL_NEXT/);
});
