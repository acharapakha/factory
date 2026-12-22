"""mitmproxy addon: record where the placeholder appears, then answer with a stub.

Nothing is forwarded upstream (the proxy also sits on an --internal network).
Header VALUES are never logged; only names, and which header/body held the placeholder.
"""
import base64, json, os
from mitmproxy import http

PLACEHOLDERS = [p for p in os.environ.get("PLACEHOLDERS", "").split(",") if p]
LOG = "/capture/requests.jsonl"

def request(flow: http.HTTPFlow) -> None:
    req = flow.request
    hits = []
    for name, value in req.headers.items(multi=True):
        for p in PLACEHOLDERS:
            if p in value:
                hits.append({"where": "header", "name": name, "placeholder": p,
                             "scheme": value.split(" ", 1)[0] if " " in value else ""})
    body = req.get_text(strict=False) or ""
    for p in PLACEHOLDERS:
        if p in body:
            hits.append({"where": "body", "placeholder": p})
        if p in req.path:
            hits.append({"where": "url", "placeholder": p})
    rec = {"host": req.pretty_host, "method": req.method, "path": req.path.split("?")[0],
           "header_names": sorted({n.lower() for n in req.headers.keys()}), "hits": hits}
    with open(LOG, "a") as f:
        f.write(json.dumps(rec) + "\n")
    if req.path.split("?")[0].endswith("/oauth/token"):
        # Stub a successful refresh with ROTATED placeholders, to see whether the CLI writes
        # whatever the token endpoint returns back into its credential file.
        flow.response = http.Response.make(200, json.dumps(_rotated()), {"content-type": "application/json"})
        return
    # Stub: a swap would happen here (replace placeholder with the real value, then forward).
    flow.response = http.Response.make(401, json.dumps({"error": {"type": "authentication_error",
                                       "message": "poc stub: not forwarded"}}),
                                       {"content-type": "application/json"})


def _b64(o: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")

def _rotated() -> dict:
    auth = {"chatgpt_plan_type": "plus", "chatgpt_account_id": "PLACEHOLDER-acct", "chatgpt_user_id": "user-PLACEHOLDER"}
    jwt = lambda extra: _b64({"alg": "none", "typ": "JWT"}) + "." + _b64({"exp": 4102444800, "iat": 1700000000,
                          "https://api.openai.com/auth": auth, **extra}) + ".ROTATEDSIG"
    return {"token_type": "Bearer", "expires_in": 28800, "scope": "user:inference user:profile user:sessions:claude_code",
            "access_token": jwt({"rot": "access"}),
            "refresh_token": "PLACEHOLDER-ROTATED-refresh",
            "id_token": jwt({"email": "placeholder@example.invalid"})}
