---
kind: feature
name: gateway
purpose: Serve the tools available to an authenticated run on the host.
owner: core
entries: ["./api"]
external:
  - { name: "@modelcontextprotocol/server", verdict: direct, reason: Streamable HTTP and MCP request handling }
  - {
      name: "@modelcontextprotocol/client",
      verdict: direct,
      dev: true,
      reason: End-to-end discovery and invocation tests,
    }
api:
  imports: [contracts, kernel, domain-policy, platform-scan]
  handlers: [mcp]
---

# feature-gateway (feature)

The host CLI uses one loopback endpoint to discover and call factory tools.

## Boundary

The gateway owns HTTP admission, dispatch, wire validation and output scanning. Policy selects tools. The binding supplies the same trusted catalogue used to assemble sessions, a scanner and handlers. Storage, label commits, replay and token lifecycle belong to the binding and its handlers.

## Interface

- `serveGateway(options: GatewayOptions, port = 0)` returns a promise for `{url, close()}`. The server binds to 127.0.0.1 and accepts stateless MCP requests on `/mcp/v1`. The request and serialized tool output each have a 1 MiB limit.
- `options.admit(tokenHash)` receives a contracts digest of the bearer value. Return an `Admission` with the bound assembly, current fence and live hard denies, or refuse with `invalid_token`, `attempt_superseded`, `access_denied` or `POLICY_STORE_UNAVAILABLE`. The binding checks the token generation against the current fence on every lookup.
- `options.handlers` has optional `get_work_context`, `record_evidence`, `evidence_read` and `pipeline_read` functions. Each takes the admission and validated arguments and returns a promise of a kernel result. A read must finish its presentation checks before returning. The gateway checks the serialized answer against the tool contract and scans it before delivery.
- `options.discovered(fence)` optionally records when an authenticated list response finishes.

## State

No session or authorization cache. Each request gets a fresh MCP server.

## Language

An admission describes one authenticated request. A handler is the function bound to a tool for that request.
