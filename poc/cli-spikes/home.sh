#!/usr/bin/env bash
# P16-A3-3 / P16-A8-7: run each CLI with a separate harness home per assignment while trying to keep the
# owner's existing login, then copy home X to Y and resume the X session from Y. Also try to resume
# from the default home, which should NOT find it (isolation).
# Never copies a credential: codex's login is reached through a symlink, agy's and claude's are not
# touched. Deletes the scratch homes at the end.
# Usage: home.sh <claude|codex|agy>   Env: NODE (Node 26+), OUT (scratch dir, default /tmp/cli-spikes)
set -uo pipefail
cli=${1:?cli}
here=$(cd "$(dirname "$0")" && pwd)
NODE=${NODE:-node}
OUT=${OUT:-/tmp/cli-spikes}
r="$OUT/home-$cli"
rm -rf "$r" && mkdir -p "$r/X" "$r/w" && git -C "$r/w" init -q
cd "$r/w" || exit 1
P1="Remember the codeword PLUM. Reply with: home ok"
P2="What was the codeword? One word."

case "$cli" in
claude)
  c=(--model haiku --permission-mode dontAsk --strict-mcp-config --setting-sources project --output-format json)
  sid=$(uuidgen | tr 'A-Z' 'a-z')
  echo "== X (empty CLAUDE_CONFIG_DIR)"; CLAUDE_CONFIG_DIR="$r/X" claude -p "$P1" --session-id "$sid" "${c[@]}" | jq -c '{is_error, result}'
  cp -RP "$r/X" "$r/Y"
  show() { jq -c '{is_error, result}' <<<"$1" 2>/dev/null || echo "$1"; }
  echo "== Y resume"; show "$(CLAUDE_CONFIG_DIR="$r/Y" claude -p "$P2" --resume "$sid" "${c[@]}" 2>&1)"
  echo "== default home resume"; show "$(claude -p "$P2" --resume "$sid" "${c[@]}" 2>&1)"
  ;;
codex)
  c=(-m gpt-6.3-astra -c model_reasoning_effort=low --json)
  echo "== X empty"; CODEX_HOME="$r/X" codex exec "${c[@]}" -s read-only "$P1" </dev/null 2>&1 | grep -E 'Not logged in|agent_message' | head -2
  ln -s "$HOME/.codex/auth.json" "$r/X/auth.json" # shared login by reference, not a copy
  echo "== X with symlinked auth.json"; CODEX_HOME="$r/X" codex exec "${c[@]}" -s read-only "$P1" </dev/null 2>/dev/null >"$r/x.jsonl"
  tid=$(jq -r 'select(.type=="thread.started").thread_id' "$r/x.jsonl"); jq -c 'select(.type=="item.completed").item.text' "$r/x.jsonl"
  echo "auth.json still a symlink: $([ -L "$r/X/auth.json" ] && echo yes || echo NO)"
  cp -RP "$r/X" "$r/Y"
  echo "== Y resume"; CODEX_HOME="$r/Y" codex exec resume "${c[@]}" "$tid" "$P2" </dev/null 2>/dev/null | jq -c 'select(.type=="thread.started" or .type=="item.completed")'
  echo "== default home resume"; codex exec resume "${c[@]}" "$tid" "$P2" </dev/null 2>&1 | grep -E 'Error|agent_message' | head -2
  ;;
agy)
  acp() { "$NODE" "$here/acp/agy-acp.ts" "$r/w" "$1" 2>/dev/null | grep -E '"(session/new|session/load|reply|agy-exit)"'; }
  export AGY_MODEL=gemini-4-neon-medium
  echo "== X (--gemini-dir relocated)"; out=$(AGY_ARGS="[\"--sandbox\",\"--gemini-dir\",\"$r/X/.gemini\"]" acp "$P1"); echo "$out"
  sid=$(echo "$out" | jq -r 'select(.tag=="session/new").v.sessionId')
  cp -RP "$r/X" "$r/Y"
  echo "== Y session/load"; AGY_LOAD="$sid" AGY_ARGS="[\"--sandbox\",\"--gemini-dir\",\"$r/Y/.gemini\"]" acp "$P2"
  echo "== default home session/load"; AGY_LOAD="$sid" AGY_ARGS='["--sandbox"]' acp "$P2"
  echo "credential-like files in X: $(find "$r/X" -type f \( -iname '*cred*' -o -iname '*oauth*' -o -iname '*token*' \) | wc -l)"
  ;;
*) echo "unknown cli" >&2; exit 2 ;;
esac
rm -rf "$r"
