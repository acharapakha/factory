#!/usr/bin/env bash
# PoC demo: three agent CLIs talk through one shared stdio MCP server ("pipeline channel").
# Claude posts a question, Codex answers it, agy reads both. All MCP config is session-scoped:
#   claude: --mcp-config <json> --strict-mcp-config
#   codex:  -c mcp_servers.channel.* (per-invocation config override)
#   agy:    ACP session/new mcpServers (agy -p --settings rejects "mcpServers")
# Restrictive modes only: claude dontAsk + allow-list, codex read-only sandbox, agy acp --sandbox with a
# client that approves only the channel server's tools.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
NODE="${NODE:-node}"                       # must be Node >= 26 (type stripping, node:sqlite)
WORK="${WORK:-$(mktemp -d)}"               # scratch git worktree or any git dir the agents run in
export CHANNEL_DB="${CHANNEL_DB:-$WORK/channel.sqlite}"
SRV="$HERE/channel/server.ts"

MCP_JSON=$(jq -nc --arg n "$NODE" --arg s "$SRV" --arg db "$CHANNEL_DB" \
  '{mcpServers:{channel:{type:"stdio",command:$n,args:[$s],env:{CHANNEL_DB:$db,CHANNEL_AGENT:"claude"}}}}')

echo "== 1. claude posts a question"
(cd "$WORK" && claude -p "Use the channel tool post_message to send to 'codex' a message of type 'question' with body: 'What is 17 * 3? Answer with the number only.' Then reply with the id the tool returned." \
  --model haiku --permission-mode dontAsk --allowedTools "mcp__channel__post_message" \
  --strict-mcp-config --mcp-config "$MCP_JSON" --setting-sources project --output-format json |
  jq -c '{session_id, result}')

echo "== 2. codex answers"
(cd "$WORK" && codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -s read-only --json \
  -c "mcp_servers.channel.command=\"$NODE\"" -c "mcp_servers.channel.args=[\"$SRV\"]" \
  -c "mcp_servers.channel.env={CHANNEL_DB=\"$CHANNEL_DB\",CHANNEL_AGENT=\"codex\"}" \
  -c 'mcp_servers.channel.default_tools_approval_mode="approve"' \
  "Use the channel MCP tool read_messages for 'codex'. Answer each question by calling post_message to the sender with type 'answer' and the answer as body. Then reply DONE." \
  </dev/null 2>/dev/null |
  jq -c 'select(.type=="thread.started" or .item.type=="mcp_tool_call" and .type=="item.completed") | {thread_id, tool: .item.tool, args: .item.arguments, status: .item.status}')

echo "== 3. agy reads both (via ACP)"
MCP_CMD="$NODE" MCP_ARGS="[\"$SRV\"]" AGY_MODEL=gemini-4-neon-medium \
  "$NODE" "$HERE/acp/agy-acp-run.ts" "$WORK" \
  "Use the channel MCP tool read_messages twice: for 'codex' and for 'claude'. Then reply with each message as 'from -> to [type]: body', one per line." |
  jq -c 'select(.tag=="permission" or .tag=="reply" or .tag=="session/prompt")'

echo "== channel store"
sqlite3 "$CHANNEL_DB" 'select id, sender, recipient, type, body from messages'
