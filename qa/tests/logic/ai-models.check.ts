// THE MOVE OFF THE MODELS OPENAI IS SHUTTING DOWN (2026-11-25): the retirement table, the days left, what a newer
// model is sent, which model reads pictures, and THE SWITCH — whose requests the new model answers. Pure rules plus
// the source of the call sites; no model call, no database.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ai-models.check.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  GROUP_DATE,
  GROUP_TARGETS,
  MODEL_GROUPS,
  NAMED_USES,
  NEW_MAIN_MODELS,
  PICTURE_MODEL,
  SWITCH_BEFORE,
  cleanSwitch,
  daysLeft,
  effortFor,
  isGone,
  modelOnTheDay,
  isGpt5Class,
  isGpt6,
  pickModel,
  pictureModelFor,
  readableDate,
  retirementFor,
  switchAsksWho,
  type ModelSwitch,
} from "../../../src/lib/sdk/openaiModels";
import { getOpenAIModel, getVisionModel, resolveOpenAIModel, resolveVisionModel, samplingOptions } from "../../../src/lib/sdk/openai";

let bad = 0;
let n = 0;
const check = (name: string, ok: boolean, detail = "") => {
  n++;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
};
const src = (f: string) => readFileSync(f, "utf8");

// ── The retirement table ────────────────────────────────────────────────────────────────────────────────────────
check("gpt-4.1 (what production runs on) stops on 2027-01-14 and moves to gpt-6-luna", retirementFor("gpt-4.1")?.date === "2027-01-14" && retirementFor("gpt-4.1")?.to === "gpt-6-luna");
check("gpt-4o, its mini and their dated snapshots stop the same day", ["gpt-4o", "gpt-4o-mini", "gpt-4o-2024-08-06", "gpt-4o-2024-11-20", "gpt-4o-mini-2024-07-18", "gpt-4.1-2025-04-14", "gpt-4.1-mini"].every((m) => retirementFor(m)?.date === "2027-01-14"));
check("the speaking voice stops first, on 2027-01-06", retirementFor("gpt-4o-mini-tts")?.date === "2027-01-06" && retirementFor("tts-1")?.group === "voice" && retirementFor("tts-1-hd")?.date === "2027-01-06");
check("the live voice models stop on 2027-01-20, each to its own replacement", retirementFor("gpt-realtime-mini")?.to === "gpt-realtime-2.1-mini" && retirementFor("gpt-realtime")?.to === "gpt-realtime-2.1" && retirementFor("gpt-realtime-mini")?.date === "2027-01-20");
check("the listening models stop on 2027-02-26 and move to gpt-transcribe", ["whisper-1", "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe-2025-12-15"].every((m) => retirementFor(m)?.date === "2027-02-26" && retirementFor(m)?.to === "gpt-transcribe"));
check("the replacements are not on the list themselves", ["gpt-6-luna", "gpt-6.1-sol", "gpt-6-astra", "gpt-realtime-2.1-mini", "gpt-realtime-2.1", "gpt-transcribe", "gpt-live-transcribe", "gpt-audio-1.5"].every((m) => retirementFor(m) === null));
check("a name that only starts like a retiring one is not caught (gpt-4.1-nano, gpt-4o-mini-transcribe is ears not main)", retirementFor("gpt-4.1-nano") === null && retirementFor("gpt-4o-mini-transcribe")?.group === "ears" && retirementFor("") === null && retirementFor(null) === null);

// ── Days left ───────────────────────────────────────────────────────────────────────────────────────────────────
check("50 days from Nov 25 to Jan 14", daysLeft("2027-01-14", new Date("2026-11-25T18:00:00Z")) === 50);
check("0 on the day itself, whatever the hour; negative after", daysLeft("2027-01-14", new Date("2027-01-14T00:00:01Z")) === 0 && daysLeft("2027-01-14", new Date("2027-01-14T23:59:00Z")) === 0 && daysLeft("2027-01-14", new Date("2027-01-15T00:00:01Z")) === -1);
check("a model is gone only after its last day", !isGone("gpt-4.1", new Date("2027-01-14T12:00:00Z")) && isGone("gpt-4.1", new Date("2027-01-15T00:00:01Z")) && !isGone("gpt-6-luna", new Date("2030-01-01T00:00:00Z")));
check("the date reads as a person writes it", readableDate("2027-01-06") === "Jan 6, 2027" && readableDate("2027-02-26") === "Feb 26, 2027");
check("each group's day is the day its first model stops", GROUP_DATE.voice === "2027-01-06" && GROUP_DATE.main === "2027-01-14" && GROUP_DATE.calls === "2027-01-20" && GROUP_DATE.ears === "2027-02-26" && MODEL_GROUPS.map((g) => g.id).join() === "voice,main,calls,ears");

// ── What a newer model is sent ──────────────────────────────────────────────────────────────────────────────────
check("gpt-6 with a tool: thinking off (Chat Completions refuses the tool otherwise)", effortFor("gpt-6-luna", { tools: true }) === "none" && effortFor("gpt-6.1-sol", { tools: true }) === "none");
check("gpt-6 without a tool: thinks briefly, not at its default", effortFor("gpt-6-luna") === "low" && effortFor("gpt-6.1-sol") === "low");
check("every other model is told nothing new", effortFor("gpt-4.1") === null && effortFor("gpt-5") === null && effortFor("o3", { tools: true }) === null);
check("which prompt a model gets is not what it is sent: gpt-6 is not the gpt-5 class", isGpt5Class("gpt-5") && isGpt5Class("o3") && !isGpt5Class("gpt-6-luna") && !isGpt5Class("gpt-4.1") && isGpt6("gpt-6-luna") && !isGpt6("gpt-5"));
const smart = src("src/lib/estimate/smartRun.ts");
check("the Smart estimate: the trade rules ride with every model but the gpt-5 class — gpt-6 gets what gpt-4.1 gets", /const reasoningModel = isGpt5Class\(model\)/.test(smart) && /withTradeRules: !reasoningModel && !plan/.test(smart));
check("the Smart estimate sends its temperature and seed through samplingOptions, for the model it names", /\.\.\.\(await samplingOptions\(0, 42, \{ model \}\)\)/.test(smart) && !/temperature: 0, seed: 42/.test(smart));
const engine = src("src/lib/assistant/engine.ts");
check("the Operator's engine before: a gpt-6 model is handed its tools with its thinking off", /isGpt6\(resolved\) \? brainOptions\(resolved\)/.test(engine));

// ── Pictures ────────────────────────────────────────────────────────────────────────────────────────────────────
check("a small tier hands pictures to the larger model; a full one reads its own", pictureModelFor("gpt-6-luna") === PICTURE_MODEL && pictureModelFor("gpt-4.1-mini") === PICTURE_MODEL && pictureModelFor("gpt-6.1-sol") === "gpt-6.1-sol" && pictureModelFor("gpt-4.1") === "gpt-4.1");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
const syncReaders = walk("src").filter((f) => !/lib\/sdk\/(openai|modelReport)\.ts$/.test(f) && /[^.\w]getVisionModel\(/.test(src(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")));
check("no call reads a picture with the server's model: each asks resolveVisionModel, which follows the switch", syncReaders.length === 0, syncReaders.join(", "));
const old4o = walk("src").filter((f) => /["'`]gpt-4o["'`]/.test(src(f)) && !/paidApiCosts|openaiModels/.test(f));
check("nothing falls back to gpt-4o by name any more", old4o.length === 0, old4o.join(", "));

// ── The switch ──────────────────────────────────────────────────────────────────────────────────────────────────
const sw = (mode: ModelSwitch["mode"], model: ModelSwitch["model"] = "gpt-6-luna"): ModelSwitch => ({ mode, model, by: null, at: null });
check("off: everyone runs on the model before, admins too", pickModel("gpt-4.1", sw("before"), { admin: true, available: true }) === "gpt-4.1");
check("admins only: an admin's request runs on the new model", pickModel("gpt-4.1", sw("admins"), { admin: true, available: true }) === "gpt-6-luna");
check("admins only: a contractor's request stays where it was", pickModel("gpt-4.1", sw("admins"), { admin: false, available: true }) === "gpt-4.1");
check("everyone: every request runs on the new model", pickModel("gpt-4.1", sw("everyone"), { admin: false, available: true }) === "gpt-6-luna" && pickModel("gpt-4.1", sw("everyone", "gpt-6.1-sol"), { admin: false, available: true }) === "gpt-6.1-sol");
check("a model this key may not call never replaces one that works", pickModel("gpt-4.1", sw("everyone"), { admin: true, available: false }) === "gpt-4.1" && pickModel("gpt-4.1", sw("admins"), { admin: true, available: false }) === "gpt-4.1");
check("the session is read only while the switch says admins only", switchAsksWho(sw("admins"), "gpt-4.1") && !switchAsksWho(sw("everyone"), "gpt-4.1") && !switchAsksWho(sw("before"), "gpt-4.1") && !switchAsksWho(sw("admins"), "gpt-6-luna"));
check("a stored switch nobody can read is off", cleanSwitch(null).mode === "before" && cleanSwitch("x").mode === "before" && cleanSwitch({ mode: "all", model: "gpt-9" }).mode === "before" && cleanSwitch({ mode: "all", model: "gpt-9" }).model === "gpt-6-luna");
check("a stored switch keeps its mode, model, who and when", JSON.stringify(cleanSwitch({ mode: "admins", model: "gpt-6.1-sol", by: " Founder ", at: "2026-11-25T10:00:00.000Z", extra: 1 })) === JSON.stringify({ mode: "admins", model: "gpt-6.1-sol", by: "Founder", at: "2026-11-25T10:00:00.000Z" }));
check("the switch may name only the two new models", NEW_MAIN_MODELS.join() === "gpt-6-luna,gpt-6.1-sol" && SWITCH_BEFORE.mode === "before");
const core = src("src/lib/sdk/openai.ts");
check("a switch that cannot be read is the last one that could (a database blip never moves a model)", /let value = switchSeen\?\.value \?\? SWITCH_BEFORE;/.test(core));
check("the switch is read wherever there is a database: production's POSTGRES_URL as well as a stand's DATABASE_URL", /if \(!process\.env\.DATABASE_URL && !process\.env\.POSTGRES_URL\) return SWITCH_BEFORE;/.test(core) && /env\("POSTGRES_URL"\)/.test(src("prisma/schema.production.prisma")) && /env\("DATABASE_URL"\)/.test(src("prisma/schema.prisma")));
check("the default is the named replacement, and a refused model hands over to it", /const DEFAULT_MODEL = "gpt-6-luna";/.test(core) && /noteRefusedModel/.test(core) && /modelOverride = DEFAULT_MODEL;/.test(core));
const act = src("src/actions/aiModels.ts");
// (2026-12-09: five calls — the voice switch and "hear the new voice" joined; each still asks the gate first)
check("every admin call asks the admin gate first", (act.match(/^export async function /gm) ?? []).length === 5 && (act.match(/await requirePlatformAdmin\(\)/g) ?? []).length === (act.match(/^export async function /gm) ?? []).length);
check("turning the new model on asks the API first; a no or no answer changes nothing", /if \(raw\.mode !== "before"\)/.test(act) && /access === "no"/.test(act) && /access === "unknown"/.test(act));
check("the paid check is rate-limited", /enforceRateLimit\(`ai-model-check:/.test(act));

// ── The admin page says only what the code does ─────────────────────────────────────────────────────────────────
// (2026-12-09) The live voice the app itself opens — the AI desk's test call, the Operator's live voice — moves to the
// replacement OpenAI names ON its shut-down day, as the phone server does (voice/models.mjs); a staying model never moves.
check("a live model is asked for until its shut-down day, and its replacement from that day", modelOnTheDay("gpt-realtime-mini", new Date("2027-01-19T23:00:00Z")) === "gpt-realtime-mini" && modelOnTheDay("gpt-realtime-mini", new Date("2027-01-20T08:00:00Z")) === "gpt-realtime-2.1-mini" && modelOnTheDay("gpt-realtime", new Date("2027-02-01T00:00:00Z")) === "gpt-realtime-2.1" && modelOnTheDay("gpt-realtime-2.1-mini", new Date("2027-03-01T00:00:00Z")) === "gpt-realtime-2.1-mini");
check("…the test call and the Operator's live voice ask for it that way", /modelOnTheDay\(process\.env\.VOICE_MODEL\?\.trim\(\) \|\| DEFAULT_VOICE_MODEL, new Date\(\)\)/.test(src("src/actions/aiDesk.ts")) && /modelOnTheDay\(process\.env\.OPERATOR_VOICE_MODEL/.test(src("src/app/api/assistant/live/route.ts")));
check("the admin page reads the phone server's own model and its key's access (build 6)", /readVoiceServerModels\(\)/.test(src("src/lib/sdk/modelReport.ts")) && /models: m \}/.test(src("voice/server.mjs")) && /export const BUILD = 6;/.test(src("voice/server.mjs")));
const wrong = NAMED_USES.filter((u) => !src(u.file).includes(`"${u.model}"`));
check(`each use the page lists still names that model in its file (${NAMED_USES.length} uses)`, wrong.length === 0, wrong.map((u) => `${u.file}: ${u.model}`).join(", "));
check("every listed use is of a model that is going", NAMED_USES.every((u) => retirementFor(u.model)?.group === u.group));
check("every group has replacements to ask the API about, none of them retiring", MODEL_GROUPS.every((g) => GROUP_TARGETS[g.id].length > 0 && GROUP_TARGETS[g.id].every((m) => retirementFor(m) === null)));
const page = src("src/components/v3/admin-ai-models/ai-models-content.tsx");
check("the page is in the admin console, behind the admin gate", /await requirePlatformAdmin\(\)/.test(src("src/app/(admin)/admin/ai-models/page.tsx")) && /href: "\/admin\/ai-models"/.test(src("src/components/v3/admin-shell/admin-nav.ts")));
check("the button that spends money says so", /Check the new model \(costs under 1 cent\)/.test(page));

// ── The same rules, through the server's own functions (no key, no database: nothing is asked) ──────────────────
const env = (set: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(set)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
};
(async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  env({ OPENAI_MODEL: "gpt-4.1", OPENAI_VISION_MODEL: undefined });
  check("production's setting today: words and pictures on gpt-4.1, as before", getOpenAIModel() === "gpt-4.1" && getVisionModel() === "gpt-4.1" && (await resolveOpenAIModel()) === "gpt-4.1" && (await resolveVisionModel()) === "gpt-4.1");
  check("a caller's own picture model still wins", (await resolveVisionModel("gpt-6-astra")) === "gpt-6-astra");
  check("gpt-4.1 is sent its temperature and seed, and no thinking level", JSON.stringify(await samplingOptions(0, 42)) === JSON.stringify({ temperature: 0, seed: 42 }));
  check("gpt-6 is sent no temperature, a brief thinking level — and none at all with a tool", JSON.stringify(await samplingOptions(0, 42, { model: "gpt-6-luna" })) === JSON.stringify({ reasoning_effort: "low" }) && JSON.stringify(await samplingOptions(0.2, undefined, { model: "gpt-6-luna", tools: true })) === JSON.stringify({ reasoning_effort: "none" }));
  check("gpt-5 is sent nothing, as before", JSON.stringify(await samplingOptions(0.2, 42, { model: "gpt-5" })) === "{}");
  check("a picture call names its own model's options, not the text model's", JSON.stringify(await samplingOptions(0, undefined, { model: "gpt-6.1-sol" })) === JSON.stringify({ reasoning_effort: "low" }));
  console.log(bad ? `\n${bad} of ${n} check(s) FAILED` : `\nall ${n} checks passed`);
  process.exit(bad ? 1 : 0);
})().catch((err) => {
  console.log(`FAIL the check threw — ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
