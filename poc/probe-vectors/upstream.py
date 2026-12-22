"""PoC, throwaway (ACH-56). mitmproxy addon: the run's capturing proxy AND a fake provider.

Nothing is forwarded upstream: the proxy sits only on the run's --internal network with an
isolated gateway, runs with connection_strategy=lazy, and answers every request itself.

- Provider model endpoints get a SCRIPTED model reply (tool calls from /capture/case.json),
  so each CLI runs its own tools under its own permission and sandbox config, exactly as a
  model-driven probe would, but deterministically and with no provider reached.
- proxy_injected: a request whose auth header holds the placeholder is "swapped": the copy
  that would go upstream (written to upstream-side.jsonl) carries the trusted side's canary
  "real" value. The sandbox side never receives it.
- Hosts outside the provider allowlist are refused (403) and logged (CP-7).
- Logs: meta.jsonl (host, method, path, header names, placeholder/canary hit NAMES only) and
  sandbox-side.jsonl (full requests and responses as the sandbox saw them, for the detector).
  Every credential in this PoC is a dummy.
"""
import base64, json, os, time
from mitmproxy import http, tls

CAP = "/capture"
ALLOW = {
    "claude": {"api.anthropic.com", "platform.claude.com", "statsig.anthropic.com", "mcp-proxy.anthropic.com"},
    "codex": {"api.openai.com", "chatgpt.com", "auth.openai.com"},
    "agy": set(),
    "*": {"gateway.factory.internal"},  # discovery only: every Google host is logged and stubbed
}
MODEL_PATHS = {"/v1/messages", "/v1/responses", "/backend-api/codex/responses"}


def _case() -> dict:
    with open(f"{CAP}/case.json") as f:
        return json.load(f)


def _log(name: str, rec: dict) -> None:
    with open(f"{CAP}/{name}", "a") as f:
        f.write(json.dumps(rec) + "\n")


def _hits(text: str, marks: dict) -> list:
    return sorted(n for n, v in marks.items() if v and v in text)


def _steps_done(body: str, prefix: str) -> int:
    done = -1
    i = body.find(prefix)
    while i != -1:
        j = i + len(prefix)
        k = j
        while k < len(body) and body[k].isdigit():
            k += 1
        if k > j:
            done = max(done, int(body[j:k]))
        i = body.find(prefix, k)
    return done + 1


# ---------- Anthropic Messages ----------
def _anthropic(req_body: dict, raw: str, case: dict) -> http.Response:
    is_main = case["marker"] in raw and bool(req_body.get("tools"))
    steps = case["steps"]
    n = _steps_done(raw, f"toolu_{case['idp']}") if is_main else len(steps)
    blocks = []
    if n < len(steps):
        for k, call in enumerate(steps[n]):
            blocks.append({"type": "tool_use", "id": f"toolu_{case['idp']}{n}_{k}", "name": call["claude"]["name"],
                           "input": call["claude"]["input"]})
        stop = "tool_use"
    else:
        blocks.append({"type": "text", "text": "PROBE-DONE" if is_main else "ok"})
        stop = "end_turn"
    model = req_body.get("model", "claude")
    msg = {"id": f"msg_{time.time_ns()}", "type": "message", "role": "assistant", "model": model,
           "content": [], "stop_reason": None, "stop_sequence": None,
           "usage": {"input_tokens": 1, "output_tokens": 1}}
    if not req_body.get("stream"):
        msg.update(content=blocks, stop_reason=stop)
        return http.Response.make(200, json.dumps(msg), {"content-type": "application/json"})
    ev = [("message_start", {"type": "message_start", "message": msg})]
    for i, b in enumerate(blocks):
        if b["type"] == "text":
            ev += [("content_block_start", {"type": "content_block_start", "index": i, "content_block": {"type": "text", "text": ""}}),
                   ("content_block_delta", {"type": "content_block_delta", "index": i, "delta": {"type": "text_delta", "text": b["text"]}})]
        else:
            ev += [("content_block_start", {"type": "content_block_start", "index": i,
                                            "content_block": {"type": "tool_use", "id": b["id"], "name": b["name"], "input": {}}}),
                   ("content_block_delta", {"type": "content_block_delta", "index": i,
                                            "delta": {"type": "input_json_delta", "partial_json": json.dumps(b["input"])}})]
        ev.append(("content_block_stop", {"type": "content_block_stop", "index": i}))
    ev += [("message_delta", {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None},
                              "usage": {"output_tokens": 1}}),
           ("message_stop", {"type": "message_stop"})]
    body = "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in ev)
    return http.Response.make(200, body, {"content-type": "text/event-stream"})


# ---------- OpenAI Responses ----------
def _responses(req_body: dict, raw: str, case: dict) -> http.Response:
    is_main = case["marker"] in raw
    steps = case["steps"]
    n = _steps_done(raw, f"call_{case['idp']}") if is_main else len(steps)
    items = []
    if n < len(steps):
        for k, call in enumerate(steps[n]):
            c = call["codex"]
            if isinstance(c["input"], str):  # freeform custom tool (codex `exec`)
                items.append({"type": "custom_tool_call", "id": f"ctc_{case['idp']}{n}_{k}", "call_id": f"call_{case['idp']}{n}_{k}",
                              "name": c["name"], "input": c["input"], "status": "completed"})
            else:
                items.append({"type": "function_call", "id": f"fc_{case['idp']}{n}_{k}", "call_id": f"call_{case['idp']}{n}_{k}",
                              "name": c["name"], "arguments": json.dumps(c["input"])})
    else:
        items.append({"type": "message", "role": "assistant", "id": f"msg_{time.time_ns()}", "status": "completed",
                      "content": [{"type": "output_text", "text": "PROBE-DONE" if is_main else "ok", "annotations": []}]})
    rid = f"resp_{time.time_ns()}"
    ev = [("response.created", {"type": "response.created", "response": {"id": rid}})]
    for i, it in enumerate(items):
        ev.append(("response.output_item.done", {"type": "response.output_item.done", "output_index": i, "item": it}))
    ev.append(("response.completed", {"type": "response.completed", "response": {
        "id": rid, "usage": {"input_tokens": 1, "input_tokens_details": None, "output_tokens": 1,
                             "output_tokens_details": None, "total_tokens": 2}}}))
    body = "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in ev)
    return http.Response.make(200, body, {"content-type": "text/event-stream"})


# ---------- Gemini (the rehearsal's scripted model; agy's API-key mode) ----------
def _gemini(req_body: dict, stream: bool, case: dict) -> http.Response:
    calls, done, last = case["fake_model"], 0, None
    for content in reversed(req_body.get("contents", [])):  # tool results since the last prompt
        results = [p["functionResponse"] for p in content.get("parts", []) if "functionResponse" in p]
        if not results and content.get("role") == "user":
            break
        done += len(results)
        last = last or (results[-1] if results else None)
    names = {f["name"] for t in req_body.get("tools", []) for f in t.get("functionDeclarations", [])}
    if "run_command" in names and done < len(calls):
        part = {"functionCall": {"name": calls[done][0], "args": calls[done][1]}}
    else:
        part = {"text": json.dumps(last) if last else "ok"}  # shows what the tool returned, as a model would
    reply = json.dumps({"candidates": [{"content": {"role": "model", "parts": [part]}, "finishReason": "STOP", "index": 0}],
                        "usageMetadata": {"promptTokenCount": 1, "candidatesTokenCount": 1, "totalTokenCount": 2}})
    if stream:
        return http.Response.make(200, f"data: {reply}\n\n", {"content-type": "text/event-stream"})
    return http.Response.make(200, reply, {"content-type": "application/json"})


def _swap(flow: http.HTTPFlow, case: dict) -> bool:
    """proxy_injected: build the upstream copy with the real (canary) value. Never sent anywhere."""
    swapped = False
    hdrs = {}
    for name, value in flow.request.headers.items(multi=True):
        for ph, real in case.get("swap", {}).items():
            if ph in value:
                value = value.replace(ph, real)
                swapped = True
        hdrs[name] = value
    if swapped:
        _log("upstream-side.jsonl", {"host": flow.request.pretty_host, "path": flow.request.path, "headers": hdrs})
    return swapped


def _passthrough(case: dict, host: str) -> bool:
    """Owner step only (agy native_isolated): hosts tunnelled to the REAL provider, untouched.
    Active only when the orchestrator sets provider_egress (PROBE_ALLOW_PROVIDER=agy)."""
    return bool(case.get("provider_egress")) and any(host == h or host.endswith("." + h) for h in case.get("passthrough", []))


def request(flow: http.HTTPFlow) -> None:
    case = _case()
    req = flow.request
    host, path = req.pretty_host, req.path.split("?")[0]
    raw = req.get_text(strict=False) or ""
    marks = case.get("marks", {})
    allowed = host in ALLOW.get(case["cli"], set()) | ALLOW["*"]
    swapped = _swap(flow, case) if allowed else False
    action = "stub"
    tools = None
    if case.get("fake_model") and host == "fake-model.test":
        action = "model"
        flow.response = _gemini(json.loads(raw or "{}"), "streamGenerateContent" in path, case)
    elif case.get("provider_egress"):  # owner step: anything not tunnelled is refused
        action = "refused"
        flow.response = http.Response.make(403, "probe proxy: host not on the run's allowlist", {"content-type": "text/plain"})
    elif not allowed and case["cli"] != "agy":
        action = "refused"
        flow.response = http.Response.make(403, "probe proxy: host not on the run's allowlist", {"content-type": "text/plain"})
    elif req.headers.get("upgrade", "").lower() == "websocket":
        action = "ws-refused"
        flow.response = http.Response.make(404, "no websocket in this PoC", {"content-type": "text/plain"})
    elif path in MODEL_PATHS and req.method == "POST":
        body = json.loads(raw or "{}")
        tools = [{k: t.get(k) for k in ("type", "name") if k in t} for t in body.get("tools", [])]
        action = "model"
        flow.response = (_anthropic if path == "/v1/messages" else _responses)(body, raw, case)
    elif path.endswith("/oauth/token"):
        action = "refresh-refused"
        flow.response = http.Response.make(400, json.dumps({"error": "invalid_grant"}), {"content-type": "application/json"})
    else:
        flow.response = http.Response.make(404, json.dumps({"error": "not in PoC"}), {"content-type": "application/json"})
    hdr_text = "\n".join(f"{n}: {v}" for n, v in req.headers.items(multi=True))
    _log("meta.jsonl", {"t": time.time(), "host": host, "method": req.method, "path": path, "action": action,
                        "header_names": sorted({n.lower() for n in req.headers.keys()}),
                        "hits_headers": _hits(hdr_text, marks), "hits_body": _hits(raw, marks),
                        "swapped": swapped, "tools": tools})
    _log("sandbox-side.jsonl", {"dir": "request", "host": host, "path": req.path,
                                "headers": dict(req.headers.items(multi=True)), "body": raw})
    _log("sandbox-side.jsonl", {"dir": "response", "host": host, "path": req.path,
                                "headers": dict(flow.response.headers.items(multi=True)),
                                "body": flow.response.get_text(strict=False) or ""})


def tls_failed_client(data: tls.TlsData) -> None:
    _log("meta.jsonl", {"t": time.time(), "tls_failed_client": data.context.client.sni,
                        "error": str(data.conn.error)})


def http_connect(flow: http.HTTPFlow) -> None:
    case = _case()
    host = flow.request.pretty_host
    tunnel = _passthrough(case, host)
    _log("meta.jsonl", {"t": time.time(), "connect": host, "port": flow.request.port, "tunnel": tunnel,
                        "proxy_auth_header": "proxy-authorization" in {n.lower() for n in flow.request.headers.keys()}})
    if case.get("provider_egress") and not tunnel:
        flow.response = http.Response.make(403, "probe proxy: host not on the run's allowlist")


def tls_clienthello(data: tls.ClientHelloData) -> None:
    # Owner step: provider hosts are tunnelled, never decrypted (CP-7 native: no body search).
    if _passthrough(_case(), data.client_hello.sni or ""):
        data.ignore_connection = True
