---
kind: app
name: api
purpose: Start the HTTP service and bind operations to feature handlers.
imports: [contracts, ports]
external: []
---

# api (app)

Purpose: Start the HTTP service and bind operations to feature handlers.

## Boundary

Owns process startup, configuration, HTTP registration, authentication binding, version negotiation and bounded input parsing. Features own target authorization and operation behavior.

## Interface

`pnpm start` listens on `FACTORY_API_HOST` (default `127.0.0.1`) and `FACTORY_API_PORT` (default `8080`). The process closes the listener on SIGINT or SIGTERM. Public `GET /versions` reports the HTTP families served by registered operations.

The HTTP binding accepts an injected request-bound client authenticator. Without one, protected requests answer unauthenticated. The binding checks login before version, route and input. Credentials stay in the authentication binding and verifier. Protected handlers receive the validated client principal, parsed input and path parameters. A handler returns no value for either missing or forbidden targets, which produces the same access problem. Request bodies are limited to 64 KiB and a five-second read deadline, with the connection closed on refusal.

## State

none
