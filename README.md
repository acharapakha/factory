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

`deploy/local/` runs the factory's backing services on your machine with Docker (OrbStack on macOS, Docker Engine on Linux): Postgres, Temporal with its UI, NATS with JetStream, and Jaeger for OpenTelemetry traces. It is for development only.

- `pnpm stack:up` starts them and waits until each is healthy.
- `pnpm stack:check` proves each one works, and probes who can reach what from temporary containers that it removes again.
- `pnpm stack:logs` tails or prints container logs (pass a service name to filter).
- `pnpm stack:down` stops and removes containers and networks while keeping data volumes.
- `pnpm stack:reset` stops and removes the project's containers, networks, volumes and `deploy/local/.runtime/<project>/`.

The defaults need no setup. Once it is up: Temporal UI at <http://localhost:8080>, Jaeger at <http://localhost:16686>, OTLP at `localhost:4317` (gRPC) and `localhost:4318` (HTTP).

- **Settings:** to change ports or the dev-only credentials, copy `deploy/local/.env.example` to `deploy/local/.env`. Shell variables override it.
- **Overlays.** All five commands run Compose from `deploy/local`. Set `COMPOSE_FILE=compose.yaml:overlay.yaml` in that directory's `.env` to include both files. Bind every published port to `127.0.0.1`. `stack:check` fails on a service or network it does not know; add its rules to `check-compose.ts` first.
- **Reset.** Keep Compose's default `<project>_<volume>` names for managed volumes. Declare shared volumes as external. Reset refuses to remove a managed volume with a different name or a missing or mismatched project label.
- **Several checkouts:** give each its own `COMPOSE_PROJECT_NAME` and ports. Otherwise they share one set of containers and volumes.
- **Postgres roles:** each service has its own least-privilege role. An existing volume moves to them, with its data, on the next `pnpm stack:up`.
- **Jaeger tracing:** uses ephemeral Badger storage on a 1 GiB `/tmp` tmpfs with a 7-day (`168h`) per-span API visibility TTL and a shared `trace-gate` admission limit (20,000 spans / 32 MiB across OTLP gRPC and HTTP, 1 MiB per request). TTL expiry hides spans from queries, while residual bytes can remain in Badger's active tmpfs file until restart. Jaeger has no delete-by-trace-ID API; to erase traces or reset an exhausted budget, run `deploy/local/jaeger/purge.sh` (stops admission, restarts Jaeger to wipe `/tmp`, verifies the empty store, resets the budget, and restarts `trace-gate`).
- **Dev only:** every password has a public default, which is acceptable only for a local stack.

### What the local networks protect

- **Both engines:** services on internal networks only (the future `api`, `supervisor` and `migrate`) cannot reach Temporal, the host or the internet. A sandbox reaches nothing but its egress proxy.
- **Linux Docker Engine** also keeps unrelated networks apart.
- **OrbStack does not.** A container with any normal network can reach published ports, other bridges and every service on the Mac's loopback. So the future runner can open Postgres and NATS sockets, and the proxy can reach Temporal. Database roles, NATS accounts and run tokens are the protection there. Local Temporal and its UI have no login.
- Trust the machine, everyone with access to the Docker socket and every container on a normal network. The default passwords stop nobody, so override them before using real data.
- `stack:check` supports these two engines. On another one its network stage fails and says so. That stage also needs working public name resolution, to tell a blocked lookup from an offline machine.
- A connection from the host to an isolated address always fails it. A refusal there is evidence only on Linux: OrbStack routes the host to only some Docker networks, so there the networks' `Internal` flag and gateway modes carry the rule.
- Its temporary containers and networks are removed when it ends. If it is killed outright, list them with the label `factory.stack-check` and remove them by hand.

**A model server on the host** (for example `llama-server`) is `host.docker.internal:<port>` from a container. Never bind it to `0.0.0.0`, a LAN or a VPN address.

- OrbStack: bind it to `127.0.0.1`.
- Linux: add `extra_hosts: ["host.docker.internal:host-gateway"]` to the service, and bind the server to that gateway address (`docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'`). A firewall must let containers reach it.

**Check on your own machine** with `pnpm stack:up && pnpm stack:check` before relying on the stack, and again after a Docker or OrbStack upgrade. CI covers Linux only.

**Secrets:** `deploy/local/.runtime/` holds only the generated NATS provisioning credentials. The file-based secret store needs a root of its own outside the checkout, owned by the service's user with mode `0700` ([its charter](packages/connectors/secrets-file/CHARTER.md)).

## Start the factory

`pnpm factory:up` starts everything on this machine and stops it on Ctrl-C: the local stack, the database migration, the API on `127.0.0.1:8090`, the proxy's container, the worker and the runner, one after another. It first says everything that is missing. When one program ends by itself, all of them stop and the last line says which one and why.

- `pnpm factory:secrets` makes the private folders in `~/.factory` (mode `0700`), prints where the secrets are and how to set up your approval code. Run that second command yourself, in your own terminal: its output is secret.
- `FACTORY_PROJECTS` names the project. This version runs one, and refuses a second. Without one, only the stack, the migration and the API start.
- With a project, `FACTORY_PROFILE_ID`, `FACTORY_CLAUDE_MODEL` and `FACTORY_CLAUDE_EFFORT` must be what the project was set up with. The Claude program is the `claude` of your `PATH`. It updates itself: after an update, start the factory again. The sandbox image is `sandbox-base:local` unless `FACTORY_SANDBOX_IMAGE` names one by digest. Each start checks the program with two short calls to the real model.
- Write the e-mail address of the Claude account that this machine is logged in with into `~/.factory/runner/account` (mode `0600`). It is never shown, and no output of an agent may contain it.
- `FACTORY_ALLOWED_HOSTS` lists the hosts that sandboxes may reach through the proxy, separated by commas. Without it they reach none.
- **The worker doesn't start yet:** some activities that the workflows call are still missing, and it names them.
- A stack that already ran keeps running afterwards. Otherwise it is taken down, and its data stays.
- After a crash of `factory:up` itself, the next start names what is still running and how to stop it. It stops nothing by itself.

Skills and the tools they call live in [acharapakha/skills](https://github.com/acharapakha/skills).

## Contributing

The project is not ready for outside contributions yet. Issues with ideas or questions are welcome.

## License

Source-available under [PolyForm Noncommercial 1.0.0](LICENSE); commercial use by grant, see [COMMERCIAL.md](COMMERCIAL.md).
