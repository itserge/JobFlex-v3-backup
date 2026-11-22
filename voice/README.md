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

## Models with an end date

OpenAI has announced shut-down dates for what this server runs on today: **`gpt-realtime-mini` on 20 January 2027** (its replacement is `gpt-realtime-2.1-mini`, same price) and **`gpt-4o-mini-transcribe` on 26 February 2027** (`gpt-transcribe`). Neither is switched here yet because neither has been rehearsed against the real API. To try them: `VOICE_MODEL=gpt-realtime-2.1-mini TRANSCRIBE_MODEL=gpt-transcribe OPENAI_API_KEY=… node test/live.mjs` — the server already sends a reasoning model `reasoning: { effort: "minimal" }` (`REASONING_EFFORT`). When the rehearsal passes, set both in `fly.toml` (and `VOICE_MODEL` on Vercel for "Test it here"), then `fly deploy`.

## Knobs

- `VOICE_MODEL` (default `gpt-realtime-mini`; `gpt-realtime` for the full model, about three times the cost). The app's "Test it here" (Settings → AI desk) reads the same variable on Vercel — set both to change the model everywhere.
- `REALTIME_API` — `ga` (default) or `beta` for an account still on the older session shape.
- `TURN_MODE` (`semantic` default, `server` = the pause rule), `VAD_EAGERNESS` (`medium`; a brief's own choice wins), `VAD_THRESHOLD` / `VAD_PREFIX_MS` / `VAD_SILENCE_MS` (the pause rule's numbers), `BARGE_IN_MS`, `NOISE_REDUCTION`, `TRANSCRIBE_HINT` (`off` = the transcriber guesses the language), `QUIET_FIRST_MS` / `QUIET_NEXT_MS` / `QUIET_ASKS`, `TRANSCRIBE_MODEL`, `REASONING_EFFORT`, `SESSION_WAIT_MS`.
- A call is capped at the `maxSeconds` the app sends (10 minutes by default); the desk is told to wrap up 30 s before.
