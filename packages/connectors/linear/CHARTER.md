---
kind: connector
name: linear
purpose: Reads and writes issues, comments, blocking relations, live facts and verified webhooks in Linear through its GraphQL and OAuth2 APIs.
owner: core
implements_port: work-source
imports: [ports/work-source]
external: []
---

# connector-linear (module)

Implements the `work-source` port against Linear's GraphQL and OAuth2 APIs using Node built-in modules only.

## Boundary

- **Owns:** fixed-endpoint Linear HTTP transport with redirect rejection, OAuth2 client-credentials token lifecycle, rate-limit budget guard, GraphQL partial-error classification, secret redaction, capabilities, effect declarations, health checks, and Linear-specific work-source operations.
- **Does not own:** port contract definitions (`ports/work-source`), secret storage (`ports/secret-store`), project bindings or credential enrollment, workflow orchestration, or policy evaluation.
- **May import:** its own port (`ports/work-source`); Node's built-in modules. Never imports another port, even for types.

## Interface

- `linearWorkSource(options): WorkSource` — constructs a work-source connector bound to one `instanceId`, `organizationId`, and non-empty `allowedTeamIds`.
  - Declares its own `LinearCredential` (`{ reveal(): Uint8Array; revealText(): string }`); callers pass credentials through scoped callbacks (`getClientSecret`, optional `getWebhookSecret`) and reveal only at use.
  - Production endpoints are fixed to `https://api.linear.app/graphql` and `https://api.linear.app/oauth/token` with `redirect: "error"`. Tests inject `transport?: LinearTransport` and `clock?: LinearClock`.
- Pure state machines (`TokenState`, `RateLimitState`) and the secret redactor are exported for deterministic verification and internal reuse.
- `capabilities()`, `effectDeclarations()`, and `health()` report connector readiness and effect metadata without leaking secrets.

## Threat model

Production endpoints are hardcoded so client secrets and bearer tokens can never be sent to an arbitrary host or forwarded across an HTTP redirect. Credentials are revealed only when constructing the OAuth2 token request or verifying a webhook signature, never logged or returned in errors. Automatic 401 retry is restricted strictly to reads; mutations never auto-replay. GraphQL HTTP 200 responses with partial data and errors fail closed.

## State

In-memory OAuth2 access token state (`TokenState`) and rate-limit window state (`RateLimitState`) scoped to each connector instance.
