# Sends about argv[2] MB of incompressible span data over OTLP/HTTP, then says how far it got.
import json, os, sys, time, urllib.request

url, target = sys.argv[1], int(sys.argv[2]) * 1_000_000
sent, failed = 0, 0
while sent < target and failed < 5:
    now = str(time.time_ns())
    spans = [
        {
            "traceId": os.urandom(16).hex(), "spanId": os.urandom(8).hex(), "name": "load", "kind": 1,
            "startTimeUnixNano": now, "endTimeUnixNano": now,
            "attributes": [{"key": "blob", "value": {"stringValue": os.urandom(8000).hex()}}],
        }
        for _ in range(50)
    ]
    body = json.dumps({"resourceSpans": [{"resource": {"attributes": [
        {"key": "service.name", "value": {"stringValue": "load"}}]}, "scopeSpans": [{"spans": spans}]}]}).encode()
    request = urllib.request.Request(url, body, {"content-type": "application/json"})
    try:
        urllib.request.urlopen(request, timeout=10).read()
        sent += 50 * 16000
    except OSError as error:
        failed += 1
        print(f"after {sent // 1_000_000} MB: {error}")
        time.sleep(1)
print(f"accepted {sent // 1_000_000} MB, failed requests {failed}")
