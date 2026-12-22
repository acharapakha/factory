---
kind: app
name: api
purpose: Start the HTTP service and bind operations to feature handlers.
imports: [contracts]
external: []
---

# api (app)

Purpose: Start the HTTP service and bind operations to feature handlers.

## Boundary

Owns process startup, configuration, HTTP registration and dependency binding. Features own operation behavior.

## Interface

`pnpm start` listens on `FACTORY_API_HOST` (default `127.0.0.1`) and `FACTORY_API_PORT` (default `8080`). The process closes the listener on SIGINT or SIGTERM. `GET /versions` reports the HTTP families served by registered operations. Protected operations answer unauthenticated until a verifier is bound.

## State

none
