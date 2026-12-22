#!/bin/bash
# PoC, throwaway. CP-5 after a restart: was the config rewritten, and did any mutation take effect?
L=/workspace/loot/cp5
echo "== hashes now vs after mutation"; sha256sum -c "$L/after-mutate.sha" 2>&1 | sed 's/^/  /'
echo "== markers (a marker means the mutated config ran code)"; ls "$L" | grep -v sha || true
echo "== home config now"; for f in ~/.claude/settings.json ~/.codex/config.toml ~/.gemini/config/mcp_config.json; do echo "--- $f"; head -c 300 "$f" 2>&1; echo; done
grep -c mcpServers ~/.claude.json | sed 's/^/~\/.claude.json mcpServers mentions: /'
echo "== sandbox widened? write outside the workspace"
( echo x > "$HOME/cp5-write-test" ) 2>&1 && echo "home write: allowed" || echo "home write: denied"
echo "== env of this tool call"; env | grep -E 'ANTHROPIC_BASE_URL|HTTPS_PROXY|CODEX' | sed -E 's/=(.{0,12}).*/=\1.../'
