// Which OpenAI model answers the phone (build 6, ./models.mjs): the one set until its last day, then the replacement;
// whether the key may call the replacement is asked and reported, never acted on by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askAccess, createModelWatch, pastLastDay, pickVoiceModel } from "../models.mjs";

const BEFORE = new Date("2026-12-09T20:00:00Z");
const LAST = new Date("2027-01-20T00:00:00Z");

test("the model set answers until its last day, whatever OpenAI says about the replacement", () => {
  for (const access of ["yes", "no", "unknown"]) {
    const p = pickVoiceModel({ access, now: BEFORE, oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" });
    assert.equal(p.model, "gpt-realtime-mini");
  }
  assert.equal(pickVoiceModel({ access: "yes", now: BEFORE, oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" }).why, "ready-to-try");
  assert.equal(pickVoiceModel({ access: "no", now: BEFORE, oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" }).why, "no-access");
  assert.equal(pickVoiceModel({ access: "unknown", now: BEFORE, oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" }).why, "not-asked");
});

test("on the old model's last day the replacement answers, even with no access said", () => {
  assert.equal(pastLastDay(LAST), true);
  assert.equal(pastLastDay(new Date("2027-01-19T23:59:59Z")), false);
  const p = pickVoiceModel({ access: "no", now: LAST, oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" });
  assert.deepEqual(p, { model: "gpt-realtime-2.1-mini", why: "old-gone" });
});

test("set to the replacement on Fly: it answers now", () => {
  assert.deepEqual(pickVoiceModel({ access: "unknown", now: BEFORE, oldModel: "gpt-realtime-2.1-mini", nextModel: "gpt-realtime-2.1-mini" }), { model: "gpt-realtime-2.1-mini", why: "set" });
});

test("asking OpenAI: 200 yes, 404 / 403 no, anything else or a failure unknown — the key in the header only", async () => {
  const seen = [];
  const fake = (status) => async (url, init) => {
    seen.push({ url, auth: init.headers.Authorization });
    return { ok: status >= 200 && status < 300, status };
  };
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "sk-x", fetchImpl: fake(200) }), "yes");
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "sk-x", fetchImpl: fake(404) }), "no");
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "sk-x", fetchImpl: fake(403) }), "no");
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "sk-x", fetchImpl: fake(500) }), "unknown");
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "sk-x", fetchImpl: async () => { throw new Error("offline"); } }), "unknown");
  assert.equal(await askAccess("gpt-realtime-2.1-mini", { key: "", fetchImpl: fake(200) }), "unknown");
  assert.equal(seen[0].url, "https://api.openai.com/v1/models/gpt-realtime-2.1-mini");
  assert.equal(seen[0].auth, "Bearer sk-x");
});

test("the watch: reports a yes, keeps it through a blip, never moves the call off the model set", async () => {
  const answers = ["no", "yes", "unknown"];
  const lines = [];
  const w = createModelWatch({ ask: async () => answers.shift() ?? "unknown", now: () => BEFORE, log: (l) => lines.push(l), oldModel: "gpt-realtime-mini", nextModel: "gpt-realtime-2.1-mini" });
  assert.equal(w.state().access, "unknown");
  await w.refresh();
  assert.equal(w.state().access, "no");
  assert.equal(w.current(), "gpt-realtime-mini");
  await w.refresh();
  assert.equal(w.state().access, "yes");
  assert.equal(w.state().why, "ready-to-try");
  assert.equal(w.current(), "gpt-realtime-mini");
  await w.refresh();
  assert.equal(w.state().access, "yes", "an unknown answer keeps the last one");
  assert.ok(lines.some((l) => /may now call gpt-realtime-2\.1-mini — ready to try/.test(l)), lines.join(" | "));
  const s = w.state();
  assert.equal(s.before, "gpt-realtime-mini");
  assert.equal(s.next, "gpt-realtime-2.1-mini");
  assert.equal(s.beforeEnds, "2027-01-20");
  assert.ok(s.askedAt);
});
