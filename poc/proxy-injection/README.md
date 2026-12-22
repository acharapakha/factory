# PoC: proxy-injected credentials (never merges)

Question: can claude and codex run in a container where the sandbox only ever holds a
placeholder credential and a proxy swaps in the real one (`proxy_injected`)?

- `Dockerfile.agent`: node 26 image with claude-code 2.1.354 and codex 0.179.0, user `node`.
- `capture.py`: mitmproxy addon. Records host, path, header names, and which header or body
  carried a placeholder. Answers every request with a stub (401; `/oauth/token` gets a 200 with
  ROTATED placeholders). Nothing is forwarded.
- `run.sh up | case <name> | down`: `--internal` docker network (no egress), proxy container,
  agent container read-only root, non-root, `--cap-drop ALL`, `HTTPS_PROXY` + CA env vars.

Cases: `claude-file`, `claude-file-expired`, `claude-env-oauth`, `claude-env-apikey`,
`codex-file`, `codex-file-stale`, `codex-file-expjwt`, `codex-env-apikey`.

All credentials are fake placeholder strings. No real token is used, read or sent.
Needs a docker CLI (OrbStack: `/Applications/OrbStack.app/Contents/MacOS/xbin`).
