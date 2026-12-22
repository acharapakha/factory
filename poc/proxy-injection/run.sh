#!/usr/bin/env bash
# Proxy-injection spike. Usage: run.sh up | case <name> | down
# Every credential here is a dummy placeholder. Nothing reaches a real provider:
# the network is --internal and the proxy answers every request with a stub.
set -euo pipefail
NET=poc-proxy-net; PROXY=poc-proxy; IMG=poc-proxy-agent:local
ROOT=${ROOT:-/tmp/poc-proxy}; HERE=$(cd "$(dirname "$0")" && pwd)
b64() { printf '%s' "$1" | base64 | tr -d '=\n' | tr '/+' '_-'; }
NOW_MS=$(( $(date +%s) * 1000 ))
# Placeholders (fake strings; any match in captured traffic is recorded by name, never a real value)
C_ACCESS=sk-ant-oat01-PLACEHOLDER-claude-access
C_REFRESH=sk-ant-ort01-PLACEHOLDER-claude-refresh
C_ENV=sk-ant-oat01-PLACEHOLDER-claude-envtoken
C_APIKEY=sk-ant-api03-PLACEHOLDER-claude-apikey
X_ID="$(b64 '{"alg":"none","typ":"JWT"}').$(b64 '{"email":"placeholder@example.invalid","https://api.openai.com/auth":{"chatgpt_plan_type":"plus","chatgpt_account_id":"PLACEHOLDER-acct","chatgpt_user_id":"user-PLACEHOLDER"},"exp":4102444800,"iat":1700000000}').PLACEHOLDERIDSIG"
X_ACCESS="$(b64 '{"alg":"none","typ":"JWT"}').$(b64 '{"exp":4102444800,"iat":1700000000,"https://api.openai.com/auth":{"chatgpt_account_id":"PLACEHOLDER-acct"}}').PLACEHOLDERACCESSSIG"
X_ACCESS_EXP="$(b64 '{"alg":"none","typ":"JWT"}').$(b64 '{"exp":1700000600,"iat":1700000000,"https://api.openai.com/auth":{"chatgpt_account_id":"PLACEHOLDER-acct"}}').PLACEHOLDERACCESSSIG"
X_REFRESH=rt_PLACEHOLDER-codex-refresh
X_APIKEY=sk-proj-PLACEHOLDER-codex-apikey
PH="$C_ACCESS,$C_REFRESH,$C_ENV,$C_APIKEY,$X_ID,$X_ACCESS,$X_REFRESH,$X_APIKEY,PLACEHOLDER-acct,ROTATEDSIG,PLACEHOLDER-ROTATED-refresh"

up() {
  docker network inspect $NET >/dev/null 2>&1 || docker network create --internal $NET >/dev/null
  docker build -q -t $IMG -f "$HERE/Dockerfile.agent" "$HERE" >/dev/null
  mkdir -p "$ROOT/capture/conf"; chmod -R 777 "$ROOT/capture"
  docker run -d --name $PROXY --network $NET -e PLACEHOLDERS="$PH" \
    -v "$HERE/capture.py:/addon/capture.py:ro" -v "$ROOT/capture:/capture" \
    mitmproxy/mitmproxy:latest mitmdump -q --set confdir=/capture/conf --set connection_strategy=lazy -s /addon/capture.py >/dev/null
  for _ in $(seq 30); do [ -f "$ROOT/capture/conf/mitmproxy-ca-cert.pem" ] && break; sleep 1; done
  echo "proxy up; CA at $ROOT/capture/conf/mitmproxy-ca-cert.pem"
}

home() { rm -rf "$ROOT/home-$1"; mkdir -p "$ROOT/home-$1"; chmod 777 "$ROOT/home-$1"; echo "$ROOT/home-$1"; }

agent() { # agent <home> <env...> -- <cmd...>
  local h=$1; shift; local envs=()
  while [ "$1" != "--" ]; do envs+=(-e "$1"); shift; done; shift
  timeout 120 docker run --rm --network $NET --read-only --user node --cap-drop ALL \
    --security-opt no-new-privileges --tmpfs /tmp --tmpfs /work:uid=1000 \
    -v "$h:/home/node" -v "$ROOT/capture/conf/mitmproxy-ca-cert.pem:/ca/ca.pem:ro" \
    -e HOME=/home/node -e HTTPS_PROXY=http://$PROXY:8080 -e HTTP_PROXY=http://$PROXY:8080 \
    -e NODE_EXTRA_CA_CERTS=/ca/ca.pem -e SSL_CERT_FILE=/ca/ca.pem -e CODEX_CA_CERTIFICATE=/ca/ca.pem \
    ${envs[@]+"${envs[@]}"} $IMG "$@" 2>&1 | tail -c 1500 || true
}

claude_cmd=(claude -p "Reply with: hi" --model haiku --permission-mode dontAsk --setting-sources project --strict-mcp-config --output-format json)
codex_cmd=(codex exec --skip-git-repo-check -s read-only --json "Reply with: hi")

claude_file() { # $1 expiresAt ms
  mkdir -p "$H/.claude"
  printf '{"claudeAiOauth":{"accessToken":"%s","refreshToken":"%s","expiresAt":%s,"scopes":["user:inference","user:profile","user:sessions:claude_code"],"subscriptionType":"max"}}' \
    "$C_ACCESS" "$C_REFRESH" "$1" > "$H/.claude/.credentials.json"
  echo '{"hasCompletedOnboarding":true}' > "$H/.claude.json"
}
codex_file() { # $1 last_refresh ISO, $2 access token (default: not expired)
  mkdir -p "$H/.codex"
  printf '{"OPENAI_API_KEY":null,"tokens":{"id_token":"%s","access_token":"%s","refresh_token":"%s","account_id":"PLACEHOLDER-acct"},"last_refresh":"%s"}' \
    "$X_ID" "${2:-$X_ACCESS}" "$X_REFRESH" "$1" > "$H/.codex/auth.json"
}

case_() {
  : > "$ROOT/capture/requests.jsonl"
  case $1 in
    claude-file)          H=$(home $1); claude_file $(( NOW_MS + 86400000 )); agent "$H" -- "${claude_cmd[@]}";;
    claude-file-expired)  H=$(home $1); claude_file $(( NOW_MS - 86400000 )); agent "$H" -- "${claude_cmd[@]}";;
    claude-env-oauth)     H=$(home $1); echo '{"hasCompletedOnboarding":true}' > "$H/.claude.json"; agent "$H" CLAUDE_CODE_OAUTH_TOKEN=$C_ENV -- "${claude_cmd[@]}";;
    claude-env-apikey)    H=$(home $1); echo '{"hasCompletedOnboarding":true}' > "$H/.claude.json"; agent "$H" ANTHROPIC_API_KEY=$C_APIKEY -- "${claude_cmd[@]}";;
    codex-file)           H=$(home $1); codex_file "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; agent "$H" -- "${codex_cmd[@]}";;
    codex-file-stale)     H=$(home $1); codex_file "2026-01-01T00:00:00Z"; agent "$H" -- "${codex_cmd[@]}";;
    codex-file-expjwt)    H=$(home $1); codex_file "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$X_ACCESS_EXP"; agent "$H" -- "${codex_cmd[@]}";;
    codex-env-apikey)     H=$(home $1); agent "$H" CODEX_API_KEY=$X_APIKEY -- "${codex_cmd[@]}";;
    *) echo "unknown case"; exit 2;;
  esac
  echo "--- captured ($1):"; cat "$ROOT/capture/requests.jsonl"
  echo "--- credential files after run (rotated placeholder written back?):"
  for f in "$ROOT/home-$1/.claude/.credentials.json" "$ROOT/home-$1/.codex/auth.json"; do
    [ -f "$f" ] && echo "$(basename "$f"): rotated=$(grep -c ROTATED "$f" || true) bytes=$(wc -c <"$f" | tr -d ' ')"
  done; true
}

down() { docker rm -f $PROXY >/dev/null 2>&1 || true; docker network rm $NET >/dev/null 2>&1 || true; docker image rm $IMG >/dev/null 2>&1 || true; echo down; }

case ${1:-} in up) up;; case) case_ "$2";; down) down;; *) echo "usage: run.sh up|case <name>|down"; exit 2;; esac
