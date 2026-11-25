// A STAND-IN FOR OPENAI — for qa/walks/ai-models.walk.ts (Admin → AI models, 2026-11-25). Never production.
//
// It keeps the two rules the gpt-6 family's page states, so a request JobFlex would have refused in production is
// refused here too: a gpt-6 model takes no temperature and no seed, and over Chat Completions it calls a tool only
// with reasoning_effort "none". It answers the three shapes the page's check sends (a schema, a tool, a picture) and
// SmartHelp's question, and it writes every chat request down so the walk can see which model was asked.
//
//   GET  /v1/models/<id>          200, or 404 model_not_found for a model the walk said this key may not call
//   POST /v1/chat/completions     the answers above
//   POST /__fake/no               { models: ["…"] } — the models this key may not call (replaces the list)
//   GET  /__fake/log              the chat requests so far;  POST /__fake/reset empties it
//
//   AI_FAKE_PORT=4612 npx tsx qa/fixtures/ai-models-fake-openai.ts
import http from "node:http";

type Part = { type?: string };
type Msg = { role?: string; content?: string | Part[] };
type Body = { model?: string; temperature?: number; seed?: number; reasoning_effort?: string; tools?: unknown[]; response_format?: { type?: string; json_schema?: { name?: string } }; messages?: Msg[] };
type Seen = { at: string; model: string; temperature: boolean; seed: boolean; effort: string | null; tools: boolean; format: string | null; picture: boolean; refused: string | null };

const PORT = Number(process.env.AI_FAKE_PORT || 4612);
let no = new Set<string>();
let log: Seen[] = [];

const send = (res: http.ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
};
const refuse = (res: http.ServerResponse, status: number, message: string, code: string) => send(res, status, { error: { message, type: "invalid_request_error", param: null, code } });

const completion = (model: string, message: Record<string, unknown>, finish: string) => ({
  id: "chatcmpl-stand",
  object: "chat.completion",
  created: Math.floor(Date.now() / 1000),
  model,
  choices: [{ index: 0, message: { role: "assistant", refusal: null, ...message }, finish_reason: finish, logprobs: null }],
  usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
});

const smartHelp = JSON.stringify({
  language: "en",
  kind: "steps",
  title: "Here's how to set up the AI desk",
  steps: [{ text: "Open AI desk setup and press Describe your business.", open: "/dashboard/phone?tab=settings&step=business" }],
  note: null,
  confidence: 90,
});

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = req.url ?? "";
      if (req.method === "POST" && url === "/__fake/no") {
        no = new Set(((JSON.parse(raw || "{}") as { models?: string[] }).models ?? []).map(String));
        return send(res, 200, { no: [...no] });
      }
      if (req.method === "POST" && url === "/__fake/reset") {
        log = [];
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && url === "/__fake/log") return send(res, 200, log);
      if (req.method === "GET" && url.startsWith("/v1/models/")) {
        const id = decodeURIComponent(url.slice("/v1/models/".length));
        if (no.has(id)) return refuse(res, 404, `The model \`${id}\` does not exist or you do not have access to it.`, "model_not_found");
        return send(res, 200, { id, object: "model", created: 0, owned_by: "stand" });
      }
      if (req.method === "POST" && url.startsWith("/v1/chat/completions")) {
        const body = JSON.parse(raw || "{}") as Body;
        const model = body.model ?? "";
        const picture = (body.messages ?? []).some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url"));
        const seen: Seen = { at: new Date().toISOString(), model, temperature: body.temperature !== undefined, seed: body.seed !== undefined, effort: body.reasoning_effort ?? null, tools: !!body.tools?.length, format: body.response_format?.type ?? null, picture, refused: null };
        log.push(seen);
        const stop = (status: number, message: string, code: string) => {
          seen.refused = message;
          console.log(seen.at, "REFUSED", model, message);
          return refuse(res, status, message, code);
        };
        if (no.has(model)) return stop(404, `The model \`${model}\` does not exist or you do not have access to it.`, "model_not_found");
        if (/^gpt-6/.test(model)) {
          if (seen.temperature) return stop(400, "Unsupported parameter: 'temperature' is not supported with this model.", "unsupported_parameter");
          if (seen.seed) return stop(400, "Unsupported parameter: 'seed' is not supported with this model.", "unsupported_parameter");
          if (seen.tools && seen.effort !== "none") return stop(400, "Function calling over Chat Completions needs reasoning_effort set to none for this model.", "unsupported_value");
        } else if (seen.effort) {
          return stop(400, "Unsupported parameter: 'reasoning_effort' is not supported with this model.", "unsupported_parameter");
        }
        console.log(seen.at, model, seen.tools ? "tool" : picture ? "picture" : (body.response_format?.json_schema?.name ?? seen.format ?? "text"), `effort=${seen.effort ?? "-"}`);
        if (seen.tools) return send(res, 200, completion(model, { content: null, tool_calls: [{ id: "call_stand", type: "function", function: { name: "find_client", arguments: JSON.stringify({ name: "Maria Lopez" }) } }] }, "tool_calls"));
        if (picture) return send(res, 200, completion(model, { content: JSON.stringify({ top: "red", bottom: "blue" }) }, "stop"));
        if (body.response_format?.json_schema?.name === "fence") return send(res, 200, completion(model, { content: JSON.stringify({ city: "Kent", feet: 128 }) }, "stop"));
        return send(res, 200, completion(model, { content: smartHelp }, "stop"));
      }
      return refuse(res, 404, "not on the stand", "not_found");
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`ai-models fake on ${PORT}`));
