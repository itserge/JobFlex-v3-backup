#!/usr/bin/env bash
# HEAR THE DESK BEFORE IT GOES LIVE — run from this folder:   bash rehearse.sh "Your Company Name"
#
# The real voice server on this computer talks to the real OpenAI voice, and a practice caller (a recorded voice, asking
# about a leaking roof) rings it: the desk says its hello, listens, looks up times, books the visit and says goodbye.
# It prints what passed, then the whole conversation, and plays the desk's side of the call so you can hear it.
# No phone, no Twilio, nothing on Fly or in JobFlex is touched. It costs a few cents on your OpenAI account.
#
# It asks for your OpenAI API key (typed, never shown, never saved) — the same key the voice server on Fly uses.
set -euo pipefail
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "Node is needed for this (nodejs.org)."; exit 1; }
[ -d node_modules ] || npm install --no-audit --no-fund >/dev/null

if [ -z "${OPENAI_API_KEY:-}" ]; then
  read -rsp "Your OpenAI API key (sk-…; it is not shown): " OPENAI_API_KEY; echo
fi
[ -n "$OPENAI_API_KEY" ] || { echo "No key given."; exit 1; }
export OPENAI_API_KEY
[ -n "${1:-}" ] && export LIVE_COMPANY="$1"

echo "Calling the desk… (about a minute)"
node test/live.mjs && RESULT=0 || RESULT=$?

LAST=$(ls -t test/out/desk-*.wav 2>/dev/null | head -1 || true)
if [ -n "$LAST" ]; then
  echo
  echo "The desk's voice on that call: $PWD/$LAST"
  if command -v afplay >/dev/null; then
    echo "Playing it now (Ctrl-C stops it)…"
    afplay "$LAST" || true
  fi
fi
exit "$RESULT"
