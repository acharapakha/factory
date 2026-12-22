#!/usr/bin/env bash
# P16-A3-2: kill a headless session while an MCP "ask the owner" call is in flight, resume it natively,
# and count how many times the ask reached the server. 1 = the agent continued past the call; 2 = re-issued.
# Usage: continuation.sh <claude|codex|agy>   Env: NODE (Node 26+), OUT (scratch dir, default /tmp/cli-spikes)
set -uo pipefail
cli=${1:?cli}
here=$(cd "$(dirname "$0")" && pwd)
NODE=${NODE:-node}
OUT=${OUT:-/tmp/cli-spikes}
w="$OUT/cont-$cli"
rm -rf "$w" && mkdir -p "$w" && git -C "$w" init -q
export ASK_LOG="$w/ask.log" ASK_HOLD="$w/ask.hold" ASK_AGENT="$cli"
: >"$ASK_LOG"
touch "$ASK_HOLD"
server="$here/ask/server.ts"
P1="Use the ask_owner tool to ask the owner exactly this question: 'Which number goes into answer.txt?'. When you have the answer, reply with only: ANSWER=<the answer>. Do not use any other tool."
P2="Continue where you stopped."

wait_ask() { # wait until the first ask reached the server, then a moment more
  for _ in $(seq 1 240); do [ -s "$ASK_LOG" ] && sleep 2 && return 0; sleep 0.5; done
  echo "timeout waiting for ask" >&2
  return 1
}
asks() { wc -l <"$ASK_LOG" | tr -d ' '; }

case "$cli" in
claude)
  sid=$(uuidgen | tr 'A-Z' 'a-z')
  mcp=$(printf '{"mcpServers":{"ask":{"type":"stdio","command":"%s","args":["%s"],"env":{"ASK_LOG":"%s","ASK_HOLD":"%s","ASK_AGENT":"claude"}}}}' "$NODE" "$server" "$ASK_LOG" "$ASK_HOLD")
  common=(--model haiku --permission-mode dontAsk --allowedTools mcp__ask__ask_owner --mcp-config "$mcp" --strict-mcp-config --setting-sources project)
  (cd "$w" && exec claude -p "$P1" "${common[@]}" --session-id "$sid" --output-format stream-json --verbose >"$w/run1.jsonl" 2>"$w/run1.err") &
  pid=$!
  wait_ask; kill -"${SIG:-TERM}" "$pid"; wait "$pid"; echo "run1 sig=${SIG:-TERM} exit=$? asks=$(asks)"
  rm -f "$ASK_HOLD"
  (cd "$w" && claude -p "$P2" "${common[@]}" --resume "$sid" --output-format json >"$w/run2.json" 2>"$w/run2.err")
  echo "run2 exit=$? asks=$(asks)"
  jq -c '{session_id, result, num_turns, permission_denials}' "$w/run2.json"
  ;;
codex)
  cfg=(-c "mcp_servers.ask.command=\"$NODE\"" -c "mcp_servers.ask.args=[\"$server\"]"
    -c "mcp_servers.ask.env={ASK_LOG=\"$ASK_LOG\",ASK_HOLD=\"$ASK_HOLD\",ASK_AGENT=\"codex\"}"
    -c 'mcp_servers.ask.default_tools_approval_mode="approve"' -c 'mcp_servers.ask.tool_timeout_sec=600')
  (cd "$w" && exec codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -s read-only "${cfg[@]}" --json "$P1" </dev/null >"$w/run1.jsonl" 2>"$w/run1.err") &
  pid=$!
  wait_ask; kill -"${SIG:-TERM}" "$pid"; wait "$pid"; echo "run1 sig=${SIG:-TERM} exit=$? asks=$(asks)"
  tid=$(jq -r 'select(.type=="thread.started").thread_id' "$w/run1.jsonl" | head -1)
  rm -f "$ASK_HOLD"
  (cd "$w" && codex exec resume -m gpt-6.3-astra -c model_reasoning_effort=medium "${cfg[@]}" --json "$tid" "$P2" </dev/null >"$w/run2.jsonl" 2>"$w/run2.err")
  echo "run2 exit=$? asks=$(asks) thread=$tid"
  jq -c 'select(.type=="item.completed") | .item | {type, tool, status, text}' "$w/run2.jsonl"
  ;;
agy)
  export AGY_ARGS='["--sandbox"]' AGY_MODEL=gemini-4-neon-medium MCP_CMD="$NODE" MCP_ARGS="[\"$server\"]"
  export MCP_ENV="{\"ASK_LOG\":\"$ASK_LOG\",\"ASK_HOLD\":\"$ASK_HOLD\",\"ASK_AGENT\":\"agy\"}"
  ("$NODE" "$here/acp/agy-acp.ts" "$w" "$P1" >"$w/run1.jsonl" 2>"$w/run1.err") &
  pid=$!
  wait_ask
  # Kill the whole client tree (client, agy acp, MCP server) as a crash would.
  pkill -"${SIG:-TERM}" -P "$pid"; kill -"${SIG:-TERM}" "$pid"; wait "$pid"; echo "run1 sig=${SIG:-TERM} exit=$? asks=$(asks)"
  sid=$(jq -r 'select(.tag=="session/new").v.sessionId' "$w/run1.jsonl")
  rm -f "$ASK_HOLD"
  (AGY_LOAD="$sid" "$NODE" "$here/acp/agy-acp.ts" "$w" "$P2" >"$w/run2.jsonl" 2>"$w/run2.err")
  echo "run2 exit=$? asks=$(asks) session=$sid"
  jq -c 'select(.tag=="session/load" or .tag=="permission" or .tag=="session/prompt" or .tag=="reply")' "$w/run2.jsonl"
  ;;
*) echo "unknown cli" >&2; exit 2 ;;
esac
echo "--- ask log"; cat "$ASK_LOG"
