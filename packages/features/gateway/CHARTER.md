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
  imports: [contracts, kernel, domain-channel, domain-ledger, domain-policy, platform-db, platform-scan]
  handlers: [mcp]
---

# feature-gateway (feature)

The host CLI uses one loopback endpoint to discover and call factory tools.

## Boundary

The gateway owns HTTP admission, dispatch, wire validation and input and output scanning. Policy selects tools and the ledger domain decides what an entry means. The binding supplies the same trusted catalogue used to assemble sessions, a scanner, and admission and handlers. `gatewayStore` answers those from PostgreSQL. Token creation and revocation belong to the session.

## Interface

- `serveGateway(options: GatewayOptions, port = 0)` returns a promise for `{url, close()}`. The server binds to 127.0.0.1 and accepts stateless MCP requests on `/mcp/v1`. The request and serialized tool output each have a 1 MiB limit.
- `options.admit(tokenHash)` receives a contracts digest of the bearer value. Return an `Admission` with the bound assembly, current fence and live hard denies, or refuse with `invalid_token`, `access_denied` or `POLICY_STORE_UNAVAILABLE`. A revoked, expired or replaced token is `invalid_token`, which answers 401 as MCP asks for any invalid token. A call whose attempt is replaced while it runs gets `attempt_superseded`. The binding checks the token generation against the current fence on every lookup.
- `options.handlers` has optional `checkpoint`, `pipeline_ask`, `delegate`, `get_work_context`, `record_evidence`, `evidence_read`, `own_tool` and `pipeline_read` functions.
  Each takes the admission and validated arguments and returns a promise of a kernel result.
  A read must finish its presentation checks before returning.
  The gateway checks the serialized answer against the tool contract and scans it before delivery.
- `options.protectedValues` names values that no call and no answer may contain, such as the runner's key. Pass account addresses as `{ asciiCaseInsensitive: address }`. The token of the call and its digest are always checked. Both scans inspect the serialized arguments and answer alongside decoded strings and names, including strings with line breaks or quotes. Closing the request cancels the scan.
- `scanJson(value, checks, {token, signal})` returns `clean`, `quarantined` for matches and input limits, retryable `scan_timeout` for timeouts or retryable `POLICY_STORE_UNAVAILABLE` for other scanner failures. A refusal withholds the whole value.
- `options.discovered(fence)` optionally records when an authenticated list response finishes.
- `gatewayStore({ db, principal, servingBuild })` returns `admit` and the handlers over the project's database. `principal` is a service identity with a grant on each project it serves.
  - `checkpoint` reads the open turn before scanning and stores at most forty steps per run for the owner. It returns only `recorded` or `enough`. The text is never evidence.
  - Only a writer assembled for delegation can stage a plan. Admission captures the open turn before scanning. A repeat gets the same request identity and a different plan in that turn gets `IDEMPOTENCY_CONFLICT`. Only the session checkpoint can publish the plan.
  - `admit` takes the fence, then reads the live token and project denials in one statement before deciding. A database failure answers `POLICY_STORE_UNAVAILABLE` and one line, to `log` or standard error, names its kind, such as `53300`, and nothing of its message.
  - A run reads and writes its own item only. Another item, or a reference that does not resolve in its item, gets `access_denied`.
  - Every read and recording, including a replay, gets `access_denied` if the run or an entry, follow-up, citation or artifact of its item is sensitive, or if the whole snapshot cannot be checked. This check precedes selection and quote validation. The gateway cannot verify that a run has no open network tunnel.
  - A read commits the raised labels of the run before it returns content. If that write fails, nothing is returned.
  - `record_evidence` needs an open turn. The record is attributed to the run and carries the labels of the run and of every input. A repeat gets the first answer and changed content under the same call ID gets a `conflict`. An acknowledged record is committed. While the database is down the call is refused. An item that is nearly full gets `invalid_request` and can still be read.
  - The description of `get_work_context` names every field it does not fill yet, such as summaries, approvals, sessions and spend. Any other field has what the requested depth includes, so empty means none. `linkedItems` has only links into the item. `evidence_read` pages in ledger order. `pipeline_read` is empty. If a message is waiting it refuses with `invalid_request`, because messages cannot be shown yet.

## State

No session or authorization cache. Each request gets a fresh MCP server.

## Language

An admission describes one authenticated request. A handler is the function bound to a tool for that request.
