# The AI desk's voice server

A small always-on Node service that bridges a Twilio call (media stream) to OpenAI's realtime voice and calls JobFlex's internal API for open times, bookings, messages and the call's wrap-up. It holds no Twilio credentials and no database. Code: `server.mjs` (the plumbing), `call.mjs` (one call), `test/` (fakes for OpenAI, JobFlex and Twilio).

## Run the tests

```
cd voice && npm install && npm test
```

## Rehearse with the real OpenAI API (no phone, no Fly)

```
cd voice && bash rehearse.sh "Smart Space Closet"
```

`rehearse.sh` asks for the OpenAI key (typed, never shown, never saved), runs the rehearsal in that company's name and plays the desk's side of the call when it is done. The same thing by hand:

```
cd voice && OPENAI_API_KEY=sk-… node test/live.mjs
```

The real voice server talks to the real realtime API while this script plays Twilio's side of the call with a scripted caller (spoken by OpenAI's speech model, resampled to a phone line) who asks for a roof visit, picks a time, gives a name and number, and says goodbye. It prints pass/fail for each thing that must be true on a live call — the desk speaks first and within two seconds, the hello is the greeting's own words, the API took the way of listening, the caller is heard, open times are looked up, the visit is booked, the desk hangs up after its goodbye — then the whole conversation, and saves the desk's voice to `test/out/desk-<time>.wav` so you can listen. A few cents per run. `VOICE_MODEL`, `REALTIME_API` and `LIVE_VOICE` are honoured; `LIVE_INSTRUCTIONS_FILE=…` rehearses with a company's real instructions, `LIVE_GREETING="Hello, it's Smart Space Closet on a recorded line. How can I help you?"` with its hello, `LIVE_EAGERNESS=low|medium|high` with its way of listening. It needs Node 22 or newer (as the server does).

## Put it on Fly.io (the owner, once)

The short way: `bash go-live.sh` from this folder does steps 2–4 below and prints the two Vercel lines (it asks for the OpenAI key, typed and never shown). The long way:


1. Install the Fly CLI and sign up: `brew install flyctl` · `fly auth signup` (add a card on fly.io → Billing).
2. From this folder: `fly launch --no-deploy --copy-config --name jobflex-voice --region sea` (accept the defaults; say no to a Postgres or Redis).
3. Secrets — type them into the terminal, never into a chat or a file:
   ```
   fly secrets set OPENAI_API_KEY='sk-…' VOICE_SERVER_SECRET="$(openssl rand -hex 32)" APP_URL='https://www.jobflex.app'
   ```
   Keep the `VOICE_SERVER_SECRET` value: the app needs the same one.
4. `fly deploy` — then `curl https://jobflex-voice.fly.dev/health` answers `{"ok":true,…}`.
5. The name: `fly certs add voice.jobflex.app`, then add the DNS records it prints (a CNAME `voice` → `jobflex-voice.fly.dev`, or the A/AAAA it shows) where jobflex.app's DNS is managed. `fly certs check voice.jobflex.app` until it says ready.
6. On Vercel (the JobFlex project → Settings → Environment Variables, Production):
   `VOICE_SERVER_URL = wss://voice.jobflex.app` and `VOICE_SERVER_SECRET = <the same value as in step 3>`, then redeploy.

Until step 6 is done the app keeps its voicemail; the moment both variables are set, the desk answers live.

## A brief's own tools

A call's brief (the app's `/api/desk/call-brief`) may carry `tools` — JobFlex's own outreach calls to contractors do (the app's `lib/outreach/script.ts`: email the trial link, note how it went, never call again). The session then offers those instead of the desk's; `transfer_call` and `end_call` keep their meaning here, and any other of them is run by the app at `/api/desk/tool` with `{ token, name, args }`. A brief without tools gets the desk's own, as before.

Since 2026-11-21 every desk call's brief carries the desk's own list too (the app's `lib/aiDesk/liveCall` `deskCallTools`), so a tool the app learns reaches a server that was not redeployed. `check_time` is the first: "Can you do Thursday at 2?" — the app answers it at `/api/desk/tool` (open or not, the nearest open times, who is coming). A server from before 2026-10-24 ignores a brief's tools and offers its five; the desk then offers what `open_times` returns, as before.

## How a call is heard and answered (build 2, 2026-11-21)

- **The hello** is the brief's `greeting`, said word for word and nothing added (`greetingOrder`). The socket to OpenAI opens while the app answers with the brief, and the hello is sent the moment the API has taken the session — a caller no longer waits through that in silence.
- **The caller's turn ends when the thought does** (the realtime API's `semantic_vad`): a finished sentence is answered at once; "I was thinking about, um…" is waited for. How long is the company's own choice in its desk settings — Patient 8 s, Balanced 4 s, Quick 2 s — sent as the brief's `listen: { mode, eagerness }`. `TURN_MODE=server` on Fly puts every call back on the old pause rule (`VAD_SILENCE_MS`, 800 ms). If the API refuses the session as sent, the server sends it again with the settings from before and the call goes on; the app's go-live card then says so (`fellBack`).
- **Talking over the desk**: a cough leaves it talking, real words stop it (`BARGE_IN_MS`) — counted by sound, not by how long the detector keeps the turn open (it now keeps a short sound's turn open for seconds).
- **One goodbye.** When the desk says goodbye and ends the call in the same turn, nothing asks it for a second one; the line closes when Twilio reports the goodbye has played (the fallback is that audio's own length, not three seconds flat). A question and `end_call` in one breath ("Is there anything else I can help you with?") does not end the call: the question stands and the caller's answer is waited for.
- **A silent line is hung up.** After the desk finishes speaking and the caller says nothing for `QUIET_FIRST_MS` (10 s) it asks into the silence; after `QUIET_ASKS` (3) of those unanswered, `QUIET_NEXT_MS` (15 s) apart, it says goodbye and ends the call — about a minute instead of the ten-minute cap. A caller who talks over the goodbye ("oh, one more thing") is not hung up on: the close is called off and they are answered. `QUIET_FIRST_MS=0` turns it off.
- `/health` says `build`; the app's go-live card (`/admin/health`) says when the server on Fly is older than the app expects.

## What is written down of a call (build 3, 2026-11-22)

The desk hears the caller's audio itself; a second model (`TRANSCRIBE_MODEL`) writes the caller's words down for the Phone page. Left to guess the language, it wrote a short or unclear sound in whichever language it resembled — the owner's own call, spoken in English, had "Иди" in it. So a call's brief now brings `transcribe` (the app's `lib/aiDesk/shared` `transcribeBrief`, from the company's Languages; none named = English):

- one language the app knows the code of → `language: "en"` — the words are written in that language;
- several → no language is forced; a `prompt` names them ("The caller speaks English or Spanish.") — or `languages: [...]` on a transcriber that takes a list (`gpt-transcribe`, `gpt-live-transcribe`);
- a brief without it (an older app, JobFlex's own outreach calls) → the model alone, as before.

If the API refuses a session over it, the session is sent again as it ran before (`fellBack`, said on `/admin/health`), without it. A turn the transcriber fails on stays in the record as "(the caller spoke here — the words could not be written down)", so the app still makes a lead of the call, and the log says why once. `TRANSCRIBE_HINT=off` leaves the transcriber to guess again. A caller who speaks a language the company did not name is still answered by the desk; only the written record of their side suffers.

## An address heard right, a caller not cut in on (build 4, 2026-11-22)

The owner's own call: "12103 202nd Street Southeast" was read back as "1210 3rd Avenue Southeast" five times, each piece of it answered before the next was said, and every short "No" he said over the desk was thrown away. What the server does about it:

- **While details are taken, a turn ends on a longer quiet.** When the desk's last line asked for an address, a number, a name or a spelling (or read one back), the turn detection is switched to the pause rule with `DETAIL_SILENCE_MS` (1.2 s) of quiet, and back to the call's usual way after (`setDetail`; a `session.update` of the input block alone, event id `desk_listen` — refused once, it is not tried again on that call).
- **Half an answer is waited on.** A house number alone to "what's the address?", or three digits of a phone number, is plainly a piece (`looksUnfinished`): the caller is given `DETAIL_MORE_MS` (3 s) to go on before the desk asks for the rest.
- **The model gets a second, written reading.** The transcriber's version of a detail turn — and of any turn with numbers in it — is put in front of the model as a `NOTE-TAKER` line before it answers (`NOTE_WAIT_MS`, 0.8 s at most), with spoken numbers as figures (`figures`): "three hundred second street" → "302nd Street", "one-four-one-zero-three" → "14103". The desk's instructions say what the line is (the app's `deskManner`).
- **A short "No" over the desk is answered.** A sound over the desk that is not loud or long enough to stop it at once used to be deleted. Now its written version decides (`overDeskSays`): words ("No.", "Hold on", two words or more) stop the desk and are answered; a nod ("mm-hm", "okay") is talked through; noise the transcriber made a word of ("Kindion.") is taken out, as is a sound with no written version after `OVER_WAIT_MS`.
- **A call that answered into the caller's pause waits longer from then on** (`HOLD_STEP_MS`, twice at most; `HOLD_MS` is the hold every answer gets, 0 by default).
- **No "you're all set" without a booking**: `end_call` after times were offered and nothing was booked or taken down is held once, with the reason; `book_visit` without the job's address is sent back for it once.

**"Two hundred second Street" (build 5, 2026-11-22).** The owner's own street, 202nd, was read back as 200 on his first real call on build 4. A transcriber drops the last word of that phrase — it wrote the desk's own spoken "302nd" as "300th" when the drill played the desk's voice back to it — and the note sent the model the wrong number as "usually the right one". So: `figures` also reads the hundreds in figures with the rest in a word ("200 Second Street", "200 2nd St", "200 seconds" → 202nd); a street written as a round hundred gets `CAREFUL` in its note, telling the model to ask "Is that two-zero-zero, or two-zero-two?" before saying it back (once for each such street on a call, `roundHundredStreet`); and a desk line said in digits ("two-zero-two") counts as asking for a detail. The instructions say the street "as people say it" and then its digits once.

### The drill

`test/drill.mjs` is a practice caller against the real API, in-process with `call.mjs`: it pauses mid-sentence, dictates a made-up address in pieces ("one four one zero three … three hundred second street southeast"), says "No" over a wrong read-back and corrects it. It reports cut-ins, how many tries the address took, what was written down, and what the run cost (6 to 10 cents on the mini model). At the end it plays the desk's side of the call back to a transcriber and prints what was heard — how the voice said a thing is not always what the model's own text of it says (and the transcriber has its own slips: read it as a second witness, not as the truth).

```
npx tsx --tsconfig tsconfig.json qa/tools/desk-drill-brief.ts     # from the repo root: the desk's real instructions → voice/test/out/
cd voice && OPENAI_API_KEY=sk-… node test/drill.mjs
```

On 2026-11-22, same caller, `gpt-realtime-mini`: the morning's engine — 14 cut-ins, ten wrong read-backs, the visit booked at the wrong address; build 4 — 0 to 2 cut-ins, the address right at the first or second read-back. The mini model still varies from run to run: read the call, not only the numbers.

## Models with an end date

OpenAI has announced shut-down dates for what this server runs on today: **`gpt-realtime-mini` on 20 January 2027** (its replacement is `gpt-realtime-2.1-mini`, same price) and **`gpt-4o-mini-transcribe` on 26 February 2027** (`gpt-transcribe`). Neither is switched here yet because neither has been rehearsed against the real API. To try them: `VOICE_MODEL=gpt-realtime-2.1-mini TRANSCRIBE_MODEL=gpt-transcribe OPENAI_API_KEY=… node test/live.mjs` — the server already sends a reasoning model `reasoning: { effort: "minimal" }` (`REASONING_EFFORT`). When the rehearsal passes, set both in `fly.toml` (and `VOICE_MODEL` on Vercel for "Test it here"), then `fly deploy`.

**Build 6 (2026-12-09, `models.mjs`):** the server asks OpenAI at start and every ten minutes — free, `GET /v1/models/<id>` — whether its key may call `VOICE_MODEL_NEXT` (default `gpt-realtime-2.1-mini`), and `/health` says so (`models.access`, `models.why`: `no-access` / `ready-to-try` / `set` / `old-gone`). It does NOT move by itself when access arrives — other developers report 2.1-mini dropping tool calls in phone flows that worked on the mini, and this desk books through its tools — so: (1) give the key's OpenAI project access to the model (on 2026-12-09 it still answered "not found"); (2) practice calls on it (`test/drill.mjs`, the scenes in "The drill" above; a few cents each); (3) set `VOICE_MODEL = "gpt-realtime-2.1-mini"` under `[env]` in `fly.toml` and `fly deploy` from `voice/` (the model is set there, not as a secret). On 20 January 2027 it answers with the replacement whatever `VOICE_MODEL` says. The app's own test call and the Operator's live voice move on that day too (`modelOnTheDay`). Admin → AI models shows what `/health` says.

## Knobs

- `VOICE_MODEL` (default `gpt-realtime-mini`; `gpt-realtime` for the full model, about three times the cost). The app's "Test it here" (Settings → AI desk) reads the same variable on Vercel — set both to change the model everywhere.
- `REALTIME_API` — `ga` (default) or `beta` for an account still on the older session shape.
- `TURN_MODE` (`semantic` default, `server` = the pause rule), `VAD_EAGERNESS` (`medium`; a brief's own choice wins), `VAD_THRESHOLD` / `VAD_PREFIX_MS` / `VAD_SILENCE_MS` (the pause rule's numbers), `BARGE_IN_MS`, `NOISE_REDUCTION`, `TRANSCRIBE_HINT` (`off` = the transcriber guesses the language), `DETAIL_SILENCE_MS` (0 = no change of listening while details are taken) / `DETAIL_MORE_MS` / `NOTE_WAIT_MS` (0 = no written second reading) / `HOLD_MS` / `HOLD_STEP_MS` / `OVER_WAIT_MS`, `QUIET_FIRST_MS` / `QUIET_NEXT_MS` / `QUIET_ASKS`, `TRANSCRIBE_MODEL`, `REASONING_EFFORT`, `SESSION_WAIT_MS`.
- A call is capped at the `maxSeconds` the app sends (10 minutes by default); the desk is told to wrap up 30 s before.
