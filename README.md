# factory

A self-hosted software development factory: coding agents orchestrated on a durable backbone, taking work from issue to reviewed pull request.

> **Status: early design.** No runnable code yet. We are scoping requirements and architecture.

## What it will include

- **Orchestration.** Durable workflows that turn tickets into reviewed pull requests, with retries, timers and approvals that can wait for days.
- **Worker harnesses.** Existing coding-agent harnesses (such as the Claude Agent SDK, Codex and opencode), each running in an isolated, sandboxed git worktree.
- **Skills and tools.** Portable `SKILL.md` skills and MCP tools behind a single gateway.
- **Permissions.** Layered identity, policy, sandbox and human approval. Agents never hold raw credentials.
- **State and events.** Postgres as the system of record, an event bus for live updates, and git for code state.
- **Self-improvement.** Lessons from past runs proposed as reviewed, eval-gated changes to skills and playbooks.
- **Interfaces.** A web console, plus an iPhone app for approvals and review.

## Repository layout

A pnpm + Turborepo monorepo: deployable apps in `apps/`, shared packages in `packages/`. The parts themselves are decided as the architecture settles.

Develop with Node 26 (`.nvmrc`) and pnpm: `pnpm install`, then `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build`.

## Local stack

`deploy/local/` runs the factory's backing services on your machine with Docker (OrbStack, Docker Desktop or Colima): Postgres, Temporal with its UI, NATS with JetStream, and Jaeger for OpenTelemetry traces. It is for development only.

- `pnpm stack:up` starts them and waits until each is healthy.
- `pnpm stack:check` proves each one works.
- `pnpm stack:logs` tails or prints container logs (pass a service name to filter).
- `pnpm stack:down` stops and removes containers and networks while keeping data volumes.
- `pnpm stack:reset` stops and removes the project's containers, networks, volumes and `deploy/local/.runtime/<project>/`.

The defaults need no setup. Once it is up: Temporal UI at <http://localhost:8080>, Jaeger at <http://localhost:16686>, OTLP at `localhost:4317` (gRPC) and `localhost:4318` (HTTP).

- **Settings:** to change ports or the dev-only credentials, copy `deploy/local/.env.example` to `deploy/local/.env`. Shell variables override it.
- **Overlays.** All five commands run Compose from `deploy/local`. Set `COMPOSE_FILE=compose.yaml:overlay.yaml` in that directory's `.env` to include both files. Bind every published port to `127.0.0.1`.
- **Reset.** Keep Compose's default `<project>_<volume>` names for managed volumes. Declare shared volumes as external. Reset refuses to remove a managed volume with a different name or a missing or mismatched project label.
- **Several checkouts:** give each its own `COMPOSE_PROJECT_NAME` and ports. Otherwise they share one set of containers and volumes.
- **Postgres roles:** each service has its own least-privilege role. An existing volume moves to them, with its data, on the next `pnpm stack:up`.
- **Jaeger tracing:** uses ephemeral Badger storage on a 1 GiB `/tmp` tmpfs with a 7-day (`168h`) per-span API visibility TTL and a shared `trace-gate` admission limit (20,000 spans / 32 MiB across OTLP gRPC and HTTP, 1 MiB per request). TTL expiry hides spans from queries, while residual bytes can remain in Badger's active tmpfs file until restart. Jaeger has no delete-by-trace-ID API; to erase traces or reset an exhausted budget, run `deploy/local/jaeger/purge.sh` (stops admission, restarts Jaeger to wipe `/tmp`, verifies the empty store, resets the budget, and restarts `trace-gate`).
- **Dev only:** every password has a public default, which is acceptable only for a local stack.

Skills and the tools they call live in [acharapakha/skills](https://github.com/acharapakha/skills).

## Contributing

The project is not ready for outside contributions yet. Issues with ideas or questions are welcome.

## License

Source-available under [PolyForm Noncommercial 1.0.0](LICENSE); commercial use by grant, see [COMMERCIAL.md](COMMERCIAL.md).
